/**
 * Ponte con l'app per computer (DesktopApp, Electron): esiste solo dentro l'app, nel browser non fa niente.
 * L'app espone window.vcDesktop dal suo preload (setUnread, notify).
 */
type VcDesktop = {
  isDesktop: true;
  platform?: string;
  setUnread?: (n: number) => void;
  notify?: (payload: { title?: string; body?: string; path?: string; kind?: string; id?: string }) => void;
};

function bridge(): VcDesktop | null {
  if (typeof window === "undefined") return null;
  const d = (window as unknown as { vcDesktop?: VcDesktop }).vcDesktop;
  return d && d.isDesktop ? d : null;
}

export function isDesktopApp(): boolean {
  return Boolean(bridge());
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
