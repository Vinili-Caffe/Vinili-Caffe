/**
 * Utility consumabili evento SW (drop casse + inventario).
 */
"use strict";

const UTILITY_ITEM_IDS = Object.freeze([
  "bacta",
  "festival_ancestors",
  "riciclaggio_hutt",
  "sconto_mercato_nero",
  "datapad",
  "wayfinder",
]);

/** Oggetti di sabotaggio contro la fazione avversaria (vedi starWarsItemBlocksService). */
const SABOTAGE_ITEM_IDS = Object.freeze(["datapad", "wayfinder"]);

/** Arsenale fazione (non inventario personale). */
const FACTION_UTILITY_ITEM_IDS = Object.freeze(["bacta", "sconto_mercato_nero"]);

const UTILITY_ITEM_LABELS = Object.freeze({
  bacta: "Bacta",
  festival_ancestors: "Festival Ancestors",
  riciclaggio_hutt: "Riciclaggio degli Hutt",
  sconto_mercato_nero: "Sconto mercato nero",
  datapad: "Datapad",
  wayfinder: "Wayfinder",
});

const UTILITY_ITEM_BLURBS = Object.freeze({
  bacta: "Si usa solo in attacco: cura il 5% delle truppe nell'arsenale della fazione.",
  festival_ancestors: "Crediti ed exp doppi dai voti per 24 ore.",
  riciclaggio_hutt: "+10% crediti dai minigames per 24 ore.",
  sconto_mercato_nero: "Shop al −20% per tutta la fazione, per 24 ore.",
  datapad: "Blocca tutta la fazione avversaria per 1 ora: nessuno di loro può vincere minigiochi. Si usa una volta ogni 24 ore.",
  wayfinder: "Scegli un utente della fazione avversaria e bloccalo per 2 ore: non può vincere minigiochi. Si usa una volta ogni 24 ore.",
});

/** Quanto spesso esce ciascun oggetto quando una cassa ne dà uno (il datapad è il più raro: è il più forte). */
const UTILITY_ITEM_WEIGHTS = Object.freeze({
  bacta: 1,
  festival_ancestors: 1,
  riciclaggio_hutt: 1,
  sconto_mercato_nero: 1,
  wayfinder: 0.6,
  datapad: 0.2,
});

/** Durata buff attivabili (ms). Bacta è istantaneo. */
const BUFF_DURATION_MS = 24 * 60 * 60 * 1000;

/**
 * Chance di trovare ANCHE un oggetto utility (oltre a crediti/exp o truppe).
 */
const CRATE_ITEM_DROP_CHANCE = Object.freeze({
  alpha: 0.04,
  beta: 0.07,
  omega: 0.1,
  lunare: 0.12,
  solare: 0.14,
  planetario: 0.17,
  nebulare: 0.2,
  galattico: 0.22,
  avvento: 0.01,
  militare: 0.02,
  militare_plus: 0.03,
  militare_op: 0.04,
  stellare: 0.005,
  cosmica: 0.005,
});

function normalizeId(v?) {
  return String(v || "").trim();
}

function isUtilityItemId(id?) {
  return UTILITY_ITEM_IDS.includes(normalizeId(id));
}

function isFactionUtilityItemId(id?) {
  return FACTION_UTILITY_ITEM_IDS.includes(normalizeId(id));
}

function publicUtilityCatalog() {
  let emojiOf = (_id?) => "";
  try {
    const { utilityEmoji } = require("./starWarsUtilityEmojis") as typeof import("./starWarsUtilityEmojis");
    emojiOf = utilityEmoji;
  } catch (_) {}
  return UTILITY_ITEM_IDS.map((id?) => ({
    id,
    label: UTILITY_ITEM_LABELS[id],
    blurb: UTILITY_ITEM_BLURBS[id],
    kind: id === "bacta" ? "instant" : id === "datapad" ? "faction_block_1h" : id === "wayfinder" ? "user_block_2h" : "buff_24h",
    emoji: emojiOf(id) || "",
  }));
}

/** Roll eventuale item da cassa (o null). */
function rollUtilityItemDrop(resolvedCrateId?) {
  const cid = normalizeId(resolvedCrateId);
  const chance = Number(CRATE_ITEM_DROP_CHANCE[cid] || 0);
  if (!(chance > 0) || Math.random() >= chance) return null;
  const total = UTILITY_ITEM_IDS.reduce((s, id) => s + Number(UTILITY_ITEM_WEIGHTS[id] || 0), 0);
  let r = Math.random() * total;
  for (const id of UTILITY_ITEM_IDS) {
    r -= Number(UTILITY_ITEM_WEIGHTS[id] || 0);
    if (r <= 0) return id;
  }
  return UTILITY_ITEM_IDS[0] || null;
}

export = {
  UTILITY_ITEM_IDS,
  FACTION_UTILITY_ITEM_IDS,
  SABOTAGE_ITEM_IDS,
  UTILITY_ITEM_WEIGHTS,
  UTILITY_ITEM_LABELS,
  UTILITY_ITEM_BLURBS,
  BUFF_DURATION_MS,
  CRATE_ITEM_DROP_CHANCE,
  isUtilityItemId,
  isFactionUtilityItemId,
  publicUtilityCatalog,
  rollUtilityItemDrop,
};
