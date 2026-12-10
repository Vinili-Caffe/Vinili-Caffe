/**
 * IP del visitatore dietro nginx locale.
 *
 * cf-connecting-ip lo scrive Cloudflare: chi passa da lì non può sostituirlo.
 * x-vinili-ip lo aggiunge il proxy del sito (Pages) quando la richiesta in uscita
 * ha come cf-connecting-ip un IP di Cloudflare (il worker), non la persona.
 * Un client può però mandare x-vinili-ip da solo. Se lo si legge prima di
 * cf-connecting-ip, un account già bloccato sceglie l'IP di qualcun altro e
 * il ban IP chiude il sito a quell'indirizzo.
 *
 * X-Real-IP = $remote_addr di nginx. Se è un IP di Cloudflare, la richiesta
 * è davvero passata da Cloudflare e cf-connecting-ip è autentico. Se è un IP
 * pubblico qualsiasi, nginx è stato raggiunto direttamente: gli header
 * cf-connecting-ip e x-vinili-ip li ha scritti il client.
 */
const { isPrivateOrLocalIp } = require("../../../shared/http/publicUrlGuard") as typeof import("../../../shared/http/publicUrlGuard");

/** https://www.cloudflare.com/ips-v4 e ips-v6 (10 dic 2026). */
const CF_V4: Array<[string, number]> = [
  ["173.245.48.0", 20],
  ["103.21.244.0", 22],
  ["103.22.200.0", 22],
  ["103.31.4.0", 22],
  ["141.101.64.0", 18],
  ["108.162.192.0", 18],
  ["190.93.240.0", 20],
  ["188.114.96.0", 20],
  ["197.234.240.0", 22],
  ["198.41.128.0", 17],
  ["162.158.0.0", 15],
  ["104.16.0.0", 13],
  ["104.24.0.0", 14],
  ["172.64.0.0", 13],
  ["131.0.72.0", 22],
];

const CF_V6: Array<[string, number]> = [
  ["2400:cb00::", 32],
  ["2606:4700::", 32],
  ["2803:f800::", 32],
  ["2405:b500::", 32],
  ["2405:8100::", 32],
  ["2a06:98c0::", 29],
  ["2c0f:f248::", 32],
];

function normalizeIp(raw?: unknown): string {
  return String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, "")
    .replace(/^::ffff:/, "");
}

function headerIp(headers?: Record<string, unknown> | null, name?: string): string {
  if (!headers || !name) return "";
  const raw = headers[name] ?? headers[name.toLowerCase()];
  const first = Array.isArray(raw) ? raw[0] : raw;
  return normalizeIp(String(first || "").split(",")[0]);
}

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  let n = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const octet = Number(part);
    if (octet > 255) return null;
    n = (n * 256 + octet) >>> 0;
  }
  return n;
}

function ipv4InCidr(ip: string, base: string, bits: number): boolean {
  const addr = ipv4ToInt(ip);
  const network = ipv4ToInt(base);
  if (addr == null || network == null) return false;
  if (bits <= 0) return true;
  if (bits >= 32) return addr === network;
  const mask = (0xffffffff << (32 - bits)) >>> 0;
  return (addr & mask) === (network & mask);
}

function expandIpv6(ip: string): bigint | null {
  if (!ip || ip.includes(".")) return null;
  const halves = ip.split("::");
  if (halves.length > 2) return null;
  const parseGroups = (side: string) => (side ? side.split(":").filter(Boolean) : []);
  const left = parseGroups(halves[0] || "");
  const right = halves.length === 2 ? parseGroups(halves[1] || "") : [];
  if (halves.length === 1 && left.length !== 8) return null;
  const missing = 8 - left.length - right.length;
  if (missing < 0) return null;
  const groups = halves.length === 2 ? [...left, ...Array(missing).fill("0"), ...right] : left;
  if (groups.length !== 8) return null;
  let n = 0n;
  for (const group of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(group)) return null;
    n = (n << 16n) + BigInt(parseInt(group, 16));
  }
  return n;
}

function ipv6InCidr(ip: string, base: string, bits: number): boolean {
  const addr = expandIpv6(ip);
  const network = expandIpv6(base);
  if (addr == null || network == null) return false;
  if (bits <= 0) return true;
  if (bits >= 128) return addr === network;
  const shift = 128n - BigInt(bits);
  return addr >> shift === network >> shift;
}

function isCloudflareEdgeIp(ip?: unknown): boolean {
  const n = normalizeIp(ip);
  if (!n) return false;
  if (n.includes(":")) return CF_V6.some(([base, bits]) => ipv6InCidr(n, base, bits));
  return CF_V4.some(([base, bits]) => ipv4InCidr(n, base, bits));
}

/** IP di una persona, non loopback, rete privata o anycast di Cloudflare. */
function publicVisitorIp(ip?: unknown): string {
  const n = normalizeIp(ip);
  if (!n || n === "127.0.0.1" || n === "::1") return "";
  if (isPrivateOrLocalIp(n) || isCloudflareEdgeIp(n)) return "";
  return n;
}

function resolveVisitorIp(input?: { remoteAddress?: unknown; headers?: Record<string, unknown> | null }): string {
  const remote = normalizeIp(input?.remoteAddress);
  const headers = input?.headers || {};
  if (!remote || !isPrivateOrLocalIp(remote)) return remote;

  const cf = headerIp(headers, "cf-connecting-ip");
  const vinili = headerIp(headers, "x-vinili-ip");
  const real = headerIp(headers, "x-real-ip");

  /* nginx ha visto Cloudflare: cf-connecting-ip è della persona, salvo quando è il worker. */
  if (isCloudflareEdgeIp(real)) {
    return publicVisitorIp(cf) || publicVisitorIp(vinili) || remote;
  }
  /* Collegamento diretto a nginx, oppure X-Real-IP già l'IP della persona. */
  return publicVisitorIp(real) || publicVisitorIp(cf) || remote;
}

function clientIpFromRequest(req?: { socket?: { remoteAddress?: unknown }; headers?: Record<string, unknown> | null }): string {
  return resolveVisitorIp({
    remoteAddress: req?.socket?.remoteAddress,
    headers: req?.headers || {},
  });
}

export = {
  isCloudflareEdgeIp,
  resolveVisitorIp,
  clientIpFromRequest,
};
