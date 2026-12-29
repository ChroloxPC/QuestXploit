# QuestXploit v1.0 — Store Submission Kit (Chrome Web Store & Firefox AMO)

> **Why manual submission is required**: Both stores require your personal developer account login, identity verification (and Chrome's one-time **\$5** registration fee), legal privacy attestation, and manual store review. AI agents cannot submit or accept legal agreements on your behalf.

## Prebuilt Packages

Run `pnpm build && pnpm pack` to generate release packages in `releases/`:

- **Chrome / Brave / Edge / Vivaldi / Arc (direct)**: `releases/questxploit-chromium-v1.0.crx` (self-signed CRX3)
- **Opera / Opera GX (direct)**: `releases/questxploit-opera-v1.0.nex` (self-signed CRX3 `.nex`)
- **Firefox / LibreWolf / Zen / Floorp / Waterfox**: `releases/questxploit-firefox-v1.0.xpi` (unsigned XPI — also upload directly to Mozilla AMO for signing)
- **AMO Source Code Upload** (required by Mozilla reviewers for minified/compiled Rust+TS extensions): `releases/questxploit-source-v1.0.zip`

*(Note: Chrome Web Store accepts `.zip` or `.crx` uploads; if the dashboard asks for a zip, unzip `dist/chrome/` into a zip.)*

## Important Policy Warning

Both **Chrome Web Store** and **Firefox AMO** scrutinize extensions that:
1. Modify `User-Agent` / `sec-ch-ua` / `X-Super-Properties` headers on `discord.com`.
2. Automate reward or quest progression on a third-party service (Discord ToS).

Be completely transparent in your review notes and expect possible rejection or requests for clarification.

---

## Chrome Web Store Checklist

1. Register at [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole) (\$5 one-time fee).
2. Click **New Item** → upload `questxploit-chrome-v1.0.zip`.
3. Fill in listing metadata:
   - **Name**: `QuestXploit`
   - **Summary (≤132 chars)**: `Tactical Discord Quest helper deck with a Rust/WASM core and compact terminal HUD for managing Quest Home tasks.`
   - **Category**: Productivity / Tools
   - **Icon**: `assets/icons/icon128.png` (`128×128`)
   - **Screenshots**: capture at `1280×800` (popup + in-page Cyber Deck HUD)
4. **Permission justifications**:
   - `declarativeNetRequestWithHostAccess`: Sets desktop request headers on `discord.com` and scoped `Referer` headers during activity authorization requests.
   - `storage`: Persists user mode preference (`SEQ`/`PAR`) and audio mute toggle locally in browser storage.
   - `offscreen`: Plays a silent keep-alive audio stream while quest tasks are actively running so MV3 does not terminate the worker mid-heartbeat.
   - `tabs`: Detects open `discord.com/quest-home` tabs and focuses or opens one from the popup.
   - Host permissions (`discord.com`, `canary.discord.com`, `ptb.discord.com`, `*.discordsays.com`): Required to run the HUD inside Discord Web and perform user-initiated quest/activity API requests.
5. **Privacy / Single Purpose**:
   - Data collected: **None** transmitted to the developer or third parties. All state stays locally inside the browser.

---

## Firefox Add-ons (AMO) Checklist

1. Sign in at [Firefox Add-on Developer Hub](https://addons.mozilla.org/developers/).
2. Click **Submit a New Add-on** → choose **On this site** (listed) or **On your own** (self-distributed signed `.xpi`).
3. Upload `questxploit-firefox-v1.0.zip`.
4. When asked *"Does this add-on contain minified/compiled code?"*, choose **Yes** and upload `questxploit-source-v1.0.zip` with these build instructions:
   ```text
   OS: Linux (x86_64 or aarch64)
   Tools: Node.js 20+, pnpm 9+, Rust with target wasm32-unknown-unknown
   Steps:
     pnpm install
     pnpm build:firefox
   Output:
     dist/firefox/ (matches uploaded XPI)
   ```
5. `browser_specific_settings.gecko.id` is already configured as `questxploit@chroloxpc.github.io` (`strict_min_version: "128.0"`).
