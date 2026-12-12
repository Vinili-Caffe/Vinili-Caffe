#!/usr/bin/env node
/**
 * Carica un file grande su R2 in streaming (UNSIGNED-PAYLOAD).
 * Uso: node Deploy/upload-r2-file.mjs <path-locale> <chiave-cdn>
 * Es: node Deploy/upload-r2-file.mjs "./film.mp4" images/seratafilm/limpero-colpisce-ancora.mp4
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import https from "node:https";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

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
for (const f of [path.join(ROOT, ".env"), path.join(ROOT, "Bots", ".env")]) loadEnvFile(f);

const localPath = path.resolve(process.argv[2] || "");
const key = String(process.argv[3] || "")
  .replace(/\\/g, "/")
  .replace(/^\/+/, "");
if (!localPath || !key || !fs.existsSync(localPath)) {
  console.error("Uso: node Deploy/upload-r2-file.mjs <file> <chiave>");
  process.exit(1);
}

const accountId = process.env.VC_R2_ACCOUNT_ID || process.env.R2_ACCOUNT_ID || "";
const accessKeyId = process.env.VC_R2_ACCESS_KEY_ID || "";
const secretAccessKey = process.env.VC_R2_SECRET_ACCESS_KEY || "";
const bucket = process.env.VC_R2_BUCKET || "vc-media";
const origin = (process.env.VC_PHOTOS_CDN_ORIGIN || "https://cdn.vinili.xyz").replace(/\/+$/, "");
if (!accountId || !accessKeyId || !secretAccessKey) {
  console.error("Mancano VC_R2_* in .env");
  process.exit(2);
}

const host = `${accountId}.r2.cloudflarestorage.com`;
const st = fs.statSync(localPath);
const contentType =
  path.extname(localPath).toLowerCase() === ".mp4" ? "video/mp4" : "application/octet-stream";
const cacheControl = "public, max-age=31536000, immutable";

function hmac(keyBuf, data) {
  return crypto.createHmac("sha256", keyBuf).update(data, "utf8").digest();
}
function sha256Hex(s) {
  return crypto.createHash("sha256").update(s, "utf8").digest("hex");
}

const now = new Date();
const amz = now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
const day = amz.slice(0, 8);
const payloadHash = "UNSIGNED-PAYLOAD";
const canonicalUri = `/${bucket}/${key.split("/").map(encodeURIComponent).join("/")}`;
const canonicalHeaders =
  `cache-control:${cacheControl}\n` +
  `content-type:${contentType}\n` +
  `host:${host}\n` +
  `x-amz-content-sha256:${payloadHash}\n` +
  `x-amz-date:${amz}\n`;
const signedHeaders = "cache-control;content-type;host;x-amz-content-sha256;x-amz-date";
const canonicalRequest = ["PUT", canonicalUri, "", canonicalHeaders, signedHeaders, payloadHash].join("\n");
const credentialScope = `${day}/auto/s3/aws4_request`;
const stringToSign = ["AWS4-HMAC-SHA256", amz, credentialScope, sha256Hex(canonicalRequest)].join("\n");
const kDate = hmac(`AWS4${secretAccessKey}`, day);
const kRegion = hmac(kDate, "auto");
const kService = hmac(kRegion, "s3");
const kSigning = hmac(kService, "aws4_request");
const signature = crypto.createHmac("sha256", kSigning).update(stringToSign, "utf8").digest("hex");
const authorization =
  `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${credentialScope}, ` +
  `SignedHeaders=${signedHeaders}, Signature=${signature}`;

console.log(`→ R2 ${key} (${(st.size / 1e6).toFixed(1)} MB)`);

await new Promise((resolve, reject) => {
  const req = https.request(
    {
      host,
      method: "PUT",
      path: canonicalUri,
      headers: {
        "cache-control": cacheControl,
        "content-type": contentType,
        host,
        "x-amz-content-sha256": payloadHash,
        "x-amz-date": amz,
        authorization,
        "content-length": String(st.size),
      },
    },
    (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => {
        const body = Buffer.concat(chunks).toString("utf8");
        if (res.statusCode >= 200 && res.statusCode < 300) {
          console.log(`✔ ${origin}/${key}`);
          resolve();
        } else {
          reject(new Error(`HTTP ${res.statusCode}: ${body.slice(0, 400)}`));
        }
      });
    },
  );
  req.on("error", reject);
  const stream = fs.createReadStream(localPath);
  let sent = 0;
  let lastLog = 0;
  stream.on("data", (chunk) => {
    sent += chunk.length;
    if (sent - lastLog > 50 * 1024 * 1024) {
      lastLog = sent;
      console.log(`  … ${(sent / 1e6).toFixed(0)} / ${(st.size / 1e6).toFixed(0)} MB`);
    }
  });
  stream.on("error", reject);
  stream.pipe(req);
});
