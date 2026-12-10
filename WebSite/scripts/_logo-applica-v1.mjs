/**
 * Applica proposta-3d-v1 come logo ufficiale e genera le icone.
 */
import sharp from "sharp";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const DIR = path.join(ROOT, "scratchpad/logo-vinyls");
const SRC = path.join(DIR, "proposta-3d-v1.jpg");
const PUB = path.join(ROOT, "WebSite/public");
const IMG = path.join(PUB, "images");
const TAURI = path.join(ROOT, "DesktopTauri/src-tauri/icons");

fs.mkdirSync(IMG, { recursive: true });

const base = sharp(SRC).rotate().resize(1024, 1024, { fit: "cover" });
await base.clone().png().toFile(path.join(DIR, "master-bg.png"));
await base.clone().png().toFile(path.join(DIR, "master-maskable.png"));

{
  const size = 1024;
  const svg = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><circle cx="512" cy="512" r="500" fill="white"/></svg>`,
  );
  await sharp(SRC)
    .rotate()
    .resize(size, size, { fit: "cover" })
    .composite([{ input: svg, blend: "dest-in" }])
    .png()
    .toFile(path.join(DIR, "master-trasparente.png"));
}
console.log("masters ok");

async function out(src, dest, size) {
  await sharp(src).resize(size, size, { fit: "cover" }).png().toFile(dest);
  console.log("ok", path.relative(ROOT, dest), size);
}

const bg = path.join(DIR, "master-bg.png");
const tr = path.join(DIR, "master-trasparente.png");
const mk = path.join(DIR, "master-maskable.png");

await out(bg, path.join(PUB, "pwa-icon-192.png"), 192);
await out(bg, path.join(PUB, "pwa-icon-512.png"), 512);
await out(mk, path.join(PUB, "pwa-icon-192-maskable.png"), 192);
await out(mk, path.join(PUB, "pwa-icon-512-maskable.png"), 512);
await out(bg, path.join(PUB, "apple-touch-icon.png"), 180);
await out(bg, path.join(PUB, "favicon-32.png"), 32);
await sharp(bg).resize(32, 32).png().toFile(path.join(PUB, "favicon.ico"));
console.log("ok favicon.ico");

await out(tr, path.join(PUB, "logo-disco.png"), 512);
await sharp(tr).resize(80, 80).webp({ quality: 90 }).toFile(path.join(PUB, "logo-disco-80.webp"));
await sharp(tr).resize(256, 256).webp({ quality: 92 }).toFile(path.join(PUB, "logo-disco.webp"));
console.log("ok logo-disco");

await out(bg, path.join(IMG, "push-icon-192.png"), 192);
await out(bg, path.join(IMG, "push-badge-192.png"), 192);
await out(bg, path.join(IMG, "push-badge-96.png"), 96);
await out(bg, path.join(IMG, "og-server-icon-still.png"), 512);

{
  const W = 1200,
    H = 630;
  const logo = await sharp(tr).resize(420, 420).png().toBuffer();
  await sharp({
    create: { width: W, height: H, channels: 4, background: { r: 26, g: 16, b: 28, alpha: 1 } },
  })
    .composite([{ input: logo, left: Math.round((W - 420) / 2), top: Math.round((H - 420) / 2) }])
    .jpeg({ quality: 90 })
    .toFile(path.join(PUB, "premid-thumbnail.jpg"));
  console.log("ok premid-thumbnail.jpg");
}

if (fs.existsSync(TAURI)) {
  for (const [name, size] of [
    ["32x32.png", 32],
    ["128x128.png", 128],
    ["henry.w@example.net", 256],
    ["icon.png", 512],
  ]) {
    await out(bg, path.join(TAURI, name), size);
  }
  await sharp(bg).resize(256, 256).png().toFile(path.join(TAURI, "icon.ico"));
  console.log("ok tauri icons");
}

// anteprima ufficiale
fs.copyFileSync(SRC, path.join(DIR, "logo-ufficiale.jpg"));
console.log("fatto");
