//! «Avvia con Windows»: registro HKCU (installabile) + StartupTask (MSIX/Store).
//! Non fare mai `.join()` di RequestEnableAsync sul thread UI: blocca il consenso.

use std::path::PathBuf;

const RUN_SUBKEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";
const RUN_VALUE: &str = "ViniliECaffe";

fn exe_path() -> Option<PathBuf> {
    std::env::current_exe().ok()
}

fn comando_nascosta() -> Option<String> {
    let p = exe_path()?;
    Some(format!("\"{}\" --nascosta", p.display()))
}

#[cfg(windows)]
fn registro_attivo() -> bool {
    let Ok(hkcu) = winreg::RegKey::predef(winreg::enums::HKEY_CURRENT_USER).open_subkey(RUN_SUBKEY) else {
        return false;
    };
    hkcu.get_value::<String, _>(RUN_VALUE).is_ok()
}

#[cfg(windows)]
fn registro_imposta(on: bool) -> bool {
    let hkcu = winreg::RegKey::predef(winreg::enums::HKEY_CURRENT_USER);
    let Ok((key, _)) = hkcu.create_subkey(RUN_SUBKEY) else {
        return false;
    };
    if on {
        let Some(cmd) = comando_nascosta() else {
            return false;
        };
        key.set_value(RUN_VALUE, &cmd).is_ok()
    } else {
        let _ = key.delete_value(RUN_VALUE);
        true
    }
}

#[cfg(windows)]
fn store_task_attivo() -> bool {
    use windows::ApplicationModel::{StartupTask, StartupTaskState};
    let Ok(op) = StartupTask::GetAsync(&windows::core::HSTRING::from("AvvioViniliCaffe")) else {
        return false;
    };
    let Ok(t) = op.join() else {
        return false;
    };
    matches!(
        t.State(),
        Ok(StartupTaskState::Enabled) | Ok(StartupTaskState::EnabledByPolicy)
    )
}

/// Abilita/disabilita StartupTask. Da chiamare **fuori** dal thread UI (altrimenti il consenso si blocca).
#[cfg(windows)]
fn store_task_cambia(want_on: bool) -> bool {
    use windows::ApplicationModel::{StartupTask, StartupTaskState};
    let Ok(op) = StartupTask::GetAsync(&windows::core::HSTRING::from("AvvioViniliCaffe")) else {
        return false;
    };
    let Ok(t) = op.join() else {
        return false;
    };
    let state = t.State().unwrap_or(StartupTaskState::Disabled);
    if want_on {
        if matches!(state, StartupTaskState::Enabled | StartupTaskState::EnabledByPolicy) {
            return true;
        }
        t.RequestEnableAsync()
            .ok()
            .and_then(|o| o.join().ok())
            .map(|st| matches!(st, StartupTaskState::Enabled | StartupTaskState::EnabledByPolicy))
            .unwrap_or(false)
    } else {
        if matches!(state, StartupTaskState::Enabled) {
            let _ = t.Disable();
        }
        !matches!(
            t.State().unwrap_or(StartupTaskState::Disabled),
            StartupTaskState::Enabled | StartupTaskState::EnabledByPolicy
        )
    }
}

#[cfg(windows)]
fn apri_impostazioni_avvio() {
    let _ = std::process::Command::new("cmd")
        .args(["/C", "start", "", "ms-settings:startupapps"])
        .spawn();
}

/// Dopo un aggiornamento l'eseguibile può cambiare posto (es. da «Vinili & Caffè\vinili-e-caffe.exe» a
/// «Vinili\vinili.exe»): se «Avvia con Windows» era acceso, la chiave Run va riscritta col percorso nuovo,
/// altrimenti al prossimo avvio del PC non parte niente.
pub fn ripara_percorso() {
    #[cfg(windows)]
    {
        if crate::store::da_store() || !registro_attivo() {
            return;
        }
        let Some(cmd) = comando_nascosta() else {
            return;
        };
        let Ok(hkcu) = winreg::RegKey::predef(winreg::enums::HKEY_CURRENT_USER).open_subkey(RUN_SUBKEY) else {
            return;
        };
        let attuale: String = hkcu.get_value(RUN_VALUE).unwrap_or_default();
        if attuale != cmd {
            let _ = registro_imposta(true);
        }
    }
}

/// true se l'app riparte con Windows (task Store oppure chiave Run).
pub fn attivo() -> bool {
    #[cfg(windows)]
    {
        if crate::store::da_store() && store_task_attivo() {
            return true;
        }
        registro_attivo()
    }
    #[cfg(not(windows))]
    {
        false
    }
}

/// Inverte lo stato. Su Store prova il StartupTask in questo thread (non UI), poi il registro.
/// Se si voleva accendere e resta spento, apre Impostazioni → App → Avvio.
pub fn cambia() -> bool {
    #[cfg(windows)]
    {
        let want_on = !attivo();
        if crate::store::da_store() {
            let _ = store_task_cambia(want_on);
        }
        let _ = registro_imposta(want_on);
        let on = attivo();
        if want_on && !on {
            apri_impostazioni_avvio();
        }
        on
    }
    #[cfg(not(windows))]
    {
        false
    }
}
