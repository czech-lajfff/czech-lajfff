// Žižkov: stejný pohled na main (--baseline) a na větvi, plus kontrola skutečně vykresleného
// farProxy a jeho nahrazení přesným modelem. GAME_URL=… node tests/dev/sv-prokop.mjs [adresář] [--baseline]
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { checkRenderer, launchBrowser, T } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const args = process.argv.slice(2);
const baseline = args.includes('--baseline');
const out = args.find((s) => !s.startsWith('--')) ?? 'test-results/sv-prokop';
mkdirSync(out, { recursive: true });

const frame = (u, v) => [2095.67 + u * Math.cos(0.19) - v * Math.sin(0.19), 377.68 + u * Math.sin(0.19) + v * Math.cos(0.19)];
const tower = frame(-22.27, 0.05);
const vitkov = toLocal(50.0881, 14.4497);
const riegrovy = toLocal(50.08123, 14.44373);
// Název, poloha očí, výška nad terénem, kam míří (x, z a výška nad patou kostela).
const views = [
  ['namesti', frame(-46, 1.8), 1.7, tower, 8.5],
  ['seifertova', frame(-40, -34), 1.7, tower, 27],
  ['vitkov', vitkov, 14, tower, 43],
  ['riegrovy-sady', riegrovy, 18, tower, 35],
  ['nad-zizkovem', frame(-156, 139), 155, frame(-5, 0), 28],
];

const b = await launchBrowser();
try {
  const page = await b.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const date = [2026, 6, 15];
  await fixClock(page, date);
  const url = new URL(process.env.GAME_URL ?? 'http://localhost:5174/');
  url.searchParams.set('quality', 'medium');
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 });
  await startGame(page);
  await page.evaluate((date) => {
    const g = window.game;
    g.time.setDate(...date); g.time.seconds = 15 * 3600; g.time.paused = true;
    g.city.weather.force('clear', 48, true);
    g.hud.notify = () => {};
    document.querySelectorAll('#hud, #minimap, .hud').forEach((e) => { e.style.visibility = 'hidden'; });
  }, date);

  const aim = (view, movePlayer) => page.evaluate(([[, [x, z], eye, [tx, tz], top], [cx, cz], movePlayer]) => {
    const g = window.game;
    if (movePlayer) g.player.spawn(x, z, Math.atan2(tx - x, tz - z));
    g.rig.update = () => {
      g.camera.position.set(x, g.terrain.heightAt(x, z) + eye, z);
      g.camera.lookAt(tx, g.terrain.heightAt(cx, cz) + top, tz);
      g.player.avatar.root.visible = false;
    };
  }, [view, frame(0, 0), movePlayer]);
  const settle = () => waitForSim(page, 0.6, 30_000);

  // Pohled na věž z Vítkova, ale stream ještě zůstává u počátečního Starého Města.
  if (!baseline) {
    await aim(views[2], false);
    await settle();
    const result = await page.evaluate(([x, z]) => {
      const g = window.game, l = g.landmarks, entry = l.farProxies.get('svProkop');
      if (!entry || entry.hidden || l.towerOrigin('svProkop') !== undefined) return null;
      const p = entry.center.clone().set(x, entry.center.y + 23, z).project(g.camera);
      const r = g.renderer, gl = r.getContext(), w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
      const px = Math.round((p.x * 0.5 + 0.5) * w), py = Math.round((p.y * 0.5 + 0.5) * h);
      if (p.z >= 1 || px < 48 || px > w - 48 || py < 80 || py > h - 80) return null;
      const read = () => {
        r.render(g.scene, g.camera);
        const pixels = new Uint8Array(96 * 160 * 4);
        gl.readPixels(px - 48, py - 80, 96, 160, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        return pixels;
      };
      const a = read();
      l.batches.setVisible(entry, false);
      const b = read();
      l.batches.setVisible(entry, true);
      let changed = 0;
      for (let i = 0; i < a.length; i += 4) {
        if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 36) changed++;
      }
      return changed;
    }, tower);
    assert.ok(result > 50, `Silueta před načtením Žižkova: ${result} změněných pixelů`);
    console.log(`✓ Vítkov: vzdálený zástupce mění ${result} px v okolí vrcholu věže`);
  }

  for (const view of views) {
    await aim(view, true);
    await page.waitForFunction(() => {
      const g = window.game, p = g.player.pos, w = g.world;
      return w.stats.farMs > 0 && w.isAreaLoaded(p.x, p.z, 450) && w.lodPending === 0 && w.pendingApply === 0 && !g.terrain.uploading;
    }, null, { timeout: 80_000 * T });
    if (!baseline) await page.waitForFunction(() => {
      const l = window.game.landmarks;
      return Number.isFinite(l.towerOrigin('svProkop')) && l.farProxies.get('svProkop')?.hidden;
    }, null, { timeout: 30_000 * T });
    await settle();
    await page.screenshot({ path: `${out}/${view[0]}.jpg`, type: 'jpeg', quality: 90 });
    const data = await page.evaluate(([baseline, [x, z]]) => {
      const g = window.game, l = g.landmarks, r = g.renderer, info = r.info, sm = r.shadowMap;
      const original = sm.render;
      let shadowCalls = 0, shadowTris = 0;
      sm.render = function (...args) {
        const { calls, triangles } = info.render;
        original.apply(this, args);
        shadowCalls = info.render.calls - calls; shadowTris = info.render.triangles - triangles;
      };
      const read = () => {
        r.render(g.scene, g.camera);
        return [info.render.calls - shadowCalls, info.render.triangles - shadowTris, shadowCalls, shadowTris];
      };
      try {
        const scene = read();
        if (baseline) return { scene };
        const entry = l.batches.withLod.find((e) => Math.hypot(e.matrix.elements[12] - x, e.matrix.elements[14] - z) < 0.05);
        if (!entry || entry.hidden || entry.handoff) throw new Error('Chybí přesný model po přechodu ze zástupce');
        l.batches.setVisible(entry, false);
        const without = read();
        l.batches.setVisible(entry, true);
        return { scene, lod: entry.level, model: scene.map((v, i) => v - without[i]) };
      } finally {
        sm.render = original;
      }
    }, [baseline, frame(0, 0)]);
    console.log(view[0], JSON.stringify(data));
    if (!baseline) {
      assert.ok(data.model[1] > 0 && data.model[1] <= 3000, 'Model se musí vykreslit a vejít do 3 000 trojúhelníků');
      assert.ok(data.model[0] <= 1, 'Geometrie kostela musí být v jedné stávající dávce');
    }
  }
  assert.deepEqual(errors, [], 'Chyby v konzoli');
  console.log('✓ Bez chyb v konzoli');
} finally {
  await b.close();
}
