// Robot advisors: opens the advisor app in a real (headless) Chrome for each test account, signs in, goes Online and
// leaves it. The app itself accepts requests and answers the clients (automatic accept + reply are on by default on
// this branch). This script only keeps the browsers alive and writes down if one of them dies.
//   node scripts/robot-advisors.mjs [baseUrl] [count]      env: ROBOTS=2  APP_URL=http://localhost:8080
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire(new URL('../browser-driver/package.json', import.meta.url));
const { chromium } = require('playwright-core');

const BASE = process.argv[2] || process.env.APP_URL || 'http://localhost:8080';
const COUNT = Number(process.argv[3] || process.env.ROBOTS || 2);
const NAMES = ['Amira', 'Karim', 'Sana'].slice(0, Math.max(1, Math.min(3, COUNT)));
const log = (m) => { const l = `${new Date().toISOString()} robot ${m}`; console.log(l); try { fs.appendFileSync('.run/robot.log', l + '\n'); } catch {} };

/** Clicks Online and checks that it took: the platform must show the chip "Connected" first, otherwise the click is lost. */
async function goOnline(page, name) {
  for (let i = 0; i < 8; i++) {
    try {
      await page.waitForFunction(() => /connected/i.test(document.querySelector('#top')?.textContent ?? '') && !/marketplace down|offline connection/i.test(document.querySelector('#top')?.textContent ?? ''), null, { timeout: 15_000 });
      const sw = page.locator('.pseg button').nth(1);
      const label = ((await sw.textContent()) ?? '').trim();
      if ((await sw.getAttribute('aria-pressed')) === 'true' || /busy/i.test(label)) return true;
      await sw.click({ timeout: 5000 });
      await page.waitForFunction(() => document.querySelectorAll('.pseg button')[1]?.getAttribute('aria-pressed') === 'true', null, { timeout: 6000 });
      return true;
    } catch (e) { log(`${name} could not go online yet (try ${i + 1}): ${String(e).slice(0, 100)}`); await page.waitForTimeout(2000); }
  }
  return false;
}

async function start(browser, name) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => log(`${name} page error: ${String(e).slice(0, 200)}`));
  page.on('crash', () => log(`${name} page crashed`));
  await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 60_000 });
  await page.locator('.ademo button', { hasText: name }).first().click({ timeout: 30_000 });
  const ok = await goOnline(page, name);
  log(`${name} signed in, ${ok ? 'online' : 'NOT online'}`);
  return { name, ctx, page };
}

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
const robots = [];
for (const n of NAMES) { try { robots.push(await start(browser, n)); } catch (e) { log(`${n} could not start: ${String(e).slice(0, 200)}`); } }

// The page can say "Online" while the platform has lost it (for example after the platform restarted), so the marketplace itself is asked too:
// if the reader stays offline there for 40 seconds, every robot signs in again from a clean browser.
const MOCK = process.env.MOCK_URL || 'http://localhost:4000';
let offlineChecks = 0;
let resigning = false;
let lastReport = 0;   // while robots sign in again, the other checks wait (two pages of one account would answer twice)
setInterval(async () => {
  try {
    const st = await (await fetch(MOCK + '/api/state')).json();
    offlineChecks = st.avail === 'ONLINE' ? 0 : offlineChecks + 1;
    // once a minute the state of the marketplace goes into the audit log, through the first robot's own sign-in
    if (Date.now() - lastReport > 60_000 && robots[0] && !resigning) {
      lastReport = Date.now();
      const detail = `reader ${st.avail}, platform link ${st.agentConnected}, stats ${JSON.stringify(st.stats)}, auto-spawn ${st.chaos?.autoSpawn} every ${st.chaos?.autoEveryMs}ms, sessions ${(st.sessions ?? []).map((x) => x.state).join(',') || 'none'}`;
      await robots[0].page.evaluate(async (d) => { await fetch('/me/ai/audit', { method: 'POST', headers: { authorization: 'Bearer ' + sessionStorage.getItem('advisor_token'), 'content-type': 'application/json' }, body: JSON.stringify({ kind: 'marketplace_state', detail: d, level: 'INFO' }) }); }, detail).catch(() => {});
    }
    if (offlineChecks >= 2 && !resigning) {
      offlineChecks = 0; resigning = true;
      log(`the reader is ${st.avail} on the marketplace although robots should be online: signing every robot in again`);
      for (let i = 0; i < robots.length; i++) {
        try { await robots[i].ctx.close(); } catch {}
        try { robots[i] = await start(browser, robots[i].name); } catch (e) { log(`${robots[i].name} sign-in again failed: ${String(e).slice(0, 160)}`); }
      }
      resigning = false;
    }
  } catch { /* the marketplace page is not reachable: nothing to compare with */ }
}, 20_000);

// every 20 seconds: is each robot still connected and online? if not, put it online again; if its page is gone, sign in again
setInterval(async () => {
  if (resigning) return;
  for (let i = 0; i < robots.length; i++) {
    const r = robots[i];
    try {
      if (!(await r.page.locator('.pseg').isVisible())) throw new Error('status switch not found');
      if (Date.now() - (r.beat ?? 0) > 60_000) { r.beat = Date.now(); log(`${r.name} heartbeat: ${(await r.page.locator('#top').innerText()).replace(/\s+/g, ' ').slice(0, 110)} | ${await r.page.locator('.pseg button').evaluateAll((bs) => bs.map((b) => b.textContent + ':' + b.getAttribute('aria-pressed')).join(' '))}`); }
      const was = (await r.page.locator('.pseg button').nth(1).getAttribute('aria-pressed')) === 'true' || /busy/i.test((await r.page.locator('.pseg button').nth(1).textContent()) ?? '');
      if (!was) { const ok = await goOnline(r.page, r.name); log(`${r.name} was not online, ${ok ? 'online again' : 'still NOT online'}`); }
    } catch (e) {
      log(`${r.name} lost (${String(e).slice(0, 120)}), starting again`);
      try { await r.ctx.close(); } catch {}
      try { robots[i] = await start(browser, r.name); } catch (e2) { log(`${r.name} restart failed: ${String(e2).slice(0, 160)}`); }
    }
  }
}, 20_000);
// a fresh page every 30 minutes keeps long runs from slowly eating memory
setInterval(async () => { for (let i = 0; i < robots.length; i++) { try { await robots[i].page.reload({ waitUntil: 'domcontentloaded' }); log(`${robots[i].name} page refreshed`); } catch {} } }, 30 * 60_000);
process.on('SIGTERM', async () => { await browser.close().catch(() => {}); process.exit(0); });
