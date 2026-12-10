/**
 * Genera le icone sito/PWA/push dal master del logo Vinili.
 * uso: node scripts/_logo-icone.mjs
 * (dopo l'ok sul logo)
 */
import sharp from "sharp";
import path from "node:path";
import { fileURLToPath } from "node:url";
import fs from "node:fs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MASTER_DIR = path.resolve(ROOT, "../scratchpad/logo-vinili");
const PUB = path.join(ROOT, "public");
const IMG = path.join(PUB, "images");

const bg = path.join(MASTER_DIR, "master-bg.png");
const tr = path.join(MASTER_DIR, "master-trasparente.png");
const mk = path.join(MASTER_DIR, "master-maskable.png");

for (const f of [bg, tr, mk]) {
  if (!fs.existsSync(f)) {
    console.error("manca", f);
    process.exit(1);
  }
}

async function out(src, dest, size, { fit = "contain", background } = {}) {
  const img = sharp(src).resize(size, size, {
    fit,
    background: background ?? { r: 0, g: 0, b: 0, alpha: 0 },
  });
  await img.png().toFile(dest);
  console.log("ok", path.relative(ROOT, dest), size);
}

fs.mkdirSync(IMG, { recursive: true });

// PWA
await out(bg, path.join(PUB, "pwa-icon-192.png"), 192);
await out(bg, path.join(PUB, "pwa-icon-512.png"), 512);
await out(mk, path.join(PUB, "pwa-icon-192-maskable.png"), 192);
await out(mk, path.join(PUB, "pwa-icon-512-maskable.png"), 512);

// Favicon / apple
await out(bg, path.join(PUB, "apple-touch-icon.png"), 180);
await out(bg, path.join(PUB, "favicon-32.png"), 32);
await sharp(bg).resize(32, 32).png().toFile(path.join(PUB, "favicon.ico")); // .ico semplice PNG-compatibile
console.log("ok favicon.ico 32");

// Logo disco (sito)
await out(tr, path.join(PUB, "logo-disco.png"), 512);
await sharp(tr).resize(80, 80).webp({ quality: 90 }).toFile(path.join(PUB, "logo-disco-80.webp"));
await sharp(tr).resize(256, 256).webp({ quality: 92 }).toFile(path.join(PUB, "logo-disco.webp"));
console.log("ok logo-disco.webp / 80");

// Push
await out(bg, path.join(IMG, "push-icon-192.png"), 192);
await out(bg, path.join(IMG, "push-badge-192.png"), 192);
await out(bg, path.join(IMG, "push-badge-96.png"), 96);

// OG still / premid thumb (quadrato → 1200x630: logo centrato su fondo)
{
  const W = 1200, H = 630;
  const logo = await sharp(tr).resize(420, 420).png().toBuffer();
  await sharp({
    create: {
      width: W,
      height: H,
      channels: 4,
      background: { r: 11, g: 6, b: 23, alpha: 1 },
    },
  })
    .composite([{ input: logo, left: Math.round((W - 420) / 2), top: Math.round((H - 420) / 2) }])
    .jpeg({ quality: 90 })
    .toFile(path.join(PUB, "premid-thumbnail.jpg"));
  console.log("ok premid-thumbnail.jpg");
}

await out(bg, path.join(IMG, "og-server-icon-still.png"), 512);
console.log("fatto");
