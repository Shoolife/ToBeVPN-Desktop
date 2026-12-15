// The New Year achievements had: scaring the thief off in Santa's workshop,
// finding Santa (he winks when tapped in their window). A badge in the
// account card's corner in Settings opens their list.
import { useSyncExternalStore } from "react";
import { serverNowMs } from "./serverTime";

export type AchievementId =
  | "thief" | "santa" | "hat" | "speed"
  // As on the phone: the year turned over in About, snowballs at the avatar,
  // the sleigh across the moon, three volleys of fireworks, the snow swept.
  | "year" | "snowball" | "miracle" | "salute" | "sweep";

export interface Achievement {
  id: AchievementId;
  /** When it was earned (ms since the epoch; 0 when not known). */
  earnedAt: number;
}

const KEYS: Record<AchievementId, string> = {
  thief: "tobevpn_newyear_achievement_thief",
  santa: "tobevpn_newyear_achievement_santa",
  hat: "tobevpn_newyear_achievement_hat",
  speed: "tobevpn_newyear_achievement_speed",
  year: "tobevpn_newyear_achievement_year",
  snowball: "tobevpn_newyear_achievement_snowball",
  miracle: "tobevpn_newyear_achievement_miracle",
  salute: "tobevpn_newyear_achievement_salute",
  sweep: "tobevpn_newyear_achievement_sweep",
};
const ORDER: AchievementId[] = ["thief", "santa", "hat", "speed", "year", "snowball", "miracle", "salute", "sweep"];

/** Whether it is had already. */
export function hasAchievement(id: AchievementId): boolean {
  return snapshot.some((a) => a.id === id);
}
const listeners = new Set<() => void>();

function read(): Achievement[] {
  const list: Achievement[] = [];
  for (const id of ORDER) {
    try {
      const value = localStorage.getItem(KEYS[id]);
      if (!value) continue;
      // Older runs kept "1"; now the time it was earned.
      const at = value === "1" ? 0 : Number(value);
      list.push({ id, earnedAt: Number.isFinite(at) ? at : 0 });
    } catch {
      // No storage: none.
    }
  }
  return list;
}

let snapshot = read();

/** Earns an achievement: true the first time only. */
export function unlockAchievement(id: AchievementId): boolean {
  if (snapshot.some((a) => a.id === id)) return false;
  try {
    localStorage.setItem(KEYS[id], String(Math.round(serverNowMs())));
  } catch {
    return false;
  }
  snapshot = read();
  listeners.forEach((listener) => listener());
  return true;
}

export function unlockThiefAchievement(): boolean {
  return unlockAchievement("thief");
}

/** React: the achievements had, re-rendering when one is earned. */
/** The achievements had, as they are now. */
export function getAchievements(): Achievement[] {
  return snapshot;
}

export function useAchievements(): Achievement[] {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => snapshot,
    () => [],
  );
}

// An achievement earned away from its own screen (the speed tests): the app
// shows its card over whatever screen is open (AchievementToast).
let justEarned: AchievementId | null = null;
const earnedListeners = new Set<() => void>();

function announce(id: AchievementId | null) {
  justEarned = id;
  earnedListeners.forEach((listener) => listener());
}

export function earnedShown(): void {
  announce(null);
}

export function useJustEarned(): AchievementId | null {
  return useSyncExternalStore(
    (listener) => {
      earnedListeners.add(listener);
      return () => earnedListeners.delete(listener);
    },
    () => justEarned,
    () => null,
  );
}

/** Earned away from its own window: the first time, its card slides in (AchievementToast). */
export function unlockAndAnnounce(id: AchievementId): boolean {
  if (!unlockAchievement(id)) return false;
  announce(id);
  return true;
}

/** Speed tests in the history for "Speed demon". */
export const SPEED_TESTS_FOR_ACHIEVEMENT = 10;

/** A speed test saved, `tests` in the history now: at 10, "Speed demon" (the first time; its card shown). */
export function speedTestSaved(tests: number, newYearActive: boolean): void {
  if (tests < SPEED_TESTS_FOR_ACHIEVEMENT || !newYearActive) return;
  if (unlockAchievement("speed")) announce("speed");
}
