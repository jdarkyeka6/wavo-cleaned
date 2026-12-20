import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.105.4";

const corsHeaders = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, x-client-info, apikey, content-type",
  "access-control-allow-methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { ...corsHeaders, "content-type": "application/json; charset=utf-8" },
});

function getSecretKey() {
  const modern = Deno.env.get("SUPABASE_SECRET_KEYS");
  if (modern) {
    try {
      const parsed = JSON.parse(modern);
      if (parsed?.default) return parsed.default;
      const first = Object.values(parsed)[0];
      if (typeof first === "string") return first;
    } catch {}
  }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
}

function escapeIlike(value: string) {
  return value.replace(/([\\%_])/g, "\\$1");
}

async function sha256(value: string) {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const serviceKey = getSecretKey();
  if (!supabaseUrl || !serviceKey) return json({ error: "server_config" }, 500);

  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

  let body: any;
  try { body = await req.json(); }
  catch { return json({ error: "invalid_login", message: "Incorrect username or password." }, 400); }

  const username = String(body?.username || "").trim();
  const code = String(body?.code || "").trim().toUpperCase();

  if (!username || !/^WAVO-\d{8}$/.test(code)) {
    return json({ error: "invalid_login", message: "Incorrect username or password." }, 401);
  }

  const { data: matches } = await admin
    .from("profiles")
    .select("id,username,is_admin")
    .ilike("username", escapeIlike(username))
    .limit(2);

  if (!matches || matches.length !== 1) {
    return json({ error: "invalid_login", message: "Incorrect username or password." }, 401);
  }

  const target = matches[0];
  // Support passes never open admin accounts, even if one was created earlier.
  if (target.is_admin) {
    return json({ error: "invalid_login", message: "Incorrect username or password." }, 401);
  }
  const nowIso = new Date().toISOString();

  const { data: pass } = await admin
    .from("support_login_codes")
    .select("id,code_hash,created_by,expires_at,failed_attempts")
    .eq("target_user_id", target.id)
    .is("used_at", null)
    .gt("expires_at", nowIso)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!pass) return json({ error: "invalid_login", message: "Incorrect username or password." }, 401);

  const incomingHash = await sha256(code);
  if (incomingHash !== pass.code_hash) {
    const attempts = Number(pass.failed_attempts || 0) + 1;
    await admin
      .from("support_login_codes")
      .update({
        failed_attempts: attempts,
        ...(attempts >= 10 ? { used_at: nowIso } : {}),
      })
      .eq("id", pass.id)
      .is("used_at", null);
    return json({ error: "invalid_login", message: "Incorrect username or password." }, 401);
  }

  const { data: consumed, error: consumeError } = await admin
    .from("support_login_codes")
    .update({ used_at: nowIso })
    .eq("id", pass.id)
    .is("used_at", null)
    .gt("expires_at", nowIso)
    .select("id")
    .maybeSingle();

  if (consumeError || !consumed) {
    return json({ error: "invalid_login", message: "That support pass has already been used or expired." }, 401);
  }

  const { data: authUser, error: userError } = await admin.auth.admin.getUserById(target.id);
  const email = authUser?.user?.email;
  if (userError || !email) return json({ error: "session_failed", message: "Wavo could not start that support session." }, 500);

  const { data: linkData, error: linkError } = await admin.auth.admin.generateLink({ type: "magiclink", email });
  if (linkError || !linkData?.properties) {
    console.error("support pass generateLink", linkError);
    return json({ error: "session_failed", message: "Wavo could not start that support session." }, 500);
  }

  const properties: any = linkData.properties;
  let tokenHash = properties.hashed_token || properties.token_hash || "";
  if (!tokenHash && properties.action_link) {
    try { tokenHash = new URL(properties.action_link).searchParams.get("token") || ""; } catch {}
  }
  if (!tokenHash) return json({ error: "session_failed", message: "Wavo could not start that support session." }, 500);

  const { error: auditError } = await admin.from("admin_actions").insert({
    actor_id: pass.created_by,
    action: "use_support_pass",
    target_user_id: target.id,
    detail: `One-time support pass used for @${target.username}`,
  });
  if (auditError) console.error("support pass use audit", auditError);

  return json({ ok: true, tokenHash, type: "magiclink" });
});
