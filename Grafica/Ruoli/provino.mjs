// Provino: originali (sinistra) e versione Cursor (destra) affiancate, su fondo scuro Discord.
// node Grafica/Ruoli/provino.mjs <dir1> [dir2] <uscita.png>
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
const require = createRequire(path.resolve("WebSite/package.json"));
const sharp = require("sharp");

const root = import.meta.dirname;
const meta = JSON.parse(fs.readFileSync(path.join(root, "current", "meta.json"), "utf8")).filter((r) => r.file);
const args = process.argv.slice(2);
const out = args.pop();
const dirs = args;
const S = 64, PAD = 10, COLS = 14;
const cell = S * dirs.length + PAD * (dirs.length + 1);
const rows = Math.ceil(meta.length / COLS);
const W = COLS * cell, H = rows * (S + PAD * 2);
const comps = [];
for (let i = 0; i < meta.length; i++) {
  const r = meta[i];
  const x0 = (i % COLS) * cell, y0 = Math.floor(i / COLS) * (S + PAD * 2) + PAD;
  for (let d = 0; d < dirs.length; d++) {
    const f = dirs[d] === "current" ? path.join(root, "current", r.file) : path.join(root, dirs[d], `${r.id}.png`);
    if (!fs.existsSync(f)) continue;
    comps.push({ input: await sharp(f).resize(S, S, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer(), left: x0 + PAD + d * (S + PAD), top: y0 });
  }
}
await sharp({ create: { width: W, height: H, channels: 4, background: "#2b2d31" } }).composite(comps).png().toFile(out);
console.log(out, W, H);
