import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const baseline = process.argv.includes('--baseline');
const renderOnly = process.argv.includes('--render-only');
const out = process.env.SMICHOV_SHOTS;
const views = [
  ['dolni', ...toLocal(50.070503, 14.411086), 168, 0], // kamera 10 z auditu IV
  ['horni', ...toLocal(50.07048, 14.41080), 144, 9],
];
const browser = await launchBrowser({ longRun: true });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.clock.setFixedTime(new Date('2026-12-11T12:00:00+01:00'));
  const url = gameUrl({ title: true });
  url.searchParams.set('quality', 'medium');
  await page.goto(url.href);
  console.log(await checkRenderer(page));
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 60000 * T });
  if (await page.locator('#title-modes').isHidden()) await page.click('[aria-controls="title-modes"]');
  await page.click('[data-mode="real-life"]');
  await startGame(page);
  await page.waitForFunction(() => window.game?.started, null, { timeout: 30000 * T });
  await page.evaluate(() => {
    const g = window.game;
    g.hud.notify = () => {};
    document.querySelectorAll('#hud, #minimap, .hud').forEach(e => { e.style.visibility = 'hidden'; });
    g.city.weather.force('clear', 999, true);
    g.city.weather.snowCover = g.city.weather.wet = 0;
  });

  for (const [view, ...camera] of views) {
    await page.evaluate(([x, z, azimuth, pitch]) => {
      const g = window.game, yaw = (180 - azimuth) * Math.PI / 180;
      g.player.spawn(x, z, yaw);
      g.player.avatar.root.visible = false;
      g.rig.yaw = yaw;
      g.rig.update = () => {
        const eyeY = g.collision.groundAt(x, z).y + 1.7;
        g.camera.position.set(x, eyeY, z);
        g.camera.lookAt(x + Math.sin(yaw) * 10, eyeY - Math.tan(pitch * Math.PI / 180) * 10, z + Math.cos(yaw) * 10);
      };
    }, camera);
    await page.waitForFunction(() => {
      const g = window.game, p = g.camera.position, { missing, total } = g.world.missingAround(p.x, p.z);
      return total && !missing && !g.world.pendingApply && g.world.lodDone && !g.terrain.uploading && !g.detail.busy;
    }, null, { timeout: 60000 * T });
    await waitForSim(page, 3, Math.max(30_000, (3) * 6000));
    const stats = await page.evaluate(() => {
      const g = window.game, info = g.renderer.info.render, { x, y, z } = g.camera.position;
      const coast = { calls: 0, tris: 0 };
      const hooks = [...g.embankments.chunks.values()].map(({ mesh }) => {
        const before = mesh.onBeforeRender, after = mesh.onAfterRender;
        let calls = 0, tris = 0;
        mesh.onBeforeRender = () => { calls = info.calls; tris = info.triangles; };
        mesh.onAfterRender = () => { coast.calls += info.calls - calls; coast.tris += info.triangles - tris; };
        return () => { mesh.onBeforeRender = before; mesh.onAfterRender = after; };
      });
      g.renderer.render(g.scene, g.camera);
      for (const restore of hooks) restore();
      return { calls: info.calls, tris: info.triangles, coast, eye: y, dem: g.terrain.heightAt(x, z),
        floor: g.collision.groundAt(x, z).y, fallback: g.multiDrawFallback.active };
    });
    console.log('SMICHOV_RENDER', view, JSON.stringify(stats));
    assert.ok(stats.coast.calls > 0);
    assert.ok(Math.abs(stats.eye - stats.floor - 1.7) < 0.02);
    if (!baseline) {
      const expected = view === 'dolni' ? 3.32 : 7.05; // DMR 5G u obou stanovišť nad herním y = 0
      assert.ok(Math.abs(stats.floor - expected) < 0.42, 'Niveleta musí odpovídat dolní a horní ploše.');
    }
    if (out) {
      mkdirSync(out, { recursive: true });
      await page.screenshot({ path: `${out}/${view}-${baseline ? 'main' : 'vysledek'}.jpg`, type: 'jpeg', quality: 91 });
    }
  }

  if (!renderOnly) {
    const inspection = await page.evaluate(async () => {
      const { promenadeTiles, quayProfile } = await import('/src/world/promenades.ts');
      const { shoreSpans } = await import('/src/world/embankment.ts');
      const g = window.game, col = g.collision;
      const river = g.world.base.water.find(w => w.id === 19221);
      const spans = [...promenadeTiles(river, shoreSpans, () => false).values()].flat().filter(s => s.width === 14);
      const at = (s, station, toInset) => {
        const { a, b, width } = s, t = (station - a.s) / (b.s - a.s);
        const mix = (x, y) => x + (y - x) * t;
        const A = quayProfile(a, width), B = quayProfile(b, width);
        const d = toInset(mix(A.front, B.front), mix(A.back, B.back));
        return [mix(a.x, b.x) + mix(a.nx, b.nx) * d, mix(a.z, b.z) + mix(a.nz, b.nz) * d];
      };
      const path = (points, avoidWall) => {
        let prev, blocked = 0, maxStep = 0, maxSink = 0, start;
        for (const [x, z] of points) {
          const ground = col.groundAt(x, z, prev);
          const walk = col.crownAt(x, z, prev ?? Infinity);
          if (ground.water || walk === undefined) throw Error(`Chybí pochozí plocha u ${x}, ${z}.`);
          maxSink = Math.max(maxSink, walk - ground.y);
          if (avoidWall && col.resolve(x, z, 0.35, ground.y).hit) blocked++;
          if (prev === undefined) start = ground.y;
          else maxStep = Math.max(maxStep, Math.abs(ground.y - prev));
          prev = ground.y;
        }
        return { start, end: prev, maxStep, maxSink, blocked };
      };
      const track = (front, back) => spans.filter(s => s.a.z < 2004 && s.b.z > 1875).flatMap(s => [0.2, 0.5, 0.8].map(t =>
        at(s, s.a.s + (s.b.s - s.a.s) * t, (f, b) => f * front + (b - f) * back)));
      const accesses = spans.filter(s => s.access);
      const passage = [...new Set(accesses.map(s => s.access.head))].map(head => {
        const sections = accesses.filter(s => s.access.head === head), { toe, steps } = sections[0].access;
        const start = head + 1.5 * Math.sign(head - toe);
        const point = (station, inset) => at(sections.find(s => s.a.s <= station && s.b.s >= station), station, f => f + inset);
        const n = Math.ceil(Math.abs(toe - start) * 5), points = [];
        for (let d = 0.9; d >= -1; d -= 0.2) points.push(point(start, d));
        for (let i = 1; i <= n; i++) points.push(point(start + ((toe - start) * i) / (n + .01), -1));
        return { steps, ...path(points, true) };
      });
      return { lower: path(track(.43, 0), true), upper: path(track(1, .66), true), passage };
    });
    console.log('SMICHOV_WALK', JSON.stringify(inspection));
    assert.ok(inspection.passage.some(p => p.steps === 0));
    assert.ok(inspection.passage.some(p => p.steps > 0));
    for (const lane of [inspection.lower, inspection.upper, ...inspection.passage]) {
      assert.equal(lane.blocked, 0, 'Trasa musí zůstat průchozí.');
      assert.ok(lane.maxStep < 0.65, 'Pochozí plocha musí navazovat.');
      assert.ok(lane.maxSink < 0.02, 'Kolize nesmí být pod pochozí plochou.');
    }
    for (const p of inspection.passage) assert.ok(p.start - p.end > 0.6);
  }
  assert.deepEqual(errors, [], 'Chyby v konzoli');
  console.log('✓ Bez chyb v konzoli.');
} finally {
  await browser.close();
}
