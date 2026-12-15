import { serverDisplayName } from "../components/serverDisplay";

export interface ServerSelectionIdentity {
  id?: string;
  name: string;
  country?: string | null;
  address: string;
  port: number;
  sni?: string | null;
  protocol?: string | null;
}

export interface ServerVpnConfigIdentity {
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

/** Full identity of a server profile. Ids built from address:port:sni can
 *  repeat: different servers may share one endpoint, and one endpoint can
 *  carry several transports. */
export function serverProfileKey(server: {
  address: string;
  port: number;
  uuid: string;
  sni?: string | null;
  public_key?: string | null;
  short_id?: string | null;
  network?: string | null;
  path?: string | null;
  mode?: string | null;
  host?: string | null;
  service_name?: string | null;
  protocol?: string | null;
}): string {
  return [
    server.address, server.port, server.uuid, server.sni ?? "", server.public_key ?? "",
    server.short_id ?? "", server.network ?? "", server.path ?? "", server.mode ?? "",
    server.host ?? "", server.service_name ?? "", serverProtocol(server),
  ].join("|");
}

export function stableServerId(
  server: Pick<ServerSelectionIdentity, "address" | "port" | "sni" | "protocol">,
): string {
  // Hysteria2 often shares host:port with a VLESS inbound (UDP vs TCP 443);
  // the prefix keeps them apart and leaves existing VLESS ids unchanged.
  const prefix = serverProtocol(server) === PROTOCOL_HYSTERIA2 ? "hy2:" : "";
  return `${prefix}${server.address}:${server.port}:${server.sni ?? ""}`;
}

/**
 * Xray's vlessRoute: the 7th and 8th bytes of a VLESS UUID (its third group,
 * `xxxxxxxx-xxxx-XXXX-…`), told apart by the server's routing. "" for
 * Hysteria2 and malformed UUIDs.
 */
export function vlessRouteId(server: { uuid?: string | null; protocol?: string | null }): string {
  if (serverProtocol(server) !== PROTOCOL_VLESS) return "";
  const group = (server.uuid ?? "").trim().split("-")[2] ?? "";
  return /^[0-9a-fA-F]{4}$/.test(group) ? String(Number.parseInt(group, 16)) : "";
}

function normalizedServerName(name: string): string {
  return name.trim().replace(/\s+/g, " ");
}

/**
 * Gives every server of a list its own id: `address:port:SNI` (as before),
 * then the vlessRoute and the name, so servers sharing an endpoint are told
 * apart; complete duplicates get "~2", "~3"… in list order.
 */
export function assignServerIds<T extends { id?: string; name: string; address: string; port: number; sni?: string | null; protocol?: string | null; uuid?: string | null }>(
  servers: T[],
): T[] {
  const seen = new Map<string, number>();
  return servers.map((server) => {
    const base = `${stableServerId(server)}:${vlessRouteId(server)}:${normalizedServerName(server.name)}`;
    const count = (seen.get(base) ?? 0) + 1;
    seen.set(base, count);
    return { ...server, id: count === 1 ? base : `${base}~${count}` };
  });
}

/** The endpoint part (`address:port:SNI`, as ids were before) of an id. */
function endpointOfId(id: string | undefined, endpoints: ReadonlySet<string>): string | null {
  if (!id) return null;
  if (endpoints.has(id)) return id;
  for (const endpoint of endpoints) if (id.startsWith(`${endpoint}:`)) return endpoint;
  return null;
}

export const PROTOCOL_VLESS = "vless";
export const PROTOCOL_HYSTERIA2 = "hysteria2";

/** Profiles cached before Hysteria2 support carry no protocol: VLESS. */
export function serverProtocol(server: { protocol?: string | null }): string {
  return server.protocol === PROTOCOL_HYSTERIA2 ? PROTOCOL_HYSTERIA2 : PROTOCOL_VLESS;
}

export function serverSelectionKey(server: ServerSelectionIdentity): string {
  return serverDisplayName(server.name, server.country)
    .trim()
    .replace(/\s+/g, " ")
    .toLocaleLowerCase("en-US");
}

export function isSameServerSelection(
  a: ServerSelectionIdentity | null | undefined,
  b: ServerSelectionIdentity | null | undefined,
): boolean {
  if (!a || !b) return false;
  if (a.id && a.id === b.id) return true;
  // The same name: the same server (its host may have rotated). Only the
  // same endpoint is not enough: different servers can share one.
  const aKey = serverSelectionKey(a);
  const bKey = serverSelectionKey(b);
  if (aKey && aKey === bKey) return true;
  // Neither has a name to go by: the endpoint is all there is.
  return !aKey && !bKey && stableServerId(a) === stableServerId(b);
}

/**
 * The entry of a fresh server list that is the user's selection. The
 * subscription can hand out another host/SNI for the same server on every
 * request, and different servers can share one endpoint (address:port:SNI),
 * so a plain `.find(isSameServerSelection)` could take a neighbour that
 * merely shares the endpoint, or miss the server after a host change.
 * Preference: same name and endpoint, then the same name (host rotated),
 * then the same endpoint (server renamed).
 */
export function findSameServer<T extends ServerSelectionIdentity>(
  selection: ServerSelectionIdentity | null | undefined,
  candidates: readonly T[],
): T | null {
  if (!selection) return null;
  // The very entry (ids are unique in a list).
  if (selection.id) {
    const exact = candidates.find((candidate) => candidate.id === selection.id);
    if (exact) return exact;
  }
  const key = serverSelectionKey(selection);
  // An id saved before ids carried the route and the name is the endpoint
  // alone; a selection without an id has its own fields.
  const endpoints = new Set(candidates.map((candidate) => stableServerId(candidate)));
  const stable = endpointOfId(selection.id, endpoints) ?? stableServerId(selection);
  const sameName = (candidate: T) => Boolean(key) && serverSelectionKey(candidate) === key;
  const sameEndpoint = (candidate: T) => stableServerId(candidate) === stable;
  const only = (list: T[]) => (list.length === 1 ? list[0] : null);
  // Same name and endpoint; then the name alone (host rotated); then the
  // endpoint alone (server renamed), but only when no other server shares
  // it, so a neighbour on the same IP is never taken.
  return (
    candidates.find((candidate) => sameName(candidate) && sameEndpoint(candidate)) ??
    candidates.find(sameName) ??
    only(candidates.filter(sameEndpoint)) ??
    null
  );
}

/**
 * The server an id kept elsewhere (a router's slot, written by an older
 * version as `address:port:SNI`) stands for now, by that id and its name.
 */
export function resolveServerId<T extends ServerSelectionIdentity>(
  id: string,
  name: string,
  candidates: readonly T[],
): T | null {
  return findSameServer({ id, name, country: null, address: "", port: 0 }, candidates);
}

/**
 * Compares only fields that affect the XRay outbound. Display metadata can
 * change without requiring a tunnel restart.
 */
export function hasSameVpnConfig(
  a: ServerVpnConfigIdentity | null | undefined,
  b: ServerVpnConfigIdentity | null | undefined,
): boolean {
  if (!a || !b) return false;
  const value = (input: string | null | undefined) => input ?? "";
  return (
    a.address === b.address &&
    a.port === b.port &&
    a.uuid === b.uuid &&
    value(a.flow) === value(b.flow) &&
    value(a.security) === value(b.security) &&
    value(a.sni) === value(b.sni) &&
    value(a.fingerprint) === value(b.fingerprint) &&
    value(a.public_key) === value(b.public_key) &&
    value(a.short_id) === value(b.short_id) &&
    value(a.network) === value(b.network) &&
    value(a.path) === value(b.path) &&
    value(a.mode) === value(b.mode) &&
    value(a.spx) === value(b.spx) &&
    value(a.host) === value(b.host) &&
    value(a.alpn) === value(b.alpn) &&
    value(a.header_type) === value(b.header_type) &&
    value(a.service_name) === value(b.service_name) &&
    value(a.extra) === value(b.extra) &&
    serverProtocol(a) === serverProtocol(b) &&
    value(a.obfs_password) === value(b.obfs_password) &&
    value(a.pin_sha256) === value(b.pin_sha256) &&
    value(a.port_hopping) === value(b.port_hopping) &&
    value(a.ech_config_list) === value(b.ech_config_list) &&
    value(a.final_mask) === value(b.final_mask)
  );
}

/**
 * The list as shown. After the full check (`measured`): confirmed servers
 * first by their delay, failed ones last. Before it the panel's order stays,
 * but servers already known to be unavailable (a failed quick ping, or not
 * connectable at all) go to the bottom at once, as after the check, so the
 * dead ones are out of the way. A ping of 0 is "not measured yet": stays.
 */
export function sortServersForDisplay<T extends { ping: number }>(
  servers: readonly T[],
  measured: boolean,
  isAvailable: (server: T) => boolean,
): T[] {
  const down = (server: T) => !isAvailable(server) || server.ping < 0;
  if (!measured) return [...servers.filter((s) => !down(s)), ...servers.filter(down)];
  return servers
    .map((server, index) => ({ server, index }))
    .sort((a, b) => {
      const aOk = a.server.ping > 0;
      const bOk = b.server.ping > 0;
      if (aOk !== bOk) return aOk ? -1 : 1;
      if (aOk && a.server.ping !== b.server.ping) return a.server.ping - b.server.ping;
      return a.index - b.index;
    })
    .map(({ server }) => server);
}
