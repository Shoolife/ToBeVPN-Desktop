import { createPortal } from "react-dom";
import AboutHat from "../components/AboutHat";
import { type Achievement, unlockAchievement, useAchievements } from "../session/achievements";
import { isPauseAtHomeEnabled, setPauseAtHomeEnabled } from "../session/homePause";
import {
  inNewYearWindow,
  isNewYearDecorEnabledByUser,
  NEW_YEAR_PARTS,
  newYearPartFound,
  type NewYearPart,
  newYearButtonWear,
  newYearPartEnabled,
  setNewYearButtonWear,
  setNewYearPartEnabled,
  setNewYearDecorEnabled,
  useNewYearDecor,
  useNewYearParts,
} from "../session/season";
import AchievementBadge from "../components/AchievementBadge";
import YearFlip from "../components/YearFlip";
import AvatarFun, { WreathPicker } from "../components/AvatarFun";
import { openExternalUrl } from "../session/externalLinks";
import { ROUTER_SECTION_AVAILABLE } from "../session/router";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { t, tf, getSavedLang, saveLang, type Lang, type StringKey } from "../i18n";
import { getCurrentPlan } from "../api/client";
import { getCachedVpnServers, isAvailableVpnServer, logout, saveEmail, type VpnServer } from "../session/auth";
import { useSession, type Session, type UserPlan } from "../session/store";
import { getXrayVersion } from "../session/vpn";
import { formatDateDots } from "../session/dateFormat";
import { loadRoutingSettings, type RoutingMode } from "../session/routingSettings";
import { getSavedTheme, saveTheme, type ThemeMode } from "../session/theme";
import { getAutostartEnabled, setAutostartEnabled } from "../session/autostart";
import { getUserAvatarUrl, clearUserAvatarCache } from "../session/avatar";
import { getUserProfile, clearUserProfileCache, type TelegramProfile } from "../session/profileName";
import {
  getProfileHidden,
  getProfileNameDisplay,
  PERSONAL_DATA_MASK,
  saveProfileHidden,
  usePersonalDataHidden,
  saveProfileNameDisplay,
  type ProfileNameDisplay,
} from "../session/profileDisplay";
import {
  FONT_SCALE_DEFAULT,
  FONT_SCALE_MAX,
  FONT_SCALE_MIN,
  FONT_SCALE_STEP,
  INTERFACE_SCALE_DEFAULT,
  INTERFACE_SCALE_MAX,
  INTERFACE_SCALE_MIN,
  INTERFACE_SCALE_STEP,
  normalizeFontScale,
  normalizeInterfaceScale,
} from "../session/interfaceScale";
import UpdateCheckRow from "../components/UpdateCheckRow";
import WhatsNewDialog from "../components/WhatsNewDialog";
import {
  getAutoUpdateEnabled,
  saveAutoUpdateEnabled,
} from "../session/updateStore";
import Spinner from "../components/Spinner";
import CopyNotification, {
  useCopyNotification,
} from "../components/CopyNotification";
import MaterialIcon, {
  type MaterialIconName,
} from "../components/MaterialIcon";
import DiagnosticsPanel from "../components/DiagnosticsPanel";
import ScrollEdgeAffordance from "../components/ScrollEdgeAffordance";
import { SubscriptionCurrentPlanCard } from "../components/SubscriptionSheet";
import SubscriptionExpiryText from "../components/SubscriptionExpiryText";
import { ServerListRow } from "./ServersScreen";
import ServerListViewSettings from "../components/ServerListViewSettings";
import { USER_SERVER_LIST_VIEW, useServerListView } from "../session/serverListView";
import {
  getDiagnosticStateSnapshot,
  initializeDiagnostics,
  setDiagnosticMode,
  subscribeDiagnosticState,
} from "../session/diagnostics";
import brandLogo from "../assets/onboarding_logo.svg";
import {
  MAX_SERVER_PING_TIMEOUT_SECONDS,
  MIN_SERVER_PING_TIMEOUT_SECONDS,
  getServerPingTimeoutSeconds,
  normalizeServerPingTimeoutSeconds,
  setServerPingTimeoutSeconds,
} from "../session/serverProbe";
import { applyEdgeFade } from "../components/ScrollEdgeAffordance";
import M3Slider from "../components/M3Slider";
import "./SettingsScreen.css";

const SUPPORT_URL = "https://t.me/meow_meow_vpn?direct";

// Which category the user is currently viewing. The main screen mirrors the
// Android redesign: an account card plus a compact category grid, with
// theme/language/devices/about pushed onto their own sub-sections. Navigation
// stays inside this component (a local section state) so the surrounding App
// router and every existing settings control keep working unchanged.
export type SettingsSection =
  | "main"
  | "personalization"
  | "displayScale"
  | "serverListView"
  | "newYear"
  | "advanced"
  | "support"
  | "about";

// Name-display modes for the account card, mirroring the Android tiles.
const NAME_MODES: { mode: ProfileNameDisplay; key: StringKey }[] = [
  { mode: "username", key: "profile_display_username" },
  { mode: "name", key: "profile_display_name" },
  { mode: "both", key: "profile_display_both" },
  { mode: "animated", key: "profile_display_animated" },
];

// FAQ entries shown on the Support sub-screen, mirroring the Android list.
const FAQ: { q: StringKey; a: StringKey }[] = [
  { q: "faq_q_connect", a: "faq_a_connect" },
  { q: "faq_q_connecting_check", a: "faq_a_connecting_check" },
  { q: "faq_q_slow", a: "faq_a_slow" },
  { q: "faq_q_server", a: "faq_a_server" },
  { q: "faq_q_stats", a: "faq_a_stats" },
  { q: "faq_q_pay", a: "faq_a_pay" },
  { q: "faq_q_activate", a: "faq_a_activate" },
  { q: "faq_q_discount", a: "faq_a_discount" },
  { q: "faq_q_devices", a: "faq_a_devices" },
  { q: "faq_q_referrals", a: "faq_a_referrals" },
  { q: "faq_q_updates", a: "faq_a_updates" },
  { q: "faq_q_diagnostics", a: "faq_a_diagnostics" },
  { q: "faq_q_privacy", a: "faq_a_privacy" },
  { q: "faq_q_support_details", a: "faq_a_support_details" },
];

const DISPLAY_PREVIEW_FALLBACK_SERVERS: VpnServer[] = [
  {
    id: "display-preview-ru",
    name: t("display_preview_server_russia"),
    address: "preview-ru.tobevpn.local",
    port: 443,
    uuid: "display-preview-ru",
    flow: "",
    security: "reality",
    sni: "",
    fingerprint: "chrome",
    public_key: "preview",
    short_id: "preview",
    network: "tcp",
    path: "",
    mode: "",
    spx: "",
    host: "",
    alpn: "",
    header_type: "",
    service_name: "",
    extra: "",
    country: "RU",
    isOnline: true,
    sortOrder: 0,
  },
  {
    id: "display-preview-gb",
    name: t("display_preview_server_uk"),
    address: "preview-gb.tobevpn.local",
    port: 443,
    uuid: "display-preview-gb",
    flow: "",
    security: "reality",
    sni: "",
    fingerprint: "chrome",
    public_key: "preview",
    short_id: "preview",
    network: "tcp",
    path: "",
    mode: "",
    spx: "",
    host: "",
    alpn: "",
    header_type: "",
    service_name: "",
    extra: "",
    country: "GB",
    isOnline: true,
    sortOrder: 1,
  },
];

const DISPLAY_SCALE_TICK_VALUES = [0.8, 0.9, 1, 1.1, 1.2] as const;

type AccentTier = "green" | "orange" | "red";

interface DisplayPreviewPlanLimits {
  trafficLimitBytes: number | null;
  deviceLimit: number | null;
  unlimited: boolean;
}

function normalizeDisplayPreviewTrafficLimit(
  bytes: number | null | undefined,
  gigabytes: number | null | undefined,
): number | null {
  if (typeof bytes === "number" && Number.isFinite(bytes) && bytes >= 0) return bytes;
  if (typeof gigabytes !== "number" || !Number.isFinite(gigabytes) || gigabytes < 0) return null;
  if (gigabytes === 0) return 0;
  return gigabytes * 1024 * 1024 * 1024;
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

// Accent tier drives the account-card glow + plan pill colour, keyed to how
// much of the subscription is left (green plenty / orange low / red almost
// gone or expired), matching the Android AccountCard.
function accentTier(plan: UserPlan, expiresAt: number | null): AccentTier {
  if (plan === "EXPIRED") return "red";
  if (expiresAt !== null) {
    const daysLeft = (expiresAt - Date.now()) / 86_400_000;
    if (daysLeft <= 3) return "red";
    if (daysLeft <= 7) return "orange";
  }
  return "green";
}

function planTier(plan: UserPlan): AccentTier {
  if (plan === "EXPIRED") return "red";
  if (plan === "FREE_TRIAL") return "orange";
  return "green";
}

function routingModeLabel(mode: RoutingMode): string {
  switch (mode) {
    case "selective":
      return t("routing_mode_selective");
    case "all_vpn":
      return t("routing_mode_all_vpn");
    case "blocked_only":
    default:
      return t("routing_mode_blocked_only");
  }
}

const DIALOG_EXIT_MS = 150;

export default function SettingsScreen({
  onBack,
  onLoggedOut,
  onDevices,
  onRouting,
  onReferrals,
  onPromocodes,
  onSettingsTransfer,
  interfaceScale,
  onInterfaceScaleChange,
  fontScale,
  onFontScaleChange,
  boldText,
  onBoldTextChange,
  outlinedText,
  onOutlinedTextChange,
  onSectionChange,
  initialSection = "main",
}: {
  onBack: () => void;
  onLoggedOut: () => void;
  onDevices: () => void;
  onRouting: () => void;
  onReferrals: () => void;
  onPromocodes: () => void;
  onSettingsTransfer: () => void;
  interfaceScale: number;
  onInterfaceScaleChange: (value: number, centerAfterResize?: boolean) => void;
  fontScale: number;
  onFontScaleChange: (value: number) => void;
  boldText: boolean;
  onBoldTextChange: (value: boolean) => void;
  outlinedText: boolean;
  onOutlinedTextChange: (value: boolean) => void;
  onSectionChange?: (section: SettingsSection) => void;
  initialSection?: SettingsSection;
}) {
  const liveSession = useSession();
  // While signing out the screen keeps the account it showed: it fades to the
  // sign-in screen as a whole instead of first redrawing as "not signed in"
  // the moment the local identity is cleared.
  const frozenSessionRef = useRef<ReturnType<typeof useSession> | null>(null);
  const session = frozenSessionRef.current ?? liveSession;
  const currentLang = getSavedLang();
  const { notice: copyNotice, copyWithNotification, showNotification } = useCopyNotification();
  const diagnosticState = useSyncExternalStore(
    subscribeDiagnosticState,
    getDiagnosticStateSnapshot,
    getDiagnosticStateSnapshot,
  );
  const [section, setSection] = useState<SettingsSection>(initialSection);
  // During a section change we keep the previous section mounted for one
  // animation cycle so the two cross-fade (old fades/scales out, new fades in),
  // matching the app's screen transitions (e.g. opening the servers list).
  const [prevSection, setPrevSection] = useState<SettingsSection | null>(null);
  const sectionTimerRef = useRef<number | null>(null);

  const goToSection = (next: SettingsSection) => {
    if (next === section) return;
    if (sectionTimerRef.current !== null) window.clearTimeout(sectionTimerRef.current);
    setPrevSection(section);
    setSection(next);
    onSectionChange?.(next);
    sectionTimerRef.current = window.setTimeout(() => {
      setPrevSection(null);
      sectionTimerRef.current = null;
    }, 700);
  };
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => getSavedTheme());
  const [newYearDecorEnabled, setNewYearDecorEnabledState] = useState(isNewYearDecorEnabledByUser);
  const [buttonWear, setButtonWear] = useState(newYearButtonWear);
  const [newYearParts, setNewYearParts] = useState(
    () => Object.fromEntries(NEW_YEAR_PARTS.map((part) => [part, newYearPartEnabled(part)])) as Record<NewYearPart, boolean>,
  );
  const newYearDecorActive = useNewYearDecor();
  useNewYearParts();
  const achievedIds = useAchievements().map((a) => a.id);
  // The switch shows in the holidays, or while the decor is on by the server.
  const newYearDecorRelevant = inNewYearWindow() || newYearDecorActive;
  const [pendingLang, setPendingLang] = useState<Lang | null>(null);
  const [languageDialogClosing, setLanguageDialogClosing] = useState(false);
  const [logoutOpen, setLogoutOpen] = useState(false);
  const [logoutClosing, setLogoutClosing] = useState(false);
  const [whatsNewOpen, setWhatsNewOpen] = useState(
    () => import.meta.env.DEV && new URLSearchParams(window.location.search).get("whatsNew") === "1",
  );
  const [loggingOut, setLoggingOut] = useState(false);
  const [pauseAtHome, setPauseAtHome] = useState(() => isPauseAtHomeEnabled());
  const [xrayVersion, setXrayVersion] = useState("Xray-core ...");
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [avatarLoading, setAvatarLoading] = useState(false);
  const [profile, setProfile] = useState<TelegramProfile>({ name: null, username: null });
  const [nameMode, setNameMode] = useState<ProfileNameDisplay>(() => getProfileNameDisplay());
  const [profileHiddenSaved, setProfileHiddenSaved] = useState(() => getProfileHidden());
  const [routingMode, setRoutingMode] = useState<RoutingMode>(
    () => loadRoutingSettings().mode,
  );
  const [autostartEnabled, setAutostartState] = useState(false);
  const [autostartLoading, setAutostartLoading] = useState(true);
  const [autostartError, setAutostartError] = useState(false);
  const [autoUpdateEnabled, setAutoUpdateState] = useState(() => getAutoUpdateEnabled());
  const [previewInterfaceScale, setPreviewInterfaceScale] = useState(interfaceScale);
  const [previewFontScale, setPreviewFontScale] = useState(fontScale);
  const [subscriptionPreviewLimits, setSubscriptionPreviewLimits] =
    useState<DisplayPreviewPlanLimits | null>(null);
  const [subscriptionPreviewLimitsLoading, setSubscriptionPreviewLimitsLoading] =
    useState(false);

  // Email editing
  const [editingEmail, setEditingEmail] = useState(
    () => import.meta.env.DEV && new URLSearchParams(window.location.search).get("editEmail") === "1",
  );
  const [emailDraft, setEmailDraft] = useState("");
  const [emailSaving, setEmailSaving] = useState(false);
  const [emailError, setEmailError] = useState<string | null>(null);
  const emailInputRef = useRef<HTMLInputElement>(null);
  const emailCardRef = useRef<HTMLDivElement>(null);
  const languageDialogTimerRef = useRef<number | null>(null);
  const logoutDialogTimerRef = useRef<number | null>(null);
  const diagnosticHoldTimerRef = useRef<number | null>(null);
  const diagnosticModeChangingRef = useRef(false);
  const interfaceScaleSliderRef = useRef<HTMLInputElement>(null);
  const fontScaleSliderRef = useRef<HTMLInputElement>(null);
  const interfaceScaleOutputRef = useRef<HTMLOutputElement>(null);
  const fontScaleOutputRef = useRef<HTMLOutputElement>(null);
  const displayScalePreviewRootRef = useRef<HTMLDivElement>(null);
  const displayScalePreviewTrackRef = useRef<HTMLDivElement>(null);
  const interfaceScaleDraggingRef = useRef(false);
  const fontScaleDraggingRef = useRef(false);
  const previewInterfaceValueRef = useRef(previewInterfaceScale);
  const interfacePreviewFrameRef = useRef<number | null>(null);
  const fontPreviewFrameRef = useRef<number | null>(null);
  const interfaceReleaseFrameRef = useRef<number | null>(null);
  const fontReleaseFrameRef = useRef<number | null>(null);
  const pendingInterfacePreviewRef = useRef(previewInterfaceScale);
  const pendingFontPreviewRef = useRef(previewFontScale);

  const updateSliderVisual = (
    slider: HTMLInputElement | null,
    output: HTMLOutputElement | null,
    value: number,
    min: number,
    max: number,
  ) => {
    const progress = ((value - min) / (max - min)) * 100;
    if (slider) {
      slider.value = String(value);
      slider.style.setProperty("--interface-scale-progress", `${progress}%`);
      slider.setAttribute("aria-valuetext", `${Math.round(value * 100)}%`);
      slider.parentElement
        ?.querySelectorAll<HTMLElement>(".display-scale-slider__ticks span")
        .forEach((tick, index) => {
          tick.classList.toggle(
            "is-active",
            DISPLAY_SCALE_TICK_VALUES[index] <= value + 0.001,
          );
        });
    }
    if (output) {
      output.textContent = `${value.toFixed(1).replace(".", currentLang === "ru" ? "," : ".")}×`;
    }
  };

  const resizeDisplayPreviewViewport = (relativeScale: number) => {
    const preview = displayScalePreviewRootRef.current;
    const profile = preview?.querySelector<HTMLElement>(
      ".display-scale-preview__page--profile > *",
    );
    const viewport = preview?.querySelector<HTMLElement>(
      ".display-scale-preview__viewport",
    );
    if (profile && viewport) {
      viewport.style.height = `${Math.ceil(profile.offsetHeight * relativeScale + 8)}px`;
    }
  };

  const applyInterfacePreview = (value: number) => {
    previewInterfaceValueRef.current = value;
    const relativeScale = value / interfaceScale;
    const preview = displayScalePreviewRootRef.current;
    preview?.style.setProperty("--display-preview-content-scale", String(relativeScale));
    preview?.style.setProperty(
      "--display-preview-content-width",
      `${100 / relativeScale}%`,
    );
    updateSliderVisual(
      interfaceScaleSliderRef.current,
      interfaceScaleOutputRef.current,
      value,
      INTERFACE_SCALE_MIN,
      INTERFACE_SCALE_MAX,
    );
    resizeDisplayPreviewViewport(relativeScale);
  };

  const paintFontPreviewContent = (value: number) => {
    displayScalePreviewTrackRef.current?.style.setProperty(
      "--app-font-scale",
      String(value),
    );
    resizeDisplayPreviewViewport(previewInterfaceValueRef.current / interfaceScale);
  };

  const applyFontPreviewImmediately = (value: number) => {
    if (fontPreviewFrameRef.current !== null) {
      window.cancelAnimationFrame(fontPreviewFrameRef.current);
      fontPreviewFrameRef.current = null;
    }
    paintFontPreviewContent(value);
    updateSliderVisual(
      fontScaleSliderRef.current,
      fontScaleOutputRef.current,
      value,
      FONT_SCALE_MIN,
      FONT_SCALE_MAX,
    );
  };

  const scheduleInterfacePreview = (value: number) => {
    pendingInterfacePreviewRef.current = value;
    if (interfacePreviewFrameRef.current !== null) return;
    interfacePreviewFrameRef.current = window.requestAnimationFrame(() => {
      interfacePreviewFrameRef.current = null;
      applyInterfacePreview(pendingInterfacePreviewRef.current);
    });
  };

  const scheduleFontPreview = (value: number) => {
    pendingFontPreviewRef.current = value;
    if (fontPreviewFrameRef.current !== null) return;
    fontPreviewFrameRef.current = window.requestAnimationFrame(() => {
      fontPreviewFrameRef.current = null;
      applyFontPreviewImmediately(pendingFontPreviewRef.current);
    });
  };

  // Support FAQ scroll affordances (fading edges + ↑/↓ arrows), mirroring the
  // Android SupportScreen.
  const faqScrollRef = useRef<HTMLDivElement>(null);
  const [faqTopFade, setFaqTopFade] = useState(false);
  const [faqBottomFade, setFaqBottomFade] = useState(false);

  const updateFaqFades = () => {
    const el = faqScrollRef.current;
    if (!el) return;
    setFaqTopFade(el.scrollTop > 1);
    setFaqBottomFade(el.scrollTop < el.scrollHeight - el.clientHeight - 1);
    applyEdgeFade(el);
  };

  // Pull an expanded card so its middle lines up with the viewport middle (as
  // far as the ends allow) — the "centre the touched one" behaviour, vertical.
  const centerFaqItem = (item: HTMLElement) => {
    const container = faqScrollRef.current;
    if (!container) return;
    const cRect = container.getBoundingClientRect();
    const iRect = item.getBoundingClientRect();
    const itemCenterInContent =
      iRect.top - cRect.top + container.scrollTop + iRect.height / 2;
    const target = itemCenterInContent - container.clientHeight / 2;
    container.scrollTo({ top: Math.max(0, target), behavior: "smooth" });
  };

  const clearLanguageDialogTimer = () => {
    if (languageDialogTimerRef.current !== null) {
      window.clearTimeout(languageDialogTimerRef.current);
      languageDialogTimerRef.current = null;
    }
  };

  const clearLogoutDialogTimer = () => {
    if (logoutDialogTimerRef.current !== null) {
      window.clearTimeout(logoutDialogTimerRef.current);
      logoutDialogTimerRef.current = null;
    }
  };

  // Height of the email card just before the edit form opens or closes; the
  // layout effect below animates from it to the new height.
  const emailCardHeightRef = useRef<number | null>(null);
  // List scroll before the switch: once the card shrinks the browser clamps
  // it at once, and the animation must start from where the user was.
  const emailListScrollRef = useRef<number | null>(null);
  const switchEmailEditing = (next: boolean) => {
    const card = emailCardRef.current;
    emailCardHeightRef.current = card?.offsetHeight ?? null;
    emailListScrollRef.current = card ? scrollParentOf(card)?.scrollTop ?? null : null;
    setEditingEmail(next);
  };

  // One animation loop drives both the card height and the list scroll, so
  // the two never drift apart (separate animations stuttered in WebKitGTK).
  const emailAnimationRef = useRef(0);
  const animateEmailCard = (fromHeight: number | null, savedScroll: number | null = null) => {
    const card = emailCardRef.current;
    if (!card) return;
    cancelAnimationFrame(emailAnimationRef.current);
    card.style.height = "";
    card.style.overflow = "";
    // Measure and animate under the same flex rule (see below), so the final
    // scroll position matches the layout the animation ends in.
    card.style.flexShrink = "0";
    const toHeight = card.offsetHeight;
    const startHeight = fromHeight ?? toHeight;
    const list = scrollParentOf(card);
    // Measured with the card already at its final height.
    const finalMaxScroll = list ? Math.max(0, list.scrollHeight - list.clientHeight) : 0;
    if (startHeight !== toHeight) {
      card.style.height = `${startHeight}px`;
      // With overflow: hidden a flex item may shrink below its height; the
      // list would then not grow and the scroll had nothing to move into.
      card.style.overflow = "hidden";
    }
    if (list && savedScroll !== null) list.scrollTop = savedScroll;
    const scrollFrom = list?.scrollTop ?? 0;
    let scrollTo = scrollFrom;
    if (list && toHeight >= startHeight) {
      // Opening (or an error line): bring the card's final bottom into view.
      const cardTop = card.getBoundingClientRect().top;
      const listBottom = list.getBoundingClientRect().bottom;
      const overflow = cardTop + toHeight + EMAIL_CARD_BOTTOM_CLEARANCE - listBottom;
      if (overflow > 0) scrollTo = scrollFrom + overflow;
    } else if (list) {
      // Closing: the list gets shorter. Ease the scroll down to where it will
      // end up instead of letting the browser clamp it frame by frame.
      scrollTo = Math.min(scrollFrom, finalMaxScroll);
    }
    if (Math.abs(toHeight - startHeight) < 1 && scrollTo === scrollFrom) {
      card.style.flexShrink = "";
      return;
    }
    const started = performance.now();
    const step = (now: number) => {
      const progress = Math.min(1, (now - started) / EMAIL_CARD_ANIMATION_MS);
      // Standard ease-in-out (Material), the curve the app uses elsewhere.
      const eased = progress < 0.5
        ? 4 * progress * progress * progress
        : 1 - Math.pow(-2 * progress + 2, 3) / 2;
      if (startHeight !== toHeight) {
        card.style.height = `${startHeight + (toHeight - startHeight) * eased}px`;
      }
      if (list && scrollTo !== scrollFrom) {
        list.scrollTop = scrollFrom + (scrollTo - scrollFrom) * eased;
      }
      if (progress < 1) {
        emailAnimationRef.current = requestAnimationFrame(step);
      } else {
        card.style.height = "";
        card.style.overflow = "";
        card.style.flexShrink = "";
      }
    };
    emailAnimationRef.current = requestAnimationFrame(step);
  };

  useLayoutEffect(() => {
    const from = emailCardHeightRef.current;
    const savedScroll = emailListScrollRef.current;
    emailCardHeightRef.current = null;
    emailListScrollRef.current = null;
    if (from === null) return;
    animateEmailCard(from, savedScroll);
    // Only on open/close; animateEmailCard reads refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editingEmail]);

  // An error line makes the open form taller: bring it into view too.
  useEffect(() => {
    if (editingEmail && emailError) animateEmailCard(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [emailError]);

  useEffect(() => () => cancelAnimationFrame(emailAnimationRef.current), []);

  const handleEditEmail = () => {
    setEmailDraft(session.email ?? "");
    setEmailError(null);
    switchEmailEditing(true);
    requestAnimationFrame(() => emailInputRef.current?.focus({ preventScroll: true }));
  };



  const handleSaveEmail = async () => {
    const trimmed = emailDraft.trim();
    if (!trimmed || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setEmailError(t("email_error"));
      return;
    }
    setEmailSaving(true);
    setEmailError(null);
    try {
      await saveEmail(trimmed);
      switchEmailEditing(false);
    } catch {
      setEmailError(t("email_error"));
    } finally {
      setEmailSaving(false);
    }
  };

  const handleLangClick = (lang: Lang) => {
    if (lang !== currentLang) {
      clearLanguageDialogTimer();
      setLanguageDialogClosing(false);
      setPendingLang(lang);
    }
  };

  const closeLanguageDialog = () => {
    if (!pendingLang || languageDialogClosing) return;
    clearLanguageDialogTimer();
    setLanguageDialogClosing(true);
    languageDialogTimerRef.current = window.setTimeout(() => {
      setPendingLang(null);
      setLanguageDialogClosing(false);
      languageDialogTimerRef.current = null;
    }, DIALOG_EXIT_MS);
  };

  const handleRestart = () => {
    if (pendingLang) {
      clearLanguageDialogTimer();
      saveLang(pendingLang);
      window.location.reload();
    }
  };

  const handleThemeClick = (theme: ThemeMode) => {
    if (theme !== themeMode) setThemeMode(saveTheme(theme));
  };

  const handleNameModeClick = (mode: ProfileNameDisplay) => {
    if (mode !== nameMode) setNameMode(saveProfileNameDisplay(mode));
  };

  const handleAutostartToggle = async () => {
    if (autostartLoading) return;
    const next = !autostartEnabled;
    setAutostartLoading(true);
    setAutostartError(false);
    try {
      await setAutostartEnabled(next);
      setAutostartState(next);
    } catch (error) {
      console.error("Could not update autostart", error);
      setAutostartError(true);
    } finally {
      setAutostartLoading(false);
    }
  };

  const handleAutoUpdateToggle = () => {
    const next = !autoUpdateEnabled;
    setAutoUpdateState(saveAutoUpdateEnabled(next));
  };

  const openLogoutDialog = () => {
    clearLogoutDialogTimer();
    setLogoutClosing(false);
    setLogoutOpen(true);
  };

  const closeLogoutDialog = () => {
    if (!logoutOpen || logoutClosing || loggingOut) return;
    clearLogoutDialogTimer();
    setLogoutClosing(true);
    logoutDialogTimerRef.current = window.setTimeout(() => {
      setLogoutOpen(false);
      setLogoutClosing(false);
      logoutDialogTimerRef.current = null;
    }, DIALOG_EXIT_MS);
  };

  const handleLogout = async () => {
    if (loggingOut) return;
    frozenSessionRef.current = session;
    setLoggingOut(true);
    try {
      await logout();
    } finally {
      clearUserAvatarCache();
      clearUserProfileCache();
      setLoggingOut(false);
      onLoggedOut();
    }
  };

  const openSupport = () => {
    void openExternalUrl(SUPPORT_URL).catch(() => {});
  };

  const openLink = (url: string) => {
    void openExternalUrl(url).catch(() => {});
  };

  const clearDiagnosticHold = () => {
    if (diagnosticHoldTimerRef.current !== null) {
      window.clearTimeout(diagnosticHoldTimerRef.current);
      diagnosticHoldTimerRef.current = null;
    }
  };

  const startDiagnosticHold = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0 || diagnosticModeChangingRef.current) return;
    clearDiagnosticHold();
    event.currentTarget.setPointerCapture(event.pointerId);
    diagnosticHoldTimerRef.current = window.setTimeout(() => {
      diagnosticHoldTimerRef.current = null;
      diagnosticModeChangingRef.current = true;
      void setDiagnosticMode(!getDiagnosticStateSnapshot().debugModeEnabled)
        .then((next) => {
          showNotification(
            next.debugModeEnabled
              ? t("diagnostics_mode_enabled")
              : t("diagnostics_mode_disabled"),
          );
        })
        .catch(() => showNotification(t("diagnostics_operation_failed")))
        .finally(() => {
          diagnosticModeChangingRef.current = false;
        });
    }, 1000);
  };

  useEffect(() => {
    let cancelled = false;
    getXrayVersion()
      .then((version) => {
        if (!cancelled) setXrayVersion(version || "unknown");
      })
      .catch(() => {
        if (!cancelled) setXrayVersion("unknown");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    void initializeDiagnostics().catch(() => {});
    return clearDiagnosticHold;
  }, []);

  useEffect(() => {
    setAvatarUrl(null);
    setProfile({ name: null, username: null });
    if (!session.isLinked || session.telegramId === null) {
      setAvatarLoading(false);
      return;
    }
    let cancelled = false;
    setAvatarLoading(true);
    getUserAvatarUrl().then((url) => {
      if (!cancelled) {
        setAvatarUrl(url);
        setAvatarLoading(false);
      }
    });
    getUserProfile().then((p) => {
      if (!cancelled) setProfile(p);
    });
    return () => {
      cancelled = true;
    };
  }, [
    session.accessToken,
    session.deviceId,
    session.isLinked,
    session.panelUserUuid,
    session.shortUuid,
    session.telegramId,
  ]);

  useEffect(() => {
    const refreshRoutingMode = () => setRoutingMode(loadRoutingSettings().mode);
    refreshRoutingMode();
    window.addEventListener("focus", refreshRoutingMode);
    return () => window.removeEventListener("focus", refreshRoutingMode);
  }, []);

  useEffect(() => {
    let cancelled = false;
    getAutostartEnabled()
      .then((enabled) => {
        if (!cancelled) {
          setAutostartState(enabled);
          setAutostartError(false);
        }
      })
      .catch((error) => {
        console.error("Could not read autostart state", error);
        if (!cancelled) setAutostartError(true);
      })
      .finally(() => {
        if (!cancelled) setAutostartLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => clearLanguageDialogTimer, []);
  useEffect(() => clearLogoutDialogTimer, []);

  useEffect(() => {
    if (!interfaceScaleDraggingRef.current) {
      setPreviewInterfaceScale(interfaceScale);
    }
  }, [interfaceScale]);

  useEffect(() => {
    if (!fontScaleDraggingRef.current) {
      setPreviewFontScale(fontScale);
    }
  }, [fontScale]);

  useEffect(() => {
    if (section !== "displayScale") return;
    const frame = window.requestAnimationFrame(() => {
      applyInterfacePreview(previewInterfaceScale);
      if (fontPreviewFrameRef.current === null) {
        applyFontPreviewImmediately(previewFontScale);
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [
    currentLang,
    interfaceScale,
    previewFontScale,
    previewInterfaceScale,
    section,
  ]);

  useEffect(() => () => {
    if (interfacePreviewFrameRef.current !== null) {
      window.cancelAnimationFrame(interfacePreviewFrameRef.current);
    }
    if (fontPreviewFrameRef.current !== null) {
      window.cancelAnimationFrame(fontPreviewFrameRef.current);
    }
    if (interfaceReleaseFrameRef.current !== null) {
      window.cancelAnimationFrame(interfaceReleaseFrameRef.current);
    }
    if (fontReleaseFrameRef.current !== null) {
      window.cancelAnimationFrame(fontReleaseFrameRef.current);
    }
  }, []);

  // The session snapshot has traffic usage but intentionally does not persist
  // the device limit. Load the same authoritative current-plan response used
  // by SubscriptionSheet so the third preview shows the user's real value.
  useEffect(() => {
    const shouldLoad =
      section === "displayScale" &&
      session.isLinked &&
      session.telegramId !== null &&
      (session.userPlan === "PAID" || session.userPlan === "ADMIN");
    if (!shouldLoad) {
      setSubscriptionPreviewLimits(null);
      setSubscriptionPreviewLimitsLoading(false);
      return;
    }

    let cancelled = false;
    setSubscriptionPreviewLimitsLoading(true);
    getCurrentPlan()
      .then((response) => {
        if (cancelled || !response.success || !response.data) return;
        const snapshot = response.data.current_plan ?? response.data.plan_snapshot ?? null;
        const subscription = response.data.subscription ?? null;
        const rawDeviceLimit = subscription?.device_limit ?? snapshot?.device_limit;
        const deviceLimit =
          typeof rawDeviceLimit === "number" &&
          Number.isSafeInteger(rawDeviceLimit) &&
          rawDeviceLimit >= 0
            ? rawDeviceLimit
            : null;
        const trafficLimitBytes = normalizeDisplayPreviewTrafficLimit(
          subscription?.traffic_limit_bytes ?? snapshot?.traffic_limit_bytes,
          subscription?.traffic_limit ?? snapshot?.traffic_limit,
        );
        const unlimited =
          subscription?.is_unlimited === true ||
          snapshot?.type?.trim().toUpperCase() === "UNLIMITED";
        setSubscriptionPreviewLimits({ trafficLimitBytes, deviceLimit, unlimited });
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setSubscriptionPreviewLimitsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [
    section,
    session.deviceId,
    session.isLinked,
    session.panelUserUuid,
    session.shortUuid,
    session.telegramId,
    session.userPlan,
  ]);

  // Recompute the FAQ fade edges whenever we enter the Support section (after
  // its list has laid out).
  useEffect(() => {
    if (section !== "support") return;
    const id = requestAnimationFrame(updateFaqFades);
    return () => cancelAnimationFrame(id);
  }, [section]);

  // WebView2 and WebKitGTK change a focused range input with the mouse wheel.
  // In a vertically scrolling settings page that made an ordinary scroll also
  // resize the whole native window. Consume that native action and forward the
  // same delta to the settings scroller instead.
  useEffect(() => {
    if (section !== "displayScale") return;
    const sliders = [interfaceScaleSliderRef.current, fontScaleSliderRef.current]
      .filter((slider): slider is HTMLInputElement => slider !== null);
    if (sliders.length === 0) return;

    const handleWheel = (event: WheelEvent) => {
      event.preventDefault();
      event.stopPropagation();
      const scroller = (event.currentTarget as HTMLElement)
        .closest<HTMLElement>(".settings-content");
      if (!scroller) return;
      const unit = event.deltaMode === 1
        ? 18
        : event.deltaMode === 2
          ? scroller.clientHeight
          : 1;
      scroller.scrollTop += (event.deltaY || event.deltaX) * unit;
    };

    sliders.forEach((slider) =>
      slider.addEventListener("wheel", handleWheel, { passive: false }),
    );
    return () => sliders.forEach((slider) => slider.removeEventListener("wheel", handleWheel));
  }, [section]);

  const tier = accentTier(session.userPlan, session.planExpiresAt);
  const interfaceScalePercent = Math.round(previewInterfaceScale * 100);
  const interfaceScaleProgress =
    ((previewInterfaceScale - INTERFACE_SCALE_MIN) /
      (INTERFACE_SCALE_MAX - INTERFACE_SCALE_MIN)) *
    100;
  const fontScalePercent = Math.round(previewFontScale * 100);
  const fontScaleProgress =
    ((previewFontScale - FONT_SCALE_MIN) / (FONT_SCALE_MAX - FONT_SCALE_MIN)) * 100;
  const commitInterfaceScale = (value: number) => {
    const normalized = normalizeInterfaceScale(value);
    if (interfacePreviewFrameRef.current !== null) {
      window.cancelAnimationFrame(interfacePreviewFrameRef.current);
      interfacePreviewFrameRef.current = null;
    }
    interfaceScaleDraggingRef.current = false;
    applyInterfacePreview(normalized);
    setPreviewInterfaceScale(normalized);
    // Keep the window's current top-left anchor. Re-centring after every step
    // looked like a final jump even when the resize itself was animated.
    onInterfaceScaleChange(normalized, false);
  };
  const commitFontScale = (value: number) => {
    const normalized = normalizeFontScale(value);
    fontScaleDraggingRef.current = false;
    displayScalePreviewTrackRef.current?.classList.remove(
      "display-scale-preview__track--font-live",
    );
    applyFontPreviewImmediately(normalized);
    setPreviewFontScale(normalized);
    onFontScaleChange(normalized);
  };
  const commitInterfaceScaleAfterRelease = (value: number) => {
    if (interfaceReleaseFrameRef.current !== null) {
      window.cancelAnimationFrame(interfaceReleaseFrameRef.current);
    }
    interfaceReleaseFrameRef.current = window.requestAnimationFrame(() => {
      interfaceReleaseFrameRef.current = null;
      commitInterfaceScale(value);
    });
  };
  const commitFontScaleAfterRelease = (value: number) => {
    if (fontReleaseFrameRef.current !== null) {
      window.cancelAnimationFrame(fontReleaseFrameRef.current);
    }
    fontReleaseFrameRef.current = window.requestAnimationFrame(() => {
      fontReleaseFrameRef.current = null;
      commitFontScale(value);
    });
  };
  const profileHidden = usePersonalDataHidden();
  // Text under the avatar, resolved from the profile + chosen display mode.
  const fullName = profile.name;
  const handle = profile.username ? `@${profile.username}` : null;
  const idLabel = session.telegramId !== null ? `ID ${session.telegramId}` : null;
  const primaryName =
    nameMode === "username"
      ? handle ?? fullName ?? idLabel
      : fullName ?? handle ?? idLabel;
  const bothHandle = nameMode === "both" && fullName && handle ? handle : null;
  const cycleLabels = ([fullName, handle].filter((x): x is string => !!x));
  const animatedLabels = cycleLabels.length > 0 ? cycleLabels : idLabel ? [idLabel] : [];
  const cachedScalePreviewServers = getCachedVpnServers().filter(isAvailableVpnServer);
  const scalePreviewServers = [
    ...cachedScalePreviewServers,
    ...DISPLAY_PREVIEW_FALLBACK_SERVERS.filter(
      (fallback) => !cachedScalePreviewServers.some((server) => server.id === fallback.id),
    ),
  ].slice(0, 2).map((server, index) => ({
    ...server,
    ping: index === 0 ? 36 : 35,
  }));
  // One real server is enough to judge every line of a row.
  const serverViewPreviewServers = scalePreviewServers.slice(0, 1);
  const adminServerListView = useServerListView();
  const scalePreviewServerView = session.isAdminProfile
    ? adminServerListView
    : USER_SERVER_LIST_VIEW;
  const subscriptionPreviewShowsLimits =
    session.userPlan === "PAID" || session.userPlan === "ADMIN";
  const subscriptionPreviewHint: ReactNode =
    subscriptionPreviewShowsLimits && session.planExpiresAt !== null
    ? (
        <SubscriptionExpiryText
          expiresAt={session.planExpiresAt}
          text={tf("plan_active_until", formatDateDots(session.planExpiresAt))}
        />
      )
    : session.userPlan === "EXPIRED"
      ? t("plan_renew_full")
      : t("plan_limited_traffic");
  const subscriptionPreviewTrafficBytes =
    subscriptionPreviewLimits?.trafficLimitBytes ?? session.trafficLimitBytes;
  const subscriptionPreviewTrafficLimit =
    subscriptionPreviewLimits?.unlimited || subscriptionPreviewTrafficBytes <= 0
    ? "∞"
    : `${Math.max(1, Math.floor(subscriptionPreviewTrafficBytes / (1024 * 1024 * 1024)))} ${t("unit_gb")}`;
  const subscriptionPreviewDeviceLimit = subscriptionPreviewLimits?.unlimited
    ? "∞"
    : subscriptionPreviewLimits?.deviceLimit !== null &&
        subscriptionPreviewLimits?.deviceLimit !== undefined &&
        subscriptionPreviewLimits.deviceLimit > 0
      ? String(subscriptionPreviewLimits.deviceLimit)
      : "XX";

  // Top bar: back on the left mirrors the sign-out icon on the right (main
  // section only). Sub-sections use back to return to the tile grid.
  const topTitle =
    section === "displayScale"
      ? t("display_and_text_scale_title")
      : section === "newYear"
      ? t("newyear_decor_title")
      : section === "serverListView"
      ? t("server_list_view_title")
      : section === "personalization"
      ? t("settings_personalization")
      : section === "advanced"
        ? t("settings_advanced")
        : section === "support"
          ? t("settings_support")
          : section === "about"
            ? t("about")
            : t("settings");

  const handleTopBack = () => {
    if (section === "main") onBack();
    else if (section === "displayScale" || section === "serverListView" || section === "newYear") {
      goToSection("personalization");
    }
    else goToSection("main");
  };

  return (
    <div className="settings-root">
      {/* Top bar */}
      <div className="settings-topbar">
        <button className="settings-topbar__back" onClick={handleTopBack}>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="15 18 9 12 15 6" />
          </svg>
        </button>
        <span className="settings-topbar__title">{topTitle}</span>
        {section === "main" && (
          session.isLinked ? (
            <button
              className="settings-topbar__logout"
              onClick={openLogoutDialog}
              aria-label={t("logout")}
              title={t("logout")}
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                <polyline points="16 17 21 12 16 7" />
                <line x1="21" y1="12" x2="9" y2="12" />
              </svg>
            </button>
          ) : (
            <div style={{ width: 40, flexShrink: 0 }} />
          )
        )}
      </div>

      <div className="settings-viewport">
        {([prevSection, section] as (SettingsSection | null)[]).map((s, idx) => {
          if (s === null) return null;
          const animClass =
            prevSection === null
              ? ""
              : idx === 1
                ? "settings-layer--enter"
                : "settings-layer--exit";
          return (
            // The key must not carry the index: a leaving section moves from
            // slot 1 to slot 0, and an index-based key would tear its whole
            // subtree down and rebuild it exactly as the cross-fade starts.
            // On the display-scale section that meant re-running the preview,
            // the avatar and the plan-limits request mid-animation.
            <div key={s} className={`settings-layer ${animClass}`}>
              <ScrollEdgeAffordance
                className={`settings-content ${s === "main" ? "settings-content--main" : ""} ${s === "support" ? "settings-content--support" : ""} ${s === "displayScale" ? "settings-content--display-scale" : ""} ${s === "serverListView" ? "settings-content--server-view" : ""}`}
              >
        {s === "main" && (
          <>
            {/* Account card — avatar centred in the left half, plan/ID/expiry
                block centred in the right half, mirroring the Android card. */}
            <SettingsAccountCard
              session={session}
              tier={tier}
              avatarUrl={profileHidden ? null : avatarUrl}
              avatarLoading={avatarLoading && !profileHidden}
              nameHidden={profileHidden}
              nameMode={nameMode}
              animatedLabels={animatedLabels}
              primaryName={primaryName}
              bothHandle={bothHandle}
              onAvatarError={() => {
                clearUserAvatarCache();
                setAvatarUrl(null);
              }}
              onCopyId={(telegramId) =>
                void copyWithNotification(
                  String(telegramId),
                  t("settings_telegram_id_copied"),
                )
              }
            />

            {/* Category grid mirrors Android: Promocodes and About share the
                final row so both stay easy to reach. */}
            <div className="settings-tiles">
              <CategoryTile
                accent="#8B7CF6"
                label={t("settings_personalization")}
                desc={t("settings_personalization_desc")}
                onClick={() => goToSection("personalization")}
                iconPath="M12 22C6.49 22 2 17.51 2 12S6.49 2 12 2s10 4.04 10 9c0 3.31-2.69 6-6 6h-1.77c-.28 0-.5.22-.5.5 0 .12.05.23.13.33.41.47.64 1.06.64 1.67 0 1.38-1.12 2.5-2.5 2.5zm-6.5-9c-.83 0-1.5-.67-1.5-1.5S4.67 10 5.5 10s1.5.67 1.5 1.5S6.33 13 5.5 13zm3-4C7.67 9 7 8.33 7 7.5S7.67 6 8.5 6s1.5.67 1.5 1.5S9.33 9 8.5 9zm7 0c-.83 0-1.5-.67-1.5-1.5S14.67 6 15.5 6s1.5.67 1.5 1.5S16.33 9 15.5 9zm3 4c-.83 0-1.5-.67-1.5-1.5s.67-1.5 1.5-1.5 1.5.67 1.5 1.5-.67 1.5-1.5 1.5z"
                iconEvenOdd
              />
              <CategoryTile
                accent="#2196F3"
                label={t("settings_advanced")}
                desc={t("settings_advanced_desc")}
                onClick={() => goToSection("advanced")}
                iconPath="M3 17v2h6v-2H3zM3 5v2h10V5H3zm10 16v-2h8v-2h-8v-2h-2v6h2zM7 9v2H3v2h4v2h2V9H7zm14 4v-2H11v2h10zm-6-4h2V7h4V5h-4V3h-2v6z"
              />
              <CategoryTile
                accent="#4CAF50"
                label={t("settings_support")}
                desc={t("settings_support_desc")}
                onClick={() => goToSection("support")}
                iconPath="M21 12.22C21 6.73 16.74 3 12 3c-4.69 0-9 3.65-9 9.28-.6.34-1 .98-1 1.72v2c0 1.1.9 2 2 2h1v-6.1c0-3.87 3.13-7 7-7s7 3.13 7 7V19h-8v2h8c1.1 0 2-.9 2-2v-1.22c.59-.31 1-.92 1-1.64v-2.3c0-.7-.41-1.31-1-1.62zM9 14c-.55 0-1 .45-1 1s.45 1 1 1 1-.45 1-1-.45-1-1-1zm6 0c-.55 0-1 .45-1 1s.45 1 1 1 1-.45 1-1-.45-1-1-1zm3-2.97C17.52 8.18 15.04 6 12.05 6c-3.03 0-6.29 2.51-6.03 6.45 2.47-1.01 4.33-3.21 4.86-5.89 1.31 2.63 4 4.44 7.12 4.47z"
              />
              <CategoryTile
                accent="#E65C9C"
                label={t("referrals_title")}
                desc={t("settings_referrals_desc")}
                onClick={onReferrals}
                iconName="groupAdd"
              />
              <CategoryTile
                accent="#E57373"
                label={t("settings_promocodes")}
                desc={t("settings_promocodes_desc")}
                onClick={onPromocodes}
                iconPath="M21.41 11.58l-9-9A1.98 1.98 0 0 0 11 2H4c-1.1 0-2 .9-2 2v7c0 .53.21 1.04.59 1.41l9 9c.78.78 2.05.78 2.83 0l7-7c.78-.78.78-2.05-.01-2.83zM6.5 8C5.67 8 5 7.33 5 6.5S5.67 5 6.5 5 8 5.67 8 6.5 7.33 8 6.5 8z"
              />
              <CategoryTile
                accent="#FF9800"
                label={t("about")}
                desc={t("settings_about_desc")}
                onClick={() => goToSection("about")}
                iconPath="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-6h2v6zm0-8h-2V7h2v2z"
                iconEvenOdd
              />
              <CategoryTile
                accent="#00A6C8"
                label={t("settings_transfer_title")}
                desc={t("settings_transfer_settings_description")}
                onClick={onSettingsTransfer}
                iconName="settingsBackupRestore"
                wide
              />
            </div>
          </>
        )}

        {s === "personalization" && (
          <>
            {/* Language */}
            <div className="settings-card">
              <SectionTitle
                accent="#2196F3"
                title={t("language")}
                iconPath="M11.99 2C6.47 2 2 6.48 2 12s4.47 10 9.99 10C17.52 22 22 17.52 22 12S17.52 2 11.99 2zm6.93 6h-2.95c-.32-1.25-.78-2.45-1.38-3.56 1.84.63 3.37 1.91 4.33 3.56zM12 4.04c.83 1.2 1.48 2.53 1.91 3.96h-3.82c.43-1.43 1.08-2.76 1.91-3.96zM4.26 14C4.1 13.36 4 12.69 4 12s.1-1.36.26-2h3.38c-.08.66-.14 1.32-.14 2 0 .68.06 1.34.14 2H4.26zm.82 2h2.95c.32 1.25.78 2.45 1.38 3.56-1.84-.63-3.37-1.9-4.33-3.56zm2.95-8H5.08c.96-1.66 2.49-2.93 4.33-3.56C8.81 5.55 8.35 6.75 8.03 8zM12 19.96c-.83-1.2-1.48-2.53-1.91-3.96h3.82c-.43 1.43-1.08 2.76-1.91 3.96zM14.34 14H9.66c-.09-.66-.16-1.32-.16-2 0-.68.07-1.35.16-2h4.68c.09.65.16 1.32.16 2 0 .68-.07 1.34-.16 2zm.25 5.56c.6-1.11 1.06-2.31 1.38-3.56h2.95c-.96 1.65-2.49 2.93-4.33 3.56zM16.36 14c.08-.66.14-1.32.14-2 0-.68-.06-1.34-.14-2h3.38c.16.64.26 1.31.26 2s-.1 1.36-.26 2h-3.38z"
              />
              <div className="settings-chips">
                <button
                  className={`settings-chip ${currentLang === "en" ? "settings-chip--active" : ""}`}
                  onClick={() => handleLangClick("en")}
                >
                  <span className="chip-flag">🇬🇧</span> {t("language_english")}
                </button>
                <button
                  className={`settings-chip ${currentLang === "ru" ? "settings-chip--active" : ""}`}
                  onClick={() => handleLangClick("ru")}
                >
                  <span className="chip-flag">🇷🇺</span> {t("language_russian")}
                </button>
              </div>
            </div>

            {/* Theme */}
            <div className="settings-card">
              <SectionTitle
                accent="#8B7CF6"
                title={t("theme")}
                iconEvenOdd
                iconPath="M12 22C6.49 22 2 17.51 2 12S6.49 2 12 2s10 4.04 10 9c0 3.31-2.69 6-6 6h-1.77c-.28 0-.5.22-.5.5 0 .12.05.23.13.33.41.47.64 1.06.64 1.67 0 1.38-1.12 2.5-2.5 2.5zm-6.5-9c-.83 0-1.5-.67-1.5-1.5S4.67 10 5.5 10s1.5.67 1.5 1.5S6.33 13 5.5 13zm3-4C7.67 9 7 8.33 7 7.5S7.67 6 8.5 6s1.5.67 1.5 1.5S9.33 9 8.5 9zm7 0c-.83 0-1.5-.67-1.5-1.5S14.67 6 15.5 6s1.5.67 1.5 1.5S16.33 9 15.5 9zm3 4c-.83 0-1.5-.67-1.5-1.5s.67-1.5 1.5-1.5 1.5.67 1.5 1.5-.67 1.5-1.5 1.5z"
              />
              <div className="theme-tiles">
                <ThemeTile
                  variant="dark"
                  label={t("theme_dark")}
                  selected={themeMode === "dark"}
                  onClick={() => handleThemeClick("dark")}
                />
                <ThemeTile
                  variant="light"
                  label={t("theme_light")}
                  selected={themeMode === "light"}
                  onClick={() => handleThemeClick("light")}
                />
              </div>
            </div>

            {/* New Year decor: its own section, while the holidays (or the
                server) can turn it on. */}
            {newYearDecorRelevant && (
              <button
                type="button"
                className="display-scale-nav"
                onClick={() => goToSection("newYear")}
              >
                <span className="display-scale-nav__icon display-scale-nav__icon--newyear" aria-hidden="true">
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                    <path d="M12 2v20M3.3 7l17.4 10M3.3 17l17.4-10" />
                    <path d="M9.5 3.5 12 6l2.5-2.5M9.5 20.5 12 18l2.5 2.5M3.6 10.2 6.8 9.4 6 6.2M17.2 17.8l.8-3.2 3.2.8M3.6 13.8l3.2.8-.8 3.2M17.2 6.2l.8 3.2 3.2-.8" />
                  </svg>
                </span>
                <span className="display-scale-nav__copy">
                  <span className="display-scale-nav__title">{t("newyear_decor_title")}</span>
                  <span className="display-scale-nav__description">{t("newyear_decor_description")}</span>
                </span>
                <svg
                  className="display-scale-nav__chevron"
                  width="22"
                  height="22"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <polyline points="9 18 15 12 9 6" />
                </svg>
              </button>
            )}

            {/* Android-style navigation card: scale controls live on their
                own screen so normal personalization scrolling can never
                change the native window size. */}
            <button
              type="button"
              className="display-scale-nav"
              onClick={() => goToSection("displayScale")}
            >
              <span className="display-scale-nav__icon" aria-hidden="true">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M7 10H5V5h5v2H7v3zm12 0h-2V7h-3V5h5v5zm-9 9H5v-5h2v3h3v2zm9 0h-5v-2h3v-3h2v5z" />
                </svg>
              </span>
              <span className="display-scale-nav__copy">
                <span className="display-scale-nav__title">
                  {t("display_and_text_scale_title")}
                </span>
                <span className="display-scale-nav__description">
                  {t("display_and_text_scale_description")}
                </span>
              </span>
              <svg
                className="display-scale-nav__chevron"
                width="22"
                height="22"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <polyline points="9 18 15 12 9 6" />
              </svg>
            </button>

            {/* Admins only: which lines a server row shows, with a preview. */}
            {session.isAdminProfile && (
              <button
                type="button"
                className="display-scale-nav"
                onClick={() => goToSection("serverListView")}
              >
                <span
                  className="display-scale-nav__icon display-scale-nav__icon--servers"
                  aria-hidden="true"
                >
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
                    <rect x="4" y="4.5" width="16" height="6" rx="1.8" stroke="currentColor" strokeWidth="1.8" />
                    <rect x="4" y="13.5" width="16" height="6" rx="1.8" stroke="currentColor" strokeWidth="1.8" />
                    <path d="M7.5 7.5h.01M7.5 16.5h.01" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
                    <path d="M11 7.5h5.5M11 16.5h3.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                  </svg>
                </span>
                <span className="display-scale-nav__copy">
                  <span className="display-scale-nav__title">{t("server_list_view_title")}</span>
                  <span className="display-scale-nav__description">
                    {t("server_list_view_desc")}
                  </span>
                </span>
                <svg
                  className="display-scale-nav__chevron"
                  width="22"
                  height="22"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <polyline points="9 18 15 12 9 6" />
                </svg>
              </button>
            )}

            {/* Name under the avatar */}
            {session.isLinked && (
              <div className="settings-card">
                <SectionTitle
                  accent="#4CAF50"
                  title={t("settings_profile_display")}
                  iconPath="M20 7h-4V5.33C16 4.6 15.4 4 14.67 4H9.33C8.6 4 8 4.6 8 5.33V7H4c-1.1 0-2 .9-2 2v11c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V9c0-1.1-.9-2-2-2zm-6 0h-4V6h4v1z"
                />
                <div className="label-tiles">
                  {NAME_MODES.map((m) => (
                    <LabelTile
                      key={m.mode}
                      label={t(m.key)}
                      selected={nameMode === m.mode}
                      onClick={() => handleNameModeClick(m.mode)}
                    />
                  ))}
                </div>
              </div>
            )}

            {/* Admins only: hide the photo and the name on the account card. */}
            {session.isAdminProfile && (
              <div className="settings-card">
                <SectionTitle
                  accent="#4CAF50"
                  title={t("settings_profile_hidden_title")}
                  iconPath="M12 7c2.76 0 5 2.24 5 5 0 .65-.13 1.26-.36 1.83l2.92 2.92c1.51-1.26 2.7-2.89 3.43-4.75-1.73-4.39-6-7.5-11-7.5-1.4 0-2.74.25-3.98.7l2.16 2.16C10.74 7.13 11.35 7 12 7zM2 4.27l2.28 2.28.46.46C3.08 8.3 1.78 10.02 1 12c1.73 4.39 6 7.5 11 7.5 1.55 0 3.03-.3 4.38-.84l.42.42L19.73 22 21 20.73 3.27 3 2 4.27zM7.53 9.8l1.55 1.55c-.05.21-.08.43-.08.65 0 1.66 1.34 3 3 3 .22 0 .44-.03.65-.08l1.55 1.55c-.67.33-1.41.53-2.2.53-2.76 0-5-2.24-5-5 0-.79.2-1.53.53-2.2zm4.31-.78l3.15 3.15.02-.16c0-1.66-1.34-3-3-3l-.17.01z"
                />
                <div className="display-scale-group">
                  <button
                    type="button"
                    className="display-text-style-row"
                    onClick={() => setProfileHiddenSaved(saveProfileHidden(!profileHiddenSaved))}
                  >
                    <span className="display-text-style-row__copy">
                      <span>{t("settings_profile_hidden_switch")}</span>
                      <small>{t("settings_profile_hidden_description")}</small>
                    </span>
                    <span
                      className={`settings-switch ${profileHiddenSaved ? "settings-switch--on" : ""}`}
                      role="switch"
                      aria-checked={profileHiddenSaved}
                    >
                      <span className="settings-switch__thumb" />
                    </span>
                  </button>
                </div>
              </div>
            )}
          </>
        )}

        {s === "newYear" && (
          <>
            <div className="settings-card">
              <button
                type="button"
                className="display-text-style-row"
                onClick={() => {
                  const next = !newYearDecorEnabled;
                  setNewYearDecorEnabled(next);
                  setNewYearDecorEnabledState(next);
                }}
              >
                <span className="display-text-style-row__copy">
                  <span>{t("newyear_decor_title")}</span>
                  <small>{t("newyear_decor_description")}</small>
                </span>
                <span
                  className={`settings-switch ${newYearDecorEnabled ? "settings-switch--on" : ""}`}
                  role="switch"
                  aria-checked={newYearDecorEnabled}
                >
                  <span className="settings-switch__thumb" />
                </span>
              </button>
            </div>
            {newYearDecorEnabled && (
              <>
                <div className="display-scale-section-label">{t("newyear_parts_title")}</div>
                <div className="settings-card">
                  {NEW_YEAR_PARTS.filter((part) => newYearPartFound(part, achievedIds)).map((part) => (
                    <button
                      key={part}
                      type="button"
                      className="display-text-style-row newyear-part"
                      onClick={() => {
                        const next = !newYearParts[part];
                        setNewYearPartEnabled(part, next);
                        setNewYearParts((current) => ({ ...current, [part]: next }));
                      }}
                    >
                      <span className="display-text-style-row__copy">
                        <span>{t(`newyear_part_${part}`)}</span>
                        <small>{t(`newyear_part_${part}_description`)}</small>
                      </span>
                      <span
                        className={`settings-switch ${newYearParts[part] ? "settings-switch--on" : ""}`}
                        role="switch"
                        aria-checked={newYearParts[part]}
                      >
                        <span className="settings-switch__thumb" />
                      </span>
                    </button>
                  ))}
                </div>
                {newYearParts.outfit && (
                  <>
                    <div className="display-scale-section-label">{t("newyear_wear_title")}</div>
                    <div className="settings-card newyear-wear">
                      <div className="settings-chips">
                        {(["scarf", "hat", "furhat"] as const).map((option) => (
                          <button
                            key={option}
                            type="button"
                            className={`settings-chip ${buttonWear === option ? "settings-chip--active" : ""}`}
                            onClick={() => {
                              setNewYearButtonWear(option);
                              setButtonWear(option);
                            }}
                          >
                            <span className="chip-flag">{{ scarf: "🧣", hat: "🧶", furhat: "🎅" }[option]}</span>
                            {t(
                              ({ scarf: "newyear_wear_scarf", hat: "newyear_wear_hat", furhat: "newyear_wear_furhat" } as const)[
                                option
                              ],
                            )}
                          </button>
                        ))}
                      </div>
                    </div>
                  </>
                )}
              </>
            )}
          </>
        )}

        {s === "serverListView" && (
          <ServerListViewSettings previewServers={serverViewPreviewServers} />
        )}

        {s === "displayScale" && (
          <>
            <DisplayScalePreview
              rootRef={displayScalePreviewRootRef}
              trackRef={displayScalePreviewTrackRef}
              previewScale={previewInterfaceScale}
              appliedScale={interfaceScale}
              previewFontScale={previewFontScale}
              previewBoldText={boldText}
              previewOutlinedText={outlinedText}
              profilePreview={(
                <SettingsAccountCard
                  session={session}
                  tier={tier}
                  avatarUrl={profileHidden ? null : avatarUrl}
                  avatarLoading={avatarLoading && !profileHidden}
                  nameHidden={profileHidden}
                  nameMode={nameMode}
                  animatedLabels={animatedLabels}
                  primaryName={primaryName}
                  bothHandle={bothHandle}
                  onAvatarError={() => {
                    clearUserAvatarCache();
                    setAvatarUrl(null);
                  }}
                  onCopyId={() => {}}
                />
              )}
              serversPreview={(
                <div className="display-preview-real-servers">
                  {/* A view with address/protocol rows makes each card about
                      twice as tall: one server then fills the slide. */}
                  {scalePreviewServers
                    .slice(
                      0,
                      scalePreviewServerView.endpoint || scalePreviewServerView.protocol ? 1 : 2,
                    )
                    .map((server) => (
                      <ServerListRow
                        key={server.id}
                        server={server}
                        flagsReady
                        view={scalePreviewServerView}
                      />
                    ))}
                </div>
              )}
              subscriptionPreview={(
                <SubscriptionCurrentPlanCard
                  currentPlanName={planLabel(session.userPlan, session.planDisplayName)}
                  currentPlanNameClass={`sub-current__name sub-current__name--${tier}`}
                  currentHint={subscriptionPreviewHint}
                  showLimits={subscriptionPreviewShowsLimits}
                  limitsLoading={subscriptionPreviewLimitsLoading}
                  trafficLimitValue={subscriptionPreviewTrafficLimit}
                  deviceLimitValue={subscriptionPreviewDeviceLimit}
                />
              )}
            />

            <div className="display-scale-section-label">
              {t("display_size_section_title")}
            </div>
            <div className="display-scale-group">
              <div className="display-scale-setting">
                <div className="display-scale-setting__header">
                  <div className="display-scale-setting__copy">
                    <div className="display-scale-setting__title">
                      {t("font_scale_title")}
                    </div>
                    <div className="display-scale-setting__description">
                      {t("font_scale_description")}
                    </div>
                  </div>
                  <output
                    ref={fontScaleOutputRef}
                    className="display-scale-setting__value"
                    htmlFor="font-scale-slider"
                  >
                    {previewFontScale.toFixed(1).replace(".", currentLang === "ru" ? "," : ".")}×
                  </output>
                </div>

                <div className="display-scale-slider-row">
                  <button
                    type="button"
                    className="display-scale-step"
                    disabled={previewFontScale <= FONT_SCALE_MIN + 0.001}
                    aria-label={t("font_scale_decrease")}
                    onClick={() => commitFontScale(previewFontScale - FONT_SCALE_STEP)}
                  >
                    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
                      <path d="M5 11h14v2H5z" />
                    </svg>
                  </button>

                  <div className="display-scale-slider-wrap">
                    <div className="display-scale-slider__ticks" aria-hidden="true">
                      {DISPLAY_SCALE_TICK_VALUES.map((value) => (
                        <span
                          key={value}
                          className={value <= previewFontScale + 0.001 ? "is-active" : ""}
                        />
                      ))}
                    </div>
                    <input
                      ref={fontScaleSliderRef}
                      id="font-scale-slider"
                      className="display-scale-slider"
                      type="range"
                      min={FONT_SCALE_MIN}
                      max={FONT_SCALE_MAX}
                      step={FONT_SCALE_STEP}
                      defaultValue={previewFontScale}
                      aria-label={t("font_scale_title")}
                      aria-valuetext={`${fontScalePercent}%`}
                      style={{
                        "--interface-scale-progress": `${fontScaleProgress}%`,
                      } as CSSProperties}
                      onPointerDown={() => {
                        fontScaleDraggingRef.current = true;
                        displayScalePreviewTrackRef.current?.classList.add(
                          "display-scale-preview__track--font-live",
                        );
                      }}
                      onInput={(event) => scheduleFontPreview(
                        Math.min(
                          FONT_SCALE_MAX,
                          Math.max(FONT_SCALE_MIN, event.currentTarget.valueAsNumber),
                        ),
                      )}
                      onPointerUp={(event) =>
                        commitFontScaleAfterRelease(event.currentTarget.valueAsNumber)
                      }
                      onPointerCancel={(event) =>
                        commitFontScaleAfterRelease(event.currentTarget.valueAsNumber)
                      }
                      onKeyDown={(event) => {
                        let next: number | null = null;
                        if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
                          next = previewFontScale - FONT_SCALE_STEP;
                        } else if (event.key === "ArrowRight" || event.key === "ArrowUp") {
                          next = previewFontScale + FONT_SCALE_STEP;
                        } else if (event.key === "Home") {
                          next = FONT_SCALE_MIN;
                        } else if (event.key === "End") {
                          next = FONT_SCALE_MAX;
                        }
                        if (next === null) return;
                        event.preventDefault();
                        commitFontScale(next);
                      }}
                    />
                  </div>

                  <button
                    type="button"
                    className="display-scale-step"
                    disabled={previewFontScale >= FONT_SCALE_MAX - 0.001}
                    aria-label={t("font_scale_increase")}
                    onClick={() => commitFontScale(previewFontScale + FONT_SCALE_STEP)}
                  >
                    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
                      <path d="M11 5h2v6h6v2h-6v6h-2v-6H5v-2h6z" />
                    </svg>
                  </button>
                </div>
              </div>

              <div className="display-scale-group__divider" />

              <div className="display-scale-setting">
                <div className="display-scale-setting__header">
                  <div className="display-scale-setting__copy">
                    <div className="display-scale-setting__title">
                      {t("interface_scale_title")}
                    </div>
                    <div className="display-scale-setting__description">
                      {t("interface_scale_description")}
                    </div>
                  </div>
                  <output
                    ref={interfaceScaleOutputRef}
                    className="display-scale-setting__value"
                    htmlFor="interface-scale-slider"
                  >
                    {previewInterfaceScale.toFixed(1).replace(".", currentLang === "ru" ? "," : ".")}×
                  </output>
                </div>

                <div className="display-scale-slider-row">
                  <button
                    type="button"
                    className="display-scale-step"
                    disabled={previewInterfaceScale <= INTERFACE_SCALE_MIN + 0.001}
                    aria-label={t("interface_scale_decrease")}
                    onClick={() => commitInterfaceScale(
                      previewInterfaceScale - INTERFACE_SCALE_STEP,
                    )}
                  >
                    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
                      <path d="M5 11h14v2H5z" />
                    </svg>
                  </button>

                  <div className="display-scale-slider-wrap">
                    <div className="display-scale-slider__ticks" aria-hidden="true">
                      {DISPLAY_SCALE_TICK_VALUES.map((value) => (
                        <span
                          key={value}
                          className={value <= previewInterfaceScale + 0.001 ? "is-active" : ""}
                        />
                      ))}
                    </div>
                    <input
                      ref={interfaceScaleSliderRef}
                      id="interface-scale-slider"
                      className="display-scale-slider"
                      type="range"
                      min={INTERFACE_SCALE_MIN}
                      max={INTERFACE_SCALE_MAX}
                      step={INTERFACE_SCALE_STEP}
                      defaultValue={previewInterfaceScale}
                      aria-label={t("interface_scale_slider")}
                      aria-valuetext={`${interfaceScalePercent}%`}
                      style={{
                        "--interface-scale-progress": `${interfaceScaleProgress}%`,
                      } as CSSProperties}
                      onPointerDown={() => {
                        interfaceScaleDraggingRef.current = true;
                      }}
                      onInput={(event) => scheduleInterfacePreview(
                        Math.min(
                          INTERFACE_SCALE_MAX,
                          Math.max(INTERFACE_SCALE_MIN, event.currentTarget.valueAsNumber),
                        ),
                      )}
                      onPointerUp={(event) =>
                        commitInterfaceScaleAfterRelease(event.currentTarget.valueAsNumber)
                      }
                      onPointerCancel={(event) =>
                        commitInterfaceScaleAfterRelease(event.currentTarget.valueAsNumber)
                      }
                      onKeyDown={(event) => {
                        let next: number | null = null;
                        if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
                          next = previewInterfaceScale - INTERFACE_SCALE_STEP;
                        } else if (event.key === "ArrowRight" || event.key === "ArrowUp") {
                          next = previewInterfaceScale + INTERFACE_SCALE_STEP;
                        } else if (event.key === "Home") {
                          next = INTERFACE_SCALE_MIN;
                        } else if (event.key === "End") {
                          next = INTERFACE_SCALE_MAX;
                        }
                        if (next === null) return;
                        event.preventDefault();
                        commitInterfaceScale(next);
                      }}
                    />
                  </div>

                  <button
                    type="button"
                    className="display-scale-step"
                    disabled={previewInterfaceScale >= INTERFACE_SCALE_MAX - 0.001}
                    aria-label={t("interface_scale_increase")}
                    onClick={() => commitInterfaceScale(
                      previewInterfaceScale + INTERFACE_SCALE_STEP,
                    )}
                  >
                    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
                      <path d="M11 5h2v6h6v2h-6v6h-2v-6H5v-2h6z" />
                    </svg>
                  </button>
                </div>
              </div>
            </div>

            <div className="display-scale-section-label">
              {t("text_style_section_title")}
            </div>
            <div className="display-scale-group">
              <button
                type="button"
                className="display-text-style-row"
                onClick={() => onBoldTextChange(!boldText)}
              >
                <span>{t("bold_text_title")}</span>
                <span
                  className={`settings-switch ${boldText ? "settings-switch--on" : ""}`}
                  role="switch"
                  aria-checked={boldText}
                >
                  <span className="settings-switch__thumb" />
                </span>
              </button>
              <div className="display-scale-group__divider" />
              <button
                type="button"
                className="display-text-style-row"
                onClick={() => onOutlinedTextChange(!outlinedText)}
              >
                <span className="display-text-style-row__copy">
                  <span>{t("outlined_text_title")}</span>
                  <small>{t("outlined_text_description")}</small>
                </span>
                <span
                  className={`settings-switch ${outlinedText ? "settings-switch--on" : ""}`}
                  role="switch"
                  aria-checked={outlinedText}
                >
                  <span className="settings-switch__thumb" />
                </span>
              </button>
            </div>

            <button
              type="button"
              className="display-scale-reset"
              disabled={
                Math.abs(previewInterfaceScale - INTERFACE_SCALE_DEFAULT) < 0.001 &&
                Math.abs(previewFontScale - FONT_SCALE_DEFAULT) < 0.001 &&
                !boldText &&
                !outlinedText
              }
              onClick={() => {
                commitInterfaceScale(INTERFACE_SCALE_DEFAULT);
                commitFontScale(FONT_SCALE_DEFAULT);
                onBoldTextChange(false);
                onOutlinedTextChange(false);
              }}
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M13 3a9 9 0 1 0 8.95 10h-2.02A7 7 0 1 1 18 7.05L15 10h7V3l-2.58 2.58A8.96 8.96 0 0 0 13 3z" />
              </svg>
              <span>{t("display_settings_reset")}</span>
            </button>
          </>
        )}

        {s === "advanced" && (
          <>
            {/* Start with the OS */}
            <div className="settings-card">
              <div className="settings-card__row">
                <div className="settings-card__col">
                  <div className="settings-card__header">{t("autostart_title")}</div>
                  <div
                    className={`settings-card__hint ${autostartError ? "settings-card__hint--error" : ""}`}
                  >
                    {autostartError ? t("autostart_error") : t("autostart_hint")}
                  </div>
                </div>
                <button
                  type="button"
                  className={`settings-switch ${autostartEnabled ? "settings-switch--on" : ""}`}
                  role="switch"
                  aria-checked={autostartEnabled}
                  aria-label={t("autostart_title")}
                  aria-busy={autostartLoading}
                  disabled={autostartLoading}
                  onClick={handleAutostartToggle}
                >
                  <span className="settings-switch__thumb" />
                </button>
              </div>
            </div>

            {/* Check for and install a newer release on the next app launch. */}
            <div className="settings-card">
              <div className="settings-card__row">
                <div className="settings-card__col">
                  <div className="settings-card__header">{t("auto_update_title")}</div>
                  <div className="settings-card__hint">{t("auto_update_hint")}</div>
                </div>
                <button
                  type="button"
                  className={`settings-switch ${autoUpdateEnabled ? "settings-switch--on" : ""}`}
                  role="switch"
                  aria-checked={autoUpdateEnabled}
                  aria-label={t("auto_update_title")}
                  onClick={handleAutoUpdateToggle}
                >
                  <span className="settings-switch__thumb" />
                </button>
              </div>
            </div>

            {/* The computer's VPN pauses at home while the router carries it. */}
            {ROUTER_SECTION_AVAILABLE && (
              <div className="settings-card">
                <div className="settings-card__row">
                  <div className="settings-card__col">
                    <div className="settings-card__header">{t("pause_at_home_title")}</div>
                    <div className="settings-card__hint">{t("pause_at_home_hint")}</div>
                  </div>
                  <button
                    type="button"
                    className={`settings-switch ${pauseAtHome ? "settings-switch--on" : ""}`}
                    role="switch"
                    aria-checked={pauseAtHome}
                    aria-label={t("pause_at_home_title")}
                    onClick={() => {
                      const next = !pauseAtHome;
                      setPauseAtHomeEnabled(next);
                      setPauseAtHome(next);
                    }}
                  >
                    <span className="settings-switch__thumb" />
                  </button>
                </div>
              </div>
            )}

            {/* Devices card */}
            <div className="settings-card settings-card--clickable" onClick={onDevices}>
              <div className="settings-card__row">
                <div className="settings-card__col">
                  <div className="settings-card__header">{t("devices_title")}</div>
                  <div className="settings-card__hint">{t("devices_manage_hint")}</div>
                </div>
                <div className="settings-card__arrow">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="9 18 15 12 9 6" />
                  </svg>
                </div>
              </div>
            </div>

            <ServerPingTimeoutCard />

            {/* Routing card */}
            <div className="settings-card settings-card--clickable" onClick={onRouting}>
              <div className="settings-card__row">
                <div className="settings-card__col">
                  <div className="settings-card__header">{t("routing_title")}</div>
                  <div className="settings-card__hint">{routingModeLabel(routingMode)}</div>
                </div>
                <div className="settings-card__arrow">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="9 18 15 12 9 6" />
                  </svg>
                </div>
              </div>
            </div>

            {/* Email card */}
            <div className="settings-card settings-card--email" ref={emailCardRef}>
              <div className="settings-card__header">{t("email_title")}</div>
              {editingEmail ? (
                <div className="settings-email-edit">
                  <div className="settings-email-edit__field">
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                      <path d="M3 6h18v12H3V6zm1 1 8 6 8-6" />
                    </svg>
                    <input
                      ref={emailInputRef}
                      className="settings-email-edit__input"
                      type="email"
                      placeholder={t("email_placeholder")}
                      value={emailDraft}
                      onChange={(e) => {
                        setEmailDraft(e.target.value.slice(0, 254));
                        setEmailError(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") handleSaveEmail();
                        if (e.key === "Escape") switchEmailEditing(false);
                      }}
                      disabled={emailSaving}
                    />
                  </div>
                  {emailError && <div className="settings-email-edit__error">{emailError}</div>}
                  <div className="settings-email-edit__actions">
                    <button
                      className="dialog__btn dialog__btn--secondary"
                      onClick={() => switchEmailEditing(false)}
                      disabled={emailSaving}
                    >
                      {t("cancel")}
                    </button>
                    <button
                      className="dialog__btn dialog__btn--primary"
                      onClick={handleSaveEmail}
                      disabled={
                        emailSaving ||
                        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailDraft.trim())
                      }
                    >
                      {t("email_save")}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="settings-info-row">
                  <span className="settings-info-row__value">
                    {session.email
                      ? profileHidden
                        ? PERSONAL_DATA_MASK
                        : session.email
                      : t("email_not_set")}
                  </span>
                  <button className="settings-email-edit-btn" onClick={handleEditEmail}>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                      <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                    </svg>
                  </button>
                </div>
              )}
            </div>
          </>
        )}

        {s === "support" && (
          <>
            <div className="support-intro">{t("support_faq_intro")}</div>
            <div className="support-faq-wrap">
              <div
                className="support-faq"
                ref={faqScrollRef}
                onScroll={updateFaqFades}
              >
                {FAQ.map((item) => (
                  <FaqItem
                    key={item.q}
                    question={t(item.q)}
                    answer={t(item.a)}
                    onExpand={centerFaqItem}
                  />
                ))}
              </div>
              <div className={`support-arrow support-arrow--top ${faqTopFade ? "is-visible" : ""}`}>
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="18 15 12 9 6 15" />
                </svg>
              </div>
              <div className={`support-arrow support-arrow--bottom ${faqBottomFade ? "is-visible" : ""}`}>
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="6 9 12 15 18 9" />
                </svg>
              </div>
            </div>
            <div className="support-actions">
              <button className="support-contact-btn" onClick={openSupport}>
                <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M21 12.22C21 6.73 16.74 3 12 3c-4.69 0-9 3.65-9 9.28-.6.34-1 .98-1 1.72v2c0 1.1.9 2 2 2h1v-6.1c0-3.87 3.13-7 7-7s7 3.13 7 7V19h-8v2h8c1.1 0 2-.9 2-2v-1.22c.59-.31 1-.92 1-1.64v-2.3c0-.7-.41-1.31-1-1.62zM9 14c-.55 0-1 .45-1 1s.45 1 1 1 1-.45 1-1-.45-1-1-1zm6 0c-.55 0-1 .45-1 1s.45 1 1 1 1-.45 1-1-.45-1-1-1zm3-2.97C17.52 8.18 15.04 6 12.05 6c-3.03 0-6.29 2.51-6.03 6.45 2.47-1.01 4.33-3.21 4.86-5.89 1.31 2.63 4 4.44 7.12 4.47z" />
                </svg>
                {t("support_contact_button")}
              </button>
            </div>
          </>
        )}

        {s === "about" && (
          <div className="about-zoom">
            <div className="about-header">
              <div className={`about-logo-wrap ${newYearDecorActive && newYearParts.outfit ? "about-logo-wrap--hat" : ""}`}>
              <button
                type="button"
                className="about-logo-button"
                onPointerDown={startDiagnosticHold}
                onPointerUp={clearDiagnosticHold}
                onPointerCancel={clearDiagnosticHold}
                onContextMenu={(event) => event.preventDefault()}
                aria-label="ToBeVPN"
              >
                <img src={brandLogo} alt="" className="about-logo" draggable={false} />
              </button>
              {newYearDecorActive && newYearParts.outfit && newYearParts.about_hat && (
                // New Year: the logo in a Santa hat (pull it off: a hand puts it back).
                <AboutHat />
              )}
              </div>
              <div className="about-name">ToBeVPN</div>
              <div className="about-slogan">{t("about_slogan")}</div>
            </div>

            <div className="settings-card about-version-card">
              <UpdateCheckRow onWhatsNew={() => setWhatsNewOpen(true)} />
              <div className="settings-info-row">
                <span className="settings-info-row__label about-spec-label">
                  {/* The Store build ships its own protocol core instead of Xray. */}
                  {import.meta.env.VITE_STORE_BUILD ? "ToBeVPN Core" : t("xray")}
                </span>
                <span className="settings-info-row__value">{xrayVersion}</span>
              </div>
            </div>

            <div className="settings-card settings-card--flush">
              <AboutLinkRow
                label={t("about_news_title")}
                onClick={() => openLink(t("about_news_link"))}
                iconPath="M18 11v2h4v-2h-4zm-2 6.61c.96.71 2.21 1.65 3.2 2.39.4-.53.8-1.07 1.2-1.6-.99-.74-2.24-1.68-3.2-2.4-.4.54-.8 1.08-1.2 1.61zM19.4 5.6c-.4-.53-.8-1.07-1.2-1.6-.99.74-2.24 1.68-3.2 2.4.4.53.8 1.07 1.2 1.6.96-.72 2.21-1.65 3.2-2.4zM4 9c-1.1 0-2 .9-2 2v2c0 1.1.9 2 2 2h1v4h2v-4h1l5 3V6L8 9H4zm11.5 3c0-1.33-.58-2.53-1.5-3.35v6.69c.92-.81 1.5-2.01 1.5-3.34z"
              />
              <AboutLinkRow
                label={t("about_privacy_title")}
                onClick={() => openLink(t("about_privacy_link"))}
                iconEvenOdd
                iconPath="M12 2L4 5v6.09c0 5.05 3.41 9.76 8 10.91 4.59-1.15 8-5.86 8-10.91V5l-8-3zm-1 5h2v2h-2V7zm0 4h2v6h-2v-6z"
              />
              <AboutLinkRow
                label={t("about_delete_title")}
                onClick={() => openLink(t("about_delete_link"))}
                iconPath="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"
              />
            </div>

            {diagnosticState.debugModeEnabled && (
              <DiagnosticsPanel state={diagnosticState} onNotice={showNotification} />
            )}

            <YearFlip text={t("about_copyright")} active={newYearDecorActive && newYearParts.year_flip} />
          </div>
        )}
              </ScrollEdgeAffordance>
            </div>
          );
        })}
      </div>

      {whatsNewOpen && <WhatsNewDialog onClose={() => setWhatsNewOpen(false)} />}

      {/* Restart dialog */}
      {pendingLang && (
        <div
          className={`dialog-overlay ${languageDialogClosing ? "dialog-overlay--closing" : ""}`}
          onClick={closeLanguageDialog}
        >
          <div className="dialog dialog--language" onClick={(e) => e.stopPropagation()}>
            <div className="dialog__title">{t("language_restart_title")}</div>
            <div className="dialog__message">{t("language_restart_message")}</div>
            <div className="dialog__actions dialog__actions--language">
              <button className="dialog__btn dialog__btn--secondary" onClick={closeLanguageDialog}>
                {t("cancel")}
              </button>
              <button className="dialog__btn dialog__btn--primary" onClick={handleRestart}>
                {t("language_restart_button")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Logout confirm dialog */}
      {logoutOpen && (
        <div
          className={`dialog-overlay ${logoutClosing ? "dialog-overlay--closing" : ""}`}
          onClick={closeLogoutDialog}
        >
          <div className="dialog dialog--logout" onClick={(e) => e.stopPropagation()}>
            <div className="dialog__title">{t("logout_confirm_title")}</div>
            <div className="dialog__message">{t("logout_confirm_message")}</div>
            <div className="dialog__actions dialog__actions--logout">
              <button
                className="dialog__btn dialog__btn--secondary"
                onClick={closeLogoutDialog}
                disabled={loggingOut}
              >
                {t("cancel")}
              </button>
              <button
                className={`dialog__btn dialog__btn--danger ${loggingOut ? "dialog__btn--loading" : ""}`}
                onClick={handleLogout}
                disabled={loggingOut}
              >
                {loggingOut ? (
                  <>
                    <span className="dialog__btn-spinner" aria-hidden="true" />
                    {t("logging_out")}
                  </>
                ) : t("logout")}
              </button>
            </div>
          </div>
        </div>
      )}

      <CopyNotification notice={copyNotice} />
    </div>
  );
}

function SettingsAccountCard({
  session,
  tier,
  avatarUrl,
  avatarLoading,
  nameHidden,
  nameMode,
  animatedLabels,
  primaryName,
  bothHandle,
  onAvatarError,
  onCopyId,
}: {
  session: Session;
  tier: AccentTier;
  avatarUrl: string | null;
  avatarLoading: boolean;
  nameHidden: boolean;
  nameMode: ProfileNameDisplay;
  animatedLabels: string[];
  primaryName: string | null;
  bothHandle: string | null;
  onAvatarError: () => void;
  onCopyId: (telegramId: number) => void;
}) {
  const showExpires =
    (session.userPlan === "PAID" || session.userPlan === "ADMIN") &&
    session.planExpiresAt !== null;

  const newYearOn = useNewYearDecor();
  useNewYearParts();
  const snowballsOn = newYearOn && newYearPartEnabled("snowballs");

  return (
    <div className={`settings-account settings-account--${tier}`}>
      <AccountAchievements />
      <div className="settings-account__left">
        {/* New Year: snowballs at it, then its wreath (AvatarFun). */}
        <div className="settings-account__avatar-fun">
          <AvatarFun active={snowballsOn}>
            <div className="settings-account__avatar">
              <div className="settings-account__avatar-inner">
                {avatarUrl ? (
                  <img
                    src={avatarUrl}
                    alt=""
                    className="settings-account__avatar-img"
                    draggable={false}
                    onError={onAvatarError}
                  />
                ) : avatarLoading ? (
                  <Spinner size={40} thickness={3} />
                ) : (
                  <svg width="56" height="56" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="8" r="4" />
                    <path d="M4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1" />
                  </svg>
                )}
              </div>
            </div>
          </AvatarFun>
        </div>
        <WreathPicker />
        {nameHidden
          ? null
          : nameMode === "animated"
          ? animatedLabels.length > 0 && (
              <CyclingName labels={animatedLabels} className="settings-account__name" />
            )
          : primaryName && (
              <>
                <span className="settings-account__name">{primaryName}</span>
                {bothHandle && <span className="settings-account__handle">{bothHandle}</span>}
              </>
            )}
      </div>
      <div className="settings-account__right">
        <span className={`settings-account__plan settings-account__plan--${planTier(session.userPlan)}`}>
          {planLabel(session.userPlan, session.planDisplayName)}
        </span>
        {nameHidden ? (
          <span className="settings-account__id">ID {PERSONAL_DATA_MASK}</span>
        ) : session.telegramId !== null ? (
          <button
            type="button"
            className="settings-account__id settings-account__id--button"
            onClick={() => onCopyId(session.telegramId!)}
            aria-label={t("settings_copy_telegram_id")}
            title={t("settings_copy_telegram_id")}
          >
            ID {session.telegramId}
          </button>
        ) : (
          <span className="settings-account__id">ID —</span>
        )}
        {showExpires && (
          <span className="settings-account__expires">
            {t("expires")}{" "}
            <SubscriptionExpiryText expiresAt={session.planExpiresAt!} />
          </span>
        )}
        {session.userPlan === "EXPIRED" && (
          <span className="settings-account__renew">{t("renew_in_bot")}</span>
        )}
      </div>
    </div>
  );
}

function DisplayScalePreview({
  rootRef,
  trackRef,
  previewScale,
  appliedScale,
  previewFontScale,
  previewBoldText,
  previewOutlinedText,
  profilePreview,
  serversPreview,
  subscriptionPreview,
}: {
  rootRef: React.RefObject<HTMLDivElement | null>;
  trackRef: React.RefObject<HTMLDivElement | null>;
  previewScale: number;
  appliedScale: number;
  previewFontScale: number;
  previewBoldText: boolean;
  previewOutlinedText: boolean;
  profilePreview: ReactNode;
  serversPreview: ReactNode;
  subscriptionPreview: ReactNode;
}) {
  const [page, setPage] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(224);
  const dragStartRef = useRef<number | null>(null);
  const pageRefs = useRef<Array<HTMLDivElement | null>>([]);
  const relativePreviewScale = previewScale / appliedScale;

  // Keep the viewport stable while paging, using the real profile card as the
  // reference size. This prevents the whole preview and all controls below it
  // from jumping when the shorter servers/subscription examples are selected.
  useEffect(() => {
    let frame: number | null = null;

    const measure = () => {
      frame = null;
      const profile = pageRefs.current[0]?.firstElementChild as HTMLElement | null;
      if (!profile) return;
      const next = Math.ceil(profile.offsetHeight * relativePreviewScale + 8);
      setViewportHeight((current) => current === next ? current : next);
    };

    const scheduleMeasure = () => {
      if (frame === null) frame = window.requestAnimationFrame(measure);
    };
    const observer = new ResizeObserver(scheduleMeasure);
    const profile = pageRefs.current[0]?.firstElementChild;
    if (profile) observer.observe(profile);
    scheduleMeasure();

    return () => {
      observer.disconnect();
      if (frame !== null) window.cancelAnimationFrame(frame);
    };
  }, [relativePreviewScale, previewFontScale]);

  const finishDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    const start = dragStartRef.current;
    dragStartRef.current = null;
    if (start === null) return;
    const distance = event.clientX - start;
    if (Math.abs(distance) < 42) return;
    setPage((current) =>
      Math.min(2, Math.max(0, current + (distance < 0 ? 1 : -1))),
    );
  };

  return (
    <div
      ref={rootRef}
      className="display-scale-preview"
      style={{
        "--display-preview-content-scale": relativePreviewScale,
        "--display-preview-content-width": `${100 / relativePreviewScale}%`,
      } as CSSProperties}
    >
      <div className="display-scale-preview__label">{t("display_preview_label")}</div>
      <div
        className="display-scale-preview__viewport"
        style={{ height: `${viewportHeight}px` }}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          dragStartRef.current = event.clientX;
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerUp={finishDrag}
        onPointerCancel={() => {
          dragStartRef.current = null;
        }}
      >
        <div
          ref={trackRef}
          className="display-scale-preview__track"
          style={{
            "--display-preview-offset": `${page * -100}%`,
            "--app-font-weight-boost": previewBoldText ? "300" : "0",
            "--app-text-outline-shadow": previewOutlinedText
              ? "0 0 3px var(--display-preview-outline-color)"
              : "none",
          } as CSSProperties}
        >
          <div
            className="display-scale-preview__page display-scale-preview__page--profile"
            ref={(element) => { pageRefs.current[0] = element; }}
          >
            {profilePreview}
          </div>
          <div
            className="display-scale-preview__page display-scale-preview__page--servers"
            ref={(element) => { pageRefs.current[1] = element; }}
          >
            {serversPreview}
          </div>
          <div
            className="display-scale-preview__page display-scale-preview__page--subscription"
            ref={(element) => { pageRefs.current[2] = element; }}
          >
            {subscriptionPreview}
          </div>
        </div>
      </div>

      <div className="display-scale-preview__navigation">
        <button
          type="button"
          disabled={page === 0}
          aria-label={t("display_preview_previous")}
          onClick={() => setPage((value) => Math.max(0, value - 1))}
        >
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="15 18 9 12 15 6" />
          </svg>
        </button>
        <div className="display-scale-preview__dots" aria-hidden="true">
          {[0, 1, 2].map((index) => (
            <span key={index} className={index === page ? "is-current" : ""} />
          ))}
        </div>
        <button
          type="button"
          disabled={page === 2}
          aria-label={t("display_preview_next")}
          onClick={() => setPage((value) => Math.min(2, value + 1))}
        >
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="9 18 15 12 9 6" />
          </svg>
        </button>
      </div>
    </div>
  );
}

// One line under the avatar that cross-fades between the name and @username
// every few seconds (the "animated" display mode).
function CyclingName({ labels, className }: { labels: string[]; className: string }) {
  const [i, setI] = useState(0);
  const [visible, setVisible] = useState(true);
  const joined = labels.join("|");
  useEffect(() => {
    setI(0);
    setVisible(true);
    if (labels.length <= 1) return;
    let swap: number | undefined;
    const cycle = window.setInterval(() => {
      // Fade the current label out (600ms), then swap the text and fade the
      // next one in (900ms) — a fade-through so the two never overlap at half
      // opacity, matching the Android CyclingProfileName.
      setVisible(false);
      swap = window.setTimeout(() => {
        setI((v) => (v + 1) % labels.length);
        setVisible(true);
      }, 600);
    }, 5000);
    return () => {
      window.clearInterval(cycle);
      if (swap) window.clearTimeout(swap);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [joined]);
  const label = labels[i % labels.length] ?? "";
  return (
    <span
      className={className}
      style={{
        opacity: visible ? 1 : 0,
        transition: `opacity ${visible ? 900 : 600}ms ease`,
      }}
    >
      {label}
    </span>
  );
}

function LabelTile({
  label,
  selected,
  onClick,
}: {
  label: string;
  selected: boolean;
  onClick: () => void;
}) {
  return (
    <button className={`label-tile ${selected ? "is-selected" : ""}`} onClick={onClick}>
      {selected && (
        <svg className="label-tile__check" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
          <polyline points="20 6 9 17 4 12" />
        </svg>
      )}
      <span>{label}</span>
    </button>
  );
}

function SectionTitle({
  accent,
  title,
  iconPath,
  iconEvenOdd = false,
}: {
  accent: string;
  title: string;
  iconPath: string;
  iconEvenOdd?: boolean;
}) {
  return (
    <div className="section-title">
      <div
        className="section-title__icon"
        style={{ color: accent, background: `color-mix(in srgb, ${accent} 18%, transparent)` }}
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
          <path d={iconPath} fillRule={iconEvenOdd ? "evenodd" : "nonzero"} clipRule="evenodd" />
        </svg>
      </div>
      <span className="section-title__text">{title}</span>
    </div>
  );
}

function ThemeTile({
  variant,
  label,
  selected,
  onClick,
}: {
  variant: "dark" | "light";
  label: string;
  selected: boolean;
  onClick: () => void;
}) {
  return (
    <button className={`theme-tile ${selected ? "is-selected" : ""}`} onClick={onClick}>
      <div className="theme-tile__swatch">
        <div className={`theme-tile__fill theme-tile__fill--${variant}`} />
        {selected && (
          <div className="theme-tile__check">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="20 6 9 17 4 12" />
            </svg>
          </div>
        )}
      </div>
      <div className="theme-tile__label">{label}</div>
    </button>
  );
}

function FaqItem({
  question,
  answer,
  onExpand,
}: {
  question: string;
  answer: string;
  onExpand: (item: HTMLElement) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const answerRef = useRef<HTMLDivElement>(null);
  const centerTimerRef = useRef<number | null>(null);
  const [answerHeight, setAnswerHeight] = useState(0);

  useEffect(() => {
    const answer = answerRef.current;
    if (!answer) return;

    if (!open) {
      setAnswerHeight(0);
      return;
    }

    const updateHeight = () => setAnswerHeight(answer.scrollHeight);
    updateHeight();

    const observer = new ResizeObserver(updateHeight);
    observer.observe(answer);
    return () => observer.disconnect();
  }, [open, answer]);

  useEffect(() => () => {
    if (centerTimerRef.current !== null) {
      window.clearTimeout(centerTimerRef.current);
    }
  }, []);

  const toggle = () => {
    const next = !open;
    setOpen(next);

    if (centerTimerRef.current !== null) {
      window.clearTimeout(centerTimerRef.current);
      centerTimerRef.current = null;
    }

    // Match Android: wait for the expanded answer to lay out, then centre the
    // touched card in the remaining FAQ viewport.
    if (next && ref.current) {
      const el = ref.current;
      centerTimerRef.current = window.setTimeout(() => {
        centerTimerRef.current = null;
        onExpand(el);
      }, 240);
    }
  };

  return (
    <div ref={ref} className={`faq-item ${open ? "faq-item--open" : ""}`}>
      <button className="faq-item__q" onClick={toggle} aria-expanded={open}>
        <span className="faq-item__q-text">{question}</span>
        <span className="faq-item__chevron">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="6 9 12 15 18 9" />
          </svg>
        </span>
      </button>
      <div className="faq-item__a-wrap" style={{ height: `${answerHeight}px` }}>
        <div ref={answerRef} className="faq-item__a">{answer}</div>
      </div>
    </div>
  );
}

function AboutLinkRow({
  label,
  onClick,
  iconPath,
  iconEvenOdd = false,
}: {
  label: string;
  onClick: () => void;
  iconPath: string;
  iconEvenOdd?: boolean;
}) {
  return (
    <button className="about-link" onClick={onClick}>
      <svg className="about-link__icon" width="22" height="22" viewBox="0 0 24 24" fill="currentColor">
        <path d={iconPath} fillRule={iconEvenOdd ? "evenodd" : "nonzero"} clipRule="evenodd" />
      </svg>
      <span className="about-link__label">{label}</span>
      <svg className="about-link__chevron" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <polyline points="9 18 15 12 9 6" />
      </svg>
    </button>
  );
}

function CategoryTile({
  accent,
  label,
  desc,
  onClick,
  iconPath,
  iconName,
  iconEvenOdd = false,
  wide = false,
}: {
  accent: string;
  label: string;
  desc: string;
  onClick: () => void;
  iconPath?: string;
  iconName?: MaterialIconName;
  iconEvenOdd?: boolean;
  wide?: boolean;
}) {
  return (
    <button
      className={`settings-tile ${wide ? "settings-tile--wide" : ""}`}
      onClick={onClick}
    >
      <div className="settings-tile__top">
        <div
          className="settings-tile__icon"
          style={{
            color: accent,
            background: `color-mix(in srgb, ${accent} 18%, transparent)`,
          }}
        >
          {iconName ? (
            <MaterialIcon name={iconName} size={24} />
          ) : (
            <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor">
              <path d={iconPath} fillRule={iconEvenOdd ? "evenodd" : "nonzero"} clipRule="evenodd" />
            </svg>
          )}
        </div>
        <div className="settings-tile__chevron">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="9 18 15 12 9 6" />
          </svg>
        </div>
      </div>
      <div className="settings-tile__label">{label}</div>
      <div className="settings-tile__desc">{desc}</div>
    </button>
  );
}


/** How long the server check waits for each server (Android: AdvancedScreen
 *  ServerPingTimeoutCard), 5-15 s. */
function ServerPingTimeoutCard() {
  const [seconds, setSeconds] = useState(getServerPingTimeoutSeconds);
  const commit = (value: number) => {
    const normalized = normalizeServerPingTimeoutSeconds(value);
    setSeconds(normalized);
    setServerPingTimeoutSeconds(normalized);
  };

  return (
    <div className="settings-card">
      <div className="settings-card__row settings-ping-timeout__head">
        <div className="settings-card__col">
          <div className="settings-card__header">{t("server_ping_timeout_title")}</div>
          <div className="settings-card__hint">{t("server_ping_timeout_description")}</div>
        </div>
        <span className="settings-ping-timeout__value">{tf("server_ping_timeout_value", seconds)}</span>
      </div>
      <div className="display-scale-slider-row settings-ping-timeout__slider">
        <button
          type="button"
          className="display-scale-step"
          disabled={seconds <= MIN_SERVER_PING_TIMEOUT_SECONDS}
          aria-label={t("server_ping_timeout_decrease")}
          onClick={() => commit(seconds - 1)}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M5 11h14v2H5z" />
          </svg>
        </button>
        <M3Slider
          min={MIN_SERVER_PING_TIMEOUT_SECONDS}
          max={MAX_SERVER_PING_TIMEOUT_SECONDS}
          value={seconds}
          onChange={commit}
          ariaLabel={t("server_ping_timeout_title")}
          ariaValueText={tf("server_ping_timeout_value", seconds)}
        />
        <button
          type="button"
          className="display-scale-step"
          disabled={seconds >= MAX_SERVER_PING_TIMEOUT_SECONDS}
          aria-label={t("server_ping_timeout_increase")}
          onClick={() => commit(seconds + 1)}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M11 5h2v6h6v2h-6v6h-2v-6H5v-2h6z" />
          </svg>
        </button>
      </div>
    </div>
  );
}

/** Room kept under the email card: clears the list's 38px bottom fade. */
const EMAIL_CARD_BOTTOM_CLEARANCE = 52;
/** Email card resize and list scroll when the edit form opens or closes. */
const EMAIL_CARD_ANIMATION_MS = 320;

function scrollParentOf(element: HTMLElement): HTMLElement | null {
  for (let node = element.parentElement; node; node = node.parentElement) {
    const overflowY = getComputedStyle(node).overflowY;
    // Not "already scrolling": the list may only overflow once the card grew.
    if (overflowY === "auto" || overflowY === "scroll") return node;
  }
  return null;
}

/** Cards seen at once in the achievements' list; more scroll. */
const ACHIEVEMENTS_IN_VIEW = 5;

/**
 * The achievements had: a gold badge in the account card's corner (once
 * there is one), opening their list.
 */
function AccountAchievements() {
  const achievements = useAchievements();
  const [open, setOpen] = useState(false);
  const [winking, setWinking] = useState(false);
  const [turning, setTurning] = useState(false);
  const [santaEarned, setSantaEarned] = useState(false);
  // Santa already in the list when the window opened: shown at once; found
  // now, he unfolds into the list after his turn.
  const [santaRevealed, setSantaRevealed] = useState(true);
  const [foundNow, setFoundNow] = useState(false);
  // At most five cards in view: the list's height measured off its cards.
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const [listMax, setListMax] = useState<number | null>(null);
  useLayoutEffect(() => {
    if (!open) return;
    const cards = dialogRef.current?.querySelectorAll<HTMLElement>(".achievements-list--scroll > .achievements-list__item");
    if (!cards || cards.length === 0) return;
    const tallest = Math.max(...Array.from(cards, (card) => card.offsetHeight));
    setListMax(tallest * ACHIEVEMENTS_IN_VIEW + 10 * (ACHIEVEMENTS_IN_VIEW - 1));
  }, [open, achievements.length]);
  useNewYearParts();
  // Switched off: the badge fades away (and in again when switched on).
  const badgeShown = achievements.length > 0 && newYearPartEnabled("achievements_shown");
  const [badgeMounted, setBadgeMounted] = useState(badgeShown);
  const [badgeVisible, setBadgeVisible] = useState(badgeShown);
  useEffect(() => {
    if (badgeShown) {
      setBadgeMounted(true);
      const frame = window.requestAnimationFrame(() => window.requestAnimationFrame(() => setBadgeVisible(true)));
      return () => window.cancelAnimationFrame(frame);
    }
    setBadgeVisible(false);
    const timer = window.setTimeout(() => setBadgeMounted(false), 300);
    return () => window.clearTimeout(timer);
  }, [badgeShown]);
  if (!badgeMounted && !open) return null;
  // The date in figures, without the year: 01.12.
  const dateFormat = new Intl.DateTimeFormat("ru-RU", { day: "2-digit", month: "2-digit" });
  return (
    <>
      {badgeMounted && <button
        type="button"
        className={`settings-account__achievements ${badgeVisible ? "" : "settings-account__achievements--hidden"}`}
        onClick={() => {
          setSantaRevealed(achievements.some((a) => a.id === "santa"));
          setOpen(true);
        }}
        aria-label={t("achievements_title")}
      >
        {/* The achievements as such (each one in the list has its own badge). */}
        <AchievementsMark />
      </button>}
      {open &&
        createPortal(
          <div className="dialog-overlay" onClick={() => setOpen(false)}>
            <div className="dialog dialog--achievements" ref={dialogRef} onClick={(e) => e.stopPropagation()}>
              <button type="button" className="achievements-x" onClick={() => setOpen(false)} aria-label={t("achievements_close")}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
              {/* Santa: tap him and he winks; the first time, an achievement. */}
              <button
                type="button"
                className="achievements-header__mark"
                onClick={() => {
                  // He winks, then turns round; only then (the first time)
                  // the achievement slides in at the top and into the list.
                  const isNew = unlockAchievement("santa");
                  setWinking(true);
                  window.setTimeout(() => setWinking(false), 380);
                  window.setTimeout(() => setTurning(true), 400);
                  window.setTimeout(() => setTurning(false), 1120);
                  if (isNew) {
                    window.setTimeout(() => setSantaEarned(true), 1120);
                    window.setTimeout(() => {
                      setFoundNow(true);
                      setSantaRevealed(true);
                    }, 1370);
                    window.setTimeout(() => setSantaEarned(false), 5620);
                  }
                }}
                aria-label="Santa"
              >
                <span className={`achievements-header__santa ${turning ? "achievements-header__santa--turning" : ""}`}>
                  <AchievementsMark large winking={winking} />
                </span>
              </button>
              <div className="dialog__title">{t("achievements_title")}</div>
              <div className="achievements-header__count">
                {tf("achievements_count", achievements.filter((a) => santaRevealed || a.id !== "santa").length)}
              </div>
              {/* At most five cards in view, the rest scrolled to (fade and arrows as the app's lists). */}
              <ScrollEdgeAffordance
                className="achievements-list achievements-list--scroll"
                style={listMax ? { maxHeight: listMax } : undefined}
              >
                {achievements.map((achievement) =>
                  achievement.id === "santa" && !santaRevealed ? null : (
                    <AchievementItem
                      key={achievement.id}
                      achievement={achievement}
                      dateFormat={dateFormat}
                      fresh={achievement.id === "santa" && foundNow}
                    />
                  ),
                )}
              </ScrollEdgeAffordance>
            </div>
          </div>,
          document.body,
        )}
      {createPortal(
        // "You found Santa": the same card as in the list, sliding in from the top.
        <div className={`newyear-achievement achievements-list__item ${santaEarned && newYearPartEnabled("achievements_shown") ? "newyear-achievement--shown" : ""}`} role="status" aria-live="polite">
          <AchievementsMark winking={false} size={38} />
          <span className="achievements-list__copy">
            <span className="achievements-list__title">{t("achievement_santa_title")}</span>
            <span className="achievements-list__text">{t("achievement_santa_text")}</span>
          </span>
        </div>,
        document.body,
      )}
    </>
  );
}

/** An achievement in the list: its badge, title, description and the date it was earned. */
function AchievementItem({
  achievement,
  dateFormat,
  fresh = false,
}: {
  achievement: Achievement;
  dateFormat: Intl.DateTimeFormat;
  /** Just found: it unfolds into the list. */
  fresh?: boolean;
}) {
  const santa = achievement.id === "santa";
  return (
    <div className={`achievements-list__item ${fresh ? "achievements-list__item--fresh" : ""}`}>
      {/* Every badge in the same slot, so the text starts at one line; Santa
          (lighter, with air round him) drawn larger in it. */}
      <span className="achievements-list__badge">
        {santa ? <AchievementsMark size={47} /> : <AchievementBadge id={achievement.id} size={40} />}
      </span>
      <span className="achievements-list__copy">
        <span className="achievements-list__title">{t(`achievement_${achievement.id}_title`)}</span>
        <span className="achievements-list__text">{t(`achievement_${achievement.id}_text`)}</span>
        {achievement.earnedAt > 0 && (
          <span className="achievements-list__date">{dateFormat.format(new Date(achievement.earnedAt))}</span>
        )}
      </span>
    </div>
  );
}

/** The New Year achievements' mark: Santa's face (our own drawing), on its own. */
function AchievementsMark({ large = false, winking = false, size: given }: { large?: boolean; winking?: boolean; size?: number }) {
  const size = given ?? (large ? 84 : 30);
  return (
    <span
      className={`achievements-mark ${large ? "achievements-mark--large" : ""}`}
      style={given ? { width: given, height: given } : undefined}
      aria-hidden="true"
    >
      <svg viewBox="0 0 40 40" width={size} height={size}>
        {/* A fluffy beard: puffs along a U, a wavy edge (not a smooth oval). */}
        <ellipse cx="20" cy="26" rx="10" ry="7" fill="#ffffff" />
        <circle cx="10.2" cy="22.5" r="3.0" fill="#ffffff" />
        <circle cx="10.8" cy="27.0" r="3.3" fill="#ffffff" />
        <circle cx="13.0" cy="30.8" r="3.4" fill="#ffffff" />
        <circle cx="16.4" cy="33.4" r="3.4" fill="#ffffff" />
        <circle cx="20.0" cy="34.6" r="3.6" fill="#ffffff" />
        <circle cx="23.6" cy="33.4" r="3.4" fill="#ffffff" />
        <circle cx="27.0" cy="30.8" r="3.4" fill="#ffffff" />
        <circle cx="29.2" cy="27.0" r="3.3" fill="#ffffff" />
        <circle cx="29.8" cy="22.5" r="3.0" fill="#ffffff" />
        <ellipse cx="20" cy="21" rx="8.5" ry="7" fill="#f6c9a5" />
        <circle cx="14.5" cy="23" r="2" fill="rgba(232,96,96,0.45)" />
        <circle cx="25.5" cy="23" r="2" fill="rgba(232,96,96,0.45)" />
        <circle cx="16.8" cy="20.5" r="1.1" fill="#3a2516" />
        {winking ? (
          <path d="M21.6 20.3Q23.2 21.9 24.8 20.3" fill="none" stroke="#3a2516" strokeWidth="0.9" strokeLinecap="round" />
        ) : (
          <circle cx="23.2" cy="20.5" r="1.1" fill="#3a2516" />
        )}
        <ellipse cx="16.8" cy="26" rx="3.6" ry="1.9" transform="rotate(14 16.8 26)" fill="#ffffff" />
        <ellipse cx="23.2" cy="26" rx="3.6" ry="1.9" transform="rotate(-14 23.2 26)" fill="#ffffff" />
        {/* As he winks, a lopsided smile: up on the winking side. */}
        {winking && <path d="M18.4 29Q21.6 30.7 24.4 27.4Q21.6 29.5 18.4 29Z" fill="#a8323a" stroke="#7a1f26" strokeWidth="0.5" strokeLinejoin="round" />}
        <path d="M9.5 16Q13 3 24 4Q32 5 33 13L30.5 16Z" fill="#d7263d" />
        <circle cx="33" cy="14" r="3" fill="#ffffff" />
        <rect x="8" y="14.5" width="24" height="5" rx="2.5" fill="#ffffff" />
      </svg>
    </span>
  );
}
