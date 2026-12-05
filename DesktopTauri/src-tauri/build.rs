fn main() {
    // i comandi dell'app diventano permessi (allow-set-unread, allow-notify, allow-open-external)
    // da concedere al sito in capabilities/default.json
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&[
            "set_unread",
            "notify",
            "open_external",
            "set_activity",
            "media_state",
            "media_stato",
            "media_toggle",
            "apri_app",
            "apri_lettore",
            "lettore_chiudi",
            "media_volume",
            "crash_precedente",
            "schermo_intero",
            "stato_aggiornamento",
            "apri_store",
            "menu_stato",
            "menu_azione",
            "menu_misura",
            "menu_chiudi",
        ]),
    ))
    .expect("build di Tauri");
}
