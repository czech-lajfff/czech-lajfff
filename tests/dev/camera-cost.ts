// Cena `CameraRig.update` na skutečných domech a zaparkovaných autech kolem Staroměstského náměstí (bez GPU a prohlížeče).
// Vypíše µs na snímek a otisk všech poloh kamery: stejný otisk před a po úpravě = stejné chování.
// Použití: npx vite-node tests/dev/camera-cost.ts
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import * as THREE from 'three';
import { decodeTile, tileFile } from '../../src/data/worldCodec.mjs';

Object.assign(globalThis, {
  matchMedia: () => ({ matches: false, addEventListener() {} }),
  document: { getElementById: () => null, createElement: () => ({ getContext: () => null, style: {} }) },
});
const { CameraRig } = await import('../../src/player/CameraRig');
const { Collision } = await import('../../src/world/Collision');

const terrain = { bbox: { minX: -2000, minZ: -2000, maxX: 2000, maxZ: 2000 }, heightAt: () => 0, water: { pool: () => 0, levels: [0] } };
const collision = new Collision(terrain as never, { walls: [], deckAt: () => null } as never);
const cars: { x: number; y: number; z: number; heading: number; length: number; width: number; bottom: number; top: number }[] = [];
const roads: number[][] = [];
for (let tx = -2; tx <= 1; tx++) for (let tz = -2; tz <= 1; tz++) {
  const file = `public/data/world/${tileFile(tx, tz)}`;
  if (!existsSync(file)) continue;
  const tile = decodeTile(readFileSync(file));
  const segs = tile.buildings.flatMap((b: { p: ArrayLike<number>; h: number; minH?: number }) => {
    const out = [];
    for (let i = 0, n = b.p.length; i < n; i += 2) out.push({ ax: b.p[i], az: b.p[i + 1], bx: b.p[(i + 2) % n], bz: b.p[(i + 3) % n], base: b.minH ?? 0, top: b.h, id: -1 });
    return out;
  });
  collision.addSegs(`${tx}:${tz}`, segs as never);
  const parked = tile.cars ?? [];
  for (let i = 0; i < parked.length; i += 3) cars.push({ x: parked[i], y: 0, z: parked[i + 1], heading: parked[i + 2], length: 4.4, width: 1.8, bottom: 0, top: 1.5 });
  for (const r of tile.roads) if (r.p.length >= 8) roads.push(Array.from(r.p as ArrayLike<number>));
}

const input = { mouseDX: 0, mouseDY: 0, wheel: 0, uiOpen: false, isDown: () => false, pressed: () => false };
const camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.3, 5000);
const rig = new CameraRig(camera, input as never, collision);
rig.cameraObstacles = (x, z, radius) => cars.filter(c => (c.x - x) ** 2 + (c.z - z) ** 2 <= (radius + 2.4) ** 2);

// chůze po ulicích od nejbližších k náměstí, s otáčením pohledu jako myší
roads.sort((a, b) => Math.hypot(a[0], a[1]) - Math.hypot(b[0], b[1]));
function walk(limit: number): { us: number; digest: string; frames: number } {
  const hash = createHash('sha256'), dt = 1 / 60;
  let cost = 0, frames = 0, t = 0;
  rig.yaw = 0; rig.pitch = 0.25;
  for (const p of roads.slice(0, limit)) {
    rig.target.set(p[0], 0, p[1]); rig.snap();
    for (let i = 0; i + 3 < p.length && frames < 40000; i += 2) {
      const dx = p[i + 2] - p[i], dz = p[i + 3] - p[i + 1], length = Math.hypot(dx, dz), steps = Math.ceil(length / (1.5 * dt));
      const heading = Math.atan2(dx, dz);
      for (let s = 0; s < Math.min(steps, 600); s++, frames++) {
        t += dt;
        rig.target.set(p[i] + dx * s / steps, 0, p[i + 1] + dz * s / steps);
        rig.yaw = heading + Math.sin(t * 0.7) * 0.9;
        rig.followYaw = heading;
        const started = performance.now();
        rig.update(dt);
        cost += performance.now() - started;
        hash.update(`${camera.position.x.toFixed(6)},${camera.position.y.toFixed(6)},${camera.position.z.toFixed(6)};`);
      }
    }
  }
  return { us: cost * 1000 / frames, digest: hash.digest('hex').slice(0, 16), frames };
}
walk(60); // zahřátí
const runs = [walk(400), walk(400), walk(400)];
console.log(`CameraRig.update: ${runs.map(r => r.us.toFixed(1)).join(' / ')} µs na snímek, ${runs[0].frames} snímků, otisk ${runs.map(r => r.digest).join(' ')}`);
