/**
 * Recupero premi al riavvio: distingue la reazione di vittoria del bot
 * dalle spunte dell'impiccato e dagli avvisi «hai vinto» che non sono un premio.
 *
 * L'impiccato mette ✔ su ogni lettera giusta (non solo sulla parola risolta).
 * Trattare quella spunta come vittoria, al boot, assegnava EXP, crediti evento
 * e azzerava le serie di tutti gli altri.
 */
const WIN_EMOJI_ID = "1482706144953897223";

function reactionIsCustomMinigameWinEmoji(reaction?) {
  const id = String(reaction?.emoji?.id || "").trim();
  if (id === WIN_EMOJI_ID) return true;
  const name = String(reaction?.emoji?.name || "").trim();
  if (name === "VC_Events") return true;
  return String(reaction?.emoji ?? "").includes(WIN_EMOJI_ID);
}

function reactionIsUnicodeWinFallback(reaction?) {
  const name = String(reaction?.emoji?.name || "").trim();
  if (name === "\u2714" || name === "\u2714\uFE0F") return true;
  const raw = String(reaction?.emoji ?? "");
  return raw === "\u2714" || raw === "\u2714\uFE0F";
}

/** Stessa normalizzazione dell'impiccato: una sola lettera scritta in chat. */
function contentIsSingleLetterGuess(content?) {
  const normalized = String(content || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const parts = normalized.split(" ").filter(Boolean);
  return parts.length === 1 && parts[0].length === 1;
}

/**
 * La reazione conta come vittoria orfana solo se l'ha messa il bot.
 * ✔ del bot su una lettera sola è la conferma dell'impiccato, non la vittoria
 * (quella, se l'emoji custom fallisce, sta su una risposta più lunga).
 * VC_Events del bot conta sempre, anche su una risposta di una lettera.
 */
function reactionQualifiesAsOrphanWin(reaction?, content?, botReacted?) {
  if (!botReacted) return false;
  if (reactionIsCustomMinigameWinEmoji(reaction)) return true;
  if (reactionIsUnicodeWinFallback(reaction) && !contentIsSingleLetterGuess(content)) return true;
  return false;
}

/** Avvisi di pausa / tetto / timeout: contengono «ha vinto» ma non sono un annuncio premio. */
function textLooksLikeIncidentalWinMention(text?) {
  return /nessuno|di fila|torna domani|tempo scaduto/i.test(String(text || ""));
}

export = {
  WIN_EMOJI_ID,
  reactionIsCustomMinigameWinEmoji,
  reactionIsUnicodeWinFallback,
  contentIsSingleLetterGuess,
  reactionQualifiesAsOrphanWin,
  textLooksLikeIncidentalWinMention,
};
