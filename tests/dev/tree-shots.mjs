// Spadlý strom z výšky očí v Ultra, vedle živých stromů: GAME_URL=http://localhost:5174/ node tests/dev/tree-shots.mjs [složka] [--season=leto,zima] [--quality=ultra] [--weather=wind|rain|snow]
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { startGame } from '../lib/start-game.mjs';
import { checkRenderer, launchBrowser } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { setQuality } from './lib/quality.mjs';

const arg = (name, value) => process.argv.find(a => a.startsWith(`--${name}=`))?.split('=')[1] ?? value;
const dir = process.argv.slice(2).find(a => !a.startsWith('--')) ?? 'test-results/tree-shots';
const quality = arg('quality', 'ultra'), seasons = arg('season', 'leto,zima').split(','), weather = arg('weather', 'wind');
const DATE = { leto: [2026, 7, 15], podzim: [2026, 10, 20], zima: [2026, 1, 15] };
mkdirSync(dir, { recursive: true });
const browser = await launchBrowser({ longRun: true });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' }), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page, DATE[seasons[0]]);
  await page.goto(process.env.GAME_URL ?? 'http://localhost:5174');
  await startGame(page, { buttonTimeout: 180000 });
  await checkRenderer(page);
  await page.addStyleTag({ content: '#toasts, #hud, #minimap, .hud, #first-start, #first-start-night { display: none !important }' });
  await page.waitForFunction(() => window.game.roads.graph, null, { timeout: 120000 });
  await setQuality(page, quality);
  // Mezi snímky běží simulace po pevných krocích bez kreslení.
  await page.evaluate(() => {
    const g = window.game, render = g.view.render.bind(g.view);
    window.steps = n => { g.view.render = () => {}; for (let i = 0; i < n; i++) g.stepFrame(33); g.view.render = render; };
    g.time.paused = true; g.city.realWeather = false; g.player.avatar.root.visible = false;
    g.view.render = () => {};
  });
  for (const season of seasons) {
    await page.evaluate(({ date, weather }) => {
      const g = window.game;
      g.time.setDate(...date); g.time.seconds = 12 * 3600;
      g.city.weather.force('wind', 48, true);
      g.player.spawn(-160, -245, 0);
      g.technical.seedNext(1);
      g.technical.act('technical:tree');
      // Výjezd vyžaduje vítr, déšť nebo sníh přijde až po něm.
      if (weather !== 'wind') g.city.weather.force(weather, 48, true);
      const a = g.technical.call;
      if (!a) throw Error('Výjezd nebyl přijat');
      // Stranou od kmene, aby hráč nestál v záběru; okolí se načte kolem něj.
      g.player.spawn(a.target.x + 7 * Math.sin(a.prop.rotation.y), a.target.z + 7 * Math.cos(a.prop.rotation.y), 0);
      window.steps(30);
    }, { date: DATE[season], weather });
    if (quality === 'ultra') await page.waitForFunction(() => window.game.technical.call.detail, null, { timeout: 60000 });
    for (const [view, step, eye, look] of [
      ['cely', 0, [0.6, 1.65, 4], [-0.4, 0.4, 0]], ['lom', 0, [1.9, 1.5, 1.7], [-0.4, 0.3, 0], true], ['koruna', 0, [-2.6, 1.65, -4], [-1.8, 0.4, 0]],
      ['rozrezany', 1, [0.6, 1.65, -4], [-0.2, 0.2, 0.3]], ['rez', 1, [1.1, 1.2, -1.7], [-0.1, 0.2, 0]],
    ]) {
      const info = await page.evaluate(({ step, eye, look, root }) => {
        const g = window.game, m = g.technical, a = m.call;
        if (step && !a.mission.step) {
          // Dlouhou práci odpočítá výjezd po sekundě, hráč při ní stojí u kmene.
          const at = { ...g.player.pos };
          g.player.spawn(a.target.x, a.target.z, 0);
          m.holding = true;
          for (let s = 0; s < 900 && !m.call.mission.step; s++) m.update(1);
          g.player.spawn(at.x, at.z, 0);
        }
        if (a.mission.step !== step) throw Error('Krok práce ' + a.mission.step);
        const h = a.prop.rotation.y, y = a.prop.position.y, half = root ? Math.max(1.5, Math.min(3.5, (a.width - 3) / 2)) : 0;
        const at = ([x, up, z]) => ({ x: a.target.x + (x + half) * Math.cos(h) + z * Math.sin(h), y: y + up, z: a.target.z - (x + half) * Math.sin(h) + z * Math.cos(h) });
        const c = at(eye), l = at(look);
        g.rig.update = () => { g.camera.position.set(c.x, c.y, c.z); g.camera.lookAt(l.x, l.y, l.z); };
        // Dřevo u kmene musí ležet na zemi: nejnižší bod v každém díle proti terénu (dlažba je asi 5 cm nad ním).
        const wood = g.scene.getObjectByName('fallen-tree-wood'), gaps = [Infinity, Infinity, Infinity];
        if (wood) {
          wood.updateWorldMatrix(true, false);
          const p = wood.geometry.attributes.position, w = wood.geometry.attributes.aWood, v = g.camera.position.clone(), span = Math.max(1.5, Math.min(3.5, (a.width - 3) / 2));
          for (let i = 0; i < p.count; i++) {
            if (w.getX(i) < 0.19 || w.getY(i) > 0) continue;
            const k = Math.min(2, Math.max(0, Math.floor((span - p.getX(i)) / (2 * span) * 3)));
            v.fromBufferAttribute(p, i).applyMatrix4(wood.matrixWorld);
            gaps[k] = Math.min(gaps[k], v.y - g.terrain.heightAt(v.x, v.z));
          }
        }
        g.player.workPose = null; g.player.avatar.root.visible = false;
        // Navigační šipky míří na strom a na snímku by ho zakryly.
        const line = g.scene.getObjectByName('nav-line');
        if (line) line.material.visible = false;
        window.steps(3);
        for (let i = 0; i < 3; i++) g.stepFrame(33);
        return { gaps: gaps.map(x => Number.isFinite(x) ? +x.toFixed(3) : null), tilt: [a.prop.rotation.x, a.prop.rotation.z].map(x => +x.toFixed(3)), detail: !!a.detail, prop: a.prop.visible, wet: +g.city.weather.wet.toFixed(2), snow: +g.city.weather.snowCover.toFixed(2), width: a.width, calls: g.renderer.info.render.calls, triangles: g.renderer.info.render.triangles };
      }, { step, eye, look, root: view === 'lom' });
      await page.screenshot({ path: `${dir}/${quality}-${season}${weather === 'wind' ? '' : '-' + weather}-${view}.png` });
      console.log(season, view, JSON.stringify(info));
      for (const gap of info.gaps) assert.ok(gap === null || (gap > -0.04 && gap < 0.085), 'Kmen neleží na zemi: ' + info.gaps);
      assert.equal(info.detail, quality === 'ultra');
      assert.equal(info.prop, quality !== 'ultra');
    }
    // Zrušený výjezd po sobě nenechá strom.
    assert.equal(await page.evaluate(() => { const g = window.game; g.technical.act('technical:cancel'); return !!g.scene.getObjectByName('fallen-tree-wood'); }), false);
  }
  assert.deepEqual(errors, []);
  console.log('Spadlý strom: konzole bez chyb.');
} finally { await browser.close(); }
