<div align="center">

<img src="assets/icons/icon128.png" alt="QuestXploit Logo" width="112" height="112" />

# QuestXploit

**Tactical Discord Quest automation deck for Chrome, Opera, Edge, Brave & Firefox (MV3)**  
Powered by a zero-dependency **Rust / WebAssembly** core + clean **TypeScript** shell.

[![Release](https://img.shields.io/github/v/release/ChroloxPC/QuestXploit?style=for-the-badge&logo=github&label=RELEASE&color=00e5a0&labelColor=2b2d31)](https://github.com/ChroloxPC/QuestXploit/releases/tag/v1.0)
[![CI](https://img.shields.io/github/actions/workflow/status/ChroloxPC/QuestXploit/ci.yml?branch=main&style=for-the-badge&logo=githubactions&logoColor=white&label=CI%20BUILD&color=22c55e&labelColor=2b2d31)](https://github.com/ChroloxPC/QuestXploit/actions)
[![Rust](https://img.shields.io/badge/RUST%20%2F%20WASM-CORE%2082KB-ff5370?style=for-the-badge&logo=rust&logoColor=white&labelColor=2b2d31)](#rust-internals)

[![Formats](https://img.shields.io/badge/PACKAGES-.CRX%20%7C%20.XPI%20%7C%20.NEX-59c2ff?style=for-the-badge&labelColor=2b2d31)](#download--install)
[![Top Language](https://img.shields.io/github/languages/top/ChroloxPC/QuestXploit?style=for-the-badge&label=TOP%20LANG&labelColor=2b2d31)](https://github.com/ChroloxPC/QuestXploit)
[![License](https://img.shields.io/badge/LICENSE-MIT-f97316?style=for-the-badge&labelColor=2b2d31)](LICENSE)

[**Download v1.0**](#download--install) ·
[**Features**](#features) ·
[**Architecture**](#architecture) ·
[**Rust Internals**](#rust-internals) ·
[**Build from Source**](#build-from-source) ·
[**Languages**](#languages)

</div>

---

## Download & Install

Grab the direct package for your browser from the [**v1.0 Release**](https://github.com/ChroloxPC/QuestXploit/releases/tag/v1.0) (**no Rust installation required**):

| Browser | Package | Format |
| --- | --- | --- |
| **Chrome / Brave / Edge / Vivaldi / Arc** | [`questxploit-chromium-v1.0.crx`](https://github.com/ChroloxPC/QuestXploit/releases/tag/v1.0) | Self-signed **CRX3** |
| **Firefox 128+ / Zen / LibreWolf / Floorp / Waterfox** | [`questxploit-firefox-v1.0.xpi`](https://github.com/ChroloxPC/QuestXploit/releases/tag/v1.0) | Unsigned **XPI** |
| **Opera / Opera GX** | [`questxploit-opera-v1.0.nex`](https://github.com/ChroloxPC/QuestXploit/releases/tag/v1.0) | Self-signed **NEX** (CRX3) |
| **Review / Source** | [`questxploit-source-v1.0.zip`](https://github.com/ChroloxPC/QuestXploit/releases/tag/v1.0) | Source archive (for AMO review) |

### Quick install notes

- **Chrome / Brave / Edge / Vivaldi / Arc (`.crx`)**
  1. Open `chrome://extensions` (or `edge://extensions`, `brave://extensions`, `vivaldi://extensions`).
  2. Enable **Developer mode** (top right).
  3. Drag & drop `questxploit-chromium-v1.0.crx` onto the extensions page.
  - *Note*: Release Chrome/Edge blocks unlisted self-signed `.crx` files outside Developer Mode or enterprise policy. If your browser rejects direct drag-and-drop, unzip the `.crx` (it's a zip container after the CRX3 header) or run `pnpm build:chrome` and click **Load unpacked** → `dist/chrome`.
- **Opera / Opera GX (`.nex`)**
  1. Open `opera://extensions` and enable **Developer mode**.
  2. Drag & drop `questxploit-opera-v1.0.nex` onto the page and confirm installation.
- **Firefox / LibreWolf / Waterfox / Zen / Floorp (`.xpi`)**
  - **Firefox Developer Edition / Nightly / LibreWolf / Waterfox**: drag & drop `questxploit-firefox-v1.0.xpi` (on Firefox Dev/Nightly, set `xpinstall.signatures.required` to `false` in `about:config` first).
  - **Standard Release Firefox**: open `about:debugging#/runtime/this-firefox` → **Load Temporary Add-on...** → pick `questxploit-firefox-v1.0.xpi` (permanent installs on standard release Firefox require Mozilla AMO signing).
- **Safari**: Not directly compatible (requires wrapping with Xcode's Safari Web Extension converter on macOS).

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
  - **Chromium / Opera**: `background.service_worker` + `offscreen` audio keep-alive
  - **Firefox 128+ / Gecko**: `background.scripts` + `browser_specific_settings.gecko` + in-page audio keep-alive fallback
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
│   ├── chrome.json              # Chrome/Chromium/Opera MV3 manifest
│   ├── firefox.json             # Firefox/Gecko MV3 manifest
│   └── rr.json                  # declarativeNetRequest header rule
├── src/
│   ├── shared/                  # Constants, types, chrome.d.ts, WASM loader
│   ├── background/              # Cross-browser worker + DNR + heartbeats
│   ├── content/                 # Isolated-world bridge (MAIN <-> extension)
│   ├── offscreen/               # Chrome MV3 offscreen audio keep-alive
│   ├── popup/                   # QX//DECK terminal popup
│   └── page/                    # MAIN-world interceptors, webpack, runner, HUD
├── scripts/
│   ├── build.mjs                # Compiles Rust->WASM + esbuild Chrome & Firefox
│   └── pack.mjs                 # Signs CRX3 (.crx, .nex), packs .xpi & source zip
└── assets/                      # Icons + 245 country flag SVGs
```

---

## Rust Internals

End users **never need Rust installed** — `core.wasm` (`82 KB`) is pre-compiled inside every `.crx`, `.xpi`, and `.nex` package and executed natively by the browser via WebAssembly.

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

GitHub calculates language percentages automatically from committed source files (desktop right sidebar):

| Language | Role | Share |
| --- | --- | --- |
| **TypeScript** | Extension shell, Discord webpack hooks, quest runner, Cyber Deck UI | ~73.5% |
| **Rust** | `questxploit-core` compiled to `core.wasm` | ~15.2% |
| **CSS** | Tactical Terminal / Cyber Deck HUD & popup styles | ~7.3% |
| **JavaScript** | Cross-browser `build.mjs` & `pack.mjs` scripts | ~2.6% |
| **HTML** | Popup & Chrome offscreen host pages | ~1.5% |

---

## Build from Source

Requirements: **Node.js 20+**, **pnpm**, **Rust** with `wasm32-unknown-unknown` target, and `zip`.

```bash
pnpm install
pnpm test:rust      # Run Rust unit tests
pnpm typecheck      # Run TypeScript type check
pnpm build          # Compiles core.wasm + builds dist/chrome & dist/firefox
pnpm pack           # Generates .crx, .xpi, .nex & source .zip in releases/
```

---

## Important notes

- **Regional Quests tab**: The `REGIONS` tab provides a searchable region & US state reference list filtered in Rust/WASM. QuestXploit does **not** include a built-in VPN or remote proxy server; Discord only returns quests visible to your active network IP.
- **Signing note**: `.crx` and `.nex` packages are self-signed CRX3 archives (the private key is never committed). `.xpi` is unsigned.
- **Store review note**: Automated interaction with Discord Web APIs and header spoofing may be restricted by Discord's Terms of Service and browser store policies. Use at your own risk.
- **Disclaimer**: Independent open-source project by **Chrolo** ([github.com/ChroloxPC](https://github.com/ChroloxPC)). Not affiliated with, endorsed by, or sponsored by Discord Inc.

## License

[MIT](LICENSE) © 2026 Chrolo
