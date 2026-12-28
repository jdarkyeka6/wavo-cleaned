import test from "node:test";
import assert from "node:assert/strict";
import { completedSessionSeconds, createForegroundSessionTracker } from "../src/lib/foregroundSession.js";

test("duration is rounded down, ignores visits under 30 seconds and caps at two hours", () => {
  assert.equal(completedSessionSeconds(0, 29999), null);
  assert.equal(completedSessionSeconds(0, 30000), 30);
  assert.equal(completedSessionSeconds(0, 89999), 60);
  assert.equal(completedSessionSeconds(0, 99 * 3600000), 7200);
  assert.equal(completedSessionSeconds(10, 2), null);
});

test("multiple show/hide events never double-count; hidden time is not included", () => {
  let clock = 0;
  const reports = [];
  const tracker = createForegroundSessionTracker({ now: () => clock, report: (seconds) => reports.push(seconds) });
  tracker.show();
  clock = 10000;
  tracker.show();
  clock = 65000;
  tracker.hide();
  tracker.hide();
  clock = 100000;
  tracker.show();
  clock = 160000;
  tracker.hide();
  assert.deepEqual(reports, [60, 60]);
});

test("opting out, changing accounts or unmounting discards the in-progress episode", () => {
  let clock = 0;
  const reports = [];
  const tracker = createForegroundSessionTracker({ now: () => clock, report: (seconds) => reports.push(seconds) });
  tracker.show();
  clock = 120000;
  tracker.cancel();
  tracker.hide();
  assert.deepEqual(reports, []);
});
