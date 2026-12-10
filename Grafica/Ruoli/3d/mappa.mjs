// Ruolo (posizione) → simbolo e colore.
// Simboli: "l:nome-lucide", "t:TESTO", "g:glifo", "p:percorso-custom"
// Colori: "H" (tinta 0-360), "H/S/L" (saturazione e luminosità 0-1 del colore principale),
//         "H>H2" sfumatura diagonale tra due tinte, "grigio".
// Le famiglie (inviti, livelli, età, zodiaco…) usano la stessa tinta con sfumature diverse.
export const MAPPA = {
  // bot e marchio
  221: ["l:disc-3", "300>190"], 220: ["l:gamepad-2", "190"], 219: ["l:audio-waveform", "320"],
  210: ["l:bot", "300>190"], 86: ["l:bot", "230/0.35/0.7"],
  218: ["l:mic-off", "grigio"],
  // staff: dall'oro del Founder giù per l'arcobaleno
  211: ["l:crown", "45>20"], 208: ["l:key-round", "25"], 207: ["l:shield-check", "355"],
  206: ["l:shield-plus", "330"], 203: ["l:user-star", "300"], 202: ["l:gavel", "275"],
  201: ["l:hammer", "250"], 200: ["l:life-buoy", "210"], 199: ["l:badge-check", "180"],
  198: ["l:handshake", "150"], 197: ["l:pen-line", "95"],
  205: ["l:trophy", "48/0.95/0.6"], 204: ["l:medal", "35/0.9/0.66"],
  // Star Wars
  161: ["l:skull", "28/0.7/0.55"], 160: ["l:aperture", "212"], 159: ["l:cog", "0/0.8/0.55"],
  // sostenitori
  120: ["l:cake", "335/0.85/0.72"], 119: ["l:sparkles", "52"], 118: ["t:VIP+", "285>320"], 117: ["t:VIP", "270"],
  116: ["l:heart-handshake", "345"], 115: ["l:gem", "318"], 114: ["l:gem", "296/0.8/0.7"],
  113: ["l:trophy", "45>15"], 112: ["l:mic", "205"], 111: ["l:message-square-text", "160"],
  110: ["l:award", "50>300"], 109: ["l:piggy-bank", "335"],
  // inviti: stessa tinta, sempre più intensa
  105: ["l:user-plus", "188/0.6/0.78"], 106: ["l:megaphone", "188/0.75/0.66"],
  107: ["l:rocket", "190/0.88/0.56"], 108: ["l:zap", "192/0.95/0.48"], 104: ["l:flag", "175/0.8/0.5"],
  103: ["l:heart-plus", "350"], 102: ["l:hand-heart", "15/0.85/0.68"],
  // verificati
  101: ["l:badge-check", "268"], 100: ["l:badge-check", "330"], 99: ["l:badge-check", "205"],
  98: ["l:vote", "125"],
  // commemorativi
  97: ["t:1°", "48>28"], 96: ["l:party-popper", "300>45"], 95: ["l:tree-pine", "140"],
  94: ["l:sword", "212/0.9/0.62"], 93: ["l:wand-sparkles", "262"],
  // membri
  92: ["t:OG", "45>300"], 91: ["l:hourglass", "32"], 90: ["l:sofa", "20/0.55/0.65"],
  89: ["l:sprout", "130"], 88: ["l:user", "220/0.5/0.72"], 87: ["l:user-x", "grigio"],
  84: ["l:image", "178"], 83: ["l:castle", "290"],
  // livelli: dal ciano al viola, sempre più accesi
  75: ["l:chevron-up", "185/0.55/0.7"], 76: ["l:chevrons-up", "195/0.65/0.66"], 77: ["l:compass", "205/0.75/0.62"],
  78: ["l:footprints", "220/0.8/0.62"], 79: ["l:target", "240/0.82/0.64"], 80: ["l:flag-triangle-right", "258/0.86/0.64"],
  81: ["l:graduation-cap", "278/0.9/0.62"], 82: ["l:brain", "300>190"],
  // generi musicali
  65: ["l:music-2", "330"], 66: ["l:piano", "42"], 67: ["l:mic-vocal", "270"], 68: ["l:drum", "120"],
  69: ["l:flame", "5"], 70: ["l:guitar", "20"], 71: ["l:radio", "300"], 72: ["l:audio-lines", "215"],
  73: ["l:headphones", "175>300"],
  // età: stessa famiglia
  63: ["t:13-14", "175/0.75/0.62"], 62: ["t:15-16", "200/0.8/0.62"], 61: ["t:17-18", "250/0.8/0.66"], 60: ["t:19+", "290/0.85/0.64"],
  // pronomi
  59: ["l:mars", "205"], 58: ["l:venus", "330"], 57: ["l:non-binary", "270"], 56: ["l:message-circle-question", "50"],
  // zodiaco per elemento: fuoco caldi, terra verdi, aria azzurri, acqua viola
  55: ["g:♈", "8"], 51: ["g:♌", "28"], 47: ["g:♐", "42"],
  54: ["g:♉", "95"], 50: ["g:♍", "125"], 46: ["g:♑", "150"],
  53: ["g:♊", "185"], 49: ["g:♎", "200"], 45: ["g:♒", "218"],
  52: ["g:♋", "250"], 48: ["g:♏", "275"], 44: ["g:♓", "298"],
  // DM
  43: ["l:mail-open", "140"], 42: ["l:mail-x", "0/0.8/0.6"], 41: ["l:mail-question", "45"],
  // interessi
  40: ["l:cat", "330"], 39: ["l:book-open", "28"], 38: ["l:feather", "260"], 37: ["l:clapperboard", "355"],
  36: ["l:volleyball", "120"], 35: ["l:music", "300"], 34: ["l:joystick", "205"], 33: ["l:palette", "48"],
  32: ["l:chef-hat", "18/0.6/0.7"], 31: ["l:camera", "180"],
  // giochi: i loro colori riconoscibili
  30: ["l:box", "105"], 29: ["l:swords", "44/0.85/0.6"], 28: ["l:pickaxe", "275"], 27: ["p:roblox", "220/0.2/0.72"],
  26: ["l:banknote", "135"], 25: ["l:crosshair", "22"], 24: ["l:car", "210"], 23: ["p:crewmate", "0/0.85/0.55"],
  22: ["t:osu!", "330"], 21: ["p:plumbob", "120"], 20: ["p:valorant", "355/0.85/0.6"], 19: ["l:goal", "150"],
  18: ["l:star", "50"], 17: ["l:shield-half", "230"], 16: ["l:wind", "185"],
  // notifiche del server
  15: ["l:newspaper", "205"], 14: ["l:calendar-days", "300"], 13: ["l:dice-5", "270"], 12: ["l:heart-pulse", "345"],
  11: ["l:moon-star", "248"], 10: ["l:arrow-big-up", "190"], 9: ["l:link", "30"], 8: ["l:users", "160"],
  // zone
  7: ["l:mountain-snow", "200"], 6: ["l:landmark", "40"], 5: ["l:sun", "20"], 4: ["l:globe", "165"],
  // stato
  3: ["l:heart", "330"], 2: ["p:anello", "350"],
};

// Percorsi disegnati a mano, spazio 24×24, tutti chiusi e pieni
export const PERCORSI = {
  crewmate: [
    { d: "M8 4.5C8 3.1 9.6 2 12 2s4.5 1.2 4.5 3.4V19a2 2 0 0 1-2 2h-1.4a1 1 0 0 1-1-1v-1.6h-1.3V20a1 1 0 0 1-1 1H8.4a1.4 1.4 0 0 1-1.4-1.4V12H5.6A1.6 1.6 0 0 1 4 10.4V8a1.6 1.6 0 0 1 1.6-1.6H7.4z", fill: true },
    { d: "M11 5.6h5.2a2.2 2.2 0 0 1 0 4.4H11a2.2 2.2 0 0 1 0-4.4z", cut: true },
  ],
  plumbob: [
    { d: "M12 1.5 18 11 12 22.5 6 11z", fill: true },
    { d: "M12 1.5V22.5M6 11h12", cut: true, w: 0.9 },
  ],
  valorant: [
    { d: "M2.5 4.5 13.5 18.5H9.2L2.5 10z", fill: true },
    { d: "M21.5 4.5V10l-5.2 6.4h-4.3z", fill: true },
  ],
  anello: [
    { d: "M12 21.5a7 7 0 1 1 0-14 7 7 0 0 1 0 14z", fill: true },
    { d: "M12 18.6a4.1 4.1 0 1 1 0-8.2 4.1 4.1 0 0 1 0 8.2z", cut: true, fillCut: true },
    { d: "M9.2 2.2h5.6l1.9 2.4L12 9.2 7.3 4.6z", fill: true },
    { d: "M7.6 4.6h8.8M12 9.2 10.3 4.6 11.2 2.4M12 9.2l1.7-4.6-.9-2.2", cut: true, w: 0.55 },
  ],
  roblox: [
    { d: "M7.1 2.5 21.5 6.4 17.6 21 3.2 17.1z", fill: true },
    { d: "M10.6 9.1 14.6 10.2 13.5 14.2 9.5 13.1z", cut: true, fillCut: true },
  ],
};
