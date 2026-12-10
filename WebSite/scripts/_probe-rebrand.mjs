import { chromium } from "playwright";
import path from "node:path";
import { fileURLToPath } from "node:url";
import fs from "node:fs";

const out = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../scratchpad/logo-vinili/probe");
fs.mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, colorScheme: "dark" });
await page.addInitScript(() => { try { localStorage.setItem("vc-theme","dark"); document.documentElement.setAttribute("data-vc-theme","dark"); document.documentElement.setAttribute("data-theme","dark"); } catch(e){} });

for (const [name, url] of [
  ["home", "http://127.0.0.1:3010/"],
  ["chi-siamo", "http://127.0.0.1:3010/chi-siamo/"],
  ["rewind", "http://127.0.0.1:3010/rewind/"],
]) {
  try {
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60000 });
    await page.waitForTimeout(2500);
    const title = await page.title();
    const brand = await page.locator("header").innerText().catch(() => "");
    const css = await page.evaluate(() => {
      const s = getComputedStyle(document.documentElement);
      return {
        espresso: s.getPropertyValue("--color-espresso").trim(),
        caramel: s.getPropertyValue("--color-caramel").trim(),
        ember: s.getPropertyValue("--color-ember").trim(),
        crema: s.getPropertyValue("--color-crema").trim(),
      };
    });
    await page.screenshot({ path: path.join(out, `${name}.png`), fullPage: false });
    console.log(name, { title, brand: brand.slice(0, 120), css });
  } catch (e) {
    console.error(name, e.message);
  }
}
await browser.close();
console.log("ok", out);
