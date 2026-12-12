/** URL pubblici dell'app desktop (pagina /app/ + JSON-LD). */

/** File pubblicati con DesktopTauri/scripts/pubblica-download.mjs. */
export const DESKTOP_WIN_URL = "/download/Vinili-Setup.exe";

/** Microsoft Store: su Windows è la scelta principale (firma Microsoft). */
export const DESKTOP_STORE_LIVE = true;
export const DESKTOP_STORE_URL = "https://apps.microsoft.com/detail/9PL71VFFNXRW?mode=direct";

/** Mac e Linux: release GitHub «latest» a ogni tag app-v…. */
const RELEASE = "https://github.com/Vinili-Caffe/Vinili/releases/latest/download";
/* Nomi dell'ultima release pubblicata (0.5.6). Quando esce la 0.6.1 su GitHub (tag app-v0.6.1)
   si passa a "Vinili-Mac-Apple.dmg", "Vinili-Mac-Intel.dmg", "Vinili-Linux.deb", "Vinili-Linux.AppImage". */
export const DESKTOP_MAC_APPLE_URL = `${RELEASE}/Vinili-e-Caffe-Mac-Apple.dmg`;
export const DESKTOP_MAC_INTEL_URL = `${RELEASE}/Vinili-e-Caffe-Mac-Intel.dmg`;
export const DESKTOP_LINUX_DEB_URL = `${RELEASE}/Vinili-e-Caffe-Linux.deb`;
export const DESKTOP_LINUX_APPIMAGE_URL = `${RELEASE}/Vinili-e-Caffe-Linux.AppImage`;
