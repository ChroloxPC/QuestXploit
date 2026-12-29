/*
 * QuestXploit v1.0 — Extension Packager (.crx, .nex, .xpi, source .zip)
 * Produces spec-compliant RSA-SHA256 signed CRX3 archives (Chromium / Opera)
 * and unsigned XPI archives (Firefox / Gecko forks) with zero external deps.
 * Copyright (c) 2026 Chrolo (https://github.com/ChroloxPC) | MIT
 */
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const releasesDir = path.join(root, "releases");
const version = JSON.parse(fs.readFileSync(path.join(root, "manifests/chrome.json"), "utf8")).version;

/* -------------------------------------------------------------------------- */
/* Minimal Protobuf encoder (field tag + length-delimited bytes)              */
/* -------------------------------------------------------------------------- */

function encodeVarint(n) {
  const out = [];
  let v = n >>> 0;
  while (v >= 0x80) {
    out.push((v & 0x7f) | 0x80);
    v >>>= 7;
  }
  out.push(v);
  return Buffer.from(out);
}

function protoBytes(fieldNumber, data) {
  const tag = (fieldNumber << 3) | 2; // wire type 2 = length-delimited
  return Buffer.concat([encodeVarint(tag), encodeVarint(data.length), data]);
}

function crxIdToExtensionId(crxId) {
  const alphabet = "abcdefghijklmnop";
  let out = "";
  for (const byte of crxId) {
    out += alphabet[(byte >> 4) & 0x0f] + alphabet[byte & 0x0f];
  }
  return out;
}

function loadOrCreateKeyPair() {
  const envPem = process.env.QX_CRX_KEY_PEM;
  if (envPem && envPem.includes("PRIVATE KEY")) {
    const privateKey = crypto.createPrivateKey(envPem);
    const publicKey = crypto.createPublicKey(privateKey);
    return { privateKey, publicKey, source: "env" };
  }

  const keyDir = path.join(os.homedir(), ".questxploit-keys");
  const keyPath = path.join(keyDir, "crx3-private.pem");
  if (fs.existsSync(keyPath)) {
    const pem = fs.readFileSync(keyPath, "utf8");
    const privateKey = crypto.createPrivateKey(pem);
    const publicKey = crypto.createPublicKey(privateKey);
    return { privateKey, publicKey, source: keyPath };
  }

  fs.mkdirSync(keyDir, { recursive: true });
  const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  const pem = privateKey.export({ type: "pkcs8", format: "pem" });
  fs.writeFileSync(keyPath, pem, { mode: 0o600 });
  return { privateKey, publicKey, source: `generated -> ${keyPath}` };
}

function buildCrx3(zipBuffer, privateKey, publicKey) {
  const publicKeyDer = publicKey.export({ type: "spki", format: "der" });
  const crxId = crypto.createHash("sha256").update(publicKeyDer).digest().subarray(0, 16);

  // SignedData { crx_id = 1 }
  const signedHeaderData = protoBytes(1, crxId);

  // Signing input per Chromium CRX3 spec:
  // "CRX3 SignedData\x00" + uint32le(len(signed_header_data)) + signed_header_data + zip
  const prefix = Buffer.from("CRX3 SignedData\0", "ascii");
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32LE(signedHeaderData.length, 0);
  const toSign = Buffer.concat([prefix, lenBuf, signedHeaderData, zipBuffer]);

  const signature = crypto.sign("RSA-SHA256", toSign, privateKey);

  // Self-verify signature before writing output
  if (!crypto.verify("RSA-SHA256", toSign, publicKey, signature)) {
    throw new Error("CRX3 signature self-verification failed!");
  }

  // AsymmetricKeyProof { public_key = 1, signature = 2 }
  const keyProof = Buffer.concat([protoBytes(1, publicKeyDer), protoBytes(2, signature)]);

  // CrxFileHeader { sha256_with_rsa = 2, signed_header_data = 10000 }
  const header = Buffer.concat([protoBytes(2, keyProof), protoBytes(10000, signedHeaderData)]);

  // Magic "Cr24" + uint32le(3) + uint32le(len(header)) + header + zip
  const preamble = Buffer.alloc(12);
  preamble.write("Cr24", 0, "ascii");
  preamble.writeUInt32LE(3, 4);
  preamble.writeUInt32LE(header.length, 8);

  return {
    buffer: Buffer.concat([preamble, header, zipBuffer]),
    extensionId: crxIdToExtensionId(crxId),
    publicKeyDerLength: publicKeyDer.length,
    signatureLength: signature.length
  };
}

function zipDir(dir, outFile) {
  if (fs.existsSync(outFile)) fs.rmSync(outFile);
  execFileSync("zip", ["-qr", outFile, "."], { cwd: dir, stdio: "inherit" });
}

function sha256(filePath) {
  const data = fs.readFileSync(filePath);
  return crypto.createHash("sha256").update(data).digest("hex");
}

/* -------------------------------------------------------------------------- */
/* Run packaging                                                              */
/* -------------------------------------------------------------------------- */

const chromeDist = path.join(root, "dist/chrome");
const firefoxDist = path.join(root, "dist/firefox");
if (!fs.existsSync(chromeDist) || !fs.existsSync(firefoxDist)) {
  throw new Error("dist/chrome or dist/firefox missing. Run `pnpm build` first.");
}

fs.rmSync(releasesDir, { recursive: true, force: true });
fs.mkdirSync(releasesDir, { recursive: true });

// 1. Temporary zip of dist/chrome -> signed CRX3 (.crx & .nex)
const tmpChromeZip = path.join(os.tmpdir(), `qx-chrome-${Date.now()}.zip`);
zipDir(chromeDist, tmpChromeZip);
const chromeZipBuf = fs.readFileSync(tmpChromeZip);
fs.rmSync(tmpChromeZip, { force: true });

const { privateKey, publicKey, source } = loadOrCreateKeyPair();
const crx = buildCrx3(chromeZipBuf, privateKey, publicKey);

const crxPath = path.join(releasesDir, `questxploit-chromium-v${version}.crx`);
const nexPath = path.join(releasesDir, `questxploit-opera-v${version}.nex`);
fs.writeFileSync(crxPath, crx.buffer);
fs.writeFileSync(nexPath, crx.buffer);

// 2. Firefox / Gecko .xpi (unsigned ZIP with .xpi extension)
const xpiPath = path.join(releasesDir, `questxploit-firefox-v${version}.xpi`);
zipDir(firefoxDist, xpiPath);

// 3. Clean source archive for Mozilla AMO source review
const srcZipPath = path.join(releasesDir, `questxploit-source-v${version}.zip`);
execFileSync(
  "zip",
  [
    "-qr",
    srcZipPath,
    ".",
    "-x",
    "node_modules/*",
    "dist/*",
    "releases/*",
    "crates/*/target/*",
    ".git/*",
    "*.pem"
  ],
  { cwd: root, stdio: "inherit" }
);

console.log(`[pack] signing key: ${source}`);
console.log(`[pack] CRX3 extension ID: ${crx.extensionId}`);
console.log(`[pack] CRX3 proof verified (pubKey=${crx.publicKeyDerLength}B, sig=${crx.signatureLength}B)`);

const artifacts = [crxPath, xpiPath, nexPath, srcZipPath];
for (const a of artifacts) {
  console.log(`[pack] ${path.basename(a)}: ${fs.statSync(a).size.toLocaleString()} B | sha256:${sha256(a)}`);
}
