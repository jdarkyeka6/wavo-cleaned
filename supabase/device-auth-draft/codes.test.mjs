import test from "node:test";
import assert from "node:assert/strict";
import { randomCodes, normalizeUserCode } from "../functions/_shared/wavox-device-codes.ts";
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
