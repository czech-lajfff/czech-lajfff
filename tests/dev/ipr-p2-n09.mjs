// Prohlížečové vzorky střech, hranice dlaždice a vstupu v Praze 2.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const out = resolve(process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? 'test-results/ipr-p2-n09');
mkdirSync(out, { recursive: true });

await checkIprBuildingBatch({
  label: 'ipr-p2-n09',
  tile: [0, 4],
  previous: [],
  views: [
    ['den', [462, null, 2490], [490, 19, 2457]],
    ['strechy', [455, 62, 2505], [490, 18, 2457]],
    ['dalkovy', [-100, 190, 2480], [490, 18, 2457]],
    ['hranice', [640, 58, 2486], [490, 18, 2457]],
    // Kamera letadla ve 320 m nad středem vydaných střech.
    ['letadlo', [490, 320, 2457], [490, 0, 2457]],
  ],
  // Pěší stezka kříží hranici x = 650 mezi dlaždicemi 0/4 a 1/4.
  routes: [[[640, 2486], [646, 2486], [654, 2486], [660, 2486]]],
  async inspect(page, { active }) {
    if (!active) return null;

    await page.evaluate(() => { window.game.time.seconds = 22 * 3600; });
    await page.waitForFunction(() => window.game.buildings.night.value > .7, null, { timeout: 20_000 });
    const night = await page.evaluate(() => ({ value: window.game.buildings.night.value, tile: window.game.world.tiles.get('0,4')?.rect }));
    assert.ok(night.tile, 'Noční pohled musí mít načtenou dlaždici 0/4.');
    await page.screenshot({ path: `${out}/noc.jpg`, type: 'jpeg', quality: 90 });

    const flight = await page.evaluate(async () => {
      const g = window.game, m = g.vehicles;
      g.time.seconds = 13 * 3600;
      const v = m.current ?? m.vehicles.find(vehicle => vehicle.kind === 'plane');
      if (!v) throw new Error('Ve hře není dostupné letadlo.');
      if (!m.current) { g.player.spawn(v.pos.x + 3, v.pos.z); m.enter(v); }
      const x = 420, z = 2456, ground = g.collision.groundAt(x, z, 1e4).y;
      delete g.rig.update;
      v.heading = 0;
      v.pos.set(x, ground + 150, z);
      v.quat.setFromAxisAngle({ x: 0, y: 1, z: 0, isVector3: true }, 0);
      v.vel.set(0, 0, 0); v.airborne = true; v.throttle = 0;
      g.rig.target.copy(v.pos); g.rig.snap();
      const held = v.pos.clone();
      window.__n09Hold = setInterval(() => { v.pos.copy(held); v.vel.set(0, 0, 0); }, 0);
      await g.waitSim(1);
      clearInterval(window.__n09Hold);
      return { kind: v.kind, altitude: v.pos.y - ground, tileLoaded: g.world.tiles.has('0,4') };
    });
    assert.equal(flight.kind, 'plane');
    assert.ok(flight.altitude > 140 && flight.altitude < 160, `Průlet má výšku ${flight.altitude} m.`);
    assert.ok(flight.tileLoaded, 'Při průletu musí být načtena dlaždice 0/4.');
    await page.screenshot({ path: `${out}/letadlo.jpg`, type: 'jpeg', quality: 90 });

    await page.evaluate(() => {
      const g = window.game, m = g.vehicles, v = m.current;
      if (!v) return;
      const x = 420, z = 2456;
      v.vel.set(0, 0, 0); v.speed = 0;
      v.pos.set(x, g.collision.groundAt(x, z, 1e4).y, z);
      v.airborne = false;
      m.tryExit();
      delete g.rig.update;
      g.rig.target.copy(g.player.pos); g.rig.snap();
    });
    await page.waitForFunction(() => window.game.vehicles.current === null, null, { timeout: 10_000 });
    await page.waitForFunction(() => window.game.buildings.night.value < .05, null, { timeout: 10_000 });

    const doors = await page.evaluate(() => {
      const g = window.game, key = '0,4', near = [490, 2457];
      return g.places.doors.filter(d => d.tile === key).map(d => {
        for (const radius of [.5, 1, 1.5, 2, 2.15]) for (let i = 0; i < 32; i++) {
          const a = i * Math.PI / 16, x = d.x + radius * Math.cos(a), z = d.z + radius * Math.sin(a);
          if (g.places.doors.some(o => o !== d && Math.hypot(o.x - x, o.z - z) < radius)) continue;
          const spot = g.collision.freeSpot(x, z, .35, 0);
          if (spot) return { type: d.type, x: d.x, z: d.z, spot, dist: Math.hypot(d.x - near[0], d.z - near[1]) };
        }
        return null;
      }).filter(Boolean).sort((a, b) => a.dist - b.dist);
    });
    let entered = null;
    for (const door of doors) {
      await page.evaluate(({ spot }) => {
        const g = window.game;
        delete g.rig.update;
        g.time.seconds = 13 * 3600;
        g.player.avatar.root.visible = true;
        g.player.spawn(spot.x, spot.z, 0);
        g.rig.target.copy(g.player.pos); g.rig.snap();
      }, door);
      const ready = await page.waitForFunction(() => document.querySelector('#hud-prompt.show')?.textContent.includes('Vstoupit'), null,
        { timeout: 5_000 }).then(() => true, () => false);
      if (!ready) continue;
      await page.screenshot({ path: `${out}/vstup-ulice.jpg`, type: 'jpeg', quality: 90 });
      await page.keyboard.press('KeyE');
      const success = await page.waitForFunction(type => window.game.interiors.current?.type === type && !window.game.fading,
        door.type, { timeout: 12_000 }).then(() => true, () => false);
      if (!success) continue;
      await page.screenshot({ path: `${out}/vstup-interier.jpg`, type: 'jpeg', quality: 90 });
      await page.evaluate(() => window.game.interiors.exit());
      await page.waitForFunction(({ x, z }) => {
        const g = window.game, p = g.player.pos;
        return g.outdoors && g.canTravel && Math.hypot(p.x - x, p.z - z) < 4;
      }, door, { timeout: 15_000 });
      entered = { type: door.type, dist: door.dist };
      break;
    }
    assert.ok(entered, `V dlaždici 0/4 se nepodařilo vstoupit do interiéru; kandidátů ${doors.length}.`);

    return { night: night.value, flight, border: { crossed: true, x: 650, neighborLoaded: true }, entry: entered };
  },
});
