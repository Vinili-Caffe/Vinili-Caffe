//! Menu dell'icona vicino all'orologio (Windows): una finestrella nello stile del sito al posto del menu
//! grigio di Windows. Si apre col tasto destro sopra l'icona e si chiude appena clicchi altrove.
//! Su Mac e Linux resta il menu del sistema (lì le icone vicino all'orologio funzionano diversamente).

use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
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
/// Quando si è aperto: subito dopo il clic sull'icona Windows a volte ridà il focus alla barra
/// delle applicazioni e il menu si richiudeva all'istante (sembrava non aprirsi).
static APERTO_MS: AtomicU64 = AtomicU64::new(0);
/// C'è già il controllo dei clic fuori dal menu.
static SORVEGLIA: AtomicBool = AtomicBool::new(false);
/// Il menu si sta aprendo (tasto destro sull'icona): solo allora la misura della pagina lo mostra.
/// Senza questo la pagina, che si aggiorna da sola, lo rimostrava subito dopo ogni chiusura.
static APRENDO: AtomicBool = AtomicBool::new(false);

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
        mostra(app, &w);
        return;
    }
    APRENDO.store(true, Ordering::Relaxed);
    /* su Windows una finestra creata dentro un evento dell'icona si blocca: la si crea da un altro thread */
    let app = app.clone();
    std::thread::spawn(move || crea(&app));
}

/// All'avvio: il menu si prepara nascosto, così il primo tasto destro lo trova già pronto
/// (crearlo al momento era lento e il primo clic sembrava non fare niente).
pub fn prepara(app: &AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_secs(2));
        if app.get_webview_window(ETICHETTA).is_none() {
            crea(&app);
        }
    });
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
    let visibile = w.is_visible().unwrap_or(false);
    let _ = w.set_size(LogicalSize::new(LARGHEZZA, altezza.clamp(120.0, 900.0)));
    /* chiuso e non in apertura: prende solo la misura giusta (mai riaprirlo da solo) */
    if !visibile && !APRENDO.swap(false, Ordering::Relaxed) {
        return;
    }
    posiziona(&w);
    if !visibile {
        mostra(app, &w);
    }
}

fn mostra(app: &AppHandle, w: &WebviewWindow) {
    APERTO_MS.store(ora_ms(), Ordering::Relaxed);
    let _ = w.show();
    let _ = w.set_focus();
    in_primo_piano(w);
    sorveglia(app.clone());
}

/// Porta davvero il menu in primo piano. Così Windows chiude da solo il riquadro delle icone nascoste
/// (la freccina vicino all'orologio), come fa col menu normale: prima restava aperto dopo il menu.
#[cfg(windows)]
fn in_primo_piano(w: &WebviewWindow) {
    use windows::Win32::System::Threading::{AttachThreadInput, GetCurrentThreadId};
    use windows::Win32::UI::WindowsAndMessaging::{
        BringWindowToTop, GetForegroundWindow, GetWindowThreadProcessId, SetForegroundWindow,
    };
    let Ok(hwnd) = w.hwnd() else { return };
    unsafe {
        let davanti = GetForegroundWindow();
        let suo = GetWindowThreadProcessId(davanti, None);
        let mio = GetCurrentThreadId();
        let unito = suo != 0 && suo != mio && AttachThreadInput(mio, suo, true).as_bool();
        let _ = BringWindowToTop(hwnd);
        let _ = SetForegroundWindow(hwnd);
        if unito {
            let _ = AttachThreadInput(mio, suo, false);
        }
    }
}

#[cfg(not(windows))]
fn in_primo_piano(_w: &WebviewWindow) {}

/// Windows non sempre dà il focus a una finestra aperta dall'icona vicino all'orologio: senza focus non lo
/// perde mai e il menu restava aperto per sempre. Qui si guarda il mouse: un clic fuori dal menu lo chiude.
#[cfg(windows)]
fn sorveglia(app: AppHandle) {
    use windows::Win32::Foundation::POINT;
    use windows::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_LBUTTON, VK_MBUTTON, VK_RBUTTON};
    use windows::Win32::UI::WindowsAndMessaging::GetCursorPos;
    if SORVEGLIA.swap(true, Ordering::Relaxed) {
        return;
    }
    std::thread::spawn(move || {
        let premuto = || unsafe {
            [VK_LBUTTON, VK_RBUTTON, VK_MBUTTON]
                .iter()
                .any(|k| (GetAsyncKeyState(k.0 as i32) as u16) & 0x8000 != 0)
        };
        /* il clic che l'ha aperto non conta */
        let mut prima = premuto();
        loop {
            std::thread::sleep(std::time::Duration::from_millis(50));
            let Some(w) = app.get_webview_window(ETICHETTA) else { break };
            if !w.is_visible().unwrap_or(false) {
                break;
            }
            let giu = premuto();
            if giu && !prima {
                let mut p = POINT::default();
                let _ = unsafe { GetCursorPos(&mut p) };
                let dentro = match (w.outer_position(), w.outer_size()) {
                    (Ok(pos), Ok(sz)) => {
                        p.x >= pos.x && p.y >= pos.y && p.x < pos.x + sz.width as i32 && p.y < pos.y + sz.height as i32
                    }
                    _ => false,
                };
                if !dentro {
                    let a = app.clone();
                    let _ = app.run_on_main_thread(move || chiudi(&a));
                    break;
                }
            }
            prima = giu;
        }
        SORVEGLIA.store(false, Ordering::Relaxed);
    });
}

#[cfg(not(windows))]
fn sorveglia(_app: AppHandle) {}

/// Sopra e a sinistra del punto cliccato, sempre dentro lo schermo (barra in basso, in alto o di lato).
fn posiziona(w: &WebviewWindow) {
    let (x, y) = *ANCORA.lock().unwrap();
    let Ok(sz) = w.outer_size() else { return };
    /* lo schermo con l'icona: cercato a mano (una finestra mai mostrata a volte non sa dov'è) */
    let monitor = w
        .available_monitors()
        .ok()
        .and_then(|ms| {
            ms.into_iter().find(|m| {
                let (p, s) = (m.position(), m.size());
                x >= p.x as f64 && y >= p.y as f64 && x < (p.x + s.width as i32) as f64 && y < (p.y + s.height as i32) as f64
            })
        })
        .or_else(|| w.monitor_from_point(x, y).ok().flatten())
        .or_else(|| w.primary_monitor().ok().flatten());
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

/// Il menu ha perso il focus: si chiude, ma non nel primo mezzo secondo (i clic fuori li vede `sorveglia`).
pub fn perso_focus(app: &AppHandle) {
    if ora_ms().saturating_sub(APERTO_MS.load(Ordering::Relaxed)) < 600 {
        return;
    }
    chiudi(app);
}

pub fn chiudi(app: &AppHandle) {
    if let Some(w) = app.get_webview_window(ETICHETTA) {
        APRENDO.store(false, Ordering::Relaxed);
        if w.is_visible().unwrap_or(false) {
            CHIUSO_MS.store(ora_ms(), Ordering::Relaxed);
            let _ = w.hide();
            /* da chiuso la pagina smette di aggiornarsi */
            let _ = w.eval("window.__vcMenu && window.__vcMenu.chiuso()");
        }
    }
}

/// Qualcosa è cambiato (notifiche, preferenze, aggiornamento): il menu aperto si ridisegna.
pub fn aggiorna(app: &AppHandle) {
    if let Some(w) = app.get_webview_window(ETICHETTA) {
        let _ = w.eval("window.__vcMenu && window.__vcMenu.aggiorna()");
    }
}
