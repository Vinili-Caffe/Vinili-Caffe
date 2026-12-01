"use strict";

const { rollUtilityItemDrop } = require("./starWarsUtilityItemsCatalog") as typeof import("./starWarsUtilityItemsCatalog");

/* Bilanciamento: exp delle casse /10 rispetto alla tabella crediti (niente livelli a catena). */
const TABLES = Object.freeze({
  alpha: { credits: [10000, 110000], exp: [500, 5500] },
  beta: { credits: [110000, 200000], exp: [5500, 9500] },
  omega: { credits: [200000, 280000], exp: [9500, 13500] },
  lunare: { credits: [280000, 350000], exp: [13500, 17500] },
  solare: { credits: [350000, 410000], exp: [17500, 21500] },
  planetario: { credits: [410000, 460000], exp: [21500, 25500] },
  nebulare: { credits: [460000, 500000], exp: [25500, 29500] },
  galattico: { credits: [500000, 530000], exp: [29500, 33500] },
  avvento: { credits: [5000, 55000], exp: [250, 2750] },
  stellare: { credits: [1000, 2000], exp: [100, 400] },
  cosmica: { credits: [2000, 4000], exp: [400, 1700] },
  militare: { troopsTier1: 2 },
  militare_plus: { modes: ["t1_t2", "t3"] },
  militare_op: { modes: ["t2_t3", "t2_x2", "t1_t3", "t4"] },
});

function randInt(a?, b?) {
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  return lo + Math.floor(Math.random() * (hi - lo + 1));
}

function rollCreditsOrExp(table?) {
  const pick = Math.random() < 0.5 ? "credits" : "exp";
  const [lo, hi] = table[pick];
  const amount = randInt(lo, hi);
  return pick === "credits" ? { credits: amount, exp: 0 } : { credits: 0, exp: amount };
}

function rollCreditsAndExp(table?) {
  const [cLo, cHi] = table.credits;
  const [eLo, eHi] = table.exp;
  return { credits: randInt(cLo, cHi), exp: randInt(eLo, eHi) };
}

function itemsFromRoll(crateId?) {
  const itemId = rollUtilityItemDrop(crateId);
  return itemId ? { [itemId]: 1 } : null;
}

function resolveCrateId(crateId?) {
  const id = String(crateId || "").trim();
  if (id === "casuale") return "stellare";
  if (id === "casuale_2") return "cosmica";
  return id;
}

/**
 * @returns {{ ok, error?, resolvedCrate?, credits?, exp?, troops?, items?, note? }}
 */
function openCrateLoot(crateId?) {
  const id = resolveCrateId(crateId);

  if (id === "stellare" || id === "cosmica") {
    const table = TABLES[id];
    if (!table?.credits) return { ok: false, error: "unknown_crate" };
    const roll = rollCreditsAndExp(table);
    return {
      ok: true,
      resolvedCrate: id,
      ...roll,
      troops: null,
      items: itemsFromRoll(id),
      note: null,
    };
  }

  if (id === "militare") {
    return {
      ok: true,
      resolvedCrate: id,
      credits: 0,
      exp: 0,
      troops: { tier1: 2 },
      items: itemsFromRoll(id),
      note: "2 truppe TIER 1",
    };
  }
  if (id === "militare_plus") {
    const mode = Math.random() < 0.5 ? "t1_t2" : "t3";
    if (mode === "t3") {
      return {
        ok: true,
        resolvedCrate: id,
        credits: 0,
        exp: 0,
        troops: { tier3: 1 },
        items: itemsFromRoll(id),
        note: "1 truppa TIER 3",
      };
    }
    return {
      ok: true,
      resolvedCrate: id,
      credits: 0,
      exp: 0,
      troops: { tier1: 1, tier2: 1 },
      items: itemsFromRoll(id),
      note: "1 TIER1 + 1 TIER2",
    };
  }
  if (id === "militare_op") {
    const modes = [
      { troops: { tier2: 1, tier3: 1 }, note: "1 TIER2 + 1 TIER3" },
      { troops: { tier2: 2 }, note: "2 TIER2" },
      { troops: { tier1: 1, tier3: 1 }, note: "1 TIER1 + 1 TIER3" },
      { troops: { tier4: 1 }, note: "1 TIER4" },
    ];
    const pick = modes[Math.floor(Math.random() * modes.length)];
    return {
      ok: true,
      resolvedCrate: id,
      credits: 0,
      exp: 0,
      items: itemsFromRoll(id),
      ...pick,
    };
  }

  const table = TABLES[id];
  if (!table || !table.credits) {
    return { ok: false, error: "unknown_crate" };
  }
  const roll = rollCreditsOrExp(table);
  return {
    ok: true,
    resolvedCrate: id,
    ...roll,
    troops: null,
    items: itemsFromRoll(id),
  };
}

export = {
  TABLES,
  openCrateLoot,
  resolveCrateId,
};
