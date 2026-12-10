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
const LARGHEZZA: f64 = 320.0;

/// Punto in cui hai cliccato (l'icona): il menu ci si appoggia sopra.
static ANCORA: Mutex<(f64, f64)> = Mutex::new((0.0, 0.0));
/// Quando si è chiuso: un clic sull'icona a menu aperto lo chiude e basta, senza riaprirlo subito.
static CHIUSO_MS: AtomicU64 = AtomicU64::new(0);
/// Quando si è aperto: subito dopo il clic sull'icona Windows a volte ridà il focus alla barra
/// delle applicazioni e il menu si richiudeva all'istante (sembrava non aprirsi).
static APERTO_MS: AtomicU64 = AtomicU64::new(0);
/// Ogni apertura ha il suo numero: il controllo di un'apertura vecchia si ferma da solo.
static GIRO: AtomicU64 = AtomicU64::new(0);
/// Il menu si sta aprendo (tasto destro sull'icona): solo allora la misura della pagina lo mostra.
/// Senza questo la pagina, che si aggiorna da sola, lo rimostrava subito dopo ogni chiusura.
static APRENDO: AtomicBool = AtomicBool::new(false);
/// Barra delle applicazioni da cui si è aperto il menu e la sua posizione in quel momento: se la barra si
/// nasconde da sola (si sposta fuori dallo schermo) il menu si chiude con lei.
static BARRA: Mutex<Vec<(isize, i32, i32)>> = Mutex::new(Vec::new());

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
        .title("Vinili · menu")
        .inner_size(LARGHEZZA, 420.0)
        .resizable(false)
        .decorations(false)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .visible(false);
    /* angoli arrotondati: fuori dal riquadro la finestra è trasparente (il menu c'è solo su Windows) */
    #[cfg(windows)]
    let b = b.transparent(true).additional_browser_args(crate::ARGOMENTI_WEBVIEW);
    let _ = b.build();
}

/// Altezza massima del menu: area utile del monitor dell'icona (meno un margine), così non esce dallo schermo.
fn altezza_max(w: &WebviewWindow) -> f64 {
    let (x, y) = *ANCORA.lock().unwrap();
    let monitor = w
        .available_monitors()
        .ok()
        .and_then(|ms| {
            ms.into_iter().find(|m| {
                let (p, s) = (m.position(), m.size());
                x >= p.x as f64
                    && y >= p.y as f64
                    && x < (p.x + s.width as i32) as f64
                    && y < (p.y + s.height as i32) as f64
            })
        })
        .or_else(|| w.monitor_from_point(x, y).ok().flatten())
        .or_else(|| w.primary_monitor().ok().flatten());
    let Some(m) = monitor else {
        return 720.0;
    };
    let scale = m.scale_factor();
    let h_phys = m.work_area().size.height as f64;
    /* logical px (come inner_size) */
    ((h_phys / scale) - 24.0).clamp(280.0, 900.0)
}

/// La pagina dice quanto è alta: si adatta la finestra e la si rimette vicino all'icona.
/// Se il contenuto supera lo schermo, la finestra si ferma all'area utile e la card scrolla dentro.
pub fn misura(app: &AppHandle, altezza: f64) {
    let Some(w) = app.get_webview_window(ETICHETTA) else {
        return;
    };
    let visibile = w.is_visible().unwrap_or(false);
    let max_h = altezza_max(&w);
    let h = altezza.clamp(120.0, max_h);
    let _ = w.set_size(LogicalSize::new(LARGHEZZA, h));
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
    let (x, y) = *ANCORA.lock().unwrap();
    *BARRA.lock().unwrap() = barre();
    let _ = w.show();
    let _ = w.set_focus();
    in_primo_piano(w);
    traccia(&format!("aperto in {x},{y} barra={:?}", *BARRA.lock().unwrap()));
    sorveglia(app.clone());
}

/// Diario del menu (cartella temporanea, vinili-menu.log): cosa l'ha aperto e chiuso, per capire i casi strani.
fn traccia(cosa: &str) {
    use std::io::Write;
    let p = std::env::temp_dir().join("vinili-menu.log");
    if std::fs::metadata(&p).map(|m| m.len() > 200_000).unwrap_or(false) {
        let _ = std::fs::remove_file(&p);
    }
    if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(p) {
        let _ = writeln!(f, "{} {}", ora_ms(), cosa);
    }
}

/// Il menu va chiuso? Si guarda il mouse ogni 50 ms (Windows non sempre dà il focus a una finestra aperta
/// dall'icona vicino all'orologio, quindi non si può contare solo sul focus):
/// - clic fuori dal menu;
/// - la barra delle applicazioni da cui si è aperto si è nascosta e il mouse non è sul menu;
/// - per sicurezza: mouse lontano dal menu per 6 secondi di fila.
#[cfg(windows)]
fn sorveglia(app: AppHandle) {
    use windows::Win32::Foundation::POINT;
    use windows::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_LBUTTON, VK_MBUTTON, VK_RBUTTON};
    use windows::Win32::UI::WindowsAndMessaging::{GetCursorPos, IsWindowVisible};
    let giro = GIRO.fetch_add(1, Ordering::Relaxed) + 1;
    std::thread::spawn(move || {
        let premuto = || unsafe {
            [VK_LBUTTON, VK_RBUTTON, VK_MBUTTON]
                .iter()
                .any(|k| (GetAsyncKeyState(k.0 as i32) as u16) & 0x8000 != 0)
        };
        /* il clic che l'ha aperto non conta */
        let mut prima = premuto();
        let mut fuori_da: Option<std::time::Instant> = None;
        let motivo: &str = loop {
            std::thread::sleep(std::time::Duration::from_millis(50));
            if GIRO.load(Ordering::Relaxed) != giro {
                break "";
            }
            let Some(w) = app.get_webview_window(ETICHETTA) else { break "" };
            let Ok(hwnd) = w.hwnd() else { break "" };
            if !unsafe { IsWindowVisible(hwnd) }.as_bool() {
                break "";
            }
            let mut p = POINT::default();
            let _ = unsafe { GetCursorPos(&mut p) };
            let sul_menu = match (w.outer_position(), w.outer_size()) {
                (Ok(pos), Ok(sz)) => {
                    p.x >= pos.x && p.y >= pos.y && p.x < pos.x + sz.width as i32 && p.y < pos.y + sz.height as i32
                }
                _ => true,
            };
            let giu = premuto();
            if giu && !prima && !sul_menu {
                break "clic fuori";
            }
            prima = giu;
            if !sul_menu && barra_nascosta() {
                break "barra nascosta";
            }
            if sul_menu {
                fuori_da = None;
            } else if fuori_da.get_or_insert_with(std::time::Instant::now).elapsed().as_secs() >= 6 {
                break "mouse lontano";
            }
        };
        if !motivo.is_empty() {
            traccia(&format!("chiuso: {motivo}"));
            let a = app.clone();
            let _ = app.run_on_main_thread(move || chiudi(&a));
        }
    });
}

#[cfg(not(windows))]
fn sorveglia(_app: AppHandle) {}

/// Tutte le barre delle applicazioni (principale e degli altri schermi) con la loro posizione.
/// (Non si cerca quella sotto il punto cliccato: con lo schermo ingrandito, es. 125%, le misure non tornano.)
#[cfg(windows)]
fn barre() -> Vec<(isize, i32, i32)> {
    use windows::core::w;
    use windows::Win32::Foundation::{HWND, RECT};
    use windows::Win32::UI::WindowsAndMessaging::{FindWindowExW, FindWindowW, GetWindowRect};
    let mut handles: Vec<HWND> = Vec::new();
    if let Ok(h) = unsafe { FindWindowW(w!("Shell_TrayWnd"), None) } {
        if !h.is_invalid() {
            handles.push(h);
        }
    }
    let mut prima: Option<HWND> = None;
    for _ in 0..8 {
        match unsafe { FindWindowExW(None, prima, w!("Shell_SecondaryTrayWnd"), None) } {
            Ok(h) if !h.is_invalid() => {
                handles.push(h);
                prima = Some(h);
            }
            _ => break,
        }
    }
    handles
        .into_iter()
        .filter_map(|h| {
            let mut r = RECT::default();
            unsafe { GetWindowRect(h, &mut r) }.ok().map(|_| (h.0 as isize, r.left, r.top))
        })
        .collect()
}

#[cfg(not(windows))]
fn barre() -> Vec<(isize, i32, i32)> {
    Vec::new()
}

/// Una barra si è nascosta da quando il menu è aperto (si è spostata verso il bordo)?
#[cfg(windows)]
fn barra_nascosta() -> bool {
    use windows::Win32::Foundation::{HWND, RECT};
    use windows::Win32::UI::WindowsAndMessaging::GetWindowRect;
    let viste = BARRA.lock().unwrap().clone();
    viste.into_iter().any(|(h, l, t)| {
        let mut r = RECT::default();
        unsafe { GetWindowRect(HWND(h as *mut _), &mut r) }.is_ok() && ((r.left - l).abs() > 3 || (r.top - t).abs() > 3)
    })
}

#[cfg(not(windows))]
fn barra_nascosta() -> bool {
    false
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
    APRENDO.store(false, Ordering::Relaxed);
    /* il controllo di questa apertura si ferma */
    GIRO.fetch_add(1, Ordering::Relaxed);
    if let Some(w) = app.get_webview_window(ETICHETTA) {
        CHIUSO_MS.store(ora_ms(), Ordering::Relaxed);
        /* sempre, anche se Tauri la crede già nascosta: meglio una chiusura in più che un menu incastrato */
        let _ = w.hide();
        let _ = w.eval("window.__vcMenu && window.__vcMenu.chiuso()");
    }
}

/// Qualcosa è cambiato (notifiche, preferenze, aggiornamento): il menu aperto si ridisegna.
pub fn aggiorna(app: &AppHandle) {
    if let Some(w) = app.get_webview_window(ETICHETTA) {
        let _ = w.eval("window.__vcMenu && window.__vcMenu.aggiorna()");
    }
}
