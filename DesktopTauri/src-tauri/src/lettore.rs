//! Mini lettore: finestrella sempre in primo piano con disco, titolo e play/pausa (la musica resta quella del sito).

use tauri::{AppHandle, Manager, PhysicalPosition, WebviewUrl, WebviewWindowBuilder};

pub const ETICHETTA: &str = "lettore";

/// Apre il mini lettore (o lo porta davanti se c'è già).
pub fn apri(app: &AppHandle) {
    if let Some(w) = app.get_webview_window(ETICHETTA) {
        let _ = w.show();
        let _ = w.set_focus();
        return;
    }
    /* su Windows una finestra creata dentro un menu o un link si blocca: la si crea da un altro thread */
    let app = app.clone();
    std::thread::spawn(move || crea(&app));
}

fn crea(app: &AppHandle) {
    let b = WebviewWindowBuilder::new(app, ETICHETTA, WebviewUrl::App("lettore.html".into()));
    /* stessi argomenti del motore web delle altre finestre (se diversi la finestra non si apre) */
    #[cfg(windows)]
    let b = b.additional_browser_args(crate::ARGOMENTI_WEBVIEW);
    let Ok(w) = b
        .title("Vinili & Caffè · lettore")
        .inner_size(400.0, 150.0)
        .resizable(false)
        .decorations(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .background_color(tauri::window::Color(0x16, 0x0d, 0x08, 0xff))
        .visible(false)
        .build()
    else {
        return;
    };
    /* in basso a destra, sopra l'orologio */
    if let Ok(Some(m)) = w.current_monitor() {
        let wa = m.work_area();
        if let Ok(sz) = w.outer_size() {
            let x = wa.position.x + wa.size.width as i32 - sz.width as i32 - 16;
            let y = wa.position.y + wa.size.height as i32 - sz.height as i32 - 16;
            let _ = w.set_position(PhysicalPosition::new(x, y));
        }
    }
    let _ = w.show();
}

pub fn chiudi(app: &AppHandle) {
    if let Some(w) = app.get_webview_window(ETICHETTA) {
        let _ = w.close();
    }
}
