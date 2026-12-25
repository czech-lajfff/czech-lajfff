import { expect, it } from 'vitest';
import { CLEANUP, cleanupPose, cleanupSpot, walkerChance, dogProfile, PICK_UP } from '../../src/city/dogLogic';

it('venčení vrcholí ráno a večer v parcích, v mrazu a dešti řídne', () => {
  const peak = walkerChance(7, 15, 0, true, true);
  expect(peak).toBe(walkerChance(18, 15, 0, true, true));
  for (const chance of [
    walkerChance(12, 15, 0, true, true),
    walkerChance(7, -2, 0, true, true),
    walkerChance(7, 15, 1, true, true),
    walkerChance(7, 15, 0, false, false),
  ])
    expect(chance).toBeLessThan(peak);
  expect(walkerChance(7, 15, 0, false, true)).toBeLessThan(walkerChance(7, 15, 0, false, false));
  expect(peak).toBeLessThan(1);
});

it('profil drží při stejném semínku; pes není u každého chodce', () => {
  expect(dogProfile(5, 0)).toBeUndefined();
  const profiles = Array.from({ length: 1500 }, (_, i) => dogProfile(i, 1)!);
  expect(profiles[5].shape).toBe(dogProfile(5, 1)!.shape);
  expect(new Set(profiles.map((d) => d.shape)).size).toBe(5);
  expect(new Set(profiles.map((d) => d.name))).toEqual(new Set(['Ben', 'Max', 'Bety']));
  expect(PICK_UP).toBeGreaterThan(0.5);
});

it('po přestávce pes zanechá hromádku; sáček putuje až ke skutečnému dostupnému koši', async () => {
  const { Dogs } = await import('../../src/city/dogs');
  const { Scene } = await import('three');
  const { FURN_KINDS } = await import('../../src/data/worldCodec.mjs');
  const bin = FURN_KINDS.indexOf('waste_basket');
  const ctx = {
    scene: new Scene(),
    time: { today: { y: 2026, m: 6, d: 15 }, hours: 7 },
    camera: { position: { x: 0, y: 2, z: 5 } },
    settings: { drawDistance: 1400 },
    player: { pos: { x: 0, y: 0, z: 10 } },
    collision: { groundAt: () => ({ y: 0 }), feetAt: () => 0 },
    world: { tilesNear: () => [{ data: { trees: [], furn: [4, 0, bin, 0, 0, -1, bin, 0] } }] },
  } as unknown as import('../../src/core/ctx').GameCtx;
  const system = new Dogs(ctx, () => [{ x: 1, z: 0 }]);
  const dog = dogProfile(1, 1)!;
  // Vynucený čtvrtý odpočinek, tentokrát páníček uklidí.
  Object.assign(dog, { timer: 0, stops: 3, rnd: () => 0 });
  const owner = {
    x: 0,
    y: 0,
    z: 0,
    h: 0,
    look: { height: 1.75 },
    dog,
    path: { pts: [0, 0, 10, 0], cum: [0, 10] },
    s: 0,
    dir: 1,
    vx: 0,
    vz: 0,
    pause: 0,
  } as unknown as import('../../src/city/Pedestrians').Ped;
  const tick = (dt: number) => system.update([owner], dt, 0, 15);
  tick(0.016);
  expect(dog.pickup).toBeDefined();
  expect(dog.targetX).toBe(1); // očichává lampu
  const wait = (seconds: number) => { for (let i = 0; i < seconds * 30; i++) tick(1 / 30); };
  dog.timer = 99; // další zastávku až na povel testu
  wait(3.4); // čichání a pak první vteřina úklidu
  expect(dog.clean).toBeDefined(); // majitel přistoupil a předklání se, hromádka ještě leží
  expect(dog.bag).toBe(false);
  expect(owner.pause).toBeGreaterThan(0);
  wait(3.4);
  expect(dog.bag).toBe(true);
  expect(dog.clean).toBeUndefined();
  expect(dog.pickup).toBeUndefined();
  dog.timer = 0;
  tick(0.016);
  expect(dog.bag).toBe(false); // z obou dosažitelných košů zvolil ten hned vedle něj
  Object.assign(dog, { timer: 0, stops: 3, rnd: () => 0.99 });
  tick(0.016);
  expect(dog.pickup).toBeUndefined(); // v menšině případů na místě zůstane
  expect(system.batch.mesh.count).toBeGreaterThan(0);
  // úklid trvá stejně dlouho při 30, 60 i 144 snímcích za sekundu
  const duration = (fps: number) => {
    Object.assign(dog, { timer: 0, stops: 3, bag: false, sniff: 0, rnd: () => 0 });
    tick(1 / fps); dog.timer = 99;
    let frames = 0;
    for (let i = 0; i < 12 * fps && dog.pickup; i++) { tick(1 / fps); if (dog.clean) frames++; }
    return frames / fps;
  };
  for (const fps of [30, 60, 144]) expect(Math.abs(duration(fps) - (CLEANUP.step + CLEANUP.bend + CLEANUP.back))).toBeLessThan(0.1);
  dog.bag = false;
  // vyrušený majitel uteče a hromádka zůstane bez sáčku
  Object.assign(dog, { timer: 0, stops: 3, rnd: () => 0 });
  tick(0.016);
  wait(3);
  expect(dog.clean).toBeDefined();
  owner.reaction = { kind: 'flee' } as never;
  tick(0.016);
  expect([dog.clean, dog.pickup, dog.bag]).toEqual([undefined, undefined, false]);
  owner.reaction = undefined;
  ctx.camera.position.y = 300;
  tick(0.016);
  expect(system.batch.mesh.visible).toBe(false);
});

it('majitel k hromádce přistoupí, předkloní se, sebere ji dole a vrátí se na trasu', () => {
  expect(cleanupPose(0)).toMatchObject({ step: 0, grab: false, done: false });
  const down = cleanupPose(CLEANUP.step + CLEANUP.bend / 2);
  expect(down).toMatchObject({ step: 1, bend: 0.5, grab: true, done: false });
  const total = CLEANUP.step + CLEANUP.bend + CLEANUP.back;
  expect(cleanupPose(total)).toMatchObject({ step: 0, grab: true, done: true });
  let last = 0;
  for (let t = 0; t <= total; t += 1 / 60) { const { step } = cleanupPose(t); expect(Math.abs(step - last)).toBeLessThan(0.04); last = step; }
  // vykročí nejvýš o maxStep a k blízké hromádce nejde vůbec
  expect(cleanupSpot(0, 0, { x: 2, z: 0 }, 1).x).toBeCloseTo(CLEANUP.maxStep, 9);
  expect(cleanupSpot(0, 0, { x: 0.5, z: 0 }, 1)).toEqual({ x: 0, z: 0 });
});

it('nulový ani záporný krok hodin a cíl přesně na místě psa nedají neplatnou polohu', async () => {
  const { Dogs, toward } = await import('../../src/city/dogs');
  const { Scene } = await import('three');
  for (const max of [0, -0.0006, 0.02]) for (const k of [0, -0.002, 0.1]) {
    const d = { x: 3, z: 4 };
    toward(d, 3, 4, k, max);
    expect(d).toEqual({ x: 3, z: 4 });
  }
  const seen: number[] = [];
  const ctx = {
    scene: new Scene(), time: { today: { y: 2026, m: 6, d: 15 }, hours: 7 }, camera: { position: { x: 0, y: 2, z: 5 } }, settings: { drawDistance: 1400 },
    player: { pos: { x: 0, y: 0, z: 10 } }, collision: { groundAt: () => ({ y: 0 }), feetAt: (x: number, z: number) => { seen.push(x, z); return 0; } }, world: { tilesNear: () => [] },
  } as unknown as import('../../src/core/ctx').GameCtx;
  const system = new Dogs(ctx, () => []), dog = dogProfile(1, 1)!;
  dog.timer = 99;
  const owner = { x: 0, y: 0, z: 0, h: 0, look: { height: 1.75 }, dog, path: { pts: [0, 0, 10, 0], cum: [0, 10] }, s: 0, dir: 1, vx: 0, vz: 0, pause: 0 } as unknown as import('../../src/city/Pedestrians').Ped;
  const steps = [0.016, 0, -0.0004, 0.016, 0];
  const run = () => { for (const dt of steps) { system.update([owner], dt, 0, 15); expect([dog.x, dog.z, dog.h, dog.motion.phase, dog.motion.v].every(Number.isFinite)).toBe(true); } };
  run(); // stojí na svém místě
  Object.assign(dog, { targetX: dog.x, targetZ: dog.z, sniff: 2, petted: true }); // pohlazený
  run();
  Object.assign(dog, { x: owner.x, z: owner.z, sniff: 0 }); // přesně na místě páníčka
  run();
  owner.gazeAt = { x: 0, y: 1, z: 0 }; // dění přesně na místě páníčka
  run();
  expect(seen.every(Number.isFinite)).toBe(true);
  // majitel bez platné polohy psa nestrhne
  const { x } = dog;
  owner.x = NaN;
  system.update([owner], 0.016, 0, 15);
  expect(dog.x).toBe(x);
});
