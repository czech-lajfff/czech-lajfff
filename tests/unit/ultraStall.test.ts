import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { AWNING_Y, STALL_LOOKS, stallGeometry } from '../../src/physics/propModels';
import { heap, ultraStall } from '../../src/physics/ultra/ultraStall';
import { COUNTER_TOP } from '../../src/physics/marketStalls';
import { mulberry } from '../../src/city/ultra/ultraBuilder';

const bounds = (g: THREE.BufferGeometry) => { g.computeBoundingBox(); return g.boundingBox!; };

describe('stánky v Ultra', () => {
  it.each(STALL_LOOKS)('%s má rozměry běžného stánku, platná data a vejde se do rozpočtu', (look) => {
    const g = ultraStall(look), a = bounds(g), b = bounds(stallGeometry(look));
    for (const at of Object.values(g.attributes)) expect(at.array.every(Number.isFinite)).toBe(true);
    for (const k of ['x', 'y', 'z'] as const) {
      expect(Math.abs(a.max[k] - b.max[k]), `max ${k}`).toBeLessThan(0.06);
      expect(Math.abs(a.min[k] - b.min[k]), `min ${k}`).toBeLessThan(0.06);
    }
    expect(g.index!.count / 3).toBeLessThan(look === 'closed' ? 26000 : 45000);
  });
  it.each(STALL_LOOKS)('%s: sníh smí jen na plachtu a místo na podání zboží je volné', (look) => {
    const g = ultraStall(look), p = g.getAttribute('position'), cover = g.getAttribute('aCover');
    let gap = 0;
    for (let i = 0; i < p.count; i++) {
      expect(cover.getX(i)).toBe(p.getY(i) < AWNING_Y ? 1 : 0);
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      if (y > COUNTER_TOP + 0.01 && y < 1.6 && x > -0.24 && x < 0.15 && z > -0.14 && z < 0.9) gap++;
    }
    expect(gap).toBe(0);
  });
  it('zavřená plachta visí v záhybech po všech třech stranách a provázky sahají ke sloupkům', () => {
    const p = ultraStall('closed').getAttribute('position'), depth = (pick: (x: number, y: number, z: number) => number | null) => {
      let lo = Infinity, hi = -Infinity;
      for (let i = 0; i < p.count; i++) { const d = pick(p.getX(i), p.getY(i), p.getZ(i)); if (d !== null) { lo = Math.min(lo, d); hi = Math.max(hi, d); } }
      return hi - lo;
    };
    const low = (y: number) => y > 0.62 && y < 0.8;
    // posun do hloubky u spodní třetiny: přední i oba boky stejně zvlněné
    expect(depth((x, y, z) => (low(y) && Math.abs(x) < 1.2 && z > 1.1 ? z : null))).toBeGreaterThan(0.05);
    for (const s of [-1, 1]) expect(depth((x, y, z) => (low(y) && Math.abs(z) < 0.75 && x * s > 1.36 ? x : null))).toBeGreaterThan(0.05);
    // smyčka na každém sloupku pod lemem, kde je vidět
    for (const [px, pz] of [[-1.3, 0.92], [1.3, 0.92], [-1.3, -0.85], [1.3, -0.85]]) {
      let n = 0;
      for (let i = 0; i < p.count; i++) { const dx = Math.abs(p.getX(i) - px), dz = Math.abs(p.getZ(i) - pz), y = p.getY(i); if (y > 0.34 && y < 0.45 && Math.max(dx, dz) > 0.035 && Math.max(dx, dz) < 0.043) n++; }
      expect(n).toBeGreaterThan(50);
    }
  });
  it('nasypané zboží se neprolíná, drží v bedýnce a neleží v řadách', () => {
    const items = heap(mulberry(3), 24, 0.043, 0.186, 0.236);
    for (const [i, a] of items.entries()) {
      expect(Math.abs(a.x) + a.r).toBeLessThanOrEqual(0.187);
      expect(Math.abs(a.z) + a.r).toBeLessThanOrEqual(0.237);
      expect(a.y).toBeGreaterThanOrEqual(a.r - 1e-9);
      for (const b of items.slice(i + 1)) expect(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)).toBeGreaterThan((a.r + b.r) * 0.96);
    }
    expect(new Set(items.map((q) => q.x.toFixed(2))).size).toBeGreaterThan(12);
    expect(Math.max(...items.map((q) => q.y))).toBeLessThan(0.2);
  });
});
