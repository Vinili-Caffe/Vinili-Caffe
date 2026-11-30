/** Badge «in corso» nav — include Evento SW senza ciclare site ↔ evento-starwars. */

import { isEventoPublicWindowOpen } from "@/lib/evento-starwars";
import { type NavLink, navLinkSeasonLive as seasonLiveBase } from "@/lib/site";

/** Come `navLinkSeasonLive`, più Evento quando la finestra pubblica è aperta. */
export function navLinkSeasonLive(l: NavLink, now = new Date()): boolean {
  if (l.gate === "evento") return isEventoPublicWindowOpen(now);
  return seasonLiveBase(l, now);
}
