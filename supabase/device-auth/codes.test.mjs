import test from "node:test";
import assert from "node:assert/strict";
import { randomCodes, normalizeUserCode, rateLimitIp } from "../functions/_shared/wavox-device-codes.ts";
test("code formats, normalization and cryptographic device-code length",()=>{
  const devices=new Set(), users=new Set();
  for(let i=0;i<2000;i++){
    const {device,user,formatted}=randomCodes();
    assert.match(device,/^[a-f0-9]{64}$/);
    assert.match(user,/^[2-9A-HJ-NP-Z]{8}$/);
    assert.equal(normalizeUserCode(formatted),user);
    assert.equal(normalizeUserCode(formatted.toLowerCase()),user);
    assert(!devices.has(device));devices.add(device);
    users.add(user);
  }
  assert(users.size>1990);
});
test("rejects ambiguous and malformed codes",()=>{
  for(const code of [null,1,"AAAA-AAA0","AAAA-AAA1","AAAA-AAAI","AAAA-AAAO","AAAA--AAAA","AAAAAAAAA","AAAA AAAA","AAAAAAAA\u200b"]) assert.equal(normalizeUserCode(code),null);
});
test("rate-limit address groups IPv6 by /64 and rejects non-addresses",()=>{
  assert.equal(rateLimitIp(" 198.51.100.7 "),"198.51.100.7");
  assert.equal(rateLimitIp("2001:DB8:1:2:3:4:5:6"),"2001:db8:1:2::/64");
  assert.equal(rateLimitIp("2001:db8:1:2::9"),rateLimitIp("2001:db8:1:2:ffff::1"));
  assert.notEqual(rateLimitIp("2001:db8:1:2::9"),rateLimitIp("2001:db8:1:3::9"));
  assert.equal(rateLimitIp("::1"),"0:0:0:0::/64");
  assert.equal(rateLimitIp("::ffff:198.51.100.7"),"198.51.100.7");
  for(const v of [null,"","1.2.3","1.2.3.999","1.2.3.4, 5.6.7.8","::1]/x","1::2::3","abc"]) assert.equal(rateLimitIp(v),null);
});
