import { useState } from "react";
import { createClient } from "@supabase/supabase-js";
import { useLocation, useNavigate } from "react-router-dom";
import { SUPABASE_ANON_KEY, SUPABASE_URL } from "./lib/config";
import { ageFromBirthDate, validateSignup } from "./lib/signupValidation";
import { supabase } from "./supabaseClient";
import "./auth-signup.css";

// A transient auth client keeps registration from briefly logging the whole app in
// while the confirmation email is being requested.
function registrationClient() {
  return createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

function friendlyAuthError(error, signup) {
  const message = String(error?.message || "").toLowerCase();
  if (message.includes("invalid login")) return "Incorrect username or password.";
  if (message.includes("already registered") || message.includes("already exists")) return "That account already exists. Try logging in.";
  if (message.includes("password") && message.includes("weak")) return "Choose a stronger password.";
  if (signup && message.includes("invalid_signup_birth_date")) return "Enter a valid date of birth. WavoX registration starts at age 8.";
  if (signup && message.includes("guardian_acknowledgement_required")) return "Parent or guardian acknowledgement is required.";
  if (signup && (message.includes("duplicate key") || message.includes("unique constraint"))) return "An account with those details may already exist.";
  if (signup && message.includes("database error")) return "Account creation failed. Check your date of birth and other details, then try again. If this continues, contact WavoX support.";

  if (message.includes("rate limit")) return "Too many attempts. Try again later.";
  return "Something went wrong. Please try again.";
}

const EMPTY = {
  firstName: "", lastName: "", birthday: "", username: "", email: "",
  password: "", confirmPassword: "", agreed: false, guardianApproved: false,
};

export default function AuthScreen({ onReady }) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const signup = pathname.replace(/\/+$/, "") === "/signup";
  const [form, setForm] = useState(EMPTY);
  const [loginIdentifier, setLoginIdentifier] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showGuardianReview, setShowGuardianReview] = useState(false);
  const [errors, setErrors] = useState({});
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  const change = (key, value) => {
    setForm((previous) => ({
      ...previous, [key]: value,
      // Approval applies to the birthday the parent reviewed.
      ...(key === "birthday" ? { guardianApproved: false } : {}),
    }));
    if (key === "birthday") setShowGuardianReview(false);
    setErrors((previous) => ({ ...previous, [key]: undefined }));
    setNotice("");
  };

  const age = ageFromBirthDate(form.birthday);

  async function submit(event) {
    event.preventDefault();
    setErrors({});
    setNotice("");

    if (!signup) {
      const identifier = loginIdentifier.trim().toLowerCase();
      if (!identifier) return setNotice("Enter your WavoX username.");
      setBusy(true);
      try {
        // All existing username-only accounts retain their @wavo.app auth identity.
        const testIdentifier = /^\+test_([a-z0-9_]{3,24})$/i.exec(identifier);
        const email = identifier.includes("@") ? identifier : `${testIdentifier ? testIdentifier[1] : identifier}@wavo.app`;
        const { data, error } = await supabase.auth.signInWithPassword({ email, password: loginPassword });
        if (!error) {
          onReady?.(data.session);
        } else if (/^WAVO-\d{8}$/i.test(loginPassword.trim()) && !identifier.includes("@")) {
          const exchange = await supabase.functions.invoke("support-code-login", {
            body: { username: identifier, code: loginPassword.trim() },
          });
          if (exchange.error || !exchange.data?.tokenHash) throw error;
          const verified = await supabase.auth.verifyOtp({
            token_hash: exchange.data.tokenHash,
            type: "email",
          });
          if (verified.error) throw verified.error;
          sessionStorage.setItem("wavo_support_session", "1");
          onReady?.(verified.data.session);
        } else {
          throw error;
        }
      } catch (error) {
        setNotice(friendlyAuthError(error, false));
      } finally {
        setBusy(false);
      }
      return;
    }

    const validation = validateSignup(form);
    if (!validation.valid) {
      setErrors(validation.errors);
      return;
    }

    setBusy(true);
    const username = form.username.trim().toLowerCase();
    const email = form.email.trim().toLowerCase();
    const isTestAccount = /^\+test_([a-z0-9_]{3,24})$/i.exec(username);
    const authEmail = `${isTestAccount ? isTestAccount[1] : username}@wavo.app`;

    try {
      const client = registrationClient();
      const { data, error } = await client.auth.signUp({
        email: authEmail,
        password: form.password,
        options: {
          data: {
            username,
            first_name: form.firstName.trim(),
            last_name: form.lastName.trim(),
            birthday: form.birthday,
            real_email: email,
            signup_version: "2",
            // This records an on-device acknowledgement, not verified parent identity.
            guardian_acknowledged: age !== null && age >= 8 && age < 12 && form.guardianApproved,
            // Attribution fields are analytics hints, not trusted identity or permissions.
            signup_source: new URLSearchParams(window.location.search).get("utm_source")
              ? "campaign"
              : (document.referrer ? "referral_or_search" : "direct"),
            signup_referrer_host: (() => {
              try { return document.referrer ? new URL(document.referrer).hostname : ""; }
              catch { return ""; }
            })(),
            signup_utm_source: new URLSearchParams(window.location.search).get("utm_source") || "",
            signup_utm_medium: new URLSearchParams(window.location.search).get("utm_medium") || "",
            signup_utm_campaign: new URLSearchParams(window.location.search).get("utm_campaign") || "",
            signup_landing_path: window.location.pathname,
            signup_user_agent: navigator.userAgent.slice(0, 512),
            signup_trap: form.signupTrap,
          },
        },
      });
      if (error) throw error;
      if (!data?.user) throw new Error("Account creation failed");

      // The existing recovery endpoint sends a real one-time verification link.
      // Failure here never falsely reports that the email was verified.
      let emailSent = false;
      try {
        if (!data.session) {
          const signedIn = await client.auth.signInWithPassword({ email: authEmail, password: form.password });
          if (signedIn.error) throw signedIn.error;
        }
        const verification = await client.functions.invoke("account-recovery", {
          body: { action: "begin-email-verification", email, currentPassword: form.password },
        });
        if (verification.error || !verification.data?.ok) throw verification.error || new Error("Email delivery unavailable");
        emailSent = true;
      } catch (verificationError) {
        console.warn("[wavo] signup email verification unavailable", verificationError?.message);
      } finally {
        await client.auth.signOut().catch(() => {});
      }

      setForm(EMPTY);
      setLoginIdentifier(username);
      setLoginPassword("");
      navigate("/login");
      setNotice(emailSent
        ? "Account created! Check your email for a verification link. Sign in with your username."
        : "Account created, but the verification email could not be sent. Sign in and use Account security to verify your email.");
    } catch (error) {
      setNotice(friendlyAuthError(error, true));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-page">
      <div className="auth-orbit auth-orbit-a" />
      <div className="auth-orbit auth-orbit-b" />
      <section className={`auth-card ${signup ? "auth-card-signup" : ""}`}>
        <div className="wavo-mark">W</div>
        <div className="auth-intro">
          <span className="eyebrow">YOUR PEOPLE, TOGETHER</span>
          <h1>{signup ? "Make a WavoX account." : "Welcome back."}</h1>
          <p className="muted">{signup
            ? "Create your account, verify an email for recovery and find your people."
            : "Sign in with your WavoX username and password."}</p>
        </div>

        <form onSubmit={submit} className="stack-form auth-form" noValidate>
          {signup ? (
            <>
              <div className="auth-section-title">About you <span>Private details</span></div>
              <div className="auth-two-column">
                <label>First name
                  <input autoComplete="given-name" value={form.firstName} onChange={(event) => change("firstName", event.target.value)} maxLength={50} required aria-invalid={Boolean(errors.firstName)} placeholder="Your first name" />
                  {errors.firstName && <small className="auth-field-error">{errors.firstName}</small>}
                </label>
                <label>Last name <span className="auth-optional">(optional)</span>
                  <input autoComplete="family-name" value={form.lastName} onChange={(event) => change("lastName", event.target.value)} maxLength={50} placeholder="Optional" aria-invalid={Boolean(errors.lastName)} />
                  {errors.lastName && <small className="auth-field-error">{errors.lastName}</small>}
                </label>
              </div>
              <label>Date of birth
                <input type="date" autoComplete="bday" value={form.birthday} onChange={(event) => change("birthday", event.target.value)} max={new Date().toISOString().slice(0, 10)} min="1900-01-01" required aria-invalid={Boolean(errors.birthday)} />
                {age !== null && age >= 0 && age <= 120 && <small className="auth-hint">Age: {age}. This isn't shown on your public profile.</small>}
                {errors.birthday && <small className="auth-field-error">{errors.birthday}</small>}
              </label>

              {age !== null && age >= 8 && age < 12 && (
                <section className="auth-parent-step" aria-label="Parent or guardian review">
                  <strong>Parent or guardian approval</strong>
                  <p>You're under 12. Please show this signup to a parent or guardian.</p>
                  {!form.guardianApproved ? (
                    <>
                      <button type="button" className="auth-parent-review-trigger" onClick={() => setShowGuardianReview(true)}>
                        Show this to your parent or guardian
                      </button>
                      {showGuardianReview && (
                        <div className="auth-parent-review-details">
                          <strong>For a parent or guardian</strong>
                          <p>Your child wants to use WavoX, a messaging and social app that lets people share messages, posts, media and plans. WavoX stores account details and allows users to interact with each other.</p>
                          <p>Please review the <a href="/terms.html" target="_blank" rel="noreferrer">Terms of Service</a> and <a href="/privacy.html" target="_blank" rel="noreferrer">Privacy Policy</a> before deciding.</p>
                          <button type="button" className="auth-parent-review-confirm" onClick={() => { change("guardianApproved", true); setShowGuardianReview(false); }}>
                            I am the parent or guardian. I approve.
                          </button>
                          <small>This records an acknowledgement on this device. WavoX cannot verify your identity from a button alone.</small>
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="auth-parent-review-approved" role="status">Parent/guardian acknowledgement recorded on this device.
                      <button type="button" onClick={() => change("guardianApproved", false)}>Change</button>
                    </div>
                  )}
                  {errors.guardianApproved && <small className="auth-field-error">{errors.guardianApproved}</small>}
                </section>
              )}

              <div className="auth-section-title">Your account <span>How friends find you</span></div>
              <label className="auth-signup-trap" aria-hidden="true">Leave this field empty<input tabIndex={-1} autoComplete="off" value={form.signupTrap} onChange={(event) => change("signupTrap", event.target.value)} /></label>
              <label>Username
                <div className="auth-username-field"><span>@</span><input value={form.username} onChange={(event) => change("username", event.target.value.toLowerCase())} autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="username" maxLength={30} placeholder="username" required aria-invalid={Boolean(errors.username)} /></div>
                <small className="auth-hint">3–24 letters, numbers or underscores. For test accounts, use +TEST_name.</small>
                {errors.username && <small className="auth-field-error">{errors.username}</small>}
              </label>
              <label>Email address
                <input type="email" inputMode="email" autoComplete="email" value={form.email} onChange={(event) => change("email", event.target.value)} autoCapitalize="none" spellCheck={false} placeholder="you@example.com" required aria-invalid={Boolean(errors.email)} />
                <small className="auth-hint">Only for account verification and recovery. Never shown to other users.</small>
                {errors.email && <small className="auth-field-error">{errors.email}</small>}
              </label>
              <label>Password
                <div className="auth-password-field"><input type={showPassword ? "text" : "password"} autoComplete="new-password" value={form.password} onChange={(event) => change("password", event.target.value)} minLength={8} placeholder="At least 8 characters" required aria-invalid={Boolean(errors.password)} /><button type="button" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? "Hide password" : "Show password"}>{showPassword ? "Hide" : "Show"}</button></div>
                {errors.password && <small className="auth-field-error">{errors.password}</small>}
              </label>
              <label>Confirm password
                <input type={showPassword ? "text" : "password"} autoComplete="new-password" value={form.confirmPassword} onChange={(event) => change("confirmPassword", event.target.value)} required aria-invalid={Boolean(errors.confirmPassword)} placeholder="Repeat your password" />
                {errors.confirmPassword && <small className="auth-field-error">{errors.confirmPassword}</small>}
              </label>
              <label className="auth-agreement">
                <input type="checkbox" checked={form.agreed} onChange={(event) => change("agreed", event.target.checked)} required />
                <span>I agree to WavoX's <a href="/terms.html" target="_blank" rel="noreferrer">Terms</a> and <a href="/privacy.html" target="_blank" rel="noreferrer">Privacy Policy</a>.</span>
              </label>
              {errors.agreed && <small className="auth-field-error">{errors.agreed}</small>}
              <p className="auth-age-note">WavoX is designed for ages 8+. Ages 8–11 are asked to show signup to a parent or guardian. On-device acknowledgement is not independent identity verification.</p>
            </>
          ) : (
            <>
              <label>Username
                <input value={loginIdentifier} onChange={(event) => { setLoginIdentifier(event.target.value); setNotice(""); }} autoCapitalize="none" autoCorrect="off" autoComplete="username" placeholder="Your WavoX username" required />
              </label>
              <label>Password
                <input type="password" autoComplete="current-password" value={loginPassword} onChange={(event) => { setLoginPassword(event.target.value); setNotice(""); }} required />
              </label>
            </>
          )}
          {notice && <div className="form-note" role={signup ? "alert" : "status"}>{notice}</div>}
          <button className="primary-btn" disabled={busy} type="submit">{busy ? "Working…" : signup ? "Create my account" : "Enter WavoX"}</button>
        </form>
        <button className="text-btn" onClick={() => { setNotice(""); setErrors({}); navigate(signup ? "/login" : "/signup"); }}>{signup ? "Already have an account? Log in" : "New here? Create an account"}</button>
      </section>
    </main>
  );
}
