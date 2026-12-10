/** Mood visivo + audio per ogni scheda Wrapped. */

export type WrappedMoodId =
  | "hello"
  | "days"
  | "messages"
  | "voice"
  | "support"
  | "boost"
  | "games"
  | "board"
  | "peak"
  | "channel"
  | "voicechannel"
  | "owl"
  | "skull"
  | "particular"
  | "role"
  | "thanks"
  | "share"
  | "default";

export type WrappedMood = {
  id: WrappedMoodId;
  /** Gradient CSS background */
  bg: string;
  glow: string;
  accent: string;
  /** colore pieno della scheda (stile copertina) */
  paper: string;
  /** testo sulla scheda */
  ink: string;
  /** evidenziatore e dettagli sulla scheda */
  mark: string;
  particle: "vinyl" | "steam" | "spark" | "wave" | "star" | "coin" | "note" | "confetti";
  /** Frequenze motif (Hz) suonate in sequenza */
  motif: number[];
  motifKind: "arpeggio" | "chord" | "pulse" | "rise" | "twinkle";
};

const MOODS: Record<WrappedMoodId, WrappedMood> = {
  hello: {
    id: "hello",
    paper: "#180d2f",
    ink: "#f3ecff",
    mark: "#5fe6ff",
    bg: "radial-gradient(120% 80% at 50% 20%, #4a2a18 0%, #140b28 45%, #07040f 100%)",
    glow: "rgba(95, 230, 255,0.35)",
    accent: "#5fe6ff",
    particle: "vinyl",
    motif: [196, 247, 294, 392],
    motifKind: "arpeggio",
  },
  days: {
    id: "days",
    paper: "#efe3cc",
    ink: "#2a1a10",
    mark: "#c8553d",
    bg: "radial-gradient(100% 90% at 30% 10%, #2a1a4a 0%, #1c120e 50%, #0c0806 100%)",
    glow: "rgba(212,165,116,0.28)",
    accent: "#d9c8ff",
    particle: "steam",
    motif: [220, 277, 330],
    motifKind: "chord",
  },
  messages: {
    id: "messages",
    paper: "#d4512c",
    ink: "#fff1e0",
    mark: "#2a120a",
    bg: "radial-gradient(110% 85% at 70% 0%, #5a3018 0%, #24160f 48%, #0b0617 100%)",
    glow: "rgba(255,170,90,0.32)",
    accent: "#ffb86b",
    particle: "spark",
    motif: [523, 392, 523, 659],
    motifKind: "pulse",
  },
  voice: {
    id: "voice",
    paper: "#183b45",
    ink: "#e6f3ef",
    mark: "#7fd1c0",
    bg: "radial-gradient(120% 90% at 50% 100%, #2a1810 0%, #120c18 40%, #080610 100%)",
    glow: "rgba(180,120,255,0.18)",
    accent: "#d4a574",
    particle: "wave",
    motif: [110, 147, 185, 220],
    motifKind: "pulse",
  },
  support: {
    id: "support",
    paper: "#e6a935",
    ink: "#2b1a06",
    mark: "#7a2e12",
    bg: "radial-gradient(100% 80% at 50% 0%, #3a2410 0%, #140b28 55%, #0a0806 100%)",
    glow: "rgba(255,200,100,0.3)",
    accent: "#ffd27a",
    particle: "coin",
    motif: [349, 440, 523],
    motifKind: "twinkle",
  },
  boost: {
    id: "boost",
    paper: "#7b2f55",
    ink: "#ffe9f2",
    mark: "#ffb0d0",
    bg: "radial-gradient(110% 90% at 20% 0%, #5a2810 0%, #2a140c 40%, #100808 100%)",
    glow: "rgba(255,140,60,0.4)",
    accent: "#ff9a4a",
    particle: "confetti",
    motif: [262, 330, 392, 523],
    motifKind: "rise",
  },
  games: {
    id: "games",
    paper: "#4f6428",
    ink: "#f3f6df",
    mark: "#e5f28a",
    bg: "radial-gradient(100% 85% at 80% 20%, #243018 0%, #141810 50%, #080a08 100%)",
    glow: "rgba(160,220,100,0.28)",
    accent: "#b8e070",
    particle: "note",
    motif: [392, 494, 587, 494],
    motifKind: "arpeggio",
  },
  board: {
    id: "board",
    paper: "#e8b4a6",
    ink: "#3a1410",
    mark: "#8c2f1f",
    bg: "radial-gradient(100% 85% at 25% 15%, #4a2420 0%, #1e100e 50%, #0a0605 100%)",
    glow: "rgba(240,160,140,0.3)",
    accent: "#f4b8a4",
    particle: "spark",
    motif: [330, 415, 494, 659],
    motifKind: "twinkle",
  },
  peak: {
    id: "peak",
    paper: "#2d55a8",
    ink: "#eef3ff",
    mark: "#ffd36b",
    bg: "radial-gradient(100% 85% at 70% 15%, #1c2c55 0%, #0f1426 50%, #06080f 100%)",
    glow: "rgba(140,170,255,0.3)",
    accent: "#9cb8ff",
    particle: "spark",
    motif: [262, 330, 392, 523],
    motifKind: "rise",
  },
  channel: {
    id: "channel",
    paper: "#bfe3cf",
    ink: "#0f2e22",
    mark: "#2f7a55",
    bg: "radial-gradient(100% 85% at 30% 20%, #1d3a2c 0%, #0f1c16 50%, #060a08 100%)",
    glow: "rgba(150,230,190,0.28)",
    accent: "#9fe0bd",
    particle: "wave",
    motif: [294, 370, 440],
    motifKind: "chord",
  },
  voicechannel: {
    id: "voicechannel",
    paper: "#a63d40",
    ink: "#fff0ea",
    mark: "#ffc2a8",
    bg: "radial-gradient(100% 85% at 70% 20%, #4a1c1e 0%, #1f0d0e 50%, #0b0505 100%)",
    glow: "rgba(255,154,138,0.3)",
    accent: "#ff9a8a",
    particle: "wave",
    motif: [220, 262, 330, 262],
    motifKind: "arpeggio",
  },
  owl: {
    id: "owl",
    paper: "#3b2a1e",
    ink: "#f7e7c6",
    mark: "#f0a64a",
    bg: "radial-gradient(100% 85% at 60% 10%, #3a2616 0%, #1a110b 50%, #090604 100%)",
    glow: "rgba(240,166,74,0.3)",
    accent: "#f0a64a",
    particle: "star",
    motif: [440, 554, 659, 880],
    motifKind: "twinkle",
  },
  skull: {
    id: "skull",
    paper: "#2a2a2e",
    ink: "#f4f1ea",
    mark: "#c6ff5e",
    bg: "radial-gradient(100% 85% at 50% 15%, #2a2d22 0%, #141512 50%, #080807 100%)",
    glow: "rgba(198,255,94,0.25)",
    accent: "#c6ff5e",
    particle: "spark",
    motif: [196, 185, 175, 165],
    motifKind: "pulse",
  },
  particular: {
    id: "particular",
    paper: "#2b2150",
    ink: "#eeeaff",
    mark: "#c7b6ff",
    bg: "radial-gradient(120% 100% at 50% 0%, #1a1030 0%, #100818 45%, #06040c 100%)",
    glow: "rgba(160,120,255,0.28)",
    accent: "#c4a0ff",
    particle: "star",
    motif: [185, 233, 277, 233],
    motifKind: "twinkle",
  },
  role: {
    id: "role",
    paper: "#f2e6d0",
    ink: "#180d2f",
    mark: "#c8553d",
    bg: "radial-gradient(100% 90% at 50% 30%, #4a3018 0%, #1c120c 50%, #07040f 100%)",
    glow: "rgba(240,190,120,0.42)",
    accent: "#f5d09a",
    particle: "confetti",
    motif: [262, 330, 392, 523, 659],
    motifKind: "rise",
  },
  thanks: {
    id: "thanks",
    paper: "#0a0705",
    ink: "#f3ecff",
    mark: "#5fe6ff",
    bg: "radial-gradient(110% 85% at 50% 20%, #2a1a10 0%, #10091f 55%, #060402 100%)",
    glow: "rgba(95, 230, 255,0.22)",
    accent: "#5fe6ff",
    particle: "steam",
    motif: [196, 247, 294],
    motifKind: "chord",
  },
  share: {
    id: "share",
    paper: "#160f0b",
    ink: "#f3ecff",
    mark: "#d9c8ff",
    bg: "radial-gradient(110% 85% at 50% 10%, #2a1a4a 0%, #18110c 55%, #0a0705 100%)",
    glow: "rgba(212,160,100,0.3)",
    accent: "#d9c8ff",
    particle: "vinyl",
    motif: [196, 247, 294],
    motifKind: "chord",
  },
  default: {
    id: "default",
    paper: "#22133f",
    ink: "#f3ecff",
    mark: "#5fe6ff",
    bg: "radial-gradient(100% 80% at 50% 0%, #22133f 0%, #120c0a 60%, #080604 100%)",
    glow: "rgba(200,150,100,0.25)",
    accent: "#5fe6ff",
    particle: "spark",
    motif: [220, 277, 330],
    motifKind: "arpeggio",
  },
};

export function moodForStoryKey(key: string): WrappedMood {
  const k = String(key || "").toLowerCase();
  if (k in MOODS) return MOODS[k as WrappedMoodId];
  if (k === "support" || k.startsWith("vote")) return MOODS.support;
  return MOODS.default;
}
