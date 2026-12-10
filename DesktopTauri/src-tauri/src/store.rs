//! Versione installata dal Microsoft Store (pacchetto MSIX).
//! Lì gli aggiornamenti li fa lo Store, l'avvio con Windows si sceglie da Impostazioni → App → Avvio,
//! i link viniliecaffe:// li registra il pacchetto e le notifiche usano l'identità del pacchetto.
//! L'eseguibile è lo stesso dell'installabile del sito: se ne accorge da solo.

use std::sync::OnceLock;

static FAMIGLIA: OnceLock<Option<String>> = OnceLock::new();

#[cfg(windows)]
fn leggi_famiglia() -> Option<String> {
    use windows::core::PWSTR;
    use windows::Win32::Foundation::{ERROR_INSUFFICIENT_BUFFER, ERROR_SUCCESS};
    use windows::Win32::Storage::Packaging::Appx::GetCurrentPackageFamilyName;
    unsafe {
        let mut len: u32 = 0;
        /* senza pacchetto risponde APPMODEL_ERROR_NO_PACKAGE */
        if GetCurrentPackageFamilyName(&mut len, None) != ERROR_INSUFFICIENT_BUFFER || len == 0 {
            return None;
        }
        let mut buf = vec![0u16; len as usize];
        if GetCurrentPackageFamilyName(&mut len, Some(PWSTR(buf.as_mut_ptr()))) != ERROR_SUCCESS {
            return None;
        }
        let fine = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
        Some(String::from_utf16_lossy(&buf[..fine]))
    }
}

#[cfg(not(windows))]
fn leggi_famiglia() -> Option<String> {
    None
}

fn famiglia() -> Option<&'static str> {
    FAMIGLIA.get_or_init(leggi_famiglia).as_deref()
}

/// true se l'app è stata installata dal Microsoft Store.
pub fn da_store() -> bool {
    famiglia().is_some()
}

/// Pagina dell'app nel Microsoft Store (lì si aggiorna).
pub const LINK_STORE: &str = "ms-windows-store://pdp/?productid=9PL71VFFNXRW";

/// Dallo Store: c'è una versione nuova pubblicata e non ancora installata?
/// None se non si riesce a chiederlo (niente rete, Store non disponibile): meglio non dire niente.
#[cfg(windows)]
pub fn aggiornamento_store() -> Option<bool> {
    use windows::Services::Store::StoreContext;
    if !da_store() {
        return Some(false);
    }
    let ctx = StoreContext::GetDefault().ok()?;
    let lista = ctx.GetAppAndOptionalStorePackageUpdatesAsync().ok()?.join().ok()?;
    Some(lista.Size().ok()? > 0)
}

#[cfg(not(windows))]
pub fn aggiornamento_store() -> Option<bool> {
    Some(false)
}

/// ID dell'app per le notifiche di Windows quando viene dallo Store («famiglia!App», come nel manifest).
pub fn id_notifiche() -> Option<String> {
    famiglia().map(|f| format!("{f}!App"))
}
