//! Vinili & Caffè per computer (Tauri).
//! Il sito vero in una finestra sua (sempre aggiornato) più quello che un sito non può fare:
//! icona vicino all'orologio, notifiche di Windows, pallino delle non lette, avvio automatico,
//! link viniliecaffe://, pagina senza connessione.

use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};

use tauri::image::Image;
use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, UserAttentionType, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};
use tauri_plugin_deep_link::DeepLinkExt;
use tauri_plugin_notification::NotificationExt;
use tauri_plugin_opener::OpenerExt;

const SITE: &str = "https://www.viniliecaffe.it";
const TRAY_ID: &str = "vc-tray";

static UNREAD: AtomicU32 = AtomicU32::new(0);
static HIDE_HINT_SHOWN: AtomicBool = AtomicBool::new(false);

/// Script messo in ogni pagina: crea window.vcDesktop (lo usa il sito) e manda i link esterni nel browser.
const BRIDGE_JS: &str = r#"
(function () {
  if (window.vcDesktop) return;
  var core = function () { return window.__TAURI__ && window.__TAURI__.core; };
  var call = function (cmd, args) { try { var c = core(); if (c) c.invoke(cmd, args || {}); } catch (e) {} };
  var inside = function (href) {
    try {
      var u = new URL(href, location.href);
      if (u.protocol === "tauri:" || u.hostname === "tauri.localhost") return true;
      if (u.protocol !== "https:") return false;
      if (/(^|\.)viniliecaffe\.it$/.test(u.hostname)) return true;
      if (/(^|\.)discord\.com$/.test(u.hostname)) return /^\/(oauth2|login|api\/oauth2)/.test(u.pathname);
      return false;
    } catch (e) { return false; }
  };
  window.vcDesktop = {
    isDesktop: true,
    platform: "windows",
    setUnread: function (n) { call("set_unread", { n: Math.max(0, Math.floor(Number(n) || 0)) }); },
    notify: function (p) {
      p = p && typeof p === "object" ? p : {};
      call("notify", { title: String(p.title || "Vinili & Caffè"), body: String(p.body || ""), path: String(p.path || "") });
    }
  };
  /* link con target=_blank e window.open: il sito resta qui, il resto si apre nel browser */
  document.addEventListener("click", function (e) {
    var a = e.target && e.target.closest ? e.target.closest("a[href]") : null;
    if (!a) return;
    var href = a.href;
    if (!/^https?:/i.test(href)) return;
    if (inside(href)) { if (a.target === "_blank") { e.preventDefault(); location.href = href; } return; }
    e.preventDefault();
    call("open_external", { url: href });
  }, true);
  var nativeOpen = window.open;
  window.open = function (url) {
    if (url && !inside(String(url))) { call("open_external", { url: String(new URL(String(url), location.href)) }); return null; }
    if (url) { location.href = String(new URL(String(url), location.href)); return null; }
    return nativeOpen.apply(window, arguments);
  };
})();
"#;

fn is_inside(u: &url::Url) -> bool {
    if u.scheme() == "tauri" || u.host_str() == Some("tauri.localhost") {
        return true;
    }
    if u.scheme() != "https" {
        return false;
    }
    match u.host_str() {
        Some(h) if h == "viniliecaffe.it" || h.ends_with(".viniliecaffe.it") => true,
        /* di Discord resta dentro solo l'accesso (OAuth) */
        Some(h) if h == "discord.com" || h.ends_with(".discord.com") => {
            let p = u.path();
            p.starts_with("/oauth2") || p.starts_with("/login") || p.starts_with("/api/oauth2")
        }
        _ => false,
    }
}

fn main_window(app: &AppHandle) -> Option<WebviewWindow> {
    app.get_webview_window("main")
}

fn show_main(app: &AppHandle) {
    if let Some(w) = main_window(app) {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

fn open_site_path(app: &AppHandle, path: &str) {
    let clean = if path.starts_with('/') { path.to_string() } else { format!("/{}", path) };
    if let (Some(w), Ok(u)) = (main_window(app), url::Url::parse(&format!("{SITE}{clean}"))) {
        let _ = w.navigate(u);
    }
    show_main(app);
}

/// viniliecaffe://rewind → https://www.viniliecaffe.it/rewind/
fn open_deep_link(app: &AppHandle, link: &str) {
    if let Some(rest) = link.strip_prefix("viniliecaffe://") {
        open_site_path(app, &format!("/{}", rest.trim_start_matches('/')));
    }
}

/// Pallino rosso (32x32) per l'icona nella barra delle applicazioni.
fn red_dot() -> Image<'static> {
    let size = 32u32;
    let mut rgba = vec![0u8; (size * size * 4) as usize];
    let c = (size as f32 - 1.0) / 2.0;
    for y in 0..size {
        for x in 0..size {
            let d = ((x as f32 - c).powi(2) + (y as f32 - c).powi(2)).sqrt();
            let i = ((y * size + x) * 4) as usize;
            if d <= 14.5 {
                let a = if d > 13.5 { ((14.5 - d) * 255.0) as u8 } else { 255 };
                rgba[i] = 0xe0;
                rgba[i + 1] = 0x48;
                rgba[i + 2] = 0x3a;
                rgba[i + 3] = a;
            }
        }
    }
    Image::new_owned(rgba, size, size)
}

fn refresh_tray(app: &AppHandle) {
    let n = UNREAD.load(Ordering::Relaxed);
    if let Some(tray) = app.tray_by_id(TRAY_ID) {
        let tip = if n > 0 { format!("Vinili & Caffè — {n} notifiche") } else { "Vinili & Caffè".to_string() };
        let _ = tray.set_tooltip(Some(tip));
        if let Ok(menu) = build_tray_menu(app) {
            let _ = tray.set_menu(Some(menu));
        }
    }
}

#[tauri::command]
fn set_unread(app: AppHandle, n: u32) {
    let n = n.min(99);
    let before = UNREAD.swap(n, Ordering::Relaxed);
    if let Some(w) = main_window(&app) {
        let _ = w.set_overlay_icon(if n > 0 { Some(red_dot()) } else { None });
        if n > before && !w.is_focused().unwrap_or(false) {
            let _ = w.request_user_attention(Some(UserAttentionType::Informational));
        }
    }
    refresh_tray(&app);
}

#[tauri::command]
fn notify(app: AppHandle, title: String, body: String, path: String) {
    let title: String = title.chars().take(120).collect();
    let body: String = body.chars().take(300).collect();
    let _ = app.notification().builder().title(title).body(body).show();
    /* le notifiche di Windows non dicono all'app quando le clicchi: la pagina giusta si apre al ritorno */
    if !path.is_empty() {
        app.manage_pending_path(path);
    }
}

#[tauri::command]
fn open_external(app: AppHandle, url: String) {
    if let Ok(u) = url::Url::parse(&url) {
        if u.scheme() == "https" || u.scheme() == "http" {
            let _ = app.opener().open_url(u.as_str(), None::<&str>);
        }
    }
}

/// Ultima pagina indicata da una notifica: si apre quando riporti l'app davanti.
struct PendingPath(std::sync::Mutex<Option<(String, std::time::Instant)>>);
trait PendingPathExt {
    fn manage_pending_path(&self, path: String);
    fn take_pending_path(&self) -> Option<String>;
}
impl PendingPathExt for AppHandle {
    fn manage_pending_path(&self, path: String) {
        if let Some(s) = self.try_state::<PendingPath>() {
            *s.0.lock().unwrap() = Some((path, std::time::Instant::now()));
        }
    }
    fn take_pending_path(&self) -> Option<String> {
        /* vale solo se torni nell'app entro un minuto dalla notifica */
        self.try_state::<PendingPath>()
            .and_then(|s| s.0.lock().unwrap().take())
            .filter(|(_, at)| at.elapsed() < std::time::Duration::from_secs(60))
            .map(|(p, _)| p)
    }
}

fn build_tray_menu(app: &AppHandle) -> tauri::Result<Menu<tauri::Wry>> {
    let n = UNREAD.load(Ordering::Relaxed);
    let autostart_on = app.autolaunch().is_enabled().unwrap_or(false);
    let open = MenuItem::with_id(app, "apri", "Apri Vinili & Caffè", true, None::<&str>)?;
    let notif_label = if n > 0 { format!("Notifiche ({n})") } else { "Notifiche".to_string() };
    let notif = MenuItem::with_id(app, "notifiche", notif_label, true, None::<&str>)?;
    let auto = CheckMenuItem::with_id(app, "avvio", "Avvia con Windows", true, autostart_on, None::<&str>)?;
    let reload = MenuItem::with_id(app, "ricarica", "Ricarica", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "esci", "Esci", true, None::<&str>)?;
    let sep1 = PredefinedMenuItem::separator(app)?;
    let sep2 = PredefinedMenuItem::separator(app)?;
    Menu::with_items(app, &[&open, &notif, &sep1, &auto, &reload, &sep2, &quit])
}

fn create_main_window(app: &AppHandle) -> tauri::Result<WebviewWindow> {
    let handle = app.clone();
    WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
        .title("Vinili & Caffè")
        .inner_size(1280.0, 820.0)
        .min_inner_size(900.0, 600.0)
        .background_color(tauri::window::Color(0x0e, 0x09, 0x06, 0xff))
        .visible(!std::env::args().any(|a| a == "--nascosta"))
        .initialization_script(BRIDGE_JS)
        .on_navigation(move |u| {
            if is_inside(u) {
                return true;
            }
            /* tutto il resto (YouTube, Twitch, social…) nel browser */
            let _ = handle.opener().open_url(u.as_str(), None::<&str>);
            false
        })
        .build()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        /* una sola app aperta: riaprirla porta davanti quella che c'è (e passa i link viniliecaffe://) */
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            show_main(app);
            if let Some(link) = argv.iter().find(|a| a.starts_with("viniliecaffe://")) {
                open_deep_link(app, link);
            }
        }))
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .plugin(tauri_plugin_autostart::init(MacosLauncher::LaunchAgent, Some(vec!["--nascosta"])))
        .manage(PendingPath(std::sync::Mutex::new(None)))
        .invoke_handler(tauri::generate_handler![set_unread, notify, open_external])
        .setup(|app| {
            let handle = app.handle().clone();
            create_main_window(&handle)?;

            /* link viniliecaffe:// (registrati anche quando si prova senza installabile) */
            #[cfg(windows)]
            let _ = app.deep_link().register_all();
            let dl = handle.clone();
            app.deep_link().on_open_url(move |event| {
                if let Some(u) = event.urls().first() {
                    open_deep_link(&dl, u.as_str());
                }
            });

            /* icona vicino all'orologio */
            let menu = build_tray_menu(&handle)?;
            TrayIconBuilder::with_id(TRAY_ID)
                .icon(app.default_window_icon().cloned().expect("icona dell'app"))
                .tooltip("Vinili & Caffè")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "apri" => show_main(app),
                    "notifiche" => open_site_path(app, "/notifications/"),
                    "avvio" => {
                        let al = app.autolaunch();
                        let on = al.is_enabled().unwrap_or(false);
                        let _ = if on { al.disable() } else { al.enable() };
                        refresh_tray(app);
                    }
                    "ricarica" => {
                        if let Some(w) = main_window(app) {
                            let _ = w.navigate(url::Url::parse(&format!("{SITE}/?app=desktop")).unwrap());
                        }
                    }
                    "esci" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                        show_main(tray.app_handle());
                    }
                })
                .build(app)?;
            Ok(())
        })
        .on_window_event(|window, event| match event {
            /* chiudere la finestra la nasconde: l'app resta vicino all'orologio per le notifiche */
            WindowEvent::CloseRequested { api, .. } if window.label() == "main" => {
                api.prevent_close();
                let _ = window.hide();
                if !HIDE_HINT_SHOWN.swap(true, Ordering::Relaxed) {
                    let _ = window
                        .app_handle()
                        .notification()
                        .builder()
                        .title("Vinili & Caffè è ancora aperta")
                        .body("La trovi vicino all'orologio: così ricevi le notifiche. Per chiuderla del tutto: tasto destro sull'icona → Esci.")
                        .show();
                }
            }
            WindowEvent::Focused(true) if window.label() == "main" => {
                let app = window.app_handle();
                if let Some(path) = app.take_pending_path() {
                    open_site_path(app, &path);
                }
            }
            _ => {}
        })
        .run(tauri::generate_context!())
        .expect("avvio di Vinili & Caffè");
}
