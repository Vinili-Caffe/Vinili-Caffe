#!/usr/bin/env node
import { firefox } from "playwright";

const browser = await firefox.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto("https://www.viniliecaffe.it/it/", { waitUntil: "load", timeout: 90_000 });
await page.waitForFunction(() => document.documentElement.classList.contains("vc-boot-ready"), { timeout: 45_000 }).catch(() => null);
await page.waitForTimeout(3500);
const info = await page.evaluate(() => {
  const anims = document.getAnimations?.() || [];
  const rows = anims.slice(0, 80).map((a) => {
    const effect = a.effect;
    let sel = "?";
    try {
      const t = /** @type {any} */ (effect)?.target;
      sel = t?.id ? `#${t.id}` : t?.className?.toString?.()?.slice(0, 80) || t?.tagName || "?";
    } catch {}
    let name = "";
    try {
      name = /** @type {any} */ (effect)?.animationName || a.animationName || "";
    } catch {}
    return {
      name: String(name || a.constructor?.name || ""),
      playState: a.playState,
      sel: String(sel).slice(0, 100),
    };
  });
  const byName = {};
  for (const r of rows) byName[r.name || "(none)"] = (byName[r.name || "(none)"] || 0) + 1;
  return {
    total: anims.length,
    byName,
    sample: rows.slice(0, 25),
    dataset: { ...document.documentElement.dataset },
    xmasFlake: document.querySelectorAll(".vc-xmas-flake").length,
    twinkle: document.querySelectorAll(".vc-xmas-twinkle").length,
    motionSpans: document.querySelectorAll("[style*='transform']").length,
  };
});
console.log(JSON.stringify(info, null, 2));
await browser.close();
