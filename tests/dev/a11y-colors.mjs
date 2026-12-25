// Pevný pohled na Staroměstském náměstí; A11Y_BASELINE=1 pořídí stejný výchozí záběr z main.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';

const baseline = process.env.A11Y_BASELINE === '1';
const out = process.env.A11Y_COLOR_OUT ?? 'test-results/a11y-colors';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser({ longRun: true });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  page.setDefaultTimeout(15000 * T);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  const url = gameUrl();
  url.searchParams.set('quality', 'medium');
  await page.addInitScript(() => {
    const Real = Date, off = Date.parse('2026-06-15T11:00:00Z') - Real.now();
    window.Date = class extends Real {
      constructor(...a) { if (a.length) super(...a); else super(Real.now() + off); }
      static now() { return Real.now() + off; }
    };
  });
  const $ = sel => page.locator(sel);
  const ev = (fn, arg) => page.evaluate(fn, arg);
  const shot = (name, view) => page.screenshot({ path: `${out}/${name}-${view}.jpg`, type: 'jpeg', quality: 91 });
  const open = async () => {
    await page.goto(url.href);
    await $('#start-btn').waitFor({ timeout: 300000 });
    await checkRenderer(page);
  };
  await open();
  if (!baseline) {
    await $('#settings-btn').click();
    assert.equal(await $('#set-color-vision').inputValue(), 'off');
    assert.equal(await $('[data-toggle="highContrast"]').isChecked(), false);
    await $('#set-action').selectOption('KeyW');
    await $('#set-key').selectOption('KeyI');
    await $('[data-toggle="reducedMotion"]').setChecked(true);
    await $('#settings [data-act="close"]').click();
  }
  await startGame(page);
  await $('#hud').waitFor({ timeout: 180000 * T });
  const ready = () => {
    const g = window.game, p = g.player.pos;
    return g.started && g.roads.nav.graph() && g.world.missingAround(p.x, p.z).missing === 0 && g.world.lodDone && !g.terrain.uploading;
  };
  await ev(() => {
    const g = window.game;
    g.time.setDate(2026, 6, 15); g.time.seconds = 13 * 3600; g.time.paused = true;
    g.city.weather.force('clear', 999, true); g.city.weather.wet = 0; g.city.weather.snowCover = 0;
    g.roads.nav.voice = false;
  });
  await page.waitForFunction(ready, null, { timeout: 120000 * T });
  const target = toLocal(50.08188, 14.42449);
  const personal = toLocal(50.08536, 14.41445);
  const look = toLocal(50.08759, 14.42141);
  await ev(async ({ target, personal, look }) => {
    const g = window.game, p = g.cityPos;
    const { t } = await import('/src/i18n/index.ts');
    g.rig.yaw = Math.atan2(look[0] - p.x, look[1] - p.z); g.rig.pitch = .08;
    g.rig.targetDistance = g.rig.distance = 4;
    g.rig.snap();
    g.photo.taken.add('orloj');
    g.maps.waypoint = { x: personal[0], z: personal[1], label: t('map.customTarget') };
    g.maps.setMissionPoint('a11y-test', { x: target[0], z: target[1], label: t('map.customTarget') });
  }, { target, personal, look });
  await page.waitForFunction(() => window.game.roads.nav.route?.length > 100);
  await ev(async () => {
    const g = window.game;
    const { t } = await import('/src/i18n/index.ts');
    // Zastavit tutéž scénu pro všechny kombinace palet. Manuálně kreslíme až po změně nastavení.
    g.frame = () => {};
    g.hud.setPrompt(null);
    g.hud.setMission(t('nav.target', { name: t('map.customTarget') }));
    g.hud.setEnergy(62);
    document.querySelector('#hud-notify').replaceChildren();
    g.hud.notify(t('ui.saved'), 'good', 300000);
    g.hud.notify(t('ticket.noMoney'), 'bad', 300000);
  });
  const liveCaptions = await $('#hud-captions').count() > 0;
  if (!liveCaptions) {
    // Samostatná větev bez #469: náhled stejné struktury. Styly náhledu nesmějí přebít paletu.
    await ev(async () => {
      const { t } = await import('/src/i18n/index.ts');
      const preview = document.createElement('div');
      preview.id = 'hud-captions';
      const cue = document.createElement('div');
      cue.textContent = t('nav.say.route', { dist: '1 km' });
      preview.append(cue);
      document.querySelector('#hud').append(preview);
    });
    await page.addStyleTag({ content: `
      #hud-captions { position:absolute; inset-inline:8px; bottom:10rem; display:grid; justify-items:center; }
      #hud-captions > div { background:#121821; color:#fff; border-radius:6px; padding:5px 12px; }
    ` });
  }

  const settingsVersion = await ev(async () => (await import('/src/settings/Settings.ts')).SETTINGS_VERSION);
  const vision = $('#set-color-vision');
  const contrast = $('[data-toggle="highContrast"]');
  async function change(mode, high) {
    await ev(() => window.game.togglePhone(true));
    await $('#phone [data-a="settings"]').click();
    await vision.selectOption(mode);
    await contrast.setChecked(high);
    if (high) {
      await checkContrast('#settings .set-row span', '#settings .menu-panel');
      await checkContrast('#set-color-vision');
      await checkContrast('#settings [data-act="defaults"]');
    }
    assert.deepEqual(await ev(() => {
      const { v, colorVision, highContrast, bindings, reducedMotion } = JSON.parse(localStorage['prague-life-settings']);
      return { v, colorVision, highContrast, bindings, reducedMotion };
    }), { v: settingsVersion, colorVision: mode, highContrast: high, bindings: { KeyW: 'KeyI' }, reducedMotion: true });
    await $('#settings [data-act="close"]').click();
    await ev(() => window.game.togglePhone(false));
  }

  function luminance(css) {
    const rgb = css.match(/\d+/g).slice(0, 3).map(Number);
    return rgb.reduce((sum, channel, i) => {
      const c = channel / 255;
      return sum + (c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4) * [.2126, .7152, .0722][i];
    }, 0);
  }
  async function checkContrast(text, panel = text) {
    const [fg, bg] = await $(text).first().evaluate((el, sel) => [
      getComputedStyle(el).color, getComputedStyle(document.querySelector(sel)).backgroundColor,
    ], panel);
    assert.match(bg, /^rgb\(/, `${panel}: pozadí musí být neprůhledné`);
    const [hi, lo] = [luminance(fg), luminance(bg)].sort((a, b) => b - a);
    assert.ok((hi + .05) / (lo + .05) >= 4.5, `${text}: ${fg} / ${bg}`);
  }
  const modes = baseline ? [['main', 'off', false]] : [
    ['off', 'off', false], ['protanopia', 'protanopia', false], ['deuteranopia', 'deuteranopia', false],
    ['tritanopia', 'tritanopia', false], ['kontrast', 'off', true],
    ['protanopia-kontrast', 'protanopia', true], ['tritanopia-kontrast', 'tritanopia', true],
    ['kombinace', 'deuteranopia', true],
  ];
  let ref;
  for (const [name, mode, high] of modes) {
    const active = mode !== 'off' || high;
    if (!baseline) {
      await change(mode, high);
      assert.equal(await $('body').getAttribute('data-color-vision'), mode);
    }
    if (liveCaptions) {
      await ev(() => {
        const g = window.game, captions = g.audio.captions, now = performance.now();
        captions.enabled = true;
        captions.emit('speech', 'nav.say.route', now, { params: { dist: '1 km' } });
        g.soundCaptionHud.update(g.camera, g.outdoors, now);
      });
      await $('#hud-captions > div').first().waitFor({ state: 'visible' });
    }
    const stats = await ev(() => {
      const g = window.game;
      g.maps.drawMini();
      g.renderer.render(g.scene, g.camera);
      const { calls, triangles } = g.renderer.info.render;
      return { calls, triangles };
    });
    ref ??= stats;
    assert.deepEqual(stats, ref);
    console.log(name, stats);
    if (active) {
      await checkContrast('#hud-mission', '#hud-top-right');
      await checkContrast('#hud-money', '#hud-top-right');
      await checkContrast('#hud-energy-value', '#hud-top-right');
      await checkContrast('#hud-help');
      for (const [kind, border] of [['good', 'double'], ['bad', 'dashed']]) {
        assert.equal(await $(`.notify.${kind}`).evaluate(el => getComputedStyle(el).borderLeftStyle), border);
      }
      await checkContrast('#hud-captions > div');
      assert.equal(await $('#hud-captions > div').first().evaluate(el => getComputedStyle(el).backgroundColor),
        high ? 'rgb(0, 0, 0)' : 'rgb(16, 21, 28)');
    }
    await shot(name, 'hud');

    await ev(() => window.game.toggleMap(true));
    if (!baseline) {
      const expected = active ? await ev(async ([mode, high]) => {
        const { accessiblePalette } = await import('/src/ui/a11yPalette.ts');
        const { goal, mission } = accessiblePalette(mode, high);
        return [goal, mission];
      }, [mode, high]) : ['#f5bcff', '#f5bcff'];
      const fills = await ev(({ personal, target, expected }) => {
        const m = window.game.maps, c = document.getElementById('bigmap-canvas'), g = c.getContext('2d');
        return [personal, target].map(([x, z], i) => {
          const cx = Math.round((x - m.pan.x) * m.scaleBig() + c.width / 2);
          const cy = Math.round((z - m.pan.z) * m.scaleBig() + c.height / 2);
          const data = g.getImageData(cx - 5, cy - 5, 11, 11).data;
          const rgb = expected[i].slice(1).match(/../g).map(h => parseInt(h, 16));
          return data.some((_, j) => j % 4 === 0 && rgb.every((v, k) => data[j + k] === v));
        });
      }, { personal, target, expected });
      assert.deepEqual(fills, [true, true], `${name}: výplně vlastního cíle a mise na mapě`);
    }
    if (active) {
      assert.equal(await $('#bigmap-legend svg.map-line-key').count(), 4);
      assert.match(await $('#bigmap-legend').textContent(), /vlastní cíl\s*cíl mise/);
      await checkContrast('#bigmap-legend');
      await checkContrast('#bigmap [aria-pressed="true"]');
      await $('#bigmap').getByRole('button', { name: /pěšky/ }).waitFor();
    }
    await shot(name, 'mapa');
    await ev(() => window.game.toggleMap(false));

    if (active) {
      await ev(() => window.game.togglePhone(true));
      await checkContrast('#phone .app');
      if (name === 'kombinace') await shot(name, 'telefon');
      await ev(() => window.game.togglePhone(false));
    }
  }
  if (!baseline) {
    await open(); // Hra po obnovení načte obě volby bez dalšího zásahu.
    assert.equal(await $('body').getAttribute('data-color-vision'), 'deuteranopia');
    assert.ok(await $('body').evaluate(el => el.classList.contains('high-contrast-ui')));
    await $('#settings-btn').click();
    assert.equal(await vision.inputValue(), 'deuteranopia');
    assert.ok(await contrast.isChecked());
    await $('#set-action').selectOption('KeyW');
    assert.equal(await $('#set-key').inputValue(), 'KeyI');
    assert.ok(await $('[data-toggle="reducedMotion"]').isChecked());
    await $('#set-lang').selectOption('en');
    await page.getByLabel('Colour vision palette').waitFor();
    await page.getByLabel('High-contrast interface').waitFor();
    await $('#settings [data-act="defaults"]').click();
    assert.equal(await vision.inputValue(), 'off');
    assert.equal(await contrast.isChecked(), false);
    assert.equal(await $('body').evaluate(el => el.classList.contains('accessible-colors')), false);
  }
  assert.deepEqual(errors, []);
  console.log('✓ bez chyb v konzoli');
} finally {
  await browser.close();
}
