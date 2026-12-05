/** Minigiochi: embed di avvio delle domande. */
const { EmbedBuilder } = require("discord.js") as typeof import("discord.js");
const { formatItalianMinutesBold } = require("../../../shared/utils/italianDurationLabels") as typeof import("../../../shared/utils/italianDurationLabels");
const { MINIGAME_EMBED_COLOR, DRIVING_QUIZ_LETTERS } = require("./minigameEmbedShared") as typeof import("./minigameEmbedShared");

const { E } = require("../../../shared/emojis/emojiCatalog") as typeof import("../../../shared/emojis/emojiCatalog");
/** Nome file, attachment://… o URL → riferimento immagine valido per l'embed. */
function attachmentImageRef(name?) {
  const v = String(name || "");
  return /^(attachment|https?):\/\//i.test(v) ? v : `attachment://${v}`;
}

function buildGuessNumberEmbed(min?, max?, rewardExp?, durationMs?, imageName = null) {
  const minutes = Math.max(1, Math.round(durationMs / 60000));
  const embed = new EmbedBuilder()
    .setColor(MINIGAME_EMBED_COLOR)
    .setTitle(`Indovina il numero ${E.VC_Exclamation}`)
    .setDescription(
      [
        `${E.VC_EXP} Indovina un numero tra **${min}** e **${max}** per ottenere **${rewardExp} exp**.`,
        `> ${E.VC_pixeltime} Hai ${formatItalianMinutesBold(minutes)} per indovinarlo!`,
        `> ${E.VC_Winner} Guarda le tue statistiche dei minigiochi nel [tuo profilo](https://www.viniliecaffe.it/profilo/).`,
      ].join("\n"),
    );
  if (imageName) embed.setImage(attachmentImageRef(imageName));
  return embed;
}

function buildGuessWordEmbed(scrambled?, rewardExp?, durationMs?, imageName = null) {
  const minutes = Math.max(1, Math.round(durationMs / 60000));
  const embed = new EmbedBuilder()
    .setColor(MINIGAME_EMBED_COLOR)
    .setTitle(`Indovina la parola ${E.VC_Exclamation}`)
    .setDescription(
      [
        `${E.VC_EXP} Indovina la parola da queste lettere: **${scrambled}** per ottenere **${rewardExp} exp**.`,
        `> ${E.VC_pixeltime} Hai ${formatItalianMinutesBold(minutes)} per indovinarla!`,
        `> ${E.VC_Winner} Guarda le tue statistiche dei minigiochi nel [tuo profilo](https://www.viniliecaffe.it/profilo/).`,
      ].join("\n"),
    );
  if (imageName) embed.setImage(attachmentImageRef(imageName));
  return embed;
}

function buildGuessFlagEmbed(flagUrl?, rewardExp?, durationMs?) {
  const minutes = Math.max(1, Math.round(durationMs / 60000));
  return new EmbedBuilder()
    .setColor(MINIGAME_EMBED_COLOR)
    .setTitle(`Indovina la bandiera ${E.VC_Exclamation}`)
    .setDescription(
      [
        `${E.VC_EXP} Indovina la nazione da questa bandiera per ottenere **${rewardExp} exp**.`,
        `> ${E.VC_pixeltime} Hai ${formatItalianMinutesBold(minutes)} per indovinarla!`,
        `> ${E.VC_Winner} Guarda le tue statistiche dei minigiochi nel [tuo profilo](https://www.viniliecaffe.it/profilo/).`,
      ].join("\n"),
    )
    .setImage(flagUrl);
}

function buildGuessPlayerEmbed(rewardExp?, durationMs?, imageUrl?) {
  const minutes = Math.max(1, Math.round(durationMs / 60000));
  const embed = new EmbedBuilder()
    .setColor(MINIGAME_EMBED_COLOR)
    .setTitle(`Indovina il calciatore ${E.VC_Exclamation}`)
    .setDescription([
      `${E.VC_EXP} Indovina il calciatore per ottenere **${rewardExp} exp**.`,
      `> ${E.VC_pixeltime} Hai ${formatItalianMinutesBold(minutes)} per indovinarlo!`,
      `> ${E.VC_Winner} Guarda le tue statistiche dei minigiochi nel [tuo profilo](https://www.viniliecaffe.it/profilo/).`,
    ].join("\n"),);
  if (imageUrl) {
    embed.setImage(imageUrl);
  }
  return embed;
}

function buildGuessSongEmbed(rewardExp?, durationMs?, artworkUrl?) {
  const minutes = Math.max(1, Math.round(durationMs / 60000));
  const embed = new EmbedBuilder()
    .setColor(MINIGAME_EMBED_COLOR)
    .setTitle(`Indovina la canzone ${E.VC_Exclamation}`)
    .setDescription([
      `${E.VC_EXP} Indovina la canzone per ottenere **${rewardExp} exp**.`,
      `> ${E.VC_pixeltime} Hai ${formatItalianMinutesBold(minutes)} per indovinarla!`,
      `> ${E.VC_Winner} Guarda le tue statistiche dei minigiochi nel [tuo profilo](https://www.viniliecaffe.it/profilo/).`,
    ].join("\n"),);
  if (artworkUrl) embed.setImage(artworkUrl);
  return embed;
}

function buildGuessCapitalEmbed(country?, rewardExp?, durationMs?, imageUrl = null) {
  const minutes = Math.max(1, Math.round(durationMs / 60000));
  const embed = new EmbedBuilder()
    .setColor(MINIGAME_EMBED_COLOR)
    .setTitle(`Indovina la capitale ${E.VC_Exclamation}`)
    .setDescription([
      `${E.VC_EXP} Indovina la capitale di **${country}** per ottenere **${rewardExp} exp**.`,
      `> ${E.VC_pixeltime} Hai ${formatItalianMinutesBold(minutes)} per rispondere!`,
      `> ${E.VC_Winner} Guarda le tue statistiche dei minigiochi nel [tuo profilo](https://www.viniliecaffe.it/profilo/).`,
    ].join("\n"),
    );
  if (imageUrl) embed.setImage(imageUrl);
  return embed;
}

function buildGuessRegionCapitalEmbed(region?, rewardExp?, durationMs?, imageUrl = null, imageName = null) {
  const minutes = Math.max(1, Math.round(durationMs / 60000));
  const embed = new EmbedBuilder()
    .setColor(MINIGAME_EMBED_COLOR)
    .setTitle(`Indovina il capoluogo ${E.VC_Exclamation}`)
    .setDescription([
      `${E.VC_EXP} Indovina il capoluogo della regione **${region}** per ottenere **${rewardExp} exp**.`,
      `> ${E.VC_pixeltime} Hai ${formatItalianMinutesBold(minutes)} per rispondere!`,
      `> ${E.VC_Winner} Guarda le tue statistiche dei minigiochi nel [tuo profilo](https://www.viniliecaffe.it/profilo/).`,
    ].join("\n"),
    );
  if (imageName) embed.setImage(attachmentImageRef(imageName));
  else if (imageUrl) embed.setImage(imageUrl);
  return embed;
}

function buildGuessReverseCapitalEmbed(capital?, rewardExp?, durationMs?, imageUrl = null) {
  const minutes = Math.max(1, Math.round(durationMs / 60000));
  const embed = new EmbedBuilder()
    .setColor(MINIGAME_EMBED_COLOR)
    .setTitle(`Indovina la nazione dalla capitale ${E.VC_Exclamation}`)
    .setDescription([
      `${E.VC_EXP} Indovina la nazione dalla capitale **${capital}** per ottenere **${rewardExp} exp**.`,
      `> ${E.VC_pixeltime} Hai ${formatItalianMinutesBold(minutes)} per rispondere!`,
      `> ${E.VC_Winner} Guarda le tue statistiche dei minigiochi nel [tuo profilo](https://www.viniliecaffe.it/profilo/).`,
    ].join("\n"),
    );
  if (imageUrl) embed.setImage(imageUrl);
  return embed;
}

function buildFastTypeEmbed(rewardExp?, durationMs?, imageName = null) {
  const minutes = Math.max(1, Math.round(durationMs / 60000));
  const embed = new EmbedBuilder()
    .setColor(MINIGAME_EMBED_COLOR)
    .setTitle(`Gara di digitazione ${E.VC_Exclamation}`)
    .setDescription(
      [
        `${E.VC_EXP} Scrivi la frase più velocemente per ottenere **${rewardExp} exp**.`,
        `> ${E.VC_pixeltime} Hai ${formatItalianMinutesBold(minutes)} per scrivere la frase.`,
        `> ${E.VC_Winner} Guarda le tue statistiche dei minigiochi nel [tuo profilo](https://www.viniliecaffe.it/profilo/).`,
      ].join("\n"),
    );
  if (imageName) embed.setImage(attachmentImageRef(imageName));
  return embed;
}

function buildGuessTeamEmbed(rewardExp?, durationMs?, imageUrl?) {
  const minutes = Math.max(1, Math.round(durationMs / 60000));
  const embed = new EmbedBuilder()
    .setColor(MINIGAME_EMBED_COLOR)
    .setTitle(`Indovina la squadra di calcio ${E.VC_Exclamation}`)
    .setDescription([
      `${E.VC_EXP} Indovina la squadra di calcio dal logo per ottenere **${rewardExp} exp**.`,
      `> ${E.VC_pixeltime} Hai ${formatItalianMinutesBold(minutes)} per indovinare la squadra.`,
      `> ${E.VC_Winner} Guarda le tue statistiche dei minigiochi nel [tuo profilo](https://www.viniliecaffe.it/profilo/).`,
    ].join("\n"),
    );
  if (imageUrl) embed.setImage(imageUrl);
  return embed;
}

function buildGuessSingerEmbed(rewardExp?, durationMs?, imageUrl?) {
  const minutes = Math.max(1, Math.round(durationMs / 60000));
  const embed = new EmbedBuilder()
    .setColor(MINIGAME_EMBED_COLOR)
    .setTitle(`Indovina il cantante ${E.VC_Exclamation}`)
    .setDescription([
      `${E.VC_EXP} Indovina il cantante in foto per ottenere **${rewardExp} exp**.`,
      `> ${E.VC_pixeltime} Hai ${formatItalianMinutesBold(minutes)} per indovinare il cantante.`,
      `> ${E.VC_Winner} Guarda le tue statistiche dei minigiochi nel [tuo profilo](https://www.viniliecaffe.it/profilo/).`,
    ].join("\n"),
    );
  if (imageUrl) embed.setImage(imageUrl);
  return embed;
}

function buildGuessAlbumEmbed(rewardExp?, durationMs?, imageUrlOrAttachment?) {
  const minutes = Math.max(1, Math.round(durationMs / 60000));
  const embed = new EmbedBuilder()
    .setColor(MINIGAME_EMBED_COLOR)
    .setTitle(`Indovina l'album ${E.VC_Exclamation}`)
    .setDescription([
      `${E.VC_EXP} Indovina l'album dalla copertina per ottenere **${rewardExp} exp**.`,
      `> ${E.VC_pixeltime} Hai ${formatItalianMinutesBold(minutes)} per indovinare l'album.`,
      `> ${E.VC_Winner} Guarda le tue statistiche dei minigiochi nel [tuo profilo](https://www.viniliecaffe.it/profilo/).`,
    ].join("\n"),
    );
  if (imageUrlOrAttachment) embed.setImage(imageUrlOrAttachment);
  return embed;
}

function buildHangmanEmbed(rewardExp?, durationMs?, imageName = null) {
  const minutes = Math.max(1, Math.round(durationMs / 60000));
  const embed = new EmbedBuilder()
    .setColor(MINIGAME_EMBED_COLOR)
    .setTitle(`Impiccato ${E.VC_Exclamation}`)
    .setDescription(
      [
        `${E.VC_EXP} Scrivi una lettera o prova a indovinare la parola intera per ottenere **${rewardExp} exp**.`,
        `> ${E.VC_pixeltime} Hai ${formatItalianMinutesBold(minutes)} per indovinare la parola!`,
        `> ${E.VC_Winner} Guarda le tue statistiche dei minigiochi nel [tuo profilo](https://www.viniliecaffe.it/profilo/).`,
      ].join("\n"),
    );
  if (imageName) embed.setImage(attachmentImageRef(imageName));
  return embed;
}

function buildItalianGkEmbed(rewardExp?, durationMs?, imageName = null) {
  const minutes = Math.max(1, Math.round(durationMs / 60000));
  const embed = new EmbedBuilder()
    .setColor(MINIGAME_EMBED_COLOR)
    .setTitle(`Quiz Cultura Generale ${E.VC_Exclamation}`)
    .setDescription(
      [
        `${E.VC_EXP} Indovina la risposta alla domanda per ottenere **${rewardExp} exp**.`,
        `> ${E.VC_pixeltime} Hai ${formatItalianMinutesBold(minutes)} per rispondere alla domanda.`,
        `> ${E.VC_Winner} Guarda le tue statistiche dei minigiochi nel [tuo profilo](https://www.viniliecaffe.it/profilo/).`,
      ].join("\n"),
    );
  if (imageName) embed.setImage(attachmentImageRef(imageName));
  return embed;
}

function buildStarWarsQuizEmbed(rewardExp?, durationMs?, rewardCredits = 5000, malus = null, imageName = null) {
  const minutes = Math.max(1, Math.round(Number(durationMs || 0) / 60000));
  const creditsLabel = Number(rewardCredits || 0).toLocaleString("it-IT");
  const lines = [
    `${E.VC_EXP} Rispondi alla domanda per ottenere **${rewardExp} exp** + ${E.VC_crediti} **${creditsLabel}** crediti.`,
  ];
  if (malus?.def) {
    lines.push(`⚠️ **Malus attivo:** ${malus.def.title} — ${malus.def.short}`);
  }
  lines.push(
    `> ${E.VC_pixeltime} Hai ${formatItalianMinutesBold(minutes)} per rispondere!`,
    `> ${E.VC_Winner} Guarda le tue statistiche dei minigiochi nel [tuo profilo](https://www.viniliecaffe.it/profilo/).`,
  );
  const embed = new EmbedBuilder()
    .setColor(MINIGAME_EMBED_COLOR)
    .setTitle(`Quiz Star Wars ${E.VC_Exclamation}`)
    .setDescription(lines.join("\n"));
  if (imageName) embed.setImage(attachmentImageRef(imageName));
  return embed;
}

function buildGuessPlanetEmbed(rewardExp?, durationMs?, hint = null, imageName = null) {
  const minutes = Math.max(1, Math.round(Number(durationMs || 0) / 60000));
  const lines = [
    `${E.VC_EXP} Indovina il pianeta da questa immagine per ottenere **${rewardExp} exp**.`,
  ];
  if (hint) lines.push(`Hint: \`${hint}\``);
  lines.push(
    `> ${E.VC_pixeltime} Hai ${formatItalianMinutesBold(minutes)} per indovinarlo!`,
    `> ${E.VC_Winner} Guarda le tue statistiche dei minigiochi nel [tuo profilo](https://www.viniliecaffe.it/profilo/).`,
  );
  const embed = new EmbedBuilder()
    .setColor(MINIGAME_EMBED_COLOR)
    .setTitle(`Indovina il pianeta ${E.VC_Exclamation}`)
    .setDescription(lines.join("\n"));
  if (imageName) embed.setImage(attachmentImageRef(imageName));
  return embed;
}

function buildDrivingQuizEmbed(rewardExp?, durationMs?, imageName = null) {
  const minutes = Math.max(1, Math.round(durationMs / 60000));
  const embed = new EmbedBuilder()
    .setColor(MINIGAME_EMBED_COLOR)
    .setTitle(`Quiz Patente ${E.VC_Exclamation}`)
    .setDescription([
      `${E.VC_EXP} Rispondi alla domanda per ottenere **${rewardExp} exp**.`,
      `> ${E.VC_pixeltime} Hai ${formatItalianMinutesBold(minutes)} per rispondere!`,
      `> ${E.VC_Winner} Guarda le tue statistiche dei minigiochi nel [tuo profilo](https://www.viniliecaffe.it/profilo/).`,
    ].join("\n"));
    if (imageName) embed.setImage(attachmentImageRef(imageName));
    return embed;
}

function buildMathExpressionEmbed(rewardExp?, durationMs?, imageName = null) {
  const minutes = Math.max(1, Math.round(durationMs / 60000));
  const embed = new EmbedBuilder()
    .setColor(MINIGAME_EMBED_COLOR)
    .setTitle(`Risolvi l'espressione matematica ${E.VC_Exclamation}`)
    .setDescription([
      `${E.VC_EXP} Risolvi l'espressione matematica per ottenere **${rewardExp} exp**.`,
      `> ${E.VC_pixeltime} Hai ${formatItalianMinutesBold(minutes)} per rispondere!`,
      `> ${E.VC_Winner} Guarda le tue statistiche dei minigiochi nel [tuo profilo](https://www.viniliecaffe.it/profilo/).`,
    ].join("\n"),
    );
  if (imageName) embed.setImage(attachmentImageRef(imageName));
  return embed;
}

function buildFindBotEmbed(rewardExp?, durationMs?, imageName = null) {
  const minutes = Math.max(1, Math.round(durationMs / 60000));
  const embed = new EmbedBuilder()
    .setColor(MINIGAME_EMBED_COLOR)
    .setTitle(`Trova il messaggio del bot in chat ${E.VC_Exclamation}`)
    .setDescription(
      [
        `${E.VC_EXP} Trova il messaggio del bot tra i canali del server per ottenere **${rewardExp} exp**.`,
        `> ${E.VC_pixeltime} Hai ${formatItalianMinutesBold(minutes)} per trovarlo!`,
        `> ${E.VC_Winner} Guarda le tue statistiche dei minigiochi nel [tuo profilo](https://www.viniliecaffe.it/profilo/).`,
      ].join("\n"),
    );
  if (imageName) embed.setImage(attachmentImageRef(imageName));
  return embed;
}

function buildFindBotButtonEmbed(rewardExp?, durationMs?, imageName = null) {
  const minutes = Math.max(1, Math.round(durationMs / 60000));
  const embed = new EmbedBuilder()
    .setColor(MINIGAME_EMBED_COLOR)
    .setTitle(`Sei vicino al bot ${E.VC_Exclamation}`)
    .setDescription(
      [
        `${E.VC_EXP} Hai trovato il messaggio nascosto del bot? Reagisci con ${E.VC_Heart} per ottenere **${rewardExp} exp**.`,
        `> ${E.VC_pixeltime} Hai ${formatItalianMinutesBold(minutes)} per reclamare il messaggio!`,
        `> ${E.VC_Winner} Guarda le tue statistiche dei minigiochi nel [tuo profilo](https://www.viniliecaffe.it/profilo/).`,
      ].join("\n"),
    );
  if (imageName) embed.setImage(attachmentImageRef(imageName));
  return embed;
}

function buildFindBotVoiceEmbed(rewardExp?, durationMs?, imageName = null) {
  const minutes = Math.max(1, Math.round(durationMs / 60000));
  const embed = new EmbedBuilder()
    .setColor(MINIGAME_EMBED_COLOR)
    .setTitle(`Trova il bot in una vocale vuota ${E.VC_Exclamation}`)
    .setDescription(
      [
        `${E.VC_EXP} Il bot si è nascosto in una **vocale vuota** del server per ottenere **${rewardExp} exp**.`,
        `> ${E.VC_pixeltime} Hai ${formatItalianMinutesBold(minutes)} per trovarlo.`,
        `> ${E.VC_Winner} Guarda le tue statistiche dei minigiochi nel [tuo profilo](https://www.viniliecaffe.it/profilo/).`,
      ].join("\n"),
    );
  if (imageName) embed.setImage(attachmentImageRef(imageName));
  return embed;
}

function buildMemorySequenceEmbed(sequence?, rewardExp?, displayMs?, imageName = null) {
  const seconds = Math.max(1, Math.round(Number(displayMs || 8000) / 1000));
  const safeSequence = String(sequence || "").trim();
  const embed = new EmbedBuilder()
    .setColor(MINIGAME_EMBED_COLOR)
    .setTitle(`Memoria ${E.VC_Exclamation}`)
    .setDescription([
      `${E.VC_EXP} Memorizza queste emoji: l'ordine giusto è **un altro**, indovinalo per ottenere **${rewardExp} exp**.`,
      "",
      `> ${E.VC_pixeltime} La sequenza sparirà tra **${seconds} secondi**.`,
      `> ${E.VC_Winner} Guarda le tue statistiche dei minigiochi nel [tuo profilo](https://www.viniliecaffe.it/profilo/).`,
    ].join("\n"),
    );
  embed.addFields({
    name: "Sequenza",
    value: safeSequence || "—",
    inline: false,
  });
  if (imageName) embed.setImage(attachmentImageRef(imageName));
  return embed;
}
  
function buildMemoryRecallEmbed(durationMs?, imageName = null, rewardExp = null) {
  const minutes = Math.max(1, Math.round(Number(durationMs || 180000) / 60000));
  const exp = Math.max(0, Math.floor(Number(rewardExp) || 0));
  const lead =
    exp > 0
      ? `${E.VC_EXP} Ora scrivi le emoji che hai visto **nell'ordine giusto** (non è quello mostrato) per ottenere **${exp} exp**. Il numero sotto la tua risposta dice quante sono già al posto giusto.`
      : `${E.VC_EXP} Scrivi le emoji che hai visto **nell'ordine giusto** (non è quello mostrato) per ottenere **${rewardExp} exp**.`;
  const embed = new EmbedBuilder()
    .setColor(MINIGAME_EMBED_COLOR)
    .setTitle(`Sequenza di emoji svanita ${E.VC_Exclamation}`)
    .setDescription([
      lead,
      `> ${E.VC_pixeltime} Hai ${formatItalianMinutesBold(minutes)} per rispondere!`,
      `> ${E.VC_Winner} Guarda le tue statistiche dei minigiochi nel [tuo profilo](https://www.viniliecaffe.it/profilo/).`,
    ].join("\n"));
  /* accetta nome file, attachment://… o URL (prima "attachment://attachment://…" → immagine fuori dall'embed) */
  if (imageName) {
    const img = String(imageName);
    embed.setImage(/^(attachment|https?):\/\//i.test(img) ? img : `attachment://${img}`);
  }
  return embed;
}

function buildGuessYearEmbed(title?, subtitle?, rewardExp?, durationMs?, imageUrl = null) {
  const minutes = Math.max(1, Math.round(durationMs / 60000));
  const hasPhoto = Boolean(imageUrl);
  const sub = subtitle ? ` — ${subtitle}` : "";
  const lead = hasPhoto
    ? `${E.VC_EXP} Guarda l’immagine e indovina l’**anno di uscita** per **${rewardExp} exp**.`
    : `${E.VC_EXP} Indovina l'anno di uscita di **${title}**${sub} per ottenere **${rewardExp} exp**.`;
  const embed = new EmbedBuilder()
    .setColor(MINIGAME_EMBED_COLOR)
    .setTitle(`Indovina l'anno di uscita ${E.VC_Exclamation}`)
    .setDescription([
      lead,
      `> ${E.VC_pixeltime} Hai ${formatItalianMinutesBold(minutes)} per rispondere!`,
      `> ${E.VC_Winner} Guarda le tue statistiche nel [tuo profilo](https://www.viniliecaffe.it/profilo/).`,
    ].join("\n"));
  if (imageUrl) embed.setImage(imageUrl);
  return embed;
}

function buildCompleteVerseEmbed(rewardExp?, durationMs?, imageUrl = null) {
  const minutes = Math.max(1, Math.round(durationMs / 60000));
  const embed = new EmbedBuilder()
    .setColor(MINIGAME_EMBED_COLOR)
    .setTitle(`Completa la frase ${E.VC_Exclamation}`)
    .setDescription([
      `${E.VC_EXP} Completa la frase per ottenere **${rewardExp} exp**.`,
      `> ${E.VC_pixeltime} Hai ${formatItalianMinutesBold(minutes)} per rispondere!`,
      `> ${E.VC_Winner} Guarda le tue statistiche nel [tuo profilo](https://www.viniliecaffe.it/profilo/).`,
    ].join("\n"));
  if (imageUrl) embed.setImage(imageUrl);
  return embed;
}

function buildGuessEmojiEmbed(rewardExp?, durationMs?, imageUrl = null) {
  const minutes = Math.max(1, Math.round(durationMs / 60000));
  const embed = new EmbedBuilder()
    .setColor(MINIGAME_EMBED_COLOR)
    .setTitle(`Indovina dall'emoji ${E.VC_Exclamation}`)
    .setDescription([
      `${E.VC_EXP} Indovina cosa rappresenta l'emoji per ottenere **${rewardExp} exp**.`,
      `> ${E.VC_pixeltime} Hai ${formatItalianMinutesBold(minutes)} per indovinare!`,
      `> ${E.VC_Winner} Guarda le tue statistiche nel [tuo profilo](https://www.viniliecaffe.it/profilo/).`,
    ].join("\n"));
  if (imageUrl) embed.setImage(imageUrl);
  return embed;
}

function buildQuoteFilmEmbed(quote?, rewardExp?, durationMs?, imageUrl = null) {
  const minutes = Math.max(1, Math.round(Number(durationMs || 0) / 60000));
  const q = String(quote || "").trim() || "…";
  const exp = Math.max(1, Math.floor(Number(rewardExp) || 150));
  const hasPhoto = Boolean(imageUrl);
  const embed = new EmbedBuilder()
    .setColor(MINIGAME_EMBED_COLOR)
    .setTitle(`Citazione da film/serie ${E.VC_Exclamation}`)
    .setDescription([
      hasPhoto
        ? `${E.VC_EXP} Leggi la citazione sull’immagine: da quale film o serie? **${exp} exp**.`
        : `${E.VC_EXP} *“${q}”* — Da quale film o serie? **${exp} exp**.`,
      `> ${E.VC_pixeltime} Hai ${formatItalianMinutesBold(minutes)} per indovinare!`,
      `> ${E.VC_Winner} Guarda le tue statistiche nel [tuo profilo](https://www.viniliecaffe.it/profilo/).`,
    ].join("\n"));
  if (imageUrl) embed.setImage(imageUrl);
  return embed;
}

function buildCompleteProverbEmbed(rewardExp?, durationMs?, imageUrl = null) {
  const minutes = Math.max(1, Math.round(durationMs / 60000));
  const embed = new EmbedBuilder()
    .setColor(MINIGAME_EMBED_COLOR)
    .setTitle(`Completa il proverbio ${E.VC_Exclamation}`)
    .setDescription([
      `${E.VC_EXP} Completa il proverbio per ottenere **${rewardExp} exp**.`,
      `> ${E.VC_pixeltime} Hai ${formatItalianMinutesBold(minutes)} per rispondere!`,
      `> ${E.VC_Winner} Guarda le tue statistiche nel [tuo profilo](https://www.viniliecaffe.it/profilo/).`,
    ].join("\n"));
  if (imageUrl) embed.setImage(imageUrl);
  return embed;
}

function buildSynonymAntonymEmbed(word?, kind?, rewardExp?, durationMs?, imageUrl = null) {
  const minutes = Math.max(1, Math.round(durationMs / 60000));
  const isSyn = String(kind || "").toLowerCase().includes("sinonim");
  const label = isSyn ? "sinonimo" : "contrario";
  const embed = new EmbedBuilder()
    .setColor(MINIGAME_EMBED_COLOR)
    .setTitle(`Trova il ${label} ${E.VC_Exclamation}`)
    .setDescription([
      `${E.VC_EXP} Scrivi un **${label}** di **${word}** per ottenere **${rewardExp} exp**.`,
      `> ${E.VC_pixeltime} Hai ${formatItalianMinutesBold(minutes)} per indovinare!`,
      `> ${E.VC_Winner} Guarda le tue statistiche nel [tuo profilo](https://www.viniliecaffe.it/profilo/).`,
    ].join("\n"));
  if (imageUrl) embed.setImage(imageUrl);
  return embed;
}

function buildGuessCityEmbed(landmark?, rewardExp?, durationMs?, imageUrl = null) {
  const minutes = Math.max(1, Math.round(durationMs / 60000));
  const place = String(landmark || "").trim();
  const hasPhoto = Boolean(imageUrl) && !place;
  const embed = new EmbedBuilder()
    .setColor(MINIGAME_EMBED_COLOR)
    .setTitle(`Indovina la città ${E.VC_Exclamation}`)
    .setDescription([
      hasPhoto
        ? `${E.VC_EXP} Guarda la foto e indovina la **città** per **${rewardExp} exp**.`
        : `${E.VC_EXP} Indovina dove si trova **${place || "questo luogo"}** per ottenere **${rewardExp} exp**.`,
      `> ${E.VC_pixeltime} Hai ${formatItalianMinutesBold(minutes)} per indovinare!`,
      `> ${E.VC_Winner} Guarda le tue statistiche nel [tuo profilo](https://www.viniliecaffe.it/profilo/).`,
    ].join("\n"));
  if (imageUrl) embed.setImage(imageUrl);
  return embed;
}

function buildTreasureHuntStartEmbed(decoyDisplay?, winnerDisplay?, durationMs?, rewardExp?, imageName = null) {
  const minutes = Math.max(1, Math.round(Number(durationMs || 0) / 60000));
  const decoy = String(decoyDisplay || "❓").trim() || "❓";
  const winner = String(winnerDisplay || "🏆").trim() || "🏆";
  const exp = Math.max(0, Math.floor(Number(rewardExp) || 0));
  const hasPhoto = typeof imageName === "string" && imageName.trim() && !/^\d+$/.test(imageName.trim());
  const embed = new EmbedBuilder()
    .setColor(MINIGAME_EMBED_COLOR)
    .setTitle(`Caccia al tesoro ${E.VC_Exclamation}`)
    .setDescription(
      hasPhoto
        ? [
            `${E.VC_EXP} Guarda l’immagine: trova la reaction giusta sui messaggi per **${exp} exp**.`,
            `${E.VC_pixeltime} Hai circa **${minutes} min** prima che la caccia finisca.`,
            `> ${E.VC_Winner} Statistiche nel [tuo profilo](https://www.viniliecaffe.it/profilo/).`,
          ].join("\n")
        : [
            `${E.VC_EXP} Sui prossimi messaggi metterò ${decoy} per ottenere **${exp} exp**.`,
            `${E.VC_Flame} Su **uno solo** comparirà ${winner}: trovalo e cliccaci sopra per primo!`,
            "",
            `${E.VC_pixeltime} Hai circa **${minutes} min** prima che la caccia finisca.`,
            `> ${E.VC_Winner} Guarda le tue statistiche dei minigiochi nel [tuo profilo](https://www.viniliecaffe.it/profilo/).`,
          ].join("\n"),
    );
  // solo filename stringa reale — un number (es. rewardExp passato per errore) faceva fallire tutto l'invio
  const file = typeof imageName === "string" ? imageName.trim() : "";
  if (file && !/^\d+$/.test(file)) embed.setImage(`attachment://${file}`);
  return embed;
}

export = {
  buildGuessNumberEmbed,
  buildGuessWordEmbed,
  buildGuessFlagEmbed,
  buildGuessPlayerEmbed,
  buildGuessSongEmbed,
  buildGuessCapitalEmbed,
  buildGuessRegionCapitalEmbed,
  buildGuessReverseCapitalEmbed,
  buildFastTypeEmbed,
  buildGuessTeamEmbed,
  buildGuessSingerEmbed,
  buildGuessAlbumEmbed,
  buildHangmanEmbed,
  buildItalianGkEmbed,
  buildStarWarsQuizEmbed,
  buildGuessPlanetEmbed,
  buildDrivingQuizEmbed,
  buildMathExpressionEmbed,
  buildFindBotEmbed,
  buildFindBotButtonEmbed,
  buildFindBotVoiceEmbed,
  buildMemorySequenceEmbed,
  buildMemoryRecallEmbed,
  buildGuessYearEmbed,
  buildCompleteVerseEmbed,
  buildGuessEmojiEmbed,
  buildQuoteFilmEmbed,
  buildCompleteProverbEmbed,
  buildSynonymAntonymEmbed,
  buildGuessCityEmbed,
  buildTreasureHuntStartEmbed,
};
