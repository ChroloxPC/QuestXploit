/*
 * QuestXploit v1.0 — Rust/WASM + Cross-browser build script (Chrome & Firefox MV3)
 * Copyright (c) 2026 Chrolo (https://github.com/ChroloxPC)
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");

const args = process.argv.slice(2);
const targetArg = args.find((a) => a.startsWith("--target="))?.split("=")[1];
const targets = targetArg ? [targetArg] : ["chrome", "firefox"];
const skipWasm = args.includes("--skip-wasm");

const wasmTargetDir = path.join(
  root,
  "crates/questxploit-core/target/wasm32-unknown-unknown/release"
);
const wasmOutPath = path.join(wasmTargetDir, "questxploit_core.wasm");

function buildWasm() {
  if (skipWasm && fs.existsSync(wasmOutPath)) {
    console.log("[build] reusing existing core.wasm");
    return;
  }
  const manifestPath = path.join(root, "crates/questxploit-core/Cargo.toml");
  const libPath = path.join(root, "crates/questxploit-core/src/lib.rs");
  fs.mkdirSync(wasmTargetDir, { recursive: true });

  console.log("[build] compiling Rust core -> wasm32-unknown-unknown (release)...");
  try {
    execFileSync(
      "cargo",
      ["build", "--manifest-path", manifestPath, "--release", "--target", "wasm32-unknown-unknown"],
      { stdio: "inherit" }
    );
  } catch {
    console.log("[build] cargo unavailable, compiling directly with rustc...");
    execFileSync(
      "rustc",
      [
        "--edition",
        "2021",
        "--target",
        "wasm32-unknown-unknown",
        "--crate-type",
        "cdylib",
        "-C",
        "opt-level=s",
        "-C",
        "lto=yes",
        "-C",
        "panic=abort",
        "-C",
        "strip=symbols",
        libPath,
        "-o",
        wasmOutPath
      ],
      { stdio: "inherit" }
    );
  }
  if (!fs.existsSync(wasmOutPath)) {
    throw new Error(`Expected WASM artifact missing at ${wasmOutPath}`);
  }
  const sz = fs.statSync(wasmOutPath).size;
  console.log(`[build] compiled core.wasm (${sz.toLocaleString()} bytes)`);
}

function ensureCleanDir(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
}

function copyDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dst, entry.name);
    if (entry.isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
}

async function buildTarget(target) {
  const isFirefox = target === "firefox";
  const outDir = path.join(root, "dist", target);
  ensureCleanDir(outDir);

  // Copy Rust/WASM binary + manifests + assets
  fs.copyFileSync(wasmOutPath, path.join(outDir, "core.wasm"));
  fs.copyFileSync(
    path.join(root, "manifests", `${target}.json`),
    path.join(outDir, "manifest.json")
  );
  fs.copyFileSync(path.join(root, "manifests", "rr.json"), path.join(outDir, "rr.json"));
  copyDir(path.join(root, "assets"), path.join(outDir, "assets"));

  // Static HTML & CSS
  fs.mkdirSync(path.join(outDir, "popup"), { recursive: true });
  fs.copyFileSync(path.join(root, "src/popup/popup.html"), path.join(outDir, "popup/popup.html"));
  fs.copyFileSync(path.join(root, "src/popup/popup.css"), path.join(outDir, "popup/popup.css"));
  fs.copyFileSync(path.join(root, "src/page/ui.css"), path.join(outDir, "qx.css"));

  const commonDefine = {
    __QX_FIREFOX_BUILD__: JSON.stringify(isFirefox),
    __QX_TARGET__: JSON.stringify(target),
    __QX_VERSION__: JSON.stringify("1.0")
  };

  const entryPoints = [
    { in: "src/background/index.ts", out: "sw" },
    { in: "src/content/bridge.ts", out: "cs" },
    { in: "src/page/index.ts", out: "qx" },
    { in: "src/popup/popup.ts", out: "popup/popup" }
  ];

  if (!isFirefox) {
    fs.copyFileSync(path.join(root, "src/offscreen/offscreen.html"), path.join(outDir, "of.html"));
    entryPoints.push({ in: "src/offscreen/offscreen.ts", out: "of" });
  }

  for (const ep of entryPoints) {
    await esbuild.build({
      entryPoints: [path.join(root, ep.in)],
      outfile: path.join(outDir, `${ep.out}.js`),
      bundle: true,
      format: "iife",
      platform: "browser",
      target: isFirefox ? "firefox128" : "chrome120",
      minify: true,
      legalComments: "none",
      define: commonDefine,
      banner: {
        js: `/* QuestXploit v1.0 (${target}, Rust/WASM core) — Copyright (c) 2026 Chrolo (https://github.com/ChroloxPC) | MIT */`
      }
    });
  }

  console.log(`[build] built dist/${target}`);
}

buildWasm();

for (const target of targets) {
  if (target !== "chrome" && target !== "firefox") {
    console.error(`Unknown target: ${target}`);
    process.exit(1);
  }
  await buildTarget(target);
}
