/** Sottotitoli del video di ringraziamento (tempi in secondi). */
export type ThanksCue = { start: number; end: number; lines: string[] };

export const WRAPPED_THANKS_CUES: ThanksCue[] = [
  { start: 0.4, end: 6.28, lines: ["Eccoci qui, alla fine è passato un anno,", "ancora fatichiamo a crederci."] },
  {
    start: 6.66,
    end: 11.32,
    lines: ["Che tu sia qui dal primo giorno,", "o entrato pochi istanti fa,", "ormai sei parte della famiglia."],
  },
  {
    start: 11.66,
    end: 16.26,
    lines: ["Un server d'altronde non è fatto", "solo da chat e giochi,", "ma di persone, di te."],
  },
  {
    start: 16.68,
    end: 22.44,
    lines: ["Abbiamo visto nascere amicizie", "che con il tempo si sono strette ancora di più,", "e questo è quello che conta."],
  },
  {
    start: 23.04,
    end: 27.68,
    lines: ["Il primo capitolo è stato pazzesco,", "quindi ci tenevamo a dirvi", "una cosa con tutto il cuore."],
  },
  /* tutti insieme: un solo «Grazie», senza coda fino alla fine */
  { start: 28.16, end: 30.4, lines: ["Grazie."] },
];

export function thanksCueAt(t: number): ThanksCue | null {
  for (const c of WRAPPED_THANKS_CUES) {
    if (t >= c.start && t < c.end) return c;
  }
  return null;
}
