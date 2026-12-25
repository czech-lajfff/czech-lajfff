// Pevné pohledy Čechova mostu a mostu Legií, hlavní průchod.
// GAME_URL=… node tests/dev/historic-bridges.mjs /tmp/mosty [--baseline]
import assert from 'node:assert/strict';
import { arg, pos, shootViews } from './lib/fixed-views.mjs';

const baseline = process.argv.includes('--baseline');
const only = (arg('only') ?? process.env.BRIDGE_ONLY)?.split(',');
const navigationChecked = new Set();
const views = [
  ['cech-nabrezi', 50.09379, 14.41847, 50.09303, 14.41703, -0.035, 0.1, 7.6],
  ['cech-vstup', 50.09197, 14.41767, 50.09293, 14.41712, -0.10, 0.1, 8.5],
  ['legii-nabrezi', 50.08046, 14.40832, 50.08133, 14.40994, 0.025, 0.1, 8.6],
  ['legii-vstup', 50.08124, 14.40782, 50.08130, 14.40855, -0.09, 0.1, 9.3],
  ['legii-divadlo', 50.08176, 14.41268, 50.08136, 14.41156, 0.06, 0.1, 16],
  ['legii-ostrov', 50.08153, 14.40984, 50.08136, 14.40899, -0.12, 0.1, 4.5],
];

const prepareView = baseline ? undefined : async (page, name, state) => {
  const cech = name.startsWith('cech');
  const data = await page.evaluate(async (cech) => {
    const { HISTORIC_DECKS, historicLayout } = await import('/src/world/historicBridgeLayout.ts');
    const spec = HISTORIC_DECKS[cech ? 0 : 1], layout = historicLayout(spec), g = window.game;
    const { bridges } = g.collision, lamps = g.city.lamps;
    const blocked = layout.towers.map(({ x, z, yaw }) => {
      const dx = Math.sin(yaw) * 2.4, dz = Math.cos(yaw) * 2.4;
      const wall = bridges.walls.find(w => Math.hypot((w.ax + w.bx) / 2 - x, (w.az + w.bz) / 2 - z) < 1.5 && w.top - w.base > 3);
      return wall !== undefined && g.collision.rayDistance(x - dx, z - dz, x, z, wall.top - 1) < 2.35;
    });
    const fixed = layout.lamps.map(({ x, z }) => lamps.index.query(x, z, 0.2).find(l => l.bridge && l.style === 0)).filter(Boolean);
    const onDeck = layout.lamps.every(({ x, z }) => bridges.deckAt(x, z) !== null);
    return { blocked, fixed: fixed.length, onDeck };
  }, cech);
  assert.equal(data.fixed, cech ? 6 : 16, 'pevné kandelábry v evidenci');
  assert.ok(data.onDeck, 'paty kandelábrů nejsou mimo mostovku');
  assert.deepEqual(data.blocked, [true, true, true, true], 'kolize všech nároží');
  if (!navigationChecked.has(cech)) {
    navigationChecked.add(cech);
    const clearance = await page.evaluate(async (cech) => {
      const { HISTORIC_DECKS, CRUISE_CLEARANCE, historicLayout } = await import('/src/world/historicBridgeLayout.ts');
      const spec = HISTORIC_DECKS[cech ? 0 : 1], layout = historicLayout(spec), g = window.game;
      const { bridges } = g.collision;
      const { Vector3, Raycaster, Box3 } = await import('/node_modules/three/build/three.module.js');
      const { deckFrame } = await import('/src/world/bridgeEdges.ts');
      const { toLocal } = await import('/src/geo/proj.ts');
      const { Polyline } = await import('/src/core/util.ts');
      const { ferryGeometry } = await import('/src/transit/models.ts');
      const [ax, az] = toLocal(...spec.a), [bx, bz] = toLocal(...spec.b), frame = deckFrame(ax, az, bx, bz);
      const { ux, uz, length } = frame;
      const at = (s, o) => [ax + s * ux + o * uz, az + s * uz - o * ux];
      const v = g.vehicles.vehicles.find(v => v.kind === 'boat');
      const boatHeight = new Box3().setFromObject(v.model.root).max.y - v.model.root.position.y;
      const ferry = ferryGeometry();
      ferry.computeBoundingBox();
      const required = Math.max(boatHeight, ferry.boundingBox.max.y, CRUISE_CLEARANCE.height) + CRUISE_CLEARANCE.margin;
      ferry.dispose();
      const ray = new Raycaster(new Vector3(), new Vector3(0, 1, 0), 0, 100);
      const stations = [0, ...layout.piers, length];
      const fields = stations.slice(1).map((end, i) => {
        const s = (stations[i] + end) / 2, [x, z] = at(s, 0), level = g.terrain.waterLevelAt(x, z);
        const open = cech || ![4, 5, 9].includes(i + 1);
        const paths = [1, -1].map(side => new Polyline([...at(s, side * 16), ...at(s, -side * 16)]));
        const ai = paths.map(path => g.collision.boatRouteClear(path, 4.5, 3.3));
        const large = paths.map(path => g.collision.boatRouteClear(path, CRUISE_CLEARANCE.beam / 2, required));
        if (!open) return { field: i + 1, open, ai, large };
        // Paprsky do skutečně vykreslené dávky: celý pás přes kolesnice a od čela k čelu mostu.
        bridges.updateVisibility(new Vector3(x, level, z));
        const heights = [];
        for (let ds = -CRUISE_CLEARANCE.beam / 2; ds <= CRUISE_CLEARANCE.beam / 2; ds += 0.75) {
          for (const o of [-spec.hw + .02, 0, spec.hw - .02]) {
            const [px, pz] = at(s + ds, o);
            ray.ray.origin.set(px, level, pz);
            heights.push(ray.intersectObject(bridges.batch.mesh, false)[0]?.distance ?? -1);
          }
        }
        return { field: i + 1, open, ai, water: g.terrain.isWater(x, z), min: Math.min(...heights),
          large };
      });
      // Stejný krok fyziky jako ve hře, bez závislosti na rychlosti softwarového WebGL.
      const simulate = ({ field, open }, side) => {
        const s = (stations[field - 1] + stations[field]) / 2;
        const terrain = g.terrain;
        const isWater = (offset) => terrain.isWater(...at(s, offset));
        let start = 16;
        // U ostrova začít na vodě, ne teleportem člunu na souš. Je-li celý směr
        // v ose pole suchý, ověřuje uzávěru výše společná lodní kolize.
        if (!open) {
          while (start <= 120 && !isWater(side * start)) start++;
          if (start > 120) return { field, side, dryApproach: true };
        }
        const [x0, z0] = at(s, side * start), [x1, z1] = at(s, -side * 16);
        const saved = [v.pos.clone(), v.heading, v.speed, v.steerAngle, v.lean];
        const player = g.player, playerSaved = [player.pos.clone(), player.heading, player.speed, g.rig.followYaw];
        const wetEnds = isWater(side * start) && isWater(-side * 16);
        try {
          v.pos.set(x0, terrain.waterLevelAt(x0, z0), z0);
          v.heading = Math.atan2(x1 - x0, z1 - z0);
          v.speed = 0;
          g.input.setVirtual('KeyW', 1);
          // Zastavit po dosažení cíle, aby simulace neměřila další překážky za mostem.
          for (let k = 0; k < 160 + Math.ceil(start / 11 / 0.05) && side * frame.offset(v.pos.x, v.pos.z) > -spec.hw - 4; k++) g.vehicles.drive(v, 0.05);
          return { field, side, wetEnds, start, speed: v.speed, end: side * frame.offset(v.pos.x, v.pos.z), face: spec.hw };
        } finally {
          g.input.setVirtual('KeyW', 0);
          v.pos.copy(saved[0]); [, v.heading, v.speed, v.steerAngle, v.lean] = saved;
          player.pos.copy(playerSaved[0]); [, player.heading, player.speed, g.rig.followYaw] = playerSaved;
          g.vehicles.place(v); player.sync();
        }
      };
      return { fields, required, player: fields.flatMap(f => [simulate(f, 1), simulate(f, -1)]) };
    }, cech);
    console.log(`${cech ? 'Čechův most' : 'Most Legií'}: požadavek ${clearance.required.toFixed(2)} m, pole ${JSON.stringify(clearance.fields)}; člun: ${JSON.stringify(clearance.player)}`);
    for (const result of clearance.player) {
      const { open } = clearance.fields[result.field - 1];
      if (result.dryApproach) {
        assert.ok(!cech && [4, 5].includes(result.field), 'suchý nájezd je přípustný jen u Střeleckého ostrova');
        continue;
      }
      assert.ok(open ? result.wetEnds && result.end < -result.face - 4 : result.end > result.face && Math.abs(result.speed) < 0.2,
        `hráčův člun, pole ${result.field}: ${JSON.stringify(result)}`);
    }
    for (const f of clearance.fields) {
      assert.deepEqual(f.ai, [f.open, f.open], `pole ${f.field}: pevná trasa přívozu v obou směrech`);
      assert.deepEqual(f.large, [f.open, f.open], `pole ${f.field}: pevná trasa obálky parníku v obou směrech`);
      if (f.open) assert.ok(f.water && f.min >= clearance.required, `pole ${f.field}: světlost pro parník`);
    }
  }
  if (state.hour > 20) {
    await page.waitForFunction((cech) => {
      const g = window.game, lamps = g.city.lamps;
      const fixed = g.collision.bridges.historicLamps.filter(l => cech ? l.design === 'cech' : l.design === 'legii');
      return lamps.on.value > 0 && lamps.stats.glow > 0 && fixed.length === (cech ? 12 : 16) &&
        fixed.every(p => lamps.index.query(p.x, p.z, 0.2).some(l => l.bridge && l.light.fan));
    }, cech, { timeout: 60_000 });
  }
};

await shootViews({
  views, states: [{ label: 'den', date: '2026-06-15', hour: 13 },
    ...((process.argv.includes('--night') || process.env.BRIDGE_NIGHT === '1') ? [{ label: 'noc', date: '2026-06-15', hour: 23 }] : [])],
  out: pos[0] ?? 'test-results/historic-bridges', only, prepareView,
});
