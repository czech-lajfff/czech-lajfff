import { DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { StreetLamps } from '../../src/city/StreetLamps';
import { tileOf } from '../../src/data/worldCodec.mjs';
import type { Collision } from '../../src/world/Collision';
import { rockGeometry } from '../../src/world/vysehradRock';
import { north, south, tunnelCeilingLights } from '../../src/world/vysehradTunnel';

function makeLamps() {
  const collision = {
    terrain: { isWater: () => false, isPortalCut: () => false, heightAt: () => 0 },
    rayDistance: () => Infinity,
    resolve: () => ({ hit: false }),
    standAt: () => 0,
    groundAt: () => ({ y: 0 }),
    bridges: { deckAt: () => 0 },
    addVehicleObstacles: () => {},
    removeVehicleObstacles: () => {},
  } as unknown as Collision;
  return new StreetLamps(collision);
}

function tunnelLightCount(lamps: StreetLamps): number {
  const mapLights = (lamps as unknown as { mapLights: { query: (x: number, z: number, r: number, extra: unknown[], all: boolean) => { ceiling?: true }[] } }).mapLights;
  return mapLights.query(-366, 2670, 50, [], false).filter((l) => l.ceiling).length;
}

describe('vysehradTunnelLights', () => {
  it('zaregistruje 4 stropní světla právě z jedné dlaždice i při přesahu silnice sousedů', () => {
    const lamps = makeLamps();
    const [tx, tz] = tileOf(tunnelCeilingLights[0].x, tunnelCeilingLights[0].z);
    const key = `${tx},${tz}`;
    // Sousední dlaždice se silnicí přesahující přes celý tunel
    const overlapRoad = { id: 1, t: 'secondary' as const, w: 8, p: Float32Array.of(-390, 2640, -350, 2700) };

    lamps.addChunk(`${tx - 1},${tz}`, [overlapRoad], []);
    lamps.addChunk(`${tx},${tz - 1}`, [overlapRoad], []);
    expect(tunnelLightCount(lamps)).toBe(0);

    lamps.addChunk(key, [overlapRoad], []);
    expect(tunnelLightCount(lamps)).toBe(tunnelCeilingLights.length);
    expect(tunnelCeilingLights).toHaveLength(4);

    // Odjezd (uvolnění dlaždice) a návrat: světla nesmí zmizet ani se zdvojit
    lamps.removeChunk(key);
    expect(tunnelLightCount(lamps)).toBe(0);

    lamps.addChunk(key, [overlapRoad], []);
    expect(tunnelLightCount(lamps)).toBe(4);
  });

  it('severní bastion a jižní chodba nezasahují do chodníku x=-380, z=2651,5 ani do průjezdu', () => {
    const geom = rockGeometry(0);
    const pos = geom.attributes.position;
    // Bod x=-380, z=2651.5 (u severního chodníku před portálem) nesmí být uvnitř bastionu ani za jeho lícem
    const segs: { ax: number; az: number; bx: number; bz: number }[] = [];
    const geom2 = rockGeometry(0, { addSeg: (s: { ax: number; az: number; bx: number; bz: number }) => segs.push(s), addNavigationObstacle: () => {} } as unknown as Collision);
    // Žádný vrchol věžiček/bastionu (y < top, mimo vlastní krakorcovou římsu portálu z >= north.z - 0.20) nesmí zasahovat východněji než -380.3 u země (-380.0 u římsy)
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i), vy = pos.getY(i), vz = pos.getZ(i);
      if (vz < north.z - 0.20 && vz > north.z - 5 && vy < north.top && vx < north.west + 0.5 && vx > -385) {
        expect(vx, `severní bastion v chodníku na (${vx.toFixed(2)}, ${vz.toFixed(2)})`).toBeLessThanOrEqual(vy < 3 ? -380.3 : -380.0);
      }
    }
    // Jižní chodba a věžička zůstávají min. 0,3 m západně od vnější hrany jižního chodníku (-370.7)
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i), vy = pos.getY(i), vz = pos.getZ(i);
      if (vz > south.z + 0.05 && vz < south.z + 5 && vy < south.top - 0.5 && vx < south.west + 0.6 && vx > -378) {
        expect(vx, `jižní galerie v chodníku na (${vx.toFixed(2)}, ${vz.toFixed(2)})`).toBeLessThanOrEqual(-371.0);
      }
    }
    // Kolize severního bastionu a jižní galerie skutečně existuje (ale neblokuje bod (-380, 2651.5))
    expect(segs.some((s) => s.ax < -380.3 && s.az < north.z)).toBe(true);
    expect(segs.some((s) => s.ax < -371.0 && s.az > south.z)).toBe(true);
    // Spoj mezi koncem severního portálu (-379.5) a bastionem (-380.4) musí mít kolizi v bodě (-379.95, 2652)
    const gapX = -379.95, gapZ = north.z - 0.02;
    expect(segs.some((s) => Math.abs(s.az - gapZ) < 0.05 && Math.abs(s.bz - gapZ) < 0.05
      && Math.min(s.ax, s.bx) <= gapX - 0.35 && Math.max(s.ax, s.bx) >= gapX + 0.35),
    'chybí kolize severní spojovací zdi v x=-379.95, z=2652').toBe(true);
    geom.dispose();
    geom2.dispose();
  });

  it('nepropustí oblohu škvírou mezi západním lícem portálu a věžičkami', () => {
    const geom = rockGeometry(0);
    const mesh = new Mesh(geom, new MeshBasicMaterial({ side: DoubleSide }));
    mesh.updateMatrixWorld(true);
    const ray = new Raycaster();
    // Šikmé paprsky z obou reálných kamer kabiny (na df33f586f prošla škvíra vedle bastionu/věžičky)
    const checks: [Vector3, Vector3, string][] = [
      [new Vector3(-377.5, 2.3, 2642.0), new Vector3(north.west - 0.15, 2.3, north.z + 0.2), 'sever-dole'],
      [new Vector3(-377.5, 6.0, 2642.0), new Vector3(north.west - 0.15, 6.0, north.z + 0.2), 'sever-hore'],
      [new Vector3(-364.8, 2.3, 2698.0), new Vector3(south.west - 0.15, 2.3, south.z - 0.2), 'jih-dole'],
      [new Vector3(-364.8, 7.5, 2698.0), new Vector3(south.west - 0.15, 7.5, south.z - 0.2), 'jih-hore'],
    ];
    for (const [origin, target, label] of checks) {
      const dir = target.clone().sub(origin).normalize();
      ray.set(origin, dir);
      const hits = ray.intersectObject(mesh);
      expect(hits.length, `škvíra ${label}`).toBeGreaterThan(0);
    }
    geom.dispose();
    (mesh.material as MeshBasicMaterial).dispose();
  });
});
