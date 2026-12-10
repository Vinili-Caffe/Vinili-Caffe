"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ArrowUpCircle } from "lucide-react";
import { desktopOpenStoreUpdate, watchDesktopStoreUpdate } from "@/lib/desktop-app";

/**
 * Solo nell'app per computer presa dal Microsoft Store: quando lì c'è una versione nuova,
 * un avviso fisso in basso finché non la installi (non si chiude: sparisce da solo dopo l'aggiornamento).
 */
export function DesktopUpdateBar() {
  const [nuova, setNuova] = useState(false);
  useEffect(() => watchDesktopStoreUpdate(setNuova), []);

  return (
    <AnimatePresence>
      {nuova ? (
        <motion.div
          key="vc-store-update"
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 24 }}
          transition={{ type: "spring", stiffness: 320, damping: 28 }}
          className="pointer-events-none fixed inset-x-0 bottom-4 z-[110] flex justify-center px-4"
        >
          <button
            type="button"
            onClick={desktopOpenStoreUpdate}
            className="group pointer-events-auto relative flex items-center gap-3 overflow-hidden rounded-2xl bg-[radial-gradient(ellipse_at_10%_0%,rgba(195,162,253,0.35),transparent_60%),linear-gradient(120deg,#d552ec,#b717d3)] py-2.5 pl-3 pr-4 text-left text-[#0f081a] shadow-[0_18px_50px_-16px_rgba(0,0,0,0.8),0_0_34px_-6px_rgba(213,82,236,0.85)] ring-1 ring-[#c8aafd]/50 transition-transform hover:-translate-y-0.5"
          >
            <motion.span
              aria-hidden
              className="absolute inset-0 bg-[linear-gradient(100deg,transparent_30%,rgba(255,255,255,0.35)_50%,transparent_70%)]"
              initial={{ x: "-120%" }}
              animate={{ x: "120%" }}
              transition={{ duration: 1.8, repeat: Infinity, repeatDelay: 2.4, ease: "easeInOut" }}
            />
            <ArrowUpCircle className="relative size-7 shrink-0" />
            <span className="relative">
              <span className="block text-sm font-bold">È uscita una nuova versione dell&apos;app</span>
              <span className="block text-xs font-medium opacity-75">Clicca qui e premi «Aggiorna» nel Microsoft Store</span>
            </span>
          </button>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
