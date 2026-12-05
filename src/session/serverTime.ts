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

// Development only: a time travel for the New Year, to see the holidays as
// users will (VITE_NEWYEAR_TIME="2026-12-31 23:59:30", the computer's local
// time). The clock runs on from that moment; see season.ts for the rest.
const travel = (() => {
  if (!import.meta.env.DEV) return null;
  const raw = import.meta.env.VITE_NEWYEAR_TIME as string | undefined;
  if (!raw) return null;
  const at = new Date(raw.replace(" ", "T")).getTime();
  return Number.isFinite(at) ? { at, mono: performance.now() } : null;
})();

/** Development: a time travel is on (the "as if December" preview is off then). */
export function newYearTimeTravel(): boolean {
  return travel !== null;
}

/** The server's time now (ms since the epoch), as best known. */
export function serverNowMs(): number {
  if (travel) return travel.at + (performance.now() - travel.mono);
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
