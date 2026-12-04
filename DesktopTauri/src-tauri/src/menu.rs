//! Menu dell'icona vicino all'orologio (Windows): una finestrella nello stile del sito al posto del menu
//! grigio di Windows. Si apre col tasto destro sopra l'icona e si chiude appena clicchi altrove.
//! Su Mac e Linux resta il menu del sistema (lì le icone vicino all'orologio funzionano diversamente).

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use tauri::{
    AppHandle, LogicalSize, Manager, PhysicalPosition, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder,
};

pub const ETICHETTA: &str = "menu";
const LARGHEZZA: f64 = 304.0;

/// Punto in cui hai cliccato (l'icona): il menu ci si appoggia sopra.
static ANCORA: Mutex<(f64, f64)> = Mutex::new((0.0, 0.0));
/// Quando si è chiuso: un clic sull'icona a menu aperto lo chiude e basta, senza riaprirlo subito.
static CHIUSO_MS: AtomicU64 = AtomicU64::new(0);

fn ora_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// Tasto destro sull'icona: apre il menu vicino al punto cliccato (o lo chiude se era aperto).
pub fn apri(app: &AppHandle, x: f64, y: f64) {
    if ora_ms().saturating_sub(CHIUSO_MS.load(Ordering::Relaxed)) < 300 {
        return;
    }
    *ANCORA.lock().unwrap() = (x, y);
    if let Some(w) = app.get_webview_window(ETICHETTA) {
        if w.is_visible().unwrap_or(false) {
            chiudi(app);
            return;
        }
        /* dati freschi (notifiche, musica, aggiornamenti) prima di mostrarlo */
        let _ = w.eval("window.__vcMenu && window.__vcMenu.apri()");
        posiziona(&w);
        let _ = w.show();
        let _ = w.set_focus();
        return;
    }
    /* su Windows una finestra creata dentro un evento dell'icona si blocca: la si crea da un altro thread */
    let app = app.clone();
    std::thread::spawn(move || crea(&app));
}

fn crea(app: &AppHandle) {
    /* resta nascosta finché la pagina non ha misurato la sua altezza (menu_misura) */
    let b = WebviewWindowBuilder::new(app, ETICHETTA, WebviewUrl::App("menu.html".into()))
        .title("Vinili & Caffè · menu")
        .inner_size(LARGHEZZA, 420.0)
        .resizable(false)
        .decorations(false)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .visible(false);
    /* angoli arrotondati: fuori dal riquadro la finestra è trasparente (il menu c'è solo su Windows) */
    #[cfg(windows)]
    let b = b.transparent(true);
    let _ = b.build();
}

/// La pagina dice quanto è alta: si adatta la finestra e la si rimette vicino all'icona.
pub fn misura(app: &AppHandle, altezza: f64) {
    let Some(w) = app.get_webview_window(ETICHETTA) else {
        return;
    };
    let _ = w.set_size(LogicalSize::new(LARGHEZZA, altezza.clamp(120.0, 900.0)));
    posiziona(&w);
    if !w.is_visible().unwrap_or(false) {
        let _ = w.show();
        let _ = w.set_focus();
    }
}

/// Sopra e a sinistra del punto cliccato, sempre dentro lo schermo (barra in basso, in alto o di lato).
fn posiziona(w: &WebviewWindow) {
    let (x, y) = *ANCORA.lock().unwrap();
    let Ok(sz) = w.outer_size() else { return };
    let monitor = w
        .monitor_from_point(x, y)
        .ok()
        .flatten()
        .or_else(|| w.current_monitor().ok().flatten());
    let Some(m) = monitor else { return };
    let wa = m.work_area();
    let (l, t) = (wa.position.x, wa.position.y);
    let (r, b) = (
        l + wa.size.width as i32,
        t + wa.size.height as i32,
    );
    let (lw, lh) = (sz.width as i32, sz.height as i32);
    let margine = 10;
    let px = (x as i32 - lw + 24).clamp(l + margine, (r - lw - margine).max(l + margine));
    let py = (y as i32 - lh - margine).clamp(t + margine, (b - lh - margine).max(t + margine));
    let _ = w.set_position(PhysicalPosition::new(px, py));
}

pub fn chiudi(app: &AppHandle) {
    if let Some(w) = app.get_webview_window(ETICHETTA) {
        if w.is_visible().unwrap_or(false) {
            CHIUSO_MS.store(ora_ms(), Ordering::Relaxed);
            let _ = w.hide();
        }
    }
}

/// Qualcosa è cambiato (notifiche, preferenze, aggiornamento): il menu aperto si ridisegna.
pub fn aggiorna(app: &AppHandle) {
    if let Some(w) = app.get_webview_window(ETICHETTA) {
        let _ = w.eval("window.__vcMenu && window.__vcMenu.aggiorna()");
    }
}
