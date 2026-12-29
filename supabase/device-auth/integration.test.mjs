// Run only on a separate test project with a synthetic eligible account.
import assert from "node:assert/strict";
const url=process.env.TEST_SUPABASE_URL;
const key=process.env.TEST_SUPABASE_PUBLISHABLE_KEY;
const token=process.env.TEST_WAVOX_ACCESS_TOKEN;
if(!url || !key || !token || url.includes("vwgfohrtgharvqcndruw") ||
   url!==process.env.CONFIRMED_ISOLATED_TEST_URL) throw new Error("Set and confirm the isolated test URL and synthetic user credentials");
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function api(path,body,bearer,method="POST"){
  const r=await fetch(url+path,{method,headers:{apikey:key,"content-type":"application/json",...(bearer?{authorization:"Bearer "+bearer}:{})},...(method==="GET"?{}:{body:JSON.stringify(body)})});
  const data=await r.json();return {status:r.status,data};
}
const fn=(name,body,bearer)=>api("/functions/v1/device-"+name,body,bearer);
const start=async()=>{
  const r=await fn("start",{device_name:"Synthetic test console"});
  assert.equal(r.status,200);
  assert.match(r.data.device_code,/^[0-9a-f]{64}$/);
  assert.match(r.data.user_code,/^[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/);
  assert.equal(r.data.interval,5);assert.equal(r.data.expires_in,600);return r.data;
};
const first=await start();
assert.equal((await fn("info",{user_code:first.user_code})).status,401);
const info=await fn("info",{user_code:first.user_code},token);
assert.equal(info.status,200);
assert.deepEqual(Object.keys(info.data).sort(),["created_at","device_name"]);
assert.equal(info.data.device_name,"Synthetic test console");
await wait(5100);
assert.equal((await fn("poll",{device_code:first.device_code})).data.status,"pending");
const slow=await fn("poll",{device_code:first.device_code});
assert.equal(slow.data.status,"slow_down");assert.equal(slow.data.interval,10);
assert.equal((await fn("decide",{user_code:first.user_code,approve:false},token)).data.status,"denied");
assert.equal((await fn("poll",{device_code:first.device_code})).data.status,"denied");
const next=await start();
const approvals=await Promise.all(Array.from({length:4},()=>fn("decide",{user_code:next.user_code,approve:true},token)));
assert.equal(approvals.filter(r=>r.status===200 && r.data.status==="approved").length,1);
assert.equal(approvals.filter(r=>r.status===404 && r.data.error==="invalid_or_expired_code").length,3);
await wait(5100);
const polls=await Promise.all(Array.from({length:8},()=>fn("poll",{device_code:next.device_code})));
const wins=polls.filter(r=>r.status===200 && r.data.status==="approved");
assert.equal(wins.length,1);
assert(polls.filter(r=>r.data.status!=="approved").every(r=>!r.data.token_hash));
const hash=wins[0].data.token_hash;assert.equal(typeof hash,"string");
const identity=await api("/auth/v1/user",null,token,"GET");assert.equal(identity.status,200);
const verified=await api("/auth/v1/verify",{token_hash:hash,type:"email"});
assert.equal(verified.status,200);
assert.equal(verified.data.user.id,identity.data.id);
assert.notEqual(verified.data.access_token,token);
// A console's own session must not be able to view or approve another console.
const other=await start();
for(const [name,body] of [["info",{user_code:other.user_code}],["decide",{user_code:other.user_code,approve:true}]]){
  const refused=await fn(name,body,verified.data.access_token);
  assert.equal(refused.status,403);assert.equal(refused.data.error,"password_login_required");
}
assert.notEqual((await api("/auth/v1/verify",{token_hash:hash,type:"email"})).status,200);
assert.equal((await fn("poll",{device_code:next.device_code})).data.status,"expired");
for(const bearer of [undefined,token]){
  const read=await api("/rest/v1/wavox_device_codes?select=device_hash",null,bearer,"GET");
  assert(read.status>=400 || Array.isArray(read.data)&&read.data.length===0);
  const rpc=await api("/rest/v1/rpc/wavox_device_poll",{p_device_hash:"0".repeat(64)},bearer);
  assert(rpc.status>=400);
}
console.log("PASS: pending, slow_down, deny, auth, concurrent approval, concurrent one-time redemption, independent session, OTP replay and client DB access.");
