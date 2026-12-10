import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "..");
const DIR = process.argv[2] || path.join(process.env.TEMP || "/tmp", "vc-hero-webp");

function loadEnv(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/.exec(line);
    if (!m) continue;
    let v = m[2];
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    if (!process.env[m[1]]) process.env[m[1]] = v;
  }
}
loadEnv(path.join(REPO, ".env"));

const require = createRequire(path.join(REPO, "Bots/package.json"));
const built = path.join(REPO, "Bots/build/js/Vinili/site/http/siteCdnMedia.js");
if (!fs.existsSync(built)) {
  console.error("manca siteCdnMedia.js compilato");
  process.exit(1);
}
const cdn = require(built);
if (!cdn.isSiteCdnConfigured()) {
  console.error("R2 non configurato");
  process.exit(2);
}

for (const f of fs.readdirSync(DIR).filter((x) => x.endsWith(".webp"))) {
  const body = fs.readFileSync(path.join(DIR, f));
  const key = `images/${f}`;
  await cdn.putSiteCdnObject(key, body, "image/webp");
  console.log("ok", key, body.length);
}
