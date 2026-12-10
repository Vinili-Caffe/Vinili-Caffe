"use client";

import { useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";

/** Placeholder a lunghezza fissa: niente testo reale nel DOM. */
export function maskChars(len = 8, ch = "•"): string {
  const n = Math.max(3, Math.min(24, Math.floor(len) || 8));
  return ch.repeat(n);
}

/**
 * Contenuto nascosto: finché `hidden`, nel DOM resta solo un placeholder
 * (niente blur sul testo vero — ispeziona non lo legge).
 */
export function CensoredText({
  hidden,
  children,
  placeholder,
  className,
  title,
}: {
  hidden: boolean;
  children: ReactNode;
  /** Se omesso: pallini. */
  placeholder?: ReactNode;
  className?: string;
  title?: string;
}) {
  if (!hidden) {
    return <span className={className}>{children}</span>;
  }
  return (
    <span className={cn("select-none", className)} title={title} aria-hidden>
      {placeholder ?? maskChars(8)}
    </span>
  );
}

/** Voce SOON / locked in nav: badge chiaro, nessuna label reale. */
export function SoonLockedLabel({
  soon,
  icon,
  className,
  overlay,
}: {
  soon: string;
  icon?: ReactNode;
  className?: string;
  /** Se true, il badge SOON è centrato sopra (stile UserMenu). */
  overlay?: boolean;
}) {
  if (overlay) {
    return (
      <span
        role="menuitem"
        aria-disabled="true"
        title={soon}
        className={cn(
          "relative flex cursor-not-allowed items-center gap-2 overflow-hidden rounded-xl px-3 py-2 text-sm text-crema/45",
          className,
        )}
      >
        <span className="flex min-w-0 flex-1 items-center gap-2 opacity-35" aria-hidden>
          {icon}
          <span className="truncate tabular-nums tracking-widest">{maskChars(10)}</span>
        </span>
        <span className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <span className="rounded-full bg-espresso/90 px-2 py-0.5 text-[0.62rem] font-bold uppercase tracking-[0.18em] text-sand ring-1 ring-sand/30">
            {soon}
          </span>
        </span>
      </span>
    );
  }
  return (
    <span
      aria-disabled="true"
      title={soon}
      className={cn("flex cursor-not-allowed items-center gap-2 overflow-hidden", className)}
    >
      <span className="flex min-w-0 flex-1 items-center gap-2 opacity-40" aria-hidden>
        {icon}
        <span className="truncate tabular-nums tracking-widest text-crema/50">{maskChars(9)}</span>
      </span>
      <span className="shrink-0 rounded-full bg-espresso/90 px-2 py-0.5 text-[0.62rem] font-bold uppercase tracking-[0.18em] text-sand ring-1 ring-sand/30">
        {soon}
      </span>
    </span>
  );
}

/**
 * Spoiler Discord: il testo resta solo in React state dopo il click.
 * Prima del reveal: solo blocco opaco + lunghezza stimata (niente plaintext nel DOM).
 */
export function ClickRevealSpoiler({
  text,
  light,
  estimateLen,
}: {
  /** Testo da rivelare (non montato finché non clicchi). */
  text: string;
  light?: boolean;
  estimateLen?: number;
}) {
  const [open, setOpen] = useState(false);
  const len = estimateLen ?? Math.min(24, Math.max(4, String(text || "").length));
  if (open) {
    return (
      <span
        className={cn("rounded px-0.5", light ? "bg-espresso/10" : "bg-crema/10")}
      >
        {text}
      </span>
    );
  }
  return (
    <button
      type="button"
      onClick={() => setOpen(true)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          setOpen(true);
        }
      }}
      title="Clicca per rivelare"
      className={cn(
        "inline cursor-pointer rounded border-0 px-1.5 py-0 align-baseline font-inherit leading-inherit",
        light ? "bg-espresso/35 text-espresso/0 hover:bg-espresso/45" : "bg-crema/30 text-crema/0 hover:bg-crema/40",
      )}
      aria-label="Spoiler nascosto, clicca per rivelare"
    >
      <span aria-hidden className="inline-block min-w-[2.5em] select-none tracking-[0.12em] text-transparent">
        {maskChars(len)}
      </span>
    </button>
  );
}
