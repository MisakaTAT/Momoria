use crate::dto::lan::LanInterfaceInfo;
use std::collections::HashSet;
use std::net::{IpAddr, Ipv4Addr};

const VIRTUAL_IFACE_KEYWORDS: &[&str] = &[
    "utun",
    "tun",
    "tap",
    "docker",
    "br-",
    "veth",
    "vmnet",
    "vbox",
    "tailscale",
    "wg",
    "clash",
    "mihomo",
    "sing-box",
    "zerotier",
    "wsl",
    "hyper-v",
    "vethernet",
    "loopback",
    "awdl",
    "llw",
    "anpi",
    "bridge",
    "hamachi",
    "radmin",
];

const PREFERRED_IFACE_KEYWORDS: &[&str] = &[
    "en0",
    "en1",
    "wlan",
    "wi-fi",
    "wifi",
    "wireless",
    "eth0",
    "ethernet",
    "以太网",
    "无线",
];

fn is_cgnat(ip: Ipv4Addr) -> bool {
    let [a, b, ..] = ip.octets();
    a == 100 && (64..=127).contains(&b)
}

fn is_benchmark_fake_ip(ip: Ipv4Addr) -> bool {
    let [a, b, ..] = ip.octets();
    a == 198 && (b == 18 || b == 19)
}

pub fn score_interface(name: &str, ip: Ipv4Addr) -> i32 {
    let mut score = 0;
    let octets = ip.octets();

    if octets[0] == 192 && octets[1] == 168 {
        score += 45;
    } else if octets[0] == 10 {
        score += 32;
    } else if octets[0] == 172 && (16..=31).contains(&octets[1]) {
        score += 28;
    } else if is_benchmark_fake_ip(ip) {
        score -= 70;
    } else if is_cgnat(ip) {
        score -= 45;
    } else {
        score += 5;
    }

    let lower = name.to_ascii_lowercase();
    if VIRTUAL_IFACE_KEYWORDS.iter().any(|kw| lower.contains(kw)) {
        score -= 55;
    }
    if PREFERRED_IFACE_KEYWORDS
        .iter()
        .any(|kw| lower.contains(kw) || name.contains(kw))
    {
        score += 18;
    }

    score
}

pub fn rank_interfaces(candidates: Vec<(String, Ipv4Addr)>) -> Vec<LanInterfaceInfo> {
    let mut seen_ips = HashSet::new();
    let mut scored: Vec<(i32, String, Ipv4Addr)> = Vec::new();

    for (name, ip) in candidates {
        if ip.is_loopback() || ip.is_link_local() || ip.is_unspecified() || ip.is_broadcast() || ip.is_multicast() {
            continue;
        }
        if !seen_ips.insert(ip) {
            continue;
        }
        let score = score_interface(&name, ip);
        scored.push((score, name, ip));
    }

    scored.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| a.2.cmp(&b.2)).then_with(|| a.1.cmp(&b.1)));

    scored
        .into_iter()
        .enumerate()
        .map(|(idx, (_, name, ip))| LanInterfaceInfo {
            name,
            ip: ip.to_string(),
            recommended: idx == 0,
        })
        .collect()
}

pub fn list_lan_interfaces() -> Vec<LanInterfaceInfo> {
    let Ok(ifaces) = if_addrs::get_if_addrs() else {
        return Vec::new();
    };

    let candidates = ifaces
        .into_iter()
        .filter_map(|iface| match iface.addr.ip() {
            IpAddr::V4(v4) => Some((iface.name, v4)),
            IpAddr::V6(_) => None,
        })
        .collect();

    rank_interfaces(candidates)
}

pub fn detect_host_name() -> String {
    std::env::var("COMPUTERNAME")
        .or_else(|_| std::env::var("HOSTNAME"))
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "Momoria 桌面端".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn prefers_real_wifi_lan_over_vpn_and_fake_ip() {
        let ranked = rank_interfaces(vec![
            ("lo0".to_string(), Ipv4Addr::new(127, 0, 0, 1)),
            ("utun3".to_string(), Ipv4Addr::new(198, 18, 0, 1)),
            ("tailscale0".to_string(), Ipv4Addr::new(100, 100, 10, 2)),
            ("docker0".to_string(), Ipv4Addr::new(172, 17, 0, 1)),
            ("en0".to_string(), Ipv4Addr::new(192, 168, 31, 88)),
        ]);

        assert_eq!(ranked.len(), 4);
        assert_eq!(ranked[0].ip, "192.168.31.88");
        assert!(ranked[0].recommended);
        assert!(!ranked[1].recommended);
    }
}
