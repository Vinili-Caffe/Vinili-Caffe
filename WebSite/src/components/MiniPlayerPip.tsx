"use client";

import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Pause, Play } from "lucide-react";
import { cn } from "@/lib/cn";
import { desktopHasMiniPlayer, desktopOpenMiniPlayer } from "@/lib/desktop-app";

type DocPip = {
  requestWindow: (opts?: { width?: number; height?: number }) => Promise<Window>;
  window: Window | null;
};

function docPip(): DocPip | null {
  if (typeof window === "undefined") return null;
  return ((window as unknown as { documentPictureInPicture?: DocPip }).documentPictureInPicture) || null;
}

/** Copia gli stili del sito nella finestrella (Tailwind compreso), così il mini lettore ha lo stesso aspetto. */
function copyStyles(target: Window) {
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      const css = Array.from(sheet.cssRules)
        .map((r) => r.cssText)
        .join("\n");
      const st = target.document.createElement("style");
      st.textContent = css;
      target.document.head.appendChild(st);
    } catch {
      if (sheet.href) {
        const link = target.document.createElement("link");
        link.rel = "stylesheet";
        link.href = sheet.href;
        target.document.head.appendChild(link);
      }
    }
  }
  target.document.documentElement.className = document.documentElement.className;
  target.document.body.className = "m-0 overflow-hidden bg-espresso text-crema font-sans";
}

/**
 * Mini lettore sempre in primo piano (Document Picture-in-Picture, Chrome ed Edge): la musica del sito resta
 * controllabile mentre usi altre finestre, Discord compreso. Dove il browser non lo supporta il tasto non compare.
 */
export function usePipPlayer() {
  const [win, setWin] = useState<Window | null>(null);
  const [supported, setSupported] = useState(false);
  useEffect(() => setSupported(desktopHasMiniPlayer() || Boolean(docPip())), []);

  const open = useCallback(async () => {
    /* app per computer: il suo mini lettore (la finestrella del browser lì non si apre) */
    if (desktopOpenMiniPlayer()) return;
    const api = docPip();
    if (!api) return;
    if (api.window) {
      api.window.focus();
      return;
    }
    try {
      const w = await api.requestWindow({ width: 340, height: 132 });
      copyStyles(w);
      w.document.title = "Vinili & Caffè";
      w.addEventListener("pagehide", () => setWin(null), { once: true });
      setWin(w);
    } catch (err) {
      /* il browser dice di saperlo fare ma poi rifiuta (es. dentro l'app vecchia): via il tasto invece di non fare niente */
      console.warn("[mini lettore] finestra non disponibile:", err);
      setSupported(false);
    }
  }, []);

  const close = useCallback(() => {
    try {
      win?.close();
    } catch {
      /* ignore */
    }
    setWin(null);
  }, [win]);

  useEffect(() => () => {
    try {
      docPip()?.window?.close();
    } catch {
      /* ignore */
    }
  }, []);

  return { supported, win, open, close };
}

export function MiniPlayerPip({
  win,
  label,
  on,
  onToggle,
  seek = 0,
}: {
  win: Window | null;
  label: string;
  on: boolean;
  onToggle: () => void;
  seek?: number;
}) {
  if (!win) return null;
  const pct = Math.round(Math.min(1, Math.max(0, seek)) * 1000) / 10;
  return createPortal(
    <div className="relative flex h-screen items-center gap-3 overflow-hidden bg-[radial-gradient(ellipse_at_20%_50%,#3a2216_0%,#160d08_60%,#0e0906_100%)] px-3">
      {/* il disco gira quando suona */}
      <div
        aria-hidden
        className={cn(
          "relative size-[84px] shrink-0 rounded-full shadow-[0_0_30px_rgba(217,154,91,0.25)] ring-1 ring-black/60",
          "bg-[radial-gradient(circle,#d99a5b_0_18%,#111_19%_22%,#1b1512_23%_100%)]",
          on && "animate-[spin_4s_linear_infinite]",
        )}
      >
        <span className="absolute inset-[30%] rounded-full bg-[radial-gradient(circle_at_35%_30%,#e3a868,#a86a35)]" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-[0.55rem] font-semibold uppercase tracking-[0.25em] text-caramel">Vinili &amp; Caffè</p>
        <p className="mt-0.5 truncate font-display text-base font-semibold leading-tight text-crema" title={label}>
          {label}
        </p>
        <div className="mt-2 h-1 overflow-hidden rounded-full bg-crema/10">
          <div className="h-full rounded-full bg-gradient-to-r from-caramel to-ember" style={{ width: `${pct}%` }} />
        </div>
      </div>
      <button
        type="button"
        onClick={onToggle}
        aria-label={on ? "Pausa" : "Play"}
        className="inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#e3a868] to-[#c27a3f] text-ink shadow-[0_10px_30px_-10px_rgba(240,180,110,0.7)] transition active:scale-95"
      >
        {on ? <Pause className="size-4 fill-current" /> : <Play className="size-4 fill-current pl-px" />}
      </button>
    </div>,
    win.document.body,
  );
}
