/**
 * Anima il logo ufficiale (v1): disco che gira.
 * - logo-animato.gif (+ anteprima) con sfondo periodo
 * - logo-animato-trasparente.webp / .png (APNG) con alfa
 */
import sharp from "sharp";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import UPNG from "upng-js";
import gifenc from "gifenc";
import webpmux from "node-webpmux";

const { GIFEncoder, quantize, applyPalette } = gifenc;
const { Image } = webpmux;

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const DIR = path.join(ROOT, "scratchpad/logo-vinyls");
const VINYL = path.join(DIR, "master-trasparente.png");
const BG_SRC = path.join(DIR, "proposta-3d-v1.jpg");
const FRAMES = 36;
const SIZE = 512;
const DELAY = 70;

if (!fs.existsSync(VINYL)) throw new Error("manca master-trasparente.png");

// vinile normalizzato (contenuto, non croppato via)
const vinylBuf = await sharp(VINYL)
  .resize(Math.round(SIZE * 0.86), Math.round(SIZE * 0.86), {
    fit: "contain",
    background: { r: 0, g: 0, b: 0, alpha: 0 },
  })
  .png()
  .toBuffer();

const bgBuf = await sharp(BG_SRC)
  .resize(SIZE, SIZE, { fit: "cover" })
  // sfoca un filo lo sfondo originale senza il soggetto? usiamo solo atmosfera:
  // in pratica: prendi v1, darken edges — oppure ridisegna alone
  .modulate({ brightness: 0.85, saturation: 1.05 })
  .blur(18)
  .png()
  .toBuffer();

async function frame(t, { transparent }) {
  const deg = t * 360;
  // rotate espande il canvas → riportiamo a SIZE con contain
  const rotated = await sharp(vinylBuf)
    .rotate(deg, { background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .resize(SIZE, SIZE, {
      fit: "contain",
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .png()
    .toBuffer();

  if (transparent) {
    return rotated;
  }

  return sharp(bgBuf)
    .composite([{ input: rotated, left: 0, top: 0 }])
    .png()
    .toBuffer();
}

console.log("frame…");
const pngBg = [];
const pngTr = [];
const rawTr = [];
for (let i = 0; i < FRAMES; i++) {
  const t = i / FRAMES;
  const bg = await frame(t, { transparent: false });
  const tr = await frame(t, { transparent: true });
  pngBg.push(bg);
  pngTr.push(tr);
  const { data } = await sharp(tr).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  rawTr.push(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength));
  if (i % 6 === 0) console.log("frame", i + 1, "/", FRAMES);
}

// GIF con fondo
{
  const gif = GIFEncoder();
  for (let i = 0; i < FRAMES; i++) {
    const { data, info } = await sharp(pngBg[i]).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const rgba = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    const palette = quantize(rgba, 256);
    const index = applyPalette(rgba, palette);
    const opts = { palette, delay: Math.round(DELAY / 10) };
    if (i === 0) opts.repeat = 0;
    gif.writeFrame(index, info.width, info.height, opts);
  }
  gif.finish();
  const out = Buffer.from(gif.bytes());
  fs.writeFileSync(path.join(DIR, "logo-animato.gif"), out);
  fs.copyFileSync(path.join(DIR, "logo-animato.gif"), path.join(DIR, "anteprima-animata.gif"));
  console.log("ok logo-animato.gif", out.length);
}

// WebP trasparente animato
await Image.initLib();
const webpFrames = [];
for (let i = 0; i < FRAMES; i++) {
  const webpBuf = await sharp(pngTr[i]).webp({ lossless: true, alphaQuality: 100, effort: 3 }).toBuffer();
  webpFrames.push(await Image.generateFrame({ buffer: webpBuf, delay: DELAY, blend: false, dispose: true }));
}
const webpPath = path.join(DIR, "logo-animato-trasparente.webp");
await Image.save(webpPath, {
  frames: webpFrames,
  width: SIZE,
  height: SIZE,
  loops: 0,
  bgColor: [0, 0, 0, 0],
});
fs.copyFileSync(webpPath, path.join(DIR, "anteprima-animata-trasparente.webp"));
console.log("ok logo-animato-trasparente.webp", fs.statSync(webpPath).size);

// APNG
{
  const apng = UPNG.encode(rawTr, SIZE, SIZE, 0, Array(FRAMES).fill(DELAY));
  const p = path.join(DIR, "logo-animato-trasparente.png");
  fs.writeFileSync(p, Buffer.from(apng));
  fs.copyFileSync(p, path.join(DIR, "anteprima-animata-trasparente.png"));
  console.log("ok logo-animato-trasparente.png", fs.statSync(p).size);
}

// copia anche in public per eventuale uso
const PUB = path.join(ROOT, "WebSite/public");
fs.copyFileSync(path.join(DIR, "logo-animato.gif"), path.join(PUB, "logo-animato.gif"));
fs.copyFileSync(webpPath, path.join(PUB, "logo-animato-trasparente.webp"));
console.log("fatto");
