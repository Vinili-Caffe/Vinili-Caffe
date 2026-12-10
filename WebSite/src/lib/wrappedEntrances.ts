import type { TargetAndTransition, Transition } from "motion/react";

/**
 * Come entra ogni schermata del Rewind: ognuna a modo suo, così il passaggio da una all'altra
 * non è sempre lo stesso scivolamento. Con «riduci movimento» resta solo la dissolvenza.
 */
type Entrance = { initial: TargetAndTransition; animate: TargetAndTransition; transition: Transition };

const ease = [0.22, 1, 0.36, 1] as const;
const spring = { type: "spring", stiffness: 260, damping: 18 } as const;
const base: TargetAndTransition = { opacity: 1, x: 0, y: 0, scale: 1, rotate: 0, rotateX: 0, rotateY: 0, skewX: 0, filter: "blur(0px)" };

const ENTRANCES: Record<string, Entrance> = {
  /* saluto: esce dalla nebbia */
  hello: { initial: { opacity: 0, scale: 0.85, filter: "blur(14px)" }, animate: base, transition: { duration: 0.9, ease } },
  /* giorni: sale dal basso, con calma */
  days: { initial: { opacity: 0, y: 90 }, animate: base, transition: { duration: 0.75, ease } },
  /* messaggi: entra di corsa da destra, inclinato */
  messages: { initial: { opacity: 0, x: 140, skewX: -10 }, animate: base, transition: { duration: 0.6, ease } },
  /* giorno record: arriva da vicinissimo, come un flash */
  peak: { initial: { opacity: 0, scale: 1.3, filter: "blur(10px)" }, animate: base, transition: { duration: 0.7, ease } },
  /* seconda casa: scivola da sinistra, come una porta che si apre */
  channel: { initial: { opacity: 0, x: -140, rotateY: 25 }, animate: base, transition: { duration: 0.7, ease } },
  /* vocale: gira entrando, come un disco sul piatto */
  voice: { initial: { opacity: 0, rotate: -10, y: 50 }, animate: base, transition: { duration: 0.8, ease } },
  /* canale vocale: sale ruotando, come una manopola del volume */
  voicechannel: { initial: { opacity: 0, x: 120, rotate: 6 }, animate: base, transition: { duration: 0.75, ease } },
  /* giorno o notte: scende dall'alto, come il sole o la luna */
  owl: { initial: { opacity: 0, y: -100 }, animate: base, transition: { duration: 0.85, ease } },
  /* sostegno: cade e rimbalza */
  support: { initial: { opacity: 0, y: -160 }, animate: base, transition: spring },
  /* boost: esplode da piccolo, con una rotazione */
  boost: { initial: { opacity: 0, scale: 0.55, rotate: 8 }, animate: base, transition: { ...spring, stiffness: 220 } },
  /* minigiochi: si ribalta come una carta sul tavolo */
  games: { initial: { opacity: 0, rotateX: 75, y: 30 }, animate: base, transition: { duration: 0.8, ease } },
  /* bacheca: appuntata storta, poi si raddrizza */
  board: { initial: { opacity: 0, rotate: -12, x: -70, y: 40 }, animate: base, transition: { ...spring, damping: 16 } },
  /* teschi: entra tremando dalle risate */
  skull: {
    initial: { opacity: 0, scale: 0.9 },
    animate: { ...base, rotate: [0, -5, 5, -3, 3, 0] },
    transition: { duration: 0.75, ease, rotate: { duration: 0.6, delay: 0.15 } },
  },
  /* ti rende particolare: si mette a fuoco */
  particular: { initial: { opacity: 0, filter: "blur(18px)", scale: 1.05 }, animate: base, transition: { duration: 0.9, ease } },
  /* ruolo: si gira come la copertina di un disco */
  role: { initial: { opacity: 0, rotateY: -85 }, animate: base, transition: { duration: 0.9, ease } },
  /* ringraziamento: dissolvenza soft sul video */
  thanks: { initial: { opacity: 0 }, animate: base, transition: { duration: 0.55, ease } },
  /* fine: sale piano */
  share: { initial: { opacity: 0, y: 40 }, animate: base, transition: { duration: 0.6, ease } },
};

const FALLBACK: Entrance = { initial: { opacity: 0, y: 40 }, animate: base, transition: { duration: 0.5, ease } };

export function entranceFor(key: string, reduce: boolean): Entrance {
  if (reduce) return { initial: { opacity: 0 }, animate: { opacity: 1 }, transition: { duration: 0.15 } };
  return ENTRANCES[key] || FALLBACK;
}

/** il numero grande: anche lui entra in modo diverso per ogni scheda */
const STAT_IN: Record<string, TargetAndTransition> = {
  days: { opacity: 0, y: 60 },
  messages: { opacity: 0, x: 60, skewX: -8 },
  peak: { opacity: 0, scale: 1.7 },
  channel: { opacity: 0, x: -60 },
  voice: { opacity: 0, rotate: -14, y: 30 },
  voicechannel: { opacity: 0, x: 50, rotate: 10 },
  owl: { opacity: 0, y: -50 },
  support: { opacity: 0, y: -70 },
  boost: { opacity: 0, scale: 0.4 },
  games: { opacity: 0, rotateX: 90 },
  board: { opacity: 0, x: 40, rotate: 8 },
  skull: { opacity: 0, scale: 2.2 },
  particular: { opacity: 0, filter: "blur(12px)" },
};

export function statEntranceFor(key: string): TargetAndTransition {
  return STAT_IN[key] || { opacity: 0, y: 40, scale: 0.94 };
}
