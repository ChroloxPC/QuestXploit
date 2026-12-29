<div align="center">

<img src="assets/icons/icon128.png" alt="QuestXploit Logo" width="112" height="112" />

# QuestXploit

**Tactical Discord Quest automation deck for Chrome & Firefox (MV3)**  
Powered by a zero-dependency **Rust / WebAssembly** core + clean **TypeScript** shell.

[![Release](https://img.shields.io/github/v/release/ChroloxPC/QuestXploit?style=for-the-badge&logo=github&label=RELEASE&color=00e5a0&labelColor=2b2d31)](https://github.com/ChroloxPC/QuestXploit/releases/tag/v1.0)
[![CI](https://img.shields.io/github/actions/workflow/status/ChroloxPC/QuestXploit/ci.yml?branch=main&style=for-the-badge&logo=githubactions&logoColor=white&label=CI%20BUILD&color=22c55e&labelColor=2b2d31)](https://github.com/ChroloxPC/QuestXploit/actions)
[![Rust](https://img.shields.io/badge/RUST%20%2F%20WASM-CORE%2082KB-ff5370?style=for-the-badge&logo=rust&logoColor=white&labelColor=2b2d31)](#rust-internals)

[![Browsers](https://img.shields.io/badge/BROWSERS-CHROME%20%7C%20FIREFOX%20MV3-59c2ff?style=for-the-badge&logo=googlechrome&logoColor=white&labelColor=2b2d31)](#install)
[![Top Language](https://img.shields.io/github/languages/top/ChroloxPC/QuestXploit?style=for-the-badge&label=TOP%20LANG&labelColor=2b2d31)](https://github.com/ChroloxPC/QuestXploit)
[![License](https://img.shields.io/badge/LICENSE-MIT-f97316?style=for-the-badge&labelColor=2b2d31)](LICENSE)

[**Download v1.0**](https://github.com/ChroloxPC/QuestXploit/releases/tag/v1.0) ·
[**Features**](#features) ·
[**Architecture**](#architecture) ·
[**Rust Internals**](#rust-internals) ·
[**Install**](#install) ·
[**Build from Source**](#build-from-source) ·
[**Languages**](#languages)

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

## Rust Internals

End users **never need Rust installed** — `core.wasm` (`82 KB`) is pre-compiled inside both release archives and executed natively by Chrome and Firefox via WebAssembly.

| Export | Purpose |
| --- | --- |
| `qx_alloc` / `qx_free` / `qx_last_len` | Linear-memory UTF-8 buffer ABI |
| `qx_version` | Returns extension core version (`"1.0"`) |
| `qx_validate_discordsays_url` | Strict HTTPS `*.discordsays.com` URL check |
| `qx_validate_referer` | Scoped `Referer` allowlist validation |
| `qx_validate_contract` | Normalizes & validates ACF heartbeat contracts |
| `qx_patch_super_props` | Base64 decode → desktop prop patch → Base64 encode |
| `qx_pick_task` | Priority quest task selector + short telemetry code |
| `qx_next_video_ts` | Safe video progress window calculator |
| `qx_progress_bar` | Unicode ASCII bar renderer (`█████░░░░░  50%`) |
| `qx_filter_regions` | Searchable country & US state filter |
| `qx_alloc_rule_id` / `qx_release_rule_id` | Collision-free DNR dynamic rule ID allocator |
| `qx_log_push` / `qx_log_dump` / `qx_log_clear` | Bounded 120-line telemetry ring buffer |
| `qx_clamp_volume` / `qx_is_snowflake` | Audio `[0, 1]` clamp & Discord snowflake check |

---

## Languages

GitHub calculates language percentages automatically from committed source files (shown in the desktop right sidebar):

| Language | Role | Share |
| --- | --- | --- |
| **TypeScript** | Extension shell, Discord webpack hooks, quest runner, Cyber Deck UI | ~73.5% |
| **Rust** | `questxploit-core` compiled to `core.wasm` | ~15.2% |
| **CSS** | Tactical Terminal / Cyber Deck HUD & popup styles | ~7.3% |
| **JavaScript** | Cross-browser `build.mjs` bundler script | ~2.6% |
| **HTML** | Popup & Chrome offscreen host pages | ~1.5% |

---

## Install

### Download prebuilt release
Grab the latest archive from the [Releases](https://github.com/ChroloxPC/QuestXploit/releases/tag/v1.0) page (no Rust required):
- **Chrome / Edge / Brave**: unzip `questxploit-chrome-v1.0.zip`, open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and select the unzipped folder.
- **Firefox (128+)**: open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on...**, and select `manifest.json` inside the unzipped `questxploit-firefox-v1.0.zip`.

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
