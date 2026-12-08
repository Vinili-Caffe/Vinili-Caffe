/**
 * node --import tsx src/Vinili/Minigames/services/minigameOrphanWinGuard.test.ts
 */
const assert = require("node:assert/strict");
const {
  reactionQualifiesAsOrphanWin,
  contentIsSingleLetterGuess,
  textLooksLikeIncidentalWinMention,
} = require("./minigameOrphanWinGuard") as typeof import("./minigameOrphanWinGuard");

const check = { emoji: { id: null, name: "\u2714" } };
const custom = { emoji: { id: "1482706144953897223", name: "VC_Events" } };

assert.equal(contentIsSingleLetterGuess("a"), true);
assert.equal(contentIsSingleLetterGuess("A"), true);
assert.equal(contentIsSingleLetterGuess("a!"), true);
assert.equal(contentIsSingleLetterGuess("3"), true);
assert.equal(contentIsSingleLetterGuess("Alderaan"), false);
assert.equal(contentIsSingleLetterGuess("ok"), false);

assert.equal(reactionQualifiesAsOrphanWin(check, "a", true), false, "lettera giusta dell'impiccato");
assert.equal(reactionQualifiesAsOrphanWin(check, "a!", true), false, "lettera con punteggiatura");
assert.equal(reactionQualifiesAsOrphanWin(check, "Alderaan", true), true, "fallback ✔ del bot su una risposta vera");
assert.equal(reactionQualifiesAsOrphanWin(check, "Alderaan", false), false, "✔ messa da un utente");
assert.equal(reactionQualifiesAsOrphanWin(custom, "a", true), true, "VC_Events del bot anche su una lettera");
assert.equal(reactionQualifiesAsOrphanWin(custom, "Alderaan", false), false, "VC_Events messa da un utente");

assert.equal(
  textLooksLikeIncidentalWinMention(
    "<@123> hai vinto 2 partite di fila: questa la lasci agli altri, dalla prossima puoi tornare a vincere!",
  ),
  true,
);
assert.equal(
  textLooksLikeIncidentalWinMention("oggi hai già vinto 10 minigiochi: per vincere ancora torna domani!"),
  true,
);
assert.equal(textLooksLikeIncidentalWinMention("Tempo scaduto! Nessuno ha vinto questo minigioco."), true);
assert.equal(
  textLooksLikeIncidentalWinMention("Complimenti <@123>, hai vinto e guadagnato **50 exp**"),
  false,
);

console.log("minigameOrphanWinGuard: ok");
