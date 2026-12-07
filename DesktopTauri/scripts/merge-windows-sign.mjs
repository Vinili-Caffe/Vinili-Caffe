#!/usr/bin/env node
/**
 * Se ci sono le variabili Azure Trusted Signing (o VC_WINDOWS_SIGN_COMMAND),
 * scrive src-tauri/tauri.windows-sign.json da fondere in build:
 *   npx tauri build --config src-tauri/tauri.windows-sign.json
 *
 * Env supportate:
 *   VC_WINDOWS_SIGN_COMMAND  → comando completo (%1 = file da firmare)
 *   oppure:
 *   AZURE_TRUSTED_SIGNING_ENDPOINT / ACCOUNT / CERTIFICATE_PROFILE
 *   → trusted-signing-cli -e … -a … -c … %1
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, "..", "src-tauri", "tauri.windows-sign.json");

const cmd = String(process.env.VC_WINDOWS_SIGN_COMMAND || "").trim();
const endpoint = String(process.env.AZURE_TRUSTED_SIGNING_ENDPOINT || "").trim();
const account = String(process.env.AZURE_TRUSTED_SIGNING_ACCOUNT || "").trim();
const profile = String(process.env.AZURE_TRUSTED_SIGNING_CERTIFICATE_PROFILE || "").trim();

let signCommand = cmd;
if (!signCommand && endpoint && account && profile) {
  signCommand = `trusted-signing-cli -e ${endpoint} -a ${account} -c ${profile} %1`;
}

if (!signCommand) {
  if (fs.existsSync(OUT)) fs.unlinkSync(OUT);
  console.log("Nessuna firma Windows configurata (env mancanti): build non firmata.");
  process.exit(0);
}

const conf = {
  bundle: {
    windows: {
      signCommand,
    },
  },
};
fs.writeFileSync(OUT, JSON.stringify(conf, null, 2) + "\n");
console.log("Scritto tauri.windows-sign.json con signCommand.");
