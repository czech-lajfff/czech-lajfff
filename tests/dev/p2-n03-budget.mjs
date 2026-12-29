// Stabilní A/B rozpočet dlaždice P2-03. Nezapočítává stínový průchod ani pohyblivé vrstvy.
// Main a davku se spouštějí proti téže URL/snímku; davka přijímá --baseline=main.json.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { installIprLodProbe } from './lib/ipr-lod-block.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const arg = key => process.argv.find(x => x.startsWith(`--${key}=`))?.slice(key.length + 3);
const mode = arg('mode') ?? 'davka';
assert(['main', 'davka'].includes(mode));
const out = resolve(arg('out') ?? `${process.env.HOME}/vysledek/N03/rozpocty/${mode}.json`);
const baselinePath = arg('baseline') ? resolve(arg('baseline')) : null;
const date = [2026, 6, 15], key = '2,2';
mkdirSync(resolve(out, '..'), { recursive: true });
const url = gameUrl();
url.searchParams.set('quality', 'medium');
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await installIprLodProbe(page);
  const errors = [], loaded = new Set();
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('response', r => { if (r.ok() && r.url().includes('/ipr-3d/')) loaded.add(r.url().split('/').pop()); });
  await fixClock(page, date);
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 60_000 * T });
  await startGame(page);
  await page.waitForFunction(() => window.game?.started, null, { timeout: 45_000 * T });
  await clearWeather(page);
  const waitTile = ({ x, z }) => page.waitForFunction(({ x, z }) => {
    const g = window.game;
    return g?.world.isAreaLoaded(x, z, 600) && g.world.pendingApply === 0 && g.world.lodDone &&
      g.buildings.tiles.has('2,2') && !g.terrain.uploading;
  }, { x, z }, { timeout: 90_000 * T });
  const settle = seconds => waitForSim(page, seconds, Math.max(30_000, seconds * 6000));
  const setScene = (hour) => page.evaluate(({ date, hour }) => {
    const g = window.game;
    g.time.setDate(...date); g.time.seconds = hour * 3600; g.time.paused = true;
    g.city.weather.force('clear', 48, true); g.city.weather.snowCover = g.city.weather.wet = 0;
  }, { date, hour });
  const position = async ({ x, z, y, look, hour }) => {
    await setScene(hour);
    if (y === 'plane') {
      await page.evaluate(({ x, z }) => {
        const g = window.game;
        if (g.vehicles.current) g.vehicles.tryExit();
        delete g.rig.update;
        const plane = g.vehicles.vehicles.find(v => v.kind === 'plane');
        if (!plane) throw new Error('Nenašlo se herní letadlo.');
        g.player.spawn(x + 3, z, 0); g.player.setVisible(false); g.vehicles.enter(plane);
        const heading = Math.atan2(1200 - x, 1300 - z);
        plane.heading = heading; plane.pos.set(x, 220, z);
        plane.quat.setFromAxisAngle({ x: 0, y: 1, z: 0, isVector3: true }, heading);
        plane.vel.set(0, 0, 0); plane.airborne = true; plane.throttle = 0;
        g.rig.target.copy(plane.pos); g.rig.snap();
      }, { x, z });
    } else {
      await page.evaluate(({ x, z, y, look }) => {
        const g = window.game;
        if (g.vehicles.current) g.vehicles.tryExit();
        g.player.spawn(x, z, 0); g.player.setVisible(false);
        g.rig.target.copy(g.player.pos); g.rig.snap();
        g.rig.update = () => {
          g.camera.position.set(x, y ?? g.terrain.heightAt(x, z) + 1.65, z);
          g.camera.lookAt(...look);
        };
      }, { x, z, y, look });
    }
    await waitTile({ x, z });
    await settle(2);
  };
  const observe = async (id, view) => {
    await position(view);
    const m = await page.evaluate(key => {
      const g = window.game, r = g.renderer, tile = g.buildings.tiles.get(key), near = tile.meshes;
      const far = window.iprLodBlock(key), range = far.range;
      const animated = [g.people.mesh, g.peds.view?.umbrellas, g.roads.traffic.view.group, g.transitSys.group,
        g.vehicles.group, g.city.geese.mesh, g.city.pigeons.mesh, g.city.skyBirds.mesh].filter(Boolean);
      const vis = near.map(mesh => mesh.visible), farVisible = far.visible;
      const animatedVisible = animated.map(mesh => mesh.visible), auto = r.shadowMap.autoUpdate;
      r.shadowMap.autoUpdate = false; r.shadowMap.needsUpdate = false;
      const draw = () => { r.info.reset(); r.render(g.scene, g.camera); return [r.info.render.calls, r.info.render.triangles]; };
      try {
        animated.forEach(mesh => { mesh.visible = false; });
        draw(); // flush any pending frame before the paired measurement
        const [calls, tris] = draw();
        near.forEach(mesh => { mesh.visible = false; }); far.visible = false;
        const [restCalls, restTris] = draw();
        return {
          calls, tris, tileCalls: calls - restCalls, tileTriangles: tris - restTris,
          nearTriangles: near.reduce((n, mesh) => n + mesh.geometry.index.count / 3, 0),
          lodTriangles: range.indexCount / 3,
          nearVisible: vis, farVisible,
        };
      } finally {
        near.forEach((mesh, i) => { mesh.visible = vis[i]; });
        animated.forEach((mesh, i) => { mesh.visible = animatedVisible[i]; });
        far.visible = farVisible; r.shadowMap.autoUpdate = auto;
      }
    }, key);
    console.log(id, JSON.stringify(m));
    return { id, ...m };
  };
  const rows = [];
  rows.push(await observe('den', { x: 1210, z: 1280, look: [1245, 24, 1250], hour: 13 }));
  rows.push(await observe('noc', { x: 1210, z: 1280, look: [1245, 24, 1250], hour: 22 }));
  rows.push(await observe('dalky', { x: 1360, y: 220, z: 1320, look: [1200, 20, 1300], hour: 13 }));
  rows.push(await observe('hranice', { x: 1220, y: 55, z: 1483, look: [1214, 20, 1510], hour: 13 }));
  rows.push(await observe('letadlo', { x: 1360, y: 'plane', z: 1320, hour: 13 }));

  if (mode === 'davka') assert(loaded.has('t_2_2.bin'), 'Prohlížeč nenačetl IPRZ t_2_2.bin.');
  else assert(!loaded.has('t_2_2.bin'), 'Výchozí sestava main neočekávaně načetla IPR.');
  assert.deepEqual(errors, [], 'Prohlížeč hlásil chybu.');
  let comparison;
  if (baselinePath) {
    assert.equal(mode, 'davka');
    const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
    const before = new Map(baseline.rows.map(row => [row.id, row]));
    comparison = rows.map(row => {
      const base = before.get(row.id);
      assert(base, `V základu chybí bod ${row.id}.`);
      const delta = { tileCalls: row.tileCalls - base.tileCalls, tileTriangles: row.tileTriangles - base.tileTriangles };
      assert.equal(delta.tileCalls, 0, `${row.id}: změna draw callů.`);
      assert(delta.tileTriangles <= 2000, `${row.id}: ${delta.tileTriangles} tris > 2 000.`);
      return { id: row.id, base: { tileCalls: base.tileCalls, tileTriangles: base.tileTriangles },
        branch: { tileCalls: row.tileCalls, tileTriangles: row.tileTriangles }, delta };
    });
  }
  const report = { mode, loaded: [...loaded], rows, comparison };
  writeFileSync(out, JSON.stringify(report, null, 2) + '\n');
} finally {
  await browser.close();
}
