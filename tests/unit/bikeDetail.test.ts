// Podrobná kola v Ultra (src/vehicles/ultra/bikeDetail.ts): stejná místa jako u jednoduchého modelu, jen jemnější tvar.
import { expect, it } from 'vitest';
import * as THREE from 'three';
import { bikeModel, cargoBikeModel, scooterModel } from '../../src/vehicles/models';
import { triCount } from '../../src/vehicles/colorGeo';
import { barHands, HAND_OUT, parkedBikeGeometry, setBikeDetail } from '../../src/vehicles/ultra/bikeDetail';

const stats = (root: THREE.Object3D) => {
  let meshes = 0, tris = 0;
  root.updateMatrixWorld(true);
  root.traverse((o) => { if (o instanceof THREE.Mesh) { meshes++; tris += triCount(o.geometry); } });
  return { meshes, tris, box: new THREE.Box3().setFromObject(root) };
};

for (const [kind, make] of [['ebike', bikeModel], ['cargoBike', cargoBikeModel], ['escooter', scooterModel]] as const) {
  it(`${kind}: podrobné díly stojí na zemi, drží rozměry a nepřidají draw cally`, () => {
    const m = make('#2ecc71'), plain = stats(m.root), before: THREE.BufferGeometry[] = [];
    m.root.traverse((o) => { if (o instanceof THREE.Mesh) before.push(o.geometry); });
    setBikeDetail(m, kind, '#2ecc71', true);
    const fine = stats(m.root);
    expect(fine.meshes).toBe(plain.meshes);
    expect(fine.tris).toBeGreaterThan(plain.tris * 5);
    expect(fine.tris).toBeLessThan(24000);
    expect(Math.abs(fine.box.min.y)).toBeLessThan(0.002);
    for (const axis of ['x', 'y', 'z'] as const) for (const side of ['min', 'max'] as const) expect(Math.abs(fine.box[side][axis] - plain.box[side][axis]), `${side} ${axis}`).toBeLessThan(0.07);
    m.root.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      expect(o.geometry.userData.shared).toBe(true);
      for (const name of ['position', 'normal', 'color']) expect([...(o.geometry.attributes[name].array as Float32Array)].every(Number.isFinite), `${o.userData.part} ${name}`).toBe(true);
    });
    // plášť je kruh: nejnižší a nejvyšší bod kola se při otáčení nezmění o víc než milimetr
    for (const w of m.wheels) {
      const p = (w as THREE.Mesh).geometry.attributes.position, r = w.userData.radius ?? m.wheelRadius!, dir = Array.from({ length: 180 }, () => 0);
      for (let i = 0; i < p.count; i++) for (let k = 0; k < 180; k += 1) dir[k] = Math.max(dir[k], p.getY(i) * Math.sin(k * Math.PI / 90) + p.getZ(i) * Math.cos(k * Math.PI / 90));
      expect(Math.max(...dir)).toBeLessThan(r + 0.001); expect(Math.min(...dir)).toBeGreaterThan(r - 0.001);
    }
    // za jízdy je stojánek sklopený nad zemí, odložené kolo na něm stojí
    const body = m.root.children.find((o) => o.userData.part === 'body') as THREE.Mesh, ridden = body.geometry;
    ridden.computeBoundingBox();
    expect(ridden.boundingBox!.min.y).toBeGreaterThan(0.09);
    const parked = parkedBikeGeometry(m, kind, '#2ecc71', `test|${kind}`), p = parked.attributes.position;
    expect(triCount(parked)).toBe(fine.tris);
    let foot = Infinity;
    for (let i = 0; i < p.count; i++) if (Math.abs(p.getX(i)) > 0.13) foot = Math.min(foot, p.getY(i));
    expect(Math.abs(foot)).toBeLessThan(0.004);
    expect(body.geometry).toBe(ridden);
    setBikeDetail(m, kind, '#2ecc71', false);
    const after: THREE.BufferGeometry[] = [];
    m.root.traverse((o) => { if (o instanceof THREE.Mesh) after.push(o.geometry); });
    expect(after).toEqual(before);
  });
}

it('ruce v Ultra leží shora na gripech a natočí se s řídítky', () => {
  for (const turn of [0, 0.4, -0.4]) for (const behind of [0, 0.17]) {
    const hands = barHands([0.1, 0.57], { half: 0.26, turn, behind });
    for (const [i, h] of hands.entries()) {
      const sign = i ? -1 : 1, x = sign * (0.26 + HAND_OUT) * Math.cos(turn) - behind * Math.sin(turn), z = 0.57 - sign * (0.26 + HAND_OUT) * Math.sin(turn) + behind * (1 - Math.cos(turn));
      // dlaň je od osy gripu na jeho poloměr, prsty kolmo na dlaň i na řídítka
      const from = [h.at[0] - x, h.at[1] - 0.1, h.at[2] - z], dot = (a: readonly number[], b: readonly number[]) => a.reduce((s, v, k) => s + v * b[k], 0);
      expect(Math.hypot(...from)).toBeCloseTo(0.0175, 6);
      expect(dot(from, h.palm)).toBeCloseTo(-0.0175, 6);
      expect(dot(h.fingers, h.palm)).toBeCloseTo(0, 6);
      expect(dot(h.fingers, [Math.cos(turn), 0, -Math.sin(turn)])).toBeCloseTo(0, 6);
    }
  }
});
