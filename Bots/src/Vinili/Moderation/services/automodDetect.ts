/** Automod: riconoscimento delle violazioni in un messaggio. */
const IDs: any = require("../../Config/ids") as typeof import("../../Config/ids");
const { ACTIVITY_MAIN_GUILD_ID } = require("../../Community/schemas/communitySchemas") as typeof import("../../Community/schemas/communitySchemas");
const { TEXT_RULES, nowMs } = require("./automodText") as typeof import("./automodText");
const { PANIC_MODE, getPanicState } = require("./automodEmbeds") as typeof import("./automodEmbeds");
const { findHateSpeechMatch } = require("../utils/automodHateSpeechMatch") as typeof import("../utils/automodHateSpeechMatch");

const AUTOMOD_IMAGE_ONLY_MAX_COUNT = 30;
const AUTOMOD_IMAGE_ONLY_HEAT_MULTIPLIER = 0.12;

function isAutomodMainGuild(guildId?) {
  const gid = String(guildId || "").trim();
  if (!gid) return false;
  const mainId = String(ACTIVITY_MAIN_GUILD_ID || IDs.guilds?.main || "").trim();
  return Boolean(mainId && gid === mainId);
}
const SUSPICIOUS_ACCOUNT_STRONG_KEYS = new Set([
  "mention_user",
  "mention_role",
  "mention_everyone",
  "mention_hour_cap",
  "mentions_lockdown",
  "invite",
  "scam_pattern",
  "scam_image_bait",
  "grabbed_scam_image",
  "nsfw_link",
  "link_blacklist",
  "attachment_embed",
  "attachment_image",
  "attachment_file",
  "attachment_link",
  "attachment_sticker",
]);
const SPAM_WHITELIST_CATEGORY_IDS = new Set([].filter(Boolean).map(String),);
const INVITE_WHITELIST_CHANNEL_IDS = new Set([IDs?.channels?.partnerships, "1442569193470824448",].filter(Boolean).map(String),);
const MENTION_WHITELIST_CHANNEL_IDS = new Set([IDs?.channels?.partnerships, "1442569193470824448",].filter(Boolean).map(String),);
const EVERYONE_WHITELIST_CHANNEL_IDS = new Set([IDs?.channels?.partnerships, "1442569193470824448",].filter(Boolean).map(String),);

function isWhitelistedByChannel(channelId?, parentChannelId?, setRef?) {
  const set = setRef instanceof Set ? setRef : new Set();
  if (!set.size) return false;
  return set.has(String(channelId || "")) || set.has(String(parentChannelId || ""));
}

function applyProfileHeat(heat?, profile?) {
  const multiplier = Number(profile?.heatMultiplier || 1);
  const scaled = Number(heat || 0) * (Number.isFinite(multiplier) ? multiplier : 1);
  return Number(Math.max(0, scaled).toFixed(2));
}

function resolveAttachmentHeatScale(profile?) {
  const configured = Number(profile?.attachmentHeatMultiplier);
  if (!Number.isFinite(configured)) return null;
  return Math.max(0, Math.min(1, configured));
}

function resolveImageOnlyMaxCount(profile?) {
  const configured = Number(profile?.imageOnlyMaxCount);
  if (Number.isFinite(configured) && configured > 0) return Math.floor(configured);
  return AUTOMOD_IMAGE_ONLY_MAX_COUNT;
}

function isPanicModeActive(guildId?, at = nowMs()) {
  if (!PANIC_MODE.enabled) return false;
  const state = getPanicState(guildId);
  return state.activeUntil > at;
}

function detectInvite(content?) {
  const text = String(content || "");
  const match = text.match(/(?:https?:\/\/)?(?:www\.)?(?:discord\.gg|discord(?:app)?\.com\/invite)\/([a-zA-Z0-9-]{2,})/i,);
  return match ? String(match[1] || "").toLowerCase() : null;
}

function findBlacklistedWordMatch(content?) {
  if (!TEXT_RULES.wordBlacklist.enabled) return null;
  if (TEXT_RULES.wordBlacklist.useRacistList === false) return null;
  return findHateSpeechMatch(content);
}

function countZalgo(content?) {
  return (String(content || "").match(/[\u0300-\u036f]/g) || []).length;
}

/* asciiArtBinary1: messaggi fatti interamente di disegni a caratteri (ASCII art, braille, blocchi) o di codice binario */
function alnumRatio(s: string) {
  if (!s.length) return 1;
  return (s.match(/[\p{L}\p{N}]/gu) || []).length / s.length;
}

/* il messaggio è solo una fila di codici che, decodificati, danno almeno 4 lettere di testo leggibile */
function decodeAsciiCodes(t: string): string | null {
  const s = t.replace(/[,;]/g, " ").trim();
  if (!s) return null;
  const tokens = s.split(/\s+/).flatMap((tok) => tok.split(/(?=\\x|0x|&#)/i)).filter(Boolean);
  if (tokens.length < 4) return null;
  const nums: number[] = [];
  const allHexish = tokens.every((tok) => /^(?:0x|\\x)?[0-9a-f]{2}$/i.test(tok));
  const allEntity = tokens.every((tok) => /^&#x?[0-9a-f]+;?$/i.test(tok));
  const allDec = tokens.every((tok) => /^\d{2,3}$/.test(tok));
  if (!allHexish && !allEntity && !allDec) return null;
  for (const tok of tokens) {
    let n = NaN;
    if (allEntity) n = /^&#x/i.test(tok) ? parseInt(tok.replace(/^&#x|;$/gi, ""), 16) : parseInt(tok.replace(/^&#|;$/g, ""), 10);
    else if (allDec) n = parseInt(tok, 10);
    else n = parseInt(tok.replace(/^(?:0x|\\x)/i, ""), 16);
    nums.push(n);
  }
  const tryText = (arr: number[]) => {
    if (!arr.every((n) => Number.isFinite(n) && n >= 32 && n <= 126)) return null;
    const txt = String.fromCharCode(...arr);
    const letters = (txt.match(/[a-zA-Z]/g) || []).length;
    return letters >= 4 && (letters + (txt.match(/[ .,!?']/g) || []).length) / txt.length >= 0.8 ? txt : null;
  };
  let txt = tryText(nums);
  /* gruppi da 2 cifre validi sia come decimale che come esadecimale: si prova anche in esadecimale */
  if (!txt && allDec && allHexish) {
    txt = tryText(tokens.map((tok) => parseInt(tok, 16)));
  }
  return txt;
}

function detectAsciiArtOrBinary(content?): { kind: "binary" | "ascii_art"; info: string } | null {
  let t = String(content || "");
  t = t.replace(/```[a-z0-9+-]*\n?/gi, "\n").replace(/`/g, "");
  t = t.replace(/<a?:\w+:\d+>/g, " ").replace(/<[@#][!&]?\d+>/g, " ").replace(/https?:\/\/\S+/g, " ");
  t = t.replace(/\p{Extended_Pictographic}|\ufe0f|\u200d/gu, " ");
  const compact = t.replace(/\s+/g, "");
  if (!compact) return null;

  /* binario: solo 0 e 1, almeno 3 byte (o 2 gruppi da 8) */
  if (/^[01]+$/.test(compact)) {
    const groups = t.trim().split(/\s+/);
    if (compact.length >= 24 || (groups.length >= 2 && groups.every((g) => g.length >= 7))) {
      return { kind: "binary", info: `testo in codice binario (${compact.length} cifre)` };
    }
  }

  /* testo scritto in codici ASCII: decimali (72 101 108…), esadecimali (48 65 6c… / 0x48 / \x48) o &#72; */
  {
    const codes = decodeAsciiCodes(t);
    if (codes) return { kind: "binary", info: `testo in codici ASCII (${codes.length} lettere)` };
  }

  const lines = t.split("\n").filter((l) => l.trim().length > 0);

  /* disegni in braille (\u28ff\u28ff) o con blocchi/cornici (\u2588\u2593\u2591 \u2554\u2550\u2557) */
  const braille = (t.match(/[\u2800-\u28ff]/g) || []).length;
  const blocks = (t.match(/[\u2500-\u259f]/g) || []).length;
  if ((braille >= 40 || blocks >= 40) && (braille + blocks) / compact.length >= 0.6) {
    return { kind: "ascii_art", info: `disegno a caratteri (${braille + blocks} simboli)` };
  }

  /* ASCII art classica: pi\u00f9 righe fatte quasi solo di simboli ( / \ _ | # * \u2026 ) */
  if (lines.length >= 4 && compact.length >= 20 && alnumRatio(compact) < 0.3) {
    const artLines = lines.filter((l) => {
      const c = l.replace(/\s+/g, "");
      return c.length >= 3 && alnumRatio(c) < 0.35;
    }).length;
    if (artLines >= 4 && artLines >= lines.length * 0.6) {
      return { kind: "ascii_art", info: `ASCII art (${lines.length} righe)` };
    }
  }
  return null;
}

export = { AUTOMOD_IMAGE_ONLY_HEAT_MULTIPLIER, isAutomodMainGuild, SUSPICIOUS_ACCOUNT_STRONG_KEYS, SPAM_WHITELIST_CATEGORY_IDS, INVITE_WHITELIST_CHANNEL_IDS, MENTION_WHITELIST_CHANNEL_IDS, EVERYONE_WHITELIST_CHANNEL_IDS, isWhitelistedByChannel, applyProfileHeat, resolveAttachmentHeatScale, resolveImageOnlyMaxCount, isPanicModeActive, detectInvite, findBlacklistedWordMatch, countZalgo, detectAsciiArtOrBinary };
