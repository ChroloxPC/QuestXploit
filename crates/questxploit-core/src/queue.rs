//! In-memory Rust engine state: monotonic DNR rule allocator + ring-buffer log + quest counters.

use crate::json;
use std::collections::HashSet;
use std::sync::{Mutex, OnceLock};

const MAX_LOGS: usize = 120;

#[derive(Default)]
pub struct EngineState {
    next_rule_id: u32,
    active_rules: HashSet<u32>,
    logs: Vec<(String, String, String)>, // (ts, level, msg)
}

impl EngineState {
    pub fn new() -> Self {
        Self {
            next_rule_id: 100,
            active_rules: HashSet::new(),
            logs: Vec::new(),
        }
    }

    pub fn alloc_rule_id(&mut self) -> u32 {
        for _ in 0..10_000 {
            let id = self.next_rule_id;
            self.next_rule_id = if self.next_rule_id >= 999_999 {
                100
            } else {
                self.next_rule_id + 1
            };
            if self.active_rules.insert(id) {
                return id;
            }
        }
        100
    }

    pub fn release_rule_id(&mut self, id: u32) {
        self.active_rules.remove(&id);
    }

    pub fn active_rule_count(&self) -> usize {
        self.active_rules.len()
    }

    pub fn push_log(&mut self, ts: &str, level: &str, msg: &str) {
        if self.logs.len() >= MAX_LOGS {
            self.logs.remove(0);
        }
        self.logs
            .push((ts.to_string(), level.to_string(), msg.to_string()));
    }

    pub fn dump_logs_json(&self) -> String {
        let items: Vec<String> = self
            .logs
            .iter()
            .rev()
            .map(|(ts, lvl, msg)| {
                format!(
                    "{{\"ts\":{},\"level\":{},\"msg\":{}}}",
                    json::quote(ts),
                    json::quote(lvl),
                    json::quote(msg)
                )
            })
            .collect();
        format!("[{}]", items.join(","))
    }

    pub fn clear_logs(&mut self) {
        self.logs.clear();
    }
}

pub fn state() -> &'static Mutex<EngineState> {
    static STATE: OnceLock<Mutex<EngineState>> = OnceLock::new();
    STATE.get_or_init(|| Mutex::new(EngineState::new()))
}
