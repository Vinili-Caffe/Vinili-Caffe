/**
 * Durante il cutover: CDN + API restano su vinili.xyz (funzionanti),
 * mentre www/apex/link Discord restano vinili.xyz.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const SKIP = new Set(["node_modules", ".next", "out", ".cache", ".wrangler", "archivio", "build", "target", ".git", "Video", "seo", "dist", "dist-store"]);
const EXT = new Set([".ts", ".tsx", ".js", ".mjs", ".cjs", ".json", ".html", ".css", ".md", ".rs", ".toml", ".yml", ".yaml", ".txt", ".xml", ".webmanifest", ".example", ".sh", ".ps1"]);
const SKIP_FILES = [
  /[\\/]Scripts[\\/]dominio\.mjs$/,
  /[\\/]Scripts[\\/]cloudflare[\\/]_cdn-api-to-old\.mjs$/,
  /[\\/]Scripts[\\/]cloudflare[\\/]_activate-redirect/,
  /package-lock\.json$/,
];

function isEnv(name) {
  return name === ".env" || name.startsWith(".env.");
}

let files = 0;
let hits = 0;

function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (!SKIP.has(e.name)) walk(p);
      continue;
    }
    if (isEnv(e.name)) {
      fix(p);
      continue;
    }
    if (!EXT.has(path.extname(e.name).toLowerCase())) continue;
    if (SKIP_FILES.some((r) => r.test(p))) continue;
    fix(p);
  }
}

function fix(p) {
  let t = fs.readFileSync(p, "utf8");
  const before = t;
  t = t.replaceAll("cdn.vinili.xyz", "cdn.vinili.xyz");
  t = t.replaceAll("api.vinili.xyz", "api.vinili.xyz");
  if (t === before) return;
  const n = (before.match(/cdn\.vinili\.xyz|api\.vinili\.xyz/g) || []).length;
  files += 1;
  hits += n;
  for (let i = 0; i < 8; i++) {
    try {
      fs.writeFileSync(p, t);
      break;
    } catch (e) {
      if (i === 7) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 150);
    }
  }
  console.log(String(n).padStart(4), path.relative(ROOT, p));
}

walk(ROOT);
console.log(`ok: ${hits} sostituzioni in ${files} file`);
