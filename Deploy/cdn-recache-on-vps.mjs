#!/usr/bin/env node
/**
 * Rimette su R2 gli oggetti della CDN *identici* (scaricati dalla CDN stessa) ma con
 * Cache-Control lungo (default di putSiteCdnObject: public, max-age=31536000, immutable).
 * Serve per i file caricati senza cache-control (PageSpeed: «durata della cache inefficiente»).
 * Non usa copie su disco: il contenuto resta quello pubblicato.
 *
 * Uso sulla VPS:  node cdn-recache-on-vps.mjs keys.txt      (una key per riga, es. images/hero.jpg)
 *                 PROVA=1 node cdn-recache-on-vps.mjs keys.txt
 */
import { createRequire } from "node:module";
import fs from "node:fs";

const require = createRequire(import.meta.url);
const DRY = String(process.env.PROVA || "").trim() === "1";

function loadEnvFile(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/.exec(line);
    if (!m) continue;
    let v = m[2];
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    if (!process.env[m[1]]) process.env[m[1]] = v;
  }
}
loadEnvFile("/opt/bot/.env");
loadEnvFile("/opt/bot/.env.r2");

const modPath = process.env.VC_CDN_MEDIA_JS || "/opt/bot/bots-ts/src/Vinili/site/http/siteCdnMedia.js";
const cdn = require(modPath);
if (!cdn.isSiteCdnConfigured()) {
  console.error("R2 non configurato");
  process.exit(2);
}

const list = process.argv[2];
const keys = fs
  .readFileSync(list, "utf8")
  .split(/\r?\n/)
  .map((s) => s.trim().replace(/^\/+/, ""))
  .filter(Boolean);

let ok = 0;
let skip = 0;
let fail = 0;
for (const key of keys) {
  const url = cdn.cdnUrlForKey(key);
  const r = await fetch(url, { headers: { "user-agent": "vc-cdn-recache" } }).catch(() => null);
  if (!r || !r.ok) {
    skip += 1;
    console.log(`  salto ${key} (${r ? r.status : "rete"})`);
    continue;
  }
  if (/max-age=\d{7,}/.test(r.headers.get("cache-control") || "")) {
    skip += 1;
    continue;
  }
  const buf = Buffer.from(await r.arrayBuffer());
  const type = r.headers.get("content-type") || cdn.guessContentType(key);
  if (DRY) {
    console.log(`  (prova) ${key} ${buf.length}B ${type}`);
    continue;
  }
  const res = await cdn.putSiteCdnObject(key, buf, type);
  if (res && res.ok) {
    ok += 1;
    if (ok <= 5 || ok % 50 === 0) console.log(`  ok ${key}`);
  } else {
    fail += 1;
    console.warn(`  FAIL ${key}: ${(res && (res.reason || res.status)) || "?"}`);
  }
}
console.log(`${DRY ? "prova" : "fatto"} ok=${ok} saltati=${skip} falliti=${fail}`);
process.exit(fail ? 1 : 0);
