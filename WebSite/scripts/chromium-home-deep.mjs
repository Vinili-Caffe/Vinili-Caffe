#!/usr/bin/env node
import { chromium } from "playwright";

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on("console", (m) => {
  if (m.type() === "error") console.error("CON:", m.text().slice(0, 200));
});
await page.goto("https://www.viniliecaffe.it/it/", { waitUntil: "load", timeout: 90_000 });
await page.waitForFunction(() => document.documentElement.classList.contains("vc-boot-ready"), { timeout: 60_000 });
/* dismiss overlays */
await page.evaluate(() => {
  for (const b of document.querySelectorAll("button")) {
    const t = (b.textContent || "").toLowerCase();
    if (/accett|accept|ho capito|entra|continua|chiudi|ok,/.test(t)) b.click();
  }
});
await page.waitForTimeout(4000);

const deep = await page.evaluate(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const sample = async (ms) => {
    const d = [];
    let last = performance.now();
    const end = last + ms;
    await new Promise((res) => {
      const tick = (now) => {
        d.push(now - last);
        last = now;
        if (now < end) requestAnimationFrame(tick);
        else res(null);
      };
      requestAnimationFrame(tick);
    });
    const avg = d.reduce((a, b) => a + b, 0) / Math.max(1, d.length);
    return { frames: d.length, fps: Math.round((1000 / avg) * 10) / 10, p95: [...d].sort((a, b) => a - b)[Math.floor(d.length * 0.95)] };
  };

  const before = await sample(2500);
  /* stop hero vinyl if any */
  document.querySelectorAll("audio,video").forEach((m) => {
    try {
      m.pause();
    } catch {}
  });

  const running = (document.getAnimations?.() || [])
    .filter((a) => a.playState === "running")
    .map((a) => {
      const t = /** @type {any} */ (a.effect)?.target;
      return {
        name: /** @type {any} */ (a.effect)?.animationName || a.constructor.name,
        cls: String(t?.className || t?.tagName || "").slice(0, 90),
      };
    });

  /* cancel finished leftover? can't cancel others easily */
  const afterCancelTry = await sample(2000);

  return {
    before,
    afterCancelTry,
    runningCount: running.length,
    running: running.slice(0, 30),
    yt: !!document.querySelector("iframe[src*='youtube']"),
    lenis: document.documentElement.classList.contains("lenis"),
    dataset: {
      cont: document.documentElement.dataset.vcCapContinuous,
      engine: document.documentElement.dataset.vcEngine,
      fps: document.documentElement.dataset.vcFxFps,
    },
  };
});

console.log(JSON.stringify(deep, null, 2));
await browser.close();
