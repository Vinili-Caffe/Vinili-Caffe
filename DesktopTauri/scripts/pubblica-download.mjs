/**
 * Dopo «tauri build»: mette l'installabile sul sito e scrive l'avviso di aggiornamento per le app già installate.
 *
 *   node scripts/pubblica-download.mjs "Note della versione"
 *
 * Copia in WebSite/public/download/:
 *   - Vinili-Setup.exe                → il tasto «Scarica per Windows» della pagina /app/
 *   - Vinili-e-Caffe-Setup.exe        → stesso file col nome di prima, per i link vecchi sparsi su Discord
 *   - Vinili_<versione>_x64-setup.exe → il file che scaricano gli aggiornamenti automatici
 *   - latest.json                     → versione, note, firma e indirizzo (lo legge l'app)
 * Poi va pubblicato il sito (WebSite: node scripts/pubblica-sito.mjs --build).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
const conf = JSON.parse(fs.readFileSync(path.join(ROOT, "src-tauri", "tauri.conf.json"), "utf8"));
const version = conf.version;
const bundleDir = path.join(ROOT, "src-tauri", "target", "release", "bundle", "nsis");
const setup = `${conf.productName}_${version}_x64-setup.exe`;
if (!fs.existsSync(path.join(bundleDir, setup))) throw new Error(`Manca ${setup}: prima «tauri build».`);
const sigFile = path.join(bundleDir, `${setup}.sig`);
if (!fs.existsSync(sigFile)) throw new Error("Manca la firma dell'aggiornamento (.sig): la build va fatta con TAURI_SIGNING_PRIVATE_KEY.");

const out = path.resolve(ROOT, "..", "WebSite", "public", "download");
fs.mkdirSync(out, { recursive: true });
const versioned = `Vinili_${version}_x64-setup.exe`;
fs.copyFileSync(path.join(bundleDir, setup), path.join(out, "Vinili-Setup.exe"));
fs.copyFileSync(path.join(bundleDir, setup), path.join(out, "Vinili-e-Caffe-Setup.exe"));
fs.copyFileSync(path.join(bundleDir, setup), path.join(out, versioned));
/* via le versioni vecchie (anche quelle col nome di prima): resta solo l'ultima */
for (const f of fs.readdirSync(out)) {
  if (/^Vinili(-e-Caffe)?_.+_x64-setup\.exe$/.test(f) && f !== versioned) fs.rmSync(path.join(out, f));
}

const latest = {
  version,
  notes: process.argv[2] || `Vinili ${version}`,
  pub_date: new Date().toISOString(),
  platforms: {
    "windows-x86_64": {
      signature: fs.readFileSync(sigFile, "utf8").trim(),
      url: `https://www.viniliecaffe.it/download/${versioned}`,
    },
  },
};
fs.writeFileSync(path.join(out, "latest.json"), JSON.stringify(latest, null, 2) + "\n");
const mb = (fs.statSync(path.join(out, versioned)).size / 1024 / 1024).toFixed(2);
console.log(`Pronto: versione ${version} (${mb} MB) in WebSite/public/download/. Pubblica il sito per distribuirla.`);
