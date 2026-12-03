"use client";

import { createContext, useContext, useLayoutEffect, type ReactNode } from "react";
import { EventoSortProvider } from "@/components/evento/EventoSortContext";

const Ctx = createContext(false);

/** true sotto SiteShell chrome="evento": Navbar/Footer usano le pagine evento. */
export function EventoChromeProvider({
  active,
  children,
  syncAttr = true,
}: {
  active: boolean;
  children: ReactNode;
  /** false: solo il valore per chi sta sotto (guscio fisso), il segno sulla pagina lo mette SiteShell */
  syncAttr?: boolean;
}) {
  /* layout: token SW subito (niente flash roast/Halloween). */
  useLayoutEffect(() => {
    if (!syncAttr) return;
    const root = document.documentElement;
    if (active) root.setAttribute("data-vc-evento", "1");
    else root.removeAttribute("data-vc-evento");
    return () => root.removeAttribute("data-vc-evento");
  }, [active, syncAttr]);
  const body = (
    <Ctx.Provider value={active}>
      {active && syncAttr ? (
        <script
          dangerouslySetInnerHTML={{
            __html: `try{document.documentElement.setAttribute("data-vc-evento","1")}catch(e){}`,
          }}
        />
      ) : null}
      {children}
    </Ctx.Provider>
  );
  return active ? <EventoSortProvider>{body}</EventoSortProvider> : body;
}

export function useEventoChrome() {
  return useContext(Ctx);
}
