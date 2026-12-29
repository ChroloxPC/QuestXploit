//! QuestXploit v1.0 — Rust/WASM Core Library
//! Copyright (c) 2026 Chrolo (https://github.com/ChroloxPC) | MIT

pub mod base64;
pub mod json;
pub mod queue;
pub mod regions;
pub mod validate;

use std::alloc::{alloc, dealloc, Layout};
use std::cell::Cell;
use std::slice;
use std::str;

thread_local! {
    static LAST_LEN: Cell<usize> = const { Cell::new(0) };
}

fn read_utf8(ptr: *const u8, len: usize) -> &'static str {
    if ptr.is_null() || len == 0 {
        return "";
    }
    let bytes = unsafe { slice::from_raw_parts(ptr, len) };
    str::from_utf8(bytes).unwrap_or("")
}

fn return_string(s: String) -> *mut u8 {
    let mut bytes = s.into_bytes().into_boxed_slice();
    let len = bytes.len();
    let ptr = bytes.as_mut_ptr();
    std::mem::forget(bytes);
    LAST_LEN.with(|l| l.set(len));
    ptr
}

/* -------------------------------------------------------------------------- */
/* Memory ABI                                                                 */
/* -------------------------------------------------------------------------- */

#[no_mangle]
pub extern "C" fn qx_alloc(len: usize) -> *mut u8 {
    if len == 0 {
        return std::ptr::null_mut();
    }
    let layout = Layout::from_size_align(len, 1).unwrap();
    unsafe { alloc(layout) }
}

#[no_mangle]
pub extern "C" fn qx_free(ptr: *mut u8, len: usize) {
    if ptr.is_null() || len == 0 {
        return;
    }
    let layout = Layout::from_size_align(len, 1).unwrap();
    unsafe { dealloc(ptr, layout) };
}

#[no_mangle]
pub extern "C" fn qx_last_len() -> usize {
    LAST_LEN.with(|l| l.get())
}

/* -------------------------------------------------------------------------- */
/* Exported WASM Core Functions                                               */
/* -------------------------------------------------------------------------- */

#[no_mangle]
pub extern "C" fn qx_version() -> *mut u8 {
    return_string(validate::VERSION.to_string())
}

#[no_mangle]
pub extern "C" fn qx_is_snowflake(ptr: *const u8, len: usize) -> u32 {
    u32::from(validate::is_snowflake(read_utf8(ptr, len)))
}

#[no_mangle]
pub extern "C" fn qx_clamp_volume(v: f64) -> f64 {
    validate::clamp_volume(v)
}

#[no_mangle]
pub extern "C" fn qx_validate_discordsays_url(ptr: *const u8, len: usize) -> u32 {
    u32::from(validate::validate_discordsays_url(read_utf8(ptr, len)))
}

#[no_mangle]
pub extern "C" fn qx_validate_referer(
    ref_ptr: *const u8,
    ref_len: usize,
    host_ptr: *const u8,
    host_len: usize,
) -> u32 {
    u32::from(validate::validate_referer(
        read_utf8(ref_ptr, ref_len),
        read_utf8(host_ptr, host_len),
    ))
}

#[no_mangle]
pub extern "C" fn qx_validate_contract(ptr: *const u8, len: usize) -> *mut u8 {
    let out = validate::validate_contract(read_utf8(ptr, len)).unwrap_or_default();
    return_string(out)
}

#[no_mangle]
pub extern "C" fn qx_patch_super_props(ptr: *const u8, len: usize) -> *mut u8 {
    return_string(validate::patch_super_props(read_utf8(ptr, len)))
}

#[no_mangle]
pub extern "C" fn qx_pick_task(ptr: *const u8, len: usize) -> *mut u8 {
    let out = match validate::pick_task(read_utf8(ptr, len)) {
        Some((name, code)) => format!("{}:{}", name, code),
        None => String::new(),
    };
    return_string(out)
}

#[no_mangle]
pub extern "C" fn qx_next_video_ts(
    enrolled_ms: f64,
    now_ms: f64,
    done_sec: f64,
    target_sec: f64,
) -> f64 {
    validate::next_video_timestamp(enrolled_ms, now_ms, done_sec, target_sec)
}

#[no_mangle]
pub extern "C" fn qx_progress_bar(done: f64, target: f64, width: u32) -> *mut u8 {
    return_string(validate::format_progress_bar(done, target, width as usize))
}

#[no_mangle]
pub extern "C" fn qx_filter_regions(ptr: *const u8, len: usize) -> *mut u8 {
    return_string(regions::filter_json(read_utf8(ptr, len)))
}

#[no_mangle]
pub extern "C" fn qx_alloc_rule_id() -> u32 {
    queue::state().lock().unwrap().alloc_rule_id()
}

#[no_mangle]
pub extern "C" fn qx_release_rule_id(id: u32) {
    queue::state().lock().unwrap().release_rule_id(id);
}

#[no_mangle]
pub extern "C" fn qx_log_push(
    ts_ptr: *const u8,
    ts_len: usize,
    lvl_ptr: *const u8,
    lvl_len: usize,
    msg_ptr: *const u8,
    msg_len: usize,
) {
    queue::state().lock().unwrap().push_log(
        read_utf8(ts_ptr, ts_len),
        read_utf8(lvl_ptr, lvl_len),
        read_utf8(msg_ptr, msg_len),
    );
}

#[no_mangle]
pub extern "C" fn qx_log_dump() -> *mut u8 {
    let out = queue::state().lock().unwrap().dump_logs_json();
    return_string(out)
}

#[no_mangle]
pub extern "C" fn qx_log_clear() {
    queue::state().lock().unwrap().clear_logs();
}

/* -------------------------------------------------------------------------- */
/* Unit tests (`cargo test`)                                                  */
/* -------------------------------------------------------------------------- */

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn base64_roundtrip() {
        let src = b"{\"os\":\"Linux\",\"browser\":\"Firefox\"}";
        let enc = base64::encode(src);
        assert_eq!(base64::decode(&enc).unwrap(), src);
    }

    #[test]
    fn patches_super_properties_to_windows_desktop() {
        let input = base64::encode(br#"{"os":"Linux","browser":"Firefox","release_channel":"stable"}"#);
        let patched_b64 = validate::patch_super_props(&input);
        let patched_json = String::from_utf8(base64::decode(&patched_b64).unwrap()).unwrap();
        assert_eq!(json::get_str(&patched_json, "os").as_deref(), Some("Windows"));
        assert_eq!(json::get_str(&patched_json, "browser").as_deref(), Some("Chrome"));
        assert_eq!(json::get_str(&patched_json, "os_version").as_deref(), Some("10"));
        assert_eq!(json::get_str(&patched_json, "release_channel").as_deref(), Some("stable"));
    }

    #[test]
    fn validates_discordsays_and_referer() {
        assert!(validate::validate_discordsays_url("https://12345.discordsays.com/.proxy/acf/authorize"));
        assert!(!validate::validate_discordsays_url("http://12345.discordsays.com/.proxy/acf/authorize"));
        assert!(!validate::validate_discordsays_url("https://user:pass@12345.discordsays.com/.proxy/acf/"));
        assert!(!validate::validate_discordsays_url("https://evil.com/fake.discordsays.com"));
        assert!(validate::validate_referer("https://discord.com/quest-home", "123.discordsays.com"));
        assert!(validate::validate_referer("https://123.discordsays.com/?platform=desktop", "123.discordsays.com"));
        assert!(!validate::validate_referer("https://evil.com/quest-home", "123.discordsays.com"));
    }

    #[test]
    fn validates_and_normalizes_heartbeat_contract() {
        let raw = r#"{"endpoint":"https://999.discordsays.com/.proxy/acf/quest/progress","method":"POST","intervalMs":1000,"maxTicks":9999}"#;
        let norm = validate::validate_contract(raw).unwrap();
        assert_eq!(json::get_num(&norm, "intervalMs"), Some(5000.0));
        assert_eq!(json::get_num(&norm, "maxTicks"), Some(500.0));
        assert_eq!(
            json::get_str(&norm, "refererUrlFilter").as_deref(),
            Some("||999.discordsays.com/.proxy/acf/")
        );
        assert!(validate::validate_contract(r#"{"endpoint":"https://evil.com/.proxy/acf/x","method":"POST"}"#).is_none());
    }

    #[test]
    fn picks_priority_task_and_codes() {
        assert_eq!(
            validate::pick_task("PLAY_ACTIVITY,WATCH_VIDEO,ACHIEVEMENT_IN_ACTIVITY"),
            Some(("ACHIEVEMENT_IN_ACTIVITY", "ACH"))
        );
        assert_eq!(validate::pick_task("STREAM_ON_DESKTOP"), Some(("STREAM_ON_DESKTOP", "STR")));
        assert_eq!(validate::pick_task("UNKNOWN_TASK"), None);
    }

    #[test]
    fn computes_snowflake_volume_video_ts_and_bar() {
        assert!(validate::is_snowflake("123456789012345678"));
        assert!(!validate::is_snowflake("abc"));
        assert_eq!(validate::clamp_volume(1.5), 1.0);
        assert_eq!(validate::clamp_volume(-0.2), 0.0);
        assert_eq!(validate::clamp_volume(f64::NAN), 0.35);
        assert_eq!(validate::next_video_timestamp(0.0, 20_000.0, 10.0, 60.0), 17.0);
        assert_eq!(validate::next_video_timestamp(0.0, 1_000.0, 10.0, 60.0), -1.0);
        assert_eq!(validate::format_progress_bar(50.0, 100.0, 10), "█████░░░░░  50%");
    }

    #[test]
    fn allocates_non_colliding_rule_ids_and_logs() {
        let mut st = queue::EngineState::new();
        let a = st.alloc_rule_id();
        let b = st.alloc_rule_id();
        assert_ne!(a, b);
        assert_eq!(st.active_rule_count(), 2);
        st.release_rule_id(a);
        assert_eq!(st.active_rule_count(), 1);
        st.push_log("12:00:00", "ok", "test");
        let dump = st.dump_logs_json();
        assert!(dump.contains("\"test\""));
    }

    #[test]
    fn filters_regions_and_us_states() {
        let res = regions::filter_json("calif");
        assert!(res.contains("California, US"));
        assert!(res.contains("US-CA"));
        let all = regions::filter_json("");
        assert!(all.contains("United States"));
        assert!(all.contains("Japan"));
    }
}
