/** Single-char prefixes used by Vinili/Coffee and many other Discord bots. */
const COMMAND_LINE_RE = /^([+,./!?$%~-])([a-zA-Z0-9_-]+)(?:\s+(.*))?$/;

/** Multi-char prefixes from third-party bots (Pokétwo, OwO, FredBoat, etc.). No "pls"/"please": chat normale. */
const MULTI_BOT_PREFIX_RE =
  /^(?:p!\s*|owo\s+|m!\s*|a!\s*|t!\s*|s!\s*|k!\s*|r!\s*|b!\s*|=\s*|>>\s*|-\s+)[a-zA-Z0-9_]/i;

function looksLikeWrittenCommand(text?) {
  const trimmed = String(text || "").trim();
  if (!trimmed) return false;
  if (MULTI_BOT_PREFIX_RE.test(trimmed)) return true;
  return COMMAND_LINE_RE.test(trimmed);
}

/** True for any bot-command-looking line (ours or other bots). Keep these out of the corpus. */
function isCommandLikeCollectLine(text?) {
  return looksLikeWrittenCommand(text);
}

function filterCommandLikeLines(lines?) {
  const list = Array.isArray(lines) ? lines : [];
  return list.filter((line?) => !isCommandLikeCollectLine(line));
}

export = {
  COMMAND_LINE_RE,
  looksLikeWrittenCommand,
  isCommandLikeCollectLine,
  filterCommandLikeLines,
};
