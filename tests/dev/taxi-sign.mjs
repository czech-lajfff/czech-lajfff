// Maiselova u náměstí Franze Kafky. Obě strany téže tabule a odstup od řady aut.
import assert from 'node:assert/strict';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';
import { fullShot, setBlind } from '../lib/blind-run.mjs';

const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(process.env.GAME_URL ?? 'http://localhost:5173/?quality=medium');
  await startGame(page, { buttonTimeout: 240000 });
  await checkRenderer(page);
  await setBlind(page, true);
  await page.waitForFunction(() => window.game.taxi.stands.postMeshes.has('franz-kafka'), null, { timeout: 120000 });
  const info = await page.evaluate(async () => {
    const g = window.game, stands = g.taxi.stands, stand = stands.get('franz-kafka');
    const { x, z, h } = stands.postMeshes.get(stand.data.id);
    g.time.seconds = 13 * 3600;
    g.time.paused = true;
    g.city.weather.force('clear', 999, true);
    const anchor = stand.slots[0];
    g.player.spawn(anchor.x + 2 * Math.cos(h) + 6 * Math.sin(h), anchor.z - 2 * Math.sin(h) + 6 * Math.cos(h), h);
    await g.waitSim(1);
    const slot = stand.slots[0], graph = g.roads.graph.d;
    const way = graph.edges.way[slot.edge];
    const clearance = Math.hypot(x - slot.roadX, z - slot.roadZ) - graph.ways.w[way] / 2;
    const gaps = stand.slots.map(s => {
      const dx = x - s.x, dz = z - s.z;
      const along = Math.abs(dx * Math.sin(s.heading) + dz * Math.cos(s.heading));
      const across = Math.abs(dx * Math.cos(s.heading) - dz * Math.sin(s.heading));
      return Math.hypot(Math.max(0, along - 2.35), Math.max(0, across - 0.91));
    });
    // Kolizní obálka chodce po celé délce dvou metrů na obě strany od sloupu.
    const clearWalk = offset => {
      for (let i = -10; i <= 10; i++) {
        const px = slot.roadX + (graph.ways.w[way] / 2 + offset) * Math.cos(h) + i * 0.2 * Math.sin(h);
        const pz = slot.roadZ - (graph.ways.w[way] / 2 + offset) * Math.sin(h) + i * 0.2 * Math.cos(h);
        if (!g.collision.freeSpot(px, pz, 0.4, 0)) return false;
      }
      return true;
    };
    const walk = [0.45, 1.1, 1.45].filter(clearWalk);
    let pathGap = Infinity;
    for (const src of g.peds.sources.query(x, z, 10)) for (const { pts } of src.paths ?? []) {
      for (let i = 2; i < pts.length; i += 2) {
        const dx = pts[i] - pts[i - 2], dz = pts[i + 1] - pts[i - 1];
        const ax = x - pts[i - 2], az = z - pts[i - 1];
        const t = Math.max(0, Math.min(1, (ax * dx + az * dz) / (dx * dx + dz * dz || 1)));
        pathGap = Math.min(pathGap, Math.hypot(ax - t * dx, az - t * dz));
      }
    }
    return { x, z, clearance, gaps, walk, pathGap, flags: graph.ways.flags[way], forward: stand.layout.forward };
  });
  console.log(info);
  for (const [view, distance, height] of [['front', 1.15, 2.16], ['back', -1.15, 2.16], ['street', 5, 6]]) {
    await page.evaluate(async ([distance, height]) => {
      // Kamera se řídí stáním, aby šlo porovnat i změnu umístění sloupu.
      const g = window.game, slot = g.taxi.stands.get('franz-kafka').slots[0], h = slot.heading;
      const x = slot.x + 1.8 * Math.cos(h), z = slot.z - 1.8 * Math.sin(h), y = g.collision.groundAt(x, z).y;
      g.rig.update = () => {
        g.camera.position.set(x + Math.sin(h) * distance, y + height, z + Math.cos(h) * distance);
        g.camera.lookAt(x, y + (height > 3 ? 0 : 2.16), z);
      };
      await g.waitSim(0.2);
    }, [distance, height]);
    await fullShot(page, (process.env.SHOT_DIR ?? 'test-results/taxi-sign') + '/' + view + '.jpg', true);
  }
  assert.ok(info.clearance > 0.055 && info.gaps.every(d => d > 0.055));
  assert.ok(info.walk.includes(1.1), 'Po chodníku musí jít projít bez úhybu.');
  assert.ok(Number.isFinite(info.pathGap) && info.pathGap > 0.4 + 0.055, 'Pěší trasa musí minout sloup.');
  assert.deepEqual(errors, []);
} finally { await browser.close(); }
