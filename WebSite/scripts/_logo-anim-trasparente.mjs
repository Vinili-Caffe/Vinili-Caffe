/**
 * Logo animato TRASPARENTE di qualità (alfa vero).
 *  - logo-animato-trasparente.webp  ← principale
 *  - logo-animato-trasparente.png   ← APNG
 */
import { chromium } from "playwright";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import UPNG from "upng-js";
import webpmux from "node-webpmux";
const { Image } = webpmux;

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../scratchpad/logo-vinili");
const PORT = 4796;
const FRAMES = 30;
const SIZE = 512;
const DELAY = 70;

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
const page = await browser.newPage({ viewport: { width: 900, height: 900 } });
page.on("pageerror", (e) => console.error("ERR:", e.message));
await page.goto(`http://127.0.0.1:${PORT}/logo-astratto.html`, { waitUntil: "networkidle" });
await page.waitForFunction(() => typeof window.drawFrame === "function");

const pngs = [];
const raws = [];
for (let i = 0; i < FRAMES; i++) {
  const dataUrl = await page.evaluate(
    ({ size, t }) => window.drawFrame(size, null, 0.14, t),
    { size: SIZE, t: i / FRAMES },
  );
  const buf = Buffer.from(dataUrl.split(",")[1], "base64");
  pngs.push(buf);
  const { data } = await sharp(buf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  raws.push(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength));
  if (i % 6 === 0) console.log("frame", i + 1, "/", FRAMES);
}

// ── WebP animato con alfa (frame lossless + mux) ──
await Image.initLib();
const webpFrames = [];
for (let i = 0; i < pngs.length; i++) {
  const webpBuf = await sharp(pngs[i])
    .ensureAlpha()
    .webp({ lossless: true, quality: 100, alphaQuality: 100, effort: 4 })
    .toBuffer();
  webpFrames.push(
    await Image.generateFrame({
      buffer: webpBuf,
      delay: DELAY,
      blend: false,
      dispose: true,
    }),
  );
  if (i % 6 === 0) console.log("webp frame", i + 1);
}

const webpPath = path.join(DIR, "logo-animato-trasparente.webp");
await Image.save(webpPath, {
  frames: webpFrames,
  width: SIZE,
  height: SIZE,
  loops: 0,
  bgColor: [0, 0, 0, 0],
});
{
  // verifica: node-webpmux legge i frame
  const check = new Image();
  await check.load(webpPath);
  console.log("webp", {
    anim: check.hasAnim,
    frames: check.frames?.length,
    size: fs.statSync(webpPath).size,
  });
}

// ── APNG ──
const apngPath = path.join(DIR, "logo-animato-trasparente.png");
const apng = UPNG.encode(raws, SIZE, SIZE, 0, Array(FRAMES).fill(DELAY));
fs.writeFileSync(apngPath, Buffer.from(apng));
console.log("apng frames", UPNG.toRGBA8(UPNG.decode(apng)).length, "size", fs.statSync(apngPath).size);

fs.copyFileSync(webpPath, path.join(DIR, "anteprima-animata-trasparente.webp"));
fs.copyFileSync(apngPath, path.join(DIR, "anteprima-animata-trasparente.png"));

// togli la GIF trasparente di merda dall'anteprima
for (const bad of ["anteprima-animata-trasparente.gif", "logo-animato-trasparente.gif"]) {
  try {
    fs.unlinkSync(path.join(DIR, bad));
  } catch {}
}

await browser.close();
server.close();
console.log("fatto — apri anteprima-animata-trasparente.webp");
