/**
 * node --import tsx src/Vinili/site/http/siteVisitorIp.test.ts
 */
const assert = require("assert") as typeof import("assert");
const { resolveVisitorIp, isCloudflareEdgeIp } = require("./siteVisitorIp") as typeof import("./siteVisitorIp");

const NGINX = "127.0.0.1";
const USER = "203.0.113.8";
const VICTIM = "198.51.100.23";
const CF_EDGE = "104.16.1.1";

function ip(remote: string, headers: Record<string, string>) {
  return resolveVisitorIp({ remoteAddress: remote, headers });
}

assert.strictEqual(isCloudflareEdgeIp(CF_EDGE), true);
assert.strictEqual(isCloudflareEdgeIp("2606:4700:10::1"), true);
assert.strictEqual(isCloudflareEdgeIp(USER), false);

/* Attraverso Cloudflare: l'header x-vinili-ip fasullo non sceglie l'IP da bannare. */
assert.strictEqual(
  ip(NGINX, {
    "x-real-ip": CF_EDGE,
    "cf-connecting-ip": USER,
    "x-vinili-ip": VICTIM,
  }),
  USER,
);

/* Proxy Pages: cf-connecting-ip è il worker, x-vinili-ip è la persona. */
assert.strictEqual(
  ip(NGINX, {
    "x-real-ip": CF_EDGE,
    "cf-connecting-ip": "172.64.0.5",
    "x-vinili-ip": USER,
  }),
  USER,
);

/* Origine raggiunta senza Cloudflare: non ci si fida degli header scelti dal client. */
assert.strictEqual(
  ip(NGINX, {
    "x-real-ip": "203.0.113.50",
    "cf-connecting-ip": VICTIM,
    "x-vinili-ip": VICTIM,
  }),
  "203.0.113.50",
);

/* Senza X-Real-IP resta cf-connecting-ip, non x-vinili-ip. */
assert.strictEqual(
  ip(NGINX, {
    "cf-connecting-ip": USER,
    "x-vinili-ip": VICTIM,
  }),
  USER,
);

/* Connessione diretta al processo: l'IP del socket, gli header non contano. */
assert.strictEqual(
  ip("9.9.9.9", {
    "cf-connecting-ip": VICTIM,
    "x-vinili-ip": VICTIM,
  }),
  "9.9.9.9",
);

/* IPv4 mappato in IPv6 e header in lista. */
assert.strictEqual(
  ip("::ffff:127.0.0.1", {
    "x-real-ip": "::ffff:104.16.1.1",
    "cf-connecting-ip": ["203.0.113.8, 10.0.0.1"],
    "x-vinili-ip": VICTIM,
  }),
  USER,
);

console.log("siteVisitorIp: ok");
