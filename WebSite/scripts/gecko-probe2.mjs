#!/usr/bin/env node
/** Probe Gecko più pulito: aspetta boot, misura idle vs scroll, dump caps/FX. */
import { firefox } from "playwright";
import fs from "fs";
import path from "path";

const BASE = process.env.VC_GECKO_BASE || "https://www.viniliecaffe.it";
const OUT = path.join(process.cwd(), "scripts", "_gecko-probe2-out.json");

const PAGES = [
  { id: "home", path: "/it/" },
  { id: "classifiche", path: "/it/classifiche/" },
  { id: "evento", path: "/it/evento/" },
  { id: "rewind", path: "/it/rewind/" },
];

const VIEWS = [
  { id: "desktop", viewport: { width: 1440, height: 900 }, ua: null },
  {
    id: "phone",
    viewport: { width: 390, height: 844 },
    ua: "Mozilla/5.0 (Android 14; Mobile; rv:144.0) Gecko/144.0 Firefox/144.0",
  },
];

async function measure(page, label) {
  return page.evaluate(async (labelInner) => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const sample = async (ms) => {
      const deltas = [];
      let last = performance.now();
      let stopAt = last + ms;
      await new Promise((resolve) => {
        const tick = (now) => {
          deltas.push(now - last);
          last = now;
          if (now < stopAt) requestAnimationFrame(tick);
          else resolve(null);
        };
        requestAnimationFrame(tick);
      });
      const sorted = [...deltas].sort((a, b) => a - b);
      const avg = deltas.reduce((a, b) => a + b, 0) / Math.max(1, deltas.length);
      const pct = (p) => sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
      return {
        frames: deltas.length,
        fps: Math.round((1000 / avg) * 10) / 10,
        p50: Math.round(pct(50) * 10) / 10,
        p95: Math.round(pct(95) * 10) / 10,
        long32: deltas.filter((d) => d > 32).length,
        long50: deltas.filter((d) => d > 50).length,
      };
    };

    /* dismiss overlays that block */
    try {
      document.querySelectorAll("[data-vc-chrome-open],dialog,[role=dialog]").forEach(() => {});
      const btns = [...document.querySelectorAll("button")];
      const accept = btns.find((b) => /accett|accept|ok|entra|continua|chiudi|close/i.test(b.textContent || ""));
      accept?.click();
    } catch {}

    await sleep(400);
    const idle = await sample(2000);

    const maxY = Math.max(0, document.documentElement.scrollHeight - innerHeight);
    for (let i = 1; i <= 10; i++) {
      scrollTo({ top: (maxY * i) / 10, behavior: "instant" });
      await sleep(40);
    }
    const scroll = await sample(2000);
    scrollTo({ top: 0, behavior: "instant" });

    const root = document.documentElement;
    const ds = { ...root.dataset };
    const canvases = [...document.querySelectorAll("canvas")].map((c) => ({
      w: c.width,
      h: c.height,
      cls: c.className?.toString?.().slice(0, 80) || "",
    }));
    const animCount = document.getAnimations ? document.getAnimations().length : null;

    return {
      label: labelInner,
      title: document.title,
      href: location.href,
      dataset: ds,
      classes: [...root.classList],
      lenis: root.classList.contains("lenis"),
      cursorTrail: !!document.querySelector('svg path[stroke="url(#vc-cursor-trail-grad)"]'),
      cursorLight: !!document.getElementById("vc-site-cursor-light"),
      canvases,
      animCount,
      idle,
      scroll,
      bodyLen: (document.body?.innerText || "").length,
    };
  }, label);
}

async function runOne(browser, view, pageSpec) {
  const context = await browser.newContext({
    viewport: view.viewport,
    userAgent: view.ua || undefined,
    locale: "it-IT",
  });
  /* force fine pointer desktop; phone UA alone doesn't set coarse in FF reliably */
  if (view.id === "phone") {
    await context.addInitScript(() => {
      const orig = window.matchMedia.bind(window);
      window.matchMedia = (q) => {
        if (q.includes("pointer: fine") || q.includes("hover: hover")) {
          return { matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false };
        }
        if (q.includes("pointer: coarse")) {
          return { matches: true, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false };
        }
        return orig(q);
      };
      Object.defineProperty(navigator, "maxTouchPoints", { get: () => 5 });
    });
  }

  const page = await context.newPage();
  const consoleErrors = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text().slice(0, 280));
  });
  page.on("pageerror", (e) => consoleErrors.push(`pageerror:${String(e.message || e).slice(0, 280)}`));

  const t0 = Date.now();
  await page.goto(`${BASE}${pageSpec.path}`, { waitUntil: "load", timeout: 90_000 });
  await page.waitForFunction(() => document.documentElement.classList.contains("vc-boot-ready"), { timeout: 45_000 }).catch(() => null);
  await page.waitForTimeout(2500);
  const metrics = await measure(page, `${view.id}/${pageSpec.id}`);
  await context.close();
  return {
    view: view.id,
    page: pageSpec.id,
    navMs: Date.now() - t0,
    consoleErrors: consoleErrors.filter((t) => !/bat\.bing|facebook\.net|SameSite|bounce tracker|preload was not used|Content-Security-Policy/i.test(t)).slice(0, 12),
    metrics,
  };
}

const browser = await firefox.launch({ headless: true });
const results = [];
for (const view of VIEWS) {
  for (const pageSpec of PAGES) {
    process.stderr.write(`probe2 ${view.id} ${pageSpec.id}\n`);
    try {
      results.push(await runOne(browser, view, pageSpec));
    } catch (e) {
      results.push({ view: view.id, page: pageSpec.id, fatal: String(e?.message || e).slice(0, 400) });
    }
  }
}
await browser.close();
const out = { at: new Date().toISOString(), results };
fs.writeFileSync(OUT, JSON.stringify(out, null, 2));
for (const r of results) {
  const m = r.metrics;
  console.log(
    `${r.view}/${r.page} nav=${r.navMs}ms idleFps=${m?.idle?.fps} scrollFps=${m?.scroll?.fps} p95i=${m?.idle?.p95} p95s=${m?.scroll?.p95} anim=${m?.animCount} canvas=${m?.canvases?.length} lenis=${m?.lenis} ptr=${m?.dataset?.vcCapPointer} cont=${m?.dataset?.vcCapContinuous} err=${(r.consoleErrors || []).length}${r.fatal ? " FATAL " + r.fatal : ""}`,
  );
}
console.log("wrote", OUT);
