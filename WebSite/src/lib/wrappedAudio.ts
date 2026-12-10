import type { WrappedMood } from "./wrappedMoods";

/** Stings sintetici per slide + una base musicale in sottofondo (file in /public/suoni). */

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let muted = false;

/* base musicale: passa da un suo volume (musicGain) dentro lo stesso AudioContext degli effetti,
   così si regola anche su iPhone (lì il volume dell'elemento <audio> non conta) */
const BGM_SRC = "/suoni/rewind-base.mp3";
/** il brano è forte (≈ -15 dB): sotto agli effetti va tenuto basso */
const BGM_LEVEL = 0.13;
let bgmEl: HTMLAudioElement | null = null;
let bgmGain: GainNode | null = null;
let bgmWanted = false;
let bgmPauseTimer: number | null = null;

function ensureCtx(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  if (!ctx) {
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.22;
    master.connect(ctx.destination);
  }
  return ctx;
}

export function setWrappedAudioMuted(next: boolean) {
  muted = next;
  if (master && ctx) {
    master.gain.cancelScheduledValues(ctx.currentTime);
    master.gain.setValueAtTime(muted ? 0 : 0.22, ctx.currentTime);
  }
  if (bgmWanted) {
    if (muted) fadeBgm(0, 0.35, true);
    else void resumeBgm();
  }
}

function ensureBgm(): boolean {
  const c = ensureCtx();
  if (!c) return false;
  if (bgmEl && bgmGain) return true;
  try {
    const el = new Audio(BGM_SRC);
    el.loop = true;
    el.preload = "auto";
    el.crossOrigin = "anonymous";
    const src = c.createMediaElementSource(el);
    const g = c.createGain();
    g.gain.value = 0;
    src.connect(g);
    g.connect(c.destination);
    bgmEl = el;
    bgmGain = g;
    return true;
  } catch {
    return false;
  }
}

function fadeBgm(to: number, seconds: number, pauseAfter = false) {
  if (!ctx || !bgmGain) return;
  const t = ctx.currentTime;
  bgmGain.gain.cancelScheduledValues(t);
  bgmGain.gain.setValueAtTime(bgmGain.gain.value, t);
  bgmGain.gain.linearRampToValueAtTime(to, t + seconds);
  if (bgmPauseTimer != null) window.clearTimeout(bgmPauseTimer);
  bgmPauseTimer = null;
  if (pauseAfter) {
    bgmPauseTimer = window.setTimeout(() => {
      bgmPauseTimer = null;
      if (!bgmWanted || muted) bgmEl?.pause();
    }, seconds * 1000 + 60);
  }
}

async function resumeBgm() {
  if (!bgmWanted || muted || !ensureBgm() || !bgmEl) return;
  const c = ctx!;
  if (c.state === "suspended") await c.resume().catch(() => null);
  try {
    await bgmEl.play();
  } catch {
    /* il browser vuole un tocco prima: riproverà al prossimo */
    return;
  }
  fadeBgm(BGM_LEVEL, 1.8);
}

/** Avvia (con entrata sfumata) la base in sottofondo. Da chiamare dopo un tocco/clic. */
export function startWrappedMusic() {
  bgmWanted = true;
  void resumeBgm();
}

/** Ferma la base con una breve sfumatura e torna all'inizio del brano. */
export function stopWrappedMusic() {
  bgmWanted = false;
  if (!bgmEl) return;
  fadeBgm(0, 0.6, true);
  window.setTimeout(() => {
    if (!bgmWanted && bgmEl) bgmEl.currentTime = 0;
  }, 700);
}

/** Abbassa/riprende la base senza spegnerla (es. durante il video di ringraziamento). */
export function setWrappedMusicSuspended(suspended: boolean) {
  if (suspended) {
    fadeBgm(0, 0.35, true);
    return;
  }
  if (bgmWanted && !muted) void resumeBgm();
}

/** Se la base è stata chiesta ma il browser l'ha bloccata, riprova (da chiamare a ogni tocco). */
export function nudgeWrappedMusic() {
  if (bgmWanted && !muted && bgmEl && bgmEl.paused) void resumeBgm();
}

export function isWrappedAudioMuted() {
  return muted;
}

export async function unlockWrappedAudio() {
  const c = ensureCtx();
  if (!c) return;
  if (c.state === "suspended") await c.resume().catch(() => null);
}

function tone(
  c: AudioContext,
  dest: AudioNode,
  freq: number,
  start: number,
  dur: number,
  type: OscillatorType,
  peak = 0.18,
) {
  const osc = c.createOscillator();
  const g = c.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);
  g.gain.setValueAtTime(0.0001, start);
  g.gain.exponentialRampToValueAtTime(peak, start + 0.03);
  g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
  osc.connect(g);
  g.connect(dest);
  osc.start(start);
  osc.stop(start + dur + 0.02);
}

/* la base si abbassa un attimo mentre suona il motivo della scheda, poi risale */
function duckBgm(t0: number) {
  if (!bgmGain || !bgmWanted || muted) return;
  /* durante l'entrata sfumata non tocchiamo nulla */
  if (bgmGain.gain.value < BGM_LEVEL * 0.9) return;
  const g = bgmGain.gain;
  g.cancelScheduledValues(t0);
  g.setValueAtTime(BGM_LEVEL, t0);
  g.linearRampToValueAtTime(BGM_LEVEL * 0.55, t0 + 0.12);
  g.setValueAtTime(BGM_LEVEL * 0.55, t0 + 0.6);
  g.linearRampToValueAtTime(BGM_LEVEL, t0 + 1.5);
}

/** Motivo breve legato al mood della slide. */
export function playWrappedMotif(mood: WrappedMood) {
  if (muted) return;
  const c = ensureCtx();
  if (!c || !master) return;
  if (c.state === "suspended") void c.resume().catch(() => null);

  const t0 = c.currentTime + 0.02;
  duckBgm(t0);
  const notes = mood.motif.length ? mood.motif : [220, 277, 330];
  const kind = mood.motifKind;

  if (kind === "chord") {
    notes.forEach((f, i) => tone(c, master!, f, t0 + i * 0.02, 0.55, i % 2 ? "triangle" : "sine", 0.12));
    return;
  }
  if (kind === "rise") {
    notes.forEach((f, i) => tone(c, master!, f, t0 + i * 0.12, 0.35, "triangle", 0.14 + i * 0.02));
    return;
  }
  if (kind === "pulse") {
    notes.forEach((f, i) => tone(c, master!, f, t0 + i * 0.09, 0.14, "square", 0.07));
    return;
  }
  if (kind === "twinkle") {
    notes.forEach((f, i) => tone(c, master!, f * (i % 2 ? 2 : 1), t0 + i * 0.11, 0.22, "sine", 0.1));
    return;
  }
  /* arpeggio */
  notes.forEach((f, i) => tone(c, master!, f, t0 + i * 0.1, 0.28, "triangle", 0.13));
}

/** Whoosh soft all’ingresso immersivo. */
export function playWrappedWhoosh() {
  if (muted) return;
  const c = ensureCtx();
  if (!c || !master) return;
  if (c.state === "suspended") void c.resume().catch(() => null);
  const t0 = c.currentTime;
  const buffer = c.createBuffer(1, c.sampleRate * 0.45, c.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i += 1) {
    data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
  }
  const src = c.createBufferSource();
  src.buffer = buffer;
  const filter = c.createBiquadFilter();
  filter.type = "bandpass";
  filter.frequency.setValueAtTime(400, t0);
  filter.frequency.exponentialRampToValueAtTime(2400, t0 + 0.35);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(0.12, t0 + 0.05);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.4);
  src.connect(filter);
  filter.connect(g);
  g.connect(master);
  src.start(t0);
}
