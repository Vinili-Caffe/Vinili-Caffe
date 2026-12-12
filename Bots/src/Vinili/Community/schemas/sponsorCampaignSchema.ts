/**
 * Sponsor attive/finite (canale, blog, vetrina sito, passaggi in vocale).
 * Create alla conferma dell'ordine nel ticket; il bot le attiva e le chiude alla scadenza.
 */
const mongoose = require("mongoose") as typeof import("mongoose");
const { Schema, model, models } = mongoose;

const SPONSOR_PRODUCTS = Object.freeze(["channel", "blog", "website", "events"]);
const SPONSOR_STATUS = Object.freeze({
  ACTIVE: "active",
  ENDED: "ended",
});

const sponsorCampaignSchema = new Schema(
  {
    guildId: { type: String, required: true, index: true },
    /* vuoto = sponsor registrata a mano senza acquirente noto */
    userId: { type: String, default: "", index: true },
    buyerName: { type: String, default: "", trim: true, maxlength: 80 },
    buyerAvatarUrl: { type: String, default: "", trim: true, maxlength: 400 },
    ticketId: { type: String, default: "", trim: true, maxlength: 32 },
    product: { type: String, required: true, enum: [...SPONSOR_PRODUCTS] },
    label: { type: String, default: "", trim: true, maxlength: 120 },
    amountEur: { type: Number, default: 0 },
    /* annuncio */
    title: { type: String, default: "", trim: true, maxlength: 80 },
    text: { type: String, default: "", trim: true, maxlength: 1800 },
    inviteUrl: { type: String, default: "", trim: true, maxlength: 300 },
    imageUrl: { type: String, default: "", trim: true, maxlength: 600 },
    /* durata: endAt null = permanente (o passaggi senza scadenza) */
    startAt: { type: Date, default: Date.now },
    endAt: { type: Date, default: null },
    status: { type: String, default: SPONSOR_STATUS.ACTIVE, enum: Object.values(SPONSOR_STATUS), index: true },
    /* cosa ha creato il bot */
    channelId: { type: String, default: "", trim: true, maxlength: 32 },
    messageId: { type: String, default: "", trim: true, maxlength: 32 },
    threadId: { type: String, default: "", trim: true, maxlength: 32 },
    activateError: { type: String, default: "", trim: true, maxlength: 300 },
    /* emoji nel nome del canale/post: ༄emoji︲nome᲼server */
    emoji: { type: String, default: "", trim: true, maxlength: 16 },
    /* ping @everyone programmati (quello compreso + quelli in più): at null = subito alla pubblicazione */
    pings: {
      type: [
        {
          at: { type: Date, default: null },
          sentAt: { type: Date, default: null },
          messageId: { type: String, default: "", maxlength: 32 },
        },
      ],
      default: [],
    },
    /* passaggi: giorno (Roma, AAAA-MM-GG) in cui è lo sponsor della serata film */
    tonightKey: { type: String, default: "", trim: true, maxlength: 10 },
    /* passaggi: serate film (sabato AAAA-MM-GG) in cui è stato ringraziato negli annunci */
    nightKeys: { type: [String], default: [] },
    /* extra comprati */
    extraEveryone: { type: Number, default: 0, min: 0, max: 20 },
    everyoneUsed: { type: Number, default: 0, min: 0, max: 21 },
    newUserPing: { type: Boolean, default: false },
    /* passaggi in vocale: eventsTotal null = tutta la stagione */
    eventsTotal: { type: Number, default: null },
    eventsDone: { type: Number, default: 0, min: 0 },
    /* promemoria e chiusura */
    warnedAt: { type: Date, default: null },
    endedAt: { type: Date, default: null },
    endedBy: { type: String, default: "", trim: true, maxlength: 32 },
    endedReason: { type: String, default: "", trim: true, maxlength: 40 },
    createdBy: { type: String, default: "", trim: true, maxlength: 32 },
    history: {
      type: [
        {
          at: { type: Date, default: Date.now },
          by: { type: String, default: "", maxlength: 32 },
          what: { type: String, default: "", maxlength: 160 },
        },
      ],
      default: [],
    },
  },
  { timestamps: true },
);

sponsorCampaignSchema.index({ status: 1, endAt: 1 });

const SponsorCampaign: any = models.SponsorCampaign || model("SponsorCampaign", sponsorCampaignSchema, "sponsorcampaigns");

export = { SponsorCampaign, SPONSOR_PRODUCTS, SPONSOR_STATUS };
