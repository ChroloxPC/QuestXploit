<div align="center">

<img src="assets/icons/icon128.png" alt="QuestXploit Logo" width="112" height="112" />

# QuestXploit

**Tactical Discord Quest automation deck for Chrome & Firefox (MV3)**  
Powered by a zero-dependency **Rust / WebAssembly** core + clean **TypeScript** shell.

[![Version](https://img.shields.io/badge/version-1.0-00e5a0?style=flat-square&labelColor=080a0e)](https://github.com/ChroloxPC/QuestXploit/releases)
[![Core](https://img.shields.io/badge/core-Rust%20%2F%20WASM-ff5370?style=flat-square&labelColor=080a0e)](crates/questxploit-core)
[![Browsers](https://img.shields.io/badge/browsers-Chrome%20%7C%20Firefox%20MV3-59c2ff?style=flat-square&labelColor=080a0e)](#install)
[![License](https://img.shields.io/badge/license-MIT-d7e1ef?style=flat-square&labelColor=080a0e)](LICENSE)

</div>

---

## Features

- **Rust / WASM core (`core.wasm`, ~82 KB)** — zero external crates, compiled with `opt-level = "s"`, `lto = true`, `panic = "abort"`, and stripped symbols:
  - Strict `discordsays.com` URL, `Referer`, and heartbeat contract validation
  - Monotonic collision-free `declarativeNetRequest` dynamic rule ID allocator
  - Base64/Base64url codec + `X-Super-Properties` desktop patcher
  - Priority task selector, snowflake validator, video progress window math, audio volume clamping, ASCII progress bar renderer
  - 120-line circular telemetry log buffer & searchable region/US-state filter
- **Full Discord Quest task coverage**:
  - `WATCH_VIDEO` / `WATCH_VIDEO_ON_MOBILE`
  - `PLAY_ON_DESKTOP`
  - `STREAM_ON_DESKTOP`
  - `PLAY_ACTIVITY`
  - `ACHIEVEMENT_IN_ACTIVITY` (OAuth2 authorize → `discord_proxy_ticket` → ACF token exchange → progress heartbeat → OAuth token revoke cleanup)
- **Tactical Terminal / Cyber Deck UI**:
  - Flat carbon canvas (`#080a0e`), `1px` hairline borders, pure monospace telemetry
  - Always-visible single-line live activity ticker + expandable `QUEUE` / `LOG` / `REGIONS` drawer
  - Matching `QX//DECK` popup with live `NODE` status, `ACT / QUE / DON / ERR` telemetry, and direct `SCAN`, `ENROLL`, `MODE (SEQ|PAR)`, and `FOCUS` controls
- **Cross-browser MV3**:
  - **Chrome / Edge / Brave / Arc**: `background.service_worker` + `offscreen` audio keep-alive
  - **Firefox 128+**: `background.scripts` + `browser_specific_settings.gecko` + in-page audio keep-alive fallback
- **Multi-tab coordination**: `BroadcastChannel` tab sync & leader election, auto-enroll with 429 cooldown, pause/resume/retry/reset, and account-switch detection.

---

## Architecture

```text
QuestXploit/
├── crates/questxploit-core/     # Pure Rust/WASM core library + unit tests
│   └── src/
│       ├── lib.rs               # Linear-memory UTF-8 C ABI exports
│       ├── base64.rs            # RFC 4648 Base64 / Base64url codec
│       ├── json.rs              # Zero-dep JSON helpers
│       ├── validate.rs          # URL, Referer, contract, props, task math
│       ├── regions.rs           # Country & US state dataset + filter
│       └── queue.rs             # DNR rule allocator + ring-buffer log
├── manifests/
│   ├── chrome.json              # Chrome MV3 manifest (service_worker + offscreen)
│   ├── firefox.json             # Firefox MV3 manifest (gecko + background.scripts)
│   └── rr.json                  # declarativeNetRequest header rule
├── src/
│   ├── shared/                  # Constants, types, chrome.d.ts, WASM loader
│   ├── background/              # Cross-browser worker + DNR + heartbeats
│   ├── content/                 # Isolated-world bridge (MAIN <-> extension)
│   ├── offscreen/               # Chrome MV3 offscreen audio keep-alive
│   ├── popup/                   # QX//DECK terminal popup
│   └── page/                    # MAIN-world interceptors, webpack, runner, HUD
├── scripts/build.mjs            # Compiles Rust->WASM + esbuild Chrome & Firefox
└── assets/                      # Icons + 245 country flag SVGs
```

---

## Install

### Download prebuilt release
Grab the latest archive from the [Releases](https://github.com/ChroloxPC/QuestXploit/releases) page:
- **Chrome / Edge / Brave**: unzip `questxploit-chrome-v1.0.zip`, open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and select the unzipped folder.
- **Firefox (128+)**: open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on...**, and select `manifest.json` inside the unzipped `questxploit-firefox-v1.0.zip` (or install a signed `.xpi`).

### Build from source

Requirements: **Node.js 20+**, **pnpm**, **Rust** with `wasm32-unknown-unknown` target.

```bash
pnpm install
pnpm test:rust      # Run Rust unit tests
pnpm typecheck      # Run TypeScript type check
pnpm build          # Compiles core.wasm + builds dist/chrome & dist/firefox
```

Target a single browser:
```bash
pnpm build:chrome
pnpm build:firefox
```

---

## Important notes

- **Regional Quests tab**: The `REGIONS` tab provides a searchable region & US state reference list filtered in Rust/WASM. QuestXploit does **not** include a built-in VPN or remote proxy server; Discord only returns quests visible to your active network IP.
- **Store review note**: Automated interaction with Discord Web APIs and header spoofing may be restricted by Discord's Terms of Service and browser store policies. Use at your own risk.
- **Disclaimer**: Independent open-source project by **Chrolo** ([github.com/ChroloxPC](https://github.com/ChroloxPC)). Not affiliated with, endorsed by, or sponsored by Discord Inc.

## License

[MIT](LICENSE) © 2026 Chrolo
