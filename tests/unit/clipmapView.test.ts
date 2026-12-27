import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { buildClipmapGeometry } from '../../src/world/Terrain';
import { ClipmapView, viewCone } from '../../src/world/clipmapView';

const grid = buildClipmapGeometry(10, 8), END = grid.userData.levelEnd[5] as number;
const camera = (x: number, z: number, yaw: number, pitch: number, roll = 0) => {
  const c = new THREE.PerspectiveCamera(62, 1280 / 720, 0.3, 40000);
  c.position.set(x, 40, z); c.rotation.set(pitch, yaw, roll, 'YXZ'); c.updateMatrixWorld(); c.updateProjectionMatrix(); return c;
};
const setup = (cam: THREE.Camera) => {
  const geo = ClipmapView.wrap(grid), view = new ClipmapView(); view.camera = cam; geo.setDrawRange(0, END); return { geo, view };
};
const key = (a: ArrayLike<number>, t: number) => `${a[t]},${a[t + 1]},${a[t + 2]}`;

const samples = [[0, 0], [1, 0], [0, 1], [1 / 3, 1 / 3], [0.5, 0.5], [0.5, 0], [0, 0.5]];
const heights = [-60, 0, 39, 120, 400];

/** žádný vynechaný trojúhelník nesmí být v záběru, ať má terén jakoukoli výšku */
function holes(geo: THREE.BufferGeometry, cam: THREE.Camera, center: THREE.Vector2, scale: number): number {
  const { start, count } = geo.drawRange, idx = geo.index!.array, pos = geo.getAttribute('position'), drawn = new Set<string>();
  for (let t = start; t < start + count; t += 3) drawn.add(key(idx, t));
  const f = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)), p = new THREE.Vector3();
  let bad = 0;
  for (let t = 0; t < END; t += 3) {
    if (drawn.has(key(idx, t))) continue;
    // vzorky uvnitř trojúhelníku v různých výškách
    const a = idx[t], b = idx[t + 1], c = idx[t + 2];
    const ax = pos.getX(a), bx = pos.getX(b), cx = pos.getX(c);
    const az = pos.getZ(a), bz = pos.getZ(b), cz = pos.getZ(c);
    for (const [u, v] of samples) {
      p.x = (ax * (1 - u - v) + bx * u + cx * v) * scale + center.x;
      p.z = (az * (1 - u - v) + bz * u + cz * v) * scale + center.y;
      for (const y of heights) {
        p.y = y;
        if (f.containsPoint(p)) bad++;
      }
    }
  }
  return bad;
}

describe('terén jen v záběru', () => {
  it('nevynechá nic, co je vidět, a běžný pohled ušetří aspoň polovinu', () => {
    for (const scale of [1, 2]) for (let i = scale - 1; i < 24; i += 2) {
      const cam = camera(-620 + i * 3, 686 - i * 2, i * 0.53, (i % 7 - 3) * 0.12, (i % 3 - 1) * 0.1), center = new THREE.Vector2(-640, 640), { geo, view } = setup(cam);
      view.before(geo, cam, center, scale);
      expect(holes(geo, cam, center, scale)).toBe(0);
      if (Math.abs(cam.rotation.x) < 0.2 && geo.drawRange.start) expect(geo.drawRange.count).toBeLessThan(END / 2);
      view.after(geo);
      expect(geo.drawRange).toMatchObject({ start: 0, count: END });
    }
  });

  it('otáčení po malých krocích, skok o 180° i chůze: nikdy díra', () => {
    const cam = camera(20, 46, 0, -0.05), center = new THREE.Vector2(0, 0), { geo, view } = setup(cam);
    let version = geo.index!.version, uploads = 0;
    for (let i = 0; i < 60; i++) {
      cam.rotation.y += i === 30 ? Math.PI : 0.05; cam.position.x += 0.7; cam.fov = i > 45 ? 25 : 62; cam.updateProjectionMatrix(); cam.updateMatrixWorld();
      view.before(geo, cam, center, 1);
      if (i % 3 === 0 || i === 31) expect(holes(geo, cam, center, 1)).toBe(0);
      view.after(geo);
      if (geo.index!.version !== version) { version = geo.index!.version; uploads++; }
    }
    expect(uploads).toBeLessThan(25); // ne každý snímek
  });

  it('jiná kamera, pohled dolů a jiná síť kreslí vše nebo vyberou znovu', () => {
    const cam = camera(0, 0, 0, 0), center = new THREE.Vector2(), { geo, view } = setup(cam);
    view.before(geo, camera(0, 0, 1, 0), center, 1); expect(geo.drawRange).toMatchObject({ start: 0, count: END });
    view.before(geo, new THREE.OrthographicCamera(), center, 1); expect(geo.drawRange.start).toBe(0);
    const down = camera(0, 0, 0, -1.2); view.camera = down;
    view.before(geo, down, center, 1); expect(geo.drawRange).toMatchObject({ start: 0, count: END });
    view.camera = cam; view.before(geo, cam, center, 1); expect(geo.drawRange.start).toBe(grid.index!.count); view.after(geo);
    const other = ClipmapView.wrap(grid); other.setDrawRange(0, END);
    view.before(other, cam, center, 1); expect(holes(other, cam, center, 1)).toBe(0);
    expect(grid.index!.count).toBe(grid.userData.levelEnd[7]); // společná síť zůstala netknutá
  });

  it('výseč drží rohy záběru i při náklonu', () => {
    const cone = viewCone(camera(0, 0, 0.4, 0, 0), { x: 0, z: 0, yaw: 0, half: 0 })!;
    expect(cone.half).toBeCloseTo(Math.atan(Math.tan(31 * Math.PI / 180) * 16 / 9), 4);
    expect(viewCone(camera(0, 0, 0, -Math.PI / 2), { x: 0, z: 0, yaw: 0, half: 0 })).toBeNull();
  });

  it('přepočet stojí zlomek milisekundy', () => {
    const cam = camera(0, 0, 0, 0), center = new THREE.Vector2(), { geo, view } = setup(cam), t = performance.now();
    for (let i = 0; i < 100; i++) { cam.rotation.y += 0.3; cam.updateMatrixWorld(); view.before(geo, cam, center, 1); view.after(geo); }
    const ms = (performance.now() - t) / 100; console.log(`přepočet ${ms.toFixed(3)} ms`);
    expect(ms).toBeLessThan(5);
  });
});
