/**
 * Gara di Podracer: avviso (sito + push) quando finiscono le 3 ore di attesa dopo una gara.
 * Controllo ogni minuto; ogni gara avvisa una volta sola.
 */
"use strict";

const __path = require("path") as typeof import("path");
const __eventCoreVinili = (rel: string) => __path.join(__path.resolve(__dirname, "../../../../../../src/Vinili"), rel);

const { enqueueSiteInAppNotification } = require(__eventCoreVinili(
  "site/notifications/siteInAppNotificationsService",
)) as typeof import("../../../../../../src/Vinili/site/notifications/siteInAppNotificationsService");
const { shouldStartExternalWorkerLoop } = require(__eventCoreVinili(
  "../shared/runtime/externalWorkerGate",
)) as typeof import("../../../../../../src/shared/runtime/externalWorkerGate");
const { claimGaraReadyNotifications } = require("./starWarsSiteGamesService") as typeof import("./starWarsSiteGamesService");

const GARA_URL = "https://www.viniliecaffe.it/evento/gara/";
const TICK_MS = 60_000;

let timer: ReturnType<typeof setInterval> | null = null;
let running = false;

async function runGaraRemindTick(client?) {
  if (running) return { skipped: true };
  running = true;
  try {
    const ready = await claimGaraReadyNotifications(client);
    let sent = 0;
    for (const r of ready) {
      try {
        const { shouldSkipSiteInAppNotif } = require(__eventCoreVinili("site/http/siteNotifPrefs")) as typeof import("../../../../../../src/Vinili/site/http/siteNotifPrefs");
        if (await shouldSkipSiteInAppNotif(r.guildId, r.userId, { kind: "gara_reminder" })) continue;
      } catch {
        /* in dubbio si manda */
      }
      const ok = await enqueueSiteInAppNotification({
        guildId: r.guildId,
        userId: r.userId,
        title: "Gara di Podracer",
        body: "Sono passate 3 ore: la pista di Mos Espa è di nuovo libera, puoi correre un'altra gara.",
        kind: "gara_reminder",
        openUrl: GARA_URL,
        dedupeKey: `gara_ready_${r.at}`,
        dedupeWindowMs: 2 * 60 * 60 * 1000,
        pushTtlSeconds: 60 * 60 * 3,
      }).catch((err?) => {
        global.logger?.warn?.("[SW GARA REMIND] notif failed:", r.userId, err?.message || err);
        return false;
      });
      if (ok) sent += 1;
    }
    if (ready.length) global.logger?.info?.(`[SW GARA REMIND] pronti=${ready.length} avvisati=${sent}`);
    return { ok: true, ready: ready.length, sent };
  } catch (err) {
    global.logger?.error?.("[SW GARA REMIND] tick failed:", err?.message || err);
    return { ok: false };
  } finally {
    running = false;
  }
}

function startStarWarsGaraRemindLoop(client?) {
  if (!shouldStartExternalWorkerLoop("COMMUNITY_POLL")) return null;
  if (!client || timer) return timer;
  timer = setInterval(() => {
    void runGaraRemindTick(client);
  }, TICK_MS);
  timer.unref?.();
  return timer;
}

export = { startStarWarsGaraRemindLoop, runGaraRemindTick };
