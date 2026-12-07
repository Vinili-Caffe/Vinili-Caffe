"use strict";

const fs = require("fs") as typeof import("fs");
const path = require("path") as typeof import("path");
const crypto = require("crypto") as typeof import("crypto");
const { getBotState, setBotState } = require("../botState/botStateStore") as typeof import("../botState/botStateStore");

const HANDOFF_KEY = "clip.publish.handoff.v1";
const HANDOFF_DIR = process.env.VC_CLIP_HANDOFF_DIR || path.join("/tmp", "vc-clip-handoff");
const JOB_TTL_MS = 5 * 60_000;
const RESULT_TTL_MS = 2 * 60_000;

type ClipSourceBot = "coffee" | "groove";

type ClipPublishJob = {
  jobId: string;
  guildId: string;
  requesterId: string;
  mp3Path: string;
  transcription: string;
  durationSec: number;
  voiceChannelName: string;
  sourceBot: ClipSourceBot;
  createdAt: number;
  status?: "pending" | "claimed";
  claimedAt?: number;
};

type ClipPublishResult = {
  jobId: string;
  ok: boolean;
  boardUrl?: string;
  message?: string;
  count?: number | null;
  completedAt: number;
};

type HandoffState = {
  pending: ClipPublishJob[];
  results: Record<string, ClipPublishResult>;
};

function emptyState(): HandoffState {
  return { pending: [], results: {} };
}

function ensureHandoffDir() {
  try {
    fs.mkdirSync(HANDOFF_DIR, { recursive: true });
  } catch {
  }
}

function pruneState(state?: HandoffState | null): HandoffState {
  const now = Date.now();
  const next = emptyState();
  const pending = Array.isArray(state?.pending) ? state.pending : [];
  for (const job of pending) {
    if (!job?.jobId) continue;
    if (now - Number(job.createdAt || 0) > JOB_TTL_MS) {
      unlinkMp3Safe(job.mp3Path);
      continue;
    }
    next.pending.push(job);
  }
  const results = state?.results && typeof state.results === "object" ? state.results : {};
  for (const [id, result] of Object.entries(results)) {
    if (!result?.jobId) continue;
    if (now - Number(result.completedAt || 0) > RESULT_TTL_MS) continue;
    next.results[id] = result;
  }
  return next;
}

function unlinkMp3Safe(mp3Path?) {
  const p = String(mp3Path || "").trim();
  if (!p) return;
  try {
    fs.unlinkSync(p);
  } catch {
  }
}

async function readState(): Promise<HandoffState> {
  const raw = await getBotState(HANDOFF_KEY, emptyState());
  return pruneState(raw);
}

async function writeState(state: HandoffState) {
  return setBotState(HANDOFF_KEY, pruneState(state));
}

function newJobId() {
  return `${Date.now().toString(36)}-${crypto.randomBytes(6).toString("hex")}`;
}

function resolveHandoffMp3Path(jobId?) {
  ensureHandoffDir();
  return path.join(HANDOFF_DIR, `${String(jobId || "").trim()}.mp3`);
}

/** Twin: copia mp3 in dir condivisa e mette il job in coda BotState. */
async function enqueueClipPublishJob(input: {
  guildId?: string;
  requesterId?: string;
  sourceMp3Path?: string;
  transcription?: string;
  durationSec?: number;
  voiceChannelName?: string;
  sourceBot?: ClipSourceBot;
}) {
  const guildId = String(input.guildId || "").trim();
  const requesterId = String(input.requesterId || "").trim();
  const sourceMp3Path = String(input.sourceMp3Path || "").trim();
  const sourceBot = input.sourceBot === "groove" ? "groove" : "coffee";
  if (!guildId || !requesterId || !sourceMp3Path || !fs.existsSync(sourceMp3Path)) {
    return { ok: false as const, message: "Clip handoff non valido." };
  }

  const jobId = newJobId();
  const mp3Path = resolveHandoffMp3Path(jobId);
  try {
    fs.copyFileSync(sourceMp3Path, mp3Path);
  } catch (err: any) {
    global.logger?.warn?.("[clip-handoff] copy mp3:", err?.message || err);
    return { ok: false as const, message: "Impossibile salvare la clip per la pubblicazione." };
  }

  const job: ClipPublishJob = {
    jobId,
    guildId,
    requesterId,
    mp3Path,
    transcription: String(input.transcription || "").trim(),
    durationSec: Math.max(1, Math.floor(Number(input.durationSec) || 0)),
    voiceChannelName: String(input.voiceChannelName || "Vocale").slice(0, 100),
    sourceBot,
    createdAt: Date.now(),
    status: "pending",
  };

  const state = await readState();
  state.pending.push(job);
  const saved = await writeState(state);
  if (!saved) {
    unlinkMp3Safe(mp3Path);
    return { ok: false as const, message: "Coda pubblicazione non disponibile. Riprova tra poco." };
  }
  return { ok: true as const, jobId, mp3Path };
}

/** Vinili: prende i job pending (claim). */
async function claimClipPublishJobs(limit = 5) {
  const max = Math.max(1, Math.min(20, Math.floor(Number(limit) || 5)));
  const state = await readState();
  const claimed: ClipPublishJob[] = [];
  const keep: ClipPublishJob[] = [];
  for (const job of state.pending) {
    if (claimed.length < max && (!job.status || job.status === "pending")) {
      claimed.push({ ...job, status: "claimed", claimedAt: Date.now() });
      continue;
    }
    keep.push(job);
  }
  if (!claimed.length) return [] as ClipPublishJob[];
  state.pending = keep;
  await writeState(state);
  return claimed;
}

/** Vinili: scrive risultato e rimuove il file mp3. */
async function completeClipPublishJob(jobId?, result?: { ok?: boolean; boardUrl?: string; message?: string; count?: number | null }, mp3Path?) {
  const id = String(jobId || "").trim();
  if (!id) return false;
  const state = await readState();
  state.pending = state.pending.filter((j?) => String(j?.jobId || "") !== id);
  state.results[id] = {
    jobId: id,
    ok: Boolean(result?.ok),
    boardUrl: result?.boardUrl ? String(result.boardUrl) : undefined,
    message: result?.message ? String(result.message) : undefined,
    count: result?.count == null ? null : Number(result.count),
    completedAt: Date.now(),
  };
  await writeState(state);
  unlinkMp3Safe(mp3Path);
  return true;
}

async function getClipPublishResult(jobId?) {
  const id = String(jobId || "").trim();
  if (!id) return null;
  const state = await readState();
  return state.results[id] || null;
}

async function waitClipPublishResult(jobId?, { timeoutMs = 45_000, pollMs = 750 } = {}) {
  const id = String(jobId || "").trim();
  if (!id) return { ok: false as const, message: "Job clip mancante." };
  const deadline = Date.now() + Math.max(5_000, Number(timeoutMs) || 45_000);
  const step = Math.max(250, Math.min(2_000, Number(pollMs) || 750));
  while (Date.now() < deadline) {
    const result = await getClipPublishResult(id);
    if (result) {
      if (result.ok) {
        return {
          ok: true as const,
          boardUrl: String(result.boardUrl || ""),
          count: result.count == null ? null : Number(result.count),
        };
      }
      return {
        ok: false as const,
        message: String(result.message || "Pubblicazione clip fallita."),
      };
    }
    await new Promise((r?) => setTimeout(r, step));
  }
  return { ok: false as const, message: "Timeout in attesa della pubblicazione su Vinili. Riprova tra poco." };
}

export = {
  HANDOFF_DIR,
  enqueueClipPublishJob,
  claimClipPublishJobs,
  completeClipPublishJob,
  getClipPublishResult,
  waitClipPublishResult,
  resolveHandoffMp3Path,
};
