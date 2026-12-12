/**
 * Quando vinili.xyz è active su Cloudflare:
 *  - attacca cdn.vinili.xyz a R2
 *  - mette il redirect 301 da vinili.xyz → www.vinili.xyz
 *
 * Uso: node Scripts/cloudflare/_activate-redirect-quando-pronto.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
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
loadEnv(path.join(ROOT, ".env"));

const TOKEN = String(process.env.CLOUDFLARE_API_TOKEN || process.env.CF_ZONE_DNS_TOKEN || "").trim();
const ACCOUNT = "63a96b84a8d757e3ce9dcb092b658a7b";
const NEW_ZONE = "d84a31ca5867aab6c994f781b94bd964";
const OLD_ZONE = "0bbc170e5ca7601a044e273910b46dd8";
const BUCKET = "vc-media";

async function cf(p, { method = "GET", body } = {}) {
  const res = await fetch(`https://api.cloudflare.com/client/v4${p}`, {
    method,
    headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.success === false) {
    throw new Error(`${method} ${p}: ${data?.errors?.[0]?.message || res.statusText}`);
  }
  return data;
}

const zone = await cf(`/zones/${NEW_ZONE}`);
console.log(`vinili.xyz: ${zone.result.status}`);
if (zone.result.status !== "active") {
  console.error("Zona non ancora active. Imposta i NS su OVH:");
  for (const ns of zone.result.name_servers || []) console.error(`  · ${ns}`);
  process.exit(2);
}

try {
  await cf(`/accounts/${ACCOUNT}/r2/buckets/${BUCKET}/domains/custom`, {
    method: "POST",
    body: { domain: "cdn.vinili.xyz", zoneId: NEW_ZONE, enabled: true },
  });
  console.log("R2 custom domain: cdn.vinili.xyz");
} catch (e) {
  console.warn(`R2 CDN: ${e.message}`);
}

const oldRoutes = await cf(`/zones/${OLD_ZONE}/workers/routes`);
for (const r of oldRoutes.result || []) {
  if (r.script === "viniliecaffe-www-pages" && /viniliecaffe\.it/.test(r.pattern)) {
    await cf(`/zones/${OLD_ZONE}/workers/routes/${r.id}`, { method: "DELETE" });
    console.log(`tolto route ${r.pattern} (www-pages)`);
  }
}
for (const pattern of ["www.vinili.xyz/*", "vinili.xyz/*"]) {
  const exists = (oldRoutes.result || []).find((r) => r.pattern === pattern && r.script === "vinili-vecchio-dominio");
  if (exists) {
    console.log(`redirect già su ${pattern}`);
    continue;
  }
  await cf(`/zones/${OLD_ZONE}/workers/routes`, {
    method: "POST",
    body: { pattern, script: "vinili-vecchio-dominio" },
  });
  console.log(`redirect attivo: ${pattern} → www.vinili.xyz`);
}

console.log("ok");
