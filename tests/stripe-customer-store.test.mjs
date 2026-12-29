import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { getStripeCustomerId, saveStripeCustomerId } from "../server/stripeCustomerStore.js";

const USER = "00000000-0000-4000-8000-000000000001";
function fakeAdmin({ stored = null, readError = null, writeError = null } = {}) {
  const saved = [];
  const query = {
    select: () => query,
    eq: (column, value) => { assert.deepEqual([column, value], ["user_id", USER]); return query; },
    maybeSingle: async () => ({ data: stored && { stripe_customer_id: stored }, error: readError }),
    upsert: async (row) => { saved.push(row); return { error: writeError }; },
  };
  return { saved, from: (table) => { assert.equal(table, "wavo_billing_customer_links"); return query; } };
}

test("uses the private ID and ignores the old column", async () => {
  const admin = fakeAdmin({ stored: "cus_private" });
  assert.equal(await getStripeCustomerId(admin, USER, "cus_old"), "cus_private");
  assert.equal(admin.saved.length, 0);
});
test("copies an old-column ID into the private table", async () => {
  const admin = fakeAdmin();
  assert.equal(await getStripeCustomerId(admin, USER, "cus_old"), "cus_old");
  assert.equal(admin.saved[0].stripe_customer_id, "cus_old");
});
test("returns null when the user has never paid", async () => {
  assert.equal(await getStripeCustomerId(fakeAdmin(), USER, null), null);
});
test("stops when the private table can't be read or written", async () => {
  await assert.rejects(getStripeCustomerId(fakeAdmin({ readError: { code: "X" } }), USER, "cus_old"));
  await assert.rejects(saveStripeCustomerId(fakeAdmin({ writeError: { code: "X" } }), USER, "cus_new"));
});
test("rejects bad input", async () => {
  await assert.rejects(saveStripeCustomerId(fakeAdmin(), USER, "nope"));
  await assert.rejects(getStripeCustomerId(fakeAdmin(), ""));
});
test("the server APIs never write Stripe IDs to profiles", () => {
  for (const file of ["checkout", "cancel-subscription"]) {
    const source = readFileSync(new URL(`../api/${file}.js`, import.meta.url), "utf8");
    assert.doesNotMatch(source, /update\(\{\s*stripe_customer_id/);
    assert.match(source, /getStripeCustomerId\(admin, user\.id/);
  }
});
