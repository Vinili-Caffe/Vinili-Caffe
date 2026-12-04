"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { fetchEventoStatus } from "@/lib/evento-api";
import { useAuth } from "@/lib/auth";

type Ctx = {
  ready: boolean;
  needsSort: boolean;
  refresh: () => void;
};

const EventoSortCtx = createContext<Ctx>({ ready: false, needsSort: true, refresh: () => {} });

/* Esito smistamento ricordato tra le pagine: ogni SiteShell rimonta il provider,
 * senza cache ogni cambio pagina dell'evento aspettava di nuovo l'API (schermo vuoto). */
let sortCache: { token: string; needsSort: boolean } | null = null;
let sortInflight: { token: string; p: Promise<boolean | null> } | null = null;

function readSortCache(token: string | null | undefined) {
  return token && sortCache?.token === token ? sortCache.needsSort : undefined;
}

function loadNeedsSort(token: string, fresh: boolean): Promise<boolean | null> {
  if (!fresh && sortInflight?.token === token) return sortInflight.p;
  const p = fetchEventoStatus(token).then((st) => {
    if (!st.ok) return null;
    const v = Boolean(st.needsSort);
    sortCache = { token, needsSort: v };
    return v;
  });
  sortInflight = { token, p };
  void p.finally(() => {
    if (sortInflight?.p === p) sortInflight = null;
  });
  return p;
}

export function EventoSortProvider({ children }: { children: ReactNode }) {
  const { ready, token } = useAuth();
  const cached = readSortCache(token);
  const [loaded, setLoaded] = useState(() => cached !== undefined);
  const [needsSort, setNeedsSort] = useState(() => cached ?? true);
  const [tick, setTick] = useState(0);

  const refresh = useCallback(() => setTick((n) => n + 1), []);

  useEffect(() => {
    if (!ready) return;
    let alive = true;
    (async () => {
      if (!token) {
        if (alive) {
          setNeedsSort(true);
          setLoaded(true);
        }
        return;
      }
      const hit = readSortCache(token);
      if (hit !== undefined && alive) {
        setNeedsSort(hit);
        setLoaded(true);
        /* Già smistato: non cambia più, niente richiesta a ogni pagina. */
        if (!hit && tick === 0) return;
      }
      const v = await loadNeedsSort(token, tick > 0);
      if (!alive) return;
      setNeedsSort(v === null ? false : v);
      setLoaded(true);
    })();
    return () => {
      alive = false;
    };
  }, [ready, token, tick]);

  const value = useMemo(
    () => ({ ready: ready && loaded, needsSort, refresh }),
    [ready, loaded, needsSort, refresh],
  );

  return <EventoSortCtx.Provider value={value}>{children}</EventoSortCtx.Provider>;
}

export function useEventoSortGate() {
  return useContext(EventoSortCtx);
}
