/**
 * Toglie BIANCO / alone / piano chiaro dal logo.
 * Sorgente: proposta-trasparente-src.jpg (vinile su bianco).
 */
import sharp from "sharp";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const DIR = path.join(ROOT, "scratchpad/logo-vinyls");
const SRC = path.join(DIR, "proposta-trasparente-src.jpg");
const ALT =
  "C:/Users/corva/.cursor/projects/c-Users-corva-Desktop-Vinili-Caff-Bots/assets/vinili-logo-trasparente.jpg";
const srcPath = fs.existsSync(SRC) ? SRC : ALT;
const PUB = path.join(ROOT, "WebSite/public");

const { data, info } = await sharp(srcPath).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
const w = info.width;
const h = info.height;
const rgba = Buffer.from(data);

function idx(x, y) {
  return (y * w + x) * 4;
}

function isBg(r, g, b) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const sat = max - min;
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  // bianco carta
  if (r >= 235 && g >= 235 && b >= 235) return true;
  // grigio chiarissimo / alone soft sotto il disco
  if (lum >= 200 && sat <= 28) return true;
  if (lum >= 185 && sat <= 18) return true;
  // rosa/beige chiarissimo del piano (riflessi caldi sul bianco)
  if (lum >= 210 && r > g - 5 && g > b - 10 && sat < 45) return true;
  return false;
}

// 1) marca background
const bg = new Uint8Array(w * h);
for (let y = 0; y < h; y++) {
  for (let x = 0; x < w; x++) {
    const i = idx(x, y);
    if (isBg(rgba[i], rgba[i + 1], rgba[i + 2])) bg[y * w + x] = 1;
  }
}

// 2) flood fill dai bordi: solo componenti connesse al bordo restano "bg"
const seen = new Uint8Array(w * h);
const q = [];
function push(x, y) {
  if (x < 0 || y < 0 || x >= w || y >= h) return;
  const p = y * w + x;
  if (seen[p] || !bg[p]) return;
  seen[p] = 1;
  q.push(p);
}
for (let x = 0; x < w; x++) {
  push(x, 0);
  push(x, h - 1);
}
for (let y = 0; y < h; y++) {
  push(0, y);
  push(w - 1, y);
}
for (let qi = 0; qi < q.length; qi++) {
  const p = q[qi];
  const x = p % w;
  const y = (p / w) | 0;
  push(x + 1, y);
  push(x - 1, y);
  push(x, y + 1);
  push(x, y - 1);
}

// 3) applica alfa + fringe soft
for (let y = 0; y < h; y++) {
  for (let x = 0; x < w; x++) {
    const p = y * w + x;
    const i = idx(x, y);
    const r = rgba[i];
    const g = rgba[i + 1];
    const b = rgba[i + 2];
    if (seen[p]) {
      rgba[i + 3] = 0;
      rgba[i] = rgba[i + 1] = rgba[i + 2] = 0;
      continue;
    }
    // anti-alias: pixel chiari vicino al bg → alfa ridotto
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const sat = max - min;
    if (lum > 170 && sat < 40) {
      // controlla se ha vicino bg floodato
      let near = false;
      for (let dy = -2; dy <= 2 && !near; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          if (seen[ny * w + nx]) near = true;
        }
      }
      if (near) {
        const a = Math.max(0, Math.min(255, Math.round(((210 - lum) / 50) * 255)));
        rgba[i + 3] = a;
        if (a < 16) {
          rgba[i] = rgba[i + 1] = rgba[i + 2] = 0;
          rgba[i + 3] = 0;
        }
      }
    }
  }
}

const cut = await sharp(rgba, { raw: { width: w, height: h, channels: 4 } }).png().toBuffer();
const trimmed = await sharp(cut).trim({ threshold: 5 }).png().toBuffer();
const meta = await sharp(trimmed).metadata();
const side = Math.max(meta.width || 1, meta.height || 1) + 40;
const left = Math.round((side - meta.width) / 2);
const top = Math.round((side - meta.height) / 2);

await sharp({
  create: {
    width: side,
    height: side,
    channels: 4,
    background: { r: 0, g: 0, b: 0, alpha: 0 },
  },
})
  .composite([{ input: trimmed, left, top }])
  .resize(1024, 1024, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
  .png()
  .toFile(path.join(DIR, "master-trasparente.png"));

// verifica
{
  const { data: d, info: inf } = await sharp(path.join(DIR, "master-trasparente.png"))
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  let whiteish = 0,
    opaque = 0,
    transparent = 0;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 8) {
      transparent++;
      continue;
    }
    opaque++;
    if (d[i] > 240 && d[i + 1] > 240 && d[i + 2] > 240) whiteish++;
  }
  console.log("verify", {
    opaque,
    transparent,
    whiteish,
    pctWhite: ((100 * whiteish) / Math.max(1, opaque)).toFixed(2),
  });
}

const master = path.join(DIR, "master-trasparente.png");
await sharp(master).resize(512, 512).png().toFile(path.join(PUB, "logo-disco.png"));
await sharp(master).resize(512, 512).png().toFile(path.join(PUB, "images/logo-disco.png"));
await sharp(master).resize(256, 256).webp({ quality: 92 }).toFile(path.join(PUB, "logo-disco.webp"));
await sharp(master).resize(80, 80).webp({ quality: 90 }).toFile(path.join(PUB, "logo-disco-80.webp"));

// scacchi di controllo (così si VEDE la trasparenza)
const tile = 32;
const W = 1024,
  H = 1024;
const sc = Buffer.alloc(W * H * 4);
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const on = (((x / tile) | 0) + ((y / tile) | 0)) % 2 === 0;
    const v = on ? 200 : 70;
    const i = (y * W + x) * 4;
    sc[i] = sc[i + 1] = sc[i + 2] = v;
    sc[i + 3] = 255;
  }
}
await sharp(sc, { raw: { width: W, height: H, channels: 4 } })
  .composite([{ input: master, blend: "over" }])
  .png()
  .toFile(path.join(DIR, "check-trasparenza-scacchi.png"));

console.log("ok master-trasparente + logo-disco + check scacchi");
