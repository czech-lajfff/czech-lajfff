// Skutečný čas (#179): hodiny ve hře = pražský čas i s prohlížečem v jiném pásmu, po pauze a po načtení se srovnají
// a zmeškané hodiny neodbíjejí, jízdenka platí skutečné minuty i mimo hru, starší save (zrychlené hodiny) se načte se
// zbývající dobou jízdenky, v noci telefon a metro řeknou, kdy se otevírá. Skutečný čas se posouvá posunem Date.now.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/real-time.mjs [adresář pro snímky]
//          (PW_SWIFTSHADER=1 = softwarový WebGL; PW_BROWSER=firefox|webkit = jiný engine, Firefox pod xvfb-run)
import { startGame, waitGameProgress } from '../lib/start-game.mjs';
import { firefox, webkit } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { engine, launchBrowser, soft } from '../lib/browser.mjs';

const out = process.argv[2] ?? 'test-results/real-time';
mkdirSync(out, { recursive: true });
const T = soft ? 5 : 1;
const b = engine === 'firefox' ? await firefox.launch({ firefoxUserPrefs: { 'webgl.force-enabled': true } })
  : engine === 'webkit' ? await webkit.launch()
  : await launchBrowser();
console.log('prohlížeč:', engine, b.version());
const page = await b.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ', timezoneId: 'America/New_York' });
const errs = [];
let reloading = false;
const err = (t) => { if (!(reloading && /Failed to fetch|NetworkError|aborted|Load failed/i.test(t))) errs.push(t); };
page.on('pageerror', (e) => err(e.message));
page.on('console', (m) => { if (m.type() === 'error') err(m.text()); });
const ev = (fn, arg) => page.evaluate(fn, arg);
const fails = [];
const check = (name, ok, info = '') => { console.log(`${ok ? '✔' : '✘'} ${name}${info ? ': ' + info : ''}`); if (!ok) fails.push(name); };

// posun skutečného času přežije reload (sessionStorage); podstrčený save se zapíše před startem hry
await page.addInitScript(() => {
  const now = Date.now.bind(Date);
  Date.now = () => now() + Number(sessionStorage.getItem('skew') ?? 0);
  const save = sessionStorage.getItem('inject');
  if (save) { sessionStorage.removeItem('inject'); localStorage.setItem('prague-life-save', save); }
});
const skew = (min) => ev((ms) => sessionStorage.setItem('skew', String(ms + Number(sessionStorage.getItem('skew') ?? 0))), min * 60000);
const PRAGUE = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Prague', hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
/** rozdíl hodin ve hře proti pražskému času v sekundách a datum */
const clock = async () => {
  await sim(0.1);
  const r = await ev(() => ({ now: Date.now(), live: window.game.time.live, sec: window.game.time.seconds, date: window.game.time.today, hud: document.getElementById('hud-clock')?.textContent ?? document.getElementById('hud').textContent.slice(0, 40) }));
  const p = Object.fromEntries(PRAGUE.formatToParts(r.now).map((q) => [q.type, +q.value]));
  const hm = `${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`;
  return { ...r, diff: Math.abs(r.sec - (p.hour * 3600 + p.minute * 60 + p.second)), hm, ok: r.live && r.date.y === p.year && r.date.m === p.month && r.date.d === p.day };
};
const clockOk = async (name) => { const c = await clock(); check(name, c.ok && c.diff <= 1.2 && c.hud.includes(c.hm), `hra ${c.hud.trim()}, Praha ${c.hm}, rozdíl ${c.diff.toFixed(1)} s, ${c.date.d}. ${c.date.m}. ${c.date.y}`); };
const sim = (s) => ev((s) => window.game.waitSim(s), s);
const boot = async () => {
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 * T });
  await startGame(page);
  await waitGameProgress(page, { timeout: 60000 * T });
  await ev(() => { const g = window.game, n = g.hud.notify.bind(g.hud); window.__notes = []; window.__hours = []; g.hud.notify = (t, k, ms) => { window.__notes.push(String(t)); n(t, k, ms); }; g.time.onHour.push((h) => window.__hours.push(h)); });
};
const reload = async () => { reloading = true; await page.reload(); reloading = false; await boot(); };
const ticket = () => ev(() => ({ valid: window.game.economy.hasValidTicket(), label: window.game.economy.ticketLabel() }));
/** skok skutečného času na danou pražskou hodinu (dopředu) */
const skipTo = async (h) => { const c = await clock(); await skew((((h * 3600 - c.sec) % 86400 + 86400) % 86400) / 60); };

await page.goto(process.env.GAME_URL ?? 'http://localhost:5174/');
await boot();
// odměny Výletu by měnily peníze během kontrol
await ev(() => window.game.trip.load({ done: ['ticket', 'orloj', 'bridge', 'tram', 'funicular', 'petrin', 'treat', 'save'] }));
await clockOk('nová hra: pražský čas s prohlížečem v New Yorku');
const c0 = await ev(() => [Date.now(), window.game.time.abs]);
await page.waitForTimeout(8000);
await sim(0.1);
const c1 = await ev(() => [Date.now(), window.game.time.abs]);
check('hodiny běží stejně rychle jako ve skutečnosti', Math.abs((c1[1] - c0[1]) - (c1[0] - c0[0]) / 1000) < 1, `za ${((c1[0] - c0[0]) / 1000).toFixed(1)} s ve hře ${(c1[1] - c0[1]).toFixed(1)} s`);

// pauza přes celou hodinu
await ev(() => window.game.setPaused(true));
const p0 = await ev(() => window.game.time.seconds);
await skew(90);
await page.waitForTimeout(500);
check('v pauze hodiny stojí', (await ev(() => window.game.time.seconds)) === p0);
await ev(() => window.game.setPaused(false));
await sim(0.2);
await clockOk('po pauze se hodiny srovnají');
check('zmeškané hodiny neodbíjejí', (await ev(() => window.__hours.length)) === 0);

// jízdenka na 30 minut
await ev(() => window.game.economy.buyTicket('30'));
check('jízdenka: 30 minut po koupi', (await ticket()).label.includes('30'), (await ticket()).label);
await skew(29); await sim(0.2);
const t29 = await ticket();
await skew(1.5); await sim(0.2);
check('platí 29 minut, po 30,5 minutách už ne', t29.valid && !(await ticket()).valid, `po 29 min „${t29.label}“, pak „${(await ticket()).label}“`);

// platnost běží i mimo hru
await ev(() => { window.game.economy.buyTicket('90'); window.game.save(true); });
const money = await ev(() => window.game.economy.money);
await skew(60);
await reload();
const t60 = await ticket();
await clockOk('po načtení o hodinu později se hodiny srovnají');
check('jízdenka na 90 minut po hodině mimo hru platí ještě půl hodiny', t60.valid && /\b(29|30)\b/.test(t60.label) && (await ev(() => window.game.economy.money)) === money, t60.label);

// save z doby zrychlených hodin
const old = await ev(() => JSON.parse(localStorage.getItem('prague-life-save')));
await ev((s) => sessionStorage.setItem('inject', s), JSON.stringify({ ...old, v: 4, money: 4321, photos: ['orloj', 'petrin'], time: { day: 3, seconds: 80000, date: '2026-12-09' }, ticket: { kind: '24h', until: 3 * 86400 + 80000 + 20 * 60 }, weather: { seed: 5, segs: [70, 1, 0, 90, 1, 0], wet: 1, snowCover: 1 } }));
await reload();
const legacy = await ev(() => ({ money: window.game.economy.money, photos: [...window.game.photo.taken], snow: window.game.city.weather.snowCover }));
const tl = await ticket();
check('starší save: peníze, fotky a zbývajících 20 minut jízdenky', legacy.money === 4321 && legacy.photos.length === 2 && tl.valid && /\b(19|20)\b/.test(tl.label), `${JSON.stringify(legacy)}, ${tl.label}`);
await clockOk('starší save: hodiny ukazují skutečný čas');

// noc: co je zavřené a kdy se otevírá
await skipTo(2.5);
await sim(1);
await clockOk('ve 2:30 v noci');
await page.keyboard.press('KeyP');
await page.click('#phone [data-a="attractions"]');
await page.waitForTimeout(300 * T);
const list = await ev(() => document.getElementById('phone').innerText);
check('telefon v noci: u zavřených míst čas otevření', /otevře (v|zítra v|\d+\. \d+\. v) \d\d:\d\d/.test(list), (list.match(/otevře [^\n]+/g) ?? []).slice(0, 3).join(' | '));
await ev(() => document.querySelector('#phone').scrollIntoView());
await page.screenshot({ path: `${out}/night-phone.jpg`, type: 'jpeg', quality: 85 });
await page.keyboard.press('KeyP');
const metro = await ev(() => { const g = window.game; g.metro.openMenu(g.transit.metroStations.find((s) => s.name === 'Můstek')); return document.querySelector('#dialog')?.innerText ?? ''; });
check('metro v noci: provozní doba a náhrada', /4:\d\d/.test(metro) && metro.includes('Lazarská'), metro.replace(/\s+/g, ' ').slice(0, 160));
await page.screenshot({ path: `${out}/night-metro.jpg`, type: 'jpeg', quality: 85 });

check('bez chyb v konzoli', errs.length === 0, errs.slice(0, 5).join(' | '));
await b.close();
if (fails.length) { console.log('SELHALO:', fails.join(', ')); process.exit(1); }
