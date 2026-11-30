/**
 * Rileva titoli di coda dal frame video (canvas piccolo):
 * sfondo scuro + pochi pixel chiari (testo) + poca “azione” tra un campione e l’altro.
 */

export type CreditsDetectConfig = {
  /** Non analizzare prima di questa frazione della durata (evita intro nere). */
  minProgress: number;
  /** Oppure non prima di duration − questo (secondi). */
  maxFromEndSeconds: number;
  /** Campioni consecutivi “crediti” prima di confermare. */
  confirmSamples: number;
  sampleEveryMs: number;
  canvasW: number;
  canvasH: number;
};

export const DEFAULT_CREDITS_DETECT: CreditsDetectConfig = {
  minProgress: 0.72,
  maxFromEndSeconds: 25 * 60,
  confirmSamples: 4,
  sampleEveryMs: 900,
  canvasW: 160,
  canvasH: 90,
};

export type CreditsFrameStats = {
  meanLuma: number;
  darkRatio: number;
  brightRatio: number;
  motion: number;
  looksLikeCredits: boolean;
};

function luma(r: number, g: number, b: number) {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Analizza ImageData RGBA; `prev` = luminanze del campione precedente (stessa lunghezza). */
export function analyzeCreditsFrame(
  data: Uint8ClampedArray,
  prevLuma: Float32Array | null,
): CreditsFrameStats & { nextLuma: Float32Array } {
  const n = Math.floor(data.length / 4);
  const next = new Float32Array(n);
  let sum = 0;
  let dark = 0;
  let bright = 0;
  let motionSum = 0;
  let motionN = 0;

  for (let i = 0, p = 0; i < n; i += 1, p += 4) {
    const y = luma(data[p], data[p + 1], data[p + 2]);
    next[i] = y;
    sum += y;
    if (y < 28) dark += 1;
    else if (y > 140) bright += 1;
    if (prevLuma && prevLuma.length === n) {
      motionSum += Math.abs(y - prevLuma[i]);
      motionN += 1;
    }
  }

  const meanLuma = n ? sum / n : 0;
  const darkRatio = n ? dark / n : 0;
  const brightRatio = n ? bright / n : 0;
  const motion = motionN ? motionSum / motionN : 0;

  /* Titoli: quasi tutto nero, un po’ di testo chiaro, poca dinamismo (scroll lento). */
  const looksLikeCredits =
    darkRatio >= 0.78 &&
    meanLuma <= 48 &&
    brightRatio >= 0.004 &&
    brightRatio <= 0.22 &&
    (prevLuma == null || motion <= 18);

  return { meanLuma, darkRatio, brightRatio, motion, looksLikeCredits, nextLuma: next };
}

export function creditsDetectEarliestSeconds(duration: number, cfg: CreditsDetectConfig = DEFAULT_CREDITS_DETECT) {
  if (!Number.isFinite(duration) || duration < 60) return Number.POSITIVE_INFINITY;
  const byRatio = duration * cfg.minProgress;
  const byEnd = Math.max(0, duration - cfg.maxFromEndSeconds);
  return Math.max(byRatio, byEnd);
}

export type CreditsProbe = {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  prevLuma: Float32Array | null;
  streak: number;
  confirmed: boolean;
  lastSampleAt: number;
  /** Canvas sporcato / CORS: niente frame, solo fallback temporale. */
  blocked: boolean;
};

export function createCreditsProbe(cfg: CreditsDetectConfig = DEFAULT_CREDITS_DETECT): CreditsProbe | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = cfg.canvasW;
  canvas.height = cfg.canvasH;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  return { canvas, ctx, prevLuma: null, streak: 0, confirmed: false, lastSampleAt: 0, blocked: false };
}

/**
 * Campiona il video. Ritorna true quando i titoli sono confermati.
 * `forceFallback` = siamo già nella coda temporale di sicurezza.
 */
export function probeCreditsOnVideo(
  video: HTMLVideoElement,
  probe: CreditsProbe,
  cfg: CreditsDetectConfig = DEFAULT_CREDITS_DETECT,
  opts: { forceFallback?: boolean } = {},
): boolean {
  if (probe.confirmed) return true;
  if (opts.forceFallback) {
    probe.confirmed = true;
    return true;
  }

  const now = performance.now();
  if (now - probe.lastSampleAt < cfg.sampleEveryMs) return false;
  probe.lastSampleAt = now;

  const dur = Number(video.duration);
  const t = Number(video.currentTime);
  if (!Number.isFinite(dur) || !Number.isFinite(t) || dur < 60) return false;
  if (t < creditsDetectEarliestSeconds(dur, cfg)) {
    probe.streak = 0;
    probe.prevLuma = null;
    return false;
  }

  if (probe.blocked) return false;

  try {
    const { ctx, canvas } = probe;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const stats = analyzeCreditsFrame(img.data, probe.prevLuma);
    probe.prevLuma = stats.nextLuma;
    if (stats.looksLikeCredits) {
      probe.streak += 1;
    } else {
      probe.streak = Math.max(0, probe.streak - 1);
    }
    if (probe.streak >= cfg.confirmSamples) {
      probe.confirmed = true;
      return true;
    }
  } catch {
    probe.blocked = true;
    probe.prevLuma = null;
    probe.streak = 0;
  }
  return false;
}
