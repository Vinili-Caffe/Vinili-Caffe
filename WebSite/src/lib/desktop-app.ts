/**
 * Ponte con l'app per computer (DesktopApp, Electron): esiste solo dentro l'app, nel browser non fa niente.
 * L'app espone window.vcDesktop dal suo preload (setUnread, notify).
 */
type VcDesktop = {
  isDesktop: true;
  platform?: string;
  setUnread?: (n: number) => void;
  notify?: (payload: { title?: string; body?: string; path?: string; kind?: string; id?: string }) => void;
  /** dalla 0.3.2: apre il mini lettore dell'app (finestrella sempre in primo piano) */
  openMiniPlayer?: () => void;
  /** dalla 0.4.0: errore grave dell'app dall'ultima apertura (testo) o null */
  takeCrash?: () => Promise<string | null>;
  /** dalla 0.5.0: app del Microsoft Store con una versione nuova da installare */
  storeUpdate?: () => Promise<boolean>;
  /** dalla 0.5.0: apre l'app nel Microsoft Store (tasto «Aggiorna») */
  openStoreUpdate?: () => void;
};

function bridge(): VcDesktop | null {
  if (typeof window === "undefined") return null;
  const d = (window as unknown as { vcDesktop?: VcDesktop }).vcDesktop;
  return d && d.isDesktop ? d : null;
}

export function isDesktopApp(): boolean {
  return Boolean(bridge());
}

/** Se l'app si era chiusa per un errore, lo manda nel log del sito (una volta). */
export async function desktopReportCrash(report: (kind: string, message: string, detail?: Record<string, unknown>) => void) {
  const d = bridge();
  if (typeof d?.takeCrash !== "function") return;
  try {
    const testo = await d.takeCrash();
    if (!testo) return;
    const w = window as Window & { __vcDesktopVersion?: string; __vcDesktopOs?: string };
    report("desktop-crash", String(testo).slice(0, 400), { versione: w.__vcDesktopVersion, sistema: w.__vcDesktopOs, completo: testo });
  } catch {
    /* ignore */
  }
}

/** App del Microsoft Store: c'è una versione nuova? Segue i cambi (evento dell'app) finché la pagina è aperta. */
export function watchDesktopStoreUpdate(cb: (nuova: boolean) => void): () => void {
  const d = bridge();
  if (typeof d?.storeUpdate !== "function") return () => {};
  let alive = true;
  d.storeUpdate()
    .then((v) => alive && cb(Boolean(v)))
    .catch(() => {});
  const on = (e: Event) => cb(Boolean((e as CustomEvent).detail));
  window.addEventListener("vc-desktop-update", on);
  return () => {
    alive = false;
    window.removeEventListener("vc-desktop-update", on);
  };
}

export function desktopOpenStoreUpdate() {
  try {
    bridge()?.openStoreUpdate?.();
  } catch {
    /* ignore */
  }
}

/** L'app per computer ha il suo mini lettore? */
export function desktopHasMiniPlayer(): boolean {
  return typeof bridge()?.openMiniPlayer === "function";
}

/** Apre il mini lettore dell'app; false se non c'è (sito nel browser o app vecchia). */
export function desktopOpenMiniPlayer(): boolean {
  const d = bridge();
  if (typeof d?.openMiniPlayer !== "function") return false;
  try {
    d.openMiniPlayer();
    return true;
  } catch {
    return false;
  }
}

/** Pallino con il numero di notifiche non lette sull'icona dell'app (barra delle applicazioni e vicino all'orologio). */
export function desktopSetUnread(n: number) {
  try {
    bridge()?.setUnread?.(Math.max(0, Math.min(99, Math.floor(Number(n) || 0))));
  } catch {
    /* ignore */
  }
}

/** Notifica di Windows; il clic riapre l'app sulla pagina indicata (percorso del sito, es. "/rewind/"). */
/** `kind`: tipo della notifica del sito (ticket, menzioni, voti…): nell'app decide suono e se mostrarla. */
/** `id`: notifica del sito; con l'id la notifica di Windows ha anche il tasto «Segna come letta». */
export function desktopNotify(title: string, body?: string, href?: string, kind?: string, id?: string) {
  const d = bridge();
  if (!d?.notify) return;
  let path = "/notifications/";
  try {
    if (href) {
      const u = new URL(href, window.location.origin);
      if (u.origin === window.location.origin) path = `${u.pathname}${u.search}`;
    }
  } catch {
    /* resta la pagina notifiche */
  }
  try {
    d.notify({
      title: String(title || "Vinili & Caffè").slice(0, 120),
      body: String(body || "").slice(0, 300),
      path,
      kind: String(kind || ""),
      id: id ? String(id).slice(0, 80) : "",
    });
  } catch {
    /* ignore */
  }
}

/** La finestra dell'app non è davanti all'utente (nascosta vicino all'orologio, ridotta o dietro altre finestre). */
export function desktopWindowAway(): boolean {
  if (!isDesktopApp() || typeof document === "undefined") return false;
  return document.hidden || !document.hasFocus();
}
