/**
 * Rigenera le immagini della scheda Microsoft Store col brand Vinili
 * (viola cosmico + neon, simbolo disco, niente «& Caffè»).
 *
 *   node DesktopTauri/scripts/store-immagini-vinili.mjs
 */
import sharp from "sharp";
import path from "node:path";
import { fileURLToPath } from "node:url";
import fs from "node:fs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const OUT = path.join(ROOT, "DesktopTauri", "store-immagini");
const LOGO_TR = path.join(ROOT, "Grafica", "Logo Vinili", "logo-vinili-1024.png");
const LOGO_BG = path.join(ROOT, "Grafica", "Logo Vinili", "logo-vinili-fondo-scuro-1024.png");

for (const f of [LOGO_TR, LOGO_BG]) {
  if (!fs.existsSync(f)) {
    console.error("manca", f);
    process.exit(1);
  }
}
fs.mkdirSync(OUT, { recursive: true });

const BG_TOP = "#2a1658";
const BG_MID = "#140b28";
const BG_BOT = "#07040f";
const NEON = "#e255ff";
const CREMA = "#f3ecff";
const MUTED = "#b7a3e6";

function bgSvg(w, h) {
  return Buffer.from(`<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <defs>
    <radialGradient id="spot" cx="50%" cy="42%" r="68%">
      <stop offset="0%" stop-color="${BG_TOP}"/>
      <stop offset="45%" stop-color="${BG_MID}"/>
      <stop offset="100%" stop-color="${BG_BOT}"/>
    </radialGradient>
    <linearGradient id="glow" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${NEON}" stop-opacity="0.22"/>
      <stop offset="50%" stop-color="#7b3cff" stop-opacity="0.08"/>
      <stop offset="100%" stop-color="#5fe6ff" stop-opacity="0.12"/>
    </linearGradient>
  </defs>
  <rect width="${w}" height="${h}" fill="url(#spot)"/>
  <rect width="${w}" height="${h}" fill="url(#glow)"/>
  <circle cx="${Math.round(w * 0.18)}" cy="${Math.round(h * 0.2)}" r="${Math.round(Math.min(w, h) * 0.22)}" fill="${NEON}" opacity="0.07"/>
  <circle cx="${Math.round(w * 0.85)}" cy="${Math.round(h * 0.78)}" r="${Math.round(Math.min(w, h) * 0.28)}" fill="#5fe6ff" opacity="0.06"/>
</svg>`);
}

function titleSvg(w, h, { titleY, tagY, titleSize, tagSize, showTag = true }) {
  const tag = showTag
    ? `<text x="50%" y="${tagY}" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="${tagSize}" font-weight="600" letter-spacing="${Math.max(4, Math.round(tagSize * 0.28))}" fill="${MUTED}">COMMUNITY · MUSICA · GIOCHI</text>`
    : "";
  return Buffer.from(`<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <text x="50%" y="${titleY}" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="${titleSize}" font-weight="700" letter-spacing="${Math.max(2, Math.round(titleSize * 0.12))}" fill="${CREMA}">VINILI</text>
  ${tag}
</svg>`);
}

async function compose({ name, w, h, logoSize, logoTop, titleY, tagY, titleSize, tagSize, showTag = true, iconOnly = false }) {
  const layers = [{ input: bgSvg(w, h), top: 0, left: 0 }];
  if (iconOnly) {
    const icon = await sharp(LOGO_BG).resize(w, h, { fit: "cover" }).png().toBuffer();
    await sharp(icon).png().toFile(path.join(OUT, name));
    console.log("ok", name, w, h);
    return;
  }
  const logo = await sharp(LOGO_TR)
    .resize(logoSize, logoSize, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer();
  layers.push({ input: logo, left: Math.round((w - logoSize) / 2), top: logoTop });
  layers.push({
    input: await sharp(titleSvg(w, h, { titleY, tagY, titleSize, tagSize, showTag })).png().toBuffer(),
    top: 0,
    left: 0,
  });
  await sharp({
    create: { width: w, height: h, channels: 4, background: { r: 7, g: 4, b: 15, alpha: 1 } },
  })
    .composite(layers)
    .png()
    .toFile(path.join(OUT, name));
  console.log("ok", name, w, h);
}

/* Icone Store (logo pieno su fondo scuro) */
await compose({ name: "icona-300x300.png", w: 300, h: 300, iconOnly: true });
await compose({ name: "icona-150x150.png", w: 150, h: 150, iconOnly: true });
await compose({ name: "icona-71x71.png", w: 71, h: 71, iconOnly: true });

/* Box art 1:1 */
await compose({
  name: "box-art-1x1-1080x1080.png",
  w: 1080,
  h: 1080,
  logoSize: 620,
  logoTop: 140,
  titleY: 860,
  tagY: 940,
  titleSize: 92,
  tagSize: 28,
});

/* Hero 16:9 */
await compose({
  name: "hero-16x9-1920x1080.png",
  w: 1920,
  h: 1080,
  logoSize: 560,
  logoTop: 120,
  titleY: 820,
  tagY: 910,
  titleSize: 88,
  tagSize: 30,
});

/* Poster 9:16 */
await compose({
  name: "poster-9x16-1440x2160.png",
  w: 1440,
  h: 2160,
  logoSize: 780,
  logoTop: 360,
  titleY: 1400,
  tagY: 1520,
  titleSize: 110,
  tagSize: 34,
});

console.log("fatto →", path.relative(ROOT, OUT));
