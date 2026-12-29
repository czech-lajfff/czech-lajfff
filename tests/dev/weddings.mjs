// Dvojice pevných záběrů. --baseline: stejné kamery na main bez tvrzení o nové vrstvě.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { checkRenderer, launchBrowser } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const baseline = process.argv.includes('--baseline'), dir = 'test-results/weddings';
mkdirSync(dir, { recursive: true });
const browser = await launchBrowser();
try {
  const errors = [];
  for (const [view, day, hour, eye, target] of [
    ['most', [2026, 6, 13], 5.75, [-817, 97], [-824, 94]],
    ['trh', [2026, 12, 12], 13.0167, [6, 6], [12, -2.2]],
  ]) {
    // Stav trhu se rozhoduje při startu světa, pro každé datum proto nový dokument.
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    await fixClock(page, day);
    await page.goto((process.env.GAME_URL ?? 'http://localhost:5174/') + '?quality=medium');
    await startGame(page, { buttonTimeout: 180000 });
    await checkRenderer(page);
    await page.evaluate(([day, hour, [x, z], [tx, tz]]) => {
      const g = window.game;
      g.time.setDate(...day); g.time.seconds = hour * 3600; g.time.paused = true;
      g.city.weather.force('clear', 999, true);
      g.player.spawn(x, z, 0);
      g.rig.update = () => {
        const y = g.collision.groundAt(x, z).y;
        g.camera.position.set(x, y + 1.65, z);
        g.camera.lookAt(tx, y + 1, tz);
      };
      g.player.avatar.root.visible = false;
      document.querySelectorAll('#hud, #minimap, .hud').forEach(e => e.style.visibility = 'hidden');
    }, [day, hour, eye, target]);
    await page.waitForFunction(([x,z]) => { const g = window.game; return !g.world.missingAround(x,z).missing && !g.world.lodPending && !g.terrain.uploading; }, eye, { timeout: 180000 });
    await waitForSim(page, 1.2, Math.max(30_000, (1.2) * 6000));
    if (!baseline && view === 'trh') await page.waitForFunction(() => {
      const row = window.game.queues.group.list;
      return row.length === 4 && row.every(p => p.target === null);
    }, null, { timeout: 60000 });
    await page.screenshot({path: dir + '/' + view + (baseline ? '-pred' : '-po') + '.jpg', type: 'jpeg', quality: 91});
    if (baseline) { await page.close(); continue; }
    // Dva hlavní průchody téhož snímku. Okolní chodci mají stejné LOD a kamera se nepohne.
    const delta = await page.evaluate(() => {
      const g = window.game, r = g.renderer, mesh = g.people.mesh;
      const ids = [...g.weddings.group.list, ...g.queues.group.list].map(p => p.id).filter(id => mesh.getVisibleAt(id));
      const prop = g.weddings.camera, show = prop.visible, shadow = r.shadowMap.autoUpdate;
      r.shadowMap.autoUpdate = false;
      const sample = () => { r.render(g.scene, g.camera); return [r.info.render.calls, r.info.render.triangles]; };
      const after = sample();
      ids.forEach(id => mesh.setVisibleAt(id, false)); prop.visible = false;
      const before = sample();
      ids.forEach(id => mesh.setVisibleAt(id, true)); prop.visible = show; r.shadowMap.autoUpdate = shadow;
      return { before, after };
    });
    console.log(view, 'bez skupiny / se skupinou:', delta);
    assert.ok(delta.after[0] <= delta.before[0] + 1);
    if (view === 'most') {
      assert.ok(await page.evaluate(async () => {
        const { STATE } = await import('/src/people/rig.ts');
        const g = window.game, list = g.weddings.group.list;
        const slots = g.people.slots;
        return list.length === 5 && list.every(p => slots.active[p.id] && g.collision.groundAt(p.x,p.z).bridge)
          && list.some(p => slots.state[p.id] === STATE.POINT && Number.isFinite(slots.phase[p.id]));
      }), 'pět svatebčanů na mostovce včetně hosta, který ukazuje');
    } else {
      assert.ok(await page.evaluate(() => {
        const list = window.game.queues.group.list;
        return list.length === 4 && list.every(p => Math.abs(p.z + 2.22) < .1) && Math.abs(list[0].x - list[3].x - 3) < .01;
      }), 'čtyři čekající před pultem vánoční boudy');
    }
    await page.evaluate(() => { const g = window.game; g.time.seconds = 2 * 3600; });
    await waitForSim(page, 1, Math.max(30_000, (1) * 6000));
    assert.ok(await page.evaluate(() => !window.game.weddings.group.size && !window.game.queues.group.size));
    if (view === 'trh') {
      // U prvního průvodu je trh ještě zavřený. Změna času dál platí i bez dalšího odbití.
      await page.evaluate(() => {
        const g = window.game, q = g.landmarks.orlojPos;
        g.player.spawn(q.x + 3, q.z + 8, 0); g.time.seconds = (7 * 60 + 59) * 60;
      });
      await waitForSim(page, 1, 30_000);
      assert.equal(await page.evaluate(() => window.game.queues.group.size), 5);
      await page.evaluate(() => { const g = window.game; g.time.seconds += 240; });
    await waitForSim(page, 1, Math.max(30_000, (1) * 6000));
      assert.equal(await page.evaluate(() => window.game.queues.group.size), 0);
    }
    await page.close();
  }
  assert.deepEqual(errors, []);
  console.log('Most a trh: oba záběry bez chyb v konzoli.');
} finally { await browser.close(); }
