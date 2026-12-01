/**
 * The time from the app's server, not the computer's clock: moving the clock
 * must not change the New Year countdown, the holidays or the offer. Each
 * answer from the server carries its time (the Date header); it is tied to
 * the monotonic clock (performance.now(), which no clock change touches).
 * Until the first answer of a run, the last known difference from the
 * computer's clock; never synced, the computer's clock.
 */
const OFFSET_KEY = "tobevpn_server_time_offset";
export const SERVER_TIME_EVENT = "tobevpn-server-time";

let anchorServer = 0;
let anchorMono = 0;
let savedOffset = (() => {
  try {
    const value = Number(localStorage.getItem(OFFSET_KEY));
    return Number.isFinite(value) ? value : 0;
  } catch {
    return 0;
  }
})();

/** The server's time now (ms since the epoch), as best known. */
export function serverNowMs(): number {
  if (anchorMono) return anchorServer + (performance.now() - anchorMono);
  return Date.now() + savedOffset;
}

export function serverNow(): Date {
  return new Date(serverNowMs());
}

/** An answer from the server: its Date header. */
export function learnServerTime(dateHeader: string | null): void {
  if (!dateHeader) return;
  const server = Date.parse(dateHeader);
  if (!Number.isFinite(server) || server <= 0) return;
  anchorServer = server;
  anchorMono = performance.now();
  const offset = server - Date.now();
  if (Math.abs(offset - savedOffset) > 5000) {
    const far = Math.abs(offset - savedOffset) > 60_000;
    savedOffset = offset;
    // The computer's clock was well off: whether it is the holidays may now
    // read differently (season.ts listens).
    if (far) window.dispatchEvent(new Event(SERVER_TIME_EVENT));
    try {
      localStorage.setItem(OFFSET_KEY, String(Math.round(offset)));
    } catch {
      // Kept for this run.
    }
  }
}
