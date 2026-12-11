/**
 * Sweep dei mute scaduti.
 * Uno snapshot non permanente è un mute a tempo: quando il timeout Discord è finito
 * i ruoli vanno restituiti anche se il ruolo Muted è ancora addosso.
 * permanent=true è solo il mute messo a mano. Senza snapshot e senza timeout
 * il ruolo Muted è stato messo a mano e non va tolto da solo.
 */
type ExpiredMuteSweepAction = "wait" | "keep" | "restore";

function decideExpiredMuteSweep(input: {
  untilMs?: number | null;
  now?: number;
  hasMutedRole?: boolean;
  hasSnapshot?: boolean;
  permanent?: boolean;
}): ExpiredMuteSweepAction {
  const untilMs = input?.untilMs;
  const now = Number(input?.now);
  if (untilMs == null || (Number.isFinite(untilMs) && untilMs > now)) return "wait";
  if (input.permanent) return "keep";
  const timeoutCleared = !Number.isFinite(untilMs) || Number(untilMs) <= 0;
  if (!input.hasSnapshot && input.hasMutedRole && timeoutCleared) return "keep";
  return "restore";
}

export = { decideExpiredMuteSweep };
