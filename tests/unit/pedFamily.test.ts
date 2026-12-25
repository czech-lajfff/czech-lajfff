// Rodina na náměstí se u vozovky nezasekne: dítě si tam nehraje, ale jde dál vedle dospělého (revize #1108).
import { describe, expect, it } from 'vitest';
import type { Ped } from '../../src/city/Pedestrians';
import { EDGE, WAY } from '../../src/data/roadCodec.mjs';
import type { AreaRec } from '../../src/data/types';
import { pedRig, quietRoads } from './support/pedRig';

const HALF = 3;
/** přímá silnice široká 6 m podél osy z = 0 */
const road = {
  d: { ways: { id: [1], cls: [0], w: [HALF * 2], flags: [WAY.AI] }, edges: { way: [0], flags: [EDGE.CAR_F | EDGE.CAR_B] } },
  edgesNear: () => [0],
  forEachSeg: (_e: number, fn: (ax: number, az: number, bx: number, bz: number) => void) => fn(-500, 0, 500, 0),
};

function family(gap: number, seed: number) {
  const { peds, inner } = pedRig(0, 20, { seed });
  peds.setRoads(quietRoads(road as never, { near: () => [], pedFrame: 0 } as never, () => 0));
  const area = { k: 'square', name: '', p: [-90, 0.5, 90, 0.5, 90, 90, -90, 90] } as unknown as AreaRec;
  peds.addChunk('0,0', [], [area]);
  let members: Ped[] = [];
  for (let i = 0; i < 4000 && !members.length; i++) {
    peds.update(0.05);
    members = peds.list.find((p) => p.group?.members.some((m) => m.kind === 'child'))?.group?.members ?? [];
  }
  expect(members.length, 'rodina vznikla').toBeGreaterThan(1);
  // smyčka, jejíž delší strana vede `gap` metrů od okraje vozovky
  const z = HALF + gap, pts = [-40, z, 40, z, 40, z + 30, -40, z + 30, -40, z], cum = [0, 80, 110, 190, 220];
  const path = { ...members[0].path, pts, cum, len: 220, loop: true, xs: [] };
  members.forEach((p, i) => Object.assign(p, { path, s: 30, dir: 1, lat: 0, x: -10 + i * 0.7, z, pause: 0, play: undefined, dog: undefined, travelGoal: undefined }));
  inner.peds = members; inner.timer = 1e9;
  return { peds, members };
}

describe('rodina na smyčce u vozovky', () => {
  it.each([0.5, 1, 1.2, 1.8, 4])('%s m od okraje jde dál a dítě nevběhne do silnice', (gap) => {
    for (const seed of [3, 14, 21]) {
      const { peds, members } = family(gap, seed), lead = members[0], start = { x: lead.x, z: lead.z };
      let far = 0, stuck = 0, stuckMax = 0, closest = Infinity;
      for (let i = 0; i < 20 * 120; i++) {
        peds.update(0.05);
        far = Math.max(far, Math.hypot(lead.x - start.x, lead.z - start.z));
        stuck = Math.hypot(lead.vx, lead.vz) < 0.05 ? stuck + 0.05 : 0;
        stuckMax = Math.max(stuckMax, stuck);
        for (const p of members) closest = Math.min(closest, Math.abs(p.z));
        if (i === 20 * 60) expect(far, `semínko ${seed}`).toBeGreaterThan(5);
      }
      expect(stuckMax, 'nejdelší stání').toBeLessThan(30);
      // vedle dospělého smí jít nejvýš o své místo ve skupině blíž k silnici
      expect(closest).toBeGreaterThan(HALF + Math.min(gap, 1.5) - 1.2);
      for (const p of members) expect(Math.hypot(p.x - lead.x, p.z - lead.z)).toBeLessThan(6);
    }
  });
});

describe('skupina na smyčce náměstí', () => {
  it('v rohu nikdo neposkočí', () => {
    for (const seed of [3, 14]) {
      const { peds, members } = family(8, seed);
      let jump = 0;
      const last = members.map((p) => ({ x: p.x, z: p.z }));
      for (let i = 0; i < 60 * 200; i++) {
        peds.update(1 / 60);
        members.forEach((p, k) => { if (i > 120) jump = Math.max(jump, Math.hypot(p.x - last[k].x, p.z - last[k].z)); last[k] = { x: p.x, z: p.z }; });
      }
      expect(jump, `semínko ${seed}`).toBeLessThan(0.2);
    }
  });
});
