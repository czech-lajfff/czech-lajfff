// Náhodné zkoušení simulace netrpělivým člověkem: telefon, mapa, pauza, nastavení, dialogy, E/F, uložení a načtení,
// kvalita, jazyk, otočení displeje, jiná místa ve městě a počasí. Semínko pevné, nález se s ním zopakuje.
// GAME_URL=http://localhost:5173/ node tests/dev/ui-monkey.mjs [--seed=1] [--mobile] [--steps=400] [--out=adresář]
// Hlídá chyby v konzoli a výjimky, okno, které nejde zavřít, zaseknutý pohyb a neplatný zůstatek; každý úbytek peněz
// zapíše do nalezy.json (`charges`) s názvem platby z peněženky a posledními kroky, k ruční kontrole.
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { checkRenderer, launchBrowser, T } from '../lib/browser.mjs';
import { startGame, waitGameProgress } from '../lib/start-game.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';

const arg = (name, fallback) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1] ?? fallback;
const seed = Number(arg('seed', 1)), steps = Number(arg('steps', 400)), mobile = process.argv.includes('--mobile');
const out = arg('out', `test-results/ui-monkey/${mobile ? 'telefon' : 'pocitac'}-${seed}`);
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
url.searchParams.set('quality', 'low');

let state = seed >>> 0;
const rnd = () => { // mulberry32
  state = (state + 0x6d2b79f5) >>> 0;
  let t = Math.imul(state ^ (state >>> 15), 1 | state);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const pick = (list) => list[Math.floor(rnd() * list.length)];
const PLACES = [
  ['Staroměstské náměstí', 50.0875, 14.4213],
  ['Malostranské náměstí', 50.0883, 14.4040],
  ['Hradčanské náměstí', 50.0900, 14.3960],
  ['Karlův most', 50.0865, 14.4114],
  ['Václavské náměstí', 50.0810, 14.4280],
  ['Vyšehrad', 50.0644, 14.4186],
  ['Anděl', 50.0710, 14.4037],
  ['Náměstí Republiky', 50.0878, 14.4306],
  ['Letná', 50.0960, 14.4160],
  ['Florenc', 50.0901, 14.4390],
].map(([name, lat, lon]) => ({ name, x: toLocal(lat, lon)[0], z: toLocal(lat, lon)[1] }));
const WEATHER = ['clear', 'cloudy', 'fog', 'rain', 'snow', 'wind'];
const QUALITY = ['low', 'medium', 'high'];

await mkdir(out, { recursive: true });
const log = [], findings = [], charges = [], seen = new Set();
let step = 0;
// MONKEY_VERBOSE=1 vypisuje každý krok s časem (hledání pomalého nebo zaseknutého místa)
const note = (text) => { log.push(`${step} ${text}`); if (process.env.MONKEY_VERBOSE) console.log(new Date().toISOString().slice(11, 19), step, text); };
async function finding(page, kind, text) {
  const key = kind + ':' + text.replace(/\d+/g, '#').slice(0, 160);
  if (seen.has(key)) return;
  seen.add(key);
  findings.push({ step, kind, text, tail: log.slice(-25) });
  console.log(`✘ krok ${step} ${kind}: ${text.slice(0, 600)}`);
  console.log(`  předtím: ${log.slice(-6).join(' · ')}`);
  await page.screenshot({ path: join(out, `nalez-${findings.length}.png`) }).catch(() => {});
}

const size = mobile ? { width: 360, height: 800 } : { width: 1280, height: 720 };
const browser = await launchBrowser({ longRun: true });
const context = await browser.newContext({ viewport: size, hasTouch: mobile, isMobile: mobile, locale: 'cs-CZ' });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + (e.stack ?? e.message)));
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
page.on('dialog', (d) => { note(`nativní dialog ${d.type()}: ${d.message()}`); void (rnd() < 0.5 ? d.accept() : d.dismiss()); });
page.on('popup', (p) => void p.close());

async function load(first) {
  if (first) await page.goto(url.href);
  else await page.reload();
  await checkRenderer(page);
  await startGame(page, { input: mobile ? 'touch' : 'keyboard', buttonTimeout: 240_000 });
  await page.evaluate(() => { window.__monkeyCharges = []; let last = window.game.economy.money;
    window.game.economy.onChange.push(() => { const e = window.game.economy, now = e.money;
      if (now < last) window.__monkeyCharges.push({ amount: last - now, label: e.log[0]?.label ?? '?', money: now }); last = now; }); });
}

const status = () => page.evaluate(() => {
  const g = window.game;
  if (!g?.started) return null;
  return {
    money: g.economy.money, dialog: g.hud.dialogOpen, paused: g.paused, phone: g.phone.open, map: g.maps.bigOpen, ui: g.input.uiOpen,
    outdoors: g.outdoors, mode: g.player.mode, quality: g.settings.quality, lang: g.settings.language,
  };
});

/** tlačítka a volby, na které jde opravdu kliknout (nejsou pod jiným prvkem) */
const targets = () => page.evaluate(() => [...document.querySelectorAll('button, [role="button"], [role="tab"], input[type="checkbox"], input[type="range"], select, summary')].flatMap((el) => {
  if (el.disabled || el.closest('[inert]')) return [];
  const r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
  if (r.width < 2 || r.height < 2 || x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) return [];
  const top = document.elementFromPoint(x, y);
  if (!top || (top !== el && !el.contains(top) && !top.contains(el))) return [];
  const label = (el.getAttribute('aria-label') || el.textContent || el.id || el.tagName).trim().replace(/\s+/g, ' ').slice(0, 50);
  if (/ultra/i.test(label)) return []; // bez GPU by jeden snímek trval sekundy
  return [{ x, y, label, id: el.id || el.dataset.act || el.dataset.a || el.dataset.touch || '' }];
}));

/** softwarové WebGL má snímky i přes vteřinu: stisk se vyhodnotí až v dalším */
const frames = () => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
const tap = (x, y) => (mobile ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
const KEYS = ['Escape', 'Escape', 'KeyP', 'KeyM', 'KeyE', 'KeyE', 'KeyF', 'KeyF', 'KeyH', 'KeyC', 'KeyL', 'KeyV', 'Space', 'Enter', 'Tab', 'Digit1', 'Digit2'];

async function act() {
  const r = rnd();
  if (r < 0.55) {
    const list = await targets();
    if (list.length) { const b = pick(list); note(`klik „${b.label}“ ${b.id}`); await tap(b.x, b.y); return; }
  }
  if (r < 0.72) {
    const key = pick(mobile ? ['KeyE', 'KeyF', 'Escape'] : KEYS);
    note(`klávesa ${key}`); await page.keyboard.press(key); return;
  }
  if (r < 0.80) {
    // ke dveřím, ať vzniknou nabídky E/F a dialogy
    const n = rnd();
    const where = await page.evaluate((n) => {
      const g = window.game;
      if (!g.canTravel || g.hud.dialogOpen || g.paused) return null;
      const near = g.places.doors.filter((d) => Math.hypot(d.x - g.player.pos.x, d.z - g.player.pos.z) < 250);
      const d = near[Math.floor(n * near.length)];
      if (!d) return null;
      g.player.pos.set(d.x, g.collision.groundAt(d.x, d.z).y, d.z);
      return `${d.x.toFixed(0)},${d.z.toFixed(0)}`;
    }, n);
    if (where) { note(`přesun ke dveřím ${where}`); await page.waitForTimeout(700); await page.keyboard.press(pick(['KeyE', 'KeyF'])); return; }
  }
  if (r < 0.85) {
    const { width, height } = page.viewportSize();
    note('otočení displeje'); await page.setViewportSize({ width: height, height: width }); return;
  }
  if (r < 0.87) { const l = pick(['cs', 'en']); note(`jazyk ${l}`); await page.evaluate((l) => { const g = window.game; g.settings.language = l; g.applySettings(); }, l); return; }
  if (r < 0.885) {
    const q = pick(QUALITY);
    note(`kvalita ${q}`);
    await page.evaluate(async (q) => {
      const g = window.game;
      const { applyPreset } = await import('/src/settings/Settings.ts');
      g.setSettings({ ...applyPreset(g.settings, q), qualityChosen: true, autoQuality: false });
    }, q);
    return;
  }
  if (r < 0.91) { note('uložení'); await page.evaluate(() => window.game.save(true)); return; }
  if (r < 0.915) { note('uložení a načtení'); await page.evaluate(() => window.game.save(true)); await load(false); return; }
  if (r < 0.95) { const key = pick(['KeyW', 'KeyA', 'KeyS', 'KeyD']); note(`chůze ${key}`); await page.keyboard.down(key); await page.waitForTimeout(400); await page.keyboard.up(key); return; }
  if (r < 0.975) {
    const place = pick(PLACES);
    const moved = await page.evaluate(({ x, z }) => {
      const g = window.game;
      if (!g.canTravel || g.hud.dialogOpen || g.paused) return false;
      g.player.spawn(x, z, 0);
      g.rig.target.copy(g.player.pos); g.rig.snap();
      return true;
    }, place);
    if (moved) {
      note(`místo ${place.name}`);
      await page.waitForFunction(({ x, z }) => !window.game.world.missingAround(x, z).missing, place, { timeout: 60_000 * T }).catch(() => {});
    }
    return;
  }
  if (r < 0.99) {
    const weather = pick(WEATHER);
    note(`počasí ${weather}`);
    await page.evaluate((weather) => {
      const g = window.game;
      g.city.realWeather = false;
      g.city.weather.force(weather, 6, true);
    }, weather);
    return;
  }
  const { width, height } = page.viewportSize(), x = rnd() * width, y = rnd() * height;
  note(`ťuknutí ${x.toFixed(0)},${y.toFixed(0)}`); await tap(x, y);
}

const busy = (s) => s && (s.dialog || s.paused || s.phone || s.map || s.ui);
/** pořadí, v jakém člověk hledá cestu ven: zavřít, pokračovat, zpět */
const CLOSE = [/^(✕|×)|zavřít|close/i, /pokračovat|continue|resume|hotovo|^done|teď ne|not now/i, /zpět|back/i];

/** Fotostudio má Zavřít až pod okrajem posuvného panelu (a panel jde skrýt): člověk ho otevře a odroluje. */
async function revealStudioClose() {
  const hidden = await page.evaluate(() => {
    const section = document.querySelector('#photo-mode section');
    if (!section) return null;
    if (!section.hidden) document.querySelector('#studio-close').scrollIntoView({ block: 'center' });
    return section.hidden;
  });
  if (hidden) { note('zavírám: otevřít panel studia'); await page.locator('#studio-panel').tap(); await page.locator('#studio-close').scrollIntoViewIfNeeded(); }
}

/** Zavře všechno, jak by to udělal člověk (na telefonu jen ťukáním), a zkusí, jestli se dá jít. */
async function settle() {
  let s = await status();
  for (let i = 0; busy(s) && i < 25; i++) {
    if (mobile) {
      await revealStudioClose();
      const list = await targets();
      const close = CLOSE.map((re) => list.filter((b) => re.test(b.label))).find((found) => found.length);
      const b = close ? close[0] : list.length ? pick(list) : null;
      if (!b) break;
      note(`zavírám „${b.label}“`); await tap(b.x, b.y);
    } else { note('zavírám Escape'); await page.keyboard.press('Escape'); }
    await frames();
    await page.waitForTimeout(450);
    s = await status();
  }
  if (busy(s)) {
    await finding(page, 'nejde zavřít', JSON.stringify(s) + ' volby: ' + (await targets()).map((b) => b.label).join(' | '));
    for (let i = 0; i < 8 && busy(await status()); i++) { await page.keyboard.press('Escape'); await frames(); await page.waitForTimeout(450); }
    if (busy(await status())) { await load(false); return; }
  }
  // na stojícím prkně se nezatáčí, čelem ke zdi se ze zdi sesedá: kontrola chůze platí jen pěšky
  const free = await page.evaluate(() => { const g = window.game; return g.player.mode === 'foot' && !g.player.skating && g.outdoors && !g.fading && !g.law?.custody?.active && !g.input.pilot; });
  if (!free) return;
  const at = () => page.evaluate(() => { const p = window.game.player.pos; return [p.x, p.z]; });
  for (const key of ['KeyW', 'KeyS', 'KeyA', 'KeyD']) {
    const from = await at();
    await page.keyboard.down(key);
    await waitForSim(page, 1.2, Math.max(30_000, (1.2) * 6000));
    await page.keyboard.up(key);
    const to = await at();
    if (Math.hypot(to[0] - from[0], to[1] - from[1]) > 0.2) return;
  }
  await finding(page, 'zablokovaný pohyb', JSON.stringify({ at: await at(), ...(await page.evaluate(() => { const g = window.game; return { state: g.player.moveState, uiOpen: g.input.uiOpen, photo: g.photo.cameraMode, drone: !!g.drone?.active, fps: g.fps.open }; })) }));
}

try {
  await load(true);
  for (step = 1; step <= steps; step++) {
    try {
      await act();
      await page.waitForTimeout(120 + rnd() * 500);
      if (step % 20 === 0) await settle();
      // po načtení celé stránky (nová hra, změna režimu) nejdřív počkat na běh
      let s = await status();
      if (!s) { note('stránka mimo hru'); await startGame(page, { input: mobile ? 'touch' : 'keyboard', buttonTimeout: 240_000 }); s = await status(); }
      if (!Number.isFinite(s.money) || s.money < 0) await finding(page, 'zůstatek', String(s.money));
      for (const c of await page.evaluate(() => (window.__monkeyCharges ?? []).splice(0))) {
        charges.push({ step, ...c, tail: log.slice(-6) });
        console.log(`platba krok ${step}: ${c.amount} Kč „${c.label}“, zbývá ${c.money}; ${log.slice(-3).join(' · ')}`);
      }
    } catch (error) {
      // „Hlavní nabídka“ a podobné volby stránku načtou znovu, to není chyba
      if (/context was destroyed|navigation/i.test(error.message)) note('stránka se načetla znovu');
      else await finding(page, 'krok selhal', error.message);
      await load(true);
    }
    for (const e of errors.splice(0)) await finding(page, 'chyba', e);
  }
  await settle(); // otevřený editor nebo pauza by simulaci držely právem
  await waitGameProgress(page, { timeout: 30_000 * T }).catch((e) => finding(page, 'smyčka stojí', e.message));
} finally {
  await writeFile(join(out, 'nalezy.json'), JSON.stringify({ seed, mobile, steps, findings, charges, log }, null, 1));
  await writeFile(join(out, 'seminko.txt'), `${seed}\n`);
  await browser.close();
}
console.log(`semínko ${seed}, ${mobile ? 'telefon' : 'počítač'}, ${steps} kroků: ${findings.length} nálezů → ${out}/nalezy.json`);
process.exitCode = findings.length ? 1 : 0;
