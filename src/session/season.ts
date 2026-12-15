// The New Year decor: whether it is on, and where in the holidays we are.
// Everything seasonal (snow, the garland on the power button, the countdown)
// asks only this module, so the rules live in one place:
//   on = inside the holiday window, or the server says "newyear"
//        AND the server does not say "none"
//        AND the user has not switched the decor off in Settings.
// The window is the device's local date: 1 December to 14 January.
import { useSyncExternalStore } from "react";
import { getRemoteConfig } from "../api/client";
import { SERVER_TIME_EVENT, serverNow } from "./serverTime";

export type ServerSeason = "newyear" | "none" | null;
export type NewYearPhase = "countdown" | "celebrate";

const DECOR_KEY = "tobevpn_newyear_decor";
const OVERRIDE_KEY = "tobevpn_season_override";
/** The window: December 1st to January 14th, local time. */
const WINDOW_END_DAY_IN_JANUARY = 14;

let serverSeason: ServerSeason = null;
const listeners = new Set<() => void>();
let snapshot = computeActive();
/** Bumped on any change (the decor, a part, the outfit): for useNewYearParts. */
let version = 0;

function notify(): void {
  snapshot = computeActive();
  version += 1;
  applySeasonAttribute(snapshot);
  listeners.forEach((listener) => listener());
}

/** Inside 1 December – 14 January of the device's local date. */
export function inNewYearWindow(now = serverNow()): boolean {
  const month = now.getMonth();
  return month === 11 || (month === 0 && now.getDate() <= WINDOW_END_DAY_IN_JANUARY);
}

/** In January the New Year has come; any other time (the decor can be on
 *  early, from the server) counts down to the coming 1 January. */
export function newYearPhase(now = serverNow()): NewYearPhase {
  return now.getMonth() === 0 ? "celebrate" : "countdown";
}

/** Midnight of the coming 1 January, local time. */
export function nextNewYear(now = serverNow()): Date {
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
 * and the snow loader), the name in the top bar with the garland, what the
 * power button wears (and the hat on the logo in About), the frost on the
 * cards, the countdown (with Santa's workshop) and the splash's snow globe.
 */
export type NewYearPart =
  | "snow" | "logo" | "outfit" | "frost" | "countdown" | "splash"
  // The moments on the power button (the moon, the snow globe).
  | "scenes"
  // The secrets: their switches show only once each is found (newYearPartFound),
  // so the settings give none of them away.
  | "fireworks" | "snowballs" | "year_flip" | "about_hat" | "achievements_shown";
export const NEW_YEAR_PARTS: NewYearPart[] = [
  "snow", "logo", "outfit", "frost", "countdown", "splash", "scenes",
  "fireworks", "snowballs", "year_flip", "about_hat", "achievements_shown",
];
const partKey = (part: NewYearPart) => `tobevpn_newyear_${part}`;
const parts: Record<NewYearPart, boolean> = (() => {
  const read = (part: NewYearPart) => {
    try {
      return localStorage.getItem(partKey(part)) !== "off";
    } catch {
      return true;
    }
  };
  return Object.fromEntries(NEW_YEAR_PARTS.map((part) => [part, read(part)])) as Record<NewYearPart, boolean>;
})();

const FIREWORKS_FOUND_KEY = "tobevpn_newyear_found_fireworks";

/** The title's fireworks seen for the first time: their switch appears in the settings. */
export function markFireworksFound(): void {
  try {
    if (localStorage.getItem(FIREWORKS_FOUND_KEY)) return;
    localStorage.setItem(FIREWORKS_FOUND_KEY, "1");
  } catch {
    return;
  }
  notify();
}

/**
 * Whether a part's switch shows: the plain parts always; a secret only once
 * it is found (its achievement had, the fireworks seen), so the settings
 * give none of them away.
 */
export function newYearPartFound(part: NewYearPart, achieved: readonly string[]): boolean {
  switch (part) {
    case "fireworks":
      try {
        return localStorage.getItem(FIREWORKS_FOUND_KEY) === "1";
      } catch {
        return false;
      }
    case "snowballs":
      return achieved.includes("snowball");
    case "year_flip":
      return achieved.includes("year");
    case "about_hat":
      return achieved.includes("hat");
    case "achievements_shown":
      return achieved.length > 0;
    default:
      return true;
  }
}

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
  notify();
}

/** What the power button wears in the New Year decor. */
export type ButtonWear = "scarf" | "hat" | "furhat";
const WEAR_KEY = "tobevpn_newyear_button";
let wear: ButtonWear = (() => {
  try {
    // The New Year hat unless another was chosen.
    const saved = localStorage.getItem(WEAR_KEY);
    return saved === "hat" || saved === "scarf" ? saved : "furhat";
  } catch {
    return "furhat";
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
  notify();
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

function computeActive(now = serverNow()): boolean {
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
  // The frost is CSS: off on its own with this.
  if (active && parts.frost) document.documentElement.dataset.newyearFrost = "on";
  else delete document.documentElement.dataset.newyearFrost;
}

/** React: re-renders when anything about the decor changes (a part, the outfit). */
export function useNewYearParts(): number {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => version,
    () => 0,
  );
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
  window.addEventListener(SERVER_TIME_EVENT, notify);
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
export function daysToNewYear(now = serverNow()): number {
  return Math.max(1, Math.ceil((nextNewYear(now).getTime() - now.getTime()) / 86_400_000));
}

/**
 * From 00:00 on 1 December (the device's local time) to the New Year,
 * signed-in users with a paid plan are offered the decor once a season: a
 * window counting the days to the New Year with a button to turn on the
 * New Year mood. Not if they already have it on or have answered. (In
 * development the seasonal override stands in for December.)
 */
export function newYearOfferDue(plan: string, now = serverNow()): boolean {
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
export function markNewYearOfferAnswered(now = serverNow()): void {
  try {
    localStorage.setItem(OFFER_KEY, String(nextNewYear(now).getFullYear()));
  } catch {
    // Then it may be offered again next start.
  }
}

/**
 * Accepting the offer: the New Year mood, as it is meant to look: the dark
 * theme, every part on, the New Year hat on the button.
 */
export function acceptNewYearOffer(): void {
  for (const part of NEW_YEAR_PARTS) setNewYearPartEnabled(part, true);
  setNewYearButtonWear("furhat");
  markNewYearOfferAnswered();
  setNewYearDecorEnabled(true);
}
