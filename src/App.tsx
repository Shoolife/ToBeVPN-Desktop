import { useState, useRef, useEffect, useLayoutEffect, useCallback, useSyncExternalStore, type PointerEvent } from "react";
import AchievementToast from "./components/AchievementToast";
import { createPortal } from "react-dom";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { currentMonitor, getCurrentWindow, PhysicalPosition, PhysicalSize, primaryMonitor } from "@tauri-apps/api/window";
import SplashScreen from "./screens/SplashScreen";
import OnboardingScreen from "./screens/OnboardingScreen";
import PairingScreen from "./screens/PairingScreen";
import HomeScreen from "./screens/HomeScreen";
import NotificationsScreen from "./screens/NotificationsScreen";
import SettingsScreen, { type SettingsSection } from "./screens/SettingsScreen";
import ServersScreen from "./screens/ServersScreen";
import StatsScreen from "./screens/StatsScreen";
import SpeedTestScreen from "./screens/SpeedTestScreen";
import { stopSpeedTestRun } from "./session/speedTestRun";
import SpeedTestHistoryScreen from "./screens/SpeedTestHistoryScreen";
import SettingsTransferScreen from "./screens/SettingsTransferScreen";
import DevicesScreen from "./screens/DevicesScreen";
import RouterScreen from "./screens/RouterScreen";
import RoutingScreen from "./screens/RoutingScreen";
import ReferralsScreen from "./screens/ReferralsScreen";
import PromocodesScreen from "./screens/PromocodesScreen";
import AppErrorBoundary from "./components/AppErrorBoundary";
import UpdateBanner from "./components/UpdateBanner";
import brandLogo from "./assets/onboarding_logo.svg";
import {
  getCachedVpnServers,
  getUpdateRequired,
  isAvailableVpnServer,
  subscribeSubscriptionUsageBlocked,
  subscribeVpnServers,
  type VpnServer,
} from "./session/auth";
import { isPaired, useSession } from "./session/store";
import { markMainWindowPresented } from "./session/windowPresentation";
import { startDeviceLinkPolling, stopDeviceLinkPolling } from "./session/auth";
import {
  findSameServer,
  hasSameVpnConfig,
  isSameServerSelection,
  serverProtocol,
} from "./session/serverSelection";
import { connectVpn, disconnectVpn, getVpnRuntime } from "./session/vpnState";
import {
  launchedFromAutostart,
  listenForAutostartConnect,
} from "./session/autostart";
import {
  clearLastServer,
  clearSelectedServer,
  loadAutomaticServerSelection,
  loadLastServer,
  saveAutomaticServerSelection,
  saveLastServer,
  subscribeServerSelection,
} from "./session/lastServer";
import { selectBestVpnServer } from "./session/serverQuality";
import { serverProfileConfig } from "./session/vpn";
import {
  initializeDiagnostics,
  recordDiagnosticEvent,
} from "./session/diagnostics";
import {
  DESIGN_WINDOW_WIDTH,
  getSavedBoldText,
  getSavedFontScale,
  getSavedInterfaceScale,
  getSavedOutlinedText,
  interfaceScaleToWindowScale,
  DESIGN_WINDOW_OUTER_HEIGHT,
  DESIGN_WIDE_WINDOW_OUTER_HEIGHT,
  DESIGN_WIDE_WINDOW_WIDTH,
  INTERFACE_SCALE_MAX,
  INTERFACE_SCALE_MIN,
  saveBoldText,
  saveFontScale,
  saveInterfaceScale,
  saveOutlinedText,
  WINDOW_SCALE_BASE,
} from "./session/interfaceScale";
import KeeneticOfferDialog from "./components/KeeneticOfferDialog";
import "./App.css";
import "./frost.css";

export type Screen = "splash" | "onboarding" | "pairing" | "home" | "settings" | "servers" | "stats" | "speedtest" | "speedtest-history" | "settings-transfer" | "devices" | "router" | "routing" | "referrals" | "promocodes" | "notifications";

const ONBOARDING_SEEN_KEY = "tobevpn_onboarding_seen_v1";

function shouldUseDesktopFrame(browserPreview: boolean): boolean {
  return !browserPreview;
}


function DesktopTitleBar() {
  const appWindow = getCurrentWindow();

  const startWindowDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || (event.target as HTMLElement).closest("button")) return;
    void appWindow.startDragging();
  };

  return (
    <div
      className="desktop-titlebar"
      data-tauri-drag-region
      onPointerDown={startWindowDrag}
    >
      <div className="desktop-titlebar__brand" data-tauri-drag-region>
        <img src={brandLogo} alt="" className="desktop-titlebar__icon" draggable={false} />
        <span data-tauri-drag-region>ToBeVPN</span>
      </div>
      <div className="desktop-titlebar__controls">
        <button
          type="button"
          className="desktop-titlebar__button"
          aria-label="Свернуть"
          onClick={() => void appWindow.minimize()}
        >
          <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
            <path d="M2 6h8" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
          </svg>
        </button>
        <button
          type="button"
          className="desktop-titlebar__button desktop-titlebar__button--close"
          aria-label="Закрыть"
          onClick={() => {
            void invoke("hide_main_window_to_tray").catch(() => appWindow.close());
          }}
        >
          <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
            <path d="M3 3l6 6M9 3L3 9" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
          </svg>
        </button>
      </div>
    </div>
  );
}

// Fade-out before a portrait <-> landscape window resize (matches the
// .app__content transition in App.css).
const WINDOW_MORPH_FADE_MS = 200;

function hasSeenOnboarding(): boolean {
  try {
    return localStorage.getItem(ONBOARDING_SEEN_KEY) === "1";
  } catch {
    return false;
  }
}

function markOnboardingSeen(): void {
  try {
    localStorage.setItem(ONBOARDING_SEEN_KEY, "1");
  } catch {
    // Unavailable storage only means onboarding may be shown again next start.
  }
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

export interface SelectedServer {
  /** The list entry's own id (absent on selections saved by earlier versions). */
  id?: string;
  name: string;
  country: string;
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
  // Optional: selections saved by earlier versions do not have them.
  host?: string;
  alpn?: string;
  header_type?: string;
  service_name?: string;
  extra?: string;
  // Hysteria2 (absent on VLESS selections saved by earlier versions, which
  // serverProtocol reads as VLESS). Without them a chosen Hysteria2 server
  // would reach the core as a VLESS profile and fail to connect.
  protocol?: string;
  obfs_password?: string;
  pin_sha256?: string;
  port_hopping?: string;
  ech_config_list?: string;
  final_mask?: string;
}

type Direction = "forward" | "backward" | "none";

type InterfaceScaleRequest = {
  value: number;
  centerAfterResize: boolean;
  revision: number;
};

export default function App({
  initialScreen = "splash",
  browserPreview = false,
}: {
  initialScreen?: Screen;
  browserPreview?: boolean;
}) {
  const [currentScreen, setCurrentScreen] = useState<Screen>(initialScreen);
  const [settingsSection, setSettingsSection] = useState<SettingsSection>("main");
  const startupComplete = currentScreen !== "splash";
  const [prevScreen, setPrevScreen] = useState<Screen | null>(null);
  const [direction, setDirection] = useState<Direction>("none");
  const [animating, setAnimating] = useState(false);
  const [selectedServer, setSelectedServer] = useState<SelectedServer | null>(() => loadLastServer());
  const [automaticServerSelection, setAutomaticServerSelection] = useState(
    () => loadAutomaticServerSelection(),
  );
  const selectedServerRef = useRef<SelectedServer | null>(selectedServer);
  const automaticServerSelectionRef = useRef(automaticServerSelection);
  const [autostartConnectRequested, setAutostartConnectRequested] = useState(false);
  const initialAutostartRequestQueuedRef = useRef(false);
  const updateRequired = useSyncExternalStore(
    subscribeSubscriptionUsageBlocked,
    getUpdateRequired,
    getUpdateRequired,
  );
  const [interfaceScaleRequest, setInterfaceScaleRequest] = useState<InterfaceScaleRequest>(
    () => ({
      value: getSavedInterfaceScale(),
      centerAfterResize: true,
      revision: 0,
    }),
  );
  const [fontScale, setFontScale] = useState(getSavedFontScale);
  const [boldText, setBoldText] = useState(getSavedBoldText);
  const [outlinedText, setOutlinedText] = useState(getSavedOutlinedText);
  const interfaceScaleResizeGenerationRef = useRef(0);
  // Sign-in is shown in a landscape window, as on the TV, when it fits.
  // `wideApplied` reports what the window actually became.
  const [wideApplied, setWideApplied] = useState(false);
  const useDesktopFrame = shouldUseDesktopFrame(browserPreview);
  const timeoutRef = useRef<number | null>(null);

  // The phone's screen crossfade (navigation-compose default).
  const DURATION = 700;

  const requestInterfaceScale = useCallback((value: number, centerAfterResize = false) => {
    const normalized = saveInterfaceScale(value);
    setInterfaceScaleRequest((current) => ({
      value: normalized,
      centerAfterResize,
      revision: current.revision + 1,
    }));
  }, []);

  const requestFontScale = useCallback((value: number) => {
    setFontScale(saveFontScale(value));
  }, []);

  const requestBoldText = useCallback((value: boolean) => {
    setBoldText(saveBoldText(value));
  }, []);

  const requestOutlinedText = useCallback((value: boolean) => {
    setOutlinedText(saveOutlinedText(value));
  }, []);

  useLayoutEffect(() => {
    const root = document.documentElement;
    root.style.setProperty("--app-font-weight-boost", boldText ? "300" : "0");
    root.dataset.appOutlinedText = outlinedText ? "true" : "false";
  }, [boldText, outlinedText]);

  useLayoutEffect(() => {
    const root = document.documentElement;
    root.style.setProperty("--app-font-scale", String(fontScale));
  }, [fontScale]);

  // Apply the saved value before the first paint, then enable native
  // interpolation for subsequent user changes. Animating the inherited
  // typography variable in a JavaScript RAF loop forced WebKitGTK to perform
  // a full text layout before scheduling every next frame, which looked like
  // throttling rather than a smooth transition.
  useEffect(() => {
    const root = document.documentElement;
    const frame = window.requestAnimationFrame(() => {
      root.dataset.appFontScaleTransition = "true";
    });
    return () => {
      window.cancelAnimationFrame(frame);
      delete root.dataset.appFontScaleTransition;
    };
  }, []);

  useEffect(() => {
    if (useDesktopFrame) document.documentElement.dataset.windowFrame = "desktop";
    else delete document.documentElement.dataset.windowFrame;
  }, [useDesktopFrame]);

  // Without a compositor (Astra Linux's Fly by default) the window cannot be
  // transparent: it is drawn square and opaque then, with no dark corners,
  // and rounds again as soon as a compositor is switched on.
  useEffect(() => {
    if (browserPreview) return;
    const root = document.documentElement;
    const apply = (composited: boolean) => {
      if (composited) delete root.dataset.windowComposited;
      else root.dataset.windowComposited = "false";
    };
    void invoke<boolean>("window_composited").then(apply).catch(() => undefined);
    const unlisten = listen<boolean>("window-composited-changed", (event) => apply(event.payload));
    return () => {
      void unlisten.then((stop) => stop());
    };
  }, []);

  useEffect(() => {
    if (browserPreview) return;
    void initializeDiagnostics()
      .then(() => recordDiagnosticEvent("App", "Desktop user interface initialized"))
      .catch(() => {});
    const onOnline = () => recordDiagnosticEvent("Network", "Operating system reports network online");
    const onOffline = () => recordDiagnosticEvent("Network", "Operating system reports network offline", "W");
    const onVisibility = () => recordDiagnosticEvent(
      "App",
      `User interface visibility changed to ${document.visibilityState}`,
      "D",
    );
    const onUnhandledError = (event: ErrorEvent) => recordDiagnosticEvent(
      "App-Error",
      `Unhandled user interface error: ${event.message || "unknown error"}`,
      "E",
    );
    const onUnhandledRejection = (event: PromiseRejectionEvent) => recordDiagnosticEvent(
      "App-Error",
      `Unhandled asynchronous error: ${String(event.reason)}`,
      "E",
    );
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("error", onUnhandledError);
    window.addEventListener("unhandledrejection", onUnhandledRejection);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("error", onUnhandledError);
      window.removeEventListener("unhandledrejection", onUnhandledRejection);
    };
  }, [browserPreview]);

  useEffect(() => {
    if (browserPreview) return;
    let cancelled = false;
    let unlisten: (() => void) | undefined;

    void listenForAutostartConnect(() => {
      if (!cancelled) setAutostartConnectRequested(true);
    })
      .then((stopListening) => {
        if (cancelled) stopListening();
        else unlisten = stopListening;
      })
      .catch((error) => console.error("Could not listen for autostart requests", error));

    void launchedFromAutostart()
      .then((launched) => {
        if (
          !cancelled &&
          launched &&
          !initialAutostartRequestQueuedRef.current
        ) {
          initialAutostartRequestQueuedRef.current = true;
          setAutostartConnectRequested(true);
        }
      })
      .catch((error) => console.error("Could not read launch context", error));

    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [browserPreview]);

  // «Открыть тарифы» in an announcement: Home opens its plans sheet.
  const [openPlansRequested, setOpenPlansRequested] = useState(false);
  const navigate = useCallback((to: Screen, dir: Direction) => {
    // A tap during a crossfade is not lost (as on the phone); only a window
    // morph is waited for.
    if (animating && document.documentElement.dataset.windowMorph) return;
    // Already there (a second Back during the fade): nothing to do, and two
    // layers of one screen would share a key.
    if (to === currentScreen) return;
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    // Going to or from the landscape sign-in window: fade the current screen
    // out first and only then switch, so the next screen never flashes at the
    // old window size. The resize effect reveals it after the window changed.
    if (!browserPreview && (to === "pairing") !== wideApplied) {
      document.documentElement.dataset.windowMorph = "1";
      setAnimating(true);
      timeoutRef.current = window.setTimeout(() => {
        setPrevScreen(null);
        setDirection("none");
        setCurrentScreen(to);
        setAnimating(false);
      }, WINDOW_MORPH_FADE_MS);
      return;
    }
    setPrevScreen(currentScreen);
    setDirection(dir);
    setCurrentScreen(to);
    setAnimating(true);
    timeoutRef.current = window.setTimeout(() => {
      setPrevScreen(null);
      setDirection("none");
      setAnimating(false);
    }, DURATION);
  }, [currentScreen, animating, browserPreview, wideApplied]);

  useEffect(() => {
    return () => { if (timeoutRef.current) clearTimeout(timeoutRef.current); };
  }, []);

  useEffect(() => {
    selectedServerRef.current = selectedServer;
  }, [selectedServer]);

  useEffect(() => {
    automaticServerSelectionRef.current = automaticServerSelection;
  }, [automaticServerSelection]);

  useEffect(() => {
    return subscribeServerSelection(() => {
      const loadedServer = loadLastServer();
      const automatic = loadAutomaticServerSelection();
      selectedServerRef.current = loadedServer;
      automaticServerSelectionRef.current = automatic;
      setSelectedServer(loadedServer);
      setAutomaticServerSelection(automatic);
    });
  }, []);

  const goForward = (to: Screen) => navigate(to, "forward");
  const goBack = (to: Screen) => navigate(to, "backward");

  // Force-reset to pairing screen — bypasses animating guard and closures.
  const forceGoToPairing = useCallback(() => {
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    const show = () => {
      setPrevScreen(null);
      setDirection("none");
      setAnimating(false);
      setCurrentScreen("pairing");
    };
    if (browserPreview || wideApplied) {
      show();
      return;
    }
    // Same fade-out first as navigate() before the window turns landscape.
    document.documentElement.dataset.windowMorph = "1";
    setAnimating(true);
    timeoutRef.current = window.setTimeout(show, WINDOW_MORPH_FADE_MS);
  }, [browserPreview, wideApplied]);

  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;

  const handleSplashDone = useCallback(() => {
    if (isPaired()) {
      markOnboardingSeen();
      navigateRef.current("home", "none");
    } else {
      navigateRef.current(hasSeenOnboarding() ? "pairing" : "onboarding", "none");
    }
  }, []);

  const handleOnboardingComplete = useCallback(() => {
    markOnboardingSeen();
    navigateRef.current("pairing", "forward");
  }, []);

  const handlePaired = useCallback(() => {
    markOnboardingSeen();
    navigateRef.current("home", "forward");
    startDeviceLinkPolling();
  }, []);

  // Reactive navigation: observe session and auto-navigate to pairing
  // when the linked device-session is removed remotely, mirroring TV's
  // LaunchedEffect(authState) pattern.
  const session = useSession();
  const wasAuthenticatedRef = useRef(isPaired());

  useEffect(() => {
    const paired = session.isLinked;
    if (paired) {
      wasAuthenticatedRef.current = true;
    } else if (wasAuthenticatedRef.current) {
      wasAuthenticatedRef.current = false;
      forceGoToPairing();
    }
  }, [session.isLinked, forceGoToPairing]);

  useEffect(() => {
    if (!session.isLinked) {
      selectedServerRef.current = null;
      automaticServerSelectionRef.current = true;
      setSelectedServer(null);
      setAutomaticServerSelection(true);
      clearLastServer();
      return;
    }
    const loadedServer = loadLastServer();
    const automatic = loadAutomaticServerSelection();
    selectedServerRef.current = loadedServer;
    automaticServerSelectionRef.current = automatic;
    setSelectedServer(loadedServer);
    setAutomaticServerSelection(automatic);
  }, [session.isLinked, session.shortUuid]);

  useEffect(() => {
    if (!session.isLinked || !automaticServerSelection || selectedServer) return;
    const servers = getCachedVpnServers().filter(isAvailableVpnServer);
    if (servers.length === 0) return;
    let cancelled = false;
    void selectBestVpnServer(servers).then((best) => {
      if (cancelled || !best) return;
      const fresh = findSameServer(best, getCachedVpnServers().filter(isAvailableVpnServer));
      if (!fresh || !automaticServerSelectionRef.current) return;
      const resolved = toSelectedServer(fresh);
      selectedServerRef.current = resolved;
      setSelectedServer(resolved);
      saveLastServer(resolved);
    });
    return () => {
      cancelled = true;
    };
  }, [session.isLinked, session.shortUuid, automaticServerSelection, selectedServer]);

  // Subscription links can rotate UUID / Reality / transport parameters while
  // keeping the same visible server address. Keep the persisted selection and
  // any active tunnel on the fresh config instead of waiting for app data to
  // be cleared.
  useEffect(() => {
    let generation = 0;
    return subscribeVpnServers(() => {
      const currentGeneration = ++generation;
      const current = selectedServerRef.current;
      const servers = getCachedVpnServers().filter(isAvailableVpnServer);
      const automatic = automaticServerSelectionRef.current;
      if (servers.length === 0) {
        selectedServerRef.current = null;
        setSelectedServer(null);
        clearSelectedServer();
        const runtime = getVpnRuntime();
        if (runtime.connected || runtime.connecting) {
          void disconnectVpn().catch((error) => {
            console.error("Could not stop VPN after server access was revoked", error);
          });
        }
        return;
      }
      const matching = findSameServer(current, servers);

      const applyFreshServer = (fresh: VpnServer) => {
        if (currentGeneration !== generation) return;
        const previous = selectedServerRef.current;
        const resolved = toSelectedServer(fresh);
        const vpnConfigChanged = !hasSameVpnConfig(previous, resolved);
        const displayChanged =
          previous?.name !== resolved.name ||
          previous?.country !== resolved.country;
        if (!vpnConfigChanged && !displayChanged) return;

        selectedServerRef.current = resolved;
        setSelectedServer(resolved);
        saveLastServer(resolved);

        // Background subscription refreshes can rotate links or fill metadata
        // while the user is only opening Settings/Subscription. Do not restart
        // a live tunnel from this passive event: explicit server selection and
        // manual connect still refresh the config before starting, and the
        // health-recovery path refreshes before reconnecting after a real
        // failure.
      };

      if (matching) {
        applyFreshServer(matching);
        return;
      }
      if (!automatic) {
        selectedServerRef.current = null;
        setSelectedServer(null);
        clearSelectedServer();
        return;
      }
      void selectBestVpnServer(servers).then((best) => {
        if (!best || !automaticServerSelectionRef.current) return;
        const latestSelection = selectedServerRef.current;
        const selectionUnchanged = current
          ? Boolean(latestSelection && isSameServerSelection(latestSelection, current))
          : latestSelection === null;
        if (!selectionUnchanged) return;
        const fresh = findSameServer(best, getCachedVpnServers().filter(isAvailableVpnServer));
        if (fresh) applyFreshServer(fresh);
      });
    });
  }, []);

  // Start device-link polling only after the startup update gate has finished.
  useEffect(() => {
    if (!browserPreview && startupComplete && isPaired()) {
      startDeviceLinkPolling();
    }
    return () => stopDeviceLinkPolling();
  }, [browserPreview, startupComplete]);

  // The app scale owns the physical pixel size of the native window. Using a
  // PhysicalSize here is intentional: LogicalSize is multiplied by Windows /
  // Linux display scaling, so the same in-app coefficient otherwise produces
  // different windows at 100%, 133%, 150%, etc. CSS receives the corresponding
  // logical viewport and compensates for the native DPI below.
  // The splash already opens landscape when it will hand over to sign-in
  // (stored session not linked, onboarding seen), so the window does not
  // flip from portrait to landscape right after the startup animation.
  const [splashLeadsToPairing] = useState(() => !isPaired() && hasSeenOnboarding());
  const wantWideWindow =
    currentScreen === "pairing" || (currentScreen === "splash" && splashLeadsToPairing);
  // Bumped to redo the portrait/landscape switch after the window comes back
  // from the tray (see the visibility effect below the resize effect).
  const [windowShapeRetry, setWindowShapeRetry] = useState(0);
  // The window's contents stay transparent until the first resize, which is
  // applied instantly, so the app appears already in its final shape.
  const startupResizeRef = useRef(true);
  useEffect(() => {
    const MONITOR_WIDTH_MARGIN = 32;
    const MONITOR_HEIGHT_MARGIN = 80;
    const generation = ++interfaceScaleResizeGenerationRef.current;
    let designWidth = wantWideWindow ? DESIGN_WIDE_WINDOW_WIDTH : DESIGN_WINDOW_WIDTH;
    let designOuterHeight = wantWideWindow ? DESIGN_WIDE_WINDOW_OUTER_HEIGHT : DESIGN_WINDOW_OUTER_HEIGHT;

    const applyFrameLayoutForSize = (rawWidth: number, rawHeight: number) => {
      const viewportW = Math.max(1, rawWidth);
      const viewportH = Math.max(1, rawHeight);
      const wScale = viewportW / designWidth;
      // The viewport spans the whole frame, titlebar included, so it is the
      // outer design height that the vertical fit has to be measured against.
      const hScale = viewportH / designOuterHeight;
      // Do not clamp this value to the app's 0.7..1.3 range. On a 200% system
      // scale, for example, a physical 1.0 app window has half as many CSS
      // pixels and therefore needs a 0.45 render scale. Clamping it would make
      // the content overflow even though the native window is the right size.
      const renderScale = Math.max(0.05, Math.min(wScale, hScale));
      document.documentElement.style.setProperty("--app-scale", String(renderScale));
      document.documentElement.style.setProperty("--app-frame-width", `${viewportW / renderScale}px`);
      document.documentElement.style.setProperty("--app-frame-height", `${viewportH / renderScale}px`);
    };

    const applyFrameLayoutForPhysicalSize = (
      physicalWidth: number,
      physicalHeight: number,
      nativeScaleFactor: number,
    ) => {
      const factor = Number.isFinite(nativeScaleFactor) && nativeScaleFactor > 0
        ? nativeScaleFactor
        : Math.max(1, window.devicePixelRatio || 1);
      applyFrameLayoutForSize(physicalWidth / factor, physicalHeight / factor);
    };

    const applyFrameLayout = () => {
      applyFrameLayoutForSize(window.innerWidth, window.innerHeight);
    };

    let unlistenResize: (() => void) | undefined;
    let unlistenScale: (() => void) | undefined;
    let layoutAnimationFrame: number | null = null;
    let cancelled = false;

    // Native resize events can arrive in bursts. Updating the CSS frame more
    // than once per paint produced visible micro-jumps, especially on
    // WebKitGTK, so coalesce every burst into a single animation frame.
    const scheduleFrameLayout = () => {
      if (cancelled || layoutAnimationFrame !== null) return;
      layoutAnimationFrame = requestAnimationFrame(() => {
        layoutAnimationFrame = null;
        if (!cancelled) applyFrameLayout();
      });
    };

    if (browserPreview) {
      markMainWindowPresented();
      delete document.documentElement.dataset.windowMorph;
      setWideApplied(wantWideWindow);
      scheduleFrameLayout();
      window.addEventListener("resize", scheduleFrameLayout);
      return () => {
        cancelled = true;
        window.removeEventListener("resize", scheduleFrameLayout);
        if (layoutAnimationFrame !== null) cancelAnimationFrame(layoutAnimationFrame);
      };
    }

    (async () => {
      const win = getCurrentWindow();
      let appliedScale = interfaceScaleRequest.value;

      // Subscribe before the first native resize so the transformed CSS frame
      // follows every intermediate window size instead of catching up only at
      // the end (which looked like a flash on WebView2 / WebKitGTK).
      try {
        const handle = await win.onResized(scheduleFrameLayout);
        if (cancelled) handle();
        else unlistenResize = handle;
      } catch {
        // We also schedule the layout after every animation step.
      }
      if (cancelled || generation !== interfaceScaleResizeGenerationRef.current) return;

      try {
        const mon = (await currentMonitor()) ?? (await primaryMonitor());
        if (mon) {
          // Compare logical with logical: the window target below is logical
          // too, so a physical work area would reject valid scales on HiDPI.
          const workArea = mon.workArea.size.toLogical(mon.scaleFactor);
          const fitFor = (width: number, outerHeight: number) => Math.min(
            (workArea.width - MONITOR_WIDTH_MARGIN) / width,
            (workArea.height - MONITOR_HEIGHT_MARGIN) / outerHeight,
          ) / WINDOW_SCALE_BASE;
          // A landscape sign-in window that would have to shrink below the
          // smallest scale does not fit this monitor: stay portrait instead.
          if (wantWideWindow && fitFor(designWidth, designOuterHeight) < INTERFACE_SCALE_MIN) {
            designWidth = DESIGN_WINDOW_WIDTH;
            designOuterHeight = DESIGN_WINDOW_OUTER_HEIGHT;
          }
          appliedScale = Math.min(appliedScale, fitFor(designWidth, designOuterHeight));
        }
      } catch {
        // Monitor discovery can fail on headless / unusual setups. The saved
        // scale is still safe because Tauri enforces the configured bounds.
      }

      appliedScale = Math.min(
        INTERFACE_SCALE_MAX,
        Math.max(INTERFACE_SCALE_MIN, appliedScale),
      );
      if (cancelled || generation !== interfaceScaleResizeGenerationRef.current) return;

      const windowScale = interfaceScaleToWindowScale(appliedScale);
      // The window is sized in logical pixels so it follows the desktop's
      // display scaling: on a 200% desktop the same app scale has to cover
      // twice as many physical pixels, otherwise the window looks half-size.
      // setSize() is still called with a PhysicalSize derived from the live
      // scale factor — that keeps every animation step exact and lets us
      // reassert the size when the factor changes mid-flight.
      const logicalWidth = designWidth * windowScale;
      const logicalHeight = designOuterHeight * windowScale;
      const wide = designWidth === DESIGN_WIDE_WINDOW_WIDTH;
      let activeNativeScaleFactor = await win.scaleFactor().catch(
        () => Math.max(1, window.devicePixelRatio || 1),
      );
      const physicalTargetFor = (factor: number) => ({
        width: Math.round(logicalWidth * factor),
        height: Math.round(logicalHeight * factor),
      });
      let { width: targetWidth, height: targetHeight } =
        physicalTargetFor(activeNativeScaleFactor);
      const startSize = await win.innerSize().catch(() => new PhysicalSize(
        Math.round(window.innerWidth * activeNativeScaleFactor),
        Math.round(window.innerHeight * activeNativeScaleFactor),
      ));
      const startWidth = Math.max(1, startSize.width);
      const startHeight = Math.max(1, startSize.height);
      // Switching between portrait and landscape keeps the window centred on
      // the same spot instead of growing from its top-left corner.
      const layoutChanged = Math.abs(startWidth - targetWidth) > startWidth * 0.25;
      const startPosition = layoutChanged
        ? await win.outerPosition().catch(() => null)
        : null;
      const anchorX = startPosition ? startPosition.x + startWidth / 2 : 0;
      const anchorY = startPosition ? startPosition.y + startHeight / 2 : 0;

      try {
        const handle = await win.onScaleChanged(({ payload }) => {
          activeNativeScaleFactor = payload.scaleFactor;
          if (cancelled || generation !== interfaceScaleResizeGenerationRef.current) return;
          // A new monitor means the same logical window needs a different
          // physical size. Recompute the target instead of re-sending the old
          // pixel count, which would shrink or blow up the window.
          ({ width: targetWidth, height: targetHeight } =
            physicalTargetFor(activeNativeScaleFactor));
          applyFrameLayoutForPhysicalSize(targetWidth, targetHeight, activeNativeScaleFactor);
          const target = new PhysicalSize(targetWidth, targetHeight);
          // On Linux the window is held at its size by equal minimum and
          // maximum sizes; move both with it or the new size is clamped.
          const linux = navigator.userAgent.toLowerCase().includes("linux");
          void (async () => {
            if (linux) {
              await win.setMinSize(null).catch(() => {});
              await win.setMaxSize(null).catch(() => {});
            }
            await win.setSize(target).catch(() => {});
            if (linux) {
              await win.setMinSize(target).catch(() => {});
              await win.setMaxSize(target).catch(() => {});
            }
          })().then(scheduleFrameLayout, scheduleFrameLayout);
        });
        if (cancelled) handle();
        else unlistenScale = handle;
      } catch {
        // The resize still lands on the right size on platforms without
        // scale-change events; only mid-flight DPI switches go unnoticed.
      }
      if (cancelled || generation !== interfaceScaleResizeGenerationRef.current) return;

      const resizeDistance = Math.max(
        Math.abs(targetWidth - startWidth),
        Math.abs(targetHeight - startHeight),
      );
      // A button changes one 0.1 step and already felt smooth at 320 ms. A
      // slider can cross several steps at once, so scale the duration with the
      // travelled distance instead of squeezing a full-range resize into
      // roughly the same time as one button press.
      const startupResize = startupResizeRef.current;
      startupResizeRef.current = false;
      const durationMs = startupResize
        ? 0
        : Math.min(1_050, Math.max(320, resizeDistance * 3.6));
      // Portrait <-> landscape and interface scale changes: fade the screen
      // out first, change the window over an empty frame with the loader
      // (background and titlebar stay), then fade the screen back in already
      // laid out for the new size. For a layout change navigate() normally
      // has faded the screen out already.
      const morph = !startupResize && (layoutChanged || resizeDistance > 1);
      if (morph && document.documentElement.dataset.windowMorph !== "1") {
        document.documentElement.dataset.windowMorph = "1";
        await new Promise<void>((resolve) => window.setTimeout(resolve, WINDOW_MORPH_FADE_MS));
        if (cancelled || generation !== interfaceScaleResizeGenerationRef.current) return;
      }
      setWideApplied(wide);

      const startedAt = performance.now();
      let lastWidth = Math.round(startWidth);
      let lastHeight = Math.round(startHeight);
      // A fixed-size window on Linux gets new size hints from GTK at every
      // step, and window managers such as Astra Linux's Fly answered a run of
      // them by snapping the window to another size mid-animation. Resizable
      // while it changes, fixed again once it has its size.
      const unlockForResize = navigator.userAgent.toLowerCase().includes("linux") && resizeDistance > 1;
      if (unlockForResize) {
        await win.setResizable(true).catch(() => {});
        // Drop the previous shape's fixed size (see below) before moving.
        await win.setMinSize(null).catch(() => {});
        await win.setMaxSize(null).catch(() => {});
      }

      while (!cancelled && generation === interfaceScaleResizeGenerationRef.current) {
        const progress = resizeDistance <= 1 || durationMs === 0
          ? 1
          : Math.min(1, (performance.now() - startedAt) / durationMs);
        const eased = progress < 0.5
          ? 4 * progress * progress * progress
          : 1 - Math.pow(-2 * progress + 2, 3) / 2;
        const width = Math.round(startWidth + (targetWidth - startWidth) * eased);
        const height = Math.round(startHeight + (targetHeight - startHeight) * eased);

        if (width !== lastWidth || height !== lastHeight || progress >= 1) {
          // Prepare the CSS frame for the exact native size before yielding to
          // Tauri. Both changes are then painted together; waiting for the
          // delayed webview resize event made the interface visibly chase the
          // outer window by one or two frames.
          applyFrameLayoutForPhysicalSize(width, height, activeNativeScaleFactor);
          try {
            await win.setSize(new PhysicalSize(width, height));
            if (startPosition) {
              await win.setPosition(new PhysicalPosition(
                Math.round(anchorX - width / 2),
                Math.max(0, Math.round(anchorY - height / 2)),
              )).catch(() => {});
            }
            lastWidth = width;
            lastHeight = height;
          } catch {
            // Keep the current native size and derive the frame scale from it.
            applyFrameLayout();
            break;
          }
        }
        if (cancelled || generation !== interfaceScaleResizeGenerationRef.current) return;
        scheduleFrameLayout();
        if (progress >= 1) break;
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      }
      if (unlockForResize) {
        // Fixed by equal minimum and maximum sizes, not by setResizable(false):
        // GTK sizes a non-resizable window to at least its first size, so
        // locking it again put the landscape sign-in window back to the
        // portrait height (864x734 instead of 864x518) with empty bands above
        // and below the content.
        const fixed = new PhysicalSize(lastWidth, lastHeight);
        await win.setMinSize(fixed).catch(() => {});
        await win.setMaxSize(fixed).catch(() => {});
      }
      if (cancelled || generation !== interfaceScaleResizeGenerationRef.current) return;

      if (interfaceScaleRequest.centerAfterResize) {
        try {
          await win.center();
        } catch {
          // Resizing still succeeded; centring is a non-critical refinement.
        }
      }
      if (cancelled || generation !== interfaceScaleResizeGenerationRef.current) return;

      if (startupResize) {
        applyFrameLayout();
        markMainWindowPresented();
      }
      // Every run that finishes reveals the screen, including one that took
      // over from a morph cancelled half-way.
      delete document.documentElement.dataset.windowMorph;

      scheduleFrameLayout();
      // Fire a second pass on the next frame: setSize() resolves before
      // the webview has finished reflowing, so window.innerHeight isn't
      // yet the new value and our first scale computation would lag by
      // one paint.
      requestAnimationFrame(() => {
        if (cancelled) return;
        scheduleFrameLayout();
        requestAnimationFrame(() => {
          if (cancelled) return;
          void invoke("record_window_metrics", {
            requestedScale: interfaceScaleRequest.value,
            appliedScale,
            cssWidth: window.innerWidth,
            cssHeight: window.innerHeight,
            devicePixelRatio: window.devicePixelRatio || 1,
          }).catch(() => {});
        });
      });
    })();

    return () => {
      cancelled = true;
      unlistenResize?.();
      unlistenScale?.();
      if (layoutAnimationFrame !== null) cancelAnimationFrame(layoutAnimationFrame);
    };
  }, [browserPreview, interfaceScaleRequest, wantWideWindow, windowShapeRetry]);

  // The session can end while the window is hidden in the tray: the device
  // link poll runs in the background. A hidden webview pauses animation
  // frames and the native resize may not apply, so the switch to the
  // landscape sign-in window started then never landed - the QR screen came
  // back in a portrait window. Redo it once the window is visible again.
  useEffect(() => {
    if (browserPreview) return;
    const recheck = () => {
      if (document.visibilityState === "hidden") return;
      const landscapeNow = window.innerWidth > window.innerHeight;
      if (landscapeNow !== wantWideWindow) setWindowShapeRetry((n) => n + 1);
    };
    document.addEventListener("visibilitychange", recheck);
    let unlistenFocus: (() => void) | undefined;
    let disposed = false;
    getCurrentWindow()
      .onFocusChanged(({ payload: focused }) => {
        if (focused) recheck();
      })
      .then((handle) => {
        if (disposed) handle();
        else unlistenFocus = handle;
      })
      .catch(() => {});
    return () => {
      disposed = true;
      document.removeEventListener("visibilitychange", recheck);
      unlistenFocus?.();
    };
  }, [browserPreview, wantWideWindow]);

  const renderScreen = (screen: Screen) => {
    switch (screen) {
      case "splash":
        return <SplashScreen onDone={handleSplashDone} browserPreview={browserPreview} wide={wideApplied} />;
      case "onboarding":
        return <OnboardingScreen onContinue={handleOnboardingComplete} />;
      case "pairing":
        return <PairingScreen onPaired={handlePaired} wide={wideApplied} />;
      case "home":
        return (
          <HomeScreen
            onLogout={() => goBack("pairing")}
            onSettings={() => {
              setSettingsSection("main");
              goForward("settings");
            }}
            onNotifications={() => goForward("notifications")}
            openPlansRequested={openPlansRequested}
            onOpenPlansHandled={() => setOpenPlansRequested(false)}
            onServers={() => goForward("servers")}
            onStats={() => goForward("stats")}
            onSpeedTest={() => goForward("speedtest")}
            selectedServer={selectedServer}
            automaticServerSelection={automaticServerSelection}
            autostartConnectRequested={autostartConnectRequested}
            onAutostartConnectHandled={() => setAutostartConnectRequested(false)}
            browserPreview={browserPreview}
            onServerChange={(server) => {
              selectedServerRef.current = server;
              setSelectedServer(server);
              saveLastServer(server);
            }}
          />
        );
      case "notifications":
        return (
          <NotificationsScreen
            onBack={() => goBack("home")}
            onOpenPlans={() => {
              setOpenPlansRequested(true);
              goBack("home");
            }}
          />
        );
      case "settings":
        return (
          <SettingsScreen
            onBack={() => goBack("home")}
            onLoggedOut={() => { stopDeviceLinkPolling(); forceGoToPairing(); }}
            onDevices={() => {
              setSettingsSection("advanced");
              goForward("devices");
            }}
            onRouting={() => {
              setSettingsSection("advanced");
              goForward("routing");
            }}
            onReferrals={() => {
              setSettingsSection("main");
              goForward("referrals");
            }}
            onPromocodes={() => {
              setSettingsSection("main");
              goForward("promocodes");
            }}
            onSettingsTransfer={() => {
              setSettingsSection("main");
              goForward("settings-transfer");
            }}
            interfaceScale={interfaceScaleRequest.value}
            onInterfaceScaleChange={requestInterfaceScale}
            fontScale={fontScale}
            onFontScaleChange={requestFontScale}
            boldText={boldText}
            onBoldTextChange={requestBoldText}
            outlinedText={outlinedText}
            onOutlinedTextChange={requestOutlinedText}
            onSectionChange={setSettingsSection}
            initialSection={
              browserPreview && ["main", "personalization", "displayScale", "serverListView", "advanced", "support", "about"].includes(
                new URLSearchParams(window.location.search).get("settingsSection") ?? "",
              )
                ? (new URLSearchParams(window.location.search).get("settingsSection") as
                    | "main"
                    | "personalization"
                    | "displayScale"
                    | "serverListView"
                    | "advanced"
                    | "support"
                    | "about")
                : settingsSection
            }
          />
        );
      case "devices":
        return (
          <DevicesScreen
            onBack={() => goBack("settings")}
            onOpenRouter={() => goForward("router")}
          />
        );
      case "router":
        return <RouterScreen onBack={() => goBack("devices")} />;
      case "routing":
        return <RoutingScreen onBack={() => goBack("settings")} />;
      case "referrals":
        return (
          <ReferralsScreen
            onBack={() => goBack("settings")}
            browserPreview={browserPreview}
          />
        );
      case "settings-transfer":
        return <SettingsTransferScreen onBack={() => goBack("settings")} />;
      case "promocodes":
        return (
          <PromocodesScreen
            onBack={() => goBack("settings")}
            browserPreview={browserPreview}
          />
        );
      case "servers":
        return (
          <ServersScreen
            onBack={() => goBack("home")}
            selectedServer={selectedServer}
            automaticServerSelection={automaticServerSelection}
            onSelect={(vpnServer) => {
              // Keep a second guard behind ServersScreen so a stale click
              // cannot persist or live-switch to a server that just went down.
              if (!isAvailableVpnServer(vpnServer)) return;
              const server = toSelectedServer(vpnServer);
              const prev = selectedServer;
              automaticServerSelectionRef.current = false;
              setAutomaticServerSelection(false);
              saveAutomaticServerSelection(false);
              selectedServerRef.current = server;
              setSelectedServer(server);
              saveLastServer(server);
              goBack("home");
              // Live-switch: if a session is already up (or in flight) and the
              // user picked a different server, reconnect to the new one. The
              // backend's start() tears down the previous session itself.
              const sameConfig = hasSameVpnConfig(prev, server);
              const runtime = getVpnRuntime();
              if (!sameConfig && (runtime.connected || runtime.connecting)) {
                void connectVpn(serverProfileConfig(server)).catch((e) => {
                  console.error("[VPN] live-switch failed:", e);
                  if (!prev || !getVpnRuntime().connected) return;
                  setSelectedServer((current) => {
                    if (!current || !isSameServerSelection(current, server)) return current;
                    selectedServerRef.current = prev;
                    saveLastServer(prev);
                    return prev;
                  });
                });
              }
            }}
            onAutomaticRefreshed={(vpnServer) => {
              // A full check finished while AUTO is on: keep its best server
              // for the next connection. No navigation and no reconnect, as on
              // the phone (persistBestStandardServer).
              if (!automaticServerSelectionRef.current || !isAvailableVpnServer(vpnServer)) return;
              const server = toSelectedServer(vpnServer);
              selectedServerRef.current = server;
              setSelectedServer(server);
              saveLastServer(server);
            }}
            onSelectAutomatic={(vpnServer) => {
              if (!isAvailableVpnServer(vpnServer)) return;
              const server = toSelectedServer(vpnServer);
              const prev = selectedServer;
              automaticServerSelectionRef.current = true;
              setAutomaticServerSelection(true);
              saveAutomaticServerSelection(true);
              selectedServerRef.current = server;
              setSelectedServer(server);
              saveLastServer(server);
              goBack("home");

              const sameConfig = hasSameVpnConfig(prev, server);
              const runtime = getVpnRuntime();
              if (!sameConfig && (runtime.connected || runtime.connecting)) {
                void connectVpn(serverProfileConfig(server)).catch((e) => {
                  console.error("[VPN] automatic live-switch failed:", e);
                  if (!prev || !getVpnRuntime().connected) return;
                  setSelectedServer((current) => {
                    if (!current || !isSameServerSelection(current, server)) return current;
                    selectedServerRef.current = prev;
                    saveLastServer(prev);
                    return prev;
                  });
                });
              }
            }}
          />
        );
      case "stats":
        return <StatsScreen onBack={() => goBack("home")} />;
      case "speedtest":
        return (
          <SpeedTestScreen
            onBack={() => {
              stopSpeedTestRun();
              goBack("home");
            }}
            onOpenHistory={() => goForward("speedtest-history")}
          />
        );
      case "speedtest-history":
        return <SpeedTestHistoryScreen onBack={() => goBack("speedtest")} />;
    }
  };

  const enterClass =
    direction === "forward"
      ? "screen-enter-from-right"
      : direction === "backward"
        ? "screen-enter-from-left"
        : "";

  const exitClass =
    direction === "forward"
      ? "screen-exit-to-left"
      : direction === "backward"
        ? "screen-exit-to-right"
        : "";

  return (
    <main className={`app ${useDesktopFrame ? "app--desktop-frame" : ""}`}>
      {useDesktopFrame && <DesktopTitleBar />}
      <div className="app__content">
      <AppErrorBoundary>
        {prevScreen && (
          <div key={prevScreen} className={`screen-layer ${exitClass}`}>
            {renderScreen(prevScreen)}
          </div>
        )}
        <div
          key={currentScreen}
          className={`screen-layer ${prevScreen ? enterClass : ""}`}
        >
          {renderScreen(currentScreen)}
        </div>
        {/* New Year: an achievement earned away from its own screen. */}
        <AchievementToast />
        <KeeneticOfferDialog
          active={!browserPreview && !updateRequired && currentScreen === "home" && !prevScreen}
          onOpen={() => goForward("router")}
        />
        {/* Overlay above every screen. We portal it onto a dedicated
            #overlay-root sibling of #root (declared in index.html) so it
            sits outside the .app container's overflow:hidden and the
            screen-transition transforms — both create new containing
            blocks that break position:fixed under WebKitGTK on Linux. */}
        {!browserPreview && !updateRequired && currentScreen !== "splash" && currentScreen !== "onboarding" && currentScreen !== "pairing" &&
          (() => {
            const target = document.getElementById("overlay-root") ?? document.body;
            return createPortal(
              <div className="update-banner-overlay">
                <UpdateBanner />
              </div>,
              target,
            );
          })()}
      </AppErrorBoundary>
      </div>
    </main>
  );
}
