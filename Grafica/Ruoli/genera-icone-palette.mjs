#!/usr/bin/env node
/**
 * Ritinteggia SOLO i pixel crema/caffè/bronzo delle icone 3D originali.
 * I colori già vivi (blu, verde, rosso…) restano. Più varietà di accenti per ruolo.
 * Custom/vanity: non toccare (si copiano originali).
 *
 * node Grafica/Ruoli/genera-icone-palette.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CURRENT = path.join(__dirname, "current");
const OUT = path.join(__dirname, "nuove");
const META = JSON.parse(fs.readFileSync(path.join(CURRENT, "meta.json"), "utf8"));

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

function cleanName(name) {
  return String(name || "")
    .replace(/^༄\s*/u, "")
    .trim();
}

const VANITY_RE =
  /hello kitty|mymelody|pocoyo|sukuna|wookiee|gigachad|good vibes|kingcheese|trio random|grizzly|rhinedottir|hornett|poetessa|ninja|mario judah|alone|polaris|leyarko|goat$|slitta|poison girl|metalhead|aura battle|moon is beautiful/i;

/** Accenti diversi per famiglia — NON tutti viola. */
function accentHue(name) {
  const n = cleanName(name).toLowerCase();
  if (/vinili|og|music|nocturn|vinyl/.test(n)) return 300; /* fucsia brand */
  if (/console|verified.*he|he\/him|nord|blues|jazz|cyan/.test(n)) return 188;
  if (/groove|vip\+|donator|she\/her|pink|pop|rap|famous/.test(n)) return 325;
  if (/admin|high staff|director|founder|manager/.test(n)) return 280;
  if (/moderator|helper|staff|blogger|partner/.test(n)) return 265;
  if (/booster|rocket|propulsor|catalyst|promoter|follower/.test(n)) return 310;
  if (/christmas|tree|santalore|green|sud|reggae|cooking|sports|unverified/.test(n)) return 150;
  if (/star wars|republic|separat|saber|bounty|valorant|cod/.test(n)) return 0;
  if (/hogwarts|wand|1st place|mvp|patron|guilded|veteran|stammgast|anniversary|gold|trophy|top /.test(n)) return 42;
  if (/gaming|fortnite|minecraft|league|roblox|gta|among|osu|sims|brawl|genshin|minigame|royale/.test(n)) return 210;
  if (/metal|rock(?!et)/.test(n)) return 10;
  if (/indie|explorer|scout|rookie|tracker|achiver|mentor|vanguard|strategist/.test(n)) return 165;
  if (/vip$|fan|supporter|birthday|cake/.test(n)) return 330;
  if (/gemini|libra|estero|centro|they/.test(n)) return 255;
  if (/aries|leo|scorpio|sagittarius/.test(n)) return 20;
  if (/taurus|capricorn|virgo|cancer|pisces|aquarius/.test(n)) return 175;
  if (/muted|dms closed/.test(n)) return 350;
  if (/voter|ballot|news|events|bump|revive|picperms|social|ask|dms open|member|new user/.test(n)) return 200;
  if (/photograph|camera|drawing|brush|anime|films|reading|writing|pen/.test(n)) return 290;
  if (/funk|boombox|headphones|nocturnes/.test(n)) return 315;
  /* hash stabile → varietà anche tra simili */
  let h = 0;
  for (const ch of n) h = (h * 33 + ch.charCodeAt(0)) | 0;
  return Math.abs(h) % 360;
}

function hslToRgb(h, s, l) {
  h = ((h % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return {
    r: Math.round((r + m) * 255),
    g: Math.round((g + m) * 255),
    b: Math.round((b + m) * 255),
  };
}

function rgbToHsl(r, g, b) {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
  else if (max === g) h = ((b - r) / d + 2) * 60;
  else h = ((r - g) / d + 4) * 60;
  return { h, s, l };
}

/** Solo crema / caffè / bronzo / beige caldo. */
function isCoffeeCream(r, g, b, hsl) {
  const warmth = r - b;
  const yellow = Math.min(r, g) - b;
  /* beige / crema chiaro */
  if (hsl.l > 0.45 && hsl.s < 0.45 && warmth > 5 && r > 90 && g > 70) return true;
  /* marrone / caramello / bronzo */
  if (hsl.h >= 8 && hsl.h <= 55 && hsl.s > 0.12 && hsl.l > 0.12 && hsl.l < 0.78) return true;
  /* monotono caldo (marrone desaturato) */
  if (warmth > 18 && yellow > 8 && hsl.s > 0.06 && hsl.l > 0.15 && hsl.l < 0.75 && b < r * 0.92) return true;
  /* gold-ish bronze highlights */
  if (hsl.h >= 30 && hsl.h <= 55 && hsl.s > 0.2 && r > 120 && g > 80 && b < 120) return true;
  return false;
}

async function processIcon(srcPath, destPath, { hue, passthrough }) {
  if (passthrough) {
    /* solo sfondo nero → trasparente, niente ritinteggio */
    const { data, info } = await sharp(srcPath).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const out = Buffer.from(data);
    for (let i = 0; i < out.length; i += 4) {
      const r = out[i];
      const g = out[i + 1];
      const b = out[i + 2];
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      if (max < 20 || (max < 34 && max - min < 8 && lum < 26)) out[i + 3] = 0;
      else if (max < 46 && max - min < 10 && lum < 32) {
        out[i + 3] = Math.round(out[i + 3] * ((max - 18) / 28) ** 2);
        if (out[i + 3] < 10) out[i + 3] = 0;
      }
    }
    await sharp(out, { raw: { width: info.width, height: info.height, channels: 4 } }).png().toFile(destPath);
    return { mode: "passthrough" };
  }

  const { data, info } = await sharp(srcPath).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const out = Buffer.from(data);
  let coffeePx = 0;
  let totalPx = 0;

  for (let i = 0; i < out.length; i += 4) {
    const r = out[i];
    const g = out[i + 1];
    const b = out[i + 2];
    const a = out[i + 3];
    if (a < 8) {
      out[i + 3] = 0;
      continue;
    }
    totalPx += 1;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const hsl = rgbToHsl(r, g, b);

    if (max < 20 || (max < 34 && max - min < 8 && lum < 26)) {
      out[i + 3] = 0;
      continue;
    }
    if (max < 46 && max - min < 10 && lum < 32) {
      out[i + 3] = Math.round(a * ((max - 18) / 28) ** 2);
      if (out[i + 3] < 10) {
        out[i + 3] = 0;
        continue;
      }
    }

    if (!isCoffeeCream(r, g, b, hsl)) continue; /* lascia blu/verde/rosso/ecc. */

    coffeePx += 1;
    const l = Math.max(0.1, Math.min(0.9, hsl.l));
    /* saturazione viva ma non monotona: un filo della sat originale */
    const s = Math.min(0.92, Math.max(0.45, 0.55 + hsl.s * 0.35));
    const lit = hslToRgb(hue, s, l);
    out[i] = lit.r;
    out[i + 1] = lit.g;
    out[i + 2] = lit.b;
  }

  await sharp(out, { raw: { width: info.width, height: info.height, channels: 4 } }).png().toFile(destPath);
  return { mode: coffeePx / Math.max(1, totalPx) < 0.04 ? "mostly-passthrough" : "recolor-coffee", coffeeRatio: coffeePx / Math.max(1, totalPx) };
}

async function main() {
  const manifest = [];
  let stats = { recolor: 0, passthrough: 0, vanity: 0 };

  for (const role of META) {
    if (!role.file || !role.id) continue;
    const src = path.join(CURRENT, role.file);
    const dest = path.join(OUT, `${role.id}.png`);
    if (!fs.existsSync(src)) continue;

    const name = cleanName(role.name);
    if (VANITY_RE.test(name)) {
      /* custom/vanity: originale + solo alpha */
      await processIcon(src, dest, { hue: 0, passthrough: true });
      stats.vanity += 1;
      manifest.push({ id: role.id, name: role.name, mode: "vanity-original", file: `${role.id}.png` });
      continue;
    }

    const hue = accentHue(role.name);
    /* prima misura: se quasi zero caffè → passthrough completo */
    const probe = await sharp(src).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    let coffee = 0;
    let solid = 0;
    for (let i = 0; i < probe.data.length; i += 4) {
      if (probe.data[i + 3] < 8) continue;
      const r = probe.data[i];
      const g = probe.data[i + 1];
      const b = probe.data[i + 2];
      const max = Math.max(r, g, b);
      if (max < 22) continue;
      solid += 1;
      if (isCoffeeCream(r, g, b, rgbToHsl(r, g, b))) coffee += 1;
    }
    const ratio = coffee / Math.max(1, solid);
    const passthrough = ratio < 0.08; /* già colorata: non toccare le tinte */

    const res = await processIcon(src, dest, { hue, passthrough });
    if (passthrough || res.mode === "passthrough" || res.mode === "mostly-passthrough") stats.passthrough += 1;
    else stats.recolor += 1;
    manifest.push({
      id: role.id,
      name: role.name,
      mode: passthrough ? "passthrough" : res.mode,
      hue: passthrough ? null : hue,
      coffeeRatio: Math.round(ratio * 1000) / 1000,
      file: `${role.id}.png`,
    });
  }

  fs.writeFileSync(path.join(OUT, "manifest.json"), JSON.stringify(manifest, null, 2));
  console.log(JSON.stringify({ out: OUT, ...stats, total: manifest.length }, null, 2));
}

await main();
