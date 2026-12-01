/**
 * Testo Discord → plain per toast / UI che non renderizzano markdown né emoji custom.
 * Es. `<:VC_x:123> **Festival** attivo` → `Festival attivo`
 */
export function discordPlainText(raw: string): string {
  return String(raw || "")
    .replace(/<a?:[A-Za-z0-9_~]{1,64}:\d{15,22}>/g, "")
    .replace(/<@!?&?\d{15,22}>/g, "")
    .replace(/<#\d{15,22}>/g, "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/__(.+?)__/g, "$1")
    .replace(/~~(.+?)~~/g, "$1")
    .replace(/\|\|(.+?)\|\|/g, "$1")
    .replace(/`{1,3}([^`]+)`{1,3}/g, "$1")
    .replace(/(^|[\s(])\*(?!\s)(.+?)(?!\s)\*(?=[\s).,!?;:]|$)/g, "$1$2")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}
