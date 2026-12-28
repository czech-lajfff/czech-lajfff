// Loreta: nárožní pole ambitu vedle pavilonů nejsou holá zeď (půlkruhové okno nad výklenkem se sousoším).
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { loreta } from '../../src/world/loretaModel';
import { PAVILION, WEST } from '../../src/world/loretaPlan';
import { TowerKit } from '../../src/world/towerModels';

describe('Loreta', () => {
  it.each([0, 1])('má v nárožních polích okno i sousoší (úroveň %i)', (lod) => {
    const k = new TowerKit();
    k.lod = lod;
    loreta(k);
    k.group.updateMatrixWorld(true);
    const window = [0, 0], statue = [0, 0], v = new THREE.Vector3();
    k.group.traverse((o) => {
      const p = (o as THREE.Mesh).geometry?.getAttribute('position');
      for (let i = 0; p && i < p.count; i++) {
        v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld);
        [(-27.8 + WEST.axis - PAVILION.outer) / 2, (WEST.axis + PAVILION.outer + 28.1) / 2].forEach((x, side) => {
          if (Math.abs(v.x - x) > 1.3 || v.z < WEST.side + 0.01 || v.z > WEST.front + 0.3) return;
          if (v.y > 7.2 && v.y < 8.6) window[side]++;
          if (v.y > 3 && v.y < 5.2) statue[side]++;
        });
      }
    });
    for (const side of [0, 1]) { expect(window[side]).toBeGreaterThan(0); expect(statue[side]).toBeGreaterThan(0); }
  });
});
