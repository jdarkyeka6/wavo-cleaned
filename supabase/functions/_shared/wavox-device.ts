import { createClient } from "npm:@supabase/supabase-js@2.105.4";
type Endpoint = "start" | "info" | "decide" | "poll";
import { randomCodes, normalizeUserCode, rateLimitIp, signedInWithPassword } from "./wavox-device-codes.ts";
const cors = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, x-client-info, apikey, content-type",
  "access-control-allow-methods": "POST, OPTIONS",
  "cache-control": "no-store",
};
function json(body: unknown, status = 200, extra: Record<string,string> = {}) {
  return new Response(JSON.stringify(body), { status, headers: {...cors, "content-type":"application/json; charset=utf-8", ...extra} });
}
const err = (error: string, status: number, extra: Record<string,string> = {}) => json({error},status,extra);
function secretKey() {
  try {
    const keys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}");
    if (typeof keys.default === "string") return keys.default;
  } catch { /* legacy key fallback */ }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
}
const hex = (b: Uint8Array) => Array.from(b,x=>x.toString(16).padStart(2,"0")).join("");
async function hmac(pepper: string, domain: string, value: string) {
  const key = await crypto.subtle.importKey("raw",new TextEncoder().encode(pepper),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
  return hex(new Uint8Array(await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(domain+":"+value))));
}
async function adminClient() {
  const url = Deno.env.get("SUPABASE_URL") || "";
  const key = secretKey();
  if (!url || key.length < 32) return null;
  // Derived from the server-only key, so there is no extra secret to store or lose.
  // Rotating that key only invalidates codes that are still waiting.
  const pepper = await hmac(key,"wavox-device-pepper","v1");
  return {db:createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}}),pepper};
}
type DB = NonNullable<Awaited<ReturnType<typeof adminClient>>>["db"];
async function eligible(db: DB, uid: string): Promise<{email: string} | {error: string}> {
  const [{data: auth,error: authErr},{data:p,error:pErr},{data:i,error:iErr},{data:m,error:mErr}] = await Promise.all([
    db.auth.admin.getUserById(uid),
    db.from("profiles").select("banned,banned_until").eq("id",uid).maybeSingle(),
    db.from("account_identity").select("date_of_birth,guardian_acknowledged_at").eq("user_id",uid).maybeSingle(),
    db.auth.admin.mfa.listFactors({userId:uid}),
  ]);
  if (authErr || pErr || iErr || mErr || !m) throw new Error("eligibility_unavailable");
  const u=auth?.user;
  if (!u || !p || !u.email || !u.email_confirmed_at || u.is_anonymous ||
      u.banned_until && Date.parse(u.banned_until)>Date.now() ||
      p.banned || p.banned_until && Date.parse(p.banned_until)>Date.now()) return {error:"account_restricted"};
  // Do not trust editable auth metadata or public-profile age. Accounts from before
  // private birth dates are asked once in the app; under-12s cannot use the console yet.
  const dob = i?.date_of_birth;
  if (!i) return {error:"birth_date_needed"};
  if (!dob || !/^\d{4}-\d{2}-\d{2}$/.test(dob)) return {error:"age_restricted"};
  const today = new Date();
  const adultMonthDay = new Date(Date.UTC(today.getUTCFullYear()-12,today.getUTCMonth(),today.getUTCDate())).toISOString().slice(0,10);
  if (dob > adultMonthDay) return {error:"age_restricted"};
  // Magic-link verify creates AAL1; never bypass a verified factor.
  if (!Array.isArray(m.factors)) throw new Error("mfa_unavailable");
  if (m.factors.some(f=>f.status==="verified")) return {error:"mfa_required"};
  return {email:u.email};
}
function ipFromGateway(req: Request) {
  // Hosted Supabase sits behind Cloudflare, which sets this header itself and does not
  // pass on a client's own value. Only a local stack should override the name.
  return rateLimitIp(req.headers.get(Deno.env.get("WAVOX_DEVICE_TRUSTED_IP_HEADER") || "cf-connecting-ip"));
}
async function rate(db: DB, bucket: string, max: number) {
  const {data,error}=await db.rpc("wavox_device_limit",{p_bucket:bucket,p_max:max});
  if (error || typeof data !== "boolean") throw new Error("rate_unavailable");
  return data;
}
async function bodyOf(req: Request) {
  // Bound body size even on chunked requests.
  const reader=req.body?.getReader();
  if(!reader) throw new Error("invalid_request");
  const chunks: Uint8Array[]=[]; let total=0;
  try {
    for(;;) {
      const {done,value}=await reader.read(); if(done) break;
      total+=value.length; if(total>4096){await reader.cancel();throw new Error("invalid_request");}
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes=new Uint8Array(total); let pos=0;
  for(const c of chunks){bytes.set(c,pos);pos+=c.length;}
  const b=JSON.parse(new TextDecoder().decode(bytes));
  if(!b || typeof b!=="object" || Array.isArray(b)) throw new Error("invalid_request");
  return b;
}
export function handler(endpoint: Endpoint) {
  return async (req: Request) => {
    if(req.method==="OPTIONS") return new Response(null,{status:204,headers:cors});
    if(req.method!=="POST") return err("method_not_allowed",405);
    const config=await adminClient();
    if(!config) return err("not_enabled",503);
    const ip=ipFromGateway(req);
    if(!ip) return err("not_enabled",503);
    const {db,pepper}=config;
    try {
      const ipHash=await hmac(pepper,"ip",ip);
      const rateName=endpoint==="start"?"start":endpoint==="poll"?"poll":"usercode";
      const ipMax=endpoint==="start"?12:endpoint==="poll"?120:15;
      const limited=()=>err("rate_limited",429,{"retry-after":"60"});
      const globalOk=()=>rate(db,"global:"+rateName,endpoint==="poll"?5000:300);
      // Per-address first: requests refused here must not spend the shared budget,
      // or a single address could lock every console out.
      if(!await rate(db,rateName+":ip:"+ipHash,ipMax)) return limited();
      // Global guard limits table growth and distributed requests. Human-code
      // endpoints spend it only after sign-in and the per-user limit (below).
      if(rateName!=="usercode" && !await globalOk()) return limited();
      let b;
      try{b=await bodyOf(req);}catch{return err("invalid_request",400);}
      if(endpoint==="start"){
        const name=typeof b.device_name==="string"?b.device_name.trim():"";
        if(!name || name.length>64 || /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(name)) return err("invalid_request",400);
        for(let n=0;n<4;n++){
          const {device,user,formatted}=randomCodes();
          const [device_hash,user_hash]=await Promise.all([hmac(pepper,"device",device),hmac(pepper,"user",user)]);
          const {error}=await db.from("wavox_device_codes").insert({device_hash,user_hash,device_name:name});
          if(!error) {
            // Best effort: expired rows are already unusable, this only bounds storage.
            await db.rpc("wavox_device_cleanup",{p_limit:100}).then(()=>{},()=>{});
            return json({device_code:device,user_code:formatted,expires_in:600,interval:5});
          }
          if(error.code!=="23505") throw new Error("create_failed");
        }
        return err("temporarily_unavailable",503);
      }
      if(endpoint==="poll"){
        if(typeof b.device_code!=="string" || !/^[0-9a-f]{64}$/.test(b.device_code)) return err("invalid_request",400);
        const {data,error}=await db.rpc("wavox_device_poll",{p_device_hash:await hmac(pepper,"device",b.device_code)});
        if(error || !data?.status) throw new Error("poll_failed");
        if(data.status!=="claimed") return json(data);
        // The code was already consumed by the database. Never retry issuance,
        // even if the connection fails. A new device code is required instead.
        try {
          const policy=await eligible(db,data.user_id);
          if("error" in policy) return json({status:"denied"});
          if(Date.parse(data.expires_at)<=Date.now()) return json({status:"expired"});
          const {data:link,error:linkErr}=await db.auth.admin.generateLink({type:"magiclink",email:policy.email});
          if(linkErr || link?.user?.id!==data.user_id || !link?.properties?.hashed_token) return err("restart_required",503);
          if(Date.parse(data.expires_at)<=Date.now()) return json({status:"expired"});
          return json({status:"approved",token_hash:link.properties.hashed_token});
        } catch { return err("restart_required",503); }
      }
      const bearer=req.headers.get("authorization")?.match(/^Bearer (.+)$/i)?.[1];
      if(!bearer) return err("unauthorized",401);
      const {data:auth,error:authErr}=await db.auth.getUser(bearer);
      if(authErr || !auth?.user || auth.user.is_anonymous) return err("unauthorized",401);
      const uid=auth.user.id;
      if(!await rate(db,"usercode:user:"+await hmac(pepper,"uid",uid),10) || !await globalOk())
        return limited();
      const userCode=normalizeUserCode(b.user_code);
      if(!userCode || endpoint==="decide" && typeof b.approve!=="boolean") return err("invalid_request",400);
      const user_hash=await hmac(pepper,"user",userCode);
      // Cancelling does not grant access; require an authenticated user but allow it
      // when the account is ineligible for approval.
      if(endpoint==="info" || b.approve===true){
        // Support-pass and console sessions come from one-time links. Neither may
        // mint further consoles: a support visit would outlive its pass, and one
        // lost console could keep adding new ones. getUser verified this token above.
        if(!signedInWithPassword(bearer)) return err("password_login_required",403);
        const policy=await eligible(db,uid);
        if("error" in policy) return err(policy.error,403);
      }
      if(endpoint==="info"){
        const {data,error}=await db.from("wavox_device_codes").select("device_name,created_at")
          .eq("user_hash",user_hash).eq("state","pending").gt("expires_at",new Date().toISOString()).maybeSingle();
        if(error) throw new Error("info_failed");
        if(!data) return err("invalid_or_expired_code",404);
        return json(data);
      }
      const {data,error}=await db.rpc("wavox_device_decide",{p_user_hash:user_hash,p_user_id:uid,p_approve:b.approve});
      if(error) throw new Error("decide_failed");
      if(data!==true) return err("invalid_or_expired_code",404);
      return json({status:b.approve?"approved":"denied"});
    } catch { return err("temporarily_unavailable",503); }
  };
}
