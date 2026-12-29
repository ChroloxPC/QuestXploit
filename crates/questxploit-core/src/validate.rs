//! URL, Referer, DNR rule ID, snowflake, super-properties, and quest math logic.

use crate::base64;
use crate::json;

pub const VERSION: &str = "1.0";
pub const DESKTOP_UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Discord/1.0.0 Chrome/120.0.0.0 Electron/28.0.0 Safari/537.36";

pub const TASK_PRIORITY: &[(&str, &str)] = &[
    ("ACHIEVEMENT_IN_ACTIVITY", "ACH"),
    ("WATCH_VIDEO", "VID"),
    ("PLAY_ON_DESKTOP", "DSK"),
    ("STREAM_ON_DESKTOP", "STR"),
    ("PLAY_ACTIVITY", "ACT"),
    ("WATCH_VIDEO_ON_MOBILE", "MOB"),
];

pub fn is_snowflake(s: &str) -> bool {
    (17..=20).contains(&s.len()) && s.bytes().all(|b| b.is_ascii_digit())
}

pub fn clamp_volume(v: f64) -> f64 {
    if v.is_finite() {
        v.clamp(0.0, 1.0)
    } else {
        0.35
    }
}

/// Extract host from an HTTPS URL, rejecting userinfo (`@`), non-https, or empty host.
pub fn parse_https_url<'a>(raw: &'a str) -> Option<(&'a str, &'a str)> {
    if raw.len() > 4096 {
        return None;
    }
    let rest = raw.strip_prefix("https://")?;
    let (authority, path_and_more) = match rest.find('/') {
        Some(idx) => (&rest[..idx], &rest[idx..]),
        None => (rest, "/"),
    };
    if authority.is_empty() || authority.contains('@') {
        return None;
    }
    let host = authority.split(':').next()?;
    if host.is_empty() {
        return None;
    }
    Some((host, path_and_more))
}

/// Strict validation for `https://*.discordsays.com/...` URLs.
pub fn validate_discordsays_url(raw: &str) -> bool {
    let Some((host, _)) = parse_https_url(raw) else {
        return false;
    };
    let h = host.to_ascii_lowercase();
    h.ends_with(".discordsays.com") && !h.starts_with('.') && !h.contains("..") && h.len() > 16
}

/// Strict validation for `Referer` passed to ACF auth exchange.
pub fn validate_referer(referer: &str, allowed_host: &str) -> bool {
    if referer.len() > 2048 {
        return false;
    }
    let Some((host, path)) = parse_https_url(referer) else {
        return false;
    };
    let path_only = path.split(['?', '#']).next().unwrap_or(path);
    if host.eq_ignore_ascii_case("discord.com") {
        path_only == "/channels/@me" || path_only == "/quest-home"
    } else {
        host.eq_ignore_ascii_case(allowed_host)
    }
}

/// Validate a heartbeat contract JSON string and return normalized JSON or empty string on error.
pub fn validate_contract(raw_json: &str) -> Option<String> {
    let endpoint = json::get_str(raw_json, "endpoint")?;
    let (host, path) = parse_https_url(&endpoint)?;
    if !validate_discordsays_url(&endpoint)
        || !path.starts_with("/.proxy/acf/")
        || path.contains('?')
        || path.contains('#')
    {
        return None;
    }
    let method = json::get_str(raw_json, "method").unwrap_or_else(|| "POST".to_string());
    if !method.eq_ignore_ascii_case("POST") {
        return None;
    }
    let fallback_ref = format!("https://{}/?platform=desktop", host);
    let activity_ref = json::get_str(raw_json, "activityReferrer")
        .filter(|r| {
            parse_https_url(r)
                .map(|(h, _)| h.eq_ignore_ascii_case(host))
                .unwrap_or(false)
        })
        .unwrap_or(fallback_ref);
    let url_filter = format!("||{}/.proxy/acf/", host);

    let interval = json::get_num(raw_json, "intervalMs")
        .map(|n| (n as i64).clamp(5_000, 300_000))
        .unwrap_or(30_000);
    let max_ticks = json::get_num(raw_json, "maxTicks")
        .map(|n| (n as i64).clamp(1, 500))
        .unwrap_or(120);

    Some(format!(
        "{{\"endpoint\":{},\"host\":{},\"refererUrlFilter\":{},\"activityReferrer\":{},\"intervalMs\":{},\"maxTicks\":{}}}",
        json::quote(&endpoint),
        json::quote(host),
        json::quote(&url_filter),
        json::quote(&activity_ref),
        interval,
        max_ticks
    ))
}

/// Patch Discord `X-Super-Properties` Base64 JSON to Windows desktop Electron signature.
pub fn patch_super_props(raw_b64: &str) -> String {
    if raw_b64.is_empty() {
        return String::new();
    }
    let Some(bytes) = base64::decode(raw_b64) else {
        return raw_b64.to_string();
    };
    let Ok(text) = String::from_utf8(bytes) else {
        return raw_b64.to_string();
    };
    let trimmed = text.trim();
    if !trimmed.starts_with('{') || !trimmed.ends_with('}') {
        return raw_b64.to_string();
    }
    let mut patched = trimmed.to_string();
    patched = json::set_top_str(&patched, "os", "Windows");
    patched = json::set_top_str(&patched, "browser", "Chrome");
    patched = json::set_top_str(&patched, "device", "");
    patched = json::set_top_str(&patched, "browser_user_agent", DESKTOP_UA);
    patched = json::set_top_str(&patched, "browser_version", "120.0.0.0");
    patched = json::set_top_str(&patched, "os_version", "10");
    if json::get_str(&patched, "system_locale").is_none() {
        patched = json::set_top_str(&patched, "system_locale", "en-US");
    }
    base64::encode(patched.as_bytes())
}

/// Pick highest-priority task type from a newline- or comma-separated list of task names.
pub fn pick_task(candidates: &str) -> Option<(&'static str, &'static str)> {
    let items: Vec<&str> = candidates
        .split([',', '\n', ' '])
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .collect();
    for &(name, code) in TASK_PRIORITY {
        if items.iter().any(|&it| it == name) {
            return Some((name, code));
        }
    }
    None
}

/// Compute safe next video progress timestamp, or -1 if caller should wait.
pub fn next_video_timestamp(enrolled_ms: f64, now_ms: f64, done_sec: f64, target_sec: f64) -> f64 {
    let max_allowed = ((now_ms - enrolled_ms) / 1000.0).floor() + 10.0 - done_sec;
    let next_ts = done_sec + 7.0;
    if max_allowed >= 7.0 {
        next_ts.min(target_sec)
    } else {
        -1.0
    }
}

/// Build ASCII progress bar (`██████░░░░ 60%`).
pub fn format_progress_bar(done: f64, target: f64, width: usize) -> String {
    let w = width.clamp(4, 32);
    let ratio = if target > 0.0 {
        (done / target).clamp(0.0, 1.0)
    } else {
        0.0
    };
    let filled = (ratio * w as f64).round() as usize;
    let pct = (ratio * 100.0).round() as u32;
    let mut bar = String::with_capacity(w * 3 + 6);
    for _ in 0..filled {
        bar.push('█');
    }
    for _ in filled..w {
        bar.push('░');
    }
    bar.push(' ');
    bar.push_str(&format!("{:>3}%", pct));
    bar
}
