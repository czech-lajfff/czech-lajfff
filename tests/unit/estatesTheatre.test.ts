import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { estatesTheatre, MARKET_BAYS } from '../../src/world/estatesTheatre';
import { TowerKit } from '../../src/world/towerModels';

/** leží bod uvnitř uzavřeného obrysu [x, z, x, z, …] */
function inside(p: ArrayLike<number>, x: number, z: number): boolean {
  let hit = false;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) if ((p[i + 1] > z) !== (p[j + 1] > z) && x < (p[j] - p[i]) * (z - p[i + 1]) / (p[j + 1] - p[i + 1]) + p[i]) hit = !hit;
  return hit;
}

describe('Stavovské divadlo na Ovocném trhu', () => {
  it('čtyři okenní osy leží mezi podporami, slepé kazety mezi krajními pilastry', () => {
    const { windows, pilasters, columns, blind, portals } = MARKET_BAYS;
    expect(windows).toHaveLength(4);
    expect(portals).toHaveLength(3);
    expect(portals[1]).toBe(0);
    expect(windows[0]).toBeGreaterThan(pilasters[1]);
    expect(windows[0]).toBeLessThan(columns[0]);
    expect(windows[1]).toBeGreaterThan(columns[0]);
    expect(windows[2]).toBeLessThan(columns[1]);
    expect(windows[3]).toBeGreaterThan(columns[1]);
    expect(windows[3]).toBeLessThan(pilasters[2]);
    for (const [key, axes] of Object.entries(MARKET_BAYS)) {
      expect([...axes].reverse().map(x => x ? -x : 0), key).toEqual(axes);
    }
    expect(blind[0]).toBeGreaterThan(pilasters[0]);
    expect(blind[0]).toBeLessThan(pilasters[1]);
  });

  it('detail postupně ubývá bez změny obrysu kolize a bez nového materiálového průchodu', () => {
    const obrysy: number[][] = [];
    const tris = [0, 1, 2].map((lod) => {
      const k = new TowerKit();
      k.lod = lod;
      estatesTheatre(k);
      expect(k.walls.map(w => w.top)).toEqual([18.5, 5.35, 5.35, 5.35]); // zdi po okap, přístavek, obě předsíně se schodištěm
      expect(k.walls.some(({ p }) => inside(p, 12, -25.3)), 'přístavkem k Ovocnému trhu nejde projít').toBe(true);
      obrysy.push(k.walls.flatMap(w => w.p));
      let count = 0;
      k.group.traverse(o => {
        if (!(o instanceof THREE.Mesh)) return;
        const m = o.material as THREE.MeshStandardMaterial;
        expect(m.isMeshStandardMaterial && !m.transparent && !m.map && m.emissive.getHex() === 0).toBe(true);
        expect(m.metalness).toBeLessThan(0.6); // zachovat jen existující matnou a polomatnou dávku
        const g = o.geometry;
        count += (g.index?.count ?? g.getAttribute('position').count) / 3;
      });
      return count;
    });
    expect(obrysy[1]).toEqual(obrysy[0]);
    expect(obrysy[2]).toEqual(obrysy[0]);
    expect(tris[0]).toBeLessThanOrEqual(4098);
    expect(tris[1]).toBeLessThanOrEqual(1631);
    expect(tris[2]).toBeLessThanOrEqual(572);
    expect(tris[0]).toBeGreaterThan(tris[1]);
    expect(tris[1]).toBeGreaterThan(tris[2]);
  });
});
