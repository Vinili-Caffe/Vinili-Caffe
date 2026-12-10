import { chromium } from "playwright";
import path from "node:path";
import { fileURLToPath } from "node:url";

const out = path.join(
  process.env.TEMP || process.env.TMP || "C:/Users/corva/AppData/Local/Temp",
  "claude/s/412974314936/scratchpad/logo/out",
);

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
page.on("console", (m) => console.log("PAGE:", m.text()));
page.on("pageerror", (e) => console.error("ERR:", e.message));

await page.goto("http://127.0.0.1:4789/logo.html", { waitUntil: "networkidle" });
await page.waitForFunction(() => document.fonts.check("100px GV"));
await page.waitForTimeout(500);
const saved = await page.evaluate(async () => window.saveAll());
console.log("saved:", saved);
await page.screenshot({ path: path.join(out, "anteprima.png"), fullPage: true });
await browser.close();
console.log("ok", out);
