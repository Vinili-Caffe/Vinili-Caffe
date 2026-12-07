/**
 * Emoji usabili da Caffè/Groove (e qualsiasi bot senza le app emoji Vinili).
 * I VC_* del catalogo appartengono al bot Vinili → negli altri restano testo `:VC_Cross:`.
 */
const twinSafeEmojis = {
  cross: "❌",
  ok: "✅",
  attention: "⚠️",
  alert: "🚨",
  user: "👤",
  spotify: "🎵",
  left: "⬅️",
  right: "➡️",
  lock: "🔒",
  rocket: "🚀",
  arrow: "➡️",
} as const;

export = twinSafeEmojis;
