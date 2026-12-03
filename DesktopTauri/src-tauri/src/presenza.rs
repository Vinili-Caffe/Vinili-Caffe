//! Rich Presence su Discord: sul profilo compare cosa stai guardando nell'app
//! («Su Vinili & Caffè — Rewind»). Gira su un thread suo; se Discord è chiuso riprova più tardi.

use std::sync::mpsc::{channel, Receiver, Sender};
use std::sync::Mutex;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use discord_rich_presence::{activity, DiscordIpc, DiscordIpcClient};

/// Applicazione Discord di Vinili & Caffè (la stessa dell'attività PreMiD).
const CLIENT_ID: &str = "1329118940110127204";
const SITE: &str = "https://www.viniliecaffe.it";

pub enum Msg {
    Pagina { titolo: String, percorso: String },
    /// musica del sito: titolo del brano e se sta suonando
    Musica { titolo: String, suona: bool },
    Spegni,
}

pub struct Presenza(pub Mutex<Sender<Msg>>);

/// Dal titolo della pagina («Rewind ǀ Vinili & Caffè») tiene il pezzo che non è il marchio.
fn nome_pagina(titolo: &str) -> String {
    let parti: Vec<&str> = titolo
        .split(['ǀ', '|', '·'])
        .map(|p| p.trim())
        .filter(|p| !p.is_empty())
        .collect();
    if parti.len() < 2 {
        return "Home".to_string();
    }
    parti
        .into_iter()
        .find(|p| !p.starts_with("Vinili & Caffè"))
        .map(|p| p.chars().take(100).collect())
        .unwrap_or_else(|| "Home".to_string())
}

pub fn avvia() -> Presenza {
    let (tx, rx) = channel::<Msg>();
    std::thread::spawn(move || ciclo(rx));
    Presenza(Mutex::new(tx))
}

fn ciclo(rx: Receiver<Msg>) {
    let inizio = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
    let mut client: Option<DiscordIpcClient> = None;
    let mut ultimo_tentativo: Option<Instant> = None;
    let mut ultima: Option<(String, String)> = None;
    let mut in_ascolto: Option<String> = None;
    loop {
        let msg = match rx.recv_timeout(Duration::from_secs(30)) {
            Ok(m) => Some(m),
            Err(std::sync::mpsc::RecvTimeoutError::Timeout) => None,
            Err(_) => return,
        };
        match msg {
            Some(Msg::Spegni) => {
                if let Some(mut c) = client.take() {
                    let _ = c.clear_activity();
                    let _ = c.close();
                }
                ultima = None;
                continue;
            }
            Some(Msg::Pagina { titolo, percorso }) => ultima = Some((titolo, percorso)),
            Some(Msg::Musica { titolo, suona }) => {
                in_ascolto = if suona && !titolo.trim().is_empty() { Some(titolo) } else { None };
                if ultima.is_none() {
                    ultima = Some((String::new(), "/".to_string()));
                }
            }
            None => {}
        }
        let Some((titolo, percorso)) = ultima.clone() else {
            continue;
        };

        /* connessione a Discord (aperto sul PC); se non c'è si riprova al massimo ogni 30 secondi */
        if client.is_none() {
            if ultimo_tentativo
                .map(|t| t.elapsed() < Duration::from_secs(30))
                .unwrap_or(false)
            {
                continue;
            }
            ultimo_tentativo = Some(Instant::now());
            let mut c = match DiscordIpcClient::new(CLIENT_ID) {
                Ok(c) => c,
                Err(_) => continue,
            };
            if c.connect().is_err() {
                continue;
            }
            client = Some(c);
        }

        let pagina = nome_pagina(&titolo);
        let link = format!(
            "{SITE}{}",
            if percorso.starts_with('/') {
                percorso.as_str()
            } else {
                "/"
            }
        );
        /* se la musica suona: «🎵 Ascolta: …» e sotto la pagina */
        let dettagli = match &in_ascolto {
            Some(t) => format!("🎵 Ascolta: {}", t.chars().take(110).collect::<String>()),
            None => "Su Vinili & Caffè".to_string(),
        };
        let stato = if in_ascolto.is_some() { format!("Su Vinili & Caffè · {pagina}") } else { pagina.clone() };
        let attivita = activity::Activity::new()
            .details(&dettagli)
            .state(&stato)
            .timestamps(activity::Timestamps::new().start(inizio))
            .assets(
                activity::Assets::new()
                    .large_image("https://www.viniliecaffe.it/pwa-icon-512.png")
                    .large_text("Vinili & Caffè"),
            )
            .buttons(vec![activity::Button::new("Apri la pagina", &link)]);
        let ok = client
            .as_mut()
            .map(|c| c.set_activity(attivita).is_ok())
            .unwrap_or(false);
        if !ok {
            /* Discord chiuso nel frattempo: si riconnette al prossimo giro */
            client = None;
        }
    }
}
