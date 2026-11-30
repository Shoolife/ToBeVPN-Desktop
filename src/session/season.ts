// The New Year decor: whether it is on, and where in the holidays we are.
// Everything seasonal (snow, the garland on the power button, the countdown)
// asks only this module, so the rules live in one place:
//   on = inside the holiday window, or the server says "newyear"
//        AND the server does not say "none"
//        AND the user has not switched the decor off in Settings.
// The window is the device's local date: 1 December to 14 January.
import { useSyncExternalStore } from "react";
import { getRemoteConfig } from "../api/client";

export type ServerSeason = "newyear" | "none" | null;
export type NewYearPhase = "countdown" | "celebrate";

const DECOR_KEY = "tobevpn_newyear_decor";
const OVERRIDE_KEY = "tobevpn_season_override";
/** The window: December 1st to January 14th, local time. */
const WINDOW_END_DAY_IN_JANUARY = 14;

let serverSeason: ServerSeason = null;
const listeners = new Set<() => void>();
let snapshot = computeActive();

function notify(): void {
  snapshot = computeActive();
  applySeasonAttribute(snapshot);
  listeners.forEach((listener) => listener());
}

/** Inside 1 December – 14 January of the device's local date. */
export function inNewYearWindow(now = new Date()): boolean {
  const month = now.getMonth();
  return month === 11 || (month === 0 && now.getDate() <= WINDOW_END_DAY_IN_JANUARY);
}

/** In January the New Year has come; any other time (the decor can be on
 *  early, from the server) counts down to the coming 1 January. */
export function newYearPhase(now = new Date()): NewYearPhase {
  return now.getMonth() === 0 ? "celebrate" : "countdown";
}

/** Midnight of the coming 1 January, local time. */
export function nextNewYear(now = new Date()): Date {
  return new Date(now.getFullYear() + 1, 0, 1, 0, 0, 0, 0);
}

/**
 * Off until the user turns it on: by accepting the offer on 1 December (see
 * newYearOfferDue) or with the switch in Settings.
 */
export function isNewYearDecorEnabledByUser(): boolean {
  try {
    return localStorage.getItem(DECOR_KEY) === "on";
  } catch {
    return false;
  }
}

/**
 * The New Year decor's parts, each of which can be turned off on its own
 * (the whole decor has its own switch above them): the snow (with the drifts
 * and the snow loader), the name in the top bar with the garland, and what
 * the power button wears.
 */
export type NewYearPart = "snow" | "logo" | "outfit";
const partKey = (part: NewYearPart) => `tobevpn_newyear_${part}`;
const parts: Record<NewYearPart, boolean> = (() => {
  const read = (part: NewYearPart) => {
    try {
      return localStorage.getItem(partKey(part)) !== "off";
    } catch {
      return true;
    }
  };
  return { snow: read("snow"), logo: read("logo"), outfit: read("outfit") };
})();

export function newYearPartEnabled(part: NewYearPart): boolean {
  return parts[part];
}

export function setNewYearPartEnabled(part: NewYearPart, enabled: boolean): void {
  parts[part] = enabled;
  try {
    if (enabled) localStorage.removeItem(partKey(part));
    else localStorage.setItem(partKey(part), "off");
  } catch {
    // The choice still applies for this run.
  }
}

/** What the power button wears in the New Year decor. */
export type ButtonWear = "scarf" | "hat" | "furhat";
const WEAR_KEY = "tobevpn_newyear_button";
let wear: ButtonWear = (() => {
  try {
    const saved = localStorage.getItem(WEAR_KEY);
    return saved === "hat" || saved === "furhat" ? saved : "scarf";
  } catch {
    return "scarf";
  }
})();

export function newYearButtonWear(): ButtonWear {
  return wear;
}

export function setNewYearButtonWear(next: ButtonWear): void {
  wear = next;
  try {
    localStorage.setItem(WEAR_KEY, next);
  } catch {
    // The choice still applies for this run.
  }
}

/** Sent when the decor is turned on from off: the snow starts afresh. */
export const NEW_YEAR_FRESH_EVENT = "tobevpn-newyear-fresh";

export function setNewYearDecorEnabled(enabled: boolean): void {
  const wasOn = isNewYearDecorEnabledByUser();
  if (enabled && !wasOn) {
    // Turned on: the snow begins to fall now, on bare ground; nothing kept
    // from an earlier time (old drifts, a snow loader called for them).
    try {
      localStorage.removeItem("tobevpn_snow_drifts");
    } catch {
      // Nothing saved to forget.
    }
    window.dispatchEvent(new Event(NEW_YEAR_FRESH_EVENT));
  }
  try {
    localStorage.setItem(DECOR_KEY, enabled ? "on" : "off");
  } catch {
    // The choice still applies for this run.
  }
  notify();
}

/**
 * Development only: `?season=newyear` / `?season=none` in the dev URL, the
 * same value in localStorage, or VITE_SEASON_OVERRIDE for `tauri dev`, to see
 * the decor outside the holidays.
 */
function developerOverride(): ServerSeason {
  // A test build (VITE_NEWYEAR_PREVIEW=1 at build time, never set for
  // releases) behaves as if it were already December.
  if (import.meta.env.VITE_NEWYEAR_PREVIEW === "1") return "newyear";
  if (!import.meta.env.DEV || typeof window === "undefined") return null;
  try {
    const value =
      new URLSearchParams(window.location.search).get("season") ??
      localStorage.getItem(OVERRIDE_KEY) ??
      (import.meta.env.VITE_SEASON_OVERRIDE as string | undefined) ??
      null;
    return value === "newyear" || value === "none" ? value : null;
  } catch {
    return null;
  }
}

function computeActive(now = new Date()): boolean {
  if (!isNewYearDecorEnabledByUser()) return false;
  const season = developerOverride() ?? serverSeason;
  if (season === "none") return false;
  return season === "newyear" || inNewYearWindow(now);
}

export function isNewYearDecorActive(): boolean {
  return snapshot;
}

function applySeasonAttribute(active: boolean): void {
  if (typeof document === "undefined") return;
  if (active) document.documentElement.dataset.season = "newyear";
  else delete document.documentElement.dataset.season;
}

/** React: re-renders when the decor turns on or off. */
export function useNewYearDecor(): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => snapshot,
    () => false,
  );
}

let configRequested = false;

/**
 * Applies the decor now and asks the server once per run for its season
 * flag (api/config "season"). Without the field, or offline, the date decides.
 * Also re-checks the date every hour, so the decor turns on and off by itself
 * in an app left running over 1 December or 14 January.
 */
export function startSeason(): void {
  // Development: VITE_NEWYEAR_RESET=1 starts as on a first 1 December (no
  // answer to the offer yet, the decor off, no snow kept), to try it again.
  if (import.meta.env.DEV && import.meta.env.VITE_NEWYEAR_RESET === "1" && !new URLSearchParams(window.location.search).has("keep")) {
    try {
      for (const key of [DECOR_KEY, "tobevpn_newyear_offer", "tobevpn_snow_drifts"]) localStorage.removeItem(key);
    } catch {
      // Nothing to reset.
    }
  }
  notify();
  if (configRequested) return;
  configRequested = true;
  window.setInterval(notify, 60 * 60 * 1000);
  void getRemoteConfig()
    .then((response) => {
      const value = response.data?.season;
      serverSeason = value === "newyear" || value === "none" ? value : null;
      notify();
    })
    .catch(() => {
      // Offline or an older server: the date decides.
    });
}

// ------------------------------------------------------------- the offer ---

const OFFER_KEY = "tobevpn_newyear_offer";

/** Whole days left until the coming 1 January, counting today. */
export function daysToNewYear(now = new Date()): number {
  return Math.max(1, Math.ceil((nextNewYear(now).getTime() - now.getTime()) / 86_400_000));
}

/**
 * From 00:00 on 1 December (the device's local time) to the New Year,
 * signed-in users with a paid plan are offered the decor once a season: a
 * window counting the days to the New Year with a button to turn on the
 * New Year mood. Not if they already have it on or have answered. (In
 * development the seasonal override stands in for December.)
 */
export function newYearOfferDue(plan: string, now = new Date()): boolean {
  if (plan !== "PAID" && plan !== "ADMIN") return false;
  if (isNewYearDecorEnabledByUser()) return false;
  const december = now.getMonth() === 11 || developerOverride() === "newyear";
  if (!december) return false;
  try {
    return localStorage.getItem(OFFER_KEY) !== String(nextNewYear(now).getFullYear());
  } catch {
    return false;
  }
}

/** The offer was answered (either way): not again until next December. */
export function markNewYearOfferAnswered(now = new Date()): void {
  try {
    localStorage.setItem(OFFER_KEY, String(nextNewYear(now).getFullYear()));
  } catch {
    // Then it may be offered again next start.
  }
}

/**
 * Accepting the offer: the New Year mood, as it is meant to look: the dark
 * theme, snow, the scarf on the button and the garland on the name.
 */
export function acceptNewYearOffer(): void {
  setNewYearPartEnabled("snow", true);
  setNewYearPartEnabled("logo", true);
  setNewYearPartEnabled("outfit", true);
  setNewYearButtonWear("scarf");
  markNewYearOfferAnswered();
  setNewYearDecorEnabled(true);
}
