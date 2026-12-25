// Směna revizora na telefonu: pěšky uliční cedule a výzva, ve voze nejdelší texty tlačítek a „Vystoupit“; na šířku, na výšku i na malém displeji.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { startGame } from '../lib/start-game.mjs';
import { launchBrowser, checkQuality, checkRenderer } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { hudOverlaps } from '../lib/hud-overlap.mjs';

const out = process.env.SHOT_DIR ?? 'test-results/inspector-touch';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
// první parametr vybere jen některé displeje, např. 667x375, druhý stavy při chůzi, např. patrani,triky
const only = process.argv[2]?.split(',');
const STATES = process.argv[3]?.split(',') ?? ['vyzva', 'dve-nabidky', 'dlouhy-cil', 'bez-silnic', 'linka', 'patrani', 'patrani-nabidka', 'triky'];
const errors = [], failed = [];
/** Překryvy s oběma hlášeními o načítání; hlášení se po měření zase schová. */
const withStatus = async page => {
  const met = [];
  for (const key of ['ui.slowTiles', 'ui.emptyTiles']) {
    await page.evaluate(async key => {
      const { t } = await import('/src/i18n/index.ts'), el = document.getElementById('stream-status');
      el.textContent = t(key); el.hidden = false;
      for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
    }, key);
    met.push(...(await hudOverlaps(page, { stick: true })).filter(m => m.includes('stream-status')).map(m => `${key}: ${m}`));
  }
  await page.evaluate(() => { document.getElementById('stream-status').hidden = true; });
  return met;
};
try {
  for (const [w, h] of [[915, 412], [412, 915], [667, 375], [568, 320]].filter(([w, h]) => !only || only.includes(`${w}x${h}`))) {
    const context = await browser.newContext({ locale: 'cs-CZ', viewport: { width: w, height: h }, hasTouch: true, isMobile: true });
    const page = await context.newPage();
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', e => errors.push(e.message));
    await fixClock(page, [2026, 6, 15, 6]);
    const url = new URL('?quality=medium&touch=1', process.env.GAME_URL ?? 'http://localhost:5174/').href;
    await page.goto(url);
    await startGame(page, { buttonTimeout: 240000, input: 'touch' });
    await checkRenderer(page);
    await checkQuality(page, 'medium');
    // pěšky v nové ulici: cedule, výzva, cíl a navigace najednou
    await page.evaluate(() => {
      const g = window.game;
      if (!g.inspector.start()) throw Error('Směna nezačala');
      const p = g.player.pos, hud = g.hud, mission = hud.setMission.bind(hud), place = hud.setPlace.bind(hud), wanted = hud.setWanted.bind(hud);
      hud.setPlace = () => {};
      // údaje, které HUD v klidu schová, drží vidět: měří se nejplnější stav
      const glance = hud.glance.bind(hud);
      hud.glance = i => glance({ ...i, all: true });
      place('Malostranské náměstí');
      g.maps.waypoint = { x: p.x + 900, z: p.z, label: 'Náměstí Jiřího z Poděbrad' };
      window.walking = async (state, largeText) => {
        g.setSettings({ ...g.settings, largeText });
        const text = { vyzva: { KeyE: 'Oslovit chodce' }, 'dve-nabidky': { KeyE: 'Vyfotit Staroměstský orloj', KeyF: 'Nastoupit do vozidla' }, 'patrani-nabidka': { KeyF: 'Vystoupit' } }[state] ?? {};
        // nabídky jdou skutečnou cestou: z nich vzniká text i rozsvícení tlačítek E a F
        g.resolveInteractions = function () { this.offers = Object.entries(text).map(([key, label]) => ({ key, label, dist: 1, action() {} })); Object.getPrototypeOf(g).resolveInteractions.call(this); };
        const nav = g.roads.nav;
        nav.currentMode = state === 'bez-silnic' ? () => null : Object.getPrototypeOf(nav).currentMode;
        if (state === 'linka') { nav.transitAdvice = () => ({ x: p.x + 300, z: p.z, text: '🚋 Zastávka Malostranské náměstí (320 m pěšky), jeď linkou 12, 15, 20, 22.' }); nav.pref = 'transit'; }
        else { delete nav.transitAdvice; nav.pref = 'auto'; }
        nav.plan('mode');
        hud.setWanted = () => {};
        wanted({ level: state.startsWith('patrani') ? 3 : 0, watched: false });
        g.freestyle.update = () => {};
        const combo = document.getElementById('hud-combo');
        combo.hidden = state !== 'triky'; combo.firstElementChild.textContent = 'Kickflip + Boardslide · 1 250 × 3';
        if (state === 'dlouhy-cil') hud.setMission = () => mission('Revizor · Nastup do tramvaje, autobusu nebo trolejbusu · Lidé: 12 · Vozy: 3');
        else delete hud.setMission;
        hud.notify('Směna revizora začala. Nastup do tramvaje, jízdenku teď nepotřebuješ.', 'info', 8000);
        await g.waitSim(0.3);
      };
      // oznámení doběhne a cíl se na jeho místo vrátí
      window.quiet = async () => {
        hud.notify = () => {};
        do { for (const el of document.querySelectorAll('.notify')) el.remove(); await g.waitSim(0.3); } while (document.querySelector('.notify'));
        delete hud.notify;
      };
    });
    const sizes = w === 915 ? [[915, 412], [844, 390]] : w === 412 ? [[412, 915], [360, 640]] : [[w, h]];
    for (const [width, height] of sizes) for (const large of [false, true]) for (const state of STATES) {
      await page.setViewportSize({ width, height });
      await page.evaluate(([s, l]) => window.walking(s, l), [state, large]);
      const name = `${width}x${height}-pesky-${state}${large ? '-vetsi' : ''}`;
      for (const quiet of [false, true]) {
        if (quiet) await page.evaluate(() => window.quiet());
        const seen = await page.evaluate(() => {
          const goal = document.getElementById('hud-mission'), style = getComputedStyle(goal), shown = id => document.getElementById(id).checkVisibility();
          return { signed: shown('hud-place'), goal: shown('hud-mission'), route: shown('nav-panel'), line: !!document.querySelector('.nav-line')?.checkVisibility(), alert: shown('hud-wanted'), dots: shown('hud-wanted-mini'), money: shown('hud-money'), told: !!document.querySelector('.notify')?.checkVisibility(),
            offered: [...document.querySelectorAll('#hud-prompt.show .offer kbd')].map(k => k.textContent.trim()).join(''), lit: ['e', 'f'].filter(id => { const c = document.querySelector(`[data-touch=${id}]`).classList; return c.contains('ready') && !c.contains('idle'); }).join('').toUpperCase(),
            lines: Math.round((goal.clientHeight - parseFloat(style.paddingTop) * 2) / parseFloat(style.lineHeight)) };
        });
        await page.screenshot({ path: `${out}/${name}${quiet ? '-klid' : ''}.jpg`, quality: 92 });
        const met = [...await hudOverlaps(page, { stick: true }), ...await withStatus(page)], long = state === 'dlouhy-cil';
        console.log(name, quiet ? 'bez oznámení' : 's oznámením', JSON.stringify({ ...seen, met }));
        // cedule výzvě ustoupí; bez oznámení je i vedle trvalé výzvy vidět cíl, navigace na šířku ustoupí výzvě s oznámením, pátrání a trikům
        const busy = /patrani|triky/.test(state), one = state === 'vyzva' || state === 'patrani-nabidka', flat = height <= 500;
        const offered = { vyzva: 'E', 'dve-nabidky': 'EF', 'patrani-nabidka': 'F' }[state] ?? '', dots = !flat && (width <= 400 || large);
        if (met.length || seen.offered !== offered || seen.lit !== offered || seen.told === quiet || (state in { vyzva: 1, 'dve-nabidky': 1, 'dlouhy-cil': 1 } && seen.signed !== long) || (long && quiet && seen.lines < 2)
          || ((long || one) && quiet && !seen.goal) || (!seen.route && !(flat && (busy || (!quiet && (one || state === 'dve-nabidky')))))
          || (state === 'linka' && !seen.line) || seen.alert !== (state.startsWith('patrani') && !dots && !(height < 360 && one && !quiet)) || seen.dots !== (state.startsWith('patrani') && !seen.alert)
            || (seen.goal && seen.told && !flat) || !seen.money) failed.push(`${name}${quiet ? '-klid' : ''}`);
        if (state !== 'patrani' || !quiet || !dots) continue;
        // tečky zůstanou, i když HUD ostatní údaje v klidu schová; změnu stavu řekne krátké oznámení
        const alone = await page.evaluate(() => {
          for (const id of ['hud-money', 'hud-energy-row', 'hud-ticket', 'hud-alcohol']) document.getElementById(id).hidden = true;
          return document.getElementById('hud-wanted-mini').checkVisibility();
        });
        await page.evaluate(() => { const { hud } = window.game; Object.getPrototypeOf(hud).setWanted.call(hud, { level: 3, watched: true }); });
        const news = await page.waitForFunction(() => document.querySelector('.notify')?.textContent.includes('Jsi na očích'), null, { timeout: 20000 }).then(() => true, () => false);
        await page.screenshot({ path: `${out}/${name}-zmena.jpg`, quality: 92 });
        const over = await hudOverlaps(page, { stick: true });
        console.log(name, 'změna stavu', JSON.stringify({ alone, news, over }));
        if (!alone || !news || over.length) failed.push(`${name}-zmena`);
        await page.evaluate(async () => { const { hud } = window.game; Object.getPrototypeOf(hud).setWanted.call(hud, { level: 0, watched: false }); await window.quiet(); });
      }
    }
    if (w === 568) { await context.close(); continue; } // jen pěšky
    await page.setViewportSize({ width: w, height: h });
    await page.evaluate(() => { const g = window.game; g.setSettings({ ...g.settings, largeText: false }); delete g.hud.glance; delete g.resolveInteractions; delete g.hud.setMission; delete g.hud.setWanted; g.hud.setWanted({ level: 0, watched: false }); delete g.freestyle.update; delete g.roads.nav.currentMode; delete g.roads.nav.transitAdvice; g.roads.nav.pref = 'auto'; document.getElementById('hud-combo').hidden = true; delete g.hud.setPlace; g.hud.setPlace(null); g.maps.waypoint = null; });
    await page.evaluate(async () => {
      const g = window.game, sys = g.transitSys;
      g.city.weather.force('clear', 999, true);
      const car = sys.cars.find(c => c.kind === 'tram' && !c.historic && c.line.route.short === '22');
      const i = Math.floor(car.line.stopS.length / 3);
      Object.assign(car, { s: car.line.stopS[i], speed: 0, stoppedAt: i, next: i + 1, dwell: 9999 });
      const [x, z] = car.line.track.sample(car.s - car.partLen / 2);
      g.player.spawn(x, z);
      sys.place(car, g.player.pos);
      sys.board(car);
    });
    await page.waitForFunction(() => window.game.inspector.left.length > 0, null, { timeout: 120000 });
    await page.locator('[data-touch=f]').tap({ timeout: 60000 });
    await page.waitForFunction(() => window.game.inspector.check?.state === 'show', null, { timeout: 60000 });
    for (const lang of ['cs', 'en']) {
      await page.evaluate((language) => { const g = window.game; g.setSettings({ ...g.settings, language }); }, lang);
      for (const kind of ['rozhodnuti', 'hotove', 'zapis', 'dalsi', 'patrani']) {
        await page.evaluate(async (kind) => {
          const g = window.game, c = g.inspector.check;
          c.doc = { kind: 'none' }; c.valid = false; c.pays = kind === 'hotove';
          // pátrání při kontrole nesmí ležet na mapě ani na dokladu
          if (kind === 'patrani') { g.hud.setWanted({ level: 3, watched: false }); g.hud.setWanted = () => {}; }
          else if (Object.hasOwn(g.hud, 'setWanted')) { delete g.hud.setWanted; g.hud.setWanted({ level: 0, watched: false }); }
          c.state = kind === 'rozhodnuti' || kind === 'patrani' ? 'show' : kind === 'dalsi' ? 'done' : 'surcharge';
          await g.waitSim(0.6);
        }, kind);
        const name = `${w}x${h}-${lang}-${kind}`;
        await page.screenshot({ path: `${out}/${name}.jpg`, quality: 92 });
        const cut = await page.evaluate(() => [...document.querySelectorAll('.touch-btn.worded')].filter(e => e.offsetWidth)
          .map(e => ({ text: e.textContent, cut: e.scrollHeight > e.clientHeight + 1 || e.scrollWidth > e.clientWidth + 1 })));
        const over = [...await hudOverlaps(page), ...await withStatus(page)];
        console.log(name, JSON.stringify({ cut, over }));
        const alert = await page.evaluate(() => ['hud-wanted', 'hud-wanted-mini'].filter(id => document.getElementById(id).checkVisibility()).length);
        if (!cut.length || cut.some(c => c.cut) || over.length || alert !== Number(kind === 'patrani')) failed.push(name);
      }
    }
    await context.close();
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(failed, []);
  console.log('Nejdelší texty tlačítek se vejdou.');
} finally { await browser.close(); }
