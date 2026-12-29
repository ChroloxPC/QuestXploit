//! Minimal JSON helpers (escaping + lightweight top-level object field lookup/patching).

pub fn escape_str(s: &str) -> String {
    let mut out = String::with_capacity(s.len() + 2);
    for ch in s.chars() {
        match ch {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if (c as u32) < 0x20 => {
                out.push_str(&format!("\\u{:04x}", c as u32));
            }
            c => out.push(c),
        }
    }
    out
}

pub fn quote(s: &str) -> String {
    format!("\"{}\"", escape_str(s))
}

/// Extract a string value for `"key": "value"` inside a JSON object string.
pub fn get_str(json: &str, key: &str) -> Option<String> {
    let needle = format!("\"{}\"", key);
    let mut idx = 0;
    while let Some(pos) = json[idx..].find(&needle) {
        let start = idx + pos + needle.len();
        let rest = json[start..].trim_start();
        if let Some(after_colon) = rest.strip_prefix(':') {
            let v = after_colon.trim_start();
            if let Some(inner) = v.strip_prefix('"') {
                return parse_json_string(inner).map(|(s, _)| s);
            }
            return None;
        }
        idx = start;
    }
    None
}

/// Extract an unsigned/signed integer or float number for `"key": 123` in JSON.
pub fn get_num(json: &str, key: &str) -> Option<f64> {
    let needle = format!("\"{}\"", key);
    let mut idx = 0;
    while let Some(pos) = json[idx..].find(&needle) {
        let start = idx + pos + needle.len();
        let rest = json[start..].trim_start();
        if let Some(after_colon) = rest.strip_prefix(':') {
            let v = after_colon.trim_start();
            let end = v
                .find(|c: char| !matches!(c, '0'..='9' | '-' | '+' | '.' | 'e' | 'E'))
                .unwrap_or(v.len());
            if end == 0 {
                return None;
            }
            return v[..end].parse::<f64>().ok();
        }
        idx = start;
    }
    None
}

fn parse_json_string(s: &str) -> Option<(String, usize)> {
    let mut out = String::new();
    let mut chars = s.char_indices();
    while let Some((i, ch)) = chars.next() {
        match ch {
            '"' => return Some((out, i + 1)),
            '\\' => {
                let (_, esc) = chars.next()?;
                match esc {
                    '"' => out.push('"'),
                    '\\' => out.push('\\'),
                    '/' => out.push('/'),
                    'b' => out.push('\u{0008}'),
                    'f' => out.push('\u{000c}'),
                    'n' => out.push('\n'),
                    'r' => out.push('\r'),
                    't' => out.push('\t'),
                    'u' => {
                        let mut hex = String::with_capacity(4);
                        for _ in 0..4 {
                            hex.push(chars.next()?.1);
                        }
                        if let Ok(code) = u32::from_str_radix(&hex, 16) {
                            if let Some(c) = char::from_u32(code) {
                                out.push(c);
                            }
                        }
                    }
                    other => out.push(other),
                }
            }
            c => out.push(c),
        }
    }
    None
}

/// Set or replace a top-level JSON string field inside `{...}`.
pub fn set_top_str(json: &str, key: &str, value: &str) -> String {
    let trimmed = json.trim();
    if !trimmed.starts_with('{') || !trimmed.ends_with('}') {
        return json.to_string();
    }
    let needle = format!("\"{}\"", key);
    if let Some(pos) = find_top_level_key(trimmed, &needle) {
        let after_key = pos + needle.len();
        let ws = trimmed[after_key..].len() - trimmed[after_key..].trim_start().len();
        let colon_pos = after_key + ws;
        if trimmed.as_bytes().get(colon_pos) == Some(&b':') {
            let val_start_rel = trimmed[colon_pos + 1..].len()
                - trimmed[colon_pos + 1..].trim_start().len();
            let val_start = colon_pos + 1 + val_start_rel;
            let val_end = skip_value(&trimmed[val_start..]).map(|n| val_start + n);
            if let Some(end) = val_end {
                let mut out = String::with_capacity(trimmed.len() + value.len() + 8);
                out.push_str(&trimmed[..val_start]);
                out.push_str(&quote(value));
                out.push_str(&trimmed[end..]);
                return out;
            }
        }
    }
    // Insert before final '}'
    let inner = trimmed[1..trimmed.len() - 1].trim();
    if inner.is_empty() {
        format!("{{{}:{}}}", needle, quote(value))
    } else {
        format!("{{{},{}:{}}}", inner, needle, quote(value))
    }
}

fn find_top_level_key(json: &str, needle: &str) -> Option<usize> {
    let bytes = json.as_bytes();
    let mut i = 0;
    let mut depth = 0i32;
    let mut in_str = false;
    let mut esc = false;
    while i < bytes.len() {
        let b = bytes[i];
        if in_str {
            if esc {
                esc = false;
            } else if b == b'\\' {
                esc = true;
            } else if b == b'"' {
                in_str = false;
            }
            i += 1;
            continue;
        }
        match b {
            b'"' => {
                if depth == 1 && json[i..].starts_with(needle) {
                    return Some(i);
                }
                in_str = true;
            }
            b'{' | b'[' => depth += 1,
            b'}' | b']' => depth -= 1,
            _ => {}
        }
        i += 1;
    }
    None
}

fn skip_value(s: &str) -> Option<usize> {
    let b0 = *s.as_bytes().first()?;
    if b0 == b'"' {
        return parse_json_string(&s[1..]).map(|(_, n)| n + 1);
    }
    if b0 == b'{' || b0 == b'[' {
        let mut depth = 0i32;
        let mut in_str = false;
        let mut esc = false;
        for (i, b) in s.bytes().enumerate() {
            if in_str {
                if esc {
                    esc = false;
                } else if b == b'\\' {
                    esc = true;
                } else if b == b'"' {
                    in_str = false;
                }
                continue;
            }
            match b {
                b'"' => in_str = true,
                b'{' | b'[' => depth += 1,
                b'}' | b']' => {
                    depth -= 1;
                    if depth == 0 {
                        return Some(i + 1);
                    }
                }
                _ => {}
            }
        }
        return None;
    }
    let end = s.find(|c: char| matches!(c, ',' | '}' | ']' | ' ' | '\n' | '\r' | '\t')).unwrap_or(s.len());
    Some(end)
}
