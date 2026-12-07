#!/usr/bin/env node
/**
 * Probe Gecko (Playwright Firefox) su pagine principali:
 * console errors, long tasks, FPS, rAF load, React-ish DOM mutation bursts, layout thrash.
 */
import { chromium, firefox } from "playwright";
import fs from "fs";
import path from "path";

const BASE = process.env.VC_GECKO_BASE || "https://www.viniliecaffe.it";
const OUT = process.env.VC_GECKO_OUT || path.join(process.cwd(), "scripts", "_gecko-probe-out.json");

const PAGES = [
  { id: "home", path: "/" },
  { id: "classifiche", path: "/classifiche/" },
  { id: "evento", path: "/evento/" },
  { id: "profilo", path: "/profilo/" },
  { id: "rewind", path: "/rewind/" },
];

const VIEWPORTS = [
  { id: "desktop", viewport: { width: 1440, height: 900 }, isMobile: false },
  { id: "phone", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, isMobileUA: true },
];

const MEASURE_MS = 4500;
const SCROLL_STEPS = 8;

async function probePage(browser, view, pageSpec) {
  const context = await browser.newContext({
    viewport: view.viewport,
    isMobile: Boolean(view.isMobile),
    hasTouch: Boolean(view.hasTouch),
    userAgent: view.isMobileUA
      ? "Mozilla/5.0 (Android 14; Mobile; rv:144.0) Gecko/144.0 Firefox/144.0"
      : undefined,
    locale: "it-IT",
  });
  const page = await context.newPage();
  const consoleMsgs = [];
  const pageErrors = [];
  page.on("console", (msg) => {
    const type = msg.type();
    if (type === "error" || type === "warning") {
      consoleMsgs.push({ type, text: msg.text().slice(0, 400) });
    }
  });
  page.on("pageerror", (err) => pageErrors.push(String(err?.message || err).slice(0, 400)));

  const url = `${BASE}${pageSpec.path}`;
  const started = Date.now();
  let navOk = true;
  let navErr = null;
  try {
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60_000 });
    await page.waitForTimeout(1200);
  } catch (e) {
    navOk = false;
    navErr = String(e?.message || e).slice(0, 300);
  }

  const metrics = await page.evaluate(async (measureMs) => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const root = document.documentElement;
    const caps = {
      vcFxTier: root.getAttribute("data-vc-fx-tier") || root.dataset.vcFxTier || null,
      vcCapContinuous: root.getAttribute("data-vc-cap-continuous") || null,
      vcCapPointer: root.getAttribute("data-vc-cap-pointer") || null,
      vcCapCanvas: root.getAttribute("data-vc-cap-canvas") || null,
      vcCapBlur: root.getAttribute("data-vc-cap-blur") || null,
      classList: [...root.classList].filter((c) => c.startsWith("vc-")).slice(0, 40),
    };

    let rafCount = 0;
    let longFrames = 0;
    let last = performance.now();
    let running = true;
    const frameDeltas = [];
    const tick = (now) => {
      if (!running) return;
      const dt = now - last;
      last = now;
      rafCount += 1;
      frameDeltas.push(dt);
      if (dt > 32) longFrames += 1;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);

    let mutations = 0;
    let mutationBursts = 0;
    let lastBurst = 0;
    const mo = new MutationObserver((list) => {
      mutations += list.length;
      const now = performance.now();
      if (now - lastBurst < 16) mutationBursts += 1;
      lastBurst = now;
    });
    mo.observe(document.documentElement, {
      subtree: true,
      childList: true,
      attributes: true,
      characterData: true,
    });

    let longTasks = 0;
    let longTaskMs = 0;
    let po = null;
    try {
      po = new PerformanceObserver((list) => {
        for (const e of list.getEntries()) {
          longTasks += 1;
          longTaskMs += e.duration;
        }
      });
      po.observe({ type: "longtask", buffered: true });
    } catch {
      /* Gecko may lack longtask */
    }

    /* idle sample */
    await sleep(Math.floor(measureMs * 0.45));

    /* scroll sample */
    const maxY = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    for (let i = 1; i <= 8; i++) {
      window.scrollTo(0, Math.round((maxY * i) / 8));
      await sleep(90);
    }
    window.scrollTo(0, 0);
    await sleep(Math.floor(measureMs * 0.25));

    running = false;
    mo.disconnect();
    try {
      po?.disconnect();
    } catch {}

    const sorted = [...frameDeltas].sort((a, b) => a - b);
    const pct = (p) => sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))] || null;
    const avg = sorted.length ? sorted.reduce((a, b) => a + b, 0) / sorted.length : null;
    const fps = avg ? 1000 / avg : null;

    const fxNodes = {
      christmasCanvas: !!document.querySelector(".vc-xmas-still canvas, [aria-hidden] canvas"),
      cursorTrail: !!document.querySelector("#vc-cursor-trail-grad, svg path[stroke*='url']"),
      cursorLight: !!document.getElementById("vc-site-cursor-light"),
      lenis: !!document.documentElement.classList.contains("lenis"),
      bootReady: root.classList.contains("vc-boot-ready"),
    };

    return {
      caps,
      fxNodes,
      rafCount,
      longFrames,
      fps: fps ? Math.round(fps * 10) / 10 : null,
      frameP50: pct(50) ? Math.round(pct(50) * 10) / 10 : null,
      frameP95: pct(95) ? Math.round(pct(95) * 10) / 10 : null,
      mutations,
      mutationBursts,
      longTasks,
      longTaskMs: Math.round(longTaskMs),
      title: document.title,
      bodyTextLen: (document.body?.innerText || "").length,
    };
  }, MEASURE_MS);

  await context.close();
  return {
    view: view.id,
    page: pageSpec.id,
    url,
    navOk,
    navErr,
    navMs: Date.now() - started,
    consoleMsgs: consoleMsgs.slice(0, 40),
    pageErrors: pageErrors.slice(0, 20),
    metrics,
  };
}

async function main() {
  const browser = await firefox.launch({ headless: true });
  const results = [];
  for (const view of VIEWPORTS) {
    for (const pageSpec of PAGES) {
      process.stderr.write(`probe ${view.id} ${pageSpec.id}...\n`);
      try {
        results.push(await probePage(browser, view, pageSpec));
      } catch (e) {
        results.push({
          view: view.id,
          page: pageSpec.id,
          fatal: String(e?.message || e).slice(0, 400),
        });
      }
    }
  }
  await browser.close();

  const summary = {
    at: new Date().toISOString(),
    base: BASE,
    engine: "firefox",
    results,
    findings: [],
  };

  for (const r of results) {
    if (r.fatal) summary.findings.push(`${r.view}/${r.page}: FATAL ${r.fatal}`);
    if (r.navOk === false) summary.findings.push(`${r.view}/${r.page}: nav fail ${r.navErr}`);
    for (const e of r.pageErrors || []) summary.findings.push(`${r.view}/${r.page}: pageerror ${e}`);
    const hardConsole = (r.consoleMsgs || []).filter((m) => m.type === "error" && !/favicon|Download the React DevTools|hydration/i.test(m.text));
    for (const m of hardConsole.slice(0, 5)) summary.findings.push(`${r.view}/${r.page}: console ${m.text}`);
    const m = r.metrics;
    if (!m) continue;
    if (m.fps != null && m.fps < 40) summary.findings.push(`${r.view}/${r.page}: low FPS ${m.fps} (p95=${m.frameP95}ms)`);
    if (m.longFrames > 40) summary.findings.push(`${r.view}/${r.page}: many long frames ${m.longFrames}/${m.rafCount}`);
    if (m.mutations > 2500) summary.findings.push(`${r.view}/${r.page}: high DOM mutations ${m.mutations} bursts=${m.mutationBursts}`);
    if (m.longTasks > 5) summary.findings.push(`${r.view}/${r.page}: longtasks ${m.longTasks} (${m.longTaskMs}ms)`);
  }

  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(summary, null, 2));
  console.log(JSON.stringify({ out: OUT, findings: summary.findings, count: results.length }, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
