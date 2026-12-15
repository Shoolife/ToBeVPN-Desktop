//! A network check written into the diagnostic journal when the tunnel does
//! not carry traffic or a connection fails: what support otherwise asks a user
//! to find out by hand with PowerShell (the server's addresses by family and
//! whether each answers on the server's port, whether the internet answers at
//! all, how far the computer's clock is off, and on Windows the antivirus,
//! system proxy and other VPN adapters that often break such connections).
//!
//! Privacy as the rest of the journal: no addresses or host names, only
//! counts and outcomes; the user's own address is never looked at.

use std::time::{Duration, Instant};

use tokio::net::TcpStream;
use tokio::time::timeout;

/// Each probe is cut short after this; the whole check stays within ~10 s.
const PROBE_TIMEOUT: Duration = Duration::from_millis(2500);
/// At most this many addresses of each family are tried.
const PER_FAMILY: usize = 2;

fn record(message: &str) {
    #[cfg(test)]
    eprintln!("Net-Check: {message}");
    crate::diagnostics::record_native("Net-Check", message);
}

async fn tcp(addr: std::net::SocketAddr) -> String {
    let started = Instant::now();
    match timeout(PROBE_TIMEOUT, TcpStream::connect(addr)).await {
        Err(_) => "timeout".into(),
        Ok(Ok(_)) => format!("ok({}ms)", started.elapsed().as_millis()),
        Ok(Err(error)) => match error.kind() {
            std::io::ErrorKind::ConnectionRefused => "refused".into(),
            std::io::ErrorKind::ConnectionReset => "reset".into(),
            _ if error.raw_os_error() == Some(10051) || error.raw_os_error() == Some(101) => {
                "unreachable".into()
            }
            _ => "fail".into(),
        },
    }
}

/// The server's addresses by family and whether each answers on its port.
async fn server(address: &str, port: u16) {
    let started = Instant::now();
    let resolved = match address.parse::<std::net::IpAddr>() {
        Ok(ip) => Ok(vec![std::net::SocketAddr::new(ip, port)]),
        Err(_) => timeout(PROBE_TIMEOUT, tokio::net::lookup_host((address, port)))
            .await
            .map_err(|_| "timeout".to_string())
            .and_then(|r| {
                r.map(|a| a.collect::<Vec<_>>())
                    .map_err(|_| "error".to_string())
            }),
    };
    let dns_ms = started.elapsed().as_millis();
    let addrs = match resolved {
        Ok(addrs) => addrs,
        Err(reason) => {
            record(&format!(
                "Server address lookup failed; reason={reason}, elapsed_ms={dns_ms}"
            ));
            return;
        }
    };
    let v4: Vec<_> = addrs
        .iter()
        .filter(|a| a.is_ipv4())
        .take(PER_FAMILY)
        .copied()
        .collect();
    let v6: Vec<_> = addrs
        .iter()
        .filter(|a| a.is_ipv6())
        .take(PER_FAMILY)
        .copied()
        .collect();
    let mut parts = Vec::new();
    for (family, list) in [("ipv4", &v4), ("ipv6", &v6)] {
        let mut results = Vec::new();
        for addr in list.iter() {
            results.push(tcp(*addr).await);
        }
        parts.push(format!("{family}={}[{}]", list.len(), results.join(",")));
    }
    // The tunnel always goes to an IPv4 address (the managers resolve one):
    // a failing IPv6 is noted for the picture, not as the cause.
    record(&format!(
        "Server reachability; dns_ms={dns_ms}, port={port}, {}, tunnel_uses=ipv4",
        parts.join(", ")
    ));
}

/// Whether the internet answers (well-known addresses, an HTTP 204 page),
/// and the clock's offset from the time that page's server reports.
async fn internet(vpn_active: bool) {
    let mut parts = Vec::new();
    for (name, ip) in [("1.1.1.1", [1, 1, 1, 1]), ("8.8.8.8", [8, 8, 8, 8])] {
        let addr = std::net::SocketAddr::from((ip, 443));
        parts.push(format!("tcp_{name}={}", tcp(addr).await));
    }
    let http = tokio::task::spawn_blocking(http_204)
        .await
        .unwrap_or_else(|_| ("fail".into(), None));
    parts.push(format!("http_204={}", http.0));
    if let Some(skew) = http.1 {
        parts.push(format!("clock_skew_s={skew:+}"));
    }
    // With the tunnel up these go through it (a TCP connect is then answered
    // at once by the local tun2socks, so only http_204 tells much); with it
    // down, straight out.
    record(&format!(
        "Internet; path={}, {}",
        if vpn_active { "tunnel" } else { "direct" },
        parts.join(", ")
    ));
}

/// GET of a "generate 204" page: its status and time, and the clock offset
/// (local minus the server's Date header, in seconds).
fn http_204() -> (String, Option<i64>) {
    if rustls::crypto::CryptoProvider::get_default().is_none() {
        let _ = rustls::crypto::ring::default_provider().install_default();
    }
    let client = match reqwest::blocking::Client::builder()
        .timeout(PROBE_TIMEOUT)
        .redirect(reqwest::redirect::Policy::none())
        .build()
    {
        Ok(client) => client,
        Err(_) => return ("fail".into(), None),
    };
    let started = Instant::now();
    match client.get("https://cp.cloudflare.com/generate_204").send() {
        Err(error) => (
            if error.is_timeout() {
                "timeout".into()
            } else {
                "fail".into()
            },
            None,
        ),
        Ok(response) => {
            let status = response.status().as_u16();
            let skew = response
                .headers()
                .get(reqwest::header::DATE)
                .and_then(|v| v.to_str().ok())
                .and_then(|v| chrono::DateTime::parse_from_rfc2822(v).ok())
                .map(|server| chrono::Utc::now().timestamp() - server.timestamp());
            (
                format!("{status}({}ms)", started.elapsed().as_millis()),
                skew,
            )
        }
    }
}

/// What on this computer often breaks such connections.
#[cfg(target_os = "windows")]
async fn system() {
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    // Antivirus products (their HTTPS scanning cuts REALITY/XHTTP), whether a
    // system proxy is on (not its address), other VPN/tunnel adapters.
    let script = r#"
$ErrorActionPreference='SilentlyContinue'
$av = (Get-CimInstance -Namespace root/SecurityCenter2 -ClassName AntiVirusProduct | ForEach-Object { $_.displayName }) -join '; '
$p = Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Internet Settings'
$proxy = if ($p.ProxyEnable -eq 1) { 'on' } elseif ($p.AutoConfigURL) { 'pac' } else { 'off' }
$vpn = (Get-NetAdapter | Where-Object { $_.InterfaceDescription -match 'TAP|WireGuard|Wintun|VPN|OpenVPN|Tunnel|TUN' -and $_.Name -notmatch 'ToBeVPN' } | ForEach-Object { $_.InterfaceDescription + '/' + $_.Status }) -join '; '
$sync = (w32tm /query /source 2>$null | Out-String).Trim()
"antivirus=[$av] system_proxy=$proxy other_vpn_adapters=[$vpn] time_source=[$sync]"
"#;
    let run = tokio::process::Command::new("powershell.exe")
        .args(["-NoProfile", "-NonInteractive", "-Command", script])
        .creation_flags(CREATE_NO_WINDOW)
        .output();
    match timeout(Duration::from_secs(6), run).await {
        Ok(Ok(output)) => {
            let text = String::from_utf8_lossy(&output.stdout);
            let line: String = text
                .trim()
                .chars()
                .filter(|c| !c.is_control())
                .take(400)
                .collect();
            record(&format!("System; {line}"));
        }
        _ => record("System; check timed out"),
    }
}

#[cfg(target_os = "linux")]
async fn system() {
    // A proxy in the environment (not its address), other tunnel interfaces.
    let proxy = [
        "https_proxy",
        "HTTPS_PROXY",
        "http_proxy",
        "HTTP_PROXY",
        "all_proxy",
        "ALL_PROXY",
    ]
    .iter()
    .any(|k| std::env::var_os(k).is_some_and(|v| !v.is_empty()));
    let mut tunnels: Vec<String> = std::fs::read_dir("/sys/class/net")
        .map(|dir| {
            dir.filter_map(|e| e.ok())
                .map(|e| e.file_name().to_string_lossy().into_owned())
                .filter(|n| {
                    n != "tobe0"
                        && [
                            "tun",
                            "tap",
                            "wg",
                            "ppp",
                            "utun",
                            "nordlynx",
                            "proton",
                            "tailscale",
                        ]
                        .iter()
                        .any(|p| n.starts_with(p))
                })
                .collect()
        })
        .unwrap_or_default();
    tunnels.sort();
    let synced = std::process::Command::new("timedatectl")
        .args(["show", "-p", "NTPSynchronized", "--value"])
        .output()
        .ok()
        .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
        .unwrap_or_default();
    record(&format!(
        "System; proxy_env={}, other_tunnels=[{}], ntp_synchronized={}",
        if proxy { "set" } else { "none" },
        tunnels.join(","),
        if synced.is_empty() {
            "unknown"
        } else {
            &synced
        }
    ));
}

#[cfg(not(any(target_os = "windows", target_os = "linux")))]
async fn system() {}

/// Runs the whole check and writes it into the journal; `reason` says why.
#[tauri::command(rename_all = "camelCase")]
pub async fn run_network_diagnostics(address: String, port: u16, reason: String, vpn_active: bool) {
    let started = Instant::now();
    let reason: String = reason
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '_')
        .take(40)
        .collect();
    record(&format!(
        "Network check started; reason={reason}, vpn_active={vpn_active}"
    ));
    tokio::join!(server(&address, port), internet(vpn_active), system());
    record(&format!(
        "Network check completed; elapsed_ms={}",
        started.elapsed().as_millis()
    ));
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Needs the network: `cargo test -- --ignored net_check` by hand.
    #[tokio::test]
    #[ignore]
    async fn net_check_runs_on_a_real_network() {
        let (status, skew) = tokio::task::spawn_blocking(http_204).await.unwrap();
        eprintln!("http_204={status} skew={skew:?}");
        eprintln!(
            "tcp 1.1.1.1 = {}",
            tcp(std::net::SocketAddr::from(([1, 1, 1, 1], 443))).await
        );
        run_network_diagnostics("one.one.one.one".into(), 443, "test".into(), false).await;
    }
}
