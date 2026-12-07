//! Vinili & Caffè per computer (Tauri).
//! Il sito vero in una finestra sua (sempre aggiornato) più quello che un sito non può fare:
//! icona vicino all'orologio con menu, notifiche di Windows (clic → pagina giusta, scelta per tipo, suoni),
//! pallino delle non lette, icona che lampeggia alle notifiche nuove, Rich Presence su Discord, scorciatoie globali, avvio automatico,
//! aggiornamenti automatici, link viniliecaffe://, pagina senza connessione; numero delle non lette, tasti musica
//! e menu sulla barra delle applicazioni, mini lettore, «non disturbare»,
//! riapertura sull'ultima pagina.

mod aggiornamenti;
mod barra;
mod lettore;
mod media;
mod menu;
mod notifiche;
mod preferenze;
mod presenza;
mod store;

use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::Mutex;

use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{
    AppHandle, Manager, UserAttentionType, WebviewUrl,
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
/// L'icona vicino all'orologio sta già lampeggiando.
static LAMPEGGIA: AtomicBool = AtomicBool::new(false);
/// Ultima pagina del sito aperta (per riaprire l'app da lì).
static ULTIMA: Mutex<String> = Mutex::new(String::new());

/// Script messo in ogni pagina: crea window.vcDesktop (lo usa il sito), manda i link esterni nel browser,
/// dice all'app su che pagina sei (per Discord) e mette in pausa animazioni ed effetti quando l'app è nascosta.
/// Argomenti del motore web (WebView2), uguali per tutte le finestre (se diversi, Windows non apre la seconda).
/// AudioServiceOutOfProcess spento: l'audio esce dal processo principale del motore web e non da uno nascosto,
/// così condividendo la sola finestra dell'app su Discord si sente anche il suono.
/// I primi tre sono quelli che Tauri mette già di suo.
#[cfg(windows)]
pub(crate) const ARGOMENTI_WEBVIEW: &str =
    "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection,AudioServiceOutOfProcess";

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
    /* dalla 0.5.0: app dello Store con una versione nuova da installare (avviso fisso nel sito) */
    storeUpdate: function () { var c = core(); return c ? c.invoke("stato_aggiornamento").catch(function () { return false; }) : Promise.resolve(false); },
    openStoreUpdate: function () { call("apri_store"); },
    /* errore grave dell'app dall'ultima volta (testo o null): il sito lo manda nel log */
    takeCrash: function () { var c = core(); return c ? c.invoke("crash_precedente").catch(function () { return null; }) : Promise.resolve(null); }
  };
  /* schermo intero: F11 per tutta l'app, e un video messo a schermo intero (player del sito) porta a schermo
     intero anche la finestra (prima restava dentro la finestra, sembrava non funzionare) */
  document.addEventListener("fullscreenchange", function () {
    call("schermo_intero", { on: !!document.fullscreenElement });
  });
  document.addEventListener("keydown", function (e) {
    if (e.key === "F11") { e.preventDefault(); call("schermo_intero", { on: null }); }
  }, true);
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
    /* notifica «c'è una nuova versione»: si apre lo Store */
    if path == "store:" {
        aggiornamenti::apri_store(app);
        return;
    }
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

/// Nuova notifica e app non in primo piano: l'icona nella barra delle applicazioni lampeggia
/// finché non apri l'app, quella vicino all'orologio alterna il pallino rosso per qualche secondo.
pub(crate) fn lampeggia(app: &AppHandle) {
    let Some(w) = main_window(app) else { return };
    if w.is_visible().unwrap_or(false) && w.is_focused().unwrap_or(false) {
        return;
    }
    let _ = w.request_user_attention(Some(UserAttentionType::Informational));
    if LAMPEGGIA.swap(true, Ordering::Relaxed) {
        return;
    }
    let app = app.clone();
    std::thread::spawn(move || {
        let normale = app.default_window_icon().cloned();
        let pallino = barra::icona_numero(UNREAD.load(Ordering::Relaxed).max(1));
        for i in 0..10 {
            if let Some(tray) = app.tray_by_id(TRAY_ID) {
                let _ = tray.set_icon(if i % 2 == 0 { Some(pallino.clone()) } else { normale.clone() });
            }
            std::thread::sleep(std::time::Duration::from_millis(450));
        }
        if let Some(tray) = app.tray_by_id(TRAY_ID) {
            let _ = tray.set_icon(normale);
        }
        LAMPEGGIA.store(false, Ordering::Relaxed);
    });
}

/// Avvisa il sito (avviso fisso «aggiorna dallo Store») che lo stato dell'aggiornamento è cambiato.
pub(crate) fn avvisa_sito_aggiornamento(app: &AppHandle) {
    if let Some(w) = main_window(app) {
        let _ = w.eval(format!(
            "window.dispatchEvent(new CustomEvent('vc-desktop-update',{{detail:{}}}))",
            aggiornamenti::store_nuova()
        ));
    }
}

pub(crate) fn aggiorna_menu(app: &AppHandle) {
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
        /* Windows: il menu è la finestrella dell'app (menu.rs); altrove quello del sistema */
        #[cfg(not(windows))]
        if let Ok(menu) = build_tray_menu(app) {
            let _ = tray.set_menu(Some(menu));
        }
    }
    menu::aggiorna(app);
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
    }
    if n > before {
        lampeggia(&app);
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
pub(crate) fn presenza_musica(app: &AppHandle, s: &media::StatoMusica) {
    if !preferenze::leggi(app).discord {
        return;
    }
    /* inizio e fine del brano: su Discord compare la barra di avanzamento */
    let ora = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs_f64())
        .unwrap_or(0.0);
    let tempi = (s.durata > 0.0).then(|| {
        let inizio = ora - s.avanzamento * s.durata;
        (inizio as i64, (inizio + s.durata) as i64)
    });
    if let Some(p) = app.try_state::<presenza::Presenza>() {
        let _ = p.0.lock().unwrap().send(presenza::Msg::Musica {
            titolo: s.titolo.clone(),
            artista: s.artista.clone(),
            copertina: s.copertina.clone(),
            suona: s.suona,
            tempi,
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
/// Schermo intero della finestra principale: `on` = true/false, oppure null per alternare (F11).
#[tauri::command]
fn schermo_intero(app: AppHandle, on: Option<bool>) {
    if let Some(w) = app.get_webview_window("main") {
        let ora = w.is_fullscreen().unwrap_or(false);
        let voglio = on.unwrap_or(!ora);
        if voglio != ora {
            let _ = w.set_fullscreen(voglio);
        }
    }
}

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

/// Tutto quello che serve al menu vicino all'orologio per disegnarsi.
#[tauri::command]
fn menu_stato(app: AppHandle) -> serde_json::Value {
    let pref = preferenze::leggi(&app);
    let m = media::stato();
    serde_json::json!({
        "nonLette": UNREAD.load(Ordering::Relaxed),
        "store": store::da_store(),
        "nuovaVersione": aggiornamenti::store_nuova(),
        "avvio": if store::da_store() { store::avvio_store_attivo() } else { app.autolaunch().is_enabled().unwrap_or(false) },
        "gruppi": GRUPPI.iter().map(|(id, label)| serde_json::json!({ "id": id, "label": label, "on": pref.gruppo(id) })).collect::<Vec<_>>(),
        "suoni": pref.suoni,
        "silenzio": pref.silenzio,
        "orari": SILENZIO.iter().map(|(l, _, _)| *l).collect::<Vec<_>>(),
        "discord": pref.discord,
        "musica": { "titolo": m.titolo, "artista": m.artista, "suona": m.suona, "copertina": m.copertina },
        "versione": app.package_info().version.to_string(),
    })
}

/// Un clic nel menu: interruttori e scelte restano col menu aperto, il resto lo chiude e fa la cosa.
#[tauri::command]
fn menu_azione(app: AppHandle, id: String) {
    let resta = id.starts_with("pref:") || id.starts_with("silenzio:") || id == "avvio" || id == "musica";
    if !resta {
        menu::chiudi(&app);
    }
    on_menu(&app, &id);
    if resta {
        menu::aggiorna(&app);
    }
}

#[tauri::command]
fn menu_misura(app: AppHandle, altezza: f64) {
    menu::misura(&app, altezza);
}

#[tauri::command]
fn menu_chiudi(app: AppHandle) {
    menu::chiudi(&app);
}

/// Dallo Store: c'è una versione nuova da installare?
#[tauri::command]
fn stato_aggiornamento() -> bool {
    aggiornamenti::store_nuova()
}

#[tauri::command]
fn apri_store(app: AppHandle) {
    aggiornamenti::apri_store(&app);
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

/// Menu del sistema (Mac e Linux; su Windows c'è la finestrella di menu.rs).
#[cfg_attr(windows, allow(dead_code))]
fn build_tray_menu(app: &AppHandle) -> tauri::Result<Menu<tauri::Wry>> {
    let n = UNREAD.load(Ordering::Relaxed);
    let pref: Preferenze = preferenze::leggi(app);
    let autostart_on = !store::da_store() && app.autolaunch().is_enabled().unwrap_or(false);

    let open = MenuItem::with_id(app, "apri", "Apri Vinili && Caffè", true, Some("Ctrl+Alt+V"))?;
    let musica = MenuItem::with_id(
        app,
        "musica",
        "Musica: play/pausa",
        true,
        Some("Ctrl+Alt+M"),
    )?;
    let giochi = MenuItem::with_id(app, "pag:/quiz/", "Giochi del giorno", true, None::<&str>)?;
    /* solo pagine aperte a tutti (niente pagine dello staff o fuori stagione) */
    let classifiche = MenuItem::with_id(app, "pag:/classifiche/", "Classifiche", true, None::<&str>)?;
    let profilo = MenuItem::with_id(app, "pag:/profilo/", "Il mio profilo", true, None::<&str>)?;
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
    let silenzio = Submenu::with_items(app, "Non disturbare (senza suoni)", true, &voci_o)?;

    /* un solo sottomenu per tutto quello che riguarda le notifiche */
    let sep_n = PredefinedMenuItem::separator(app)?;
    let mut voci: Vec<&dyn tauri::menu::IsMenuItem<tauri::Wry>> = scelte
        .iter()
        .map(|c| c as &dyn tauri::menu::IsMenuItem<tauri::Wry>)
        .collect();
    voci.push(&sep_n);
    voci.push(&suoni);
    voci.push(&silenzio);
    let sotto = Submenu::with_items(app, "Impostazioni notifiche", true, &voci)?;
    let lettore_v = MenuItem::with_id(app, "lettore", "Mini lettore", true, None::<&str>)?;

    let discord = CheckMenuItem::with_id(
        app,
        "pref:discord",
        "Mostra il tuo stato su Discord",
        true,
        pref.discord,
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
    let comuni: [&dyn tauri::menu::IsMenuItem<tauri::Wry>; 10] = [
        &open, &musica, &lettore_v, &s1, &giochi, &classifiche, &profilo, &notif, &s2, &sotto,
    ];
    let store_agg = MenuItem::with_id(
        app,
        "store_agg",
        "⬆ Nuova versione: aggiorna dallo Store",
        true,
        None::<&str>,
    )?;
    let s0 = PredefinedMenuItem::separator(app)?;
    let mut voci: Vec<&dyn tauri::menu::IsMenuItem<tauri::Wry>> = Vec::new();
    if aggiornamenti::store_nuova() {
        voci.push(&store_agg);
        voci.push(&s0);
    }
    voci.extend(comuni);
    voci.push(&discord);
    /* dallo Store: aggiornamenti dello Store, avvio con Windows da Impostazioni → App → Avvio */
    if !store::da_store() {
        voci.push(&auto);
    }
    voci.push(&s3);
    if !store::da_store() {
        voci.push(&aggiorna);
    }
    voci.push(&reload);
    voci.push(&quit);
    Menu::with_items(app, &voci)
}

fn on_menu(app: &AppHandle, id: &str) {
    match id {
        "apri" => show_main(app),
        "musica" => musica_play_pausa(app),
        "lettore" => lettore::apri(app),
        "avvio" => {
            if store::da_store() {
                /* dallo Store: avvio del pacchetto (in un altro thread: chiede a Windows e aspetta la risposta) */
                let a = app.clone();
                std::thread::spawn(move || {
                    store::avvio_store_cambia();
                    let b = a.clone();
                    let _ = a.run_on_main_thread(move || refresh_tray(&b));
                });
            } else {
                let al = app.autolaunch();
                let on = al.is_enabled().unwrap_or(false);
                let _ = if on { al.disable() } else { al.enable() };
                refresh_tray(app);
            }
        }
        /* dallo Store gli aggiornamenti li fa lo Store: si apre la pagina dell'app */
        "aggiorna" if store::da_store() => aggiornamenti::apri_store(app),
        "aggiorna" => aggiornamenti::controlla(app.clone(), true),
        "store_agg" => aggiornamenti::apri_store(app),
        "ricarica" => {
            if let Some(w) = main_window(app) {
                let _ = w.navigate(url::Url::parse(&format!("{SITE}/?app=desktop")).unwrap());
            }
        }
        "esci" => app.exit(0),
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

/// Prova TCP breve verso il sito: se risponde apriamo subito l'URL remoto (niente splash → hop).
fn sito_raggiungibile() -> bool {
    use std::net::{TcpStream, ToSocketAddrs};
    use std::time::Duration;
    let Ok(mut addrs) = ("www.viniliecaffe.it", 443).to_socket_addrs() else {
        return false;
    };
    let Some(addr) = addrs.next() else {
        return false;
    };
    TcpStream::connect_timeout(&addr, Duration::from_millis(450)).is_ok()
}

fn create_main_window(app: &AppHandle) -> tauri::Result<WebviewWindow> {
    let handle = app.clone();
    /* online → sito remoto subito; offline → splash locale con «Riprova» */
    let ultima = ultima_pagina(app);
    let url = if sito_raggiungibile() {
        let path = if ultima == "/" {
            "/?app=desktop".to_string()
        } else {
            format!("{ultima}{}", if ultima.contains('?') { "&app=desktop" } else { "?app=desktop" })
        };
        /* path già validato in ultima_pagina */
        WebviewUrl::External(format!("{SITE}{path}").parse().expect("url sito"))
    } else {
        let avvio = if ultima == "/" {
            "index.html".to_string()
        } else {
            format!("index.html?p={ultima}")
        };
        WebviewUrl::App(avvio.into())
    };
    let b = WebviewWindowBuilder::new(app, "main", url);
    #[cfg(windows)]
    let b = b.additional_browser_args(ARGOMENTI_WEBVIEW);
    b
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
            /* file creati dalla pagina (immagini del Rewind, esportazioni): sono download, restano qui
               e li salva l'app; prima finivano al browser, che non li apre, e non si scaricava niente */
            if u.scheme() == "blob" || u.scheme() == "data" {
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
            crash_precedente,
            schermo_intero,
            stato_aggiornamento,
            apri_store,
            menu_stato,
            menu_azione,
            menu_misura,
            menu_chiudi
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
            let icona = TrayIconBuilder::with_id(TRAY_ID)
                .icon(app.default_window_icon().cloned().expect("icona dell'app"))
                .tooltip("Vinili & Caffè")
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| on_menu(app, event.id.as_ref()))
                .on_tray_icon_event(|tray, event| match event {
                    TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } => {
                        menu::chiudi(tray.app_handle());
                        show_main(tray.app_handle());
                    }
                    /* Windows: tasto destro → il menu dell'app, nello stile del sito */
                    #[cfg(windows)]
                    TrayIconEvent::Click { button: MouseButton::Right, button_state: MouseButtonState::Up, position, .. } => {
                        menu::apri(tray.app_handle(), position.x, position.y);
                    }
                    _ => {}
                });
            #[cfg(not(windows))]
            let icona = icona.menu(&build_tray_menu(&handle)?);
            icona.build(app)?;

            /* il menu dell'icona pronto da subito: il primo tasto destro lo apre al volo */
            #[cfg(windows)]
            menu::prepara(&handle);
            /* dallo Store: avviso finché non installi la versione nuova */
            aggiornamenti::segui_store(handle.clone());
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
            /* il menu vicino all'orologio si chiude appena clicchi altrove */
            WindowEvent::Focused(false) if window.label() == menu::ETICHETTA => menu::perso_focus(window.app_handle()),
            _ => {}
        })
        .run(tauri::generate_context!())
        .expect("avvio di Vinili & Caffè");
}

async fn tokio_sleep(secs: u64) {
    tokio::time::sleep(std::time::Duration::from_secs(secs)).await;
}
