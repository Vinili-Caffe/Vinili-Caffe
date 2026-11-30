/** Risolve input utente (it / italiano / english…) → codice lingua supportato. */

const ALIASES: Record<string, string[]> = {
  it: ["it", "ita", "italiano", "italian", "italy"],
  en: ["en", "eng", "english", "inglese", "ingles"],
  es: ["es", "spa", "español", "espanol", "spanish", "spagnolo"],
  fr: ["fr", "fra", "français", "francais", "french", "francese"],
  de: ["de", "deu", "ger", "deutsch", "german", "tedesco", "tedesca"],
  pt: ["pt", "por", "português", "portugues", "portuguese", "portoghese"],
  ru: ["ru", "rus", "russian", "russo", "русский"],
  zh: ["zh", "zh-cn", "zh-tw", "chinese", "cinese", "中文", "mandarino"],
  ja: ["ja", "jp", "jpn", "japanese", "giapponese", "日本語"],
  ko: ["ko", "kor", "korean", "coreano", "한국어"],
  ar: ["ar", "ara", "arabic", "arabo", "العربية"],
  nl: ["nl", "dut", "dutch", "olandese", "nederlands"],
  pl: ["pl", "pol", "polish", "polacco"],
  tr: ["tr", "tur", "turkish", "turco"],
  hi: ["hi", "hin", "hindi", "indiano"],
  id: ["id", "ind", "indonesian", "indonesiano"],
  uk: ["uk", "ukr", "ukrainian", "ucraino"],
  vi: ["vi", "vie", "vietnamese", "vietnamita"],
  ro: ["ro", "ron", "romanian", "rumeno"],
  sv: ["sv", "swe", "swedish", "svedese"],
};

const LANG_LABELS_IT: Record<string, string> = {
  it: "italiano",
  en: "inglese",
  es: "spagnolo",
  fr: "francese",
  de: "tedesco",
  pt: "portoghese",
  ru: "russo",
  zh: "cinese",
  ja: "giapponese",
  ko: "coreano",
  ar: "arabo",
  nl: "olandese",
  pl: "polacco",
  tr: "turco",
  hi: "hindi",
  id: "indonesiano",
  uk: "ucraino",
  vi: "vietnamita",
  ro: "rumeno",
  sv: "svedese",
  auto: "sconosciuta",
};

function normalizeLangInput(raw?) {
  return String(raw || "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^a-z0-9\s-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function resolveTraduciLang(raw?) {
  const n = normalizeLangInput(raw);
  if (!n) return null;
  if (ALIASES[n]) return n;
  for (const [code, list] of Object.entries(ALIASES)) {
    if (list.includes(n)) return code;
  }
  // "in inglese" / "to french"
  for (const [code, list] of Object.entries(ALIASES)) {
    for (const alias of list) {
      if (n === `in ${alias}` || n === `to ${alias}`) return code;
    }
  }
  return null;
}

function traduciLangLabel(code?) {
  const c = String(code || "auto").toLowerCase().split("-")[0];
  return LANG_LABELS_IT[c] || c || "sconosciuta";
}

function supportedTraduciLangHint() {
  return "es. italiano, inglese, spagnolo, francese, tedesco…";
}

export = {
  resolveTraduciLang,
  traduciLangLabel,
  supportedTraduciLangHint,
  LANG_LABELS_IT,
};
