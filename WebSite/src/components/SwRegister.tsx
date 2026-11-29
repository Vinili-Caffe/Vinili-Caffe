"use client";

import { useEffect } from "react";
import { SW_URL } from "@/lib/push";

/** Registra /sw.js per tutti: push + dismiss + badge + pagina offline (le pagine vere non vanno in cache). */
export function SwRegister() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    // stesso indirizzo delle notifiche push (lib/push.ts): mai due versioni del SW in lotta
    navigator.serviceWorker
      .register(SW_URL, { scope: "/" })
      .then((reg) => {
        /* controlla se c'è una versione nuova solo se un service worker è già attivo: alla prima visita
           (ancora in installazione) l'aggiornamento falliva e finiva come errore nella console */
        if (!reg.active || reg.installing || reg.waiting) return;
        try {
          reg.update().catch(() => {});
        } catch {
          /* ignore */
        }
      })
      .catch(() => {});
  }, []);
  return null;
}
