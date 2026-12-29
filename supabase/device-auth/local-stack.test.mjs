// Real Supabase Auth, gateway and Edge Runtime on a LOCAL `supabase start` stack only. See README step 7.
// Needs API_URL, PUBLISHABLE_KEY and SECRET_KEY from `supabase status -o env`.
import test from "node:test";
import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
const { API_URL:url, PUBLISHABLE_KEY:key, SECRET_KEY:secret } = process.env;
if (!url || !key || !secret || !["localhost","127.0.0.1"].includes(new URL(url).hostname)) throw new Error("Local Supabase stack only");
async function api(path,{body,bearer,apikey=key,headers={},method="POST"}={}) {
  const r=await fetch(url+path,{method,headers:{apikey,"content-type":"application/json",...(bearer?{authorization:"Bearer "+bearer}:{}),...headers},...(body?{body:JSON.stringify(body)}:{})});
  const text=await r.text(); return {status:r.status,...(text?JSON.parse(text):{})};
}
const fn=(name,body,bearer,headers)=>api("/functions/v1/device-"+name,{body,bearer,headers});
const admin=(path,body,method)=>api(path,{body,method,apikey:secret});
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const password="Synthetic-"+randomUUID();
async function person({dob="1990-01-01"}={}) {
  const email=randomUUID()+"@example.test";
  const u=await admin("/auth/v1/admin/users",{email,password,email_confirm:true}); assert.equal(u.status,200);
  assert.equal((await admin("/rest/v1/profiles",{id:u.id})).status,201);
  if(dob) assert.equal((await admin("/rest/v1/account_identity",{user_id:u.id,date_of_birth:dob})).status,201);
  const s=await api("/auth/v1/token?grant_type=password",{body:{email,password}}); assert.equal(s.status,200);
  return {id:u.id,email,token:s.access_token};
}
async function linkSession(email) {
  const l=await admin("/auth/v1/admin/generate_link",{type:"magiclink",email});
  const s=await api("/auth/v1/verify",{body:{token_hash:l.hashed_token,type:"email"}}); assert.equal(s.status,200);
  return s.access_token;
}
const start=async()=>{const c=await fn("start",{device_name:"Local console"});assert.equal(c.status,200);return c;};
const approve=(c,bearer)=>fn("decide",{user_code:c.user_code,approve:true},bearer);
// Local-only: fresh rate limit windows between cases.
const reset=()=>admin("/rest/v1/wavox_device_limits?bucket=neq.x",undefined,"DELETE");
const it=(name,run)=>test(name,async()=>{await reset();await run();});

it("a console signs in as the approver, and its session cannot approve another",async()=>{
  const p=await person(), c=await start(); assert.equal((await approve(c,p.token)).status,"approved");
  await wait(5200); const got=await fn("poll",{device_code:c.device_code}); assert.equal(got.status,"approved");
  const s=await api("/auth/v1/verify",{body:{token_hash:got.token_hash,type:"email"}});
  assert.equal(s.status,200); assert.equal(s.user.id,p.id);
  assert.equal((await approve(await start(),s.access_token)).error,"password_login_required");
});
it("a support-pass style session cannot approve",async()=>{
  const p=await person(); assert.equal((await approve(await start(),await linkSession(p.email))).error,"password_login_required");
});
it("a signed-out session cannot approve",async()=>{
  const p=await person(); await api("/auth/v1/logout?scope=global",{bearer:p.token});
  assert.equal((await approve(await start(),p.token)).error,"unauthorized");
});
it("missing birth dates and under-12s are refused",async()=>{
  const c=await start(), y=new Date().getUTCFullYear();
  const p=await person({dob:null}); assert.equal((await approve(c,p.token)).error,"birth_date_needed");
  assert.equal((await approve(c,(await person({dob:(y-10)+"-01-01"})).token)).error,"age_restricted");
  // Saving it once through the real API unlocks the same code. A one-time-link session may not.
  const save=async(token,p_date)=>(await fetch(url+"/rest/v1/rpc/wavo_save_birth_date",{method:"POST",headers:{apikey:key,"content-type":"application/json",authorization:"Bearer "+token},body:JSON.stringify({p_date})})).json();
  assert.equal(await save(await linkSession(p.email),"1990-01-01"),"password_login_required");
  assert.equal(await save(p.token,"1990-01-01"),"saved"); assert.equal(await save(p.token,"1980-01-01"),"already_saved");
  assert.equal((await approve(c,p.token)).status,"approved");
});
it("a ban after approval stops the console",async()=>{
  const p=await person(), c=await start(); await approve(c,p.token);
  assert.equal((await admin("/auth/v1/admin/users/"+p.id,{ban_duration:"24h"},"PUT")).status,200);
  await wait(5200); assert.equal((await fn("poll",{device_code:c.device_code})).status,"denied");
});
it("a real authenticator blocks approval",async()=>{
  const p=await person();
  const f=await api("/auth/v1/factors",{body:{factor_type:"totp"},bearer:p.token}); assert.equal(f.status,200);
  const c=await api("/auth/v1/factors/"+f.id+"/challenge",{bearer:p.token});
  const bits=[...f.totp.secret.replace(/=+$/,"")].map(x=>"ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(x).toString(2).padStart(5,"0")).join("");
  const raw=Buffer.from(bits.match(/.{8}/g).map(b=>parseInt(b,2))), n=Buffer.alloc(8); n.writeBigUInt64BE(BigInt(Math.floor(Date.now()/30000)));
  const h=createHmac("sha1",raw).update(n).digest(), code=String((h.readUInt32BE(h[19]&15)&0x7fffffff)%1e6).padStart(6,"0");
  const v=await api("/auth/v1/factors/"+f.id+"/verify",{body:{challenge_id:c.id,code},bearer:p.token}); assert.equal(v.status,200);
  assert.equal((await approve(await start(),v.access_token)).error,"mfa_required");
});
it("the full client flow in integration.test.mjs passes",async()=>{
  const p=await person();
  const r=spawnSync(process.execPath,[new URL("./integration.test.mjs",import.meta.url).pathname],{encoding:"utf8",env:{...process.env,TEST_SUPABASE_URL:url,CONFIRMED_ISOLATED_TEST_URL:url,TEST_SUPABASE_PUBLISHABLE_KEY:key,TEST_WAVOX_ACCESS_TOKEN:p.token}});
  assert.equal(r.status,0,r.stderr); assert.match(r.stdout,/PASS/);
});
