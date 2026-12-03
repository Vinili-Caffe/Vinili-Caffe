//! Vinili & Caffè per computer (Tauri).
//! Il sito vero in una finestra sua (sempre aggiornato) più quello che un sito non può fare:
//! icona vicino all'orologio con menu, notifiche di Windows (clic → pagina giusta, scelta per tipo, suoni),
//! pallino delle non lette, Rich Presence su Discord, scorciatoie globali, modalità mini, avvio automatico,
//! aggiornamenti automatici, link viniliecaffe://, pagina senza connessione; numero delle non lette, tasti musica
//! e menu sulla barra delle applicazioni, mini lettore, orario silenzioso,
//! riapertura sull'ultima pagina.

mod aggiornamenti;
mod barra;
mod lettore;
mod media;
mod notifiche;
mod preferenze;
mod presenza;
mod store;

use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::Mutex;

use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{
    AppHandle, LogicalSize, Manager, PhysicalPosition, PhysicalSize, UserAttentionType, WebviewUrl,
    WebviewWindow, WebviewWindowBuilder, WindowEvent,
};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};
use tauri_plugin_deep_link::DeepLinkExt;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};
use tauri_plugin_opener::OpenerExt;

use preferenze::{Preferenze, StatoPreferenze, GRUPPI, SILENZIO};

const SITE: &str = "https://www.viniliecaffe.it";
const TRAY_ID: &str = "vc-tray";
/// Scorciatoie: musica play/pausa e mostra/nascondi l'app, da qualsiasi programma.
const SC_MUSICA: &str = "ctrl+alt+KeyM";
const SC_APP: &str = "ctrl+alt+KeyV";

static UNREAD: AtomicU32 = AtomicU32::new(0);
static HIDE_HINT_SHOWN: AtomicBool = AtomicBool::new(false);
static MINI: AtomicBool = AtomicBool::new(false);
/// Ultima pagina del sito aperta (per riaprire l'app da lì).
static ULTIMA: Mutex<String> = Mutex::new(String::new());

/// Posizione e dimensione prima della modalità mini (per tornare com'era).
struct PrimaDelMini(Mutex<Option<(PhysicalPosition<i32>, PhysicalSize<u32>)>>);

/// Script messo in ogni pagina: crea window.vcDesktop (lo usa il sito), manda i link esterni nel browser,
/// dice all'app su che pagina sei (per Discord) e mette in pausa animazioni ed effetti quando l'app è nascosta.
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
    platform: navigator.userAgent.indexOf("Windows") >= 0 ? "windows" : "altro",
    setUnread: function (n) { call("set_unread", { n: Math.max(0, Math.floor(Number(n) || 0)) }); },
    notify: function (p) {
      p = p && typeof p === "object" ? p : {};
      call("notify", { title: String(p.title || "Vinili & Caffè"), body: String(p.body || ""), path: String(p.path || ""), kind: String(p.kind || ""), id: String(p.id || "") });
    },
    openMiniPlayer: function () { call("apri_lettore"); },
    /* errore grave dell'app dall'ultima volta (testo o null): il sito lo manda nel log */
    takeCrash: function () { var c = core(); return c ? c.invoke("crash_precedente").catch(function () { return null; }) : Promise.resolve(null); }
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
  /* Discord: la pagina in cui sei (titolo e percorso), solo sul sito */
  var lastSent = "";
  var sendPage = function () {
    if (!/(^|\.)viniliecaffe\.it$/.test(location.hostname)) return;
    var key = document.title + "|" + location.pathname;
    if (key === lastSent) return;
    lastSent = key;
    call("set_activity", { title: document.title || "", path: location.pathname || "/" });
  };
  var startObs = function () {
    var t = document.querySelector("title");
    if (t) new MutationObserver(sendPage).observe(t, { childList: true, characterData: true, subtree: true });
    sendPage();
    setInterval(sendPage, 5000);
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", startObs); else startObs();
  /* musica del sito: titolo, play/pausa e copertina all'app (controlli di Windows, barra, mini lettore) */
  var lastMedia = "";
  var sendMedia = function () {
    if (!/(^|\.)viniliecaffe\.it$/.test(location.hostname)) return;
    var ms = navigator.mediaSession;
    if (!ms) return;
    var m = ms.metadata;
    var art = "";
    try { if (m && m.artwork && m.artwork.length) art = String(m.artwork[0].src || ""); } catch (e) {}
    var vm = window.__vcMusic || {};
    var p = { title: m ? String(m.title || "") : "", artist: m ? String(m.artist || "") : "", playing: ms.playbackState === "playing", artwork: art,
      volume: Math.round((Number(vm.volume) || 0) * 100) / 100, seek: Math.round((Number(vm.seek) || 0) * 1000) / 1000, duration: Math.round(Number(vm.duration) || 0) };
    var key = JSON.stringify(p);
    if (key === lastMedia) return;
    lastMedia = key;
    call("media_state", p);
  };
  setInterval(sendMedia, 1000);
  /* riposo da nascosta: animazioni CSS in pausa (la pagina resta viva per le notifiche) */
  window.__vcAppRest = function (on) {
    var id = "vc-app-rest";
    var st = document.getElementById(id);
    if (on && !st) {
      st = document.createElement("style");
      st.id = id;
      st.textContent = "*,*::before,*::after{animation-play-state:paused!important;transition:none!important}video{visibility:hidden}";
      (document.head || document.documentElement).appendChild(st);
    } else if (!on && st) { st.remove(); }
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

fn riposo(app: &AppHandle, on: bool) {
    if let Some(w) = main_window(app) {
        let _ = w.eval(format!("window.__vcAppRest && window.__vcAppRest({on})"));
    }
}

fn show_main(app: &AppHandle) {
    if let Some(w) = main_window(app) {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
    riposo(app, false);
}

fn hide_main(app: &AppHandle) {
    if let Some(w) = main_window(app) {
        let _ = w.hide();
    }
    riposo(app, true);
}

/// Apre una pagina del sito nell'app (usata anche dal clic sulle notifiche).
pub(crate) fn apri_pagina(app: &AppHandle, path: &str) {
    let clean = if path.starts_with('/') {
        path.to_string()
    } else {
        format!("/{}", path)
    };
    if let (Some(w), Ok(u)) = (main_window(app), url::Url::parse(&format!("{SITE}{clean}"))) {
        let _ = w.navigate(u);
    }
    show_main(app);
}

/// viniliecaffe://rewind → https://www.viniliecaffe.it/rewind/
/// viniliecaffe://azione/musica e azione/lettore: le azioni del menu col tasto destro sulla barra.
fn open_deep_link(app: &AppHandle, link: &str) {
    if let Some(rest) = link.strip_prefix("viniliecaffe://") {
        match rest.trim_matches('/') {
            "azione/musica" => musica_play_pausa(app),
            "azione/lettore" => lettore::apri(app),
            r => apri_pagina(app, &format!("/{}", r.trim_start_matches('/'))),
        }
    }
}

/// Tasto «Segna come letta» della notifica di Windows: lo fa il sito (che ha l'accesso dell'utente).
pub(crate) fn segna_letta(app: &AppHandle, id: &str) {
    if let Some(w) = main_window(app) {
        let js = serde_json::to_string(id).unwrap_or_else(|_| "\"\"".into());
        let _ = w.eval(format!(
            "window.__vcDesktopMarkRead && window.__vcDesktopMarkRead({js})"
        ));
    }
}

fn file_ultima(app: &AppHandle) -> Option<std::path::PathBuf> {
    app.path()
        .app_config_dir()
        .ok()
        .map(|d| d.join("ultima-pagina.txt"))
}

/// Pagina da cui riaprire l'app: l'ultima vista, tranne accesso e pagine di passaggio.
fn ultima_pagina(app: &AppHandle) -> String {
    let p = file_ultima(app)
        .and_then(|f| std::fs::read_to_string(f).ok())
        .unwrap_or_default();
    let p = p.trim();
    let ok = p.starts_with('/')
        && !p.starts_with("//")
        && p.len() < 200
        && !p.contains("callback")
        && !p.starts_with("/auth")
        && !p.starts_with("/login")
        && p.chars()
            .all(|c| c.is_ascii_alphanumeric() || "/-_.".contains(c));
    if ok {
        p.to_string()
    } else {
        "/".to_string()
    }
}

/// Play/pausa della musica del sito (la barra della musica ascolta questo evento).
fn musica_play_pausa(app: &AppHandle) {
    if let Some(w) = main_window(app) {
        let _ =
            w.eval("window.dispatchEvent(new CustomEvent('vc-desktop-media',{detail:'toggle'}))");
    }
}

/// Modalità mini: finestra piccola in basso a destra, sempre in primo piano; di nuovo → torna com'era.
fn modalita_mini(app: &AppHandle) {
    let Some(w) = main_window(app) else { return };
    let on = !MINI.load(Ordering::Relaxed);
    if on {
        if let (Ok(pos), Ok(size)) = (w.outer_position(), w.outer_size()) {
            if let Some(s) = app.try_state::<PrimaDelMini>() {
                *s.0.lock().unwrap() = Some((pos, size));
            }
        }
        let _ = w.unmaximize();
        let _ = w.set_min_size(Some(LogicalSize::new(360.0, 520.0)));
        let _ = w.set_size(LogicalSize::new(400.0, 680.0));
        if let Ok(Some(m)) = w.current_monitor() {
            let wa = m.work_area();
            if let Ok(sz) = w.outer_size() {
                let x = wa.position.x + wa.size.width as i32 - sz.width as i32 - 16;
                let y = wa.position.y + wa.size.height as i32 - sz.height as i32 - 16;
                let _ = w.set_position(PhysicalPosition::new(x, y));
            }
        }
        let _ = w.set_always_on_top(true);
    } else {
        let _ = w.set_always_on_top(false);
        let _ = w.set_min_size(Some(LogicalSize::new(900.0, 600.0)));
        if let Some(s) = app.try_state::<PrimaDelMini>() {
            if let Some((pos, size)) = s.0.lock().unwrap().take() {
                let _ = w.set_size(size);
                let _ = w.set_position(pos);
            }
        }
    }
    MINI.store(on, Ordering::Relaxed);
    show_main(app);
    refresh_tray(app);
}

fn refresh_tray(app: &AppHandle) {
    let n = UNREAD.load(Ordering::Relaxed);
    if let Some(tray) = app.tray_by_id(TRAY_ID) {
        let tip = if n > 0 {
            format!("Vinili & Caffè — {n} notifiche")
        } else {
            "Vinili & Caffè".to_string()
        };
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
        /* sull'icona nella barra: pallino rosso col numero (solo Windows: su Mac e Linux la funzione non esiste) */
        #[cfg(windows)]
        if n != before {
            let _ = w.set_overlay_icon(if n > 0 {
                Some(barra::icona_numero(n))
            } else {
                None
            });
        }
        /* Mac (icona nel Dock) e Linux: il numero sull'icona */
        #[cfg(not(windows))]
        if n != before {
            let _ = w.set_badge_count(if n > 0 { Some(n as i64) } else { None });
        }
        if n > before && !w.is_focused().unwrap_or(false) {
            let _ = w.request_user_attention(Some(UserAttentionType::Informational));
        }
    }
    refresh_tray(&app);
}

#[tauri::command]
fn notify(
    app: AppHandle,
    title: String,
    body: String,
    path: String,
    kind: Option<String>,
    id: Option<String>,
) {
    notifiche::mostra(
        &app,
        &title,
        &body,
        &path,
        kind.as_deref().unwrap_or(""),
        id.as_deref().unwrap_or(""),
    );
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
fn media_state(
    app: AppHandle,
    title: String,
    artist: String,
    playing: bool,
    artwork: String,
    volume: Option<f64>,
    seek: Option<f64>,
    duration: Option<f64>,
) {
    let t: String = title.chars().take(200).collect();
    let a: String = artist.chars().take(200).collect();
    let c = if artwork.starts_with("https://") && artwork.len() < 600 {
        artwork
    } else {
        String::new()
    };
    media::aggiorna(
        &app,
        media::StatoMusica {
            titolo: t,
            artista: a,
            suona: playing,
            copertina: c,
            volume: volume.unwrap_or(0.0).clamp(0.0, 1.0),
            avanzamento: seek.unwrap_or(0.0).clamp(0.0, 1.0),
            durata: duration.unwrap_or(0.0).max(0.0),
        },
    );
}

/// Discord: la canzone che suona (se l'utente ha lasciato acceso «Mostra su Discord»).
pub(crate) fn presenza_musica(app: &AppHandle, titolo: &str, suona: bool) {
    if !preferenze::leggi(app).discord {
        return;
    }
    if let Some(p) = app.try_state::<presenza::Presenza>() {
        let _ = p.0.lock().unwrap().send(presenza::Msg::Musica {
            titolo: titolo.to_string(),
            suona,
        });
    }
}

/// Volume dal mini lettore (0…1) → barra musica del sito.
#[tauri::command]
fn media_volume(app: AppHandle, volume: f64) {
    let v = if volume.is_finite() { volume.clamp(0.0, 1.0) } else { return };
    if let Some(w) = main_window(&app) {
        let _ = w.eval(&format!(
            "window.dispatchEvent(new CustomEvent('vc-desktop-media',{{detail:{{type:'volume',value:{v}}}}}))"
        ));
    }
}

fn file_crash(app: &AppHandle) -> Option<std::path::PathBuf> {
    app.path().app_config_dir().ok().map(|d| d.join("ultimo-errore.txt"))
}

/// Errore grave dell'ultima volta (scritto quando l'app si è chiusa per un errore): lo legge e lo cancella.
#[tauri::command]
fn crash_precedente(app: AppHandle) -> Option<String> {
    let f = file_crash(&app)?;
    let t = std::fs::read_to_string(&f).ok()?;
    let _ = std::fs::remove_file(&f);
    Some(t.chars().take(1500).collect())
}

#[tauri::command]
fn media_stato() -> media::StatoMusica {
    media::stato()
}

#[tauri::command]
fn media_toggle(app: AppHandle) {
    musica_play_pausa(&app);
}

#[tauri::command]
fn apri_app(app: AppHandle) {
    show_main(&app);
}

/// Tasto «mini lettore» della barra musica del sito.
#[tauri::command]
fn apri_lettore(app: AppHandle) {
    lettore::apri(&app);
}

#[tauri::command]
fn lettore_chiudi(app: AppHandle) {
    lettore::chiudi(&app);
}

#[tauri::command]
fn open_external(app: AppHandle, url: String) {
    if let Ok(u) = url::Url::parse(&url) {
        if u.scheme() == "https" || u.scheme() == "http" {
            let _ = app.opener().open_url(u.as_str(), None::<&str>);
        }
    }
}

#[tauri::command]
fn set_activity(app: AppHandle, title: String, path: String) {
    /* ultima pagina vista: l'app si riapre da lì */
    {
        let mut u = ULTIMA.lock().unwrap();
        if *u != path {
            *u = path.clone();
            if let Some(f) = file_ultima(&app) {
                if let Some(d) = f.parent() {
                    let _ = std::fs::create_dir_all(d);
                }
                let _ = std::fs::write(f, &path);
            }
        }
    }
    if !preferenze::leggi(&app).discord {
        return;
    }
    if let Some(p) = app.try_state::<presenza::Presenza>() {
        let _ = p.0.lock().unwrap().send(presenza::Msg::Pagina {
            titolo: title,
            percorso: path,
        });
    }
}

fn build_tray_menu(app: &AppHandle) -> tauri::Result<Menu<tauri::Wry>> {
    let n = UNREAD.load(Ordering::Relaxed);
    let pref: Preferenze = preferenze::leggi(app);
    let autostart_on = !store::da_store() && app.autolaunch().is_enabled().unwrap_or(false);

    let open = MenuItem::with_id(app, "apri", "Apri Vinili & Caffè", true, Some("Ctrl+Alt+V"))?;
    let musica = MenuItem::with_id(
        app,
        "musica",
        "Musica: play / pausa",
        true,
        Some("Ctrl+Alt+M"),
    )?;
    let giochi = MenuItem::with_id(app, "pag:/quiz/", "Giochi del giorno", true, None::<&str>)?;
    let serata = MenuItem::with_id(app, "pag:/seratafilm/", "Serata film", true, None::<&str>)?;
    let rewind = MenuItem::with_id(app, "pag:/rewind/", "Rewind", true, None::<&str>)?;
    let notif_label = if n > 0 {
        format!("Notifiche ({n})")
    } else {
        "Notifiche".to_string()
    };
    let notif = MenuItem::with_id(app, "pag:/notifications/", notif_label, true, None::<&str>)?;

    /* quali notifiche ricevere, suoni e Discord */
    let mut scelte: Vec<CheckMenuItem<tauri::Wry>> = Vec::new();
    for (id, label) in GRUPPI {
        scelte.push(CheckMenuItem::with_id(
            app,
            format!("pref:{id}"),
            label,
            true,
            pref.gruppo(id),
            None::<&str>,
        )?);
    }
    let suoni = CheckMenuItem::with_id(
        app,
        "pref:suoni",
        "Suoni delle notifiche",
        true,
        pref.suoni,
        None::<&str>,
    )?;
    let sep_n = PredefinedMenuItem::separator(app)?;
    let mut voci: Vec<&dyn tauri::menu::IsMenuItem<tauri::Wry>> = scelte
        .iter()
        .map(|c| c as &dyn tauri::menu::IsMenuItem<tauri::Wry>)
        .collect();
    voci.push(&sep_n);
    voci.push(&suoni);
    let sotto = Submenu::with_items(app, "Notifiche da ricevere", true, &voci)?;

    /* orario silenzioso: le notifiche arrivano senza suono */
    let mut orari: Vec<CheckMenuItem<tauri::Wry>> = Vec::new();
    for (i, (label, _, _)) in SILENZIO.iter().enumerate() {
        orari.push(CheckMenuItem::with_id(
            app,
            format!("silenzio:{i}"),
            *label,
            true,
            pref.silenzio as usize == i,
            None::<&str>,
        )?);
    }
    let voci_o: Vec<&dyn tauri::menu::IsMenuItem<tauri::Wry>> = orari
        .iter()
        .map(|c| c as &dyn tauri::menu::IsMenuItem<tauri::Wry>)
        .collect();
    let silenzio = Submenu::with_items(app, "Orario silenzioso (senza suoni)", true, &voci_o)?;
    let lettore_v = MenuItem::with_id(app, "lettore", "Mini lettore", true, None::<&str>)?;

    let discord = CheckMenuItem::with_id(
        app,
        "pref:discord",
        "Mostra su Discord cosa guardi",
        true,
        pref.discord,
        None::<&str>,
    )?;
    let mini = CheckMenuItem::with_id(
        app,
        "mini",
        "Modalità mini (sempre in primo piano)",
        true,
        MINI.load(Ordering::Relaxed),
        None::<&str>,
    )?;
    let auto = CheckMenuItem::with_id(
        app,
        "avvio",
        "Avvia con Windows",
        true,
        autostart_on,
        None::<&str>,
    )?;
    let aggiorna = MenuItem::with_id(
        app,
        "aggiorna",
        "Controlla aggiornamenti",
        true,
        None::<&str>,
    )?;
    let reload = MenuItem::with_id(app, "ricarica", "Ricarica", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "esci", "Esci", true, None::<&str>)?;
    let s1 = PredefinedMenuItem::separator(app)?;
    let s2 = PredefinedMenuItem::separator(app)?;
    let s3 = PredefinedMenuItem::separator(app)?;
    let s4 = PredefinedMenuItem::separator(app)?;
    Menu::with_items(
        app,
        &if store::da_store() {
            /* dallo Store: aggiornamenti dello Store, avvio con Windows da Impostazioni → App → Avvio */
            vec![
                &open as &dyn tauri::menu::IsMenuItem<tauri::Wry>,
                &musica,
                &lettore_v,
                &s1,
                &giochi,
                &serata,
                &rewind,
                &notif,
                &s2,
                &sotto,
                &silenzio,
                &discord,
                &mini,
                &s3,
                &reload,
                &s4,
                &quit,
            ]
        } else {
            vec![
                &open as &dyn tauri::menu::IsMenuItem<tauri::Wry>,
                &musica,
                &lettore_v,
                &s1,
                &giochi,
                &serata,
                &rewind,
                &notif,
                &s2,
                &sotto,
                &silenzio,
                &discord,
                &mini,
                &auto,
                &s3,
                &aggiorna,
                &reload,
                &s4,
                &quit,
            ]
        },
    )
}

fn on_menu(app: &AppHandle, id: &str) {
    match id {
        "apri" => show_main(app),
        "musica" => musica_play_pausa(app),
        "lettore" => lettore::apri(app),
        "mini" => modalita_mini(app),
        "avvio" => {
            let al = app.autolaunch();
            let on = al.is_enabled().unwrap_or(false);
            let _ = if on { al.disable() } else { al.enable() };
            refresh_tray(app);
        }
        "aggiorna" => aggiornamenti::controlla(app.clone(), true),
        "ricarica" => {
            if let Some(w) = main_window(app) {
                let _ = w.navigate(url::Url::parse(&format!("{SITE}/?app=desktop")).unwrap());
            }
        }
        "esci" => {
            if MINI.load(Ordering::Relaxed) {
                modalita_mini(app);
            }
            app.exit(0)
        }
        other => {
            if let Some(path) = other.strip_prefix("pag:") {
                apri_pagina(app, path);
            } else if let Some(i) = other
                .strip_prefix("silenzio:")
                .and_then(|x| x.parse::<u8>().ok())
            {
                if let Some(state) = app.try_state::<StatoPreferenze>() {
                    let mut pr = state.0.lock().unwrap();
                    pr.silenzio = i;
                    preferenze::salva(app, &pr);
                }
                refresh_tray(app);
            } else if let Some(p) = other.strip_prefix("pref:") {
                if let Some(state) = app.try_state::<StatoPreferenze>() {
                    let mut pr = state.0.lock().unwrap();
                    pr.inverti(p);
                    preferenze::salva(app, &pr);
                    if p == "discord" && !pr.discord {
                        if let Some(ps) = app.try_state::<presenza::Presenza>() {
                            let _ = ps.0.lock().unwrap().send(presenza::Msg::Spegni);
                        }
                    }
                }
                refresh_tray(app);
            }
        }
    }
}

fn create_main_window(app: &AppHandle) -> tauri::Result<WebviewWindow> {
    let handle = app.clone();
    /* si riapre dall'ultima pagina vista (la pagina di avvio la apre subito se c'è rete) */
    let ultima = ultima_pagina(app);
    let avvio = if ultima == "/" {
        "index.html".to_string()
    } else {
        format!("index.html?p={ultima}")
    };
    WebviewWindowBuilder::new(app, "main", WebviewUrl::App(avvio.into()))
        .title("Vinili & Caffè")
        .inner_size(1280.0, 820.0)
        .min_inner_size(900.0, 600.0)
        .background_color(tauri::window::Color(0x0e, 0x09, 0x06, 0xff))
        .visible(!std::env::args().any(|a| a == "--nascosta"))
        .initialization_script(BRIDGE_JS)
        .initialization_script(format!(
            "window.__vcDesktopVersion={:?};window.__vcDesktopOs={:?};",
            app.package_info().version.to_string(),
            std::env::consts::OS
        ))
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
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, sc, ev| {
                    if ev.state() != ShortcutState::Pressed {
                        return;
                    }
                    if sc.matches(tauri_plugin_global_shortcut::Modifiers::CONTROL | tauri_plugin_global_shortcut::Modifiers::ALT, tauri_plugin_global_shortcut::Code::KeyM) {
                        musica_play_pausa(app);
                    } else if sc.matches(tauri_plugin_global_shortcut::Modifiers::CONTROL | tauri_plugin_global_shortcut::Modifiers::ALT, tauri_plugin_global_shortcut::Code::KeyV) {
                        let visible = main_window(app).and_then(|w| w.is_visible().ok()).unwrap_or(false);
                        if visible { hide_main(app) } else { show_main(app) }
                    }
                })
                .build(),
        )
        .manage(PrimaDelMini(Mutex::new(None)))
        .manage(presenza::avvia())
        .invoke_handler(tauri::generate_handler![
            set_unread,
            notify,
            open_external,
            set_activity,
            media_state,
            media_stato,
            media_toggle,
            apri_app,
            apri_lettore,
            lettore_chiudi,
            media_volume,
            crash_precedente
        ])
        .setup(|app| {
            let handle = app.handle().clone();
            app.manage(StatoPreferenze(Mutex::new(preferenze::carica(&handle))));
            /* errore grave: si scrive su file (versione, sistema, punto del codice) e alla prossima apertura
               il sito lo manda nel log, così si vede senza aspettare che qualcuno lo segnali */
            if let Some(f) = file_crash(&handle) {
                let versione = handle.package_info().version.to_string();
                std::panic::set_hook(Box::new(move |info| {
                    let testo = format!(
                        "versione {versione} · {} {} · {}",
                        std::env::consts::OS,
                        std::env::consts::ARCH,
                        info.to_string().chars().take(1200).collect::<String>()
                    );
                    if let Some(d) = f.parent() {
                        let _ = std::fs::create_dir_all(d);
                    }
                    let _ = std::fs::write(&f, testo);
                }));
            }
            create_main_window(&handle)?;
            /* barra delle applicazioni: tasti sotto l'anteprima e menu col tasto destro */
            barra::installa(&handle);
            /* aperta da un link viniliecaffe:// o dal menu della barra ad app chiusa */
            if let Some(link) = std::env::args().find(|a| a.starts_with("viniliecaffe://")) {
                open_deep_link(&handle, &link);
            }

            /* scorciatoie globali (se un altro programma le usa già, si va avanti senza) */
            for s in [SC_MUSICA, SC_APP] {
                if let Ok(sc) = s.parse::<Shortcut>() {
                    let _ = app.global_shortcut().register(sc);
                }
            }

            /* link viniliecaffe:// (registrati anche quando si prova senza installabile) */
            /* (dallo Store li registra il pacchetto) */
            #[cfg(windows)]
            if !store::da_store() {
                let _ = app.deep_link().register_all();
            }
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
                .on_menu_event(|app, event| on_menu(app, event.id.as_ref()))
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                        show_main(tray.app_handle());
                    }
                })
                .build(app)?;

            /* aggiornamenti: un controllo poco dopo l'avvio, poi ogni 6 ore (dallo Store aggiorna lo Store) */
            let up = handle.clone();
            if !store::da_store() {
            tauri::async_runtime::spawn(async move {
                tokio_sleep(20).await;
                loop {
                    aggiornamenti::controlla(up.clone(), false);
                    tokio_sleep(6 * 60 * 60).await;
                }
            });
            }
            Ok(())
        })
        .on_window_event(|window, event| match event {
            /* chiudere la finestra la nasconde: l'app resta vicino all'orologio per le notifiche */
            WindowEvent::CloseRequested { api, .. } if window.label() == "main" => {
                api.prevent_close();
                hide_main(window.app_handle());
                if !HIDE_HINT_SHOWN.swap(true, Ordering::Relaxed) {
                    notifiche::mostra(
                        window.app_handle(),
                        "Vinili & Caffè è ancora aperta",
                        "La trovi vicino all'orologio: così ricevi le notifiche. Per chiuderla del tutto: tasto destro sull'icona → Esci.",
                        "/",
                        "sistema",
                        "",
                    );
                }
            }
            WindowEvent::Focused(true) if window.label() == "main" => riposo(window.app_handle(), false),
            _ => {}
        })
        .run(tauri::generate_context!())
        .expect("avvio di Vinili & Caffè");
}

async fn tokio_sleep(secs: u64) {
    tokio::time::sleep(std::time::Duration::from_secs(secs)).await;
}
