import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { glowGeometries, StreetLamps } from '../../src/city/StreetLamps';
import type { Collision } from '../../src/world/Collision';

function row(): StreetLamps {
  const lamps = new StreetLamps({ terrain: {}, addSegs() {}, addVehicleObstacles() {}, removeTile() {}, bridges: {} } as unknown as Collision);
  // střídavě blízké a vzdálené, ať se pořadí při řazení opravdu mění
  lamps.addFixed('zkouska', Array.from({ length: 40 }, (_, i) => ({ x: (i % 2 ? 300 : 0) + i * 5, y: 2 + i, z: 40 + i })));
  lamps.quality = 'medium'; lamps.on.value = 1; return lamps;
}
const camera = () => { const c = new THREE.PerspectiveCamera(); c.position.set(0, 2, 0); c.lookAt(200, 2, 100); c.updateMatrixWorld(); return c; };
type Inner = { glowGeo: THREE.InstancedBufferGeometry; gloss: THREE.Mesh; glow: THREE.Mesh };

describe('odlesk lamp na zemi', () => {
  it('kreslí se jen u lamp, které ho mají, a záře zůstane u všech', () => {
    const lamps = row(), g = (lamps as unknown as Inner); lamps.wet.value = 1; lamps.update(camera());
    const { iBase, iPar } = g.glowGeo.attributes, { glow, gloss } = lamps.stats, seen = new Set<number>();
    expect(glow).toBe(40); expect(gloss).toBeGreaterThan(5); expect(gloss).toBeLessThan(35);
    for (let i = 0; i < glow; i++) {
      const near = Math.hypot(iBase.getX(i), iBase.getZ(i)) < 160;
      expect(iPar.getX(i)).toBe(near ? 1 : 0); expect(i < gloss).toBe(near);
      seen.add(iBase.getY(i));
    }
    expect(seen.size).toBe(40); // žádná lampa se při řazení neztratila
    expect(g.gloss.visible).toBe(true);
  });

  it('za sucha a za dne se odlesk nekreslí vůbec', () => {
    const lamps = row(), g = (lamps as unknown as Inner); lamps.wet.value = 0; lamps.update(camera());
    expect(g.glow.visible).toBe(true); expect(g.gloss.visible).toBe(false);
    lamps.wet.value = 1; lamps.update(camera()); expect(g.gloss.visible).toBe(true);
    lamps.on.value = 0; lamps.update(camera()); expect(g.glow.visible || g.gloss.visible).toBe(false);
  });

  it('obě geometrie čtou stejná data lamp', () => {
    const { glow, gloss } = glowGeometries(8);
    expect(glow.index!.count / 3).toBe(2); expect(gloss.index!.count / 3).toBe(10);
    for (const name of ['iBase', 'iHead', 'iPar', 'iCol']) expect(gloss.getAttribute(name)).toBe(glow.getAttribute(name));
  });
});
