//! Built-in region & US state dataset with fast Rust substring filtering.

use crate::json;

pub const REGIONS: &[(&str, &str)] = &[
    ("us", "United States"),
    ("ca", "Canada"),
    ("gb", "United Kingdom"),
    ("de", "Germany"),
    ("fr", "France"),
    ("jp", "Japan"),
    ("kr", "South Korea"),
    ("au", "Australia"),
    ("br", "Brazil"),
    ("mx", "Mexico"),
    ("in", "India"),
    ("sg", "Singapore"),
    ("nl", "Netherlands"),
    ("se", "Sweden"),
    ("no", "Norway"),
    ("fi", "Finland"),
    ("dk", "Denmark"),
    ("pl", "Poland"),
    ("es", "Spain"),
    ("it", "Italy"),
    ("pt", "Portugal"),
    ("tr", "Turkey"),
    ("sa", "Saudi Arabia"),
    ("ae", "United Arab Emirates"),
    ("eg", "Egypt"),
    ("id", "Indonesia"),
    ("th", "Thailand"),
    ("ph", "Philippines"),
    ("vn", "Vietnam"),
    ("my", "Malaysia"),
    ("tw", "Taiwan"),
    ("hk", "Hong Kong"),
    ("nz", "New Zealand"),
    ("ar", "Argentina"),
    ("cl", "Chile"),
    ("co", "Colombia"),
    ("za", "South Africa"),
    ("ch", "Switzerland"),
    ("at", "Austria"),
    ("be", "Belgium"),
    ("ie", "Ireland"),
    ("cz", "Czechia"),
    ("ro", "Romania"),
    ("ua", "Ukraine"),
];

pub const US_STATES: &[(&str, &str)] = &[
    ("CA", "California"),
    ("NY", "New York"),
    ("TX", "Texas"),
    ("FL", "Florida"),
    ("IL", "Illinois"),
    ("WA", "Washington"),
    ("GA", "Georgia"),
    ("VA", "Virginia"),
    ("CO", "Colorado"),
    ("NJ", "New Jersey"),
    ("PA", "Pennsylvania"),
    ("OH", "Ohio"),
    ("AZ", "Arizona"),
    ("NC", "North Carolina"),
    ("MI", "Michigan"),
];

pub fn filter_json(query: &str) -> String {
    let q = query.trim().to_ascii_lowercase();
    let mut parts = Vec::new();

    for &(code, name) in REGIONS {
        if q.is_empty() || code.contains(&q) || name.to_ascii_lowercase().contains(&q) {
            parts.push(format!(
                "{{\"code\":{},\"name\":{},\"kind\":\"country\"}}",
                json::quote(code),
                json::quote(name)
            ));
        }
    }

    if !q.is_empty() {
        for &(code, name) in US_STATES {
            let lc_code = code.to_ascii_lowercase();
            let lc_name = name.to_ascii_lowercase();
            if lc_code.contains(&q) || lc_name.contains(&q) {
                parts.push(format!(
                    "{{\"code\":\"US-{}\",\"name\":{},\"kind\":\"state\"}}",
                    code,
                    json::quote(&format!("{}, US", name))
                ));
            }
        }
    }

    format!("[{}]", parts.join(","))
}
