
const NON_LATIN_LETTER_RE =
  /[\u0400-\u04FF\u0500-\u052F\u2DE0-\u2DFF\uA640-\uA69F\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF\u0590-\u05FF\u0900-\u097F\u0980-\u09FF\u0A00-\u0A7F\u0A80-\u0AFF\u0B00-\u0B7F\u0B80-\u0BFF\u0C00-\u0C7F\u0C80-\u0CFF\u0D00-\u0D7F\u0D80-\u0DFF\u0E00-\u0E7F\u0E80-\u0EFF\u1000-\u109F\u1700-\u171F\u1720-\u173F\u1740-\u175F\u1760-\u177F\u1780-\u17FF\u1800-\u18AF\u3040-\u309F\u30A0-\u30FF\u31F0-\u31FF\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF\uAC00-\uD7AF\u1100-\u11FF\u3130-\u318F]/u;

/** Inviti Discord non autorizzati (reg. 1.4). */
const DISCORD_INVITE_RE =
  /(?:https?:\/\/)?(?:www\.)?(?:discord(?:app)?\.com\/invite|discord\.gg|discord\.me|discord\.io|discord\.li)\/[a-z0-9-]+/iu;

/** Materiale esplicito / NSFW link comuni (reg. 2.1 / 2.2). */
const NSFW_LINK_RE =
  /(?:https?:\/\/)?(?:[a-z0-9-]+\.)*(?:pornhub|xvideos|xhamster|xnxx|onlyfans|chaturbate|stripchat|redtube|youporn|spankbang|nhentai|rule34)\.[a-z]{2,}(?:\/\S*)?/iu;

/** Eseguibili / payload pericolosi (reg. 2.2). */
const DANGEROUS_FILE_RE =
  /(?:^|[\s(])(?:[^\s/\\]+\.(?:exe|msi|bat|cmd|ps1|scr|jar|apk|dmg|vbs|js\.exe)|(?:https?:\/\/\S+\.(?:exe|msi|bat|cmd|ps1|scr|jar|apk)))\b/iu;

/** Zalgo / testo illeggibile. */
const ZALGO_RE = /[\u0300-\u036f]{3,}/u;

function countMatches(text?, re?) {
  const m = String(text || "").match(re);
  return m ? m.length : 0;
}

function hasForeignScriptSpam(text?) {
  const raw = String(text || "");
  if (!raw.trim()) return false;

  const nonLatin = countMatches(raw, new RegExp(NON_LATIN_LETTER_RE.source, "gu"));
  if (!nonLatin) return false;
  if (nonLatin >= 3) return true;

  const latinLetters = countMatches(raw, /[A-Za-zÀ-ÖØ-öø-ÿ]/g);
  if (latinLetters === 0) return true;

  const letterTotal = latinLetters + nonLatin;
  if (letterTotal >= 8 && nonLatin / letterTotal >= 0.25) return true;

  return false;
}

function isMarkovPolicyBlockedText(text?) {
  const raw = String(text || "");
  if (!raw.trim()) return false;
  if (hasForeignScriptSpam(raw)) return true;
  if (DISCORD_INVITE_RE.test(raw)) return true;
  if (NSFW_LINK_RE.test(raw)) return true;
  if (DANGEROUS_FILE_RE.test(raw)) return true;
  if (ZALGO_RE.test(raw)) return true;
  return false;
}

function filterPolicyBlockedLines(lines?) {
  const list = Array.isArray(lines) ? lines : [];
  return list.filter((line?) => !isMarkovPolicyBlockedText(line));
}

export = {
  isMarkovPolicyBlockedText,
  filterPolicyBlockedLines,
};
