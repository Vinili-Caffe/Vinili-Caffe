/**
 * Mute a tempo scaduto: il ruolo Muted rimasto addosso non deve diventare permanente.
 * Esecuzione: node --import tsx Scripts/test-mute-sweep-decision.ts
 */
const assert = require("node:assert/strict");
const { decideExpiredMuteSweep } = require("../Bots/src/Vinili/Moderation/services/muteSweepDecision") as typeof import("../Bots/src/Vinili/Moderation/services/muteSweepDecision");

const now = 1_700_000_000_000;

function check(name: string, input: Record<string, unknown>, expected: string) {
  const got = decideExpiredMuteSweep({ now, ...input });
  assert.equal(got, expected, `${name}: atteso ${expected}, ottenuto ${got}`);
}

check(
  "timeout ancora attivo",
  { untilMs: now + 60_000, hasMutedRole: true, hasSnapshot: true, permanent: false },
  "wait",
);
check(
  "timeout non risolto",
  { untilMs: null, hasMutedRole: true, hasSnapshot: true, permanent: false },
  "wait",
);
check(
  "mute a tempo, timeout Discord già tolto, ruolo Muted ancora addosso",
  { untilMs: 0, hasMutedRole: true, hasSnapshot: true, permanent: false },
  "restore",
);
check(
  "mute a tempo, timestamp di timeout nel passato",
  { untilMs: now - 5_000, hasMutedRole: true, hasSnapshot: true, permanent: false },
  "restore",
);
check(
  "mute messo a mano",
  { untilMs: 0, hasMutedRole: true, hasSnapshot: true, permanent: true },
  "keep",
);
check(
  "mute messo a mano con un timeout Discord già scaduto",
  { untilMs: now - 5_000, hasMutedRole: true, hasSnapshot: true, permanent: true },
  "keep",
);
check(
  "ruolo Muted a mano, nessuno snapshot dei ruoli",
  { untilMs: 0, hasMutedRole: true, hasSnapshot: false, permanent: false },
  "keep",
);
check(
  "nessun ruolo Muted e nessuno snapshot",
  { untilMs: 0, hasMutedRole: false, hasSnapshot: false, permanent: false },
  "restore",
);

console.log("mute sweep decision: ok");
