// Prepara dati.js per la pagina di disegno: ruoli + forme lucide + percorsi custom.
// node Grafica/Ruoli/3d/prepara.mjs
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { MAPPA, PERCORSI } from "./mappa.mjs";

const qui = import.meta.dirname;
const ruoli = path.resolve(qui, "..");
const lucideDir = path.resolve(qui, "../../../WebSite/node_modules/lucide-react/dist/esm/icons");
const meta = JSON.parse(fs.readFileSync(path.join(ruoli, "current", "meta.json"), "utf8")).filter((r) => r.file);

const lista = [];
const mancanti = [];
for (const r of meta) {
  const m = MAPPA[r.position];
  if (!m) continue;
  const [sorgente, colore] = m;
  const [tipo, valore] = [sorgente.slice(0, 1), sorgente.slice(2)];
  const voce = { id: r.id, pos: r.position, nome: r.name.replace(/^\S*\s+/, ""), tipo, valore, colore };
  if (tipo === "l") {
    const f = path.join(lucideDir, `${valore}.mjs`);
    const alt = path.join(lucideDir, `${valore}-mark.mjs`);
    let file = fs.existsSync(f) ? f : fs.existsSync(alt) ? alt : null;
    if (!file) { mancanti.push(valore); continue; }
    for (let i = 0; i < 4; i++) {
      const testo = fs.readFileSync(file, "utf8");
      if (testo.includes("__iconData")) break;
      const m2 = testo.match(/from ['"]\.\/([\w-]+\.mjs)['"]/);
      if (!m2) break;
      file = path.join(lucideDir, m2[1]);
    }
    const mod = await import(pathToFileURL(file).href);
    voce.nodi = mod.__iconData.node;
  } else if (tipo === "p") {
    voce.percorsi = PERCORSI[valore];
  }
  lista.push(voce);
}
fs.writeFileSync(path.join(qui, "dati.js"), `window.RUOLI = ${JSON.stringify(lista)};\n`);
console.log(`ruoli: ${lista.length} · mancanti: ${mancanti.join(", ") || "nessuno"}`);
