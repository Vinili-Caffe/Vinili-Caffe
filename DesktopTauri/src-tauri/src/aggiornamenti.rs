//! Aggiornamenti automatici dell'app: controlla all'avvio (e dal menu) se c'è una versione nuova
//! pubblicata sul sito (/download/latest.json), la scarica, la installa e riavvia.

use std::sync::atomic::{AtomicBool, Ordering};

use tauri::AppHandle;
use tauri_plugin_updater::UpdaterExt;

use crate::notifiche;

/// Dallo Store c'è una versione nuova non ancora installata.
static STORE_NUOVA: AtomicBool = AtomicBool::new(false);

pub fn store_nuova() -> bool {
    STORE_NUOVA.load(Ordering::Relaxed)
}

/// Dallo Store: controlla subito e poi ogni 3 ore. Finché non aggiorni: voce in cima al menu
/// vicino all'orologio, avviso fisso nel sito e una notifica di Windows a ogni controllo.
pub fn segui_store(app: AppHandle) {
    if !crate::store::da_store() {
        return;
    }
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_secs(15));
        loop {
            /* lo Store risponde in modo bloccante: qui, fuori dal giro della finestra */
            if let Some(nuova) = crate::store::aggiornamento_store() {
                let prima = STORE_NUOVA.swap(nuova, Ordering::Relaxed);
                if nuova {
                    notifiche::mostra(
                        &app,
                        "C'è una nuova versione di Vinili & Caffè",
                        "Aggiornala dal Microsoft Store: ci vuole un attimo. Clicca qui.",
                        "store:",
                        "aggiornamento-store",
                        "",
                    );
                }
                if nuova != prima {
                    let a = app.clone();
                    let _ = app.run_on_main_thread(move || {
                        crate::avvisa_sito_aggiornamento(&a);
                        crate::aggiorna_menu(&a);
                    });
                }
            }
            std::thread::sleep(std::time::Duration::from_secs(3 * 60 * 60));
        }
    });
}

/// Apre l'app nel Microsoft Store, dove c'è il tasto «Aggiorna».
pub fn apri_store(app: &AppHandle) {
    use tauri_plugin_opener::OpenerExt;
    let _ = app.opener().open_url(crate::store::LINK_STORE, None::<&str>);
}

/// `a_mano`: chiesto dal menu → avvisa anche quando è già tutto aggiornato.
pub fn controlla(app: AppHandle, a_mano: bool) {
    /* dallo Store gli aggiornamenti li fa lo Store */
    if crate::store::da_store() {
        return;
    }
    /* Linux: si aggiorna da sola solo la versione AppImage (il pacchetto .deb si riscarica dal sito) */
    #[cfg(target_os = "linux")]
    if std::env::var_os("APPIMAGE").is_none() {
        return;
    }
    tauri::async_runtime::spawn(async move {
        let updater = match app.updater() {
            Ok(u) => u,
            Err(_) => return,
        };
        match updater.check().await {
            Ok(Some(update)) => {
                notifiche::mostra(
                    &app,
                    "Vinili & Caffè si sta aggiornando",
                    &format!(
                        "Arriva la versione {}: l'app si riapre da sola tra poco.",
                        update.version
                    ),
                    "/",
                    "aggiornamento",
                    "",
                );
                if update.download_and_install(|_, _| {}, || {}).await.is_ok() {
                    app.restart();
                } else if a_mano {
                    notifiche::mostra(
                        &app,
                        "Aggiornamento non riuscito",
                        "Riprova più tardi dal menu dell'icona vicino all'orologio.",
                        "/",
                        "aggiornamento",
                        "",
                    );
                }
            }
            Ok(None) => {
                if a_mano {
                    notifiche::mostra(
                        &app,
                        "Vinili & Caffè è aggiornata",
                        &format!(
                            "Hai già l'ultima versione ({}).",
                            app.package_info().version
                        ),
                        "/",
                        "aggiornamento",
                        "",
                    );
                }
            }
            Err(_) => {
                if a_mano {
                    notifiche::mostra(
                        &app,
                        "Controllo non riuscito",
                        "Non riesco a controllare gli aggiornamenti: verifica la connessione.",
                        "/",
                        "aggiornamento",
                        "",
                    );
                }
            }
        }
    });
}
