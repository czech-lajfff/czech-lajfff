// Pevné záběry + funkční test. Na čistém main s --baseline; GAME_URL a PW_GL podle tests/lib/browser.mjs.
import { toLatLon } from '../../tools/lib/proj.mjs';
import { checkRenderer } from '../lib/browser.mjs';
import { pos, shootViews } from './lib/fixed-views.mjs';

const baseline = process.argv.includes('--baseline');
const view = (name, x, z, tx, tz, pitch, y) => [name, ...toLatLon(x, z), ...toLatLon(tx, tz), pitch, 0.1, y];
const states = [{ label: '10-39', date: '2026-06-15', hour: 10 + 39 / 60 }];
const views = [
  view('smichov', -896, 996, -915, 882, 0.25, 16),
  view('manes', -568, 1236, -594, 1169, 0.25, 13),
  view('stvanice', 1125, -793, 1230, -819, 0.29, 13),
];

async function checkLocks(page) {
  const snapshot = (seconds, month = 6) => page.evaluate(async ({ seconds, month }) => {
    const g = window.game;
    g.time.setDate(2026, month, 15);
    g.time.seconds = seconds;
    await g.waitSim(0.1);
    const locks = g.locks;
    const boat = g.transitSys.lockBoat;
    const water = g.water.lockWater;
    const pos = g.water.mesh.geometry.attributes.position;
    const chamber = locks.sites.map((s, i) => {
      const [x0, z0, x1, z1] = s.box, x = (x0 + x1) / 2, z = (z0 + z1) / 2;
      return { water: g.terrain.waterLevelAt(x, z), physics: g.collision.groundAt(x, z, -Infinity).level,
        vertices: water.rows[i].map(({ first }) => pos.getY(first)), low: s.low, high: s.high };
    });
    const gates = locks.gates.filter((s) => s.site === 0);
    return { chamber, boat: boat?.visible ? { x: boat.position.x, y: boat.position.y, z: boat.position.z } : null,
      wet: boat?.visible && g.terrain.isWater(boat.position.x, boat.position.z),
      upper: gates.find((s) => s.type === 'upper').openness, lower: gates.find((s) => s.type === 'lower').openness,
      middle: gates.find((s) => s.type === 'middle').openness };
  }, { seconds, month });
  const hour = 3600, min = 60;
  const close = (a, b) => Math.abs(a - b) < 1e-4;
  const assert = (ok, message) => { if (!ok) throw new Error(message); };
  const entry = await snapshot(9 * hour + 0.75 * min);
  const fill = await snapshot(9 * hour + 11 * min);
  const exit = await snapshot(9 * hour + 21 * min);
  const down = await snapshot(9 * hour + 53 * min);
  const noSailing = await snapshot(23 * hour);
  const winter = await snapshot(9 * hour + 11 * min, 1);
  assert(entry.boat && entry.wet && entry.lower === 1 && entry.upper === 0, 'Vjezd z dolní vody bez otevřených vrat');
  assert(fill.boat && fill.wet && fill.lower === 0 && fill.upper === 0 && fill.middle === 1, 'Napouštění za zavřenými krajními vraty');
  assert(exit.boat && exit.wet && exit.lower === 0 && exit.upper === 1 && exit.boat.z > fill.boat.z, 'Loď nevyjela proti proudu');
  assert(down.boat && down.wet && down.lower === 0 && down.upper === 0, 'Vypouštění v cyklu po proudu');
  assert(!noSailing.boat && !winter.boat, 'Loď je vidět mimo sezónu nebo provoz');
  const sm = fill.chamber[0];
  assert(close(fill.boat.y, (sm.low + sm.high) / 2), 'Výška lodi neodpovídá hladině napůl napuštěné komory');
  for (const { chamber } of [entry, fill, exit, down, noSailing, winter]) {
    assert(chamber.length === 4, 'Chybí jedna z komor');
    for (const c of chamber) {
      assert(c.vertices.length && c.vertices.every((y) => close(y, c.water)) && close(c.water, c.physics),
        'Hladina v geometrii, Terrain a Collision se neshoduje: ' + JSON.stringify(c));
    }
  }
  for (const [i, seconds] of [[1, 10 * hour + 6 * min], [2, 7 * hour + 8 * min], [3, 7 * hour + 39.5 * min]]) {
    const c = (await snapshot(seconds)).chamber[i];
    assert(close(c.water, (c.high + c.low) / 2), 'Komora se v provozu nenapouští');
  }
  console.log('✓ Vjezd a výjezd, směr, plnění i vypouštění, zimní a noční klid, shoda fyziky a geometrie čtyř komor.');
  await snapshot(states[0].hour * hour);
}

async function sailThroughManes(page) {
  const crossed = await page.evaluate(async () => {
    const g = window.game, vm = g.vehicles;
    const site = g.locks.sites.find((s) => s.kind === 'manes');
    const boat = vm.vehicles.find((v) => v.kind === 'boat');
    const [[ax, az], [bx, bz]] = site.upper;
    const x = (ax + bx) / 2, z = (az + bz) / 2, len = Math.hypot(bx - ax, bz - az);
    const nx = (az - bz) / len, nz = (bx - ax) / len;
    const hour = g.time.seconds;
    g.time.seconds = 10 * 3600 + 10 * 60; // po napuštění a úplném otevření horních vrat
    await g.waitSim(0.1);
    const pos = boat.pos.clone(), heading = boat.heading, speed = boat.speed, lean = boat.lean, steer = boat.steerAngle;
    const p = g.player.pos.clone(), h = g.player.heading;
    const wind = vm.wind.clone();
    try {
      vm.wind.set(0, 0, 0);
      boat.pos.set(x - 2 * nx, site.high, z - 2 * nz);
      boat.heading = Math.atan2(nx, nz);
      boat.speed = 3;
      for (let i = 0; i < 40; i++) vm.drive(boat, 0.05);
      return (boat.pos.x - x) * nx + (boat.pos.z - z) * nz > 1 && boat.speed > 0;
    } finally {
      vm.wind.copy(wind);
      boat.pos.copy(pos); boat.heading = heading; boat.speed = speed; boat.lean = lean; boat.steerAngle = steer;
      vm.place(boat);
      g.player.pos.copy(p); g.player.heading = h;
      g.time.seconds = hour;
    }
  });
  if (!crossed) throw new Error('Hráčova loď neproplula otevřenými horními vraty Mánesu');
  console.log('✓ Hráčova loď proplula otevřenými horními vraty Mánesu.');
}

await shootViews({ views, states, out: pos[0] ?? 'test-results/plavebni-komory', only: pos.slice(1).length ? pos.slice(1) : undefined,
  prepareView: async (page, name) => {
    if (name === 'smichov') {
      await checkRenderer(page);
      if (!baseline) await checkLocks(page);
    }
    if (!baseline && name === 'manes') await sailThroughManes(page);
  },
});
