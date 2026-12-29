import { expect, it } from 'vitest';
import { Mesh, MeshStandardMaterial, Raycaster, Vector3 } from 'three';
import { FRONT } from '../../src/world/klementinumPlan';
import { TowerKit, TOWER_MODELS } from '../../src/world/towerModels';

it('všechny tři oblouky Salvátora mají obě ostění a zastíněnou zadní stěnu', () => {
  for (const lod of [0, 1]) {
    const k = new TowerKit();
    k.lod = lod;
    TOWER_MODELS.salvator(k);
    k.group.updateMatrixWorld(true);
    const hit = (x: number, z: number, dx: number, dz: number) =>
      new Raycaster(new Vector3(FRONT.x + x, 2, FRONT.z + z), new Vector3(dx, 0, dz)).intersectObject(k.group)[0];
    const light = (m: Mesh) => (m.material as MeshStandardMaterial).color.g;
    const face = light(hit(-2, 4.3, 1, 0).object as Mesh);
    for (const a of FRONT.arches) {
      for (const side of [-1, 1]) {
        const jamb = hit(1.5, a.s, 0, side);
        expect(jamb?.distance).toBeCloseTo(a.w / 2);
        expect(light(jamb.object as Mesh)).toBeLessThan(face);
      }
      const rear = hit(-1, a.s + a.w * 0.45, 1, 0);
      expect(rear.distance).toBeCloseTo(1 - FRONT.wall, 1);
      expect(light(rear.object as Mesh)).toBeLessThan(face * 0.65);
    }
  }
});
