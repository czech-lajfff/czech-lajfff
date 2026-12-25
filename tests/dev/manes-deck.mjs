// Po celé šířce a délce ověří společnou desku pod cestami z OSM, svislé kolize i volný průjezd pod klenbou.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { launchBrowser, checkRenderer, T } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';

const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push(e.message));
  await fixClock(page, [2026, 6, 15]);
  await page.goto(process.env.GAME_URL ?? 'http://localhost:5173/');
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180_000 * T });
  await startGame(page);
  await page.evaluate(() => {
    const g = window.game;
    g.time.setDate(2026, 6, 15); g.time.seconds = 22 * 3600; g.time.paused = true;
    g.city.weather.force('clear', 48, true);
    g.player.spawn(-613, -225, 0);
    g.rig.target.copy(g.player.pos); g.rig.snap();
  });
  await page.waitForFunction(() => {
    const g = window.game;
    return g.world.isAreaLoaded(-613, -225, 140) && !g.world.pendingApply && g.city.lamps.on.value > 0.6;
  }, null, { timeout: 120_000 * T });

  const stats = await page.evaluate(async () => {
    const { Vector3, Raycaster } = await import('/node_modules/.vite/deps/three.js');
    const { MANES_FRAME: f, MANES_PARAPET: parapet, manesSpans } = await import('/src/world/manesBridgeLayout.ts');
    const g = window.game, col = g.collision, br = col.bridges;
    const at = (s, o) => { const { x, z } = f.at(s, o); return [x, z]; };
    const hAt = (s, o = 0) => br.deckAt(...at(s, o));
    const stat = { holes: 0, transverseStep: 0, meshError: 0, asphaltError: 0, endpoints: [], railMiss: 0, railTotal: 0,
      parapetMiss: 0, phantomWall: 0, openFields: 0, boatCrossings: 0, navigationFields: 0, solidPiers: 0,
      treeIntrusions: 0, nightHeads: 0 };
    br.updateVisibility(new Vector3(-613, 10, -225));

    const vertical = (x, z, y, dir) => {
      const ray = new Raycaster(new Vector3(x, y, z), new Vector3(0, dir, 0), 0, 10);
      return ray.intersectObject(br.group, true)[0]?.point.y;
    };

    for (let s = 1; s < f.length - 1; s += 2.5) {
      const h = hAt(s);
      // Povrch asfaltu nesmí ležet pod deskou a chodník nemá mít vyvýšený druhý most.
      for (const o of [-7, -4.5, 0, 4.5, 7]) {
        const [x, z] = at(s, o);
        const info = col.groundAt(x, z, h);
        if (!info.bridge || h === null) stat.holes++;
        else {
          stat.transverseStep = Math.max(stat.transverseStep, Math.abs(info.y - h));
          const mesh = vertical(x, z, h + 0.5, -1);
          stat.meshError = Math.max(stat.meshError, mesh === undefined ? 99 : Math.abs(mesh - h));
          if (o === 0) stat.asphaltError = Math.max(stat.asphaltError, mesh === undefined ? 99 : Math.abs(mesh - h - 0.04));
        }
      }
      for (const side of [-1, 1]) {
        if (!col.resolve(...at(s, side * (parapet.offset - 0.15)), 0.28, h).hit) stat.parapetMiss++;
        if (col.resolve(...at(s, side * 6.7), 0.25, h).hit) stat.phantomWall++;
      }
    }
    for (const [s, roadSide] of [[0, -0.5], [f.length, 0.5]]) {
      const [x, z] = at(s + roadSide, 0);
      stat.endpoints.push(Math.abs(hAt(s) - g.terrain.heightAt(x, z)));
    }
    // Geometrie hlav kolejnic v OSM (nikoli jen výška vozidla): čtyři hlavy na vzorek, od obou nájezdů.
    for (const r of g.world.base.bridgeRails.filter(r => r.id === 475364594 || r.id === 475364596)) {
      const [ax, az, bx, bz] = r.p, dx = bx - ax, dz = bz - az, l = Math.hypot(dx, dz);
      for (const t of [0.02, 0.14, 0.25, 0.49, 0.53, 0.76, 0.86, 0.98]) for (const o of [-0.75, 0.75]) {
        const x = ax + dx * t + dz * o / l, z = az + dz * t - dx * o / l;
        const h = br.deckAt(x, z);
        const mesh = h === null ? undefined : vertical(x, z, h + 0.5, -1);
        stat.railTotal++;
        if (mesh === undefined || Math.abs(mesh - h - 0.07) > 0.012) stat.railMiss++;
      }
    }
    for (const tile of g.world.tiles.values()) {
      const trees = tile.render?.trees;
      if (!trees) continue;
      for (let i = 0; i < trees.count; i++) {
        const m = 16 * i, [x, y, z] = trees.matrices.subarray(m + 12, m + 15);
        const s = f.station(x, z), o = f.offset(x, z);
        if (s < 0 || s > f.length || Math.abs(o) >= f.hw) continue;
        const h = hAt(s, o);
        if (h !== null && y < h && y + trees.infos[i * 3 + 2] > h - 0.62) stat.treeIntrusions++;
      }
    }
    const vs = g.vehicles;
    const boat = vs.vehicles.find(v => v.kind === 'boat');
    const wind = vs.wind.clone();
    const saved = { position: boat.pos.clone(), heading: boat.heading, speed: boat.speed, lean: boat.lean, steer: boat.steerAngle };
    for (const { a, b } of manesSpans(hAt)) {
      const s = (a + b) / 2, [x, z] = at(s, 0), level = g.terrain.waterLevelAt(x, z);
      const above = vertical(x, z, level + 0.1, 1);
      const waterOpen = Array.from({ length: 33 }, (_, i) => i - 16).every(o => {
        const [x, z] = at(s, o);
        return col.groundAt(x, z, -Infinity).water && !col.resolve(x, z, 1.5, level - 0.5, 1.5).hit;
      });
      if (above > level + 4.1 && waterOpen) stat.openFields++;
      // Skutečný fyzikální krok člunu, nejen bod na středu: bezpečný profil propluje celou šířkou.
      const [sx, sz] = at(s, -14);
      vs.wind.set(0, 0, 0);
      boat.pos.set(sx, level, sz);
      boat.heading = Math.atan2(f.uz, -f.ux);
      for (let j = 0; j < 66; j++) { boat.speed = 9; vs.drive(boat, 0.05); }
      if (f.offset(boat.pos.x, boat.pos.z) > 14) stat.boatCrossings++;
      if (col.hitsBridgeNavigation) {
        const [fx, fz] = at(s, f.hw);
        if (!col.hitsBridgeNavigation(fx, fz, 1.8, level, 3.4) &&
          col.hitsBridgeNavigation(fx, fz, 1.8, level, 8)) stat.navigationFields++;
      }
    }
    vs.wind.copy(wind);
    boat.pos.copy(saved.position);
    boat.heading = saved.heading; boat.speed = saved.speed; boat.lean = saved.lean; boat.steerAngle = saved.steer;
    for (const s of f.pierStations) {
      const [x, z] = at(s, 9.7), level = g.terrain.waterLevelAt(x, z);
      if (col.resolve(x, z, 0.3, level - 0.5, 1.5).hit) stat.solidPiers++;
    }
    stat.nightHeads = br.manesLamps.filter(l => g.city.lamps.index.query(l.x, l.z, 1).some(q =>
      l.x === q.x && l.z === q.z && l.y === q.y && l.head === q.light.h)).length;
    return stat;
  });
  console.log(stats);
  assert.equal(stats.holes, 0);
  assert.ok(stats.transverseStep < 0.001 && stats.meshError < 0.1, 'deska se shoduje s pochozím povrchem');
  assert.ok(stats.asphaltError < 0.012, 'asfalt leží nad deskou');
  assert.ok(stats.endpoints.every(d => d < 0.35), 'deska navazuje na výšku nájezdů');
  assert.equal(stats.railTotal, 32);
  assert.equal(stats.railMiss, 0, 'kolejnice neprorůstají deskou');
  assert.equal(stats.parapetMiss + stats.phantomWall, 0);
  assert.equal(stats.openFields, 4, 'všechna čtyři pole jsou na ose volná pro člun');
  assert.equal(stats.boatCrossings, 4, 'fyzika člunu projede všemi čtyřmi poli');
  assert.equal(stats.treeIntrusions, 0, 'koruny neprorůstají deskou');
  assert.equal(stats.navigationFields, 4, 'registr #480 propustí člun a zadrží příliš vysokou loď');
  assert.equal(stats.solidPiers, 3);
  assert.equal(stats.nightHeads, 10);
  if (process.env.MANES_CRUISES === '1') {
    // #474: ani obálka celého trupu se nepřiblíží k deskám nebo zhlavím. Ověř celý okruh po 1 m.
    const clearances = await page.evaluate(async () => {
      const { CRUISE_SIZE } = await import('/src/transit/cruiseModels.ts');
      const { MANES_FRAME: f } = await import('/src/world/manesBridgeLayout.ts');
      const sys = window.game.transitSys.cruises;
      return sys.models.map(({ kind }) => {
        const { length, beam, overallBeam = beam } = CRUISE_SIZE[kind];
        const radius = Math.hypot(length, overallBeam) / 2;
        const path = sys.paths[kind];
        const samples = Math.ceil(path?.length ?? 0);
        let gap = Infinity;
        for (let i = 0; i <= samples; i++) {
          const [x, z] = sys.pose(kind, samples ? path.length * i / samples : 0);
          const s = f.station(x, z), o = Math.abs(f.offset(x, z));
          gap = Math.min(gap, Math.hypot(Math.max(-s, 0, s - 210), Math.max(o - 20, 0)) - radius);
        }
        return { kind, gap: Math.floor(gap) }; // úmyslně širší obálka mostu včetně fontán a rezerva mezi vzorky
      });
    });
    console.log('Rezerva obálek výletních lodí od mostu (m):', clearances);
    assert.equal(clearances.length, 3);
    assert.ok(clearances.every(({ gap }) => gap > 1), 'Trasy #474 se nesmějí protínat s mostem');
  }
  assert.deepEqual(errors, []);
  console.log('✓ nájezdy, čtyři kolejnice, parapety, plavba a deset pevných světel; bez chyb v konzoli');
} finally {
  await browser.close();
}
