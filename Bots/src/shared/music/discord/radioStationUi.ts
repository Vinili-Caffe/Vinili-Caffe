"use strict";

const {
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  StringSelectMenuBuilder,
} = require("discord.js") as typeof import("discord.js");
const {
  listItalianRadios,
  getChillPreset,
  getRadioById,
} = require("../services/musicAlwaysOnCatalog") as typeof import("../services/musicAlwaysOnCatalog");

const PAGE_SIZE = 20;
const CUSTOM_PREFIX = "vcradio";

type StationRow = { num: number; id: string; label: string; source: "radio" | "chill" };

function stationCatalog(): StationRow[] {
  const radios = listItalianRadios().map((r?, i?) => ({
    num: i + 1,
    id: r.id,
    label: r.label,
    source: "radio" as "radio" | "chill",
  }));
  const chill = getChillPreset();
  radios.push({
    num: radios.length + 1,
    id: chill.id,
    label: chill.label,
    source: "chill",
  });
  return radios;
}

function totalPages(count = stationCatalog().length) {
  return Math.max(1, Math.ceil(count / PAGE_SIZE));
}

function clampPage(page?, pages?) {
  const p = Math.floor(Number(page) || 0);
  const max = Math.max(0, (Number(pages) || 1) - 1);
  return Math.max(0, Math.min(max, p));
}

/** Stazione di QUESTO bot (sessione locale), non la preferenza dashboard condivisa con Vinili. */
function currentStationLabel(guildId?) {
  const gid = String(guildId || "").trim();
  try {
    const { guildQueues } = require("../services/musicVoice") as typeof import("../services/musicVoice");
    const session = guildQueues.get(gid);
    if (session?.alwaysOnLabel) return String(session.alwaysOnLabel);
    const key = String(session?.alwaysOnKey || "").trim();
    if (key === "chill") return getChillPreset().label;
    if (key.startsWith("radio:")) {
      const id = key.slice("radio:".length);
      return getRadioById(id)?.label || id;
    }
  } catch (_) {}
  try {
    const { botHonorsMusicAlwaysOn } = require("../musicBotHooks") as typeof import("../musicBotHooks");
    if (botHonorsMusicAlwaysOn()) {
      const VR = require("../../../MultiGuild/services/voiceRuntime") as typeof import("../../../MultiGuild/services/voiceRuntime");
      const always = VR.getConfigSync(gid)?.music?.alwaysOn;
      if (always?.enabled) {
        if (String(always.source || "") === "chill") return getChillPreset().label;
        return getRadioById(always.radioId)?.label || always.radioId || "RTL 102.5";
      }
    }
  } catch (_) {}
  return "nessuna";
}

function buildRadioMenuEmbed(guildId?, page = 0, brandColor = 0xe255ff) {
  const all = stationCatalog();
  const pages = totalPages(all.length);
  const pageIdx = clampPage(page, pages);
  const slice = all.slice(pageIdx * PAGE_SIZE, pageIdx * PAGE_SIZE + PAGE_SIZE);
  const lines = slice.map((s?) => `\`${String(s.num).padStart(2, " ")}.\` ${s.label}`);
  const current = currentStationLabel(guildId);
  const desc = [
    `**Stazione attuale:** ${current}`,
    "",
    lines.join("\n") || "_(nessuna)_",
    "",
    `Pagina **${pageIdx + 1}/${pages}** · scegli dal menu il numero`,
  ].join("\n");

  return new EmbedBuilder()
    .setColor(Number(brandColor) || 0xe255ff)
    .setTitle("Radio")
    .setDescription(desc.slice(0, 4096));
}

function buildRadioMenuComponents(authorId?, page = 0) {
  const all = stationCatalog();
  const pages = totalPages(all.length);
  const pageIdx = clampPage(page, pages);
  const slice = all.slice(pageIdx * PAGE_SIZE, pageIdx * PAGE_SIZE + PAGE_SIZE);
  const base = `${CUSTOM_PREFIX}:${String(authorId || "0")}:${pageIdx}`;

  const select = new StringSelectMenuBuilder()
    .setCustomId(`${base}:pick`)
    .setPlaceholder(`Scegli stazione (pag. ${pageIdx + 1}/${pages})`)
    .addOptions(
      slice.map((s?) => ({
        label: `${s.num}. ${s.label}`.slice(0, 100),
        value: `${s.source}:${s.id}`.slice(0, 100),
        description: s.source === "chill" ? "Lofi / chill" : `Radio #${s.num}`.slice(0, 100),
      })),
    );

  const rows: any[] = [new ActionRowBuilder().addComponents(select)];
  if (pages > 1) {
    rows.push(
      new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId(`${base}:prev`)
          .setLabel("◀")
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(pageIdx <= 0),
        new ButtonBuilder()
          .setCustomId(`${base}:next`)
          .setLabel("▶")
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(pageIdx >= pages - 1),
      ),
    );
  }
  return rows;
}

function buildRadioMenuPayload(guildId?, authorId?, page = 0, brandColor = 0xe255ff) {
  return {
    embeds: [buildRadioMenuEmbed(guildId, page, brandColor)],
    components: buildRadioMenuComponents(authorId, page),
  };
}

function parseRadioCustomId(customId?) {
  const raw = String(customId || "");
  const parts = raw.split(":");
  if (parts[0] !== CUSTOM_PREFIX || parts.length < 4) return null;
  const authorId = String(parts[1] || "");
  const page = Math.floor(Number(parts[2]) || 0);
  const action = String(parts[3] || "");
  if (!["pick", "prev", "next"].includes(action)) return null;
  return { authorId, page, action };
}

function resolveStationValue(value?) {
  const raw = String(value || "").trim();
  const idx = raw.indexOf(":");
  if (idx <= 0) return null;
  const source = raw.slice(0, idx) === "chill" ? "chill" : "radio";
  const id = raw.slice(idx + 1).trim().toLowerCase();
  if (!id) return null;
  if (source === "chill") {
    const chill = getChillPreset();
    return { source: "chill" as const, id: chill.id, label: chill.label };
  }
  const radio = getRadioById(id);
  if (!radio) return null;
  return { source: "radio" as const, id: radio.id, label: radio.label };
}

export = {
  PAGE_SIZE,
  CUSTOM_PREFIX,
  stationCatalog,
  totalPages,
  buildRadioMenuPayload,
  buildRadioMenuEmbed,
  buildRadioMenuComponents,
  parseRadioCustomId,
  resolveStationValue,
  currentStationLabel,
};
