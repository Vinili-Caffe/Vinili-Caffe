//! Ultime notifiche mostrate dall'app (centro attività del menu vicino all'orologio).

use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use tauri::{AppHandle, Manager};

const MAX: usize = 20;

#[derive(Clone, Serialize, Deserialize)]
pub struct Voce {
    pub title: String,
    pub body: String,
    pub path: String,
    pub kind: String,
    pub at: i64,
}

fn percorso(app: &AppHandle) -> Option<PathBuf> {
    app.path()
        .app_config_dir()
        .ok()
        .map(|d| d.join("attivita.json"))
}

fn ora() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

pub fn carica(app: &AppHandle) -> Vec<Voce> {
    percorso(app)
        .and_then(|p| std::fs::read_to_string(p).ok())
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

fn salva(app: &AppHandle, voci: &[Voce]) {
    if let Some(path) = percorso(app) {
        if let Some(dir) = path.parent() {
            let _ = std::fs::create_dir_all(dir);
        }
        let _ = std::fs::write(path, serde_json::to_string_pretty(voci).unwrap_or_default());
    }
}

/// Aggiunge in cima (ring buffer delle ultime 20).
pub fn registra(app: &AppHandle, title: &str, body: &str, path: &str, kind: &str) {
    let mut voci = carica(app);
    voci.retain(|v| !(v.title == title && v.path == path && v.body == body));
    voci.insert(
        0,
        Voce {
            title: title.chars().take(120).collect(),
            body: body.chars().take(300).collect(),
            path: if path.starts_with('/') || path == "store:" {
                path.to_string()
            } else {
                "/notifications/".to_string()
            },
            kind: kind.chars().take(40).collect(),
            at: ora(),
        },
    );
    voci.truncate(MAX);
    salva(app, &voci);
}

pub fn svuota(app: &AppHandle) {
    salva(app, &[]);
}
