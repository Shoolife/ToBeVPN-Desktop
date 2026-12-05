// «Ваш 2026 с ToBeVPN»: the account's year from the server
// (GET api/user/stats/yearly) and what the computer itself knows of it (the
// speed tests, the New Year secrets), for the summary's slides
// (components/YearSummary.tsx). As on the phone (newyear/YearSummary.kt):
// from 1 to 14 January by the computer's own clock and time zone (each at
// their own midnight), for those signed in with a subscription.
import { useSyncExternalStore } from "react";
import { ApiHttpError, getReferrals, getYearlyStats } from "../api/client";
import type { YearlyRewardDto, YearlyStatsDto } from "../api/types";
import { getAchievements, type AchievementId } from "./achievements";
import { syncSubscription } from "./auth";
import { getUserAvatarUrl } from "./avatar";
import { getUserProfile } from "./profileName";
import { applyPromocode } from "./promocodes";
import { newYearTimeTravel, serverNow } from "./serverTime";
import { getSpeedTestHistory } from "./speedTest";

const WINDOW_END_DAY_IN_JANUARY = 14;

/** Development without a time travel: any day, as if it were January. */
function preview(): boolean {
  return import.meta.env.DEV && !newYearTimeTravel();
}

/** 1–14 January (the computer's local date): the summary's days. */
export function yearSummaryDays(now = serverNow()): boolean {
  return preview() || (now.getMonth() === 0 && now.getDate() <= WINDOW_END_DAY_IN_JANUARY);
}

/** The year summed up: in January the one just gone. */
export function summaryYear(now = serverNow()): number {
  return now.getMonth() === 0 ? now.getFullYear() - 1 : now.getFullYear();
}

/** What the computer itself knows of the year. */
export interface LocalYear {
  speedTests: number;
  bestMbps: number;
  bestPingMs: number;
  achievements: AchievementId[];
  referralUrl: string | null;
  firstName: string | null;
  avatarUrl: string | null;
}

export type YearSummaryState =
  | { kind: "loading" }
  | { kind: "ready"; stats: YearlyStatsDto; local: LocalYear }
  /** Not linked to Telegram (403) or no such account (404). */
  | { kind: "noAccount" }
  | { kind: "failed" };

export type GiftState = "idle" | "activating" | "done" | "invalid" | "failed";

let state: YearSummaryState = { kind: "loading" };
let gift: GiftState = "idle";
let loading: Promise<void> | null = null;
let loadedOnce = false;
const listeners = new Set<() => void>();

function set(next: Partial<{ state: YearSummaryState; gift: GiftState }>): void {
  if (next.state) state = next.state;
  if (next.gift) gift = next.gift;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useYearSummary(): YearSummaryState {
  return useSyncExternalStore(subscribe, () => state, () => state);
}

export function useGiftState(): GiftState {
  return useSyncExternalStore(subscribe, () => gift, () => gift);
}

async function localYear(): Promise<LocalYear> {
  const year = summaryYear();
  let speedTests = 0;
  let bestMbps = 0;
  let bestPingMs = -1;
  for (const entry of getSpeedTestHistory()) {
    if (new Date(entry.timestampMillis).getFullYear() !== year) continue;
    speedTests += 1;
    if (entry.downloadMbps > bestMbps) bestMbps = entry.downloadMbps;
    if (entry.pingMs >= 0 && (bestPingMs < 0 || entry.pingMs < bestPingMs)) bestPingMs = entry.pingMs;
  }
  const [referralUrl, profile, avatarUrl] = await Promise.all([
    getReferrals(1, 0)
      .then((r) => r.data?.referral_url?.trim() || null)
      .catch(() => null),
    getUserProfile().catch(() => null),
    getUserAvatarUrl().catch(() => null),
  ]);
  // «Иван» of «Иван Зайчиков»; nothing if it is not a word.
  const first = profile?.name?.trim().split(/\s+/)[0] ?? null;
  return {
    speedTests,
    bestMbps,
    bestPingMs,
    achievements: getAchievements().map((a) => a.id),
    referralUrl,
    firstName: first && /\p{L}/u.test(first) && first.length <= 24 ? first : null,
    avatarUrl,
  };
}

/**
 * Fetches the year: once, as soon as the chip shows on Home, so the window
 * opens straight onto it; again only after a failure.
 */
export function loadYearSummary(force = false): Promise<void> {
  if (loading) return loading;
  if (loadedOnce && !force && state.kind !== "failed") return Promise.resolve();
  set({ state: { kind: "loading" } });
  loading = (async () => {
    try {
      const response = await getYearlyStats(summaryYear());
      const data = response.data;
      if (!response.success || !data) {
        set({ state: { kind: "failed" } });
        return;
      }
      set({ state: { kind: "ready", stats: data, local: await localYear() } });
      loadedOnce = true;
    } catch (error) {
      const status = error instanceof ApiHttpError ? error.status : 0;
      set({ state: status === 403 || status === 404 ? { kind: "noAccount" } : { kind: "failed" } });
    } finally {
      loading = null;
    }
  })();
  return loading;
}

// ------------------------------------------------------------ the gift ---

/**
 * Development only: made-up gifts to see the gift screen with each kind of
 * reward (VITE_NEWYEAR_GIFT=0..5 with a time travel). The real ones come
 * from the server and are not kept in this public repository; the list is
 * dropped from production builds.
 */
const DEBUG_GIFTS: YearlyRewardDto[] = import.meta.env.DEV
  ? ([
      ["TEST-GIFT-1", "👑 Пример подарка с длинным названием", "+21 день"],
      ["TEST-GIFT-2", "🐺 Пример подарка", "+14 дней"],
      ["TEST-GIFT-3", "🤝 Пример подарка", "+14 дней"],
      ["TEST-GIFT-4", "🔄 Пример подарка", "+10 дней"],
      ["TEST-GIFT-5", "🗓️ Пример подарка", "+7 дней"],
      ["TEST-GIFT-6", "🎁 Новогодний подарок", "+3 дня"],
    ] as const).map(([code, title, days]) => ({
      type: "promocode",
      code,
      title,
      description: `${days} к подписке и сброс использованного трафика`,
      expires_at: "2027-01-31T17:00:00Z",
      claimed: false,
    }))
  : [];

/** Development: which made-up gift (VITE_NEWYEAR_GIFT; a click on its emoji shows the next). */
let devGiftIndex = (() => {
  if (!import.meta.env.DEV) return -1;
  const raw = import.meta.env.VITE_NEWYEAR_GIFT as string | undefined;
  if (raw === undefined || raw === "") return -1;
  return Math.min(DEBUG_GIFTS.length - 1, Math.max(0, Number(raw) || 0));
})();

function debugGift(): YearlyRewardDto | null {
  return devGiftIndex >= 0 ? (DEBUG_GIFTS[devGiftIndex] ?? null) : null;
}

/** Development: the next made-up gift (false outside development or without one). */
export function nextDevGift(): boolean {
  if (!import.meta.env.DEV || devGiftIndex < 0 || state.kind !== "ready" || state.stats.reward) return false;
  devGiftIndex = (devGiftIndex + 1) % DEBUG_GIFTS.length;
  set({ state: { ...state }, gift: "idle" });
  return true;
}

/** The gift to show: the server's, or (development) a made-up one. */
export function giftOf(stats: YearlyStatsDto): YearlyRewardDto | null {
  return stats.reward ?? debugGift();
}

function markClaimed(): void {
  if (state.kind !== "ready" || !state.stats.reward) return;
  set({ state: { ...state, stats: { ...state.stats, reward: { ...state.stats.reward, claimed: true } } } });
}

/**
 * «Активировать новогодний подарок»: the reward's code through the app's own
 * promo-code activation (one request_id kept per code for a safe replay
 * after a lost answer). After a failure the summary is read again: it may
 * have gone through after all.
 */
export async function activateGift(): Promise<void> {
  if (state.kind !== "ready" || gift === "activating" || gift === "done") return;
  const reward = giftOf(state.stats);
  const code = reward?.code;
  if (!code) return;
  set({ gift: "activating" });
  if (!state.stats.reward) {
    // The made-up gift (development): nothing is sent.
    await new Promise((resolve) => window.setTimeout(resolve, 1200));
    set({ gift: "done" });
    return;
  }
  try {
    await applyPromocode(code);
    markClaimed();
    set({ gift: "done" });
    // It added days and reset the traffic.
    void syncSubscription({ force: true }).catch(() => undefined);
  } catch (error) {
    const invalid = error instanceof ApiHttpError && error.status === 400;
    let claimed = false;
    try {
      const again = await getYearlyStats(summaryYear());
      claimed = again.data?.reward?.claimed === true;
      if (claimed) markClaimed();
    } catch {
      // Could not tell: as it failed.
    }
    set({ gift: claimed ? "done" : invalid ? "invalid" : "failed" });
  }
}

// ------------------------------------------------- opening from elsewhere ---

/** «Открыть итоги года» in an announcement: Home opens the summary. */
export const OPEN_YEAR_SUMMARY_EVENT = "tobevpn-open-year-summary";

let openPending = false;

/** Asked from an announcement: kept until Home (coming back) takes it. */
export function requestOpenYearSummary(): void {
  openPending = true;
  window.dispatchEvent(new Event(OPEN_YEAR_SUMMARY_EVENT));
}

/** Home: whether the summary was asked for (and it is taken now). */
export function takeYearSummaryRequest(): boolean {
  const pending = openPending;
  openPending = false;
  return pending;
}
