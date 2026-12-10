// Listino sponsor Vinili

export const SPONSOR_PAYPAL = "https://paypal.me/vinilishop";

export const REQUIREMENTS = ["Rispettare le [[regole|/regole/]]", "Non avere il server in blacklist"];

export type SponsorDuration = {
  id: string;
  /** null = permanente */
  days: number | null;
  label: string;
  price: number;
};

export type EventPack = {
  id: string;
  /** null = tutta la durata di un evento stagionale */
  count: number | null;
  label: string;
  /** Dove vale (serata film / evento stagionale). */
  scope: string;
  price: number;
};

export const CHANNEL = {
  title: "Canale testuale privato",
  badge: "Il più scelto",
  text: "Un canale tutto tuo nel server per pubblicizzare il tuo progetto. Include 1 ping @everyone.",
  durations: [
    { id: "7", days: 7, label: "7 giorni", price: 5 },
    { id: "14", days: 14, label: "14 giorni", price: 10 },
    { id: "30", days: 30, label: "30 giorni", price: 15 },
    { id: "perm", days: null, label: "Permanente", price: 40 },
  ] as SponsorDuration[],
};

export const BLOG = {
  title: "Post nel blog",
  badge: "Novità",
  text: "Un post tutto tuo nel blog del server. Include 1 ping @everyone.",
  durations: [
    { id: "7", days: 7, label: "7 giorni", price: 2.5 },
    { id: "14", days: 14, label: "14 giorni", price: 5 },
    { id: "30", days: 30, label: "30 giorni", price: 7.5 },
    { id: "perm", days: null, label: "Permanente", price: 20 },
  ] as SponsorDuration[],
};

export const WEBSITE = {
  title: "Sito web",
  badge: "Novità",
  text: "Il tuo progetto in vetrina sul sito. Senza ping e senza annunci sul server.",
  durations: [
    { id: "7", days: 7, label: "7 giorni", price: 5 },
    { id: "14", days: 14, label: "14 giorni", price: 10 },
    { id: "30", days: 30, label: "30 giorni", price: 15 },
    { id: "perm", days: null, label: "Permanente", price: 50 },
  ] as SponsorDuration[],
};

export const EVENTS = {
  title: "Passaggi promozionali",
  badge: "Eventi",
  text: "Sponsor in vocale: pubblicità singole solo nelle serate film, oppure per tutta la durata di un evento stagionale (Discord + serate film, circa 3 mesi).",
  packs: [
    { id: "1", count: 1, label: "1 pubblicità", scope: "Solo serata film", price: 2.5 },
    { id: "3", count: 3, label: "3 pubblicità", scope: "Solo serate film", price: 5 },
    { id: "5", count: 5, label: "5 pubblicità", scope: "Solo serate film", price: 7.5 },
    {
      id: "season",
      count: null,
      label: "Evento stagionale (~3 mesi)",
      scope: "Evento Discord + serate film",
      price: 35,
    },
  ] as EventPack[],
};

/** Ping @everyone aggiuntivo (canale, blog ed eventi). */
export const EXTRA_EVERYONE = 2;
/** Ping nuovo utente: temporaneo (€3) / permanente (€10, solo con durata permanente). */
export const USER_PING_TEMP = 3;
export const USER_PING_PERM = 10;

/** @deprecated usa EXTRA_EVERYONE */
export const EXTRA_PING = EXTRA_EVERYONE;

export const eur = (n: number) =>
  n.toLocaleString("it-IT", { style: "currency", currency: "EUR", minimumFractionDigits: n % 1 ? 2 : 0 });
