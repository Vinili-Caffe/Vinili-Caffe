//! Aggiornamenti automatici dell'app: controlla all'avvio (e dal menu) se c'è una versione nuova
//! pubblicata sul sito (/download/latest.json), la scarica, la installa e riavvia.

use tauri::AppHandle;
use tauri_plugin_updater::UpdaterExt;

use crate::notifiche;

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
