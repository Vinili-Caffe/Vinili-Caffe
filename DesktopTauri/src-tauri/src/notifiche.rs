//! Notifiche di Windows. Su Windows si usano le notifiche native (toast) così il clic apre l'app
//! direttamente sulla pagina giusta; altrove il plugin di Tauri.

use tauri::AppHandle;

use crate::preferenze;

/// Mostra una notifica rispettando le preferenze (gruppo spento → niente; suoni sì/no).
pub fn mostra(app: &AppHandle, title: &str, body: &str, path: &str, kind: &str) {
    let pref = preferenze::leggi(app);
    let gruppo = preferenze::gruppo_da_tipo(kind);
    if !pref.gruppo(gruppo) {
        return;
    }
    let title: String = title.chars().take(120).collect();
    let body: String = body.chars().take(300).collect();

    #[cfg(windows)]
    {
        if mostra_windows(app, &title, &body, path, gruppo, pref.suoni).is_ok() {
            return;
        }
    }
    let _ = path;
    use tauri_plugin_notification::NotificationExt;
    let _ = app.notification().builder().title(title).body(body).show();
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
    let destinazione = if path.starts_with('/') {
        path.to_string()
    } else {
        "/notifications/".to_string()
    };
    let app2 = app.clone();
    let costruisci = |app_id: &str| {
        let app3 = app2.clone();
        let dest = destinazione.clone();
        Toast::new(app_id)
            .title(title)
            .text1(body)
            .sound(if suoni { Some(suono(gruppo)) } else { None })
            .on_activated(move |_azione| {
                let a = app3.clone();
                let d = dest.clone();
                let _ = app3.run_on_main_thread(move || crate::apri_pagina(&a, &d));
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
