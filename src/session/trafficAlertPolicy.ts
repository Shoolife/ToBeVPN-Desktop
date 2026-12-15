// When to warn that the traffic is running out (20, 10 and 5 % left), as on
// the phone (TrafficLimitAlertPolicy.kt). Pure: tested on its own.

const THRESHOLDS = [
  { percent: 20, mask: 1 },
  { percent: 10, mask: 1 << 1 },
  { percent: 5, mask: 1 << 2 },
] as const;

const ONE_GIB = 1024 * 1024 * 1024;

export interface TrafficLimitAlertState {
  limitBytes: number;
  lastUsedBytes: number;
  notifiedThresholdMask: number;
}

export const EMPTY_TRAFFIC_ALERT_STATE: TrafficLimitAlertState = { limitBytes: 0, lastUsedBytes: 0, notifiedThresholdMask: 0 };

/**
 * Selects at most one alert for an observation. If usage jumps over several
 * boundaries between syncs, only the most urgent crossed boundary is shown
 * and the less urgent ones are marked as handled.
 *
 * The thresholds already warned about are forgotten only when the allowance
 * is really renewed: the traffic left grows by at least max(1 GiB, 5% of the
 * limit) — a new period or a bigger plan. The limit is written by several
 * sources that can disagree a little (GB against GiB, a counter a sync
 * behind), so it flips back and forth between syncs; a flip is not a new
 * allowance, and neither is a missing or zero limit for a moment, which
 * leaves the history as it was. (Treating any change of the limit as a new
 * period repeated the same warning on every sync.)
 */
export function evaluateTrafficLimitAlert(
  usedBytes: number,
  limitBytes: number,
  previous: TrafficLimitAlertState,
): { state: TrafficLimitAlertState; thresholdToNotify: number | null; allowanceRenewed: boolean } {
  if (!(limitBytes > 0)) return { state: previous, thresholdToNotify: null, allowanceRenewed: false };

  const used = Math.min(Math.max(0, usedBytes), limitBytes);
  const remaining = limitBytes - used;
  let renewed = false;
  if (previous.limitBytes > 0) {
    const previousRemaining = Math.max(0, previous.limitBytes - previous.lastUsedBytes);
    const tolerance = Math.max(ONE_GIB, Math.floor(Math.max(limitBytes, previous.limitBytes) / 20));
    renewed = remaining - previousRemaining >= tolerance;
  }
  const startingMask = renewed ? 0 : previous.notifiedThresholdMask;
  const remainingRatio = remaining / limitBytes;
  const reached = THRESHOLDS.filter((threshold) => remainingRatio <= threshold.percent / 100);
  const reachedMask = reached.reduce((mask, threshold) => mask | threshold.mask, 0);
  const newlyReached = reached.filter((threshold) => (startingMask & threshold.mask) === 0);
  const thresholdToNotify = newlyReached.length > 0
    ? Math.min(...newlyReached.map((threshold) => threshold.percent))
    : null;

  return {
    state: { limitBytes, lastUsedBytes: used, notifiedThresholdMask: startingMask | reachedMask },
    thresholdToNotify,
    allowanceRenewed: renewed,
  };
}
