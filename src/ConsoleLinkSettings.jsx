import { useEffect, useRef, useState } from "react";
import { Monitor, Shield } from "lucide-react";
import { supabase } from "./supabaseClient";
import { SUPABASE_URL } from "./lib/config";

// Test-only. Cannot appear on the live Wavo backend.
const testUrl = import.meta.env.VITE_WAVOX_DEVICE_TEST_URL;
const enabled = Boolean(testUrl && testUrl === SUPABASE_URL && !testUrl.includes("vwgfohrtgharvqcndruw"));
const messages = {
  unauthorized:"Sign in again to link a console.",
  invalid_request:"Enter the eight-character code shown on your console.",
  invalid_or_expired_code:"This code is incorrect, expired or already used.",
  rate_limited:"Too many attempts. Wait a minute and try again.",
  account_restricted:"This account cannot link a console.",
  age_restricted:"Console linking is not available for this account yet.",
  password_login_required:"Sign in to Wavo with your password to link a console.",
  mfa_required:"Two-step authentication is enabled. Use normal sign-in on the console when supported.",
  not_enabled:"Console linking is not available here yet.",
  temporarily_unavailable:"Cannot connect right now. Try again.",
};
async function invoke(name,body){
  const {data,error}=await supabase.functions.invoke(name,{body});
  if(error){
    let detail; try{detail=await error.context?.json();}catch{/* use generic message */}
    throw new Error(messages[detail?.error] || messages.temporarily_unavailable);
  }
  return data;
}
export default function ConsoleLinkSettings({userId}){
  if(!enabled) return null;
  return <><ConsoleLink key={"link:"+userId}/><MfaSettings key={"mfa:"+userId}/></>;
}
function ConsoleLink(){
  const [code,setCode]=useState("");
  const [review,setReview]=useState(null);
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState("");
  const lock=useRef(false);
  async function lookup(e){
    e.preventDefault(); if(lock.current)return;
    const entered=code.trim().toUpperCase();
    if(!/^[2-9A-HJ-NP-Z]{4}-?[2-9A-HJ-NP-Z]{4}$/.test(entered)){setNotice(messages.invalid_request);return;}
    lock.current=true;setBusy(true);setNotice("");
    try{
      const data=await invoke("device-info",{user_code:entered});
      if(!data?.device_name || !data?.created_at)throw new Error(messages.temporarily_unavailable);
      setReview({code:entered,name:data.device_name,time:data.created_at});
    }catch(e){setNotice(e.message);}finally{lock.current=false;setBusy(false);}
  }
  async function decide(approve){
    if(lock.current || !review)return;
    lock.current=true;setBusy(true);setNotice("");
    try{
      const result=await invoke("device-decide",{user_code:review.code,approve});
      if(result?.status!==(approve?"approved":"denied"))throw new Error(messages.temporarily_unavailable);
      setNotice(approve?"Approved. Continue on your console.":"Console sign-in cancelled.");
      setReview(null);setCode("");
    }catch(e){setReview(null);setNotice(e.message);}finally{lock.current=false;setBusy(false);}
  }
  return <section className="settings-card">
    <div className="settings-head"><Monitor size={21}/><div><strong>Link a console</strong><span>Sign in using the code on your console.</span></div></div>
    {review ? <div>
      <h3>Sign in this console?</h3>
      <p><strong style={{overflowWrap:"anywhere"}}>{review.name}</strong></p>
      <p>Code: {review.code}</p>
      <p>Requested: {new Date(review.time).toLocaleString()}</p>
      <p><strong>Only approve a console in front of you. WavoX will never send you a code.</strong></p>
      <button type="button" className="secondary-btn" disabled={busy} onClick={()=>decide(true)}>Approve</button>
      <button type="button" className="danger-soft" disabled={busy} onClick={()=>decide(false)}>Cancel</button>
    </div> : <form onSubmit={lookup}>
      <label>Console code<input value={code} onChange={e=>setCode(e.target.value.toUpperCase())} disabled={busy} placeholder="KXTP-4M7R" maxLength={9} autoCapitalize="characters" autoCorrect="off" spellCheck={false} autoComplete="off"/></label>
      <button type="submit" className="secondary-btn" disabled={busy}>{busy?"Checking…":"Continue"}</button>
    </form>}
    {notice && <p role="status">{notice}</p>}
  </section>;
}
function MfaSettings(){
  const [factors,setFactors]=useState(null);
  const [selected,setSelected]=useState(null);
  const [code,setCode]=useState("");
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState("");
  const lock=useRef(false);
  async function load(){
    const {data,error}=await supabase.auth.mfa.listFactors();
    if(error || !Array.isArray(data?.all)) {setFactors(null);setNotice("Could not check two-step authentication.");return;}
    setFactors(data.all.filter(f=>f.status==="verified"));
  }
  useEffect(()=>{void load();},[]);
  async function disable(e){
    e.preventDefault();
    if(!selected || !/^\d{6}$/.test(code) || lock.current)return;
    lock.current=true;setBusy(true);setNotice("");
    try{
      const {error:verifyError}=await supabase.auth.mfa.challengeAndVerify({factorId:selected.id,code});
      if(verifyError){setNotice("Verification failed. Check your authenticator code.");return;}
      const {error}=await supabase.auth.mfa.unenroll({factorId:selected.id});
      if(error){setNotice("Could not disable this factor. It may still be enabled.");return;}
      setSelected(null);
      setNotice("Authenticator removed.");
      await load();
    }catch{setNotice("Something went wrong. Check whether the factor is still enabled.");}
    finally{setCode("");lock.current=false;setBusy(false);}
  }
  return <section className="settings-card">
    <div className="settings-head"><Shield size={21}/><div><strong>Two-step authentication</strong><span>{factors===null?"Checking…":factors.length?"Enabled":"Not enabled"}</span></div></div>
    {factors===null && <button onClick={load} type="button" className="secondary-btn">Refresh status</button>}
    {selected ? <form onSubmit={disable}>
      <p>Enter a code from the authenticator you want to remove. This reduces account protection.</p>
      <label>Authenticator code<input value={code} onChange={e=>setCode(e.target.value.replace(/\D/g,"").slice(0,6))} autoComplete="one-time-code" inputMode="numeric" disabled={busy} maxLength={6}/></label>
      <button type="submit" className="danger-soft" disabled={busy || code.length!==6}>Verify and disable</button>
      <button type="button" className="secondary-btn" disabled={busy} onClick={()=>{setSelected(null);setCode("");}}>Keep enabled</button>
    </form> : factors?.map((factor)=><div key={factor.id}>
      <p>{factor.friendly_name || "Authenticator"}</p>
      {factor.factor_type==="totp" ? <button type="button" className="danger-soft" onClick={()=>{setSelected(factor);setNotice("");}}>Disable authenticator</button> : <p>Removal of this factor type is not yet supported here.</p>}
    </div>)}
    {notice && <p role="status">{notice}</p>}
  </section>;
}
