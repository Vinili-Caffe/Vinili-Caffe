// Pubblica il sito sulla VPS.
//   node scripts/pubblica-sito.mjs            → usa out/ già costruito
//   node scripts/pubblica-sito.mjs --build    → prima npm run build
// Copia out/ in una cartella nuova sul server, aggiorna le regole nginx (da sito-nginx.json),
// controlla che nginx le accetti e solo allora fa passare il sito alla versione nuova (in un colpo:
// chi sta navigando non vede mai un sito a metà). Tiene le ultime 3 versioni per tornare indietro.
import { execFileSync, spawn } from "node:child_process";
import { existsSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const SITO = fileURLToPath(new URL("..", import.meta.url));
const OUT = join(SITO, "out");
const HOST = process.env.VC_SITO_HOST || "vinili-standby";
const BASE = "/var/www/viniliecaffe-sito-versioni";
const LINK = "/var/www/viniliecaffe-sito";

const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { stdio: "inherit", cwd: SITO, ...opts });
const ssh = (script) => run("ssh", ["-o", "BatchMode=yes", HOST, script]);

if (process.argv.includes("--build")) {
  /* Stessi step di package.json "build", senza npm/shell (DEP0190 su Node 22+). */
  const nodeOpts = [process.env.NODE_OPTIONS, "--disable-warning=ExperimentalWarning"]
    .filter(Boolean)
    .join(" ")
    .trim();
  const env = { ...process.env, NODE_OPTIONS: nodeOpts };
  /* Node 22+: silenzia ExperimentalWarning localStorage durante il compile */
  run(process.execPath, ["node_modules/next/dist/bin/next", "build"], { env });
  run(process.execPath, [join(SITO, "..", "Scripts", "flatten-segments.mjs")], { env });
  run(process.execPath, [join(SITO, "..", "Scripts", "inject-discord-component-embeds.mjs")], { env });
}
if (!existsSync(join(OUT, "index.html"))) {
  console.error("Manca out/index.html: prima costruisci il sito (npm run build).");
  process.exit(1);
}

/* regole nginx generate da sito-nginx.json */
const tmp = mkdtempSync(join(tmpdir(), "vc-sito-"));
const regole = execFileSync("node", ["scripts/nginx-regole.mjs"], { cwd: SITO });
const mappe = execFileSync("node", ["scripts/nginx-regole.mjs", "--mappe"], { cwd: SITO });
writeFileSync(join(tmp, "vc-sito-regole.conf"), regole);
writeFileSync(join(tmp, "vc-sito-mappe.conf"), mappe);

const versione = new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14);
const dir = `${BASE}/${versione}`;
console.log(`Copio il sito sul server (${HOST}:${dir})…`);

/* out/ → tar → ssh → cartella nuova */
await new Promise((ok, ko) => {
  const tar = spawn("tar", ["-czf", "-", "-C", OUT, "."], { stdio: ["ignore", "pipe", "inherit"] });
  const up = spawn("ssh", ["-o", "BatchMode=yes", HOST, `mkdir -p ${dir} && tar -xzf - -C ${dir}`], {
    stdio: ["pipe", "inherit", "inherit"],
  });
  tar.stdout.pipe(up.stdin);
  up.on("exit", (c) => (c === 0 ? ok() : ko(new Error(`copia fallita (${c})`))));
  tar.on("exit", (c) => c !== 0 && ko(new Error(`tar fallito (${c})`)));
});

run("scp", ["-q", join(tmp, "vc-sito-regole.conf"), join(tmp, "vc-sito-mappe.conf"), `${HOST}:/tmp/`]);

ssh(
  [
    "set -e",
    /* regole nuove, con copia delle vecchie: se nginx non le accetta si rimettono quelle */
    "sudo cp -f /etc/nginx/snippets/vc-sito-regole.conf /tmp/vc-sito-regole.old 2>/dev/null || true",
    "sudo cp -f /etc/nginx/conf.d/vc-sito-mappe.conf /tmp/vc-sito-mappe.old 2>/dev/null || true",
    "sudo install -m 644 /tmp/vc-sito-regole.conf /etc/nginx/snippets/vc-sito-regole.conf",
    "sudo install -m 644 /tmp/vc-sito-mappe.conf /etc/nginx/conf.d/vc-sito-mappe.conf",
    "if ! sudo nginx -t -q; then",
    "  sudo cp -f /tmp/vc-sito-regole.old /etc/nginx/snippets/vc-sito-regole.conf 2>/dev/null || true",
    "  sudo cp -f /tmp/vc-sito-mappe.old /etc/nginx/conf.d/vc-sito-mappe.conf 2>/dev/null || true",
    `  rm -rf ${dir}; echo 'nginx non accetta le regole: sito lasciato com era'; exit 1`,
    "fi",
    /* passaggio alla versione nuova in un colpo */
    `ln -sfn ${dir} ${LINK}.nuovo && mv -Tf ${LINK}.nuovo ${LINK}`,
    "sudo systemctl reload nginx",
    `cd ${BASE} && ls -1d 2* | sort | head -n -3 | xargs -r rm -rf`,
    `echo "Sito pubblicato: versione ${versione}"`,
  ].join("\n"),
);
