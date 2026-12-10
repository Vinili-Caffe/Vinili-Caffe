import { chromium } from "playwright";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import gifenc from "gifenc";

const { GIFEncoder, quantize, applyPalette } = gifenc;

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../scratchpad/logo-vinili");
const PORT = 4791;
const FRAMES = 36; // 36 frame × ~70ms ≈ 2.5s / giro (poi loop)
const SIZE = 512; // animato: 512 per Discord/PWA leggero
const DELAY_CS = 7; // centesimi di secondo (gifenc)

const mime = { ".html": "text/html; charset=utf-8", ".png": "image/png" };
const server = http.createServer((req, res) => {
  const u = decodeURIComponent((req.url || "/").split("?")[0]);
  const file = path.join(DIR, u === "/" ? "logo-astratto.html" : u.replace(/^\//, ""));
  if (!file.startsWith(DIR) || !fs.existsSync(file)) {
    res.writeHead(404);
    res.end("no");
    return;
  }
  res.writeHead(200, { "Content-Type": mime[path.extname(file)] || "application/octet-stream" });
  fs.createReadStream(file).pipe(res);
});

await new Promise((r) => server.listen(PORT, "127.0.0.1", r));

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1500, height: 1000 } });
page.on("pageerror", (e) => console.error("ERR:", e.message));

await page.goto(`http://127.0.0.1:${PORT}/logo-astratto.html`, { waitUntil: "networkidle" });
await page.waitForTimeout(500);

const statics = await page.evaluate(async () => window.saveStatics());
for (const { name, bytes } of statics) {
  fs.writeFileSync(path.join(DIR, name), Buffer.from(bytes));
  console.log("ok", name, bytes.length);
}

// frame animati (fondo void)
const frameDir = path.join(DIR, "_frames");
fs.rmSync(frameDir, { recursive: true, force: true });
fs.mkdirSync(frameDir, { recursive: true });

const framePaths = [];
for (let i = 0; i < FRAMES; i++) {
  const t = i / FRAMES;
  const dataUrl = await page.evaluate(
    ({ size, t }) => window.drawFrame(size, "void", 0.16, t),
    { size: SIZE, t },
  );
  const buf = Buffer.from(dataUrl.split(",")[1], "base64");
  const fp = path.join(frameDir, `f${String(i).padStart(3, "0")}.png`);
  fs.writeFileSync(fp, buf);
  framePaths.push(fp);
  if (i % 9 === 0) console.log("frame", i + 1, "/", FRAMES);
}

// GIF animato (Discord-friendly)
const gifPath = path.join(DIR, "logo-animato.gif");
const gif = GIFEncoder();
for (let i = 0; i < framePaths.length; i++) {
  const { data, info } = await sharp(framePaths[i]).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const rgba = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  const palette = quantize(rgba, 256);
  const index = applyPalette(rgba, palette);
  const opts = { palette, delay: DELAY_CS };
  if (i === 0) opts.repeat = 0;
  gif.writeFrame(index, info.width, info.height, opts);
}
gif.finish();
fs.writeFileSync(gifPath, Buffer.from(gif.bytes()));
console.log("ok logo-animato.gif", fs.statSync(gifPath).size);

// anteprima statica della pagina + copia gif
await page.waitForTimeout(800);
await page.screenshot({ path: path.join(DIR, "anteprima.png"), fullPage: true });
fs.copyFileSync(gifPath, path.join(DIR, "anteprima-animata.gif"));
console.log("ok anteprima.png + anteprima-animata.gif");

fs.rmSync(frameDir, { recursive: true, force: true });
await browser.close();
server.close();
