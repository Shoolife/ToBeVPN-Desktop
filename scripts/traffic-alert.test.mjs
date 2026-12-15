import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { rolldown } from "rolldown";

// trafficAlertPolicy.ts has no imports; rolldown compiles it, loaded from memory.
const modulePath = fileURLToPath(new URL("../src/session/trafficAlertPolicy.ts", import.meta.url));
const bundle = await rolldown({ input: modulePath, logLevel: "silent" });
const code = (await bundle.generate({ format: "esm" })).output[0].code;
await bundle.close();
const { evaluateTrafficLimitAlert, EMPTY_TRAFFIC_ALERT_STATE } = await import(
  `data:text/javascript;base64,${Buffer.from(code).toString("base64")}`
);

const GIB = 1024 ** 3;
const MIB = 1024 ** 2;

test("a limit flipping between sources (GiB, GB, missing) warns once", () => {
  let state = EMPTY_TRAFFIC_ALERT_STATE;
  let shown = 0;
  const limits = [3 * GIB, 3e9, 0];
  for (let i = 0; i < 60; i++) {
    const limit = limits[i % 3];
    const remaining = i % 2 === 0 ? 190 * MIB : 205 * MIB;
    const used = limit > 0 ? limit - remaining : 0;
    const r = evaluateTrafficLimitAlert(used, limit, state);
    state = r.state;
    if (r.thresholdToNotify !== null) shown++;
  }
  assert.equal(shown, 1);
});

test("a missing limit keeps what was warned about", () => {
  const warned = evaluateTrafficLimitAlert(2.8 * GIB, 3 * GIB, EMPTY_TRAFFIC_ALERT_STATE).state;
  assert.deepEqual(evaluateTrafficLimitAlert(0, 0, warned).state, warned);
});

test("a new period or a bigger plan warns again; a small change does not", () => {
  const warned = evaluateTrafficLimitAlert(2.8e9, 3e9, EMPTY_TRAFFIC_ALERT_STATE).state;
  assert.equal(evaluateTrafficLimitAlert(3.0e9, 3.2e9, warned).allowanceRenewed, false);
  const fresh = evaluateTrafficLimitAlert(0, 3e9, warned);
  assert.equal(fresh.allowanceRenewed, true);
  assert.equal(fresh.state.notifiedThresholdMask, 0);
  const bigger = evaluateTrafficLimitAlert(2.8e9, 50 * GIB, warned);
  assert.equal(bigger.allowanceRenewed, true);
});

test("the most urgent crossed threshold only", () => {
  const r = evaluateTrafficLimitAlert(0.97 * 10 * GIB, 10 * GIB, EMPTY_TRAFFIC_ALERT_STATE);
  assert.equal(r.thresholdToNotify, 5);
  assert.equal(evaluateTrafficLimitAlert(0.97 * 10 * GIB, 10 * GIB, r.state).thresholdToNotify, null);
});
