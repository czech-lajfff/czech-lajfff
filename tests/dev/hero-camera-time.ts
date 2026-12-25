// Čas kamery Péráka bez vykreslování: stejná dráha letu nad skutečnými budovami centra, pevný krok 1/60 s.
// Použití: npx vite-node tests/dev/hero-camera-time.ts [--rounds=20]
// Srovnání s jinou verzí: soubor zkopírovat do jejího checkoutu a pouštět střídavě na stroji bez jiné zátěže.
// Kontrola viditelnosti proti vykresleným budovám se jen počítá (potřebuje scénu), její cena se nastaví přes --visual=ms.
import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { decodeBase, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import type { BuildingInfo } from '../../src/world/Buildings';

Object.assign(globalThis, {
  matchMedia: () => ({ matches: false, addEventListener() {} }),
  document: { getElementById: () => null, createElement: () => ({ getContext: () => null, style: {} }) },
});
const { CameraRig } = await import('../../src/player/CameraRig');
const { Collision } = await import('../../src/world/Collision');
const { sampleHeight } = await import('../../src/world/heightfield');
const arg = (name: string, value: number) => Number(process.argv.find(a => a.startsWith(`--${name}=`))?.split('=')[1] ?? value);
const read = (name: string) => { const b = readFileSync(new URL(`../../public/data/${name}`, import.meta.url)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; };

const data = decodeTerrain(read('terrain.bin')), { bbox } = decodeBase(read('world/base.bin'));
const terrain = { bbox, heightAt: (x: number, z: number) => sampleHeight(data, x, z), water: { pool: () => 0, levels: [0] } };
const collision = new Collision(terrain as never, { walls: [], deckAt: () => null } as never);
for (const key of ['-1_-1', '-1_0', '0_-1', '0_0']) {
  const infos = decodeTile(read(`world/t_${key}.bin`)).buildings.map((rec: BuildingInfo['rec']) => {
    let base = Infinity;
    for (let i = 0; i < rec.p.length; i += 2) base = Math.min(base, terrain.heightAt(rec.p[i]!, rec.p[i + 1]!));
    return { rec, base, top: base + rec.h, flatTop: true } as BuildingInfo;
  });
  collision.addTile(key, infos);
}
// body z hero.mjs: přelet ulice a dvě plachtění na náměstí, druhé kolem vánočního stánku
const FLIGHTS = [
  { glide: false, speed: 14, p: [[52.4, 21.6, -37], [52.8, 23, -34.4], [53.2, 23.7, -32], [53.6, 23.5, -29.3], [53.9, 22.6, -26.9], [54.4, 19.9, -23.5]] },
  { glide: true, speed: 14, p: [[51.5, 21.7, -22.1], [37.8, 19.3, -15.1], [25.2, 17, -8.5], [12.7, 14.4, -4.3], [2.6, 12.1, -0.6], [-4.9, 10.1, -0.9], [-8, 8.8, -6.6], [-10.9, 7.2, -14.9]] },
  { glide: true, speed: 14, p: [[51.5, 21.7, -22.1], [37.8, 19.3, -15.1], [21.2, 16.2, -6.3], [10.1, 13.7, 2], [5.5, 9.4, 12], [6, 8.4, 14.5]] },
];
const stalls = [{ x: 7.484, y: 7.217, z: 10.998, heading: -2.1466, length: 2.5, width: 3.6, bottom: 7.217, top: 10.517 }];
const visualMs = arg('visual', 0), rounds = arg('rounds', 20);
let visual = 0, near = 0, frames = 0;
const times: number[] = [];
for (let round = 0; round < rounds; round++) for (const flight of FLIGHTS) {
  const curve = new THREE.CatmullRomCurve3(flight.p.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
  const steps = Math.round(curve.getLength() / flight.speed * 60), at = (i: number) => curve.getPointAt(Math.min(1, i / steps));
  const rig = new CameraRig(new THREE.PerspectiveCamera(62, 16 / 9, 0.3, 5000), { mouseDX: 0, mouseDY: 0, wheel: 0, uiOpen: false } as never, collision);
  rig.avoidBuildingClip = rig.heroAirborne = true; rig.heroGliding = flight.glide;
  rig.cameraObstacles = () => stalls;
  rig.cameraVisualFraction = () => {
    visual++;
    for (const end = performance.now() + visualMs; performance.now() < end;);
    return 1;
  };
  const start = at(0), next = at(1);
  rig.yaw = Math.atan2(next.x - start.x, next.z - start.z); rig.target.copy(start); rig.snap();
  for (let i = 0; i < steps; i++) {
    const p = at(i);
    rig.heroVelocity.copy(at(i + 1)).sub(p).multiplyScalar(60);
    rig.target.copy(p);
    const from = performance.now();
    rig.update(1 / 60);
    // první kolo jen zahřívá překladač
    if (round) { times.push(performance.now() - from); frames++; if (i > 30 && rig.camera.position.distanceTo(p) < 5.95) near++; }
  }
}
times.sort((a, b) => a - b);
const q = (k: number) => times[Math.min(times.length - 1, Math.floor(times.length * k))]!.toFixed(3);
console.log(JSON.stringify({ mean: Number((times.reduce((a, b) => a + b, 0) / times.length).toFixed(4)), p50: q(0.5), p95: q(0.95), max: q(1), frames, visualPerRound: visual / rounds, near }));
