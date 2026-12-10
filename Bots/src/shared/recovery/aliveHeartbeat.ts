/**
 * aliveHeartbeat1: "ero acceso fino a…" per processo.
 * Ogni 15 s si scrive l'ora su disco; al riavvio si legge l'ultima ora scritta PRIMA di ripartire,
 * così il recupero dei comandi guarda solo i messaggi arrivati mentre il bot era davvero spento
 * (prima riprendeva anche comandi già visti e gestiti, e ne perdeva altri oltre i 10 minuti / 40 messaggi).
 */
const fs = require("fs") as typeof import("fs");
const path = require("path") as typeof import("path");

const BEAT_MS = 15_000;
let previousAliveAt: number | null | undefined;
let timer: NodeJS.Timeout | null = null;

function beatFile() {
  const proc = String(process.env.name || process.env.pm_id || "default").replace(/[^\w.-]+/g, "_");
  return path.join(__dirname, "..", "..", "Vinili", "Data", `aliveHeartbeat.${proc}.json`);
}

function writeBeat() {
  try {
    const file = beatFile();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ at: Date.now() }), "utf8");
    fs.renameSync(tmp, file);
  } catch (_) {}
}

/** Ultima ora in cui il processo precedente era vivo (letta una volta sola, prima di riscriverla). */
function readPreviousAliveAt(): number | null {
  if (previousAliveAt !== undefined) return previousAliveAt;
  try {
    const raw = JSON.parse(fs.readFileSync(beatFile(), "utf8"));
    const at = Number(raw?.at);
    previousAliveAt = Number.isFinite(at) && at > 0 ? at : null;
  } catch (_) {
    previousAliveAt = null;
  }
  return previousAliveAt;
}

function startAliveHeartbeat() {
  readPreviousAliveAt();
  if (timer) return;
  writeBeat();
  timer = setInterval(writeBeat, BEAT_MS);
  timer.unref?.();
  /* niente handler SIGINT/SIGTERM qui: cambierebbero lo spegnimento del processo; basta il battito ogni 15 s */
}

export = { startAliveHeartbeat, readPreviousAliveAt, BEAT_MS };
