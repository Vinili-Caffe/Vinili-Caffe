/** Raggruppa messaggi consecutivi dello stesso autore (stile social / Messenger). */

export const CHAT_GROUP_WINDOW_MS = 2 * 60 * 1000;

export type ChatGroupable = {
  authorId?: string | null;
  userId?: string | null;
  createdAt?: string | number | Date | null;
  at?: string | number | Date | null;
  authorKind?: string | null;
};

export type ChatGroupFlags = {
  /** Mostra avatar + nome + orario (primo della serie). */
  showHeader: boolean;
  isFirstInGroup: boolean;
  isLastInGroup: boolean;
  /** Gap ridotto rispetto al messaggio precedente. */
  stacked: boolean;
};

function authorKey(m?: ChatGroupable | null) {
  if (!m) return "";
  if (String(m.authorKind || "").toLowerCase() === "system") return `__system__:${String(m.authorId || m.userId || "")}`;
  return String(m.authorId || m.userId || "").trim();
}

function createdMs(m?: ChatGroupable | null) {
  if (!m) return 0;
  const raw = m.createdAt ?? m.at;
  if (raw == null) return 0;
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : 0;
  const t = new Date(raw).getTime();
  return Number.isFinite(t) ? t : 0;
}

function isSystem(m?: ChatGroupable | null) {
  return String(m?.authorKind || "").toLowerCase() === "system";
}

function canStackWith(prev?: ChatGroupable | null, curr?: ChatGroupable | null, windowMs = CHAT_GROUP_WINDOW_MS) {
  if (!prev || !curr) return false;
  if (isSystem(prev) || isSystem(curr)) return false;
  const a = authorKey(prev);
  const b = authorKey(curr);
  if (!a || !b || a !== b) return false;
  const prevTs = createdMs(prev);
  const currTs = createdMs(curr);
  if (!prevTs || !currTs) return true;
  return Math.abs(currTs - prevTs) <= windowMs;
}

export function getChatGroupFlags(
  messages: ChatGroupable[],
  index: number,
  opts?: { windowMs?: number },
): ChatGroupFlags {
  const windowMs = Math.max(15_000, Number(opts?.windowMs) || CHAT_GROUP_WINDOW_MS);
  const curr = messages[index];
  const prev = index > 0 ? messages[index - 1] : null;
  const next = index < messages.length - 1 ? messages[index + 1] : null;
  if (isSystem(curr)) {
    return { showHeader: true, isFirstInGroup: true, isLastInGroup: true, stacked: false };
  }
  const withPrev = canStackWith(prev, curr, windowMs);
  const withNext = canStackWith(curr, next, windowMs);
  return {
    showHeader: !withPrev,
    isFirstInGroup: !withPrev,
    isLastInGroup: !withNext,
    stacked: withPrev,
  };
}
