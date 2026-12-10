/**
 * Render logo disco caldo: statici + GIF fondo + WebP/APNG trasparente.
 */
import { chromium } from "playwright";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import UPNG from "upng-js";
import gifenc from "gifenc";
import webpmux from "node-webpmux";

const { GIFEncoder, quantize, applyPalette } = gifenc;
const { Image } = webpmux;

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../scratchpad/logo-vinili");
const PORT = 4797;
const FRAMES = 30;
const SIZE = 512;
const DELAY = 80; // giro lento

const server = http.createServer((req, res) => {
  const u = decodeURIComponent((req.url || "/").split("?")[0]);
  const file = path.join(DIR, u === "/" ? "logo-astratto.html" : u.replace(/^\//, ""));
  if (!file.startsWith(DIR) || !fs.existsSync(file)) {
    res.writeHead(404);
    res.end("no");
    return;
  }
  res.writeHead(200, {
    "Content-Type": file.endsWith(".html") ? "text/html; charset=utf-8" : "image/png",
  });
  fs.createReadStream(file).pipe(res);
});

await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1500, height: 1000 } });
page.on("pageerror", (e) => console.error("ERR:", e.message));
await page.goto(`http://127.0.0.1:${PORT}/logo-astratto.html`, { waitUntil: "networkidle", timeout: 120000 });
await page.waitForFunction(() => window.__logoReady === true && typeof window.drawFrame === "function", null, {
  timeout: 120000,
});
await page.waitForTimeout(400);

const statics = await page.evaluate(async () => window.saveStatics());
for (const { name, bytes } of statics) {
  fs.writeFileSync(path.join(DIR, name), Buffer.from(bytes));
  console.log("ok", name);
}

const pngVoid = [];
const pngTr = [];
const rawTr = [];
for (let i = 0; i < FRAMES; i++) {
  const t = i / FRAMES;
  const voidUrl = await page.evaluate(({ size, t }) => window.drawFrame(size, "void", 0.12, t), { size: SIZE, t });
  const trUrl = await page.evaluate(({ size, t }) => window.drawFrame(size, null, 0.1, t), { size: SIZE, t });
  pngVoid.push(Buffer.from(voidUrl.split(",")[1], "base64"));
  const trBuf = Buffer.from(trUrl.split(",")[1], "base64");
  pngTr.push(trBuf);
  const { data } = await sharp(trBuf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  rawTr.push(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength));
  if (i % 6 === 0) console.log("frame", i + 1, "/", FRAMES);
}

// GIF con fondo (Discord)
{
  const gif = GIFEncoder();
  for (let i = 0; i < FRAMES; i++) {
    const { data, info } = await sharp(pngVoid[i]).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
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

// WebP trasparente
await Image.initLib();
const webpFrames = [];
for (let i = 0; i < FRAMES; i++) {
  const webpBuf = await sharp(pngTr[i]).ensureAlpha().webp({ lossless: true, alphaQuality: 100, effort: 3 }).toBuffer();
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

await page.waitForTimeout(600);
await page.screenshot({ path: path.join(DIR, "anteprima.png"), fullPage: true });
console.log("ok anteprima.png");

await browser.close();
server.close();
console.log("fatto");
