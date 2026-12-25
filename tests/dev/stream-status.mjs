// Hláška o načítání okolí a výzva se dají přečíst zároveň, i s titulky zvuků: počítač, úzké okno a telefon.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/stream-status.mjs [výstup] [kvalita]
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { startGame } from '../lib/start-game.mjs';
import { launchBrowser, checkQuality, checkRenderer } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { brokenOffers, hudOverlaps } from '../lib/hud-overlap.mjs';

const out = process.argv[2] ?? 'test-results/stream-status', quality = process.argv[3] ?? 'medium';
mkdirSync(out, { recursive: true });
const SIZES = { false: [[1280, 720], [960, 540], [390, 844]], true: [[390, 844], [844, 390]] };
const browser = await launchBrowser(), failed = [], errors = [];
try {
  for (const touch of [false, true]) for (const locale of ['cs-CZ', 'en-GB']) {
    const [width, height] = SIZES[touch][0];
    const context = await browser.newContext({ locale, viewport: { width, height }, ...(touch && { hasTouch: true, isMobile: true }) });
    const page = await context.newPage();
    page.on('pageerror', e => errors.push(e.message));
    await fixClock(page, [2026, 6, 15, 13]);
    await page.goto(new URL(`?quality=${quality}${touch ? '&touch=1' : ''}`, process.env.GAME_URL ?? 'http://localhost:5174/').href);
    await startGame(page, { buttonTimeout: 240000, input: touch ? 'touch' : 'keyboard' });
    await checkRenderer(page);
    await checkQuality(page, quality);
    await page.evaluate(async () => {
      const g = window.game, { t } = await import('/src/i18n/index.ts');
      document.querySelector('#first-start')?.remove();
      g.city.weather.force('clear', 999, true);
      g.world.onStatus(null); g.world.onStatus = () => {};
      g.soundCaptionHud.update = () => {};
      window.scene = async (offers, captions, largeText) => {
        g.setSettings({ ...g.settings, largeText });
        g.resolveInteractions = function () { this.offers = offers.map(([key, label]) => ({ key, label, dist: 1, action() {} })); Object.getPrototypeOf(g).resolveInteractions.call(this); };
        const status = document.getElementById('stream-status'), box = document.getElementById('hud-captions');
        status.textContent = t('ui.slowTiles'); status.hidden = false;
        box.hidden = !captions;
        [...box.children].forEach((row, i) => { row.hidden = i >= captions; row.lastElementChild.textContent = t('caption.metroDoors'); });
        await g.waitSim(.3);
        for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
        return ['stream-status', 'hud-prompt'].map(id => document.getElementById(id).checkVisibility());
      };
    });
    const shift = ['KeyF', locale === 'cs-CZ' ? 'Směna autobusu 207 → Ohrada' : 'Bus shift 207 → Ohrada'];
    for (const [width, height] of SIZES[touch]) {
      await page.setViewportSize({ width, height });
      for (const [state, offers, captions] of [['vyzva', [shift], 0], ['dve', [['KeyE', 'Vyfotit Staroměstský orloj'], shift], 0], ['titulky', [shift], 2]]) for (const large of [false, true]) {
        const name = `${locale.slice(0, 2)}-${width}x${height}${touch ? '-dotyk' : ''}-${state}${large ? '-vetsi' : ''}`;
        const seen = await page.evaluate(([o, c, l]) => window.scene(o, c, l), [offers, captions, large]);
        const met = [...(await hudOverlaps(page)).filter(pair => /stream-status|hud-prompt/.test(pair)), ...await brokenOffers(page)];
        if (locale === 'cs-CZ') await page.screenshot({ path: `${out}/${name}.jpg`, quality: 88 });
        const bad = met.length || seen.includes(false);
        console.log(bad ? '✗' : '✓', name, JSON.stringify({ seen, met }));
        if (bad) failed.push(name);
      }
    }
    await context.close();
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(failed, []);
  console.log('Hláška o načítání a výzva se nepřekrývají.');
} finally { await browser.close(); }
