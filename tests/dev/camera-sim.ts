// Kamera bez vykreslování: skutečné `CameraRig`, `Player` a `Collision` na umělých scénách s pevnými časy snímků.
// Měří škubnutí obrazu, polohu postavy v záběru a průchod zdí; výsledek nezávisí na GPU ani na zatížení stroje.
// Použití: npx vite-node tests/dev/camera-sim.ts [--json] [--calm]
// Srovnání s jinou verzí: soubor zkopírovat do jejího checkoutu a spustit stejně.
import * as THREE from 'three';

const calm = process.argv.includes('--calm');
Object.assign(globalThis, {
  matchMedia: () => ({ matches: calm, addEventListener() {} }),
  document: { getElementById: () => null, createElement: () => ({ getContext: () => null, style: {} }) },
});
const { CameraRig } = await import('../../src/player/CameraRig');
const { Player } = await import('../../src/player/Player');
const { Collision } = await import('../../src/world/Collision');

interface Frame { t: number; cam: THREE.Vector3; body: THREE.Vector3; look: THREE.Vector3; wall: boolean; hidden: boolean; fov: number }
interface Scene {
  name: string; seconds: number; hz: (i: number) => number;
  height?: (x: number, z: number) => number;
  segs?: [number, number, number, number, number, number][];
  yaw: number; pitch?: number; keys: (t: number) => string[]; turn?: (t: number) => number;
  /** vozidlo: rychlost a směr podle času místo chůze */
  drive?: (t: number) => { speed: number; heading: number; bump?: number }; seat?: boolean;
  /** do kdy (s) hráč stojí vedle vozidla, než do něj nastoupí */
  board?: number;
}

const steady = (hz: number) => () => 1 / hz;
/** snímky 60 Hz s kolísáním ±4 ms, jaké mají vytížené počítače */
const uneven = (i: number) => 1 / 60 + [0.004, -0.003, 0.002, -0.004, 0.001][i % 5];
const post = (x: number, z: number, r: number): [number, number, number, number, number, number][] =>
  [[x - r, z - r, x + r, z - r, 0, 4], [x + r, z - r, x + r, z + r, 0, 4], [x + r, z + r, x - r, z + r, 0, 4], [x - r, z + r, x - r, z - r, 0, 4]];
const many = (n: number, f: (i: number) => [number, number, number, number, number, number][]) => Array.from({ length: n }, (_, i) => f(i)).flat();

const SCENES: Scene[] = [
  { name: 'chůze 60 Hz', seconds: 6, hz: steady(60), yaw: 0, keys: () => ['KeyW'] },
  { name: 'chůze 144 Hz', seconds: 6, hz: steady(144), yaw: 0, keys: () => ['KeyW'] },
  { name: 'chůze, kolísavé snímky', seconds: 6, hz: uneven, yaw: 0, keys: () => ['KeyW'] },
  { name: 'běh, kolísavé snímky', seconds: 6, hz: uneven, yaw: 0, keys: () => ['KeyW', 'ShiftLeft'] },
  { name: 'schody 15 cm', seconds: 6, hz: steady(60), yaw: 0, keys: () => ['KeyW'],
    height: (_x, z) => z < 3 ? 0 : Math.min(30, Math.floor((z - 3) / 0.32) + 1) * 0.15 },
  { name: 'kolem sloupků lamp', seconds: 8, hz: steady(60), yaw: 0, keys: () => ['KeyA'],
    segs: many(9, i => post(3 + i * 4, -3, 0.08)) },
  { name: 'podél podloubí', seconds: 8, hz: steady(60), yaw: 0, keys: () => ['KeyA'],
    segs: many(9, i => post(3 + i * 4, -3, 0.5)) },
  { name: 'za roh domu', seconds: 5, hz: steady(60), yaw: 0, keys: () => ['KeyA'], segs: [[4, -2, 60, -2, 0, 15], [4, -2, 4, -40, 0, 15]] },
  { name: 'schody u zdi vpravo', seconds: 7, hz: steady(60), yaw: 0, keys: () => ['KeyW'], segs: [[-0.9, -40, -0.9, 60, 0, 15]],
    height: (_x, z) => z < 3 ? 0 : Math.min(30, Math.floor((z - 3) / 0.32) + 1) * 0.15 },
  { name: 'pod podloubí', seconds: 9, hz: steady(60), yaw: 0, keys: () => ['KeyW'],
    segs: [[-2, 6, 2, 6, 3, 15], [2, 6, 2, 60, 0, 15], ...many(9, i => post(-1.6, 6 + i * 4, 0.4))] },
  { name: 'úzká ulice, otočení', seconds: 6, hz: steady(60), yaw: 0, keys: () => ['KeyW'], turn: t => t > 2 && t < 4 ? 1.2 : 0,
    segs: [[-1.4, -40, -1.4, 60, 0, 15], [1.4, -40, 1.4, 60, 0, 15]] },
  { name: 'zády 0,4 m u zdi', seconds: 5, hz: steady(60), yaw: 0, keys: t => t > 3 ? ['KeyW'] : [], segs: [[-20, -0.4, 20, -0.4, 0, 15]] },
  { name: 've vnitřním rohu, otočení', seconds: 6, hz: steady(60), yaw: 0, keys: () => [], turn: t => t > 1.5 && t < 4.5 ? 0.8 : 0,
    segs: [[-20, -0.45, 0.45, -0.45, 0, 15], [0.45, -0.45, 0.45, 20, 0, 15]] },
  { name: 'auto 50 km/h, dlažba', seconds: 6, hz: uneven, yaw: 0, keys: () => [], drive: t => ({ speed: Math.min(14, t * 4), heading: 0, bump: 0.02 }) },
  { name: 'auto, zatáčka', seconds: 8, hz: steady(60), yaw: 0, keys: () => [], drive: t => ({ speed: 10, heading: t < 3 ? 0 : Math.min(1.57, (t - 3) * 0.6) }) },
  { name: 'auto, slalom 40 km/h', seconds: 9, hz: steady(60), yaw: 0, keys: () => [], drive: t => ({ speed: 11, heading: 0.35 * Math.sin(t * 1.6) }) },
  { name: 'auto 120 km/h, brzda', seconds: 14, hz: steady(60), yaw: 0, keys: () => [], drive: t => ({ speed: t < 9 ? Math.min(33, t * 5) : Math.max(0, 33 - (t - 9) * 8), heading: 0 }) },
  { name: 'auto, couvání', seconds: 9, hz: steady(60), yaw: 0, keys: () => [], drive: t => ({ speed: t < 2 ? 0 : t < 6 ? -Math.min(4, (t - 2) * 2) : 0, heading: 0 }) },
  { name: 'nástup do auta', seconds: 5, hz: steady(60), yaw: 0, keys: () => [], board: 2, drive: () => ({ speed: 0, heading: 1.8 }) },
  { name: 'z kabiny 50 km/h', seconds: 6, hz: uneven, yaw: 0, keys: () => [], seat: true, drive: t => ({ speed: Math.min(14, t * 4), heading: 0 }) },
];

let cost = 0, calls = 0;
function run(scene: Scene): Frame[] {
  const height = scene.height ?? (() => 0);
  const terrain = { bbox: { minX: -500, minZ: -500, maxX: 500, maxZ: 500 }, heightAt: height, water: { pool: () => 0, levels: [0] } };
  const collision = new Collision(terrain as never, { walls: [], deckAt: () => null } as never);
  collision.addSegs('scéna', (scene.segs ?? []).map(([ax, az, bx, bz, base, top]) => ({ ax, az, bx, bz, base, top, id: -1 })) as never);
  let t = 0;
  const down = (k: string) => scene.keys(t).includes(k);
  const input = { mouseDX: 0, mouseDY: 0, wheel: 0, uiOpen: false, isDown: down, pressed: () => false, takeEdges: () => [],
    axis: (n: string, p: string) => Number(down(p)) - Number(down(n)) };
  const camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.3, 5000);
  const rig = new CameraRig(camera, input as never, collision), player = new Player(input as never, collision);
  const car = new THREE.Vector3();
  player.spawn(0, 0, scene.yaw);
  rig.yaw = scene.yaw; rig.pitch = scene.pitch ?? 0.25;
  if (scene.drive && !scene.board) {
    rig.setMode(8, 2.2, true);
    if (scene.seat) { rig.firstPerson = rig.firstPersonSeat = true; rig.firstPersonOffset.set(0.35, 1.2, 0.1); }
  }
  // starší verze tyto vlastnosti nemá; přiřazení jí nevadí
  Object.assign(rig, { motionMode: scene.drive && !scene.board ? 'vehicle' : 'foot', driving: !!scene.drive && !scene.board, reducedMotion: calm });
  let aboard = !scene.board;
  rig.target.copy(player.pos); rig.snap();
  const out: Frame[] = [], body = new THREE.Vector3();
  for (let i = 0; t < scene.seconds; i++) {
    const dt = scene.hz(i);
    t += dt;
    if (scene.drive && !aboard && t >= scene.board!) {
      // stejně jako Vehicles.enter: režim, výška a směr se změní v jednom snímku
      aboard = true; car.set(1.3, 0, 0.4);
      rig.setMode(8, 2.2, true); rig.yaw = scene.drive(t).heading;
      Object.assign(rig, { motionMode: 'vehicle', driving: true });
    }
    if (scene.drive && aboard) {
      const d = scene.drive(t);
      car.x += Math.sin(d.heading) * d.speed * dt; car.z += Math.cos(d.heading) * d.speed * dt;
      car.y = (d.bump ?? 0) * Math.sin(car.z * 9);
      rig.target.copy(car); rig.followYaw = rig.firstPersonHeading = d.heading;
      body.copy(car);
    } else {
      rig.yaw += (scene.turn?.(t) ?? 0) * dt;
      player.update(dt, rig.yaw);
      rig.target.copy((player as unknown as { viewPos?: THREE.Vector3 }).viewPos ?? player.pos);
      rig.followYaw = player.heading;
      body.copy(player.avatar.root.position);
    }
    const started = performance.now();
    rig.update(dt);
    cost += performance.now() - started; calls++;
    camera.updateMatrixWorld();
    // zeď vadí až před ořezovou rovinou, ne u samotného středu kamery
    const eye = { x: body.x, y: body.y + 1.5, z: body.z }, c = camera.getWorldDirection(new THREE.Vector3()).multiplyScalar(camera.near + 0.02).add(camera.position);
    out.push({ t, cam: camera.position.clone(), body: body.clone(), look: body.clone().setY(body.y + 1).applyMatrix4(camera.matrixWorldInverse),
      wall: !rig.firstPerson && collision.rayDistance3d(eye.x, eye.y, eye.z, c.x, c.y, c.z) !== null,
      hidden: !scene.drive && collision.rayDistance3d(camera.position.x, camera.position.y, camera.position.z,
        body.x + Math.sin(rig.yaw) * 12, body.y + 2.6, body.z + Math.cos(rig.yaw) * 12) !== null,
      fov: 62 + ((rig as unknown as { fovBoost?: number }).fovBoost ?? 0) });
  }
  return out;
}

const max = (a: number[]) => a.reduce((m, v) => Math.max(m, v), 0);
const rows = SCENES.map((scene) => {
  const f = run(scene).filter(x => x.t > 1);
  const pop: number[] = [], shift: number[] = [], rise: number[] = [], jerk: number[] = [], jump: number[] = [];
  for (let i = 2; i < f.length; i++) {
    const a = f[i - 1], b = f[i], z = f[i - 2], dt = b.t - a.t;
    const arm = (q: Frame) => q.cam.distanceTo(q.body);
    pop.push(Math.abs(arm(b) - arm(a)) / dt);
    // škubnutí postavy v záběru: druhá diference polohy v souřadnicích kamery
    shift.push(b.look.clone().addScaledVector(a.look, -2).add(z.look).length());
    // ráz samotné kamery ve světě, nezávislý na tom, co postava nebo vozidlo právě dělá
    jump.push(b.cam.clone().addScaledVector(a.cam, -2).add(z.cam).length());
    rise.push(Math.abs(b.cam.y - a.cam.y) / dt);
    jerk.push(Math.abs((b.cam.y - a.cam.y) / dt - (a.cam.y - z.cam.y) / (a.t - z.t)));
  }
  const round = (v: number, n = 2) => Number(v.toFixed(n));
  return { scéna: scene.name, 'změna ramene m/s': round(max(pop), 1), 'škubnutí mm': round(1000 * Math.sqrt(shift.reduce((s, v) => s + v * v, 0) / shift.length), 1),
    'škubnutí max mm': round(1000 * max(shift), 0), 'skok kamery mm': round(1000 * max(jump), 0), 'svisle m/s': round(max(rise)), 'svislý ráz m/s': round(max(jerk)),
    'rameno min–max m': `${round(Math.min(...f.map(q => q.cam.distanceTo(q.body))))}–${round(max(f.map(q => q.cam.distanceTo(q.body))))}`,
    // výhled do výšky 2,6 m 12 m před postavou nesmí zakrýt zeď vedle ani nad průchodem
    'na boku mm': `${Math.round(-1000 * max(f.map(q => q.look.x)))}…${Math.round(1000 * max(f.map(q => -q.look.x)))}`, 'zakrytý výhled %': Math.round(100 * f.filter(q => q.hidden).length / f.length),
    'snímky za překážkou': f.filter(q => q.wall).length, 'FOV max': round(max(f.map(q => q.fov)), 1) };
});
if (process.argv.includes('--json')) console.log(JSON.stringify(rows)); else console.table(rows);
console.log(`CameraRig.update: průměr ${(cost * 1000 / calls).toFixed(1)} µs na snímek`);
