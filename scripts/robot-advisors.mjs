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

async function start(browser, name) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => log(`${name} page error: ${String(e).slice(0, 200)}`));
  page.on('crash', () => log(`${name} page crashed`));
  await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 60_000 });
  await page.locator('.ademo button', { hasText: name }).first().click({ timeout: 30_000 });
  await page.locator('.pseg button', { hasText: 'Online' }).first().click({ timeout: 30_000 });
  log(`${name} signed in and online`);
  return { name, ctx, page };
}

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
const robots = [];
for (const n of NAMES) { try { robots.push(await start(browser, n)); } catch (e) { log(`${n} could not start: ${String(e).slice(0, 200)}`); } }

// every minute: is each robot still online? if not, sign in again
setInterval(async () => {
  for (let i = 0; i < robots.length; i++) {
    const r = robots[i];
    try {
      const sw = r.page.locator('.pseg button').nth(1);       // Online / Busy / Resume
      if (!(await sw.isVisible({ timeout: 3000 }))) throw new Error('status switch not found');
      if ((await sw.getAttribute('aria-pressed')) !== 'true' && !/busy/i.test((await sw.textContent()) ?? '')) {
        const seen = await r.page.locator('.pseg button').evaluateAll((bs) => bs.map((b) => b.textContent + ':' + b.getAttribute('aria-pressed')).join(' '));
        await sw.click({ timeout: 5000 }); log(`${r.name} was not online (${seen}), set online again`);
      }
    } catch (e) {
      log(`${r.name} lost (${String(e).slice(0, 120)}), starting again`);
      try { await r.ctx.close(); } catch {}
      try { robots[i] = await start(browser, r.name); } catch (e2) { log(`${r.name} restart failed: ${String(e2).slice(0, 160)}`); }
    }
  }
}, 60_000);
// a fresh page every 30 minutes keeps long runs from slowly eating memory
setInterval(async () => { for (let i = 0; i < robots.length; i++) { try { await robots[i].page.reload({ waitUntil: 'domcontentloaded' }); log(`${robots[i].name} page refreshed`); } catch {} } }, 30 * 60_000);
process.on('SIGTERM', async () => { await browser.close().catch(() => {}); process.exit(0); });
