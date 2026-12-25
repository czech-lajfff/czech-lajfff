import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { TowerKit } from '../../src/world/towerModels';
import { cathedralButtresses } from '../../src/world/castle/cathedralButtress';
import { BUTTRESS_CENTER, PIERS } from '../../src/world/castle/cathedralPiers';

describe('opěrný systém katedrály v běžném modelu (#1411)', () => {
  it('pilíře mají líc ven ze všech stran a shora, ve všech úrovních', () => {
    for (const lod of [0, 1, 2]) {
      const k = new TowerKit();
      k.lod = lod;
      cathedralButtresses(k);
      k.group.updateMatrixWorld(true);
      // první zásah musí být přivrácená stěna; paprsek zadní strany trojúhelníků vynechává
      const hit = (from: THREE.Vector3, to: THREE.Vector3) =>
        new THREE.Raycaster(from, to.clone().sub(from).normalize()).intersectObject(k.group, true)[0]?.distance ?? Infinity;
      for (const { wall, inner, outer } of PIERS) {
        const len = Math.hypot(outer[0] - wall[0], outer[1] - wall[1]), d = [(outer[0] - wall[0]) / len, (outer[1] - wall[1]) / len];
        const at = (p: readonly number[], y: number, r = 0, s = 0) =>
          new THREE.Vector3(p[0] - BUTTRESS_CENTER[0] + d[0] * r - d[1] * s, y, p[1] - BUTTRESS_CENTER[1] + d[1] * r + d[0] * s);
        const y = lod < 2 ? 20 : -2;
        for (const [r, s] of [[3, 0], [0.3, 2.5], [0.3, -2.5]])
          expect(hit(at(outer, y, r, s), at(outer, y, 0.3)), `LOD ${lod} vnější pilíř`).toBeLessThan(Math.hypot(r - 0.3, s));
        // vnitřní pilíř stojí v přímce od zdi k vnějšímu
        const ri = Math.hypot(inner[0] - wall[0], inner[1] - wall[1]), down = hit(at(wall, 60, ri + 0.05), at(wall, 0, ri + 0.05));
        expect(60 - down, `LOD ${lod} špička vnitřního pilíře`).toBeGreaterThan(39);
      }
    }
  });
});
