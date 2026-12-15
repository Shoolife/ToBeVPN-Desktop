// VPN engine bridge — calls Rust Tauri commands for xray-core + tun2socks.
import { invoke } from "@tauri-apps/api/core";
import { CONTROL_PLANE_BYPASS_HOSTS } from "../api/config";
import { loadRoutingServiceDomains } from "./routingDatabase";
import { serverProtocol } from "./serverSelection";
import { loadRoutingSettings, serviceRoutingLists, type RoutingMode } from "./routingSettings";

export interface ServerVpnConfig {
  /** The server as the user picked it, to recognise it again when the
   *  subscription hands out another host for it (the native side ignores it). */
  name?: string;
  country?: string | null;
  address: string;
  port: number;
  uuid: string;
  flow?: string;
  security?: string;
  sni?: string;
  fingerprint?: string;
  public_key?: string;
  short_id?: string;
  network?: string;
  path?: string;
  mode?: string;
  spx?: string;
  host?: string;
  alpn?: string;
  header_type?: string;
  service_name?: string;
  extra?: string;
  protocol?: string;
  obfs_password?: string;
  pin_sha256?: string;
  port_hopping?: string;
  ech_config_list?: string;
  final_mask?: string;
  bypass_hosts?: string[];
  routing_mode?: RoutingMode;
  select_all_services?: boolean;
  selected_service_domains?: string[];
  excluded_service_domains?: string[];
  direct_domains?: string[];
  proxy_domains?: string[];
}

/** Every profile field the native side needs to build the outbound. One
 *  place, so a new transport field cannot be forgotten at a call site. */
export interface ServerProfileFields {
  name?: string;
  country?: string | null;
  address: string;
  port: number;
  uuid: string;
  flow?: string | null;
  security?: string | null;
  sni?: string | null;
  fingerprint?: string | null;
  public_key?: string | null;
  short_id?: string | null;
  network?: string | null;
  path?: string | null;
  mode?: string | null;
  spx?: string | null;
  host?: string | null;
  alpn?: string | null;
  header_type?: string | null;
  service_name?: string | null;
  extra?: string | null;
  /** "vless" (default) or "hysteria2"; uuid is the Hysteria2 auth then. */
  protocol?: string | null;
  obfs_password?: string | null;
  pin_sha256?: string | null;
  port_hopping?: string | null;
  ech_config_list?: string | null;
  final_mask?: string | null;
}

export function serverProfileConfig(server: ServerProfileFields): ServerVpnConfig {
  return {
    ...(server.name ? { name: server.name, country: server.country ?? null } : {}),
    address: server.address,
    port: server.port,
    uuid: server.uuid,
    flow: server.flow ?? "",
    security: server.security ?? "",
    sni: server.sni ?? "",
    fingerprint: server.fingerprint ?? "",
    public_key: server.public_key ?? "",
    short_id: server.short_id ?? "",
    network: server.network ?? "",
    path: server.path ?? "",
    mode: server.mode ?? "",
    spx: server.spx ?? "",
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

export type VpnStatus = "Disconnected" | "Connecting" | "Connected" | "Disconnecting" | "Error";

export interface VpnState {
  status: VpnStatus;
  message?: string;
}

export interface TrafficStats {
  uplink: number;
  downlink: number;
}

export async function startVpn(server: ServerVpnConfig): Promise<void> {
  const routing = loadRoutingSettings();
  // "Selective" needs the service database to send the domains whose state
  // differs from their zone; without it the stored lists still work.
  const database = routing.mode === "selective"
    ? await loadRoutingServiceDomains().catch(() => null)
    : null;
  const services = serviceRoutingLists(routing, database);
  await invoke("start_vpn", {
    server: {
      ...server,
      bypass_hosts: CONTROL_PLANE_BYPASS_HOSTS,
      routing_mode: routing.mode,
      select_all_services: routing.selectAllServices,
      selected_service_domains: services.selected,
      excluded_service_domains: services.excluded,
      direct_domains: routing.directDomains,
      proxy_domains: routing.proxyDomains,
    },
  });
}

export async function stopVpn(): Promise<void> {
  await invoke("stop_vpn");
}

export async function getVpnState(): Promise<VpnState> {
  return await invoke<VpnState>("get_vpn_state");
}

export async function getTrafficStats(): Promise<TrafficStats> {
  return await invoke<TrafficStats>("get_traffic_stats");
}

export async function getXrayVersion(): Promise<string> {
  return await invoke<string>("get_xray_version");
}

export interface PingHostMapping {
  host: string;
  ip: string;
}

/**
 * Resolve each host to its first IPv4 address and — when a tunnel is up —
 * install per-IP bypass routes so the probe never re-enters the VPN. The
 * returned mapping must be used to pin `tcp_ping` to the exact IP a bypass
 * route was added for; calling `tcp_ping` with the hostname would trigger
 * a second `getaddrinfo` that could land on a different rotation and the
 * packet would slip back into the tunnel.
 */
export async function preparePingBypass(
  hosts: string[],
): Promise<Map<string, string>> {
  const uniqueHosts = Array.from(
    new Set(hosts.map((host) => host.trim()).filter(Boolean)),
  );
  if (uniqueHosts.length === 0) return new Map();
  const mapping = await invoke<PingHostMapping[]>("prepare_ping_bypass", {
    hosts: uniqueHosts,
  });
  const out = new Map<string, string>();
  for (const entry of mapping) {
    if (entry.host && entry.ip) out.set(entry.host, entry.ip);
  }
  return out;
}

/**
 * A network check into the diagnostic journal (net_diagnostics.rs): the
 * server's addresses by family and whether they answer, whether the internet
 * answers, the clock's offset, and on Windows antivirus, proxy and other VPN
 * adapters. Once in a few minutes at most; it never throws.
 */
let lastNetworkCheckAt = 0;
const NETWORK_CHECK_EVERY_MS = 3 * 60 * 1000;

export function runNetworkCheck(
  server: { address: string; port: number },
  reason: "tunnel_unhealthy" | "connect_failed",
  vpnActive: boolean,
): void {
  const now = Date.now();
  if (now - lastNetworkCheckAt < NETWORK_CHECK_EVERY_MS) return;
  lastNetworkCheckAt = now;
  void invoke("run_network_diagnostics", {
    address: server.address,
    port: server.port,
    reason,
    vpnActive,
  }).catch(() => undefined);
}
