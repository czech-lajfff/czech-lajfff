// Úzké okno na počítači (myš a klávesnice): HUD má rozložení telefonu na výšku, bez nápovědy kláves a bez překryvů.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { startGame } from '../lib/start-game.mjs';
import { launchBrowser, checkQuality, checkRenderer } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { brokenOffers, hudOverlaps } from '../lib/hud-overlap.mjs';

const out = process.argv[2] ?? 'test-results/narrow-window';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
const failed = [], errors = [];
try {
  for (const locale of ['cs-CZ', 'en-GB']) {
    const context = await browser.newContext({ locale, viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    page.on('pageerror', e => errors.push(e.message));
    await fixClock(page, [2026, 6, 15, 6]);
    await page.goto(new URL('?quality=medium', process.env.GAME_URL ?? 'http://localhost:5174/').href);
    await startGame(page, { buttonTimeout: 240000 });
    await checkRenderer(page);
    await checkQuality(page, 'medium');
    await page.evaluate(async () => {
      const g = window.game, { hud } = g, { t } = await import('/src/i18n/index.ts'), p = g.player.pos;
      const proto = Object.getPrototypeOf(hud), glance = hud.glance.bind(hud);
      hud.glance = i => glance({ ...i, all: true });
      g.city.weather.force('clear', 999, true);
      hud.setPlace('Malostranské náměstí'); hud.setPlace = () => {};
      g.maps.waypoint = { x: p.x + 900, z: p.z, label: 'Náměstí Jiřího z Poděbrad' };
      g.soundCaptionHud.update = () => {};
      let note = null;
      Object.defineProperty(g.inspector, 'note', { get: () => note });
      window.state = async (state, largeText) => {
        g.setSettings({ ...g.settings, largeText });
        const ride = state === 'mhd' || state === 'doklad', captions = document.getElementById('hud-captions');
        note = state === 'doklad' ? t('inspector.checking', { who: t('inspector.group.teen'), doc: t('inspector.doc.age', { born: '15. 6. 2012' }), now: '8:00', today: '15. 6. 2026' }) : null;
        captions.hidden = state !== 'doklad';
        for (const row of captions.children) { row.hidden = captions.hidden; row.lastElementChild.textContent = t('caption.metroDoors'); }
        const offers = state === 'klid' ? [] : state === 'mhd' ? [['KeyE', t('transit.getOff', { name: 'Malostranské náměstí' })]]
          : state === 'doklad' ? [['KeyE', t('inspector.ok')], ['KeyF', t('inspector.bad')]] : [['KeyE', 'Vyfotit Staroměstský orloj'], ['KeyF', 'Nastoupit do vozidla']];
        g.resolveInteractions = function () { this.offers = offers.map(([key, label]) => ({ key, label, dist: 1, action() {} })); Object.getPrototypeOf(g).resolveInteractions.call(this); };
        hud.setWanted = () => {}; proto.setWanted.call(hud, { level: state === 'patrani' ? 3 : 0, watched: false });
        hud.setMission = () => {}; proto.setMission.call(hud, state === 'klid' ? '' : 'Revizor · Nastup do tramvaje, autobusu nebo trolejbusu · Lidé: 12 · Vozy: 3');
        hud.setRide = () => {}; proto.setRide.call(hud, ride ? { line: '22', color: '#7a0603', to: 'Nádraží Hostivař', stop: 'Malostranské náměstí', standing: state === 'mhd', stops: ['Královský letohrádek'] } : null);
        document.getElementById('hud-speedometer').classList.toggle('hidden', state !== 'auto');
        document.getElementById('hud-speed').textContent = '88';
        if (state !== 'klid') hud.notify(t('studio.failed'), 'bad', 60000);
        await g.waitSim(.3);
        const status = document.getElementById('stream-status');
        status.textContent = t('ui.emptyTiles'); status.hidden = state === 'klid';
        for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
      };
    });
    for (const [width, height] of [[390, 844], [320, 640], [700, 900]]) for (const large of [false, true]) for (const state of ['klid', 'pesky', 'patrani', 'auto', 'mhd', 'doklad']) {
      await page.setViewportSize({ width, height });
      const name = `${locale.slice(0, 2)}-${width}x${height}-${state}${large ? '-vetsi' : ''}`;
      await page.evaluate(([s, l]) => window.state(s, l), [state, large]);
      const seen = await page.evaluate(() => {
        const shown = id => document.getElementById(id).checkVisibility();
        return { help: shown('hud-help'), money: shown('hud-money'), map: shown('minimap') };
      });
      const note = await page.evaluate(() => !!document.querySelector('#hud-prompt.show .prompt-note'));
      const met = [...await hudOverlaps(page, { stick: true }), ...await brokenOffers(page)];
      if (locale === 'cs-CZ') await page.screenshot({ path: `${out}/${name}.jpg`, quality: 88 });
      const bad = met.length || seen.help || !seen.money || !seen.map || note !== (state === 'doklad');
      console.log(bad ? '✗' : '✓', name, JSON.stringify({ ...seen, met }));
      if (bad) failed.push(name);
    }
    // širší okno zůstává beze změny
    await page.setViewportSize({ width: 1280, height: 720 });
    assert.equal(await page.evaluate(() => { const b = document.getElementById('minimap').getBoundingClientRect(); return b.left < 100 && b.bottom > 600; }), true, 'v širokém okně je mapa vlevo dole');
    // nápověda kláves je v klidu vidět, při jízdě MHD uvolní místo panelu linky
    const help = () => page.evaluate(() => document.getElementById('hud-help').checkVisibility());
    await page.evaluate(() => window.state('klid', false));
    assert.equal(await help(), true, 'v širokém okně je nápověda kláves vidět');
    await page.evaluate(() => window.state('mhd', false));
    assert.equal(await help(), false, 'při jízdě MHD nápověda kláves nekryje panel linky');
    if (locale === 'cs-CZ') await page.screenshot({ path: `${out}/cs-1280x720-mhd.jpg`, quality: 88 });
    await context.close();
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(failed, []);
  console.log('Úzké okno na počítači je bez překryvů.');
} finally { await browser.close(); }
