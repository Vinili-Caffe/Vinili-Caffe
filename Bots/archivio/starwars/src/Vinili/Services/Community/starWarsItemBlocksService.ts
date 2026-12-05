/**
 * Oggetti di sabotaggio dell'evento Star Wars (dalle casse):
 * - Datapad: blocca tutta la fazione avversaria per 1 ora;
 * - Wayfinder: blocca un solo utente della fazione avversaria per 2 ore.
 * «Bloccato» = non può vincere minigiochi (normali e speciali): la risposta giusta viene tolta.
 * Ogni oggetto si può usare una volta ogni 24 ore. L'annuncio arriva nella chat della fazione colpita,
 * senza dire chi l'ha usato. Blocchi salvati su Mongo (BotState `swItemBlocks`).
 */
"use strict";

const __path = require("path") as typeof import("path");
const __eventCoreVinili = (rel: string) => __path.join(__path.resolve(__dirname, "../../../../../../src/Vinili"), rel);
const { getBotState, setBotState } = require(__eventCoreVinili("../shared/botState/botStateStore"));

const BLOCKS_KEY = "swItemBlocks";
const DATAPAD_MS = 60 * 60 * 1000;
const WAYFINDER_MS = 2 * 60 * 60 * 1000;
const ITEM_COOLDOWN_MS = 24 * 60 * 60 * 1000;

const LEFT_IDS = ["repubblica", "ribellione", "nuova_repubblica"];
const RIGHT_IDS = ["separatisti", "impero", "nuovo_ordine"];

type Blocks = { sides?: Record<string, number>; users?: Record<string, number> };

function normalizeId(v?) {
  return String(v || "").trim();
}

function sideOf(factionId?) {
  const f = normalizeId(factionId).toLowerCase();
  if (LEFT_IDS.includes(f)) return "left";
  if (RIGHT_IDS.includes(f)) return "right";
  return "";
}

function otherSide(side?) {
  return side === "left" ? "right" : side === "right" ? "left" : "";
}

/** Una fazione qualsiasi del lato opposto (per gli annunci nel suo canale: è lo stesso per tutte le epoche). */
function opposingFactionId(factionId?) {
  const s = otherSide(sideOf(factionId));
  return s === "left" ? LEFT_IDS[0] : s === "right" ? RIGHT_IDS[0] : "";
}

function sameSide(a?, b?) {
  const sa = sideOf(a);
  return Boolean(sa) && sa === sideOf(b);
}

async function readBlocks(): Promise<Blocks> {
  const raw = ((await getBotState(BLOCKS_KEY, null).catch(() => null)) as Blocks) || {};
  const now = Date.now();
  const clean = (m?: Record<string, number>) =>
    Object.fromEntries(Object.entries(m || {}).filter(([, until]) => Number(until) > now));
  return { sides: clean(raw.sides), users: clean(raw.users) };
}

function romeClock(ms: number) {
  return new Intl.DateTimeFormat("it-IT", { timeZone: "Europe/Rome", hour: "2-digit", minute: "2-digit" }).format(new Date(ms));
}

/** Blocco della fazione avversaria (datapad). Restituisce fino a quando. */
async function blockOpposingSide(userFactionId?) {
  const side = otherSide(sideOf(userFactionId));
  if (!side) return 0;
  const b = await readBlocks();
  const until = Math.max(Number(b.sides?.[side] || 0), Date.now() + DATAPAD_MS);
  await setBotState(BLOCKS_KEY, { ...b, sides: { ...(b.sides || {}), [side]: until } });
  return until;
}

/** Blocco di un utente (wayfinder). Restituisce fino a quando. */
async function blockUser(targetUserId?) {
  const uid = normalizeId(targetUserId);
  if (!uid) return 0;
  const b = await readBlocks();
  const until = Math.max(Number(b.users?.[uid] || 0), Date.now() + WAYFINDER_MS);
  await setBotState(BLOCKS_KEY, { ...b, users: { ...(b.users || {}), [uid]: until } });
  return until;
}

/**
 * Motivo per cui l'utente ora non può vincere per un oggetto avversario (o null).
 * `factionLookup` serve solo se c'è un blocco di fazione attivo (evita letture inutili).
 */
async function itemBlockReason(userId?, factionLookup?: () => Promise<string>) {
  const uid = normalizeId(userId);
  if (!uid) return null;
  const b = await readBlocks();
  const userUntil = Number(b.users?.[uid] || 0);
  if (userUntil > Date.now()) {
    return `sei stato rintracciato con un **wayfinder** della fazione avversaria: fino alle **${romeClock(userUntil)}** non puoi vincere minigiochi.`;
  }
  if (!Object.keys(b.sides || {}).length || typeof factionLookup !== "function") return null;
  const side = sideOf(await factionLookup().catch(() => ""));
  const sideUntil = Number(b.sides?.[side] || 0);
  if (side && sideUntil > Date.now()) {
    return `la tua fazione è bloccata da un **datapad** della fazione avversaria: fino alle **${romeClock(sideUntil)}** non potete vincere minigiochi.`;
  }
  return null;
}

/** Annuncio nella chat della fazione colpita (senza dire chi è stato). */
async function announceItemBlock(client?, { itemId, attackerFactionId, targetUserId = null, until }: any = {}) {
  try {
    const { sendToFaction } = require("./starWarsFactionAnnouncementsService") as typeof import("./starWarsFactionAnnouncementsService");
    const victim = opposingFactionId(attackerFactionId);
    if (!victim || typeof sendToFaction !== "function") return;
    if (itemId === "datapad") {
      await sendToFaction(client, victim, {
        title: "📡 Datapad nemico intercettato!",
        description: `La fazione avversaria ha usato un **datapad** contro di voi: fino alle **${romeClock(until)}** nessuno della vostra fazione può vincere minigiochi. Resistete, tra un'ora si riparte!`,
      });
    } else if (itemId === "wayfinder") {
      await sendToFaction(client, victim, {
        title: "🧭 Bersaglio rintracciato!",
        description: `<@${targetUserId}>, la fazione avversaria ti ha trovato con un **wayfinder**: fino alle **${romeClock(until)}** non puoi vincere minigiochi.`,
        mentionUserIds: targetUserId ? [String(targetUserId)] : [],
      });
    }
  } catch (err) {
    global.logger?.warn?.("[SW ITEM BLOCK] annuncio non riuscito:", (err as any)?.message || err);
  }
}

export = {
  DATAPAD_MS,
  WAYFINDER_MS,
  ITEM_COOLDOWN_MS,
  sideOf,
  sameSide,
  opposingFactionId,
  blockOpposingSide,
  blockUser,
  itemBlockReason,
  announceItemBlock,
};
