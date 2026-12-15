import garlandPartnerLightUrl from "../assets/newyear/garland-light-partner.webp";
import { serverNow } from "../session/serverTime";
import garlandTitleLightUrl from "../assets/newyear/garland-light-title.webp";
import garlandPartnerUrl from "../assets/newyear/garland-partner.webp";
import garlandTitleUrl from "../assets/newyear/garland-title.webp";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { openExternalUrl } from "../session/externalLinks";
import { exit } from "@tauri-apps/plugin-process";
import { t, tf, formatDecimal, getSavedLang, type StringKey } from "../i18n";
import SubscriptionSheet from "../components/SubscriptionSheet";
import { announcementsOnAppOpened, useAnnouncementsUnread } from "../session/announcements";
import SubscriptionExpiryText from "../components/SubscriptionExpiryText";
import ScrollEdgeAffordance from "../components/ScrollEdgeAffordance";
import { useAnimatedDialogClose } from "../components/useAnimatedDialogClose";
import {
  forceCheckUpdate,
  retryUpdate,
  startUpdateDownload,
  useUpdateState,
} from "../session/updateStore";
// UpdateBanner now mounts in App as a top-of-window overlay so it
// covers every screen, not only Home.
import {
  countryFlagForUi,
  serverCountryCodeForUi,
  serverDisplayName,
} from "../components/serverDisplay";
import { findSameServer, hasSameVpnConfig, serverProtocol } from "../session/serverSelection";
import {
  fetchVpnServers,
  getSubscriptionUsageBlocked,
  getUpdateRequired,
  isAvailableVpnServer,
  pingHwidOnly,
  startPendingPurchaseRefreshIfNeeded,
  subscribeSubscriptionUsageBlocked,
  syncSubscription,
  type VpnServer,
} from "../session/auth";
import { getSession, useSession, type UserPlan } from "../session/store";
import { connectVpn, disconnectVpn, useVpnRuntime, clearVpnError } from "../session/vpnState";
import {
  measureVpnServerPing,
  selectBestVerifiedVpnServer,
  selectBestVpnServer,
} from "../session/serverQuality";
import { stableServerId } from "../session/serverSelection";
import { formatDateDots } from "../session/dateFormat";
import {
  isSubscriptionReminderSnoozed,
  readSubscriptionReminderSnooze,
  snoozeSubscriptionReminder,
} from "../session/subscriptionReminderSnooze";
import type { SelectedServer } from "../App";
import "./HomeScreen.css";
import Snowfall from "../components/Snowfall";
import ButtonMoments from "../components/ButtonMoments";
import { fireworksActive, launchFireworks, TitleFireworksLayer } from "../components/TitleFireworks";
import FriendSecretOverlay, { friendSecretFor, hasFriendSecret, type FriendSecret as FriendSecretData } from "../components/FriendSecret";
import {
  acceptNewYearOffer,
  daysToNewYear,
  markNewYearOfferAnswered,
  nextNewYear,
  newYearOfferDue,
  newYearPartEnabled,
  useNewYearDecor,
  useNewYearParts,
  newYearButtonWear,
} from "../session/season";
import { saveTheme } from "../session/theme";
import SantaWorkshop from "../components/SantaWorkshop";
import { useRouterProtection } from "../session/useRouterProtection";
import MaterialIcon from "../components/MaterialIcon";
import YearSummary, { YearSummaryChip } from "../components/YearSummary";
import {
  loadYearSummary,
  OPEN_YEAR_SUMMARY_EVENT,
  takeYearSummaryRequest,
  yearSummaryDays,
} from "../session/yearSummary";
import { dismissPaymentSuccess, usePaymentSuccessVisible } from "../session/notifications";
import { getCachedProfileDelays } from "../session/serverProbe";
import { trafficResetText } from "../session/trafficReset";
import { serverProfileConfig } from "../session/vpn";

function countryName(code: string | null | undefined): string {
  if (!code) return "";
  const key = `country_${code.toUpperCase()}` as StringKey;
  return t(key) ?? code;
}

function pingColor(ping: number): string {
  if (ping < 100) return "var(--success)";
  if (ping < 200) return "var(--warning)";
  return "var(--danger)";
}

function planLabel(plan: UserPlan, displayName?: string | null): string {
  if (displayName && plan !== "EXPIRED") return displayName;
  switch (plan) {
    case "PAID":
      return t("plan_unknown_name");
    case "ADMIN":
      return t("plan_unknown_name");
    case "EXPIRED":
      return t("plan_expired");
    case "FREE_TRIAL":
    default:
      return t("plan_free");
  }
}

function planBadgeClass(plan: UserPlan): string {
  switch (plan) {
    case "PAID":
    case "ADMIN":
      return "home-sub__plan home-sub__plan--green";
    case "EXPIRED":
      return "home-sub__plan home-sub__plan--red";
    case "FREE_TRIAL":
    default:
      return "home-sub__plan home-sub__plan--orange";
  }
}

function formatSessionBytes(bytes: number): string {
  const isRu = getSavedLang() === "ru";
  const gb = isRu ? "ГБ" : "GB";
  const mb = isRu ? "МБ" : "MB";
  if (bytes < 1024 * 1024) return `${formatDecimal(0, 2)} ${mb}`;
  if (bytes < 1024 * 1024 * 1024) return `${formatDecimal(bytes / (1024 * 1024), 1)} ${mb}`;
  return `${formatDecimal(bytes / (1024 * 1024 * 1024), 2)} ${gb}`;
}

function formatElapsed(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${pad(h)}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

function formatTrafficBytes(bytes: number): string {
  const isRu = getSavedLang() === "ru";
  const gb = isRu ? "ГБ" : "GB";
  const mb = isRu ? "МБ" : "MB";
  if (bytes < 1024 * 1024) return `0 ${mb}`;
  if (bytes < 1024 * 1024 * 1024) return `${formatDecimal(bytes / (1024 * 1024), 1)} ${mb}`;
  return `${formatDecimal(bytes / (1024 * 1024 * 1024), 1)} ${gb}`;
}

function trafficProgressColor(progress: number): string {
  if (progress >= 0.9) return "var(--danger)";
  if (progress >= 0.7) return "var(--warning)";
  return "var(--success)";
}

function planHint(plan: UserPlan, expiresAt: number | null): ReactNode {
  // A trial has an end date too (3 days); show it the same way as a paid plan.
  if (expiresAt && (plan === "PAID" || plan === "ADMIN" || plan === "FREE_TRIAL")) {
    return (
      <SubscriptionExpiryText
        expiresAt={expiresAt}
        text={tf("plan_until", formatDateDots(expiresAt))}
      />
    );
  }
  if (plan === "FREE_TRIAL") return t("free_tier_hint");
  if (plan === "EXPIRED") return t("plan_expired");
  return "";
}

export function SubscriptionSummaryCard({
  plan,
  planDisplayName,
  planExpiresAt,
  trafficUsedBytes,
  trafficLimitBytes,
  trafficResetAt = null,
  checking = false,
  onClick,
}: {
  plan: UserPlan;
  planDisplayName?: string | null;
  planExpiresAt: number | null;
  trafficUsedBytes: number;
  trafficLimitBytes: number;
  trafficResetAt?: number | null;
  checking?: boolean;
  onClick?: () => void;
}) {
  const usedBytes = Math.max(0, trafficUsedBytes);
  const limitBytes = Math.max(0, trafficLimitBytes);
  const hasTrafficLimit = limitBytes > 0;
  const trafficProgress = hasTrafficLimit ? Math.min(usedBytes / limitBytes, 1) : 0;
  const reset = trafficResetText(trafficResetAt, limitBytes);
  const exhausted = hasTrafficLimit && usedBytes >= limitBytes;
  // Under the bar: when the limit renews; in red once it is used up.
  const usageNote = exhausted
    ? reset ? tf("traffic_exhausted_reset", reset.when) : t("traffic_exhausted")
    : reset ? tf("traffic_reset_short", reset.when) : null;

  return (
    <div className="home-card home-card--clickable home-card--sub" onClick={onClick}>
      <div className="home-card__row">
        <div className="home-card__info">
          <div className="home-sub__label">{t("subscription")}</div>
          <div className={planBadgeClass(plan)}>{planLabel(plan, planDisplayName)}</div>
          <div className="home-sub__hint">
            {checking ? t("loading_data") : planHint(plan, planExpiresAt)}
          </div>
        </div>
        {hasTrafficLimit && (
          <div className="home-sub-usage" aria-label={t("traffic")}>
            <div className="home-sub-usage__value">
              {formatTrafficBytes(usedBytes)} / {formatTrafficBytes(limitBytes)}
            </div>
            <div className="home-sub-usage__progress">
              <div
                className="home-sub-usage__fill"
                style={{
                  width: `${trafficProgress * 100}%`,
                  background: trafficProgressColor(trafficProgress),
                }}
              />
            </div>
            {usageNote && (
              <div
                className={`home-sub-usage__reset${exhausted ? " home-sub-usage__reset--exhausted" : ""}`}
              >
                {usageNote}
              </div>
            )}
          </div>
        )}
        <svg className="home-card__arrow" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <polyline points="9 18 15 12 9 6" />
        </svg>
      </div>
    </div>
  );
}

const SUBSCRIPTION_REMINDER_DAY_MS = 86_400_000;

function ruDayWord(days: number): string {
  const mod10 = days % 10;
  const mod100 = days % 100;
  if (mod10 === 1 && mod100 !== 11) return "день";
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return "дня";
  return "дней";
}

function expiringSubscriptionTitle(daysLeft: number): string {
  if (daysLeft <= 0) return t("subscription_expiry_today");
  if (getSavedLang() === "ru") {
    return `${t("subscription_expiring_prefix")} ${daysLeft} ${ruDayWord(daysLeft)}`;
  }
  return `${t("subscription_expiring_prefix")} ${daysLeft} ${daysLeft === 1 ? "day" : "days"}`;
}

function subscriptionReminder(plan: UserPlan, expiresAt: number | null): { title: string } | null {
  if (plan === "EXPIRED") {
    return { title: t("subscription_expired_title") };
  }
  if (plan !== "PAID" || expiresAt === null) return null;
  const msLeft = expiresAt - Date.now();
  if (msLeft < 0 || msLeft > 3 * SUBSCRIPTION_REMINDER_DAY_MS) return null;
  return {
    title: expiringSubscriptionTitle(Math.ceil(msLeft / SUBSCRIPTION_REMINDER_DAY_MS)),
  };
}

function toSelectedServer(server: VpnServer): SelectedServer {
  return {
    id: server.id,
    name: server.name,
    country: server.country,
    address: server.address,
    port: server.port,
    uuid: server.uuid,
    flow: server.flow,
    security: server.security,
    sni: server.sni,
    fingerprint: server.fingerprint,
    public_key: server.public_key,
    short_id: server.short_id,
    network: server.network,
    path: server.path,
    mode: server.mode,
    spx: server.spx,
    host: server.host ?? "",
    alpn: server.alpn ?? "",
    header_type: server.header_type ?? "",
    service_name: server.service_name ?? "",
    extra: server.extra ?? "",
    protocol: serverProtocol(server),
    obfs_password: server.obfs_password ?? "",
    pin_sha256: server.pin_sha256 ?? "",
    port_hopping: server.port_hopping ?? "",
    ech_config_list: server.ech_config_list ?? "",
    final_mask: server.final_mask ?? "",
  };
}

function canUseSelectedServerFallback(server: SelectedServer | null): server is SelectedServer {
  const session = getSession();
  return Boolean(
    server &&
      !getSubscriptionUsageBlocked() &&
      session.userPlan !== "EXPIRED" &&
      server.uuid !== "00000000-0000-0000-0000-000000000000" &&
      server.address &&
      server.address !== "127.0.0.1" &&
      server.address !== "0.0.0.0",
  );
}

let blockDialogShownThisSession = false;


/**
 * New Year: a string of lights draped over a name in the top bar, cut from
 * a picture of exactly this line (so only for the Meow VPN partner). Laid
 * over the name and sized to it; one picture for each theme, CSS shows the
 * one that fits.
 */
function Garland({ dark, light }: { dark: string; light: string }) {
  return (
    <>
      <img className="home-topbar__garland home-topbar__garland--dark" src={dark} alt="" aria-hidden="true" draggable={false} />
      <img className="home-topbar__garland home-topbar__garland--light" src={light} alt="" aria-hidden="true" draggable={false} />
    </>
  );
}
export default function HomeScreen({
  onLogout: _onLogout,
  onSettings,
  onNotifications,
  openPlansRequested = false,
  onOpenPlansHandled,
  onServers,
  onStats,
  onSpeedTest,
  selectedServer,
  automaticServerSelection,
  autostartConnectRequested = false,
  onAutostartConnectHandled,
  browserPreview = false,
  onServerChange,
}: {
  onLogout: () => void;
  onSettings: () => void;
  onNotifications: () => void;
  /** «Открыть тарифы» in an announcement: open the plans sheet once. */
  openPlansRequested?: boolean;
  onOpenPlansHandled?: () => void;
  onServers: () => void;
  onStats: () => void;
  onSpeedTest: () => void;
  selectedServer: SelectedServer | null;
  automaticServerSelection: boolean;
  autostartConnectRequested?: boolean;
  onAutostartConnectHandled?: () => void;
  browserPreview?: boolean;
  onServerChange: (server: SelectedServer) => void;
}) {
  const newYearDecor = useNewYearDecor();
  // Re-render when a part is turned on or off in Settings.
  useNewYearParts();
  const newYearGarland = newYearDecor && newYearPartEnabled("logo") && t("app_partner") === "× Meow VPN";
  const homeRootRef = useRef<HTMLDivElement>(null);
  const session = useSession();
  // From 00:00 on 1 December (local time) a paid user is offered the New
  // Year mood once a season; checked every minute so it also appears when
  // the app was left open over midnight.
  const [newYearOffer, setNewYearOffer] = useState(() => newYearOfferDue(session.userPlan));
  const [santaWorkshop, setSantaWorkshop] = useState(false);
  // The year's summary: 1–14 January (each at their own midnight), for those
  // with a subscription. Asked again each second, so at midnight the
  // countdown gives way to it there and then.
  const [summaryDays, setSummaryDays] = useState(() => yearSummaryDays());
  useEffect(() => {
    const timer = window.setInterval(() => setSummaryDays(yearSummaryDays()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const summaryPaid = session.isLinked && (session.userPlan === "PAID" || session.userPlan === "ADMIN");
  const yearSummaryChip = summaryDays && summaryPaid;
  const [yearSummaryOpen, setYearSummaryOpen] = useState(false);
  // Fetched as soon as the chip shows, so the window opens straight onto it.
  useEffect(() => {
    if (yearSummaryChip) void loadYearSummary();
  }, [yearSummaryChip]);
  // «Открыть итоги года» from an announcement (any day: it says they are ready).
  useEffect(() => {
    const open = () => {
      if (takeYearSummaryRequest() && getSession().isLinked) setYearSummaryOpen(true);
    };
    open();
    window.addEventListener(OPEN_YEAR_SUMMARY_EVENT, open);
    return () => window.removeEventListener(OPEN_YEAR_SUMMARY_EVENT, open);
  }, []);
  useEffect(() => {
    const check = () => setNewYearOffer(newYearOfferDue(session.userPlan));
    check();
    const timer = window.setInterval(check, 60_000);
    return () => window.clearInterval(timer);
  }, [session.userPlan]);
  const subscriptionUsageBlocked = useSyncExternalStore(
    subscribeSubscriptionUsageBlocked,
    getSubscriptionUsageBlocked,
    getSubscriptionUsageBlocked,
  );
  const updateRequired = useSyncExternalStore(
    subscribeSubscriptionUsageBlocked,
    getUpdateRequired,
    getUpdateRequired,
  );
  const vpn = useVpnRuntime();
  const { connected, connecting, disconnecting, sessionBytes, sessionStartTime, lastError } = vpn;
  const previewSubscriptionOpen =
    browserPreview && new URLSearchParams(window.location.search).get("subscription") === "1";
  const [showSubscription, setShowSubscription] = useState(previewSubscriptionOpen);
  const [selectCurrentTariffOnSubscriptionOpen, setSelectCurrentTariffOnSubscriptionOpen] =
    useState(false);
  const [showTrialInfo, setShowTrialInfo] = useState(false);
  const [showBlockedDialog, setShowBlockedDialog] = useState(false);
  const [subscriptionReminderSnooze, setSubscriptionReminderSnooze] = useState(
    readSubscriptionReminderSnooze,
  );
  const [subscriptionReminderClock, setSubscriptionReminderClock] = useState(Date.now);
  const prevBlocked = useRef(subscriptionUsageBlocked);
  const [checkingSubscriptionAccess, setCheckingSubscriptionAccess] = useState(false);
  const [preparingConnection, setPreparingConnection] = useState(false);
  const toggleGeneration = useRef(0);
  const autostartConnectHandled = useRef(false);
  const activating = connecting || preparingConnection;

  const elapsed = sessionStartTime
    ? Math.floor((Date.now() - sessionStartTime) / 1000)
    : 0;

  // Ping for the selected server (refreshed when selection changes).
  const [ping, setPing] = useState(0);

  const reminder = subscriptionReminder(session.userPlan, session.planExpiresAt);
  const subscriptionReminderIsSnoozed = isSubscriptionReminderSnoozed(
    subscriptionReminderSnooze,
    session.planExpiresAt,
    subscriptionReminderClock,
  );
  const showSubscriptionReminder =
    !subscriptionUsageBlocked &&
    reminder !== null &&
    !subscriptionReminderIsSnoozed;
  const subscriptionTrafficUsedBytes = Math.max(0, session.trafficUsedBytes);
  const subscriptionTrafficLimitBytes = Math.max(0, session.trafficLimitBytes);

  useEffect(() => {
    const nowMillis = Date.now();
    setSubscriptionReminderClock(nowMillis);
    if (!isSubscriptionReminderSnoozed(
      subscriptionReminderSnooze,
      session.planExpiresAt,
      nowMillis,
    )) return;

    const timer = window.setTimeout(
      () => setSubscriptionReminderClock(Date.now()),
      Math.max(1, subscriptionReminderSnooze.untilMillis - nowMillis),
    );
    return () => window.clearTimeout(timer);
  }, [
    session.planExpiresAt,
    subscriptionReminderSnooze.expiresAtMillis,
    subscriptionReminderSnooze.untilMillis,
  ]);

  useEffect(() => {
    if (browserPreview) return;
    // Force-sync on mount so the block state lands before the user can act,
    // bypassing the 12h throttle of the unforced syncSubscription.
    void syncSubscription({ force: true }).catch(() => {});
    // Do not make the first server refresh wait for the bot sync above. The
    // subscription endpoint is authoritative for server availability. Reuse
    // the access ping instead of issuing it twice inside fetchVpnServers().
    void pingHwidOnly()
      .then((blocked) => blocked ? [] : fetchVpnServers({ skipAccessPing: true }))
      .catch(() => []);
    startPendingPurchaseRefreshIfNeeded();

    const BLOCK_POLL_MS = 30_000;
    const checkBlock = () => void pingHwidOnly().catch(() => {});
    const timer = window.setInterval(checkBlock, BLOCK_POLL_MS);
    window.addEventListener("focus", checkBlock);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", checkBlock);
    };
  }, [browserPreview]);

  useEffect(() => {
    if (subscriptionUsageBlocked) {
      setShowSubscription(false);
      setShowTrialInfo(false);
      // Show dialog automatically only:
      // 1. First time this session (app startup) — blockDialogShownThisSession is false
      // 2. Real-time transition: was unblocked → now blocked (prevBlocked was false)
      // NOT on re-mount (navigating back from Settings/Stats).
      const isRealTimeTransition = !prevBlocked.current;
      if (!blockDialogShownThisSession || isRealTimeTransition) {
        blockDialogShownThisSession = true;
        setShowBlockedDialog(true);
      }
    } else {
      setShowBlockedDialog(false);
    }
    prevBlocked.current = subscriptionUsageBlocked;
  }, [subscriptionUsageBlocked]);

  const openSubscription = async (selectCurrentTariff = false) => {
    if (checkingSubscriptionAccess || subscriptionUsageBlocked) return;
    setCheckingSubscriptionAccess(true);
    try {
      if (!(await pingHwidOnly().catch(() => false))) {
        setSelectCurrentTariffOnSubscriptionOpen(selectCurrentTariff);
        setShowSubscription(true);
      }
    } finally {
      setCheckingSubscriptionAccess(false);
    }
  };

  const hasUnreadAnnouncements = useAnnouncementsUnread();
  // One feed request per run, for the bell's dot.
  useEffect(() => {
    if (!browserPreview) announcementsOnAppOpened();
  }, [browserPreview]);
  useEffect(() => {
    if (!openPlansRequested) return;
    onOpenPlansHandled?.();
    void openSubscription();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openPlansRequested]);

  // Ping the selected server so the home card mirrors phone (latency on the right).
  useEffect(() => {
    if (browserPreview) {
      setPing(0);
      return;
    }
    if (!selectedServer) {
      setPing(0);
      return;
    }
    let cancelled = false;
    setPing(0);
    void (async () => {
      const pingServer: VpnServer = {
        host: "",
        alpn: "",
        header_type: "",
        service_name: "",
        extra: "",
        ...selectedServer,
        id: selectedServer.id ?? stableServerId(selectedServer),
        isOnline: true,
        sortOrder: 0,
      };
      const ms = await measureVpnServerPing(pingServer, { force: true });
      if (!cancelled) setPing(ms);
    })();
    return () => {
      cancelled = true;
    };
  }, [browserPreview, selectedServer]);

  const [localError, setLocalError] = useState<string | null>(null);
  const vpnError = localError ?? lastError;

  /** null: no matching server; "load_failed": the list could not be fetched. */
  const prepareServerForConnect = async (): Promise<SelectedServer | null | "load_failed"> => {
    if (!automaticServerSelection && !selectedServer) return null;

    // Refresh plan metadata in the background; direct subscription access is
    // sufficient to validate and refresh the server used for this connection.
    void syncSubscription({ force: true }).catch(() => {});
    let freshServers: VpnServer[];
    try {
      freshServers = (await fetchVpnServers()).filter(isAvailableVpnServer);
    } catch (error) {
      // Stale selection is an offline fallback only. A successful empty
      // response means access or that endpoint was removed.
      if (canUseSelectedServerFallback(selectedServer)) {
        console.warn("[VPN-UI] server refresh failed; using cached selection", error);
        return selectedServer;
      }
      return "load_failed";
    }
    // AUTO: the best server confirmed by the last full check (3 minutes),
    // else the TCP ranking, as on the phone (VpnToggleController).
    const fresh = automaticServerSelection
      ? selectBestVerifiedVpnServer(freshServers, getCachedProfileDelays(freshServers)) ??
        await selectBestVpnServer(freshServers, { forceProbe: true })
      : findSameServer(selectedServer, freshServers);
    if (!fresh) {
      return null;
    }
    if (!automaticServerSelection) {
      void measureVpnServerPing(fresh, { force: true }).catch(() => -1);
    }

    const resolved = toSelectedServer(fresh);
    if (!hasSameVpnConfig(selectedServer, resolved)) {
      onServerChange(resolved);
    }
    return resolved;
  };

  const startConnection = async () => {
    if (!selectedServer && !automaticServerSelection) {
      setLocalError(t("server_choose"));
      return;
    }
    setLocalError(null);
    clearVpnError();
    const generation = ++toggleGeneration.current;
    setPreparingConnection(true);
    try {
      const serverToConnect = await prepareServerForConnect();
      if (generation !== toggleGeneration.current) return;
      if (serverToConnect === "load_failed") {
        setLocalError(t("servers_load_error_details"));
        return;
      }
      if (!serverToConnect) {
        // An expired plan leaves only the panel's placeholder entries.
        setLocalError(t(
          session.userPlan === "EXPIRED"
            ? "subscription_expired_connect"
            : automaticServerSelection ? "servers_empty" : "server_selected_unavailable",
        ));
        return;
      }
      const serverConfig = serverProfileConfig(serverToConnect);
      await connectVpn(serverConfig);
    } catch (e) {
      console.error("[VPN-UI] connectVpn() error:", e);
    } finally {
      if (generation === toggleGeneration.current) {
        setPreparingConnection(false);
      }
    }
  };

  const handleToggle = async () => {
    if (browserPreview) return;
    if (disconnecting) return;
    if (preparingConnection && !connecting && !connected) {
      toggleGeneration.current++;
      setPreparingConnection(false);
      return;
    }
    if (connected || activating) {
      toggleGeneration.current++;
      setPreparingConnection(false);
      try {
        await disconnectVpn();
      } catch (e) {
        console.error("[VPN-UI] disconnectVpn() error:", e);
      }
      return;
    }
    await startConnection();
  };

  useEffect(() => {
    if (!autostartConnectRequested) {
      autostartConnectHandled.current = false;
      return;
    }
    if (autostartConnectHandled.current) return;
    autostartConnectHandled.current = true;
    onAutostartConnectHandled?.();

    // Reuse the same preparation path as the power button, but never toggle
    // an existing/in-flight connection off when an autostart request arrives.
    if (
      browserPreview ||
      subscriptionUsageBlocked ||
      updateRequired ||
      connected ||
      connecting ||
      disconnecting ||
      preparingConnection
    ) {
      return;
    }
    void startConnection();
  }, [autostartConnectRequested]);

  // The home router may already send this computer through the VPN.
  const routerVpn = useRouterProtection();
  const routerOnly = routerVpn.active && !connected && !activating && !disconnecting;

  const statusText = activating
    ? t("state_connecting")
    : disconnecting
      ? t("state_disconnecting")
    : connected
      ? t("state_connected")
      : routerOnly
        ? [t("state_router_vpn"), routerVpn.serverName].filter(Boolean).join(" · ")
        : t("state_disconnected");

  const statusClass = activating
    ? "home__status-label--connecting"
    : disconnecting
      ? "home__status-label--disconnecting"
    : connected || routerOnly
      ? "home__status-label--on"
      : "";

  const paymentSuccessVisible = usePaymentSuccessVisible();
  // The title sends up fireworks (New Year, its part on); on our own
  // accounts it opens their greeting first (FriendSecret).
  const titleFireworksOn = newYearDecor && newYearPartEnabled("fireworks");
  const friendSecret = hasFriendSecret(session.telegramId);
  const [friendOpen, setFriendOpen] = useState<FriendSecretData | null>(null);
  const onTitle = () => {
    const mine = fireworksActive() ? null : friendSecretFor(session.telegramId);
    if (mine) setFriendOpen(mine);
    else if (titleFireworksOn) launchFireworks();
  };

  return (
    <div className="home-root" ref={homeRootRef}>
      {newYearDecor && (newYearPartEnabled("snow") || newYearPartEnabled("outfit")) && <Snowfall hostRef={homeRootRef} />}
      {paymentSuccessVisible && <PaymentSuccessBanner onDismiss={dismissPaymentSuccess} />}
      <TitleFireworksLayer />
      <FriendSecretOverlay friend={friendOpen} onClose={() => setFriendOpen(null)} />
      <div className="home-topbar">
        <div className="home-topbar__brand">
          <span
            className={`home-topbar__title ${titleFireworksOn || friendSecret ? "home-topbar__title--tappable" : ""}`}
            onClick={titleFireworksOn || friendSecret ? onTitle : undefined}
          >
            ToBeVPN
            {newYearGarland && <Garland dark={garlandTitleUrl} light={garlandTitleLightUrl} />}
          </span>
          <span
            className={`home-topbar__partner ${friendSecret && titleFireworksOn ? "home-topbar__title--tappable" : ""}`}
            // Our own: their title opens the greeting, the partner's name the fireworks.
            onClick={friendSecret && titleFireworksOn ? launchFireworks : undefined}
          >
            {t("app_partner")}
            {newYearGarland && <Garland dark={garlandPartnerUrl} light={garlandPartnerLightUrl} />}
          </span>
        </div>
{newYearDecor && newYearPartEnabled("countdown") && !summaryDays && <NewYearCountdown onOpen={() => setSantaWorkshop(true)} />}
{yearSummaryChip && <YearSummaryChip onOpen={() => setYearSummaryOpen(true)} />}
<div className="home-topbar__actions">
          <button
            className="home-topbar__btn home-topbar__bell"
            onClick={onNotifications}
            title={t("notifications_title")}
            aria-label={t(hasUnreadAnnouncements ? "notifications_bell_new" : "notifications_title")}
          >
            <MaterialIcon name="notifications" size={22} />
            {hasUnreadAnnouncements && <span className="home-topbar__dot" />}
          </button>
          <button className="home-topbar__btn" onClick={onSettings} title={t("settings")}>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="12" r="3"/>
            <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>
          </svg>
        </button>
        </div>
      </div>

      {!subscriptionUsageBlocked && session.userPlan === "FREE_TRIAL" && (
        <button
          className="home-trial-banner"
          type="button"
          onClick={() => setShowTrialInfo(true)}
        >
          <span className="home-trial-banner__icon">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="10" />
              <line x1="12" y1="8" x2="12" y2="12" />
              <line x1="12" y1="16" x2="12.01" y2="16" />
            </svg>
          </span>
          <span className="home-trial-banner__text">{t("trial_access_banner")}</span>
        </button>
      )}

      <ScrollEdgeAffordance className="home-content">
        {/* A hat on the button rises well above it: the button comes lower,
            so the hat does not cover the top bar (the scarf needs no room). */}
        <div
          className={`home-connect-area ${newYearDecor && newYearPartEnabled("outfit") && newYearButtonWear() !== "scarf" ? "home-connect-area--hat" : ""}`}
        >
          <button
            className={`home-power ${connected ? "home-power--on" : ""} ${activating ? "home-power--connecting" : ""} ${disconnecting ? "home-power--disconnecting" : ""} ${subscriptionUsageBlocked ? "home-power--blocked" : ""}`}
            onClick={subscriptionUsageBlocked ? () => setShowBlockedDialog(true) : handleToggle}
          >
            <svg width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M18.36 6.64a9 9 0 1 1-12.73 0"/>
              <line x1="12" y1="2" x2="12" y2="12"/>
            </svg>
            <ButtonMoments
              connected={connected}
              idle={!connected && !activating && !disconnecting}
              enabled={newYearDecor && newYearPartEnabled("scenes")}
            />
          </button>
          <div className={`home__status-label ${statusClass}`}>{statusText}</div>
          {connected && routerVpn.active && (
            <div className="home-router-hint">
              <span className="home-router-hint__text">
                {routerVpn.serverName
                  ? tf("home_router_vpn_hint", routerVpn.serverName)
                  : t("home_router_vpn_hint_plain")}
              </span>
              <button type="button" className="home-router-hint__btn" onClick={handleToggle}>
                {t("home_router_vpn_turn_off")}
              </button>
            </div>
          )}
          {vpnError && !subscriptionUsageBlocked && (
            <div className="home__vpn-error">{vpnError}</div>
          )}
        </div>

        {showSubscriptionReminder && reminder && (
          <div className="home-sub-reminder">
            <div className="home-sub-reminder__body">
              <div className="home-sub-reminder__title">{reminder.title}</div>
              <div className="home-sub-reminder__text">{t("subscription_renew_reminder_desc")}</div>
            </div>
            <div className="home-sub-reminder__actions">
              <button
                type="button"
                className="home-sub-reminder__btn home-sub-reminder__btn--primary"
                onClick={() => void openSubscription(true)}
              >
                {t("subscription_renew_action")}
              </button>
              <button
                type="button"
                className="home-sub-reminder__btn home-sub-reminder__btn--text"
                onClick={() => {
                  const nowMillis = Date.now();
                  setSubscriptionReminderSnooze(
                    snoozeSubscriptionReminder(session.planExpiresAt, nowMillis),
                  );
                  setSubscriptionReminderClock(nowMillis);
                }}
              >
                {t("update_banner_later")}
              </button>
            </div>
          </div>
        )}

        {/* Server card */}
        <div className={`home-card ${subscriptionUsageBlocked ? "" : "home-card--clickable"}`} onClick={subscriptionUsageBlocked ? undefined : onServers}>
          <div className="home-card__row">
            {selectedServer && !subscriptionUsageBlocked ? (
              <span className="home-server__flag">
                {countryFlagForUi(selectedServer.country, selectedServer.name)}
              </span>
            ) : (
              <span className="home-card__icon home-card__icon--outline">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="10" />
                  <line x1="2" y1="12" x2="22" y2="12" />
                  <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
                </svg>
              </span>
            )}
            <div className="home-card__info">
              <div className="home-card__title">
                {selectedServer && !subscriptionUsageBlocked
                  ? serverDisplayName(selectedServer.name, selectedServer.country)
                  : t("server_choose")}
              </div>
              {selectedServer && !subscriptionUsageBlocked && (
                <div className="home-card__subtitle">
                  {automaticServerSelection
                    ? t("server_auto_selected")
                    : countryName(
                        serverCountryCodeForUi(
                          selectedServer.country,
                          selectedServer.name,
                        ),
                      )}
                </div>
              )}
            </div>
            {selectedServer && !subscriptionUsageBlocked && ping !== 0 && (
              <div className="home-card__ping">
                {ping > 0 ? (
                  <>
                    <span className="home-card__ping-value" style={{ color: pingColor(ping) }}>
                      {ping}
                    </span>
                    <span className="home-card__ping-unit">{t("speed_unit_ms")}</span>
                  </>
                ) : (
                  <span className="home-card__ping-unavailable">{t("server_unavailable")}</span>
                )}
              </div>
            )}
            <svg className="home-card__arrow" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="9 18 15 12 9 6"/>
            </svg>
          </div>
        </div>

        {/* Current session card — mirrors phone's TrafficCard */}
        <div className="home-card home-card--clickable" onClick={onStats}>
          <div className="home-session__header">
            <span className="home-card__label">{t("current_session")}</span>
            <svg className="home-card__arrow" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="9 18 15 12 9 6"/>
            </svg>
          </div>

          <div className="home-session__metrics">
            <div className="home-session__metric">
              <div className="home-session__value">{formatSessionBytes(sessionBytes)}</div>
              <div className="home-session__label">{t("traffic")}</div>
            </div>
            <div className="home-session__metric">
              <div className="home-session__value">{formatElapsed(elapsed)}</div>
              <div className="home-session__label">{t("session_time")}</div>
            </div>
          </div>
        </div>

        {/* Speed test card */}
        <div className="home-card home-card--clickable" onClick={onSpeedTest}>
          <div className="home-card__row">
            <span className="home-card__bare-icon">
              <svg width="28" height="28" viewBox="0 0 24 24" fill="currentColor">
                <path d="M20.38 8.57l-1.23 1.85a8 8 0 0 1-.22 7.58H5.07A8 8 0 0 1 15.58 6.85l1.85-1.23A10 10 0 0 0 3.35 19a2 2 0 0 0 1.72 1h13.85a2 2 0 0 0 1.74-1 10 10 0 0 0-.27-10.44zm-9.79 6.84a2 2 0 0 0 2.83 0l5.66-8.49-8.49 5.66a2 2 0 0 0 0 2.83z"/>
              </svg>
            </span>
            <div className="home-card__info">
              <div className="home-card__title">{t("speed_test_title")}</div>
              <div className="home-card__subtitle">{t("speed_test_subtitle")}</div>
            </div>
            <svg className="home-card__arrow" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="9 18 15 12 9 6"/>
            </svg>
          </div>
        </div>

        {/* Subscription card */}
        {subscriptionUsageBlocked ? (
          <div
            className="home-card home-card--clickable home-card--sub home-card--blocked"
            onClick={() => setShowBlockedDialog(true)}
          >
            <div className="home-card__row">
              <span className="home-card__blocked-icon">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="10" />
                  <line x1="12" y1="8" x2="12" y2="12" />
                  <line x1="12" y1="16" x2="12.01" y2="16" />
                </svg>
              </span>
              <div className="home-card__info">
                <div className="home-sub__label">{t("subscription")}</div>
                <div className="home-sub__blocked-text">{t("usage_blocked")}</div>
              </div>
              <svg className="home-card__arrow" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="9 18 15 12 9 6"/>
              </svg>
            </div>
          </div>
        ) : (
          <SubscriptionSummaryCard
            plan={session.userPlan}
            planDisplayName={session.planDisplayName}
            planExpiresAt={session.planExpiresAt}
            trafficUsedBytes={subscriptionTrafficUsedBytes}
            trafficLimitBytes={subscriptionTrafficLimitBytes}
            trafficResetAt={session.trafficResetAt}
            checking={checkingSubscriptionAccess}
            onClick={() => void openSubscription()}
          />
        )}
      </ScrollEdgeAffordance>

      {showSubscription && !subscriptionUsageBlocked && (
        <SubscriptionSheet
          initiallySelectCurrentTariff={selectCurrentTariffOnSubscriptionOpen}
          onDismiss={() => {
            setShowSubscription(false);
            setSelectCurrentTariffOnSubscriptionOpen(false);
          }}
        />
      )}

      {showBlockedDialog && (
        <HomeOverlayDialog onDismiss={() => setShowBlockedDialog(false)} centered>
          {(requestClose) => (<>
            <button className="home-trial-dialog__close" onClick={() => requestClose()}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            </button>
            <span className="home-trial-dialog__icon home-trial-dialog__icon--top">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="10" />
                <line x1="12" y1="8" x2="12" y2="12" />
                <line x1="12" y1="16" x2="12.01" y2="16" />
              </svg>
            </span>
            <div className="home-trial-dialog__title">{t("usage_blocked")}</div>
            <div className="home-trial-dialog__text">{t("block_appeal_message")}</div>
            <div className="home-trial-dialog__actions home-trial-dialog__actions--centered">
              <button
                className="home-trial-dialog__btn home-trial-dialog__btn--primary"
                onClick={() => {
                  requestClose(() => {
                    setShowBlockedDialog(false);
                    void openExternalUrl("https://t.me/meow_meow_vpn?direct").catch(() => {});
                  });
                }}
              >
                {t("block_appeal_button")}
              </button>
            </div>
          </>)}
        </HomeOverlayDialog>
      )}

      {showTrialInfo && (
        <HomeOverlayDialog onDismiss={() => setShowTrialInfo(false)}>
          {(requestClose) => (<>
            <div className="home-trial-dialog__header">
              <span className="home-trial-dialog__icon">
                <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="10" />
                  <line x1="12" y1="8" x2="12" y2="12" />
                  <line x1="12" y1="16" x2="12.01" y2="16" />
                </svg>
              </span>
              <div className="home-trial-dialog__title">{t("trial_access_title")}</div>
            </div>
            <div className="home-trial-dialog__text">{t("trial_access_description")}</div>
            <div className="home-trial-dialog__actions">
              <button
                className="home-trial-dialog__btn home-trial-dialog__btn--secondary"
                onClick={() => requestClose()}
              >
                {t("cancel")}
              </button>
              <button
                className="home-trial-dialog__btn home-trial-dialog__btn--primary"
                onClick={() => {
                  requestClose(() => {
                    setShowTrialInfo(false);
                    void openSubscription();
                  });
                }}
              >
                {t("trial_access_open_plans")}
              </button>
            </div>
          </>)}
        </HomeOverlayDialog>
      )}

      {santaWorkshop && (
        <HomeOverlayDialog centered onDismiss={() => setSantaWorkshop(false)}>
          {(requestClose) => (<>
            <SantaWorkshop />
            <div className="home-trial-dialog__actions home-trial-dialog__actions--centered">
              <button className="home-trial-dialog__btn home-trial-dialog__btn--primary" onClick={() => requestClose()}>
                {t("santa_workshop_close")}
              </button>
            </div>
          </>)}
        </HomeOverlayDialog>
      )}

      {newYearOffer && !updateRequired && (
        <HomeOverlayDialog
          centered
          onDismiss={() => {
            markNewYearOfferAnswered();
            setNewYearOffer(false);
          }}
        >
          {(requestClose) => (<>
            <span className="home-newyear-offer__tree" aria-hidden="true">🎄</span>
            <div className="home-trial-dialog__title">{tf("newyear_offer_title", daysPhrase(daysToNewYear()))}</div>
            <div className="home-trial-dialog__text">{t("newyear_offer_text")}</div>
            <div className="home-trial-dialog__actions home-trial-dialog__actions--centered">
              <button className="home-trial-dialog__btn home-trial-dialog__btn--secondary" onClick={() => requestClose()}>
                {t("newyear_offer_later")}
              </button>
              <button
                className="home-trial-dialog__btn home-trial-dialog__btn--primary"
                onClick={() =>
                  requestClose(() => {
                    saveTheme("dark");
                    acceptNewYearOffer();
                    setNewYearOffer(false);
                    // Start again, so the New Year begins with its own
                    // splash (the snow globe) and goes on into the decor.
                    window.location.reload();
                  })
                }
              >
                {t("newyear_offer_accept")}
              </button>
            </div>
          </>)}
        </HomeOverlayDialog>
      )}

      {yearSummaryOpen && <YearSummary onClose={() => setYearSummaryOpen(false)} />}

      {updateRequired && <UpdateRequiredDialog />}
    </div>
  );
}

/**
 * New Year: the countdown in the top bar, between the names and the bell:
 * days left (counting today) through December, the hours, minutes and
 * seconds on the last day; gone once the New Year has come.
 */
function NewYearCountdown({ onOpen }: { onOpen: () => void }) {
  const [now, setNow] = useState(() => serverNow());
  // The midnight it counts to, fixed: past it, it stays at 00:00:00 (the
  // chip is replaced within the second) and never jumps to next year's.
  const [target] = useState(() => nextNewYear());
  const left = Math.max(0, target.getTime() - now.getTime());
  const lastDay = left <= 86_400_000;
  useEffect(() => {
    const timer = window.setInterval(() => setNow(serverNow()), lastDay ? 1000 : 30_000);
    return () => window.clearInterval(timer);
  }, [lastDay]);
  if (now.getMonth() !== 11 && left > 32 * 86_400_000) return null;
  const pad = (n: number) => String(n).padStart(2, "0");
  const seconds = Math.max(0, Math.floor(left / 1000));
  const label = lastDay
    ? `${pad(Math.floor(seconds / 3600))}:${pad(Math.floor((seconds % 3600) / 60))}:${pad(seconds % 60)}`
    : daysCount(daysToNewYear(now));
  return (
    <button type="button" className="home-newyear-countdown" onClick={onOpen}>
      <span className="home-newyear-countdown__tree" aria-hidden="true">🎄</span>
      <span className="home-newyear-countdown__value">{label}</span>
    </button>
  );
}

/** "31 день" / "31 days". */
function daysCount(days: number): string {
  if (getSavedLang() !== "ru") return days === 1 ? "1 day" : `${days} days`;
  const tens = days % 100;
  const ones = days % 10;
  const word = tens >= 11 && tens <= 14 ? "дней" : ones === 1 ? "день" : ones >= 2 && ones <= 4 ? "дня" : "дней";
  return `${days} ${word}`;
}

/** "осталось 31 день" / "31 days", with the right Russian plural. */
function daysPhrase(days: number): string {
  if (getSavedLang() !== "ru") return days === 1 ? "1 day" : `${days} days`;
  const tens = days % 100;
  const ones = days % 10;
  const word = tens >= 11 && tens <= 14 ? "дней" : ones === 1 ? "день" : ones >= 2 && ones <= 4 ? "дня" : "дней";
  const left = ones === 1 && tens !== 11 ? "остался" : "осталось";
  return `${left} ${days} ${word}`;
}

function HomeOverlayDialog({
  children,
  centered = false,
  onDismiss,
}: {
  children: (requestClose: (afterClose?: () => void) => void) => ReactNode;
  centered?: boolean;
  onDismiss: () => void;
}) {
  const { closing, requestClose } = useAnimatedDialogClose(onDismiss);
  return (
    <div
      className={`home-trial-dialog-overlay ${closing ? "home-trial-dialog-overlay--closing" : ""}`}
      onClick={(event) => event.target === event.currentTarget && requestClose()}
    >
      <div
        className={`home-trial-dialog ${centered ? "home-trial-dialog--centered" : ""} ${closing ? "home-trial-dialog--closing" : ""}`}
        role="dialog"
        aria-modal="true"
      >
        {children(requestClose)}
      </div>
    </div>
  );
}

function UpdateRequiredDialog() {
  const updateState = useUpdateState();

  const handleUpdate = async () => {
    if (updateState.kind !== "available") {
      await forceCheckUpdate();
    }
    await startUpdateDownload();
  };

  const downloading = updateState.kind === "downloading";
  const ready = updateState.kind === "ready";
  const failed = updateState.kind === "failed";

  const fraction =
    downloading && updateState.progress.total > 0
      ? Math.min(updateState.progress.downloaded / updateState.progress.total, 1)
      : 0;
  const downloadedMb = downloading
    ? formatDecimal(updateState.progress.downloaded / (1024 * 1024), 1)
    : formatDecimal(0, 1);
  const totalMb =
    downloading && updateState.progress.total > 0
      ? formatDecimal(updateState.progress.total / (1024 * 1024), 1)
      : null;
  const indeterminate = downloading && updateState.progress.indeterminate;

  return (
    <div className="home-trial-dialog-overlay home-trial-dialog-overlay--modal">
      <div className="home-trial-dialog home-trial-dialog--centered">
        <span className="home-trial-dialog__icon home-trial-dialog__icon--top home-trial-dialog__icon--update">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
            <polyline points="7 10 12 15 17 10" />
            <line x1="12" y1="15" x2="12" y2="3" />
          </svg>
        </span>

        {downloading ? (
          <>
            <div className="home-trial-dialog__title">
              {t("update_banner_downloading_title").replace("{version}", updateState.info.version)}
            </div>
            <div
              className={
                indeterminate
                  ? "update-banner__progress update-banner__progress--indeterminate"
                  : "update-banner__progress"
              }
              style={{ marginTop: 16, width: "100%" }}
            >
              <div
                className="update-banner__progress-fill"
                style={{ width: `${fraction * 100}%` }}
              />
            </div>
            <div className="home-trial-dialog__text">
              {indeterminate
                ? t("update_banner_installing_privileged")
                : totalMb
                  ? tf("update_banner_progress_of", downloadedMb, totalMb)
                  : tf("update_banner_progress", downloadedMb)}
            </div>
          </>
        ) : ready ? (
          <>
            <div className="home-trial-dialog__title">
              {t("update_banner_ready_title").replace("{version}", updateState.info.version)}
            </div>
            <div className="home-trial-dialog__text">
              {t("update_banner_ready_description")}
            </div>
          </>
        ) : failed ? (
          <>
            <div className="home-trial-dialog__title">
              {t("update_banner_failed_title")}
            </div>
            {updateState.reason && (
              <div className="home-trial-dialog__text">{updateState.reason.slice(0, 200)}</div>
            )}
            <div className="home-trial-dialog__actions home-trial-dialog__actions--centered">
              <button
                className="home-trial-dialog__btn home-trial-dialog__btn--secondary"
                onClick={() => void exit(0)}
              >
                {t("update_required_quit")}
              </button>
              <button
                className="home-trial-dialog__btn home-trial-dialog__btn--primary"
                onClick={retryUpdate}
              >
                {t("update_banner_retry")}
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="home-trial-dialog__title">{t("update_required_title")}</div>
            <div className="home-trial-dialog__text">{t("update_required_message")}</div>
            <div className="home-trial-dialog__actions home-trial-dialog__actions--centered">
              <button
                className="home-trial-dialog__btn home-trial-dialog__btn--secondary"
                onClick={() => void exit(0)}
              >
                {t("update_required_quit")}
              </button>
              <button
                className="home-trial-dialog__btn home-trial-dialog__btn--primary"
                onClick={() => void handleUpdate()}
              >
                {t("update_required_button")}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/** Green "Subscription activated" banner over the top of the home screen;
 *  disappears by itself after a few seconds. */
const PAYMENT_SUCCESS_VISIBLE_MS = 6000;
const PAYMENT_SUCCESS_EXIT_MS = 300;

function PaymentSuccessBanner({ onDismiss }: { onDismiss: () => void }) {
  const [leaving, setLeaving] = useState(false);
  const onDismissRef = useRef(onDismiss);
  onDismissRef.current = onDismiss;

  useEffect(() => {
    const leaveTimer = window.setTimeout(() => setLeaving(true), PAYMENT_SUCCESS_VISIBLE_MS);
    const doneTimer = window.setTimeout(
      () => onDismissRef.current(),
      PAYMENT_SUCCESS_VISIBLE_MS + PAYMENT_SUCCESS_EXIT_MS,
    );
    return () => {
      window.clearTimeout(leaveTimer);
      window.clearTimeout(doneTimer);
    };
  }, []);

  return (
    <div
      className={`home-payment-success ${leaving ? "home-payment-success--leaving" : ""}`}
      role="status"
    >
      <MaterialIcon name="checkCircle" size={22} className="home-payment-success__icon" />
      <div className="home-payment-success__text">
        <div className="home-payment-success__title">{t("payment_success_title")}</div>
        <div className="home-payment-success__desc">{t("payment_success_description")}</div>
      </div>
    </div>
  );
}
