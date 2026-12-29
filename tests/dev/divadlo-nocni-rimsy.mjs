// Kamery nočního auditu #415 (Z04, Z02) a denního auditu (D05, stejně jako nd-galerie).
// npm run verify:browser -- divadlo-nocni-rimsy
// Pro samostatný běh proti main přidej --baseline; první poziční argument je adresář snímků.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const out = process.argv.slice(2).find(a => !a.startsWith('--')) ?? 'test-results/divadlo-nocni-rimsy';
const only = process.argv.find(a => a.startsWith('--only='))?.slice(7).split(',');
const baseline = process.argv.includes('--baseline');
const night = [2026, 12, 15];
const z04 = [50.08139, 14.41182, 50.081, 14.41365, -0.13, 0.4];
const views = [
  ['Z04', z04, night, 23, null],
  ['Z04-LOD1', z04, night, 23, 1],
  ['Z04-LOD2', z04, night, 23, 2],
  ['Masarykovo', [50.07966, 14.41385, 50.08085, 14.41352, -0.14, 0.4], night, 23, null],
  ['D05', [50.0813416, 14.4140339, 50.0806044, 14.4137824, -0.13, 0.08], [2026, 6, 15], 13, null],
  ['Z02', [50.08643, 14.41193, 50.08722, 14.4068, 0.08, 0.4], night, 23, null],
];
mkdirSync(out, { recursive: true });

const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page, night);
  const url = gameUrl();
  url.searchParams.set('quality', 'medium');
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180_000 * T });
  await startGame(page);
  await page.waitForFunction(() => window.game?.started, null, { timeout: 120_000 * T });

  for (const [name, [lat, lon, tLat, tLon, pitch, dist], date, hour, lod] of views) {
    if (only && !only.includes(name)) continue;
    const [x, z] = toLocal(lat, lon), [tx, tz] = toLocal(tLat, tLon);
    const yaw = Math.atan2(tx - x, tz - z);
    await page.evaluate(({ x, z, yaw, pitch, dist, date, hour, lod }) => {
      const g = window.game, w = g.city.weather;
      g.time.setDate(...date); g.time.seconds = hour * 3600; g.time.paused = true;
      g.city.realWeather = false;
      w.force('clear', 48, true); w.wet = 0; w.snowCover = 0;
      g.settings.fov = 62;
      document.querySelectorAll('#hud, #minimap, .hud').forEach(e => { e.style.visibility = 'hidden'; });
      g.player.spawn(x, z, yaw);
      g.player.avatar.root.visible = false;
      g.rig.yaw = yaw; g.rig.pitch = pitch;
      g.rig.targetDistance = g.rig.distance = dist;
      g.rig.target.copy(g.player.pos); g.rig.snap();
      g.landmarks.forceLod = lod;
      g.landmarks.updateLod(g.camera.position, 1);
    }, { x, z, yaw, pitch, dist, date, hour, lod });

    await page.waitForFunction(() => {
      const g = window.game, p = g.player.pos, w = g.world;
      return w.stats.farMs > 0 && w.isAreaLoaded(p.x, p.z, 450) &&
        !w.lodPending && !w.pendingApply && !g.terrain.uploading;
    }, null, { timeout: 60_000 * T });
    await waitForSim(page, 1, Math.max(30_000, (1) * 6000));

    // Z jednoho stavu scény vykreslíme skutečný shader dvakrát. Měníme pouze znaménka barev
    // v dávce, tedy profil, ne albedo. A/B bez časového posunu aut, stínů, vody či počasí.
    const result = await page.evaluate(({ name, baseline, lod, hour }) => {
      const g = window.game, r = g.renderer, gl = r.getContext(), lm = g.landmarks;
      const s = lm.sites.find(s => s.name === 'Národní divadlo');
      const nd = lm.batches.withLod.find(e => e.matrix.elements[12] === s.x && e.matrix.elements[14] === s.z);
      if (name !== 'Z02' && (!nd || nd.handoff || nd.level !== (lod ?? 0))) {
        throw new Error(`${name}: přesný model divadla není v očekávaném LOD (je ${nd?.level}).`);
      }
      const render = () => {
        let shadowCalls, shadowTris;
        const sm = r.shadowMap, orig = sm.render;
        sm.render = function (...args) {
          const info = r.info.render, calls = info.calls, tris = info.triangles;
          orig.apply(this, args);
          shadowCalls = info.calls - calls; shadowTris = info.triangles - tris;
        };
        try { r.render(g.scene, g.camera); } finally { sm.render = orig; }
        const { calls, triangles } = r.info.render;
        const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
        const buf = new Uint8Array(w * h * 4);
        gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, buf);
        return { buf, counts: { calls, triangles, shadowCalls, shadowTris } };
      };
      const a = render();
      if (baseline) return { budget: a.counts };
      const proxy = lm.farProxies.get('nationalTheatre');
      const ranges = new Map();
      for (const entry of (name === 'Z02' && !nd ? [proxy] : [nd, proxy])) {
        if (!entry) throw new Error('Chybí model nebo vzdálený zástupce divadla.');
        const markedLevels = new Set();
        for (const slot of entry.slots) slot.inst.forEach((instance, level) => {
          if (!instance) return;
          const { mesh } = instance.batch;
          const { vertexStart, vertexCount } = mesh.getGeometryRangeAt(instance.geo);
          const size = mesh.geometry.attributes.color.itemSize;
          const range = [vertexStart * size, (vertexStart + vertexCount) * size];
          const defines = mesh.material.defines;
          if (!('NIGHT_VARIANT' in defines) || ('NIGHT_ON' in defines) !== (hour !== 13)) {
            throw new Error(`${name}: chybná denní/noční varianta dávky.`);
          }
          if (mesh.geometry.attributes.color.array.subarray(...range).some(c => c < 0)) markedLevels.add(level);
          if (!ranges.has(mesh)) ranges.set(mesh, []);
          ranges.get(mesh).push(range);
        });
        if (markedLevels.size !== entry.levels) throw new Error('Chybí značky v některém LOD nebo v zástupci.');
      }
      const restore = [];
      const meshes = new Set([...lm.batches.all.map(b => b.mesh), ...ranges.keys()]);
      for (const mesh of meshes) {
        const col = mesh.geometry.attributes.color;
        if (!col) continue;
        const arr = col.array, negative = [];
        for (let i = 0; i < arr.length; i++) if (arr[i] < 0) {
          if (!ranges.get(mesh)?.some(([start, end]) => i >= start && i < end)) {
            throw new Error('Značka divadla zasáhla jinou památku.');
          }
          negative.push(i);
          arr[i] = -arr[i];
        }
        if (negative.length) { restore.push([col, negative]); col.needsUpdate = true; }
      }
      let b;
      try { b = render(); }
      finally {
        for (const [col, indices] of restore) {
          for (const i of indices) col.array[i] = -col.array[i];
          col.needsUpdate = true;
        }
      }
      const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
      let changed = 0, brighter = 0, darker = 0, foreground = 0;
      for (let i = 0; i < a.buf.length; i += 4) {
        const d = 0.2126 * (a.buf[i] - b.buf[i]) + 0.7152 * (a.buf[i + 1] - b.buf[i + 1]) +
          0.0722 * (a.buf[i + 2] - b.buf[i + 2]);
        if (d > 12) brighter++;
        if (d < -12) darker++;
        if (Math.abs(d) > 2) {
          changed++;
          if (Math.floor(i / 4 / w) < 0.27 * h) foreground++;
        }
      }
      return { changed, brighter, darker, foreground, night: g.flood.uFloodNight.value, fallback: g.multiDrawFallback.active, budget: a.counts, neutralBudget: b.counts };
    }, { name, baseline, lod, hour });
    console.log(name, JSON.stringify(result));
    if (!baseline) {
      assert.deepEqual(result.budget, result.neutralBudget, `${name}: rozpočet s profilem a bez něj`);
      if (name.startsWith('Z04') || name === 'Masarykovo') {
        assert.ok(result.brighter > 100 && result.darker > 1000, `${name}: jasné hrany a tmavší plochy`);
        if (name.startsWith('Z04')) assert.equal(result.foreground, 0, `${name}: popředí mostu se nemění`);
      } else {
        assert.equal(result.changed, 0, `${name}: kontrolní pohled beze změny`);
      }
      assert.equal(result.night === 0, hour === 13, `${name}: denní/noční intenzita`);
    }
    await page.waitForFunction(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))));
    await page.screenshot({ path: `${out}/${name}.png` });
  }
  assert.deepEqual(errors, [], 'Chyby v konzoli');
  console.log('✓ Bez chyb v konzoli.');
} finally {
  await browser.close();
}
