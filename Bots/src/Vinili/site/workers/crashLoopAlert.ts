/**
 * crashLoopAlert1: se un processo pm2 si riavvia da solo 3+ volte in 10 minuti → avviso nel thread highers.
 * Gira su bot-workers (ha già REST Discord + Mongo). Un avviso al massimo ogni 30 minuti per processo,
 * e un messaggio quando torna stabile. Le pubblicazioni normali riavviano una volta sola: non scattano.
 */
const path = require("path") as typeof import("path");
const fs = require("fs") as typeof import("fs");
const { execFile } = require("child_process") as typeof import("child_process");

const CHECK_MS = 60_000;
const WINDOW_MS = 10 * 60_000;
const MIN_RESTARTS = 3;
const ALERT_COOLDOWN_MS = 30 * 60_000;

type Row = { name: string; restarts: number; status: string; cron: boolean };
const history = new Map<string, Array<{ t: number; restarts: number }>>();
const lastAlertAt = new Map<string, number>();
const alerted = new Set<string>();
let timer: NodeJS.Timeout | null = null;

function pm2Bin(): string | null {
  const p = path.join(path.dirname(process.execPath), "pm2");
  return fs.existsSync(p) ? p : null;
}

function readPm2(): Promise<Row[]> {
  const bin = pm2Bin();
  if (!bin) return Promise.resolve([]);
  return new Promise((resolve) => {
    execFile(process.execPath, [bin, "jlist"], { timeout: 20_000, maxBuffer: 16 * 1024 * 1024 }, (err, stdout) => {
      if (err) return resolve([]);
      try {
        const list = JSON.parse(String(stdout || "[]"));
        resolve(
          (Array.isArray(list) ? list : []).map((p: any) => ({
            name: String(p?.name || ""),
            restarts: Number(p?.pm2_env?.restart_time || 0),
            status: String(p?.pm2_env?.status || ""),
            cron: Boolean(p?.pm2_env?.cron_restart),
          })),
        );
      } catch (_) {
        resolve([]);
      }
    });
  });
}

async function sendHighers(client: any, content: string) {
  try {
    const rest = client?._rest || client?.rest;
    if (!rest) return;
    const { getStaffChatThreadIds } = require("../../Community/services/globalSettingsBucket") as typeof import("../../Community/services/globalSettingsBucket");
    const { Routes } = require("discord.js") as typeof import("discord.js");
    const ids = await getStaffChatThreadIds();
    if (!ids?.highStaff) return;
    await rest.post(Routes.channelMessages(ids.highStaff), {
      body: { content: content.slice(0, 1900), allowed_mentions: { parse: [] } },
    });
  } catch (err: any) {
    global.logger?.warn?.("[crash-alert] invio fallito:", err?.message || err);
  }
}

async function check(client: any) {
  const rows = await readPm2();
  const now = Date.now();
  for (const row of rows) {
    if (!row.name || row.cron) continue;
    const h = history.get(row.name) || [];
    h.push({ t: now, restarts: row.restarts });
    while (h.length && now - h[0].t > WINDOW_MS) h.shift();
    history.set(row.name, h);
    const delta = h.length ? row.restarts - h[0].restarts : 0;
    if (delta >= MIN_RESTARTS || (row.status === "errored" && !alerted.has(row.name))) {
      if (now - (lastAlertAt.get(row.name) || 0) < ALERT_COOLDOWN_MS) continue;
      lastAlertAt.set(row.name, now);
      alerted.add(row.name);
      await sendHighers(
        client,
        `⚠️ **${row.name}** si è riavviato da solo **${delta}** volte negli ultimi 10 minuti` +
          (row.status !== "online" ? ` (ora: ${row.status})` : "") +
          `. Sul server: \`pm2 logs ${row.name} --lines 50\``,
      );
    } else if (alerted.has(row.name) && row.status === "online" && h.length >= 10 && delta === 0) {
      /* 10 minuti senza riavvii: tornato stabile */
      alerted.delete(row.name);
      await sendHighers(client, `✅ **${row.name}** è di nuovo stabile (nessun riavvio negli ultimi 10 minuti).`);
    }
  }
}

function startCrashLoopAlert(client: any) {
  if (timer || !pm2Bin()) return;
  timer = setInterval(() => void check(client).catch(() => null), CHECK_MS);
  timer.unref?.();
  void check(client).catch(() => null);
}

export = { startCrashLoopAlert };
