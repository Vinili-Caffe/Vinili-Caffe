"use client";

import { useEffect, useState } from "react";
import { Smartphone } from "lucide-react";
import { SmartLink } from "@/components/SmartLink";
import { detectInstallSurface, isStandalone } from "@/lib/pwa-install";
import { page } from "@/lib/site";
import { cn } from "@/lib/cn";

/**
 * Su browser (non PWA): invita ad aggiungere a Home prima delle push —
 * su iOS/Safari le notifiche funzionano meglio dall’icona.
 */
export function InstallForPushHint({ className }: { className?: string }) {
  const [show, setShow] = useState(false);

  useEffect(() => {
    if (isStandalone()) {
      setShow(false);
      return;
    }
    const surface = detectInstallSurface();
    setShow(surface === "ios-safari" || surface === "ios-other" || surface === "android" || surface === "in-app");
  }, []);

  if (!show) return null;

  return (
    <div
      className={cn(
        "mb-3 flex items-start gap-3 rounded-2xl bg-crema/[0.05] px-3.5 py-3 ring-1 ring-sand/15",
        className,
      )}
    >
      <Smartphone className="mt-0.5 size-4 shrink-0 text-ember" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-crema">Aggiungi l&apos;app alla Home</p>
        <p className="mt-0.5 text-xs leading-snug text-crema/55">
          Le notifiche arrivano meglio dall&apos;icona, non dalla scheda del browser.
        </p>
        <SmartLink
          href={page("/app/")}
          className="mt-2 inline-flex text-xs font-semibold text-ember underline-offset-2 hover:underline"
        >
          Apri guida installazione
        </SmartLink>
      </div>
    </div>
  );
}
