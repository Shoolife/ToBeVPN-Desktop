// Higher-level operations on top of the API client + local session.
// Mirrors the Kotlin AuthRepository on the TV/phone clients.
import {
  ApiHttpError,
  renewDeviceSession,
  checkAuthStatus,
  checkTvPairingStatus,
  createTvPairing,
  ensureDeviceSession,
  getCurrentPlan,
  getDevices as apiGetDevices,
  getNodes as apiGetNodes,
  getPurchasePlans as apiGetPurchasePlans,
  getUserByTelegramId,
  logoutDevice,
  requestAuth,
  registerDevice,
  saveEmail as apiSaveEmail,
  unlinkDevice,
} from "../api/client";
import type {
  AuthStatusDto,
  CurrentPlanDto,
  DeviceUnlinkResponseDto,
  LinkedDevicesDto,
  PanelNodeDto,
  PanelUserDto,
  PurchasePlansDto,
  TvPairStatusDto,
} from "../api/types";
import {
  clearDeviceSession,
  clearIdentity,
  applySessionSecrets,
  getSession,
  getSessionGeneration,
  getSessionSecrets,
  hasValidRefreshToken,
  invalidateSessionWork,
  isDemoSession,
  markDemoIdentity,
  markLinkedIdentity,
  subscribeSession,
  updateSession,
  type Session,
  type UserPlan,
} from "./store";
import {
  clearSecureSession,
  loadSecureSession,
  saveSecureSession,
} from "./secureSession";
import {
  disconnectVpn,
  getActiveVpnReconnectServer,
  reconnectVpnWithFreshSubscription,
} from "./vpnState";
import { isBrowserPreviewRuntime } from "./browserPreview";
import { dismissPaymentSuccess, notifyPaymentSucceeded } from "./notifications";
import {
  fetchSubscriptionProfile,
  pingSubscriptionUrl,
  type SubscriptionProfileResult,
} from "./subscriptionPinger";
import { getDeviceFingerprint } from "./fingerprint";
import { recordDiagnosticEvent } from "./diagnostics";
import { mergePanelUserUuid } from "./panelIdentity";
import { assignServerIds, PROTOCOL_HYSTERIA2, PROTOCOL_VLESS, stableServerId } from "./serverSelection";

const DEVICE_TYPE = "desktop";
const PLATFORM = "Desktop";
const STARTUP_SESSION_TIMEOUT_MS = 4_500;
const STARTUP_SUBSCRIPTION_TIMEOUT_MS = 4_500;
const TELEGRAM_BOT_NAME = "meow_meow_vpn_bot";

let cachedHostname: string | null = null;

// Subscription refresh throttling. The interval comes from the panel's
// `profile-update-interval` header (read by pingSubscriptionUrl); we cache
// it in localStorage along with the last successful sync so quick re-mounts
// of the home/server screens don't each trigger their own panel hit.
const SUB_SYNC_AT_KEY = "tobevpn_sub_sync_at_v1";
const SUB_INTERVAL_KEY = "tobevpn_sub_interval_ms_v1";
const LEGACY_SUB_URL_CACHE_KEY = "tobevpn_subscription_url_v1";
const SUB_URL_CACHE_KEY = "tobevpn_subscription_url_v2";
const BLOCKED_SUBSCRIPTION_KEY = "tobevpn_blocked_subscription_v1";
// A forced-update decision belongs to the installed build. Changing the key
// with the app version prevents an already-updated client from inheriting the
// previous build's persisted block before its first subscription refresh.
const UPDATE_REQUIRED_KEY = `tobevpn_minimum_version_required_${__APP_VERSION__}`;
const SUBSCRIPTION_ACCESS_EVENT = "tobevpn:subscription-access-changed";
const LEGACY_PENDING_PURCHASE_KEY = "tobevpn_pending_purchase_v1";
const PENDING_PURCHASE_KEY = "tobevpn_pending_purchase_v2";
const PENDING_AUTH_TOKEN_KEY = "tobevpn_pending_auth_token_v1";
const VPN_SERVERS_EVENT = "tobevpn:vpn-servers-changed";
// 12h matches the default surfaced in the panel's "subscription
// auto-refresh" panel field. Used until the first successful ping
// returns a `profile-update-interval` value.
const DEFAULT_SUB_INTERVAL_MS = 12 * 60 * 60 * 1000;

const PURCHASE_REFRESH_ACTIVE_WINDOW_MS = 2 * 60 * 1000;
const PURCHASE_REFRESH_TOTAL_WINDOW_MS = 10 * 60 * 1000;
const PURCHASE_REFRESH_INTERVAL_MS = 3_000;
const PURCHASE_REFRESH_SLOW_INTERVAL_MS = 30_000;
const PURCHASE_PENDING_MAX_AGE_MS = 30 * 60 * 1000;
const PERSISTED_TIMESTAMP_FUTURE_TOLERANCE_MS = 60_000;
const SERVER_METADATA_TIMEOUT_MS = 250;

// Single in-flight syncSubscription. Concurrent callers (vpnState.connectVpn,
// HomeScreen useEffect, manual refresh) all await the same promise.
let syncInFlight: Promise<void> | null = null;
let syncInFlightGeneration: number | null = null;
/** When the last successful sync of this account finished (performance.now()). */
let lastSyncDone: { generation: number; at: number } | null = null;
/**
 * Sign-in syncs and Home then forces one more on mount, a second later: a
 * sync this fresh already has what the next one would fetch.
 */
const SYNC_REUSE_MS = 5_000;
/** The account the device was last reported for, and when. */
let lastDeviceRegistration: { telegramId: number | null; at: number } | null = null;
/** Sign-in, subscription syncs and the VPN start all report the device. */
const DEVICE_REGISTRATION_REUSE_MS = 60_000;
let pendingPurchaseRefresh: Promise<void> | null = null;
let pendingPurchaseRefreshGeneration: number | null = null;
let pendingPurchaseMemory: PendingPurchaseState | null = null;
let vpnServersMemoryCache: {
  shortUuid: string;
  servers: VpnServer[];
} | null = null;
let vpnServersCacheGeneration = 0;

interface PendingPurchaseState {
  startedAt: number;
  deviceId: string;
  telegramId: number;
  baselinePlan: UserPlan | null;
  baselineExpiresAt: number | null;
}

interface SessionWorkIdentity {
  generation: number;
  deviceId: string;
  telegramId: number | null;
}

function captureSessionWorkIdentity(): SessionWorkIdentity {
  const session = getSession();
  return {
    generation: getSessionGeneration(),
    deviceId: session.deviceId,
    telegramId: session.telegramId,
  };
}

function isSessionWorkIdentityCurrent(expected: SessionWorkIdentity): boolean {
  const session = getSession();
  return (
    getSessionGeneration() === expected.generation &&
    session.deviceId === expected.deviceId &&
    session.telegramId === expected.telegramId
  );
}

function sessionWorkSuperseded(): Error {
  return new Error("Device session changed while the operation was in flight");
}

function readSubInterval(): number {
  try {
    const raw = localStorage.getItem(SUB_INTERVAL_KEY);
    const parsed = raw ? Number(raw) : NaN;
    return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_SUB_INTERVAL_MS;
  } catch {
    return DEFAULT_SUB_INTERVAL_MS;
  }
}

function readSubLastSyncAt(): number {
  try {
    const raw = localStorage.getItem(SUB_SYNC_AT_KEY);
    const parsed = raw ? Number(raw) : NaN;
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

function writeSubSyncState(intervalMs: number | null): void {
  try {
    const interval = intervalMs ?? readSubInterval();
    localStorage.setItem(SUB_SYNC_AT_KEY, String(Date.now()));
    localStorage.setItem(SUB_INTERVAL_KEY, String(interval));
  } catch {
    // localStorage can fail in private-mode webviews; the next call falls
    // back to the default interval, which is the safest behaviour.
  }
}

function readCachedSubscriptionUrl(shortUuid: string): string | null {
  try {
    // v1 stored only a URL. It can belong to a previous account after
    // auth/logout and must never be used to decide access for this session.
    localStorage.removeItem(LEGACY_SUB_URL_CACHE_KEY);
    const raw = localStorage.getItem(SUB_URL_CACHE_KEY);
    if (!raw) return null;
    const cached = JSON.parse(raw) as { shortUuid?: unknown; url?: unknown };
    return cached.shortUuid === shortUuid && typeof cached.url === "string" && cached.url
      ? cached.url
      : null;
  } catch {
    return null;
  }
}

function writeCachedSubscriptionUrl(shortUuid: string, url: string | null): void {
  try {
    localStorage.removeItem(LEGACY_SUB_URL_CACHE_KEY);
    if (url) {
      localStorage.setItem(SUB_URL_CACHE_KEY, JSON.stringify({ shortUuid, url }));
      return;
    }
    const raw = localStorage.getItem(SUB_URL_CACHE_KEY);
    if (!raw) return;
    try {
      const cached = JSON.parse(raw) as { shortUuid?: unknown };
      if (cached.shortUuid === shortUuid) {
        localStorage.removeItem(SUB_URL_CACHE_KEY);
      }
    } catch {
      localStorage.removeItem(SUB_URL_CACHE_KEY);
    }
  } catch {
    // ignore — see writeSubSyncState
  }
}

function setSubscriptionUsageBlocked(shortUuid: string, blocked: boolean): void {
  if (blocked) {
    clearVpnServersMemoryCache(shortUuid);
  }
  try {
    if (blocked) {
      localStorage.setItem(BLOCKED_SUBSCRIPTION_KEY, shortUuid);
    } else if (localStorage.getItem(BLOCKED_SUBSCRIPTION_KEY) === shortUuid) {
      localStorage.removeItem(BLOCKED_SUBSCRIPTION_KEY);
    }
  } catch {
    // Keep connection handling functional in webviews without persistence.
  }
  window.dispatchEvent(new Event(SUBSCRIPTION_ACCESS_EVENT));
}

function isSubscriptionUsageBlocked(shortUuid: string | null): boolean {
  if (!shortUuid) return false;
  try {
    return localStorage.getItem(BLOCKED_SUBSCRIPTION_KEY) === shortUuid;
  } catch {
    return false;
  }
}

export function getSubscriptionUsageBlocked(): boolean {
  return isSubscriptionUsageBlocked(getSession().shortUuid);
}

export function getUpdateRequired(): boolean {
  try {
    return localStorage.getItem(UPDATE_REQUIRED_KEY) === "yes";
  } catch {
    return false;
  }
}

function setUpdateRequired(required: boolean): void {
  const was = getUpdateRequired();
  try {
    if (required) {
      localStorage.setItem(UPDATE_REQUIRED_KEY, "yes");
    } else {
      localStorage.removeItem(UPDATE_REQUIRED_KEY);
    }
  } catch {}
  if (was !== getUpdateRequired()) {
    window.dispatchEvent(new Event(SUBSCRIPTION_ACCESS_EVENT));
  }
}

export function subscribeSubscriptionUsageBlocked(listener: () => void): () => void {
  const onAccessChanged = () => listener();
  window.addEventListener(SUBSCRIPTION_ACCESS_EVENT, onAccessChanged);
  const unsubscribeSession = subscribeSession(() => listener());
  return () => {
    window.removeEventListener(SUBSCRIPTION_ACCESS_EVENT, onAccessChanged);
    unsubscribeSession();
  };
}

function clearSubSyncTimestamp(): void {
  try {
    localStorage.removeItem(SUB_SYNC_AT_KEY);
  } catch {
    // ignore — see writeSubSyncState
  }
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function readPendingPurchaseState(): PendingPurchaseState | null {
  const current = getSession();
  const belongsToCurrentSession = (state: PendingPurchaseState | null) =>
    Boolean(
      state &&
      current.isLinked &&
      current.telegramId !== null &&
      state.deviceId === current.deviceId &&
      state.telegramId === current.telegramId,
    );
  try {
    // v1 had no account identity and could refresh a purchase after another
    // account linked this installation. It is deliberately not migrated.
    localStorage.removeItem(LEGACY_PENDING_PURCHASE_KEY);
    const raw = localStorage.getItem(PENDING_PURCHASE_KEY);
    if (!raw) {
      return belongsToCurrentSession(pendingPurchaseMemory)
        ? pendingPurchaseMemory
        : null;
    }
    const parsed = JSON.parse(raw) as Partial<PendingPurchaseState>;
    const now = Date.now();
    if (
      !Number.isSafeInteger(parsed.startedAt) ||
      (parsed.startedAt ?? 0) < 946_684_800_000 ||
      (parsed.startedAt ?? 0) > now + PERSISTED_TIMESTAMP_FUTURE_TOLERANCE_MS ||
      typeof parsed.deviceId !== "string" ||
      parsed.deviceId.length === 0 ||
      parsed.deviceId.length > 512 ||
      /[\u0000-\u001f\u007f]/.test(parsed.deviceId) ||
      !Number.isSafeInteger(parsed.telegramId) ||
      (parsed.telegramId ?? 0) <= 0
    ) {
      localStorage.removeItem(PENDING_PURCHASE_KEY);
      pendingPurchaseMemory = null;
      return null;
    }
    const state: PendingPurchaseState = {
      startedAt: parsed.startedAt as number,
      deviceId: parsed.deviceId,
      telegramId: parsed.telegramId as number,
      baselinePlan:
        parsed.baselinePlan === "PAID" ||
        parsed.baselinePlan === "ADMIN" ||
        parsed.baselinePlan === "FREE_TRIAL" ||
        parsed.baselinePlan === "EXPIRED"
          ? parsed.baselinePlan
          : null,
      baselineExpiresAt:
        typeof parsed.baselineExpiresAt === "number" &&
        Number.isSafeInteger(parsed.baselineExpiresAt) &&
        parsed.baselineExpiresAt > 0
          ? parsed.baselineExpiresAt
          : null,
    };
    if (!belongsToCurrentSession(state)) {
      localStorage.removeItem(PENDING_PURCHASE_KEY);
      pendingPurchaseMemory = null;
      return null;
    }
    pendingPurchaseMemory = state;
    return state;
  } catch {
    return belongsToCurrentSession(pendingPurchaseMemory)
      ? pendingPurchaseMemory
      : null;
  }
}

export function markPendingPurchaseStarted(input: {
  baselinePlan?: UserPlan | null;
  baselineExpiresAt?: number | null;
} = {}): void {
  const session = getSession();
  if (!session.isLinked || session.telegramId === null) return;
  const state: PendingPurchaseState = {
    startedAt: Date.now(),
    deviceId: session.deviceId,
    telegramId: session.telegramId,
    baselinePlan: input.baselinePlan ?? null,
    baselineExpiresAt:
      typeof input.baselineExpiresAt === "number" &&
      Number.isSafeInteger(input.baselineExpiresAt) &&
      input.baselineExpiresAt > 0
        ? input.baselineExpiresAt
        : null,
  };
  pendingPurchaseMemory = state;
  try {
    localStorage.setItem(PENDING_PURCHASE_KEY, JSON.stringify(state));
    localStorage.removeItem(LEGACY_PENDING_PURCHASE_KEY);
  } catch {
    // The memory value still starts the in-session refresh below.
  }
}

export function clearPendingPurchase(): void {
  pendingPurchaseMemory = null;
  try {
    localStorage.removeItem(PENDING_PURCHASE_KEY);
    localStorage.removeItem(LEGACY_PENDING_PURCHASE_KEY);
  } catch {
    // ignore
  }
}

export function getPendingAuthToken(): string | null {
  try {
    const token = localStorage.getItem(PENDING_AUTH_TOKEN_KEY);
    return token && token.trim() ? token : null;
  } catch {
    return null;
  }
}

export function clearPendingAuthToken(): void {
  try {
    localStorage.removeItem(PENDING_AUTH_TOKEN_KEY);
  } catch {
    // ignore
  }
}

function writePendingAuthToken(token: string): void {
  try {
    localStorage.setItem(PENDING_AUTH_TOKEN_KEY, token);
  } catch {
    // ignore — PairingScreen still keeps the token in memory.
  }
}

async function settleStartupStep<T>(
  label: string,
  task: Promise<T>,
  timeoutMs: number,
): Promise<T | null> {
  let timeoutId: number | null = null;
  const guardedTask = task
    .then((result) => result as T | null)
    .catch((error) => {
      console.warn(`[startup] ${label} failed:`, error);
      return null;
    });
  const timeoutTask = new Promise<null>((resolve) => {
    timeoutId = window.setTimeout(() => {
      console.warn(`[startup] ${label} timed out after ${timeoutMs}ms`);
      resolve(null);
    }, timeoutMs);
  });

  try {
    return await Promise.race([guardedTask, timeoutTask]);
  } finally {
    if (timeoutId !== null) {
      window.clearTimeout(timeoutId);
    }
  }
}

async function getDeviceName(): Promise<string> {
  if (cachedHostname) return cachedHostname;
  try {
    const fingerprint = await getDeviceFingerprint();
    const model = cleanDesktopModelName(fingerprint.model, fingerprint.platform);
    if (model) {
      cachedHostname = model;
      return cachedHostname;
    }
    const platform = fingerprint.platform.trim();
    if (platform && platform !== "Desktop") {
      cachedHostname = `${platform} PC`;
      return cachedHostname;
    }
  } catch {
    // Tauri commands unavailable (e.g. running in browser)
  }
  return "ToBeVPN Desktop";
}

function cleanDesktopModelName(model: string, platform: string): string {
  const trimmed = model.trim();
  if (!trimmed) return "";
  const normalized = trimmed.toLocaleLowerCase("en-US");
  const normalizedPlatform = platform.trim().toLocaleLowerCase("en-US");
  const generic = new Set([
    "desktop",
    "pc",
    "linux",
    "windows",
    "macos",
    normalizedPlatform,
  ]);
  return generic.has(normalized) ? "" : trimmed;
}

function panelUpper(value: unknown): string {
  return typeof value === "string" ? value.toLocaleUpperCase("en-US") : "";
}

function planForPanelUser(user: PanelUserDto): UserPlan {
  const squads = Array.isArray(user.active_internal_squads)
    ? user.active_internal_squads.map((s) => panelUpper(s?.name))
    : [];
  if (squads.includes("ADMINS")) return "ADMIN";
  if (squads.includes("STANDART")) return "PAID";
  return "FREE_TRIAL";
}

interface CurrentSubscriptionPlanInfo {
  displayName: string | null;
  trafficLimitBytes: number | null;
  deviceLimit: number | null;
  expiresAtMillis: number | null;
  /** Null when the plan has no traffic limit or never resets it. */
  trafficResetAtMillis: number | null;
  isActive: boolean | null;
  isExpired: boolean | null;
  isTrial: boolean | null;
  isUnlimited: boolean | null;
  isAdmin: boolean;
  hasPlanData: boolean;
  subscriptionUrl: string | null;
  renewalUrl: string | null;
}

function normalizePlanTrafficLimit(value: number | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  if (value <= 0) return 0;
  return value > 1024 * 1024 ? value : value * 1024 * 1024 * 1024;
}

function normalizeTrafficLimitBytes(
  trafficLimitBytes: number | null | undefined,
  trafficLimit: number | null | undefined,
): number | null {
  if (trafficLimitBytes !== null && trafficLimitBytes !== undefined) return trafficLimitBytes;
  return normalizePlanTrafficLimit(trafficLimit);
}

function epochTimestampToMillis(value: number | null | undefined): number | null {
  const timestamp = value && value > 0 ? value : null;
  if (timestamp === null) return null;
  return timestamp < 10_000_000_000 ? timestamp * 1000 : timestamp;
}

function currentPlanInfoFromDto(dto: CurrentPlanDto | null | undefined): CurrentSubscriptionPlanInfo | null {
  if (!dto) return null;
  const snapshot = dto.current_plan ?? dto.plan_snapshot ?? null;
  const subscription = dto.subscription ?? null;
  const subscriptionStatus = subscription?.status ?? subscription?.stored_status ?? dto.status ?? null;
  const expiresAtMillis =
    epochTimestampToMillis(subscription?.expire_at_ts) ??
    parseExpiresAtMillis(subscription?.expire_at) ??
    parseExpiresAtMillis(subscription?.expires_at) ??
    parseExpiresAtMillis(dto.expire_at) ??
    parseExpiresAtMillis(dto.expires_at);
  const isExpired =
    subscription?.is_expired ??
    (subscriptionStatus ? subscriptionStatus.toUpperCase() === "EXPIRED" : null) ??
    (expiresAtMillis !== null ? expiresAtMillis <= Date.now() : null);
  const isActive =
    subscription?.is_active ??
    (subscriptionStatus ? subscriptionStatus.toUpperCase() === "ACTIVE" : null);
  const hasPlanData = Boolean(snapshot || subscription || dto.plan_name?.trim() || dto.name?.trim());
  const displayName =
    (snapshot?.name ?? dto.plan_name ?? dto.name ?? "").trim() || null;
  return {
    displayName,
    trafficLimitBytes:
      normalizeTrafficLimitBytes(subscription?.traffic_limit_bytes, subscription?.traffic_limit) ??
      normalizeTrafficLimitBytes(snapshot?.traffic_limit_bytes, snapshot?.traffic_limit),
    deviceLimit: subscription?.device_limit ?? snapshot?.device_limit ?? null,
    expiresAtMillis,
    trafficResetAtMillis:
      epochTimestampToMillis(subscription?.next_traffic_reset_at_ts) ??
      parseExpiresAtMillis(subscription?.next_traffic_reset_at),
    isActive,
    isExpired,
    isTrial: subscription?.is_trial ?? snapshot?.is_trial ?? null,
    isUnlimited: subscription?.is_unlimited ?? (snapshot?.type ? snapshot.type.toUpperCase() === "UNLIMITED" : null),
    isAdmin: dto.is_admin === true,
    hasPlanData,
    subscriptionUrl: (subscription?.url ?? "").trim() || null,
    renewalUrl: (dto.renewal_url ?? "").trim() || null,
  };
}

/**
 * Keeps the next traffic reset from any current-plan response (the
 * subscription sheet reads it for its limits too). Logs only whether the
 * backend sent it, so a missing date can be told from a display problem.
 */
export function rememberTrafficResetFromCurrentPlan(dto: CurrentPlanDto | null | undefined): void {
  const info = currentPlanInfoFromDto(dto);
  if (!info) return;
  const session = getSession();
  if (!session.isLinked) return;
  const strategy = dto?.subscription?.traffic_limit_strategy ?? dto?.current_plan?.traffic_limit_strategy ?? "-";
  if (info.trafficResetAtMillis !== session.trafficResetAt) {
    recordDiagnosticEvent(
      "Subscription",
      `Traffic reset date ${info.trafficResetAtMillis ? "received" : "absent"}; strategy=${strategy}`,
      "D",
    );
    updateSession({ trafficResetAt: info.trafficResetAtMillis });
  }
}

async function fetchCurrentSubscriptionPlan(): Promise<CurrentSubscriptionPlanInfo | null> {
  try {
    const res = await getCurrentPlan();
    if (!res.success) return null;
    return currentPlanInfoFromDto(res.data);
  } catch {
    return null;
  }
}

function parsePanelTimestamp(value: string | null | undefined): number | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;

  // The panel treats offset-less ISO date-times as UTC. JavaScript treats
  // them as local time, which shifts expiry by the machine's timezone.
  const hasExplicitOffset = /(?:z|[+-]\d{2}:?\d{2})$/i.test(trimmed);
  const normalized = trimmed.includes("T") && !hasExplicitOffset
    ? `${trimmed}Z`
    : trimmed;
  const parsed = Date.parse(normalized);
  return Number.isNaN(parsed) ? null : parsed;
}

function parsePanelExpireAtMillis(value: string | null | undefined): number {
  return parsePanelTimestamp(value) ?? Number.NEGATIVE_INFINITY;
}

function selectBestPanelUser(
  users: PanelUserDto[],
  preferredPanelUserUuid?: string | null,
  preferredShortUuid?: string | null,
): PanelUserDto | null {
  if (users.length === 0) return null;
  const byPanel = preferredPanelUserUuid
    ? users.find((u) => u.uuid === preferredPanelUserUuid)
    : null;
  if (byPanel) return byPanel;
  const byShort = preferredShortUuid
    ? users.find((u) => u.short_uuid === preferredShortUuid)
    : null;
  if (byShort) return byShort;

  const planRank = (u: PanelUserDto): number =>
    planForPanelUser(u) === "ADMIN" ? 3 : planForPanelUser(u) === "PAID" ? 2 : 1;

  return [...users].sort((a, b) => {
    const planDiff = planRank(b) - planRank(a);
    if (planDiff !== 0) return planDiff;
    const activeDiff =
      (panelUpper(b.status) === "ACTIVE" ? 1 : 0) -
      (panelUpper(a.status) === "ACTIVE" ? 1 : 0);
    if (activeDiff !== 0) return activeDiff;
    const monthDiff =
      (panelUpper(b.traffic_limit_strategy) === "MONTH" ? 1 : 0) -
      (panelUpper(a.traffic_limit_strategy) === "MONTH" ? 1 : 0);
    if (monthDiff !== 0) return monthDiff;
    return parsePanelExpireAtMillis(b.expire_at) - parsePanelExpireAtMillis(a.expire_at);
  })[0] ?? null;
}

function parseExpiresAtMillis(value: string | null | undefined): number | null {
  return parsePanelTimestamp(value);
}

function resolvePlanFromCurrentPlan(cachedPlan: UserPlan, currentPlanInfo: CurrentSubscriptionPlanInfo | null): UserPlan {
  if (!currentPlanInfo) return cachedPlan;
  if (!currentPlanInfo.hasPlanData) return "FREE_TRIAL";
  if (currentPlanInfo.isExpired === true || currentPlanInfo.isActive === false) return "EXPIRED";
  if (currentPlanInfo.isTrial === true) return "FREE_TRIAL";
  return "PAID";
}

// --- Public API ---

export async function initializeAuthSession(): Promise<void> {
  const currentSession = getSession();
  const initializationGeneration = getSessionGeneration();
  const secureSession = await loadSecureSession();
  if (getSessionGeneration() !== initializationGeneration) return;

  if (secureSession) {
    applySessionSecrets(secureSession);
  } else {
    const legacySecrets = getSessionSecrets(currentSession);
    if (legacySecrets) {
      await saveSecureSession(legacySecrets);
      if (getSessionGeneration() !== initializationGeneration) return;
      applySessionSecrets(legacySecrets);
    }
  }

  const directSession = getSession();
  const directGeneration = getSessionGeneration();
  const earlyServerRefresh = directSession.shortUuid
    ? settleStartupStep(
        "refreshServers",
        fetchVpnServers(),
        STARTUP_SUBSCRIPTION_TIMEOUT_MS,
      )
    : null;
  await settleStartupStep(
    "ensureDeviceSession",
    ensureDeviceSession(),
    STARTUP_SESSION_TIMEOUT_MS,
  );

  const sessionAfterSync = getSession();
  if (sessionAfterSync.isLinked || sessionAfterSync.shortUuid) {
    // Server availability comes from the subscription endpoint, not the bot.
    // Start that request before the control-plane sync so a slow/unavailable
    // bot cannot postpone the first usable server list.
    const canReuseEarlyRefresh =
      earlyServerRefresh !== null &&
      getSessionGeneration() === directGeneration &&
      sessionAfterSync.deviceId === directSession.deviceId &&
      sessionAfterSync.shortUuid === directSession.shortUuid;
    const serverRefresh = canReuseEarlyRefresh
      ? earlyServerRefresh
      : settleStartupStep(
          "refreshServers",
          fetchVpnServers(),
          STARTUP_SUBSCRIPTION_TIMEOUT_MS,
        );
    const subscriptionSync = settleStartupStep(
      "syncSubscription",
      syncSubscription({ force: true }),
      STARTUP_SUBSCRIPTION_TIMEOUT_MS,
    );
    await Promise.all([
      subscriptionSync,
      serverRefresh,
    ]);
    startPendingPurchaseRefreshIfNeeded();
  }
}

export async function registerCurrentDevice(): Promise<void> {
  const telegramId = getSession().telegramId;
  const now = performance.now();
  // One report a minute for the same account is enough.
  if (
    lastDeviceRegistration &&
    lastDeviceRegistration.telegramId === telegramId &&
    now - lastDeviceRegistration.at < DEVICE_REGISTRATION_REUSE_MS
  ) {
    return;
  }
  const deviceName = await getDeviceName();
  const res = await registerDevice({
    device_name: deviceName,
    device_type: DEVICE_TYPE,
    platform: PLATFORM,
  });
  if (!res.success) throw new Error(res.message ?? "Could not register device");
  lastDeviceRegistration = { telegramId, at: performance.now() };
}

export async function getCurrentDeviceAliases(): Promise<string[]> {
  const aliases = new Set<string>();
  const addAlias = (value: string | null | undefined) => {
    const trimmed = value?.trim();
    if (!trimmed) return;
    aliases.add(trimmed);
    aliases.add(trimmed.toLocaleLowerCase("en-US"));
  };

  addAlias(getSession().deviceId);
  try {
    addAlias((await getDeviceFingerprint()).hwid);
  } catch {
    // Keep the app-session id if the platform fingerprint is temporarily unavailable.
  }

  return Array.from(aliases);
}

export async function unlinkCurrentDevice(): Promise<void> {
  const deviceId = getSession().deviceId.trim();
  if (!deviceId) throw new Error("Current device identity is missing");
  const res = await unlinkDevice({ device_id: deviceId });
  if (!res.success) throw new Error(res.message ?? "Could not unlink device");
}

export interface PairingCode {
  authToken: string;
  qrUrl: string;
}

export interface DevicePairingCode {
  code: string;
  expiresIn: number;
}

function requireBoundedToken(value: unknown, label: string, maxLength = 512): string {
  if (typeof value !== "string") throw new Error(`Invalid ${label}`);
  const trimmed = value.trim();
  if (
    !trimmed ||
    trimmed.length > maxLength ||
    /[\u0000-\u001f\u007f]/.test(trimmed)
  ) throw new Error(`Invalid ${label}`);
  return trimmed;
}

function isValidTelegramId(value: unknown): value is number {
  return Number.isSafeInteger(value) && Number(value) > 0;
}

export async function createPairingCode(): Promise<PairingCode> {
  await ensureDeviceSession();
  const session = getSession();
  const res = await requestAuth({
    panel_user_uuid: session.panelUserUuid,
  });
  if (!res.success || !res.data) throw new Error(res.message ?? "Empty auth response");

  const authToken = requireBoundedToken(res.data.auth_token, "authentication token");
  writePendingAuthToken(authToken);
  const qrUrl = getPairingOpenTargets(authToken).browserUrl;
  return { authToken, qrUrl };
}

export async function createDevicePairingCode(): Promise<DevicePairingCode> {
  await ensureDeviceSession();
  const res = await createTvPairing({});
  if (!res.success || !res.data) throw new Error(res.message ?? "Empty pairing response");
  const code = requireBoundedToken(res.data.code, "pairing code", 128);
  if (
    !Number.isSafeInteger(res.data.expires_in) ||
    res.data.expires_in <= 0 ||
    res.data.expires_in > 604_800
  ) throw new Error("Invalid pairing expiration");
  return {
    code,
    expiresIn: res.data.expires_in,
  };
}

export function getPairingOpenTargets(authToken: string): {
  desktopUrl: string;
  browserUrl: string;
} {
  const encodedToken = encodeURIComponent(
    requireBoundedToken(authToken, "authentication token"),
  );
  return {
    desktopUrl: `tg://resolve?domain=${TELEGRAM_BOT_NAME}&start=${encodedToken}`,
    browserUrl: `https://t.me/${TELEGRAM_BOT_NAME}?start=${encodedToken}`,
  };
}

export type PairingPollResult =
  | { status: "pending" }
  | { status: "expired" }
  | { status: "completed"; payload: NonNullable<AuthStatusDto> };

export type DevicePairingPollResult =
  | { status: "pending" }
  | { status: "expired" }
  | { status: "completed"; payload: NonNullable<TvPairStatusDto> };

export async function pollPairing(authToken: string): Promise<PairingPollResult> {
  const res = await checkAuthStatus(requireBoundedToken(authToken, "authentication token"));
  if (!res.success || !res.data) {
    const message = res.message ?? "Auth token not found";
    if (/not found|expired/i.test(message)) return { status: "expired" };
    throw new Error(message);
  }
  const data = res.data;
  if (data.status === "completed") {
    if (!isValidTelegramId(data.telegram_id)) {
      throw new Error("Pairing completed without a valid telegram_id");
    }
    return { status: "completed", payload: data };
  }
  if (data.status !== "pending") throw new Error("Unknown pairing status");
  return { status: "pending" };
}

export async function pollDevicePairing(code: string): Promise<DevicePairingPollResult> {
  const res = await checkTvPairingStatus(requireBoundedToken(code, "pairing code", 128));
  if (!res.success || !res.data) {
    const message = res.message ?? "Pairing code not found";
    if (/not found|expired/i.test(message)) return { status: "expired" };
    throw new Error(message);
  }
  const data = res.data;
  if (data.status === "completed") {
    if (!isValidTelegramId(data.telegram_id)) {
      throw new Error("Pairing completed without a valid telegram_id");
    }
    return { status: "completed", payload: data };
  }
  if (data.status === "expired") return { status: "expired" };
  if (data.status === "rejected") throw new Error(res.message ?? "Pairing was rejected");
  if (data.status !== "pending") throw new Error("Unknown pairing status");
  return { status: "pending" };
}

/**
 * Deep-link auth already binds the current device-session server-side.
 * We only need to seed local identity and refresh subscription metadata.
 */
/**
 * Signs this install in with a local-only identity that the backend never
 * sees. Reached only through a hidden gesture on the pairing screen so a
 * store reviewer can get past the Telegram login wall, mirroring the TV
 * client. Every screen behind it shows an empty subscription and server list.
 */
export function completeDemoLogin(): void {
  clearPendingAuthToken();
  markDemoIdentity();
}

export async function authenticateWithTelegramId(
  telegramId: number,
  preferredShortUuid?: string | null,
  preferredPanelUserUuid?: string | null,
): Promise<void> {
  if (!isValidTelegramId(telegramId)) {
    throw new Error("Invalid Telegram identity");
  }
  invalidateSessionWork();
  markLinkedIdentity({
    telegramId,
    shortUuid: preferredShortUuid,
    panelUserUuid: preferredPanelUserUuid,
  });

  const pairingGeneration = getSessionGeneration();
  try {
    // New tokens for the session the bot has just confirmed: a refresh keeps
    // the Telegram confirmation, a bootstrap would drop it.
    await renewDeviceSession();
  } catch (error) {
    const currentSession = getSession();
    if (
      getSessionGeneration() === pairingGeneration &&
      currentSession.isLinked &&
      currentSession.telegramId === telegramId
    ) {
      clearIdentity();
    }
    throw error;
  }
  if (getSessionGeneration() !== pairingGeneration) {
    throw new Error("Device pairing was superseded");
  }

  // Force the sync — we just authenticated and the user expects to
  // immediately see the right plan (PAID / FREE_TRIAL), not whatever
  // was cached pre-login.
  await syncSubscription({ force: true });
}

/**
 * Refresh subscription info (plan, expiry, traffic) from the panel.
 * No-op for unpaired devices.
 *
 * @param force when true, bypass the panel-recommended refresh cadence
 *   (`profile-update-interval`, default 12h). Use this for explicit
 *   user-initiated refreshes (the Refresh button on the server list);
 *   leave it false for ambient triggers (HomeScreen mount, post-login
 *   recovery) so we don't hit the panel on every re-mount.
 */
export async function syncSubscription(opts: { force?: boolean } = {}): Promise<void> {
  const { force = false } = opts;
  if (isDemoSession()) return;
  const generation = getSessionGeneration();
  if (syncInFlight && syncInFlightGeneration === generation) return syncInFlight;
  if (
    lastSyncDone &&
    lastSyncDone.generation === generation &&
    performance.now() - lastSyncDone.at < SYNC_REUSE_MS
  ) {
    return;
  }
  if (!force) {
    const last = readSubLastSyncAt();
    const age = Date.now() - last;
    if (last > 0 && age >= 0 && age < readSubInterval()) return;
  }
  recordDiagnosticEvent("Subscription", `Subscription synchronization started; forced=${force}`, "D");
  const promise = runSyncSubscription(generation)
    .then(() => {
      lastSyncDone = { generation, at: performance.now() };
      recordDiagnosticEvent("Subscription", "Subscription synchronization completed", "D");
    })
    .catch((error) => {
      recordDiagnosticEvent(
        "Subscription",
        `Subscription synchronization failed: ${String(error)}`,
        "W",
      );
      throw error;
    })
    .finally(() => {
      if (syncInFlight === promise) {
        syncInFlight = null;
        syncInFlightGeneration = null;
      }
    });
  syncInFlight = promise;
  syncInFlightGeneration = generation;
  return promise;
}

export function startPendingPurchaseRefreshIfNeeded(): void {
  const generation = getSessionGeneration();
  if (
    pendingPurchaseRefresh &&
    pendingPurchaseRefreshGeneration === generation
  ) return;
  const pending = readPendingPurchaseState();
  if (!pending) return;

  const promise = runPendingPurchaseRefresh(pending, generation).finally(() => {
    if (pendingPurchaseRefresh === promise) {
      pendingPurchaseRefresh = null;
      pendingPurchaseRefreshGeneration = null;
    }
  });
  pendingPurchaseRefresh = promise;
  pendingPurchaseRefreshGeneration = generation;
}

/**
 * Bare HWID-marker ping used by the connect path so the subscription service
 * sees the device on every VPN start. A cached full URL is preferred; the
 * pinger can reconstruct the direct URL from the subscription key.
 */
export async function pingHwidOnly(): Promise<boolean> {
  const session = getSession();
  const shortUuid = session.shortUuid;
  const expectedGeneration = getSessionGeneration();
  const expectedDeviceId = session.deviceId;
  const isCurrent = () => {
    const current = getSession();
    return (
      getSessionGeneration() === expectedGeneration &&
      current.deviceId === expectedDeviceId &&
      current.shortUuid === shortUuid
    );
  };
  const wasBlocked = isSubscriptionUsageBlocked(shortUuid);
  if (!shortUuid) return wasBlocked;
  const url = await readSubscriptionUrl(shortUuid);
  // The device session changed meanwhile (refreshed after a 401, another
  // copy of the app signing in on this computer): the answer is not about
  // this session, so it tells nothing new. It must not read as "blocked":
  // that stopped a working VPN with "Access blocked for breaking the rules".
  if (!isCurrent()) return wasBlocked;
  try {
    const result = await pingSubscriptionUrl(url, shortUuid);
    if (!isCurrent()) return wasBlocked;
    if (!result) return wasBlocked;
    setSubscriptionUsageBlocked(shortUuid, result.isUsageBlocked);
    setUpdateRequired(result.isUpdateRequired);
    // The access check runs every few seconds while connected and its
    // response carries the subscription usage: Home and the 20/10/5% traffic
    // alerts follow it without an extra request.
    applySubscriptionUsage(result.trafficUsedBytes, result.trafficLimitBytes);
    return result.isUsageBlocked;
  } catch (error) {
    recordDiagnosticEvent("Subscription", `Access heartbeat failed: ${String(error)}`, "W");
    return wasBlocked;
  }
}

function applySubscriptionUsage(usedBytes: number | null, limitBytes: number | null): void {
  const session = getSession();
  const trafficUsedBytes = usedBytes ?? session.trafficUsedBytes;
  const trafficLimitBytes = limitBytes ?? session.trafficLimitBytes;
  if (
    trafficUsedBytes === session.trafficUsedBytes &&
    trafficLimitBytes === session.trafficLimitBytes
  ) return;
  updateSession({ trafficUsedBytes, trafficLimitBytes });
}

const subscriptionUrlRefreshes = new Map<string, Promise<void>>();

function refreshSubscriptionUrlFromBot(shortUuid: string): void {
  if (subscriptionUrlRefreshes.has(shortUuid)) return;
  const session = getSession();
  if (!session.isLinked || session.shortUuid !== shortUuid) return;
  const expectedGeneration = getSessionGeneration();
  const expectedDeviceId = session.deviceId;

  const refresh = fetchCurrentSubscriptionPlan()
    .then((currentPlanInfo) => {
      const currentSession = getSession();
      if (
        getSessionGeneration() === expectedGeneration &&
        currentSession.deviceId === expectedDeviceId &&
        currentSession.isLinked &&
        currentSession.shortUuid === shortUuid &&
        currentPlanInfo?.subscriptionUrl
      ) {
        writeCachedSubscriptionUrl(shortUuid, currentPlanInfo.subscriptionUrl);
      }
    })
    .catch(() => undefined);

  subscriptionUrlRefreshes.set(shortUuid, refresh);
  void refresh.then(() => {
    if (subscriptionUrlRefreshes.get(shortUuid) === refresh) {
      subscriptionUrlRefreshes.delete(shortUuid);
    }
  });
}

async function readSubscriptionUrl(shortUuid: string): Promise<string | null> {
  const cached = readCachedSubscriptionUrl(shortUuid);
  if (!cached) {
    // The subscription service can reconstruct its direct URL from shortUuid.
    // Do not hold server loading or VPN connect behind the bot's timeout; use
    // the direct endpoint now and warm the optional bot-provided URL for the
    // next request in the background.
    refreshSubscriptionUrlFromBot(shortUuid);
  }
  return cached;
}

async function runSyncSubscription(expectedGeneration: number): Promise<void> {
  let session = getSession();
  const expectedDeviceId = session.deviceId;
  const isCurrent = () =>
    getSessionGeneration() === expectedGeneration &&
    getSession().deviceId === expectedDeviceId;

  const telegramId = session.telegramId;

  let panelUser: PanelUserDto | null = null;
  let currentPlanInfo: CurrentSubscriptionPlanInfo | null = null;
  if (session.isLinked && telegramId !== null) {
    try {
      const { response: panelUsers } = await getUserByTelegramId(telegramId);
      if (!isCurrent()) return;
      panelUser = selectBestPanelUser(
        panelUsers,
        session.panelUserUuid,
        session.shortUuid,
      );
      if (panelUser) {
        session = updateSession({
          shortUuid: panelUser.short_uuid,
          panelUserUuid: mergePanelUserUuid(
            session.panelUserUuid,
            session.shortUuid,
            panelUser.uuid,
            panelUser.short_uuid,
          ),
          email: panelUser.email ?? session.email,
        });
      }
    } catch {
      // Fall through — keep using the cached shortUuid.
    }
    currentPlanInfo = await fetchCurrentSubscriptionPlan();
    if (!isCurrent()) return;
  }

  const shortUuid = session.shortUuid;
  if (!shortUuid) return;

  const subscriptionUrl: string | null =
    currentPlanInfo?.subscriptionUrl ??
    panelUser?.subscription_url ??
    readCachedSubscriptionUrl(shortUuid);
  if (subscriptionUrl) writeCachedSubscriptionUrl(shortUuid, subscriptionUrl);

  let profileResult: SubscriptionProfileResult | null = null;
  try {
    profileResult = await fetchSubscriptionProfile(subscriptionUrl, shortUuid);
    if (!isCurrent()) return;
  } catch {
    profileResult = null;
  }

  if (!isCurrent()) return;
  if (profileResult) {
    setSubscriptionUsageBlocked(shortUuid, profileResult.isUsageBlocked);
    setUpdateRequired(profileResult.isUpdateRequired);
    writeSubSyncState(profileResult.intervalMs);
  } else {
    clearSubSyncTimestamp();
  }

  if (profileResult?.isUsageBlocked) {
    clearVpnServersMemoryCache(shortUuid);
  } else if (profileResult?.links.length) {
    cacheVpnServersFromLinks(shortUuid, profileResult.links);
  } else if (profileResult?.isSuccessful) {
    clearVpnServersMemoryCache(shortUuid);
  }

  if (currentPlanInfo) {
    updateSession({
      userPlan: resolvePlanFromCurrentPlan(session.userPlan, currentPlanInfo),
      planDisplayName:
        currentPlanInfo.displayName ??
        (session.userPlan !== "EXPIRED" ? session.planDisplayName : null),
      planExpiresAt: currentPlanInfo.expiresAtMillis,
      trafficResetAt: currentPlanInfo.trafficResetAtMillis,
      trafficLimitBytes:
        profileResult?.trafficLimitBytes ??
        currentPlanInfo.trafficLimitBytes ??
        session.trafficLimitBytes,
      trafficUsedBytes: profileResult?.trafficUsedBytes ?? session.trafficUsedBytes,
      isAdminProfile: currentPlanInfo.isAdmin,
    });
    try {
      await registerCurrentDevice();
    } catch {
      // ignore
    }
    return;
  }

  if (panelUser) {
    const panelPlan = planForPanelUser(panelUser);
    const isActive = panelUpper(panelUser.status) === "ACTIVE";
    const plan: UserPlan = !isActive
      ? "EXPIRED"
      : panelPlan !== "FREE_TRIAL"
        ? panelPlan
        : panelUpper(panelUser.traffic_limit_strategy) === "MONTH"
          ? "PAID"
          : session.userPlan === "PAID" || session.userPlan === "ADMIN"
            ? session.userPlan
            : "FREE_TRIAL";
    updateSession({
      userPlan: plan,
      planDisplayName:
        session.userPlan === plan && plan !== "EXPIRED" ? session.planDisplayName : null,
      planExpiresAt: parseExpiresAtMillis(panelUser.expire_at),
      trafficLimitBytes:
        profileResult?.trafficLimitBytes ??
        panelUser.traffic_limit_bytes ??
        session.trafficLimitBytes,
      trafficUsedBytes:
        profileResult?.trafficUsedBytes ??
        panelUser.user_traffic?.used_traffic_bytes ??
        session.trafficUsedBytes,
    });
  } else if (profileResult) {
    updateSession({
      trafficLimitBytes:
        profileResult.trafficLimitBytes ?? session.trafficLimitBytes,
      trafficUsedBytes:
        profileResult.trafficUsedBytes ?? session.trafficUsedBytes,
    });
  }

  // Refresh "last seen" on the device row so it surfaces in linked-devices listings.
  if (session.isLinked) {
    try {
      await registerCurrentDevice();
    } catch {
      // ignore
    }
  }
}

async function runPendingPurchaseRefresh(
  initial: PendingPurchaseState,
  expectedGeneration: number,
): Promise<void> {
  const isCurrent = () => getSessionGeneration() === expectedGeneration;
  const wallAge = Math.max(0, Date.now() - initial.startedAt);
  const remainingLifetime = PURCHASE_PENDING_MAX_AGE_MS - wallAge;
  if (remainingLifetime <= 0) {
    expirePendingPurchase();
    return;
  }

  // Poll durations are process-local so a backwards wall-clock adjustment
  // cannot keep an old purchase refresh alive indefinitely.
  const startedAt = performance.now();
  const activeDuration = Math.min(PURCHASE_REFRESH_ACTIVE_WINDOW_MS, remainingLifetime);
  while (performance.now() - startedAt <= activeDuration) {
    if (!isCurrent()) return;
    await refreshSubscriptionAfterPurchase();
    if (!isCurrent()) return;
    if (paymentLooksApplied(initial, getSession())) {
      clearPendingPurchase();
      notifyPaymentSucceeded();
      return;
    }
    await sleepMs(PURCHASE_REFRESH_INTERVAL_MS);
  }

  const totalDuration = Math.min(PURCHASE_REFRESH_TOTAL_WINDOW_MS, remainingLifetime);
  while (performance.now() - startedAt <= totalDuration) {
    await sleepMs(PURCHASE_REFRESH_SLOW_INTERVAL_MS);
    if (!isCurrent()) return;
    await refreshSubscriptionAfterPurchase();
    if (!isCurrent()) return;
    if (paymentLooksApplied(initial, getSession())) {
      clearPendingPurchase();
      notifyPaymentSucceeded();
      return;
    }
  }

  if (
    performance.now() - startedAt >= remainingLifetime ||
    Date.now() - initial.startedAt >= PURCHASE_PENDING_MAX_AGE_MS
  ) {
    expirePendingPurchase();
  }
}

function expirePendingPurchase(): void {
  clearPendingPurchase();
  clearSubSyncTimestamp();
}

async function refreshSubscriptionAfterPurchase(): Promise<void> {
  if (!getSession().isLinked) {
    clearPendingPurchase();
    return;
  }
  await syncSubscription({ force: true });
  await fetchVpnServers().catch(() => []);
}

function paymentLooksApplied(pending: PendingPurchaseState, session: Session): boolean {
  if (!session.isLinked) return false;
  const currentIsPaid = session.userPlan === "PAID" || session.userPlan === "ADMIN";
  const baselineWasPaid =
    pending.baselinePlan === "PAID" || pending.baselinePlan === "ADMIN";

  if (!baselineWasPaid && currentIsPaid) return true;

  return (
    baselineWasPaid &&
    currentIsPaid &&
    pending.baselineExpiresAt !== null &&
    session.planExpiresAt !== null &&
    session.planExpiresAt > pending.baselineExpiresAt
  );
}

type DeviceLinkStatus = "linked" | "missing" | "unknown";

function isRemoteDeviceUnlinkedError(error: unknown): boolean {
  if (!(error instanceof ApiHttpError)) return false;
  if (error.status === 401) return true;
  const message = error.message.trim().toLocaleLowerCase("en-US");
  if (!message) return false;
  if (error.status === 400) {
    return (
      message.includes("telegram_id is required") ||
      message.includes("current device session is not linked")
    );
  }
  if (error.status === 403) {
    return (
      message.includes("telegram_id not authenticated") ||
      message.includes("current device session is not linked")
    );
  }
  return false;
}

/**
 * Check whether the current device session is still linked server-side.
 * This must stay read-only: subscription/HWID pings can create or refresh
 * panel device rows, so they are intentionally not part of the remote-kick
 * decision.
 */
async function checkCurrentDeviceLinkStatus(): Promise<DeviceLinkStatus> {
  const { isLinked } = getSession();
  if (!isLinked) return "missing";
  const expectedGeneration = getSessionGeneration();
  try {
    const res = await getCurrentPlan();
    if (getSessionGeneration() !== expectedGeneration) return "unknown";
    if (res.success) {
      rememberTrafficResetFromCurrentPlan(res.data);
      await applyCurrentPlanHeartbeat(res.data).catch(() => {});
    }
    return res.success ? "linked" : "unknown";
  } catch (error) {
    if (!isRemoteDeviceUnlinkedError(error)) return "unknown";
    // A 401 reaches here when the access token could not be renewed. That
    // proves an unlink only when the server also refused the refresh token
    // (which clears it). A refresh that merely failed - bot down, network
    // gone, laptop just woke up - keeps a valid refresh token, and treating
    // it as an unlink signed the user out over a transient error.
    if (
      error instanceof ApiHttpError &&
      error.status === 401 &&
      hasValidRefreshToken(getSession())
    ) {
      return "unknown";
    }
    return "missing";
  }
}

async function applyCurrentPlanHeartbeat(
  data: CurrentPlanDto | null | undefined,
): Promise<void> {
  const planInfo = currentPlanInfoFromDto(data);
  if (!planInfo) return;

  const expectedGeneration = getSessionGeneration();
  const sessionBefore = getSession();
  const expectedDeviceId = sessionBefore.deviceId;
  const expectedTelegramId = sessionBefore.telegramId;
  const isCurrent = () => {
    const current = getSession();
    return (
      getSessionGeneration() === expectedGeneration &&
      current.deviceId === expectedDeviceId &&
      current.telegramId === expectedTelegramId
    );
  };
  const oldShortUuid = sessionBefore.shortUuid;
  const cachedUrl = oldShortUuid ? readCachedSubscriptionUrl(oldShortUuid) : null;
  const nextUrl = planInfo.subscriptionUrl;
  const subscriptionUrlChanged = Boolean(nextUrl && nextUrl !== cachedUrl);
  const reconnectServer = subscriptionUrlChanged ? getActiveVpnReconnectServer() : null;

  if (subscriptionUrlChanged) {
    if (reconnectServer) {
      await disconnectVpn().catch(() => {});
      if (!isCurrent()) return;
    }
    // The new link is applied with the session the app already has: its
    // tokens stay valid and keep the Telegram confirmation, so no renewal.
  }
  if (!isCurrent()) return;
  const refreshedSession = getSession();
  updateSession({
    userPlan: resolvePlanFromCurrentPlan(refreshedSession.userPlan, planInfo),
    planDisplayName:
      planInfo.isExpired === true
        ? null
        : (planInfo.displayName ?? refreshedSession.planDisplayName),
    planExpiresAt: planInfo.expiresAtMillis,
    trafficResetAt: planInfo.trafficResetAtMillis,
    trafficLimitBytes: planInfo.trafficLimitBytes ?? refreshedSession.trafficLimitBytes,
    isAdminProfile: planInfo.isAdmin,
  });

  if (!subscriptionUrlChanged) return;
  const nextShortUuid = getSession().shortUuid ?? oldShortUuid;
  if (oldShortUuid && oldShortUuid !== nextShortUuid) {
    writeCachedSubscriptionUrl(oldShortUuid, null);
    clearVpnServersMemoryCache(oldShortUuid);
  }
  if (nextShortUuid) {
    writeCachedSubscriptionUrl(nextShortUuid, nextUrl);
    clearVpnServersMemoryCache(nextShortUuid);
  }
  clearSubSyncTimestamp();
  await syncSubscription({ force: true }).catch(() => {});
  if (!isCurrent()) return;
  await fetchVpnServers({ skipAccessPing: true }).catch(() => []);
  if (!isCurrent()) return;
  if (reconnectServer && getSession().userPlan !== "EXPIRED") {
    await reconnectVpnWithFreshSubscription(reconnectServer);
  }
}

export async function isCurrentDeviceLinked(): Promise<boolean> {
  return (await checkCurrentDeviceLinkStatus()) !== "missing";
}

const DEVICE_LINK_POLL_MS = 5 * 60_000;
// A "missing" answer is checked once more before the local session is wiped,
// so a single bad response cannot sign the user out.
const DEVICE_LINK_CONFIRM_MS = 15_000;
let linkPollTimer: number | null = null;
let linkPollGeneration = 0;

/**
 * Start polling to detect remote device removal.
 * When the device is no longer linked, clears the local device session.
 * Navigation is handled reactively by App.tsx observing useSession().
 */
export function startDeviceLinkPolling() {
  stopDeviceLinkPolling();
  const generation = ++linkPollGeneration;

  const tick = async () => {
    if (generation !== linkPollGeneration) return;
    const session = getSession();
    if (!session.isLinked || isDemoSession(session)) {
      stopDeviceLinkPolling();
      return;
    }
    const status = await checkCurrentDeviceLinkStatus();
    if (generation !== linkPollGeneration) return;
    if (status === "linked") {
      linkPollTimer = window.setTimeout(tick, DEVICE_LINK_POLL_MS);
      return;
    }
    if (status === "unknown") {
      linkPollTimer = window.setTimeout(tick, DEVICE_LINK_POLL_MS);
      return;
    }
    await new Promise<void>((resolve) => {
      linkPollTimer = window.setTimeout(resolve, DEVICE_LINK_CONFIRM_MS);
    });
    if (generation !== linkPollGeneration) return;
    const confirmed = await checkCurrentDeviceLinkStatus();
    if (generation !== linkPollGeneration) return;
    if (confirmed !== "missing") {
      recordDiagnosticEvent(
        "DeviceLink",
        `Device unlink not confirmed on recheck; status=${confirmed}`,
        "W",
      );
      linkPollTimer = window.setTimeout(tick, DEVICE_LINK_POLL_MS);
      return;
    }
    recordDiagnosticEvent("DeviceLink", "Device unlinked remotely; signing out", "W");

    // Tear down the tunnel before clearing identity — otherwise the OS-level
    // VPN keeps routing traffic after the user is bounced to the QR screen.
    invalidateSessionWork();
    const cleanupIdentity = captureSessionWorkIdentity();
    try {
      await disconnectVpn();
    } catch {
      // ignore — proceed to wipe local state regardless
    }
    if (
      generation !== linkPollGeneration ||
      !isSessionWorkIdentityCurrent(cleanupIdentity)
    ) return;
    clearVpnServersMemoryCache(session.shortUuid);
    if (session.shortUuid) {
      writeCachedSubscriptionUrl(session.shortUuid, null);
    }
    clearSubSyncTimestamp();
    clearPendingPurchase();
    await clearSecureSession();
    if (
      generation !== linkPollGeneration ||
      !isSessionWorkIdentityCurrent(cleanupIdentity)
    ) return;
    clearDeviceSession();
    stopDeviceLinkPolling();
  };

  void tick();
}

export function stopDeviceLinkPolling() {
  linkPollGeneration += 1;
  if (linkPollTimer !== null) {
    clearTimeout(linkPollTimer);
    linkPollTimer = null;
  }
}

export async function logout(): Promise<void> {
  const { isLinked, shortUuid } = getSession();
  // Stop every request started by the old account from applying a late
  // response while logout waits for VPN and network cleanup.
  invalidateSessionWork();
  const logoutIdentity = captureSessionWorkIdentity();
  // Logout's own requests change the session: unlinking this device revokes
  // its tokens on the server, so the next call gets 401 and the client drops
  // the tokens (a new session generation). That is not another sign-in
  // taking over; only a different account or install stops the cleanup.
  // Stopping on the generation left the old account signed in locally with
  // no tokens: sign-in then sent its panel user and the server refused it
  // ("Panel user does not belong to this device"), even after a restart.
  const sameAccount = () => {
    const current = getSession();
    return (
      current.deviceId === logoutIdentity.deviceId &&
      current.telegramId === logoutIdentity.telegramId
    );
  };
  // Always tear down the tunnel first — clearing identity alone would leave
  // a live VPN session orphaned in the background.
  try {
    await disconnectVpn();
  } catch {
    // ignore — proceed even if backend already stopped
  }
  if (!sameAccount()) return;
  if (isLinked && !isDemoSession()) {
    try {
      await unlinkCurrentDevice();
    } catch {
      // ignore — clear local state regardless
    }
    if (!sameAccount()) return;
  }
  try {
    await logoutDevice();
  } catch {
    // ignore — local session is cleared regardless
  }
  if (!sameAccount()) return;
  await clearSecureSession();
  if (!sameAccount()) return;
  clearPendingPurchase();
  clearPendingAuthToken();
  clearVpnServersMemoryCache(shortUuid);
  if (shortUuid) writeCachedSubscriptionUrl(shortUuid, null);
  clearSubSyncTimestamp();
  clearDeviceSession();
  dismissPaymentSuccess();
}

// --- Pass-through helpers used by screens ---

export async function fetchNodes(): Promise<PanelNodeDto[]> {
  return (await apiGetNodes()).response;
}

export async function fetchDevices(): Promise<LinkedDevicesDto | null> {
  const { isLinked } = getSession();
  if (!isLinked) return null;
  // The access ping registers this computer's HWID; it can take seconds
  // (a subscription request). The list does not wait for it unless this
  // computer is missing from the list, then it is fetched once more.
  const ping = pingHwidOnly().catch(() => false);
  const load = async () => {
    const res = await apiGetDevices();
    if (!res.success || !res.data) {
      throw new Error(res.message ?? "Could not load linked devices");
    }
    return sanitizeLinkedDevices(res.data);
  };
  const [first, aliases] = await Promise.all([load(), getCurrentDeviceAliases()]);
  const wanted = new Set(aliases.map((alias) => alias.toLocaleLowerCase("en-US")));
  const listed = first.devices.some((device) =>
    [device.device_id, device.hwid].some((id) => id && wanted.has(id.toLocaleLowerCase("en-US"))),
  );
  if (listed) return first;
  await ping;
  return load();
}

function sanitizeLinkedDevices(value: unknown): LinkedDevicesDto {
  const source = value !== null && typeof value === "object"
    ? value as Record<string, unknown>
    : {};
  const rawDevices = source.devices == null ? [] : source.devices;
  if (!Array.isArray(rawDevices)) {
    throw new Error("Invalid linked devices response");
  }
  const boundedString = (input: unknown, max = 256): string | null => {
    if (typeof input !== "string") return null;
    const trimmed = input.trim();
    return trimmed &&
      trimmed.length <= max &&
      !/[\u0000-\u001f\u007f]/.test(trimmed)
      ? trimmed
      : null;
  };
  const boundedEpoch = (input: unknown): number | null =>
    Number.isSafeInteger(input) &&
    Number(input) > 0 &&
    Number(input) <= 4_102_444_800
      ? Number(input)
      : null;
  const devices = new Map<string, LinkedDevicesDto["devices"][number]>();
  for (const raw of rawDevices.slice(0, 128)) {
    if (raw === null || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    const deviceId = boundedString(item.device_id, 128);
    if (!deviceId || devices.has(deviceId)) continue;
    devices.set(deviceId, {
      device_id: deviceId,
      hwid: boundedString(item.hwid, 256),
      device_name: boundedString(item.device_name),
      device_type: boundedString(item.device_type, 64),
      platform: boundedString(item.platform, 64),
      device_model: boundedString(item.device_model),
      user_agent: boundedString(item.user_agent, 512),
      linked_at: boundedEpoch(item.linked_at),
      last_seen_at: boundedEpoch(item.last_seen_at),
    });
  }
  const maxDevices = Number.isSafeInteger(source.max_devices) && Number(source.max_devices) >= 0
    ? Math.min(Number(source.max_devices), 10_000)
    : 0;
  const currentCount =
    Number.isSafeInteger(source.current_count) && Number(source.current_count) >= 0
      ? Math.min(Number(source.current_count), 10_000)
      : devices.size;
  return {
    devices: [...devices.values()],
    max_devices: maxDevices,
    current_count: currentCount,
  };
}

/**
 * Takes another device off the account. With `resetSubscription` (the
 * default, as before) the subscription link changes, so the removed device
 * cannot keep using it; without it the link stays and nothing reconnects.
 */
export async function unlinkOtherDevice(deviceId: string, resetSubscription = true): Promise<void> {
  const { isLinked } = getSession();
  if (!isLinked) throw new Error("Not authenticated");
  const operationIdentity = captureSessionWorkIdentity();
  const normalizedDeviceId = requireBoundedToken(deviceId, "device identity", 128);
  const aliases = (await getCurrentDeviceAliases())
    .map((value) => value.toLocaleLowerCase("en-US"));
  if (!isSessionWorkIdentityCurrent(operationIdentity)) throw sessionWorkSuperseded();
  if (aliases.includes(normalizedDeviceId.toLocaleLowerCase("en-US"))) {
    throw new Error("The current device cannot be unlinked from this screen");
  }
  const reconnectServer = getActiveVpnReconnectServer();
  const res = await unlinkDevice({
    device_id: normalizedDeviceId,
    reset_subscription: resetSubscription,
  });
  if (!res.success) throw new Error(res.message ?? "Could not unlink device");
  if (!isSessionWorkIdentityCurrent(operationIdentity)) throw sessionWorkSuperseded();
  const linkReset = res.data?.subscription_link_reset ?? resetSubscription;
  if (reconnectServer && linkReset) {
    await disconnectVpn().catch(() => {});
    if (!isSessionWorkIdentityCurrent(operationIdentity)) throw sessionWorkSuperseded();
  }
  await refreshAfterDeviceUnlink(res.data, linkReset);
  if (!isSessionWorkIdentityCurrent(operationIdentity)) throw sessionWorkSuperseded();
  if (reconnectServer && linkReset && getSession().userPlan !== "EXPIRED") {
    await reconnectVpnWithFreshSubscription(reconnectServer);
  }
}

async function refreshAfterDeviceUnlink(
  data: DeviceUnlinkResponseDto | null | undefined,
  linkReset: boolean,
): Promise<void> {
  const sessionBefore = getSession();
  const oldShortUuid = sessionBefore.shortUuid;
  // Another device left the account; this one keeps working with its own
  // session (and the Telegram confirmation in it) as it is.

  const refreshedSession = getSession();
  const nextShortUuid = refreshedSession.shortUuid ?? oldShortUuid;
  const nextUrl =
    data?.subscription_url?.trim() ||
    data?.subscription?.url?.trim() ||
    null;
  if (oldShortUuid && nextShortUuid !== oldShortUuid) {
    writeCachedSubscriptionUrl(oldShortUuid, null);
    clearVpnServersMemoryCache(oldShortUuid);
  }
  // Only a reset link (or a new key) makes the cached servers and URL wrong,
  // as on the phone. A kept link keeps them: the refresh below may fail or
  // time out while the bot is still busy with the unlink, and must not leave
  // the app with "No servers available" until the next load.
  if (nextShortUuid && (linkReset || nextShortUuid !== oldShortUuid)) {
    writeCachedSubscriptionUrl(nextShortUuid, nextUrl);
    clearVpnServersMemoryCache(nextShortUuid);
  } else if (nextShortUuid && nextUrl) {
    writeCachedSubscriptionUrl(nextShortUuid, nextUrl);
  }
  clearSubSyncTimestamp();

  const planInfo =
    data?.current_plan || data?.subscription
      ? currentPlanInfoFromDto(data)
      : null;
  if (planInfo) {
    updateSession({
      userPlan: resolvePlanFromCurrentPlan(refreshedSession.userPlan, planInfo),
      planDisplayName: planInfo.displayName ?? refreshedSession.planDisplayName,
      planExpiresAt: planInfo.expiresAtMillis,
      trafficResetAt: planInfo.trafficResetAtMillis,
      trafficLimitBytes: planInfo.trafficLimitBytes ?? refreshedSession.trafficLimitBytes,
      isAdminProfile: planInfo.isAdmin,
    });
  }

  await syncSubscription({ force: true }).catch(() => {});
  await fetchVpnServers({ skipAccessPing: true }).catch(() => []);
}

export async function saveEmail(email: string): Promise<void> {
  const { isLinked } = getSession();
  if (!isLinked) throw new Error("Not authenticated");
  // The bot finds the account from the device session; a panel 3.x account
  // may have no UUID at all, so none is sent.
  const res = await apiSaveEmail({ email });
  if (!res.success) throw new Error(res.message ?? "Could not save email");
  updateSession({ email });
}

export async function fetchPurchasePlans(): Promise<PurchasePlansDto | null> {
  const { isLinked } = getSession();
  if (!isLinked) return null;
  // HomeScreen already performs the access heartbeat before opening the
  // sheet, and the purchase action checks it again immediately before showing
  // the payment QR. Repeating it here delayed the plans request and could make
  // a temporary heartbeat failure hide otherwise available tariffs.
  const res = await apiGetPurchasePlans();
  if (!res.success || !res.data) return null;
  return sanitizePurchasePlansData(res.data, getSession().telegramId);
}

export function sanitizePurchasePlansData(
  value: unknown,
  expectedTelegramId: number | null = null,
): PurchasePlansDto | null {
  if (value === null || typeof value !== "object") return null;
  const source = value as Record<string, unknown>;
  const telegramId = Number(source.telegram_id);
  if (
    !Number.isSafeInteger(telegramId) ||
    telegramId <= 0 ||
    (expectedTelegramId !== null && telegramId !== expectedTelegramId) ||
    !Array.isArray(source.plans)
  ) return null;

  const text = (input: unknown, max: number, required = false): string | null => {
    if (typeof input !== "string") return required ? null : "";
    const trimmed = input.trim();
    if ((required && !trimmed) || trimmed.length > max || /[\u0000-\u001f\u007f]/.test(trimmed)) {
      return null;
    }
    return trimmed;
  };
  const integer = (input: unknown, min: number, max: number): number | null => {
    const number = Number(input);
    return Number.isSafeInteger(number) && number >= min && number <= max ? number : null;
  };
  const httpsUrl = (input: unknown): string | null => {
    const raw = text(input, 2_048);
    if (!raw) return null;
    try {
      const url = new URL(raw);
      return url.protocol === "https:" && !url.username && !url.password ? url.toString() : null;
    } catch {
      return null;
    }
  };

  const plans: PurchasePlansDto["plans"] = [];
  for (const rawPlan of source.plans.slice(0, 50)) {
    if (rawPlan === null || typeof rawPlan !== "object") continue;
    const plan = rawPlan as Record<string, unknown>;
    const id = integer(plan.id, 1, Number.MAX_SAFE_INTEGER);
    const name = text(plan.name, 128, true);
    if (!id || !name || !Array.isArray(plan.durations)) continue;
    const durations: PurchasePlansDto["plans"][number]["durations"] = [];
    for (const rawDuration of plan.durations.slice(0, 32)) {
      if (rawDuration === null || typeof rawDuration !== "object") continue;
      const duration = rawDuration as Record<string, unknown>;
      const durationId = integer(duration.id, 1, Number.MAX_SAFE_INTEGER);
      const days = integer(duration.days, 1, 3_650);
      if (!durationId || !days) continue;
      const prices: PurchasePlansDto["plans"][number]["durations"][number]["prices"] = [];
      if (Array.isArray(duration.prices)) {
        for (const rawPrice of duration.prices.slice(0, 16)) {
          if (rawPrice === null || typeof rawPrice !== "object") continue;
          const price = rawPrice as Record<string, unknown>;
          const currency = text(price.currency, 16, true);
          const amount = text(price.amount, 64, true);
          if (!currency || !amount || !/^\d{1,12}(?:\.\d{1,6})?$/.test(amount)) continue;
          prices.push({
            currency,
            amount,
            discount_percent: integer(price.discount_percent, 0, 100) ?? 0,
          });
        }
      }
      const paymentMethods: PurchasePlansDto["plans"][number]["durations"][number]["payment_methods"] = [];
      if (Array.isArray(duration.payment_methods)) {
        for (const rawMethod of duration.payment_methods.slice(0, 16)) {
          if (rawMethod === null || typeof rawMethod !== "object") continue;
          const method = rawMethod as Record<string, unknown>;
          const gatewayType = text(method.gateway_type, 64, true);
          const currency = text(method.currency, 16, true);
          const originalAmount = text(method.original_amount, 64, true);
          const finalAmount = text(method.final_amount, 64, true);
          const discountPercent = integer(method.discount_percent, 0, 100);
          if (
            !gatewayType ||
            !currency ||
            !originalAmount ||
            !finalAmount ||
            discountPercent === null ||
            !/^\d{1,12}(?:\.\d{1,6})?$/.test(originalAmount) ||
            !/^\d{1,12}(?:\.\d{1,6})?$/.test(finalAmount)
          ) continue;
          paymentMethods.push({
            gateway_type: gatewayType,
            currency,
            original_amount: originalAmount,
            final_amount: finalAmount,
            discount_percent: discountPercent,
          });
        }
      }
      durations.push({
        id: durationId,
        days,
        order_index: integer(duration.order_index, -100_000, 100_000) ?? 0,
        bot_start_param: text(duration.bot_start_param, 256) || null,
        bot_payment_url: httpsUrl(duration.bot_payment_url),
        prices,
        payment_methods: paymentMethods,
      });
    }
    if (durations.length === 0) continue;
    plans.push({
      id,
      public_code: text(plan.public_code, 128) || String(id),
      name,
      description: text(plan.description, 1_024) || null,
      type: text(plan.type, 64) || "PAID",
      availability: text(plan.availability, 64) || "PUBLIC",
      purchase_type: text(plan.purchase_type, 64) || "NEW",
      traffic_limit: integer(plan.traffic_limit, 0, 1_000_000) ?? 0,
      traffic_limit_strategy: text(plan.traffic_limit_strategy, 64) || null,
      device_limit: integer(plan.device_limit, 0, 10_000) ?? 0,
      tag: text(plan.tag, 128) || null,
      order_index: integer(plan.order_index, -100_000, 100_000) ?? 0,
      internal_squad_uuids: [],
      external_squad_uuid: null,
      durations,
    });
  }

  const discount = Number(source.effective_discount_percent);
  return {
    telegram_id: telegramId,
    effective_discount_percent: Number.isFinite(discount)
      ? Math.min(100, Math.max(0, discount))
      : 0,
    plans,
  };
}

// --- VLESS URL parsing (mirrors TV's VlessUrlParser.kt) ---

export interface VpnServer {
  id: string;
  name: string;
  address: string;
  port: number;
  uuid: string;
  flow: string;
  security: string;
  sni: string;
  fingerprint: string;
  public_key: string;
  short_id: string;
  network: string;
  path: string;
  mode: string;
  spx: string;
  /** Transport fields, as on Android (VlessUrlParser). */
  host: string;
  alpn: string;
  header_type: string;
  service_name: string;
  extra: string;
  /** "vless" or "hysteria2". Missing on profiles cached before Hysteria2
   *  support, which are VLESS (see serverProtocol). For Hysteria2 `uuid`
   *  carries the auth string, as on Android. */
  protocol?: string;
  obfs_password?: string;
  pin_sha256?: string;
  port_hopping?: string;
  ech_config_list?: string;
  /** The link's fm= (Xray finalmask, v2rayN share format), compact JSON. */
  final_mask?: string;
  country: string;
  isOnline: boolean;
  sortOrder: number;
}

export function seedVpnServersForBrowserPreview(
  shortUuid: string,
  servers: VpnServer[],
): void {
  if (!isBrowserPreviewRuntime()) return;
  writeVpnServersMemoryCache(shortUuid, servers);
}

interface ServerNameParts {
  base: string;
  number: number | null;
}

/**
 * True for the panel's "subscription expired" placeholder server. The
 * parser accepts it because it's a syntactically-valid VLESS URL, but
 * its uuid is the all-zeros UUID and the address points nowhere —
 * passing it to xray would crash the tunnel manager.
 */
export function isSentinelServer(server: VpnServer): boolean {
  return (
    server.uuid === "00000000-0000-0000-0000-000000000000" ||
    !server.address ||
    server.address === "127.0.0.1" ||
    server.address === "0.0.0.0" ||
    /истекла|expired/i.test(server.name)
  );
}

/**
 * Panel online metadata can lag behind real VLESS/Reality reachability.
 * Only sentinel/expired placeholders are not connectable; probes and xray
 * decide whether a normal server is actually reachable.
 */
export function isAvailableVpnServer(server: VpnServer): boolean {
  return !isSentinelServer(server);
}

function protectVlessQueryPluses(url: string): string {
  const fragmentIndex = url.indexOf("#");
  const queryIndex = url.indexOf("?");
  if (queryIndex < 0 || (fragmentIndex >= 0 && queryIndex > fragmentIndex)) return url;
  const queryEnd = fragmentIndex >= 0 ? fragmentIndex : url.length;
  return `${url.slice(0, queryIndex + 1)}${url
    .slice(queryIndex + 1, queryEnd)
    .replace(/\+/g, "%2B")}${url.slice(queryEnd)}`;
}

function decodeVlessComponent(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** One canonical transport name, as Android's VlessUrlParser.normalizeNetwork:
 *  Xray also accepts the historical aliases subscriptions may carry. */
function normalizeNetwork(raw: string | null): string {
  const network = raw?.trim().toLowerCase() ?? "";
  if (network === "" || network === "raw" || network === "tcp") return "tcp";
  if (network === "websocket" || network === "ws") return "ws";
  if (network === "splithttp" || network === "xhttp") return "xhttp";
  return network;
}

const MAX_FINAL_MASK_CHARS = 16_384;

/**
 * The fm= value (Xray finalmask) as compact JSON when it is a non-empty JSON
 * object, else "": Xray rejects the whole config on a malformed finalmask,
 * so a broken one is dropped instead of the server (as on Android).
 */
export function normalizeFinalMask(raw: string | null | undefined): string {
  const text = raw?.trim() ?? "";
  if (!text || text.length > MAX_FINAL_MASK_CHARS) return "";
  try {
    const value: unknown = JSON.parse(text);
    if (!value || typeof value !== "object" || Array.isArray(value)) return "";
    return Object.keys(value).length ? JSON.stringify(value) : "";
  } catch {
    return "";
  }
}

function parseVlessUrl(url: string): VpnServer | null {
  if (!url.startsWith("vless://")) return null;
  try {
    // URLSearchParams follows form semantics and normally turns a literal '+'
    // into a space. VLESS query strings use URI semantics, so preserve it.
    const u = new URL(protectVlessQueryPluses(url));
    const uuid = decodeVlessComponent(u.username).trim();
    if (!uuid) {
      console.warn("[parseVlessUrl] missing uuid");
      return null;
    }
    const rawAddress = u.hostname;
    const address = rawAddress.startsWith("[") && rawAddress.endsWith("]")
      ? rawAddress.slice(1, -1)
      : rawAddress;
    if (!address) {
      console.warn("[parseVlessUrl] missing host");
      return null;
    }
    const port = u.port ? Number.parseInt(u.port, 10) : 443;
    if (!Number.isSafeInteger(port) || port < 1 || port > 65_535) return null;
    const name = (u.hash ? decodeVlessComponent(u.hash.slice(1)) : address).trim() || address;
    const p = u.searchParams;
    const sni = p.get("sni") ?? "";

    return {
      id: stableServerId({ address, port, sni }),
      name,
      address,
      port,
      uuid,
      flow: p.get("flow") ?? "",
      security: p.get("security")?.trim().toLowerCase() || "none",
      sni,
      fingerprint: p.get("fp")?.trim().toLowerCase() || "chrome",
      public_key: p.get("pbk") ?? "",
      short_id: p.get("sid") ?? "",
      network: normalizeNetwork(p.get("type")),
      path: p.get("path") ?? "",
      mode: p.get("mode")?.trim().toLowerCase() ?? "",
      spx: p.get("spx") ?? "",
      host: p.get("host") ?? "",
      alpn: p.get("alpn") ?? "",
      header_type: p.get("headerType")?.trim().toLowerCase() ?? "",
      service_name: p.get("serviceName") ?? "",
      extra: p.get("extra") ?? "",
      final_mask: normalizeFinalMask(p.get("fm")),
      protocol: PROTOCOL_VLESS,
      country: "",
      isOnline: true,
      sortOrder: 0,
    };
  } catch {
    console.warn("[parseVlessUrl] parse error");
    return null;
  }
}

const HYSTERIA2_SCHEMES = ["hysteria2://", "hy2://"];
const PORT_LIST = /^\d+(?:-\d+)?(?:,\d+(?:-\d+)?)*$/;

/** A hopping spec the core accepts, checked as config.rs does: ports
 *  1..65535, ascending ranges. Anything else is dropped, not the server. */
function isValidPortList(spec: string): boolean {
  if (!spec || spec.length > 256 || !PORT_LIST.test(spec)) return false;
  return spec.split(",").every((part) => {
    const [low, high = low] = part.split("-").map((value) => Number.parseInt(value, 10));
    return low >= 1 && high <= 65_535 && low <= high;
  });
}

/**
 * hysteria2:// (and the short hy2://) links, as Android's Hysteria2UrlParser:
 * hysteria2://auth@host[:port][/]?sni=&obfs=salamander&obfs-password=
 * &pinSHA256=&mport=&ech=#name. The port may itself be a hopping spec
 * ("443,20000-30000"), which URL() rejects, so the authority is split by
 * hand. fp= is ignored (uTLS shapes TLS over TCP, not QUIC) and insecure=1
 * cannot be honoured: this Xray has no allowInsecure, a self-signed server
 * publishes pinSHA256 instead.
 */
function parseHysteria2Url(url: string): VpnServer | null {
  const scheme = HYSTERIA2_SCHEMES.find((prefix) => url.toLowerCase().startsWith(prefix));
  if (!scheme) return null;
  try {
    const rest = url.slice(scheme.length);
    const hashIndex = rest.indexOf("#");
    const beforeHash = hashIndex >= 0 ? rest.slice(0, hashIndex) : rest;
    const rawName = hashIndex >= 0 ? rest.slice(hashIndex + 1) : "";
    const queryIndex = beforeHash.indexOf("?");
    const authority = (queryIndex >= 0 ? beforeHash.slice(0, queryIndex) : beforeHash)
      .replace(/\/+$/, "");
    const query = queryIndex >= 0 ? beforeHash.slice(queryIndex + 1) : "";

    const at = authority.lastIndexOf("@");
    if (at <= 0) return null;
    // The whole userinfo is the auth string, "user:pass" included.
    const auth = decodeVlessComponent(authority.slice(0, at));
    const hostPort = authority.slice(at + 1);
    const bracketEnd = hostPort.indexOf("]");
    const colon = hostPort.lastIndexOf(":");
    const hasPort = colon > bracketEnd && colon >= 0;
    const rawHost = hasPort ? hostPort.slice(0, colon) : hostPort;
    const address = rawHost.replace(/^\[/, "").replace(/\]$/, "");
    const portPart = hasPort ? hostPort.slice(colon + 1) : "";
    let port = 443;
    let portHopping = "";
    if (portPart) {
      if (!PORT_LIST.test(portPart)) return null;
      const first = Number.parseInt(portPart.split(/[,-]/)[0], 10);
      if ((portPart.includes(",") || portPart.includes("-")) && isValidPortList(portPart)) {
        portHopping = portPart;
      }
      if (first >= 1 && first <= 65_535) port = first;
      else if (!portHopping) return null;
    }
    if (!auth.trim() || !address) return null;

    const p = new URLSearchParams(query.replace(/\+/g, "%2B"));
    const obfs = p.get("obfs")?.trim().toLowerCase() ?? "";
    const pinRaw = (p.get("pinSHA256") ?? p.get("pinsha256") ?? "").replace(/:/g, "").trim().toLowerCase();
    const mport = p.get("mport")?.trim() ?? "";
    const sni = p.get("sni")?.trim() ?? "";
    const name = decodeVlessComponent(rawName).trim() || address;
    return {
      id: stableServerId({ address, port, sni, protocol: PROTOCOL_HYSTERIA2 }),
      name,
      address,
      port,
      uuid: auth,
      flow: "",
      security: "tls",
      sni,
      fingerprint: "",
      public_key: "",
      short_id: "",
      network: "hysteria",
      path: "",
      mode: "",
      spx: "",
      host: "",
      alpn: p.get("alpn")?.trim() || "h3",
      header_type: "",
      service_name: "",
      extra: "",
      protocol: PROTOCOL_HYSTERIA2,
      // Only salamander is supported; an unknown obfs type is left out.
      obfs_password: !obfs || obfs === "salamander" ? p.get("obfs-password") ?? "" : "",
      // Hex SHA-256 only: Xray rejects the whole config on a malformed pin.
      pin_sha256: /^[0-9a-f]{64}$/.test(pinRaw) ? pinRaw : "",
      port_hopping: isValidPortList(mport) ? mport : portHopping,
      ech_config_list: p.get("ech")?.trim() ?? "",
      final_mask: normalizeFinalMask(p.get("fm")),
      country: "",
      isOnline: true,
      sortOrder: 0,
    };
  } catch {
    console.warn("[parseHysteria2Url] parse error");
    return null;
  }
}

function cloneVpnServers(servers: VpnServer[]): VpnServer[] {
  return servers.map((server) => ({ ...server }));
}

function writeVpnServersMemoryCache(shortUuid: string, servers: VpnServer[]): number {
  vpnServersCacheGeneration += 1;
  vpnServersMemoryCache = {
    shortUuid,
    servers: cloneVpnServers(servers),
  };
  window.dispatchEvent(new Event(VPN_SERVERS_EVENT));
  return vpnServersCacheGeneration;
}

function clearVpnServersMemoryCache(shortUuid: string | null): void {
  if (shortUuid && vpnServersMemoryCache && vpnServersMemoryCache.shortUuid !== shortUuid) return;
  vpnServersCacheGeneration += 1;
  vpnServersMemoryCache = null;
  // An authoritative empty result matters even if this process has not yet
  // populated its memory cache: App may still hold a persisted selection.
  window.dispatchEvent(new Event(VPN_SERVERS_EVENT));
}

function parseVpnServersFromLinks(links: string[]): VpnServer[] {
  // Each its own id, even when servers share an IP/domain, port and SNI.
  return assignServerIds(
    links
      .map((link) => parseVlessUrl(link) ?? parseHysteria2Url(link))
      .filter((server): server is VpnServer => server !== null)
      .filter((server) => !isSentinelServer(server)),
  );
}

function serverNameParts(name: string): ServerNameParts {
  const normalized = name.trim().replace(/\s+/g, " ").toLocaleLowerCase("en-US");
  const match = normalized.match(/^(.*?)[\s#_-]+(\d+)$/);
  if (!match) return { base: normalized, number: null };
  const parsedNumber = Number.parseInt(match[2], 10);
  return {
    base: match[1].trim(),
    number: Number.isFinite(parsedNumber) ? parsedNumber : null,
  };
}

function keepStableServerOrder(servers: VpnServer[], cachedServers: VpnServer[]): VpnServer[] {
  const compareFallback = (a: VpnServer, b: VpnServer): number => {
    const aParts = serverNameParts(a.name);
    const bParts = serverNameParts(b.name);
    return (
      aParts.base.localeCompare(bParts.base, "en-US") ||
      (aParts.number ?? Number.MAX_SAFE_INTEGER) -
        (bParts.number ?? Number.MAX_SAFE_INTEGER) ||
      a.name.localeCompare(b.name, "en-US") ||
      a.id.localeCompare(b.id, "en-US")
    );
  };

  if (cachedServers.length === 0) {
    return [...servers].sort(compareFallback).map((server, index) => ({
      ...server,
      sortOrder: index,
    }));
  }

  const cachedPositionById = new Map(
    cachedServers.map((server, index) => [server.id, index] as const),
  );
  const cachedGroupPositionByName = new Map<string, number>();
  cachedServers.forEach((server, index) => {
    const base = serverNameParts(server.name).base;
    const current = cachedGroupPositionByName.get(base);
    if (current === undefined || index < current) {
      cachedGroupPositionByName.set(base, index);
    }
  });

  return servers
    .map((server, profileIndex) => {
      const nameParts = serverNameParts(server.name);
      const cachedPosition = cachedPositionById.get(server.id);
      const cachedGroupPosition = cachedGroupPositionByName.get(nameParts.base);
      const primaryPosition =
        nameParts.number !== null
          ? cachedGroupPosition ?? cachedPosition ?? Number.MAX_SAFE_INTEGER
          : cachedPosition ?? cachedGroupPosition ?? Number.MAX_SAFE_INTEGER;
      return {
        server,
        nameParts,
        profileIndex,
        primaryPosition,
      };
    })
    .sort((a, b) => {
      return (
        a.primaryPosition - b.primaryPosition ||
        a.nameParts.base.localeCompare(b.nameParts.base, "en-US") ||
        (a.nameParts.number ?? Number.MAX_SAFE_INTEGER) -
          (b.nameParts.number ?? Number.MAX_SAFE_INTEGER) ||
        a.server.name.localeCompare(b.server.name, "en-US") ||
        a.server.id.localeCompare(b.server.id, "en-US") ||
        a.profileIndex - b.profileIndex
      );
    })
    .map((entry, index) => ({
      ...entry.server,
      sortOrder: index,
    }));
}

function prepareVpnServersForCache(shortUuid: string, servers: VpnServer[]): VpnServer[] {
  const cachedServers =
    vpnServersMemoryCache?.shortUuid === shortUuid ? vpnServersMemoryCache.servers : [];
  return reuseCachedVpnServerMetadata(
    shortUuid,
    keepStableServerOrder(servers, cachedServers),
  );
}

function reuseCachedVpnServerMetadata(shortUuid: string, servers: VpnServer[]): VpnServer[] {
  if (vpnServersMemoryCache?.shortUuid !== shortUuid) return servers;

  const cachedById = new Map(
    vpnServersMemoryCache.servers.map((server) => [server.id, server]),
  );
  return servers.map((server) => {
    const cached = cachedById.get(server.id);
    if (!cached) return server;
    return {
      ...server,
      country: server.country || cached.country,
      isOnline: cached.isOnline,
      sortOrder: server.sortOrder,
    };
  });
}

function cacheVpnServersFromLinks(shortUuid: string, links: string[]): VpnServer[] {
  const servers = prepareVpnServersForCache(
    shortUuid,
    parseVpnServersFromLinks(links),
  );
  if (servers.length === 0) {
    clearVpnServersMemoryCache(shortUuid);
    return servers;
  }

  const generation = writeVpnServersMemoryCache(shortUuid, servers);
  void enrichVpnServersWithNodes(cloneVpnServers(servers))
    .then((enriched) => {
      if (
        getSession().shortUuid === shortUuid &&
        vpnServersCacheGeneration === generation
      ) {
        writeVpnServersMemoryCache(shortUuid, enriched);
      }
    })
    .catch(() => {});
  return servers;
}

export function getCachedVpnServers(): VpnServer[] {
  const { shortUuid } = getSession();
  if (!shortUuid || vpnServersMemoryCache?.shortUuid !== shortUuid) return [];
  return cloneVpnServers(vpnServersMemoryCache.servers);
}

export function subscribeVpnServers(listener: () => void): () => void {
  window.addEventListener(VPN_SERVERS_EVENT, listener);
  return () => window.removeEventListener(VPN_SERVERS_EVENT, listener);
}

async function enrichVpnServersWithNodes(servers: VpnServer[]): Promise<VpnServer[]> {
  const nodes = (await apiGetNodes()).response;
  const endpointKey = (address: string, port: number) =>
    `${address.toLocaleLowerCase("en-US")}:${port}`;
  const countryByEndpoint = new Map(
    nodes.map((node) => [endpointKey(node.address, node.port), node.country_code]),
  );
  const disabledEndpoints = new Set(
    nodes
      .filter((node) => node.is_disabled || !node.is_connected)
      .map((node) => endpointKey(node.address, node.port)),
  );

  return servers.map((server) => {
    const key = endpointKey(server.address, server.port);
    return {
      ...server,
      country: countryByEndpoint.get(key) ?? server.country,
      isOnline: server.isOnline && !disabledEndpoints.has(key),
    };
  });
}

/**
 * Fetch VPN servers from subscription links (VLESS URLs).
 * Mirrors TV's VpnRepository.refreshServers().
 */
/**
 * How a server list refresh ended. "unavailable": the subscription could not
 * be read (network, timeout, server error), so the list is only what was
 * cached and may be empty although the account has servers; "empty": the
 * subscription itself answered with no servers.
 */
export type ServerRefreshOutcome = "loaded" | "empty" | "blocked" | "unavailable" | "superseded";

export interface ServerRefreshResult {
  servers: VpnServer[];
  outcome: ServerRefreshOutcome;
}

export async function fetchVpnServers(
  opts: { skipAccessPing?: boolean } = {},
): Promise<VpnServer[]> {
  return (await fetchVpnServersWithOutcome(opts)).servers;
}

export async function fetchVpnServersWithOutcome(
  opts: { skipAccessPing?: boolean } = {},
): Promise<ServerRefreshResult> {
  const session = getSession();
  const { shortUuid } = session;
  const expectedGeneration = getSessionGeneration();
  const expectedDeviceId = session.deviceId;
  const isCurrent = () => {
    const current = getSession();
    return (
      getSessionGeneration() === expectedGeneration &&
      current.deviceId === expectedDeviceId &&
      current.shortUuid === shortUuid
    );
  };
  const currentCache = () => getCachedVpnServers();
  const debug = import.meta.env.DEV;
  if (!shortUuid) return { servers: [], outcome: "empty" };
  if (isBrowserPreviewRuntime()) return { servers: getCachedVpnServers(), outcome: "loaded" };
  recordDiagnosticEvent(
    "Servers",
    `Server list refresh started; access_ping=${!opts.skipAccessPing}`,
    "D",
  );
  if (getSubscriptionUsageBlocked()) {
    recordDiagnosticEvent("Servers", "Server list cleared because access is blocked", "W");
    clearVpnServersMemoryCache(shortUuid);
    return { servers: [], outcome: "blocked" };
  }

  const blocked = opts.skipAccessPing
    ? getSubscriptionUsageBlocked()
    : await pingHwidOnly().catch(() => getSubscriptionUsageBlocked());
  if (!isCurrent()) return { servers: currentCache(), outcome: "superseded" };
  if (blocked) {
    recordDiagnosticEvent("Servers", "Server list refresh stopped because access is blocked", "W");
    clearVpnServersMemoryCache(shortUuid);
    return { servers: [], outcome: "blocked" };
  }

  const subscriptionUrl = await readSubscriptionUrl(shortUuid);
  if (!isCurrent()) return { servers: currentCache(), outcome: "superseded" };
  const profile = await fetchSubscriptionProfile(subscriptionUrl, shortUuid);
  if (!isCurrent()) return { servers: currentCache(), outcome: "superseded" };
  if (profile) {
    setSubscriptionUsageBlocked(shortUuid, profile.isUsageBlocked);
    setUpdateRequired(profile.isUpdateRequired);
    writeSubSyncState(profile.intervalMs);
    if (profile.trafficLimitBytes !== null || profile.trafficUsedBytes !== null) {
      updateSession({
        trafficLimitBytes: profile.trafficLimitBytes ?? getSession().trafficLimitBytes,
        trafficUsedBytes: profile.trafficUsedBytes ?? getSession().trafficUsedBytes,
      });
    }
    if (profile.isUsageBlocked) {
      clearVpnServersMemoryCache(shortUuid);
      return { servers: [], outcome: "blocked" };
    }
    if (debug) console.log("[fetchVpnServers] profile links count:", profile.links.length);
  }

  if (!profile) {
    recordDiagnosticEvent(
      "Servers",
      `Subscription profile unavailable; cached_servers=${getCachedVpnServers().length}`,
      "W",
    );
    return { servers: getCachedVpnServers(), outcome: "unavailable" };
  }

  const links = profile.links;
  if (links.length === 0) {
    // A proxy/server error can also have an empty body. Only a successful
    // empty subscription is authoritative; otherwise retain the last known
    // server list for this same account.
    if (profile.isSuccessful) {
      recordDiagnosticEvent("Servers", "Successful subscription response contains no servers", "W");
      clearVpnServersMemoryCache(shortUuid);
      return { servers: [], outcome: "empty" };
    }
    recordDiagnosticEvent("Servers", "Unsuccessful empty response ignored; retaining cached servers", "W");
    return { servers: getCachedVpnServers(), outcome: "unavailable" };
  }

  const servers = prepareVpnServersForCache(
    shortUuid,
    parseVpnServersFromLinks(links),
  );

  if (debug) console.log("[fetchVpnServers] Parsed servers:", servers.length, "of", links.length);
  recordDiagnosticEvent(
    "Servers",
    `Server list parsed; links=${links.length}, valid_servers=${servers.length}`,
  );
  const generation = writeVpnServersMemoryCache(shortUuid, servers);

  const metadataTask = enrichVpnServersWithNodes(cloneVpnServers(servers));
  metadataTask
    .then((enriched) => {
      if (
        getSession().shortUuid === shortUuid &&
        vpnServersCacheGeneration === generation
      ) {
        writeVpnServersMemoryCache(shortUuid, enriched);
      }
    })
    .catch(() => {
      if (debug) console.warn("[fetchVpnServers] nodes enrichment failed");
      recordDiagnosticEvent("Servers", "Server availability metadata refresh failed", "W");
    });

  const enriched = await settleStartupStep(
    "serverMetadata",
    metadataTask,
    SERVER_METADATA_TIMEOUT_MS,
  );
  if (!isCurrent()) return { servers: currentCache(), outcome: "superseded" };
  if (enriched) {
    if (isCurrent() && vpnServersCacheGeneration === generation) {
      writeVpnServersMemoryCache(shortUuid, enriched);
    }
    const onlineCount = enriched.filter((server) => server.isOnline).length;
    recordDiagnosticEvent(
      "Servers",
      `Server availability metadata applied; online=${onlineCount}, total=${enriched.length}`,
      "D",
    );
    return { servers: cloneVpnServers(enriched), outcome: "loaded" };
  }

  recordDiagnosticEvent("Servers", "Server metadata timed out; using parsed server list", "W");
  return { servers: cloneVpnServers(servers), outcome: "loaded" };
}

export type { Session };
