import { fmt, hours, wrappedPeriodLabel, type WrappedPayload } from "./wrapped";

/** Soglie soft — annuali; in mensile usiamo soglie più basse. */
const MSG_MANY = 1500;
const MSG_MANY_MONTH = 400;
const VOICE_FEW_H = 12;
const VOICE_FEW_H_MONTH = 4;
const VOICE_MANY_H = 40;
const VOICE_MANY_H_MONTH = 12;
const VOTES_MANY = 20;
const VOTES_MANY_MONTH = 5;
const NIGHT_MSG_MIN = 40;
const MENTION_RECV_MIN = 80;
const MENTION_MADE_MIN = 80;
const GIF_MIN = 40;
const CMD_MIN = 50;
const EMOJI_MIN = 30;
/** repost + quote (fatti o ricevuti) per avere la scheda Bacheca */
const BOARD_MIN = 5;
const BOARD_MIN_MONTH = 2;
/** giorno record: messaggi minimi in quel giorno */
const PEAK_MIN = 30;
const PEAK_MIN_MONTH = 15;
/** seconda casa: messaggi minimi nel canale */
const CHANNEL_MIN = 50;
const CHANNEL_MIN_MONTH = 15;
/** giorno record e canale vocale: ore minime */
const PEAK_VOICE_MIN_H = 2;
const PEAK_VOICE_MIN_H_MONTH = 1;
const VOICE_CHANNEL_MIN_H = 2;
const VOICE_CHANNEL_MIN_H_MONTH = 1;
/** teschi: messaggi finiti in bacheca col 💀 */
const SKULL_MIN = 2;
const SKULL_MIN_MONTH = 1;

const cap = (t: string) => (t ? t[0]!.toUpperCase() + t.slice(1) : t);

/** soprannome e fascia per l'ora in cui sei più attivo */
const OWL_STYLE: Record<string, { title: string; band: string; line: string }> = {
  mattina: { title: "Primo disco del giorno", band: "di mattina", line: "Arrivi quando il giradischi si sta ancora scaldando." },
  pomeriggio: { title: "Lato B del pomeriggio", band: "di pomeriggio", line: "Il tuo momento è dopo pranzo, quando il lavoro può aspettare." },
  sera: { title: "Aperitivo lungo", band: "di sera", line: "Ti fai vivo quando la giornata è finita e si chiacchiera meglio." },
  notte: { title: "Nottambulo", band: "di notte", line: "Quando gli altri dormono, il tuo giradischi gira ancora." },
};

export type StoryCard = {
  key: string;
  kicker: string;
  title: string;
  body: string;
  footnote?: string;
  celebrate?: boolean;
  /** dato chiave della scheda, per il resoconto finale */
  stat?: string;
};

function pctLine(betterThanPct: number): string | undefined {
  if (betterThanPct <= 0) return undefined;
  if (betterThanPct >= 98) return `Sei nel top ${Math.max(1, 100 - betterThanPct)}%.`;
  return `Meglio del ${betterThanPct}% degli utenti attivi.`;
}

/** Schede Wrapped con copy a soglie. */
export function buildStoryCards(data: WrappedPayload): StoryCard[] {
  const a = data.allTime;
  const r = data.recent;
  const name = data.user.displayName;
  const monthly = data.period === "monthly";
  const label = wrappedPeriodLabel(data);
  const msgMany = monthly ? MSG_MANY_MONTH : MSG_MANY;
  const voiceFew = monthly ? VOICE_FEW_H_MONTH : VOICE_FEW_H;
  const voiceMany = monthly ? VOICE_MANY_H_MONTH : VOICE_MANY_H;
  const votesMany = monthly ? VOTES_MANY_MONTH : VOTES_MANY;
  const cards: StoryCard[] = [
    {
      key: "hello",
      kicker: `Vinili Rewind · ${label}`,
      title: `Ciao, ${name}`,
      body: monthly
        ? `Il tuo mese su Vinili: ${label}.`
        : "Rivivi l'anno passato con noi.",
    },
  ];

  if (!monthly && data.user.daysInServer) {
    cards.push({
      key: "days",
      kicker: "Nel server",
      title: `${fmt(data.user.daysInServer)} giorni`,
      body: "Da quanto hai messo piede qui. Il vinile gira ancora.",
      stat: `${fmt(data.user.daysInServer)} giorni`,
    });
  }

  const msg = a.messagesTotal;
  if (msg < msgMany) {
    cards.push({
      key: "messages",
      kicker: "Messaggi",
      title: "Fantasma preferito",
      body: monthly
        ? `Questo mese hai inviato solo ${fmt(msg)} messaggi. Silenzioso, ma presente.`
        : `Ti piace osservare nell'ombra. Hai letto tantissimo ma hai inviato solo ${fmt(msg)} messaggi. Sei il nostro fantasma preferito!`,
      footnote: pctLine(a.messagesBetterThanPct),
      stat: `${fmt(msg)} messaggi`,
    });
  } else {
    cards.push({
      key: "messages",
      kicker: "Messaggi",
      title: "Copymaster",
      body: monthly
        ? `Che mese di chat: ${fmt(msg)} messaggi. Il server ti ha sentito.`
        : `Le parole non ti mancano. Hai scritto in totale ${fmt(msg)} messaggi. Praticamente potresti scriverci una tesi!`,
      footnote: pctLine(a.messagesBetterThanPct),
      stat: `${fmt(msg)} messaggi`,
    });
  }

  /* —— GIORNO RECORD: dinamico — messaggi in grande se c'è un top, altrimenti le ore —— */
  const peak = a.peakDay;
  const peakV = a.peakVoiceDay;
  const peakMsgOk = Boolean(peak && peak.messages >= (monthly ? PEAK_MIN_MONTH : PEAK_MIN));
  /* allineato al tetto plausibile API (~14h): niente «21 ore su 24» da overcount */
  const peakVoiceSec = Math.min(Math.max(0, Number(peakV?.voiceSeconds) || 0), 14 * 60 * 60);
  const peakVoiceOk = Boolean(peakV && peakVoiceSec >= (monthly ? PEAK_VOICE_MIN_H_MONTH : PEAK_VOICE_MIN_H) * 3600);
  const maxOf = monthly ? "più che in qualsiasi altro giorno del mese" : "il tuo massimo dell'anno";
  const voicePeakStat =
    peakVoiceSec < 3600
      ? `${fmt(Math.max(1, Math.round(peakVoiceSec / 60)))} minuti in vocale`
      : `${fmt(Math.round(peakVoiceSec / 3600))} ore in vocale`;
  if (peakMsgOk && peak) {
    /* top messaggi → cifra enorme + unità MESSAGGI; vocale solo in nota */
    const voiceNote =
      peakV && peakVoiceOk
        ? peakV.dateKey === peak.dateKey
          ? `E quel giorno anche ${hours(peakVoiceSec)} in vocale: record pure lì.`
          : `Record in vocale: ${peakV.label}, con ${hours(peakVoiceSec)}.`
        : undefined;
    cards.push({
      key: "peak",
      kicker: "Il tuo giorno record",
      title: cap(peak.label),
      stat: `${fmt(peak.messages)} messaggi`,
      body: `Quel giorno hai scritto ${fmt(peak.messages)} messaggi, ${maxOf}. Cos'era successo?`,
      footnote: voiceNote,
    });
  } else if (peakVoiceOk && peakV) {
    /* niente top messaggi → le ore in vocale diventano il numero grande */
    cards.push({
      key: "peak",
      kicker: "Il tuo giorno record",
      title: cap(peakV.label),
      stat: voicePeakStat,
      body: `Quel giorno sei stato in vocale per ${hours(peakVoiceSec)}, ${maxOf}. Chissà di cosa si parlava.`,
    });
  }

  /* —— SECONDA CASA: il canale di testo dove scrivi di più —— */
  const topText = r.topTextChannels?.[0];
  const topTextCount = topText?.count ?? 0;
  if (topText?.resolved && topText.name && topTextCount >= (monthly ? CHANNEL_MIN_MONTH : CHANNEL_MIN)) {
    const share = msg > 0 ? Math.round((topTextCount / msg) * 100) : 0;
    cards.push({
      key: "channel",
      kicker: "La tua seconda casa",
      title: topText.name,
      stat: `${fmt(topTextCount)} messaggi`,
      body: `È qui che hai scritto di più: ${fmt(topTextCount)} messaggi in ${topText.name}. Ormai hai le chiavi.`,
      footnote: share >= 5 && share <= 100 ? `Il ${share}% di tutto quello che hai scritto.` : undefined,
    });
  }

  const voiceH = a.voiceTotalSeconds / 3600;
  if (a.voiceTotalSeconds <= 0) {
    cards.push({
      key: "voice",
      kicker: "Vocale",
      title: "Terrore da microfono",
      body: monthly
        ? "Questo mese zero minuti in call. Magari il prossimo?"
        : "Nei canali vocali non sei mai entrato, nemmeno per sbaglio. Prima o poi ti aspettiamo!",
      stat: "0 ore",
    });
  } else if (voiceH < voiceFew) {
    cards.push({
      key: "voice",
      kicker: "Vocale",
      title: "Un po' in soggezione",
      body: monthly
        ? `In call solo ${hours(a.voiceTotalSeconds)} questo mese. Un assaggio.`
        : `I nostri canali vocali ti mettono un po' in soggezione: hai trascorso solo ${hours(a.voiceTotalSeconds)} a parlare con noi.`,
      footnote: pctLine(a.voiceBetterThanPct),
      stat: hours(a.voiceTotalSeconds),
    });
  } else if (voiceH >= voiceMany) {
    cards.push({
      key: "voice",
      kicker: "Vocale",
      title: "Residente vocale",
      body: monthly
        ? `Questo mese hai praticamente vissuto in vocale: ${hours(a.voiceTotalSeconds)} in tutto.`
        : `In tutto hai passato ${hours(a.voiceTotalSeconds)} nei canali vocali. Ormai ci abiti.`,
      footnote: pctLine(a.voiceBetterThanPct),
      stat: hours(a.voiceTotalSeconds),
    });
  } else {
    cards.push({
      key: "voice",
      kicker: "Vocale",
      title: hours(a.voiceTotalSeconds),
      body: monthly
        ? `Hai passato ${hours(a.voiceTotalSeconds)} in call questo mese.`
        : `Hai passato ${hours(a.voiceTotalSeconds)} in call. Né fantasma né inquilino fisso.`,
      footnote: pctLine(a.voiceBetterThanPct),
      stat: hours(a.voiceTotalSeconds),
    });
  }

  /* —— IL TUO CANALE VOCALE: dove hai passato più tempo in vocale —— */
  const topVoice = r.topVoiceChannels?.[0];
  const topVoiceSec = topVoice?.seconds ?? 0;
  if (topVoice?.resolved && topVoice.name && topVoiceSec >= (monthly ? VOICE_CHANNEL_MIN_H_MONTH : VOICE_CHANNEL_MIN_H) * 3600) {
    const share = a.voiceTotalSeconds > 0 ? Math.round((topVoiceSec / a.voiceTotalSeconds) * 100) : 0;
    cards.push({
      key: "voicechannel",
      kicker: "Il tuo canale vocale",
      title: topVoice.name,
      stat: hours(topVoiceSec),
      body: `È qui che hai passato più tempo in vocale: ${hours(topVoiceSec)} in ${topVoice.name}. La stanza è un po' tua.`,
      footnote: share >= 5 && share <= 100 ? `Il ${share}% di tutto il tempo in vocale.` : undefined,
    });
  }

  /* —— DI GIORNO O DI NOTTE —— */
  const owl = r.owl;
  const owlStyle = owl ? OWL_STYLE[owl.vibe] : undefined;
  const owlPct = owl?.bands ? owl.bands[owl.vibe as keyof typeof owl.bands] ?? 0 : 0;
  const owlShown = Boolean(owl && owlStyle && owlPct > 0);
  if (owl && owlStyle && owlPct > 0) {
    cards.push({
      key: "owl",
      kicker: "Di giorno o di notte",
      title: owlStyle.title,
      stat: `${owlPct}% ${owlStyle.band}`,
      body: `${owlStyle.line} La tua ora preferita sono le ${owl.label}.`,
    });
  }

  const votes = a.votesTotal ?? 0;
  if (votes <= 0) {
    cards.push({
      key: "support",
      kicker: "Sostegno",
      title: "0 voti",
      stat: "0 voti",
      body: monthly
        ? "Questo mese zero voti. Nessun giudizio — il prossimo round è gratis."
        : "Voti per il server? Quali voti? Hai supportato la nostra crescita esattamente 0 volte. Tranquillo, ti facciamo godere i frutti del lavoro altrui gratis.",
    });
  } else if (votes >= votesMany) {
    cards.push({
      key: "support",
      kicker: "Sostegno",
      title: "PR di fiducia",
      stat: `${fmt(votes)} voti`,
      body: monthly
        ? `Questo mese hai votato ${fmt(votes)} volte. Il marketing ti deve un vinile.`
        : `Sei il nostro PR di fiducia! Hai votato il server ben ${fmt(votes)} volte. Il nostro reparto marketing dovrebbe seriamente pagarti lo stipendio.`,
    });
  } else {
    cards.push({
      key: "support",
      kicker: "Sostegno",
      title: "Dovere civico",
      stat: `${fmt(votes)} ${votes === 1 ? "voto" : "voti"}`,
      body: monthly
        ? `Con ${fmt(votes)} ${votes === 1 ? "voto" : "voti"} questo mese hai dato una mano. Grazie!`
        : `Hai dato il tuo contributo. Con i tuoi ${fmt(votes)} voti hai contribuito a farci crescere. Grazie!`,
    });
  }

  const boosts = a.boosts ?? 0;
  if (boosts > 0 || a.isBoosting) {
    cards.push({
      key: "boost",
      kicker: "Sostegno",
      title: "Mecenate",
      stat: boosts > 0 ? `${fmt(boosts)} boost` : "Boost attivo",
      body:
        boosts > 0
          ? `Il vero mecenate del server sei tu. Hai effettuato un totale di ${fmt(boosts)} boost. Senza di te saremmo solo dei pixel poveri. Grazie!`
          : "Il vero mecenate del server sei tu. Stai boostando Vinili. Senza di te saremmo solo dei pixel poveri. Grazie!",
    });
  }

  if (a.minigameTotalExp > 0) {
    const streakBit = a.bestStreak > 1 ? ` Serie migliore: ${fmt(a.bestStreak)}.` : "";
    cards.push({
      key: "games",
      kicker: "Minigiochi",
      title: "Ludopatia certificata",
      stat: `${fmt(a.minigameTotalExp)} EXP`,
      body: `Non ti perdi mai niente. Hai accumulato un totale di ${fmt(a.minigameTotalExp)} EXP con i nostri minigames. Non te ne sfugge uno!${streakBit}`,
      footnote:
        pctLine(a.minigameBetterThanPct) ||
        (a.bestStreak > 1 ? "I minigames ti conoscono per nome e per streak!" : undefined),
    });
  }

  /* —— BACHECA: repost e quote, fatti e ricevuti —— */
  const reposts = a.repostsMade ?? 0;
  const quotes = a.quotesMade ?? 0;
  const made = reposts + quotes;
  const repostedBy = a.repostedByOthers ?? 0;
  const quotedBy = a.quotedByOthers ?? 0;
  const got = repostedBy + quotedBy;
  const boardMin = monthly ? BOARD_MIN_MONTH : BOARD_MIN;
  if (made >= boardMin || got >= boardMin) {
    const volte = (n: number) => (n === 1 ? "1 volta" : `${fmt(n)} volte`);
    const madeLine = [reposts ? `${fmt(reposts)} repost` : "", quotes ? `${fmt(quotes)} quote` : ""].filter(Boolean).join(" e ");
    const gotLine = [repostedBy ? `repostato ${volte(repostedBy)}` : "", quotedBy ? `quotato ${volte(quotedBy)}` : ""].filter(Boolean).join(" e ");
    if (got > made) {
      cards.push({
        key: "board",
        kicker: "Bacheca",
        title: "Citazione vivente",
        stat: `${fmt(got)} volte in bacheca`,
        body: `Quello che scrivi finisce dritto in bacheca: gli altri ti hanno ${gotLine}. Dici cose che restano.`,
        footnote: made > 0 ? `E tu ne hai messi ${fmt(made)} in bacheca.` : undefined,
      });
    } else {
      cards.push({
        key: "board",
        kicker: "Bacheca",
        title: "Archivista della chat",
        stat: `${fmt(made)} repost e quote`,
        body: `Niente ti sfugge: hai fatto ${madeLine}. Se una frase merita di restare, ci pensi tu.`,
        footnote: got > 0 ? `Ti hanno ${gotLine}.` : undefined,
      });
    }
  }

  /* —— TESCHI 💀 —— */
  const skullPosts = a.skullPosts ?? 0;
  const skullTotal = a.skullTotal ?? 0;
  if (skullPosts >= (monthly ? SKULL_MIN_MONTH : SKULL_MIN)) {
    const top = a.skullTop;
    const quote = top?.text ? (top.text.length > 140 ? `${top.text.slice(0, 139).trimEnd()}…` : top.text) : "";
    const body =
      skullPosts === 1
        ? `Un tuo messaggio è finito in bacheca col 💀${skullTotal > 1 ? `, con ${fmt(skullTotal)} teschi` : ""}.`
        : skullTotal === skullPosts
          ? `${fmt(skullTotal)} tuoi messaggi sono finiti in bacheca col 💀.`
          : `${fmt(skullTotal)} teschi su ${fmt(skullPosts)} tuoi messaggi finiti in bacheca col 💀.`;
    cards.push({
      key: "skull",
      kicker: "Teschi",
      title: "Fai ridere, ammettilo",
      /* stesso numero del body: totale 💀, non i soli messaggi */
      stat: `${fmt(skullTotal)} teschi`,
      body,
      footnote: quote && skullPosts > 1 ? `Il più votato (${fmt(top!.count)} 💀): «${quote}»` : quote ? `«${quote}»` : undefined,
    });
  }

  /* —— TI RENDE PARTICOLARE: una sola, priorità —— */
  const night = a.nightMessages ?? r.nightMessages ?? 0;
  const mentionsRecv = a.mentionsReceived ?? 0;
  const mentionsMade = a.mentionsMade ?? 0;
  const gifs = (a.gifsTotal ?? 0) + (a.imagesTotal ?? 0);
  const cmds = a.commandsTotal ?? 0;
  const topEmoji = a.topEmoji;
  type Particular = { score: number; card: StoryCard };
  const candidates: Particular[] = [];

  /* se la scheda «di giorno o di notte» dice già notte, non si ripete */
  if (night >= NIGHT_MSG_MIN && !(owlShown && owl?.vibe === "notte")) {
    candidates.push({
      score: night,
      card: {
        key: "particular",
        kicker: "Ti rende particolare",
        title: "I vampiri ti temono",
        stat: `${fmt(night)} msg di notte`,
        body: `Hai inviato ${fmt(night)} messaggi a notte fonda. Forse è ora che tu vada a dormire!`,
      },
    });
  }
  if (mentionsRecv >= MENTION_RECV_MIN) {
    candidates.push({
      score: mentionsRecv,
      card: {
        key: "particular",
        kicker: "Ti rende particolare",
        title: "VIP della pista",
        stat: `${fmt(mentionsRecv)} menzioni`,
        body: `Sei proprio al centro dell'attenzione, un vero VIP. Sei stato menzionato ${fmt(mentionsRecv)} volte. Inizia a servirti una scorta!`,
      },
    });
  }
  if (mentionsMade + (a.rolePings ?? 0) >= MENTION_MADE_MIN) {
    const pings = mentionsMade + (a.rolePings ?? 0);
    candidates.push({
      score: pings,
      card: {
        key: "particular",
        kicker: "Ti rende particolare",
        title: "Dito sulla chiocciola",
        stat: `${fmt(pings)} tag`,
        body: `Hai il dito facile sulla chiocciola: hai menzionato gli altri ${fmt(pings)} volte. Qualcuno ti avrà pure risposto!`,
      },
    });
  }
  if (gifs >= GIF_MIN) {
    candidates.push({
      score: gifs,
      card: {
        key: "particular",
        kicker: "Ti rende particolare",
        title: "Artista visivo",
        stat: `${fmt(gifs)} GIF e immagini`,
        body: `Perché usare le parole quando ci sono le immagini? Hai intasato la chat con ${fmt(gifs)} GIF/immagini. Un vero artista visivo.`,
      },
    });
  }
  if (cmds >= CMD_MIN) {
    candidates.push({
      score: cmds,
      card: {
        key: "particular",
        kicker: "Ti rende particolare",
        title: "Boss dei bot",
        stat: `${fmt(cmds)} comandi`,
        body: `Hai fatto lavorare parecchio i nostri bot, con ${fmt(cmds)} comandi. Speriamo che un giorno non si ribellino...`,
      },
    });
  }
  if (topEmoji && topEmoji.count >= EMOJI_MIN) {
    candidates.push({
      score: topEmoji.count,
      card: {
        key: "particular",
        kicker: "Ti rende particolare",
        title: "Gusti raffinati",
        stat: `:${topEmoji.name}: ×${fmt(topEmoji.count)}`,
        body: `Le emoji standard ti annoiano. Hai usato l'emoji :${topEmoji.name}: per ben ${fmt(topEmoji.count)} volte. Gusti decisamente raffinati.`,
      },
    });
  }

  if (candidates.length) {
    candidates.sort((x, y) => y.score - x.score);
    cards.push(candidates[0].card);
  }

  cards.push({
    key: "role",
    kicker: "Il tuo ruolo",
    title: data.archetype.label,
    body: data.archetype.blurb,
    celebrate: true,
  });

  /* video di ringraziamento: subito prima del resoconto finale */
  cards.push({
    key: "thanks",
    kicker: "Un momento",
    title: "Grazie",
    body: "Un piccolo video prima del tuo resoconto.",
  });

  cards.push({
    key: "share",
    kicker: monthly ? "Il tuo mese" : "Il tuo anno",
    title: name,
    body: `${data.archetype.label} · Lv.${a.level} · #${a.allTimeRank} · ${fmt(a.messagesTotal)} msg · ${hours(a.voiceTotalSeconds)}`,
  });

  return cards;
}
