// Runs the real handlers against the real migration in a throwaway LOCAL Postgres.
// Supabase Auth itself is faked here, so real token exchange is NOT covered.
// WAVOX_LOCAL_PG_URL=postgresql://postgres@127.0.0.1:5432/postgres node --test supabase/device-auth/
import test, { before, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { registerHooks } from "node:module";

const pgUrl = process.env.WAVOX_LOCAL_PG_URL;
const skip = pgUrl ? false : "set WAVOX_LOCAL_PG_URL to a local Postgres to run";
if (pgUrl && !["localhost","127.0.0.1"].includes(new URL(pgUrl).hostname)) throw new Error("WAVOX_LOCAL_PG_URL must be local");
const dbName = "wavox_test_" + randomUUID().replaceAll("-","");
const dbUrl = pgUrl && Object.assign(new URL(pgUrl),{pathname:"/"+dbName}).href;

// Values are passed as psql variables (:'name'), never joined into SQL text.
function sql(text, vars = {}, url = dbUrl) {
  return new Promise((resolve,reject) => {
    const args = [url,"-XqAt","-v","ON_ERROR_STOP=1","-v","VERBOSITY=verbose"];
    for (const [k,v] of Object.entries(vars)) args.push("-v",k+"="+v);
    const p = spawn("psql",args); let out="", bad="";
    p.stdout.on("data",d=>out+=d); p.stderr.on("data",d=>bad+=d);
    p.on("error",reject);
    p.on("close",c=>c===0?resolve(out.trim()):reject(Object.assign(new Error(bad),{code:bad.match(/ERROR:\s+(\w{5}):/)?.[1]})));
    p.stdin.end(text);
  });
}
const asService = text => "set role service_role;\n" + text;
const wrap = async (fn) => { try { return {data:await fn(),error:null}; } catch(e) { return {data:null,error:{code:e.code,message:e.message}}; } };

const users = new Map(), tokens = new Map();
let links = [], onLink = null, cleanupFails = false;
const rpcSql = {
  wavox_device_limit: "select public.wavox_device_limit(:'p_bucket',:'p_max'::int)",
  wavox_device_decide: "select public.wavox_device_decide(:'p_user_hash',:'p_user_id'::uuid,:'p_approve'::boolean)",
  wavox_device_poll: "select public.wavox_device_poll(:'p_device_hash')",
  wavox_device_cleanup: "select public.wavox_device_cleanup(:'p_limit'::int)",
};
const parse = s => s==="t"?true:s==="f"?false:s===""?null:JSON.parse(s);
function table(name) {
  const eq = {};
  const q = {
    select:()=>q, eq:(k,v)=>{eq[k]=v;return q;}, gt:()=>q,
    insert:row=>wrap(()=>sql(asService("insert into public.wavox_device_codes(device_hash,user_hash,device_name) values(:'device_hash',:'user_hash',:'device_name')"),row)),
    maybeSingle:()=>wrap(async()=>{
      if (name==="profiles") return users.get(eq.id)?.profile ?? null;
      if (name==="account_identity") return users.get(eq.user_id)?.identity ?? null;
      return parse(await sql(asService("select to_jsonb(x) from (select device_name,created_at from public.wavox_device_codes where user_hash=:'h' and state='pending' and expires_at>clock_timestamp()) x"),{h:eq.user_hash}));
    }),
  };
  return q;
}
globalThis.__wavoxClient = () => ({
  rpc:(name,args)=>name==="wavox_device_cleanup"&&cleanupFails?Promise.reject(new Error("down")):wrap(async()=>parse(await sql(asService(rpcSql[name]),args))),
  from:table,
  auth:{
    getUser:async t=>tokens.has(t)?{data:{user:users.get(tokens.get(t)).auth},error:null}:{data:null,error:{message:"bad"}},
    admin:{
      getUserById:async id=>({data:{user:users.get(id)?.auth??null},error:null}),
      mfa:{listFactors:async({userId})=>({data:{factors:users.get(userId)?.factors??[]},error:null})},
      generateLink:async({email})=>{
        links.push(email); if(onLink) return onLink();
        const u=[...users.values()].find(u=>u.auth.email===email);
        return {data:{user:u.auth,properties:{hashed_token:"hash-"+links.length}},error:null};
      },
    },
  },
});
registerHooks({resolve:(s,c,next)=>s.startsWith("npm:@supabase/supabase-js")
  ? {url:"data:text/javascript,export const createClient=(...a)=>globalThis.__wavoxClient(...a)",shortCircuit:true} : next(s,c)});
const env = {SUPABASE_URL:"http://test.invalid",SUPABASE_SERVICE_ROLE_KEY:"fake-key-".repeat(5)};
globalThis.Deno = {env:{get:k=>env[k]}};
const { handler } = await import("../functions/_shared/wavox-device.ts");

const call = async (endpoint,body,{token,ip="198.51.100.1"}={}) => {
  const r = await handler(endpoint)(new Request("http://x/",{method:"POST",body:JSON.stringify(body),headers:{"cf-connecting-ip":ip,...(token?{authorization:"Bearer "+token}:{})}}));
  return {status:r.status,...await r.json()};
};
const jwt = (uid,method) => { const t=["h",Buffer.from(JSON.stringify({sub:uid,amr:[{method,timestamp:1}],n:randomUUID()})).toString("base64url"),"s"].join("."); tokens.set(t,uid); return t; };
async function person(over={}) {
  const id=randomUUID();
  users.set(id,{auth:{id,email:id+"@wavo.app",email_confirmed_at:"2026-01-01T00:00:00Z",...over.auth},profile:{banned:false,banned_until:null},identity:"identity" in over?over.identity:{date_of_birth:"1990-01-01"},factors:over.factors??[]});
  await sql("insert into auth.users values(:'id')",{id});
  return {id,token:jwt(id,over.method??"password")};
}
const start = (ip) => call("start",{device_name:"Test console"},{ip});
const ready = () => sql("update public.wavox_device_codes set next_poll_at=clock_timestamp()-interval '1 second'");
const expire = () => sql("update public.wavox_device_codes set expires_at=clock_timestamp()-interval '1 second'");
const approve = (c,p,o={}) => call("decide",{user_code:c.user_code,approve:true},{token:p.token,...o});
const poll = c => call("poll",{device_code:c.device_code});

before(async()=>{ if(skip) return;
  await sql("create database "+dbName,{},pgUrl);
  await sql(`do $$ begin
    if not exists(select from pg_roles where rolname='anon') then create role anon; end if;
    if not exists(select from pg_roles where rolname='authenticated') then create role authenticated; end if;
    if not exists(select from pg_roles where rolname='service_role') then create role service_role bypassrls; end if; end $$;
    create schema auth; create table auth.users(id uuid primary key);
    create function auth.jwt() returns jsonb language sql stable as $f$ select nullif(current_setting('request.jwt.claims',true),'')::jsonb $f$;
    create function auth.uid() returns uuid language sql stable as $f$ select (auth.jwt()->>'sub')::uuid $f$;
    grant usage on schema auth to anon, authenticated;
    create schema private; create table private.profile_details(user_id uuid primary key references auth.users(id) on delete cascade, birthday date);
    create table public.account_identity(user_id uuid primary key references auth.users(id) on delete cascade, first_name text not null check (char_length(first_name) between 1 and 50), date_of_birth date not null);`);
  await sql(await readFile(new URL("../migrations/20261229073000_console_device_sign_in.sql",import.meta.url),"utf8"));
});
beforeEach(async()=>{ if(skip) return; users.clear();tokens.clear();links=[];onLink=null;cleanupFails=false;
  await sql("truncate public.wavox_device_codes, public.wavox_device_limits; delete from auth.users"); });
after(async()=>{ if(!skip) await sql("drop database if exists "+dbName+" with (force)",{},pgUrl); });
const it = (name,fn) => test(name,{skip},fn);

it("approve, collect once, then the code is dead",async()=>{
  const p=await person(), c=await start();
  assert.equal(c.status,200);
  assert.equal((await call("info",{user_code:c.user_code},p)).device_name,"Test console");
  assert.equal((await poll(c)).status,"slow_down");
  await ready(); assert.equal((await poll(c)).status,"pending");
  assert.equal((await approve(c,p)).status,"approved");
  await ready(); const got=await poll(c);
  assert.deepEqual([got.status,got.token_hash],["approved","hash-1"]);
  await ready(); assert.equal((await poll(c)).status,"expired");
  assert.equal((await approve(c,p)).error,"invalid_or_expired_code");
  assert.deepEqual(links,[p.id+"@wavo.app"]);
});
it("raw codes are never stored",async()=>{
  const c=await start(), rows=await sql("select to_jsonb(c) from public.wavox_device_codes c");
  assert(!rows.includes(c.device_code)); assert(!rows.includes(c.user_code.replace("-","")));
});
it("simultaneous approvals and polls each have one winner",async()=>{
  const people=await Promise.all(Array.from({length:8},()=>person())), c=await start();
  const a=await Promise.all(people.map((p,i)=>approve(c,p,{ip:"198.51.100."+(10+i)})));
  assert.equal(a.filter(r=>r.status==="approved").length,1);
  await ready(); const r=await Promise.all(Array.from({length:10},()=>poll(c)));
  assert.equal(r.filter(x=>x.token_hash).length,1); assert.equal(links.length,1);
  assert.equal(links[0],people[a.findIndex(x=>x.status==="approved")].id+"@wavo.app");
});
it("denial is final",async()=>{
  const p=await person(), c=await start();
  assert.equal((await call("decide",{user_code:c.user_code,approve:false},p)).status,"denied");
  assert.equal((await approve(c,p)).error,"invalid_or_expired_code");
  await ready(); assert.equal((await poll(c)).status,"denied"); assert.equal(links.length,0);
});
it("codes last ten minutes, and expired ones cannot be seen, approved or collected",async()=>{
  const p=await person(), c=await start();
  assert.equal(await sql("select extract(epoch from expires_at-created_at)::int from public.wavox_device_codes"),"600");
  await expire();
  assert.equal((await call("info",{user_code:c.user_code},p)).error,"invalid_or_expired_code");
  assert.equal((await approve(c,p)).error,"invalid_or_expired_code");
  await ready(); assert.equal((await poll(c)).status,"expired");
});
it("an approval lapses within two minutes and never extends the code",async()=>{
  const p=await person(), c=await start(); await approve(c,p);
  const left=()=>sql("select extract(epoch from max(expires_at)-clock_timestamp()) from public.wavox_device_codes").then(Number);
  assert(await left()<=120 && await left()>110);
  await expire(); await ready(); assert.equal((await poll(c)).status,"expired"); assert.equal(links.length,0);
  await sql("delete from public.wavox_device_codes");
  const d=await start(); await sql("update public.wavox_device_codes set expires_at=clock_timestamp()+interval '20 seconds'");
  await approve(d,p); assert(await left()<=20);
});
it("only a password sign-in can view or approve a code",async()=>{
  const p=await person(), c=await start();
  for (const method of ["otp","magiclink","recovery","anonymous"]) {
    const token=jwt(p.id,method);
    assert.equal((await call("info",{user_code:c.user_code},{token})).error,"password_login_required");
    assert.equal((await approve(c,{token})).error,"password_login_required");
  }
  const bare="h."+Buffer.from("{}").toString("base64url")+".s"; tokens.set(bare,p.id);
  assert.equal((await approve(c,{token:bare},{ip:"198.51.100.9"})).error,"password_login_required");
  assert.equal(await sql("select state from public.wavox_device_codes"),"pending");
});
it("signed-out, forged and anonymous callers are refused",async()=>{
  const c=await start(), a=await person({auth:{is_anonymous:true}});
  for (const token of [undefined,"forged",a.token]) assert.equal((await call("decide",{user_code:c.user_code,approve:true},{token})).error,"unauthorized");
});
it("ineligible accounts are refused at approval",async()=>{
  const c=await start(), y=new Date().getUTCFullYear();
  const cases=[[{identity:null},"birth_date_needed"],[{identity:{date_of_birth:(y-10)+"-01-01"}},"age_restricted"],
    [{factors:[{status:"verified"}]},"mfa_required"],[{auth:{email_confirmed_at:null}},"account_restricted"],
    [{auth:{banned_until:"2999-01-01T00:00:00Z"}},"account_restricted"]];
  for (const [over,error] of cases) assert.equal((await approve(c,await person(over))).error,error);
});
it("a ban or new second factor after approval stops the sign-in",async()=>{
  for (const change of [u=>{u.profile.banned=true;},u=>{u.factors=[{status:"verified"}];}]) {
    const p=await person(), c=await start(); await approve(c,p); change(users.get(p.id));
    await ready(); assert.equal((await poll(c)).status,"denied");
  }
  assert.equal(links.length,0);
});
it("a failed or mismatched sign-in link burns the code",async()=>{
  for (const result of [{data:null,error:{message:"x"}},{data:{user:{id:randomUUID()},properties:{hashed_token:"other"}},error:null}]) {
    const p=await person(), c=await start(); await approve(c,p); onLink=()=>result;
    await ready(); const r=await poll(c); assert.equal(r.error,"restart_required"); assert(!r.token_hash);
    await ready(); assert.equal((await poll(c)).status,"expired");
  }
});
// Freeze the window start ahead of the clock so a minute boundary cannot reset counts mid-test.
const pin = () => sql("update public.wavox_device_limits set window_start=date_trunc('minute',clock_timestamp())+interval '5 minutes'");
it("guessing is limited per account across addresses",async()=>{
  const p=await person(), got=[];
  for (let i=0;i<12;i++) { got.push((await call("info",{user_code:"AAAA-AAAA"},{token:p.token,ip:"203.0.113."+i})).status); if(!i) await pin(); }
  assert.deepEqual(got,[...Array(10).fill(404),429,429]);
});
it("one address cannot spend the shared budget, nor can signed-out callers",async()=>{
  for (let i=0;i<20;i++) { await start("2001:db8:1:2::"+i.toString(16)); if(!i) await pin(); }
  const hits=k=>sql("select coalesce(max(hits),0) from public.wavox_device_limits where bucket=:'k'",{k}).then(Number);
  assert.equal(await hits("global:start"),12);
  assert.equal((await start("2001:db8:1:3::1")).status,200);
  for (let i=0;i<5;i++) await call("info",{user_code:"AAAA-AAAA"});
  assert.equal(await hits("global:usercode"),0);
});
it("bad device names are rejected",async()=>{
  for (const device_name of ["","  ","x".repeat(65),"a\u202eb","a\nb","a\u2028b","a\ud800",5]) assert.equal((await call("start",{device_name})).error,"invalid_request");
});
it("start clears old rows, keeps live ones, and survives a cleanup failure",async()=>{
  await start(); await sql("update public.wavox_device_codes set expires_at=clock_timestamp()-interval '2 hours'; insert into public.wavox_device_limits values('old',now()-interval '2 hours',1)");
  const live=await start();
  assert.equal(await sql("select count(*) from public.wavox_device_codes"),"1");
  assert.equal(await sql("select count(*) from public.wavox_device_limits where bucket='old'"),"0");
  await ready(); assert.equal((await poll(live)).status,"pending");
  cleanupFails=true; assert.equal((await start()).status,200);
});
it("app users cannot reach the tables or functions directly",async()=>{
  for (const role of ["anon","authenticated"]) for (const q of ["select * from public.wavox_device_codes","select * from public.wavox_device_limits",
    "select public.wavox_device_poll('x')","select public.wavox_device_decide('x',gen_random_uuid(),true)","select public.wavox_device_limit('x',1)","select public.wavox_device_cleanup(1)",...(role==="anon"?["select public.wavo_save_birth_date('1990-01-01')"]:[])])
    await assert.rejects(sql("set role "+role+";"+q),{code:"42501"});
});
it("stays off without its server key or a gateway address",async()=>{
  const key=env.SUPABASE_SERVICE_ROLE_KEY;
  try { env.SUPABASE_SERVICE_ROLE_KEY=""; assert.equal((await start()).error,"not_enabled"); } finally { env.SUPABASE_SERVICE_ROLE_KEY=key; }
  for (const ip of ["","spoof","1.2.3.4, 5.6.7.8"]) assert.equal((await start(ip)).error,"not_enabled");
});
const saveDate=(id,date,claims={amr:[{method:"password"}]})=>sql("select set_config('request.jwt.claims',:'c',false) \\g /dev/null\nset role authenticated;\nselect public.wavo_save_birth_date(nullif(:'d','')::date)",{c:JSON.stringify({sub:id,...claims}),d:date});
const ago=y=>{const d=new Date();d.setUTCFullYear(d.getUTCFullYear()-y);return d.toISOString().slice(0,10);};
const stored=id=>sql("select date_of_birth from public.account_identity where user_id=:'id'",{id});
it("a birth date is saved once and never changed",async()=>{
  const p=await person(), other=await person();
  assert.equal(await saveDate(p.id,"1990-05-06"),"saved");
  assert.equal(await saveDate(p.id,"1980-01-01"),"already_saved");
  assert.equal(await stored(p.id),"1990-05-06"); assert.equal(await stored(other.id),"");
});
it("impossible dates, support visits and anonymous callers save nothing",async()=>{
  const p=await person();
  for (const d of ["",ago(7),ago(121),"2999-01-01"]) assert.equal(await saveDate(p.id,d),"invalid_date");
  for (const amr of [undefined,[],[{method:"otp"}]]) assert.equal(await saveDate(p.id,"1990-01-01",{amr}),"password_login_required");
  await assert.rejects(saveDate(p.id,"1990-01-01",{is_anonymous:true,amr:[{method:"password"}]}),{code:"28000"});
  assert.equal(await stored(p.id),"");
});
it("an account known to be under 12 cannot become older",async()=>{
  const p=await person(); await sql("insert into private.profile_details values(:'id',:'d')",{id:p.id,d:ago(10)});
  assert.equal(await saveDate(p.id,"1990-01-01"),"contact_support"); assert.equal(await stored(p.id),"");
  assert.equal(await saveDate(p.id,ago(10)),"saved");
});
