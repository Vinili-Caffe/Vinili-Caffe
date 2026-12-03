//! Preferenze dell'app (scelte dal menu dell'icona vicino all'orologio), salvate in preferenze.json.

use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::{AppHandle, Manager};

/// Gruppi di notifiche che si possono accendere o spegnere uno per uno.
pub const GRUPPI: [(&str, &str); 5] = [
    ("ticket", "Ticket"),
    ("menzioni", "Menzioni e risposte"),
    ("voti", "Voti e premi"),
    ("eventi", "Eventi e serate"),
    ("altro", "Altre notifiche"),
];

#[derive(Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct Preferenze {
    pub ticket: bool,
    pub menzioni: bool,
    pub voti: bool,
    pub eventi: bool,
    pub altro: bool,
    pub suoni: bool,
    pub discord: bool,
    /// Orario silenzioso (notifiche senza suono): indice di SILENZIO, 0 = spento.
    pub silenzio: u8,
}

/// Orari silenziosi tra cui scegliere: (etichetta, ora d'inizio, ora di fine).
pub const SILENZIO: [(&str, u8, u8); 4] = [
    ("Spento", 0, 0),
    ("Dalle 22 alle 7", 22, 7),
    ("Dalle 23 alle 8", 23, 8),
    ("Da mezzanotte alle 9", 0, 9),
];

impl Default for Preferenze {
    fn default() -> Self {
        Self {
            ticket: true,
            menzioni: true,
            voti: true,
            eventi: true,
            altro: true,
            suoni: true,
            discord: true,
            silenzio: 0,
        }
    }
}

impl Preferenze {
    /// Adesso siamo nell'orario silenzioso scelto?
    pub fn in_silenzio(&self) -> bool {
        let Some(&(_, da, a)) = SILENZIO.get(self.silenzio as usize) else {
            return false;
        };
        if self.silenzio == 0 {
            return false;
        }
        let ora = ora_locale();
        if da <= a {
            ora >= da && ora < a
        } else {
            ora >= da || ora < a
        }
    }
    pub fn gruppo(&self, id: &str) -> bool {
        match id {
            "ticket" => self.ticket,
            "menzioni" => self.menzioni,
            "voti" => self.voti,
            "eventi" => self.eventi,
            _ => self.altro,
        }
    }
    pub fn inverti(&mut self, id: &str) {
        match id {
            "ticket" => self.ticket = !self.ticket,
            "menzioni" => self.menzioni = !self.menzioni,
            "voti" => self.voti = !self.voti,
            "eventi" => self.eventi = !self.eventi,
            "altro" => self.altro = !self.altro,
            "suoni" => self.suoni = !self.suoni,
            "discord" => self.discord = !self.discord,
            _ => {}
        }
    }
}

pub struct StatoPreferenze(pub Mutex<Preferenze>);

/// Ora del computer (0–23).
fn ora_locale() -> u8 {
    #[cfg(windows)]
    {
        let t = unsafe { windows::Win32::System::SystemInformation::GetLocalTime() };
        t.wHour as u8
    }
    #[cfg(not(windows))]
    {
        /* fuori da Windows: ora UTC (basta per non suonare di notte più o meno) */
        let s = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0);
        ((s / 3600) % 24) as u8
    }
}

fn percorso(app: &AppHandle) -> Option<PathBuf> {
    app.path()
        .app_config_dir()
        .ok()
        .map(|d| d.join("preferenze.json"))
}

pub fn carica(app: &AppHandle) -> Preferenze {
    percorso(app)
        .and_then(|p| std::fs::read_to_string(p).ok())
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

pub fn salva(app: &AppHandle, p: &Preferenze) {
    if let Some(path) = percorso(app) {
        if let Some(dir) = path.parent() {
            let _ = std::fs::create_dir_all(dir);
        }
        let _ = std::fs::write(path, serde_json::to_string_pretty(p).unwrap_or_default());
    }
}

pub fn leggi(app: &AppHandle) -> Preferenze {
    app.try_state::<StatoPreferenze>()
        .map(|s| s.0.lock().unwrap().clone())
        .unwrap_or_default()
}

/// Gruppo di una notifica del sito, dal suo tipo (kind).
pub fn gruppo_da_tipo(kind: &str) -> &'static str {
    let k = kind.to_lowercase();
    if k.contains("ticket") || k.contains("appell") || k.contains("candidatur") {
        "ticket"
    } else if k.contains("mention")
        || k.contains("menzion")
        || k.contains("reply")
        || k.contains("rispost")
        || k.contains("ping")
        || k.contains("comment")
    {
        "menzioni"
    } else if k.contains("vote")
        || k.contains("voto")
        || k.contains("reward")
        || k.contains("premi")
        || k.contains("level")
        || k.contains("livell")
    {
        "voti"
    } else if k.contains("event")
        || k.contains("serata")
        || k.contains("film")
        || k.contains("giveaway")
        || k.contains("starwars")
    {
        "eventi"
    } else {
        "altro"
    }
}
