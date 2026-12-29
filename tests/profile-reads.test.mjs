import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const src = fileURLToPath(new URL("../src/", import.meta.url));
// Earlier versions of the work tracker that nothing loads any more.
const UNUSED = new Set(["EmployeeWorkTracking.jsx", "EmployeeWorkTrackingV2.jsx", "EmployeeWorkTrackingV3.jsx"]);

test("the app never selects from the profiles table directly", () => {
  const offenders = [];
  let checked = 0;
  for (const name of readdirSync(src, { recursive: true })) {
    if (!/\.(jsx?|tsx?)$/.test(name) || UNUSED.has(name)) continue;
    const source = readFileSync(join(src, name), "utf8");
    checked += 1;
    // Every .from("profiles") must go straight to an update.
    for (const match of source.matchAll(/\.from\(\s*['"`]profiles['"`]\s*\)\s*\.(\w+)/g)) {
      if (match[1] !== "update") offenders.push(`${name}: .${match[1]}`);
    }
  }
  assert.ok(checked > 50);
  assert.deepEqual(offenders, []);
});

test("nothing loads the unused trackers", () => {
  for (const name of readdirSync(src, { recursive: true })) {
    if (!/\.(jsx?|tsx?)$/.test(name) || UNUSED.has(name)) continue;
    const source = readFileSync(join(src, name), "utf8");
    assert.doesNotMatch(source, /EmployeeWorkTracking(V2|V3)?(\.jsx)?['"]/, name);
  }
});

test("reading your own profile drops details the app doesn't use", async () => {
  // Load the helper without the real Supabase client.
  const source = readFileSync(join(src, "lib/profileReads.js"), "utf8").replace(/^import .*$/m, "const supabase = null;");
  const { readMyProfile } = await import(`data:text/javascript,${encodeURIComponent(source)}`);
  const row = { id: "1", username: "a", tier: "pro", is_admin: false, first_name: "A", last_name: "B", email: "c", birthday: "d", age: 9 };
  const ok = await readMyProfile({ rpc: async (name) => { assert.equal(name, "wavo_get_my_profile_v1"); return { data: row, error: null }; } });
  assert.deepEqual(ok, { data: { id: "1", username: "a", tier: "pro", is_admin: false }, error: null });
  const failed = await readMyProfile({ rpc: async () => ({ data: null, error: { message: "x" } }) });
  assert.equal(failed.data, null);
  assert.equal(failed.error.message, "x");
});
