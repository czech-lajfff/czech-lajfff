import { describe, expect, it } from 'vitest';
import type { RoadGraphData, TunnelSpan } from '../../src/data/roadCodec.mjs';
import { portalCuts, tunnelMesh } from '../../src/roads/tunnelMesh';
import { applyPortalCoverProfiles, tunnelFloor, type Bore } from '../../src/roads/tunnels';

describe('modelová niveleta u ústí tunelu', () => {
  it('ponechá napojení na povrch a sníží jen mělký úsek podle DMR', () => {
    const span: TunnelSpan = { tube: 77, s0: 0, s1: 100, y0: 10, y1: 10, g0: 0, g1: 0 };
    const data = {
      tunnels: new Map([[0, span]]),
      edges: { len: Float32Array.of(100) },
    } as unknown as RoadGraphData;
    const bore = {
      id: 77,
      halfWidth: 3,
      axis: [{ x: 0, z: 0, y: 10 }, { x: 100, z: 0, y: 10 }],
    } as Bore;

    applyPortalCoverProfiles(data, [bore], (x) => (x < 50 ? 15 : 15.5));

    expect(tunnelFloor(data, 0, true, 0)).toBe(10);
    expect(tunnelFloor(data, 0, true, 20)).toBeLessThan(10);
    expect(tunnelFloor(data, 0, true, 40)).toBeCloseTo(9.2, 2);
    expect(tunnelFloor(data, 0, true, 50)).toBeLessThan(10);
    expect(tunnelFloor(data, 0, true, 60)).toBeCloseTo(9.7, 2);
    expect(tunnelFloor(data, 0, true, 100)).toBe(10);
    expect(tunnelFloor(data, 0, false, 0)).toBe(10);
    expect(data.tunnels?.get(0)).toEqual(span);
    expect(data.edges.len.length).toBe(1);
  });
});

it('vloží čelo i těsně u konce dlouhého úseku a uzavře řez až k DMR', () => {
  const mesh = tunnelMesh({
    id: 77,
    halfWidth: 3,
    axis: [{ x: 0, z: 0, y: 10 }, { x: 100, z: 0, y: 10 }],
    portalInsets: [1, 1],
  }, (_x, z) => 18 + z * 0.1);
  try {
    const positions = mesh.geometry.getAttribute('position');
    const sections = mesh.geometry.getAttribute('section');
    for (const portalX of [1, 99]) {
      const facade = Array.from({ length: positions.count }, (_, i) => i)
        .filter(i => sections.getZ(i) === 3 && Math.abs(positions.getX(i) - portalX) < 0.001);
      expect(facade.some(i => positions.getY(i) < 10)).toBe(true);
      expect(facade.some(i => positions.getY(i) > 18)).toBe(true);
    }
  } finally {
    mesh.geometry.dispose();
    for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) material.dispose();
  }
});

it('uchová výškový profil zářezu a rozšíří pouze masku mostu u Letné', () => {
  const bore = {
    id: 28273612, halfWidth: 4, portalInsets: [4, 4],
    axis: [
      { x: 0, z: 0, y: 1 }, { x: 1, z: 0, y: 1.5 }, { x: 4, z: 0, y: 3 },
      { x: 16, z: 0, y: 3 }, { x: 19, z: 0, y: 2.25 }, { x: 20, z: 0, y: 2 },
    ],
  } as Bore;
  const terrain = portalCuts(bore, () => 10), bridges = portalCuts(bore, () => 10, true);
  expect(terrain[0][0]).toBeCloseTo(0.35);
  expect(terrain[0][7]).toBeCloseTo(1.175);
  expect(terrain[0][8]).toBeCloseTo(2.8);
  expect(terrain.at(-1)?.[4]).toBe(3.75);
  expect(bridges.find(([x]) => x === 20)?.[4]).toBe(8);
});
