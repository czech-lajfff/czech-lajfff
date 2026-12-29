// Kontrola dvou zbylých prvků #226: netopýra ve Stromovce a ježka v parkovém stanovišti.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const baseline = process.argv.includes('--baseline');
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  await page.clock.setFixedTime(new Date('2026-06-15T19:00:00Z'));
  const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
  url.searchParams.set('quality', 'medium');
  await page.goto(url.href);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 });
  await startGame(page);
  await checkRenderer(page);

  const park = toLocal(50.0805, 14.4407);
  await page.evaluate(([x, z]) => {
    const g = window.game;
    g.time.setDate(2026, 6, 15);
    g.time.seconds = 21 * 3600;
    g.city.weather.climateTemp = () => 20;
    g.city.weather.force('clear', 999, true);
    g.player.spawn(x, z);
    const y = g.terrain.heightAt(x, z);
    g.rig.update = () => {
      g.camera.position.set(x + 2.2, y + 0.72, z + 2.2);
      g.camera.lookAt(x, y + 0.12, z);
    };
    g.player.avatar.root.visible = false;
  }, [...park]);
  await page.waitForFunction(([x, z]) => window.game.world.missingAround(x, z).missing === 0, [...park], { timeout: 120000 });
  const hedgehog = await page.evaluate(async ({ position: [x, z], baseline }) => {
    const g = window.game;
    if (baseline) return { visible: false, position: [x, z] };
    const { hedgehogPoint } = await import('/src/city/faunaSiteLogic.ts');
    const sys = g.city.smallAnimals;
    let area, point;
    for (let id = 1; id < 500; id++) {
      const candidate = {
        id, k: 'park',
        p: new Float32Array([x - 3.5, z - 3.5, x + 3.5, z - 3.5, x + 3.5, z + 3.5, x - 3.5, z + 3.5]),
      };
      const p = hedgehogPoint(candidate);
      if (!p || g.terrain.isWater(p.x, p.z)) continue;
      const ground = g.terrain.heightAt(p.x, p.z);
      if (g.collision.inside(p.x, p.z, ground + 0.12) || g.collision.resolve(p.x, p.z, 0.12, ground).hit) continue;
      area = candidate;
      point = p;
      break;
    }
    if (!area || !point) throw Error('V testovací parkové ploše se nepodařilo najít bezpečné místo.');
    sys.sites.removeWhere(() => true);
    sys.addChunk('1,5', [], [area]);
    sys.age = Infinity;
    g.rig.update = () => {
      g.camera.position.set(x + 2.2, g.terrain.heightAt(x, z) + 0.72, z + 2.2);
      g.camera.lookAt(x, g.terrain.heightAt(x, z) + 0.12, z);
    };
    g.player.spawn(x + 6, z + 6);
    const { faunaCalendar } = await import('/src/city/faunaCalendar.ts');
    const activity = faunaCalendar({ month: 5, day: 15, hour: 21, elevation: -12, temp: 20, rain: 0, snow: 0, wind: 1 });
    sys.update(0.25, activity, false);
    if (sys.active?.kind !== 'hedgehog' || !sys.batch.mesh.visible) throw Error('Ježek není vidět po setmění.');
    const before = [sys.x, sys.z];
    g.player.spawn(before[0] + 1, before[1]);
    sys.update(0.35, activity, false);
    const after = [sys.x, sys.z];
    const inPark = (px, pz) => px >= x - 3.5 && px <= x + 3.5 && pz >= z - 3.5 && pz <= z + 3.5;
    if (Math.hypot(after[0] - before[0], after[1] - before[1]) < 0.05 || !inPark(...after))
      throw Error('Ježek neutekl bezpečně uvnitř stanoviště.');
    return { visible: true, position: before, fled: after };
  }, { position: [...park], baseline });
  if (process.env.FAUNA_HEDGEHOG_SHOT) await page.screenshot({ path: process.env.FAUNA_HEDGEHOG_SHOT });

  const stromovka = toLocal(50.10625, 14.41798);
  const bat = await page.evaluate(async ([x, z]) => {
    const g = window.game;
    g.time.setDate(2026, 6, 15);
    g.time.seconds = 21 * 3600;
    g.city.weather.climateTemp = () => 20;
    g.city.weather.force('clear', 999, true);
    g.player.spawn(x, z);
    const y = g.terrain.heightAt(x, z);
    g.camera.position.set(x + 4, y + 7, z + 5);
    g.camera.lookAt(x, y + 10, z);
    g.rig.update = () => {
      g.camera.position.set(x + 4, y + 7, z + 5);
      g.camera.lookAt(x, y + 10, z);
    };
    g.player.avatar.root.visible = false;
    const { faunaCalendar } = await import('/src/city/faunaCalendar.ts');
    const activity = faunaCalendar({ month: 5, day: 15, hour: 21, elevation: -12, temp: 20, rain: 0, snow: 0, wind: 1 });
    g.city.skyBirds.refresh = 0;
    g.city.skyBirds.update(0.02, false, activity);
    return { birds: g.city.skyBirds.birds, instances: g.city.skyBirds.mesh.count, visible: g.city.skyBirds.mesh.visible, activity: activity.bat };
  }, [...stromovka]);
  await waitForSim(page, 0.5, Math.max(30_000, (0.5) * 6000));
  if (process.env.FAUNA_BAT_SHOT) await page.screenshot({ path: process.env.FAUNA_BAT_SHOT });

  if (!baseline) {
    assert.equal(hedgehog.visible, true);
    assert.ok(bat.birds > 0 && bat.visible, `Netopýr se za teplého soumraku neobjevil (kalendář ${bat.activity}).`);
    assert.ok(bat.instances >= bat.birds && bat.instances <= bat.birds * 3, 'Netopýři mají sdílet stejný blízký/dálkový LOD.');
  } else {
    assert.equal(hedgehog.visible, false);
    assert.equal(bat.birds, 0, 'Main ještě nemá nové druhy z této etapy.');
  }
  assert.deepEqual(errors, []);
  console.log(`Ježek: ${hedgehog.visible ? 'zobrazen a utekl v bezpečném obrysu' : 'základní snímek'}; netopýři: ${bat.birds}; chyby konzole: 0.`);
} finally {
  await browser.close();
}
