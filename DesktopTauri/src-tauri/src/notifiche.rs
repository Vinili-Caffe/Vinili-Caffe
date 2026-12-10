//! Notifiche di Windows. Su Windows si usano le notifiche native (toast) così il clic apre l'app
//! direttamente sulla pagina giusta; altrove il plugin di Tauri.

use tauri::AppHandle;

use crate::preferenze;

/// Mostra una notifica rispettando le preferenze (gruppo spento → niente; suoni sì/no; orario silenzioso).
/// Con `id` (notifica del sito) ha anche il tasto «Segna come letta».
/// «Non disturbare» di Windows le trattiene da solo: niente da fare qui.
pub fn mostra(app: &AppHandle, title: &str, body: &str, path: &str, kind: &str, id: &str) {
    let pref = preferenze::leggi(app);
    let gruppo = preferenze::gruppo_da_tipo(kind);
    if !pref.gruppo(gruppo) {
        return;
    }
    let title: String = title.chars().take(120).collect();
    let body: String = body.chars().take(300).collect();
    crate::attivita::registra(app, &title, &body, path, kind);

    /* modalità gioco: gioco a schermo intero, presentazione o «occupato» → niente finestrella né suono
       (la notifica resta nella campanella del sito e la ritrovi dopo) */
    if utente_occupato() {
        return;
    }
    crate::lampeggia(app);

    #[cfg(windows)]
    {
        let suoni = pref.suoni && !pref.in_silenzio();
        if mostra_windows(app, &title, &body, path, gruppo, suoni, id).is_ok() {
            return;
        }
    }
    let _ = (path, id);
    use tauri_plugin_notification::NotificationExt;
    let _ = app.notification().builder().title(title).body(body).show();
}

/// «Tra un'ora»: la notifica torna dopo un'ora (se stai giocando o presentando, appena finisci).
#[cfg(windows)]
fn rimanda(app: AppHandle, (title, body, path, gruppo, id): (String, String, String, String, String)) {
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_secs(60 * 60));
        for _ in 0..12 {
            if !utente_occupato() {
                break;
            }
            std::thread::sleep(std::time::Duration::from_secs(5 * 60));
        }
        let pref = preferenze::leggi(&app);
        let suoni = pref.suoni && !pref.in_silenzio();
        let a = app.clone();
        let _ = app.run_on_main_thread(move || {
            let _ = mostra_windows(&a, &title, &body, &path, &gruppo, suoni, &id);
        });
    });
}

/// Gioco a schermo intero, presentazione o app «occupata» (lo dice Windows).
fn utente_occupato() -> bool {
    #[cfg(windows)]
    {
        use windows::Win32::UI::Shell::{SHQueryUserNotificationState, QUNS_BUSY, QUNS_PRESENTATION_MODE, QUNS_RUNNING_D3D_FULL_SCREEN};
        if let Ok(s) = unsafe { SHQueryUserNotificationState() } {
            return s == QUNS_BUSY || s == QUNS_RUNNING_D3D_FULL_SCREEN || s == QUNS_PRESENTATION_MODE;
        }
    }
    false
}

#[cfg(windows)]
fn suono(gruppo: &str) -> tauri_winrt_notification::Sound {
    use tauri_winrt_notification::Sound;
    match gruppo {
        "ticket" => Sound::Reminder,
        "menzioni" => Sound::IM,
        "voti" => Sound::SMS,
        "eventi" => Sound::Reminder,
        _ => Sound::Default,
    }
}

#[cfg(windows)]
fn mostra_windows(
    app: &AppHandle,
    title: &str,
    body: &str,
    path: &str,
    gruppo: &str,
    suoni: bool,
    id_notifica: &str,
) -> Result<(), ()> {
    use std::sync::Mutex;
    use tauri::Manager;
    use tauri_winrt_notification::Toast;

    /* le notifiche vanno tenute in vita, se no il clic non arriva più all'app.
    Si tengono soltanto (non si usano da altri thread): gli oggetti WinRT delle notifiche sono «agili». */
    struct Tenuta(#[allow(dead_code)] Toast);
    unsafe impl Send for Tenuta {}
    unsafe impl Sync for Tenuta {}
    struct Vive(Mutex<Vec<Tenuta>>);
    if app.try_state::<Vive>().is_none() {
        app.manage(Vive(Mutex::new(Vec::new())));
    }

    /* dallo Store: l'ID del pacchetto; installabile del sito: l'identificativo dell'app */
    let id = crate::store::id_notifiche().unwrap_or_else(|| app.config().identifier.clone());
    let destinazione = if path.starts_with('/') || path == "store:" {
        path.to_string()
    } else {
        "/notifications/".to_string()
    };
    let app2 = app.clone();
    let nid: String = id_notifica
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .take(80)
        .collect();
    /* per «Tra un'ora»: la stessa notifica, ripresentata più tardi */
    let copia = (title.to_string(), body.to_string(), path.to_string(), gruppo.to_string(), id_notifica.to_string());
    let costruisci = |app_id: &str| {
        let app3 = app2.clone();
        let dest = destinazione.clone();
        let copia = copia.clone();
        let mut t = Toast::new(app_id)
            .title(title)
            .text1(body)
            .sound(if suoni { Some(suono(gruppo)) } else { None })
            .add_button("Apri", "apri");
        if !nid.is_empty() {
            t = t.add_button("Segna come letta", &format!("letta:{nid}"));
        }
        /* gli avvisi di aggiornamento si ripresentano già da soli */
        if path != "store:" {
            t = t.add_button("Tra un'ora", "dopo");
        }
        t.on_activated(move |azione| {
            let a = app3.clone();
            let d = dest.clone();
            if azione.as_deref() == Some("dopo") {
                rimanda(app3.clone(), copia.clone());
                return Ok(());
            }
            match azione
                .as_deref()
                .and_then(|x| x.strip_prefix("letta:"))
                .map(str::to_string)
            {
                Some(letta) => {
                    let _ = app3.run_on_main_thread(move || crate::segna_letta(&a, &letta));
                }
                None => {
                    let _ = app3.run_on_main_thread(move || crate::apri_pagina(&a, &d));
                }
            }
            Ok(())
        })
    };
    /* app installata: notifica col suo nome; versione di prova non installata: ID di PowerShell */
    let t = costruisci(&id);
    let t = if t.show().is_ok() {
        t
    } else {
        let t2 = costruisci(Toast::POWERSHELL_APP_ID);
        t2.show().map_err(|_| ())?;
        t2
    };
    if let Some(v) = app.try_state::<Vive>() {
        let mut l = v.0.lock().unwrap();
        l.push(Tenuta(t));
        let n = l.len();
        if n > 25 {
            l.drain(0..n - 25);
        }
    }
    Ok(())
}
