// Chodník vede vedle nízké zídky (u severu Čechova mostu): chodec jde 0,7 m stranou od trasy a na zídku nesmí vystoupit.
import { describe, expect, it } from 'vitest';
import { pedRig } from './support/pedRig';
import type { Ped } from '../../src/city/Pedestrians';
import type { PedGroup } from '../../src/city/pedGroups';

describe('nízká zídka a hrana vedle chodníku', () => {
  it.each([[0.5, 'po koruně zídky'], [-2.8, 'pod hranou']])('chodec jde po chodníku, ne %#: o %f m (%s)', (height) => {
    const { ctx, peds, inner } = pedRig(0, 0);
    // silnice w = 8 podél osy x, chodník 5,1 m od osy; za 5,5 m koruna zídky nad chodníkem, nebo hrana k nižší mostovce
    const ground = (z: number) => z > 5.5 ? height : 0;
    ctx.terrain.heightAt = (_x, z) => ground(z);
    ctx.collision.feetAt = (_x, z) => ground(z);
    ctx.collision.vehicleSegmentsNear = () => [];
    peds.addChunk('0,0', [{ id: 1, t: 'primary', w: 8, p: new Float32Array([-120, 0, 120, 0]) }], []);
    let walked = 0, high = 0;
    for (let i = 0; i < 1800; i++) {
      peds.update(1 / 15);
      for (const p of inner.peds) {
        if (p.z < 3 || Math.hypot(p.x, p.z) > 30) continue;
        walked++;
        if (p.y > 0.15 || p.y < -0.3) high++;
      }
    }
    expect(walked).toBeGreaterThan(500);
    expect(high).toBe(0);
  });

  it.each([2, 3])('skupina (%i) jde podél dlouhé zídky v zástupu bez poskakování a za ní zase vedle sebe', (n) => {
    const { ctx, peds, inner } = pedRig(0, 0);
    const ground = (x: number, z: number) => z > 5.5 && Math.abs(x) < 15 ? 0.5 : 0;
    ctx.terrain.heightAt = ground;
    ctx.collision.feetAt = ground;
    ctx.collision.vehicleSegmentsNear = () => [];
    peds.addChunk('0,0', [{ id: 1, t: 'primary', w: 8, p: new Float32Array([-120, 0, 120, 0]) }], []);
    for (let i = 0; i < 300 && inner.peds.filter((p) => p.z > 3).length < n; i++) peds.update(1 / 15);
    const members = inner.peds.filter((p) => p.z > 3).slice(0, n);
    expect(members).toHaveLength(n);
    const { path } = members[0], rig = inner as unknown as {
      sample(path: Ped['path'], s: number): { x: number };
      slotOf(p: Ped, g: PedGroup, standing: boolean): { lat: number; back: number };
    };
    const east = rig.sample(path, 1).x > rig.sample(path, 0).x ? 1 : -1;
    const start = east > 0 ? -35 - rig.sample(path, 0).x : rig.sample(path, 0).x + 35;
    const group: PedGroup = { members, origin: 'local', language: 'cs', place: { kind: 'street' }, standUntil: 0, speaker: null, quietUntil: Infinity };
    for (const p of members) Object.assign(p, { path, s: start, dir: east, group, pause: 0, lat: 0, latDir: east, kind: members[0].kind === 'child' ? 'man' : p.kind });
    inner.peds.length = 0; inner.peds.push(...members); inner.timer = 1e9;
    const file = members.map((_, i) => +(i * 0.95).toFixed(2)).join(' ');
    // odstup, se kterým snímek skutečně počítal (po snímku by se jednosnímkový návrat vedle sebe neukázal)
    const used = new Map<Ped, number>(), slotOf = rig.slotOf.bind(peds);
    rig.slotOf = (p, g, standing) => { const slot = slotOf(p, g, standing); used.set(p, +slot.back.toFixed(2)); return slot; };
    let inside = 0, before = '';
    for (let i = 0; i < 1500; i++) {
      peds.update(1 / 15);
      const x = members.map((p) => p.x);
      const now = members.map((p) => used.get(p)).join(' ');
      if (i === 0) before = now;
      if (x.every((v) => Math.abs(v) < 11)) {
        inside++;
        expect(now).toBe(file);
        for (const p of members) expect(p.y).toBeLessThan(0.15);
      }
      if (x.every((v) => v > 30)) break;
    }
    expect(inside).toBeGreaterThan(100);
    expect(before).not.toBe(file);
    for (let i = 0; i < 45; i++) peds.update(1 / 15);
    expect(members.map((p) => used.get(p)).join(' ')).toBe(before);
  });
});
