/**
 * Setup completo zona vinili.xyz: DNS, Pages custom domains, api/cdn, redirect vecchio.
 * Uso: node Scripts/cloudflare/_setup-vinili-xyz.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const ACCOUNT = "63a96b84a8d757e3ce9dcb092b658a7b";
const PROJECT = "viniliecaffe-sito";
const NEW = "vinili.xyz";
const OLD = "vinili.xyz";
const PAGES_TARGET = `${PROJECT}.pages.dev`;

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

const API_TOKEN = String(process.env.CLOUDFLARE_API_TOKEN || process.env.CF_API_TOKEN || "").trim();
const DNS_TOKEN = String(process.env.CF_ZONE_DNS_TOKEN || API_TOKEN || "").trim();
if (!API_TOKEN && !DNS_TOKEN) {
  console.error("Manca CLOUDFLARE_API_TOKEN / CF_ZONE_DNS_TOKEN");
  process.exit(1);
}

async function cf(token, p, { method = "GET", body } = {}) {
  const res = await fetch(`https://api.cloudflare.com/client/v4${p}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok && data.success !== false, status: res.status, data };
}

function errMsg(data) {
  return data?.errors?.[0]?.message || data?.errors?.[0]?.code || "cf_error";
}

async function findZone(token, name) {
  const r = await cf(token, `/zones?name=${encodeURIComponent(name)}`);
  if (!r.ok) throw new Error(`zones ${name}: ${errMsg(r.data)}`);
  return r.data.result?.[0] || null;
}

async function ensureZone(token) {
  let z = await findZone(token, NEW);
  if (z) {
    console.log(`Zona ${NEW}: ${z.id} (${z.status})`);
    return z;
  }
  console.log(`Creo zona ${NEW}…`);
  const created = await cf(token, "/zones", {
    method: "POST",
    body: { name: NEW, account: { id: ACCOUNT }, type: "full", jump_start: true },
  });
  if (!created.ok) throw new Error(`create zone: ${errMsg(created.data)}`);
  z = created.data.result;
  console.log(`Zona creata: ${z.id}`);
  console.log(`Nameserver da impostare al registrar:`);
  for (const ns of z.name_servers || []) console.log(`  · ${ns}`);
  return z;
}

async function listDns(token, zoneId) {
  const out = [];
  let page = 1;
  for (;;) {
    const r = await cf(token, `/zones/${zoneId}/dns_records?per_page=100&page=${page}`);
    if (!r.ok) throw new Error(`dns list: ${errMsg(r.data)}`);
    out.push(...(r.data.result || []));
    const info = r.data.result_info || {};
    if (page >= (info.total_pages || 1)) break;
    page += 1;
  }
  return out;
}

async function upsertDns(token, zoneId, { type, name, content, proxied = true, ttl = 1 }) {
  const fqdn = name.includes(NEW) || name.includes(OLD) ? name : name === "@" ? NEW : `${name}.${NEW}`;
  const all = await listDns(token, zoneId);
  const existing = all.filter((x) => String(x.name).toLowerCase() === fqdn.toLowerCase() && x.type === type);
  const body = { type, name: fqdn === NEW ? NEW : fqdn, content, proxied: type === "CNAME" || type === "A" || type === "AAAA" ? proxied : false, ttl };
  if (type === "TXT" || type === "MX" || type === "NS") body.proxied = undefined;

  if (existing.length) {
    const cur = existing[0];
    if (String(cur.content).toLowerCase() === String(content).toLowerCase() && Boolean(cur.proxied) === Boolean(body.proxied)) {
      console.log(`DNS ok ${type} ${fqdn} → ${content}`);
      return cur;
    }
    const r = await cf(token, `/zones/${zoneId}/dns_records/${cur.id}`, { method: "PATCH", body });
    if (!r.ok) throw new Error(`dns patch ${fqdn}: ${errMsg(r.data)}`);
    console.log(`DNS aggiornato ${type} ${fqdn} → ${content}`);
    return r.data.result;
  }
  const r = await cf(token, `/zones/${zoneId}/dns_records`, { method: "POST", body });
  if (!r.ok) throw new Error(`dns create ${fqdn}: ${errMsg(r.data)}`);
  console.log(`DNS creato ${type} ${fqdn} → ${content}`);
  return r.data.result;
}

async function copySubdomainTargets(dnsToken) {
  const oldZ = await findZone(dnsToken, OLD);
  if (!oldZ) {
    console.warn(`Zona vecchia ${OLD} non trovata — api/cdn da impostare a mano`);
    return { api: null, cdn: null, beta: null };
  }
  const recs = await listDns(dnsToken, oldZ.id);
  const pick = (host) => {
    const hits = recs.filter((r) => String(r.name).toLowerCase() === host.toLowerCase());
    const pref = hits.find((r) => r.type === "CNAME") || hits.find((r) => r.type === "A") || hits[0];
    return pref || null;
  };
  return {
    api: pick(`api.${OLD}`),
    cdn: pick(`cdn.${OLD}`),
    beta: pick(`beta.${OLD}`),
    www: pick(`www.${OLD}`),
    apex: pick(OLD),
  };
}

async function ensurePagesDomains(token) {
  const list = await cf(token, `/accounts/${ACCOUNT}/pages/projects/${PROJECT}/domains`);
  if (!list.ok) {
    console.warn(`Pages domains list: ${errMsg(list.data)} (status ${list.status})`);
    // prova col DNS token
    const list2 = await cf(DNS_TOKEN, `/accounts/${ACCOUNT}/pages/projects/${PROJECT}/domains`);
    if (!list2.ok) throw new Error(`Pages domains: ${errMsg(list2.data)}`);
    return ensurePagesDomainsWith(DNS_TOKEN, list2.data);
  }
  return ensurePagesDomainsWith(token, list.data);
}

async function ensurePagesDomainsWith(token, listData) {
  const have = new Set((listData.result || []).map((d) => String(d.name || "").toLowerCase()));
  for (const name of [`www.${NEW}`, NEW]) {
    if (have.has(name.toLowerCase())) {
      console.log(`Pages domain già collegato: ${name}`);
      continue;
    }
    const r = await cf(token, `/accounts/${ACCOUNT}/pages/projects/${PROJECT}/domains`, {
      method: "POST",
      body: { name },
    });
    if (!r.ok) console.warn(`Pages domain ${name}: ${errMsg(r.data)}`);
    else console.log(`Pages domain aggiunto: ${name} (${r.data.result?.status || "pending"})`);
  }
}

async function main() {
  console.log("== verifica token ==");
  for (const [label, t] of [
    ["CLOUDFLARE_API_TOKEN", API_TOKEN],
    ["CF_ZONE_DNS_TOKEN", DNS_TOKEN],
  ]) {
    if (!t) continue;
    const v = await cf(t, "/user/tokens/verify");
    console.log(`${label}: ${v.ok ? v.data.result?.status : errMsg(v.data)}`);
  }

  const zoneTok = DNS_TOKEN || API_TOKEN;
  const zone = await ensureZone(zoneTok);
  console.log(`Nameserver: ${(zone.name_servers || []).join(", ") || "(n/d)"}`);

  console.log("\n== template dal vecchio dominio ==");
  const tmpl = await copySubdomainTargets(zoneTok);
  for (const [k, r] of Object.entries(tmpl)) {
    if (r) console.log(`  ${k}: ${r.type} ${r.name} → ${r.content} (proxied=${r.proxied})`);
    else console.log(`  ${k}: (assente)`);
  }

  console.log("\n== DNS nuovo dominio ==");
  // www + apex → Pages (CNAME flattening su apex)
  await upsertDns(zoneTok, zone.id, { type: "CNAME", name: "www", content: PAGES_TARGET, proxied: true });
  await upsertDns(zoneTok, zone.id, { type: "CNAME", name: "@", content: PAGES_TARGET, proxied: true });

  for (const sub of ["api", "cdn", "beta"]) {
    const src = tmpl[sub];
    if (!src) {
      console.warn(`Skip ${sub}.${NEW}: niente template su ${OLD}`);
      continue;
    }
    await upsertDns(zoneTok, zone.id, {
      type: src.type,
      name: sub,
      content: src.content,
      proxied: Boolean(src.proxied),
    });
  }

  console.log("\n== Pages custom domains ==");
  try {
    await ensurePagesDomains(API_TOKEN || DNS_TOKEN);
  } catch (e) {
    console.warn(String(e.message || e));
  }

  console.log("\n== redirect worker vecchio dominio ==");
  const env = { ...process.env, CLOUDFLARE_ACCOUNT_ID: ACCOUNT };
  if (API_TOKEN) env.CLOUDFLARE_API_TOKEN = API_TOKEN;
  const win = process.platform === "win32";
  const args = ["--yes", "wrangler@4", "deploy", "-c", "Scripts/cloudflare/wrangler.vecchio-dominio.toml"];
  const r = win
    ? spawnSync(`npx ${args.map((a) => `"${a}"`).join(" ")}`, {
        cwd: ROOT,
        env,
        shell: true,
        stdio: "inherit",
        windowsHide: true,
      })
    : spawnSync("npx", args, { cwd: ROOT, env, stdio: "inherit" });
  if (r.status !== 0) {
    console.warn("Deploy redirect worker fallito — riprova da Dashboard o con token Workers Edit");
  }

  console.log("\n== hardening zona nuova ==");
  process.env.CF_ZONE_NAME = NEW;
  process.env.CF_ZONE_ID = zone.id;
  process.env.CF_API_TOKEN = zoneTok;
  const hard = spawnSync(process.execPath, ["Scripts/cloudflare/apply-edge-hardening.mjs"], {
    cwd: ROOT,
    env: process.env,
    stdio: "inherit",
  });
  if (hard.status !== 0) console.warn("Hardening: incompleto (permessi token?)");

  // ristampa NS
  const fresh = await findZone(zoneTok, NEW);
  console.log("\n== riepilogo ==");
  console.log(`Zona ${NEW}: ${fresh?.status}`);
  console.log(`NS: ${(fresh?.name_servers || []).join(", ")}`);
  console.log(`Pages: https://${PAGES_TARGET}`);
  console.log(`Sito: https://www.${NEW}/`);
  if (fresh?.status !== "active") {
    console.log("\nATTENZIONE: finché i nameserver al registrar non puntano a Cloudflare, il dominio non risolve.");
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
