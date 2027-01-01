// Čechův most na skutečných datech: pruh vedle osy chodníku vede za hranou desky, chodec po něm nesmí jít.
import { expect, it } from 'vitest';
import type { Ped } from '../../src/city/Pedestrians';
import { pedRig } from './support/pedRig';
import { walkers } from './support/pedWorld';

const WAY = 127867974, DECK = 11.3;

it('chodec na mostní trase neklesne pod desku, ani vedle osy u kraje mostu', async () => {
  const { peds, sources, ctx, rig } = await walkers(-340, -690);
  const paths = sources.filter((s) => s.road?.id === WAY).flatMap((s) => peds.build(s)).filter((p) => p.side === 1);
  let path = paths[0], at = 0, best = Infinity;
  for (const p of paths) for (let u = 0; u <= p.len; u += 0.25) {
    const q = peds.sample(p, u), d = Math.hypot(q.x + 326.1, q.z + 690.1);
    if (d < best) { best = d; path = p; at = u; }
  }
  expect(best).toBeLessThan(1);
  for (let i = 0; i < 300 && !peds.peds.length; i++) rig.update(1 / 15);
  const walker = peds.peds.find((p) => !p.group && p.side !== undefined)!;
  expect(walker, 'žádný chodec').toBeDefined();
  peds.timer = 1e9;
  Object.assign(ctx, { outdoors: true }); Object.assign(ctx.player, { mode: 'foot' });
  ctx.player.pos.set(-200, 0, -500);
  for (const dir of [-1, 1]) {
    const s = at - dir * 6, start = peds.sample(path, s), y = peds.groundY(path, start.x, start.z);
    expect(y).toBeGreaterThan(DECK - 0.5);
    Object.assign(walker, { path, s, dir, x: start.x, z: start.z, y, gy: y, gx: start.x, gz: start.z, lat: 0, latDir: dir, side: 0, pause: 0, group: undefined, hand: undefined, dog: undefined, runner: false,
      travelGoal: undefined, xing: undefined, fall: undefined, coping: undefined, narrow: undefined, push: undefined, latKept: undefined, laneKept: undefined, lost: undefined });
    peds.peds.length = 0; peds.peds.push(walker);
    let low = Infinity;
    for (let i = 0; i < 180; i++) { rig.update(1 / 15); low = Math.min(low, walker.y); }
    expect(low, `směr ${dir}`).toBeGreaterThan(DECK - 0.5);
  }
}, 120000);

it('skupina, jejíž místo by leželo za hranou desky, vzniká v zástupu po ose a s rozestupem', () => {
  const { ctx, peds, inner } = pedRig(0, 0);
  // lávka podél osy x široká 0,6 m, pod ní o 5 m níž dno
  ctx.collision.feetAt = (_x: number, z: number) => (Math.abs(z) > 0.3 ? -5 : 0);
  peds.addChunk('0,0', [{ id: 1, t: 'footway', w: 3, bridge: 1, p: new Float32Array([-200, 0, 200, 0]) }] as never, []);
  const seen = new Set<Ped>();
  let groups = 0;
  for (let i = 0; i < 400; i++) {
    inner.timer = 0;
    peds.update(1 / 15);
    for (const ped of inner.peds) {
      if (seen.has(ped) || !ped.group) continue;
      const members = ped.group.members;
      members.forEach((p) => seen.add(p));
      groups++;
      for (const [k, a] of members.entries()) {
        expect(a.y, 'výška').toBeGreaterThan(-0.5);
        for (const b of members.slice(k + 1)) expect(Math.hypot(a.x - b.x, a.z - b.z), 'rozestup').toBeGreaterThan(0.6);
      }
    }
    inner.peds.length = 0;
  }
  expect(groups).toBeGreaterThan(5);
}, 60000);
