import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { ARM_HOLD, followHeight, followLinear, freeArm, stepArm, stepFloorLift, overheadDrop, SHOULDER, SIDE_REACH, shoulderWish, stepRoom } from '../../src/player/cameraMotion';
import { FURN_FOOT } from '../../src/city/furnitureFoot';
import { footSegs } from '../../src/city/StreetFurniture';
import { decodeTerrain } from '../../src/data/worldCodec.mjs';
import { cameraBoxHitDistance, type CameraBox } from '../../src/player/cameraObstruction';
import { CameraRig } from '../../src/player/CameraRig';
import { Player } from '../../src/player/Player';
import { fitBrickGateTerrain } from '../../src/world/brickGatePlan';
import { Collision } from '../../src/world/Collision';
import { sampleHeight } from '../../src/world/heightfield';

vi.stubGlobal('matchMedia', () => ({ matches: false }));
afterAll(() => vi.unstubAllGlobals());

const terrain = { bbox: { minX: -100, minZ: -100, maxX: 100, maxZ: 100 }, heightAt: () => 0, water: { pool: () => 0, levels: [0] } };
const collision = () => new Collision(terrain as never, { walls: [], deckAt: () => null } as never);
const makeRig = (c: Collision) => {
  const input = { mouseDX: 0, mouseDY: 0, wheel: 0, uiOpen: false };
  const rig = new CameraRig(new THREE.PerspectiveCamera(62, 16 / 9, 0.3, 500), input as never, c);
  rig.yaw = 0; rig.motionMode = 'foot'; rig.snap();
  return { rig, input };
};

describe('sledování cíle', () => {
  it('při stálé rychlosti drží stejný odstup bez ohledu na délku snímků', () => {
    let value = 0, target = 0;
    const lag: number[] = [];
    for (let i = 0; i < 400; i++) {
      const dt = [1 / 144, 1 / 60, 1 / 30, 0.05][i % 4]!;
      const next = target + 10 * dt;
      value = followLinear(value, target, next, 18, dt);
      target = next;
      if (i > 100) lag.push(target - value);
    }
    expect(Math.max(...lag) - Math.min(...lag)).toBeLessThan(1e-9);
    expect(lag[0]).toBeCloseTo(10 / 18, 6);
  });

  it('nulový snímek nic nemění a výška se neopozdí o víc než mez', () => {
    expect(followLinear(3, 0, 9, 18, 0)).toBe(3);
    expect(followHeight(0, 0, 20, 6, 1 / 60, 0.55)).toBeCloseTo(19.45);
  });
});

describe('rameno kamery', () => {
  it('zeď platí okamžitě, návrat počká a zrychluje plynule', () => {
    let arm = stepArm(freeArm(6), 6, 2, 1 / 60);
    expect(arm.arm).toBe(2);
    let previous = 0, time = 0;
    while (!arm.free && time < 10) {
      const before = arm.arm;
      arm = stepArm(arm, 6, 6, 1 / 60); time += 1 / 60;
      const speed = (arm.arm - before) * 60;
      if (time < ARM_HOLD - 0.02) expect(speed).toBe(0);
      expect(speed - previous).toBeLessThan(0.2);
      previous = speed;
    }
    expect(arm.arm).toBe(6);
    expect(time).toBeLessThan(5);
  });

  it('volné rameno kopíruje přání a předpověď ho zkrátí dopředu, ne pod očekávanou mez', () => {
    expect(stepArm(freeArm(6), 8, 8, 1 / 60).arm).toBe(8);
    let arm = freeArm(6);
    for (let i = 0; i < 60; i++) {
      arm = stepArm(arm, 6, 6, 1 / 60, [{ time: 0.2, limit: 3 }]);
      expect(arm.arm).toBeGreaterThanOrEqual(3 - 1e-9);
    }
    expect(arm.arm).toBeLessThan(3.1);
  });

  it('spodní mez nepustí kameru pod terén a po hraně ji nevymrští', () => {
    const first = stepFloorLift(0, 1, 1.15, 0.95, 1 / 60);
    expect(first).toBeGreaterThan(0);
    expect(first).toBeLessThan(0.05);
    expect(stepFloorLift(0, 1, 3, 2.8, 1 / 60)).toBeCloseTo(1.8);
  });
});

describe('CameraRig', () => {
  it('tenký sloupek rameno nezkrátí, zeď ano', () => {
    for (const [half, near] of [[0.06, false], [3, true]] as const) {
      const c = collision();
      c.addSegs('x', [{ ax: -0.42 - half, az: -3, bx: -0.42 + half, bz: -3, base: 0, top: 4, id: -1 }]);
      const { rig } = makeRig(c);
      for (let i = 0; i < 60; i++) rig.update(1 / 60);
      const distance = Math.hypot(rig.camera.position.x + 0.42, rig.camera.position.z);
      if (near) expect(distance).toBeLessThan(3.2); else expect(distance).toBeGreaterThan(5.5);
    }
  });

  it('postava stojí vlevo od středu; u zdi po pravé ruce přejde kamera na volnou stranu', () => {
    const { rig } = makeRig(collision());
    for (let i = 0; i < 120; i++) rig.update(1 / 60);
    rig.camera.updateMatrixWorld();
    expect(new THREE.Vector3(0, 1, 0).project(rig.camera).x).toBeLessThan(-0.02);
    const c = collision();
    // pohled k +z: vpravo je −x
    c.addSegs('zeď', [{ ax: -0.4, az: -20, bx: -0.4, bz: 20, base: 0, top: 10, id: -1 }]);
    const wall = makeRig(c).rig;
    for (let i = 0; i < 120; i++) wall.update(1 / 60);
    expect(wall.camera.position.x).toBeGreaterThan(0.3);
    expect(wall.camera.position.x).toBeLessThan(0.45);
  });

  it('s omezeným pohybem stojí uprostřed a kolem zdi strany nepřebíhá', () => {
    const c = collision();
    // zeď po pravé ruce začíná až v půlce cesty
    c.addSegs('zeď', [{ ax: -0.7, az: 4, bx: -0.7, bz: 20, base: 0, top: 10, id: -1 }]);
    const sway = (reduced: boolean) => {
      const { rig } = makeRig(c);
      rig.reducedMotion = reduced; rig.snap();
      let min = Infinity, max = -Infinity;
      for (let i = 0; i < 480; i++) {
        rig.target.z = i / 60 * 1.5; rig.update(1 / 60);
        min = Math.min(min, rig.camera.position.x); max = Math.max(max, rig.camera.position.x);
      }
      return { min, max };
    };
    const normal = sway(false), calm = sway(true);
    expect(normal.max - normal.min).toBeGreaterThan(0.5);
    expect(Math.max(Math.abs(calm.min), Math.abs(calm.max))).toBeLessThan(1e-6);
  });

  it('po nástupu do dlouhého vozu od zdi nezůstane kamera uvnitř karoserie', () => {
    const c = collision();
    c.addSegs('zeď', [{ ax: -20, az: -1.5, bx: 20, bz: -1.5, base: 0, top: 10, id: -1 }]);
    const { rig } = makeRig(c);
    for (let i = 0; i < 60; i++) rig.update(1 / 60);
    const far = () => rig.camera.position.distanceTo(rig.target);
    expect(far()).toBeLessThan(3);
    // vůz stojí podél zdi, nejdelší má od středu k zádi 4,3 m
    rig.motionMode = 'vehicle'; rig.setMode(12, 3.2, true);
    rig.target.set(0, 0, 2); rig.yaw = rig.followYaw = Math.PI / 2;
    let last = far(), jump = 0;
    for (let i = 0; i < 108; i++) { rig.update(1 / 60); jump = Math.max(jump, Math.abs(far() - last)); last = far(); }
    expect(last).toBeGreaterThan(11);
    // přejezd, ne střih
    expect(jump).toBeLessThan(1);
  });

  it('volba „Uprostřed“ drží kameru za postavou i u zdi', () => {
    const c = collision();
    c.addSegs('zeď', [{ ax: -0.7, az: -20, bx: -0.7, bz: 20, base: 0, top: 10, id: -1 }]);
    const { rig } = makeRig(c);
    rig.centered = true; rig.snap();
    for (let i = 0; i < 120; i++) rig.update(1 / 60);
    expect(Math.abs(rig.camera.position.x)).toBeLessThan(1e-6);
  });

  it('oči řidiče i chodce jsou přesně na cíli', () => {
    const { rig } = makeRig(collision());
    rig.firstPerson = rig.firstPersonSeat = true; rig.motionMode = 'vehicle';
    rig.firstPersonOffset.set(0.35, 1.2, 0.1);
    for (let i = 0; i < 60; i++) {
      rig.target.z += 14 / 60; rig.update(1 / 60);
      expect(rig.camera.position.z - rig.target.z).toBeCloseTo(0.1, 9);
      expect(rig.camera.position.y).toBeCloseTo(1.2, 9);
    }
  });
});

describe('vykreslovaná poloha postavy', () => {
  it.each([60, 144, 240])('při %i Hz jde stejnými kroky a po přemístění nedojíždí', (hz) => {
    const input = { uiOpen: false, axis: (_n: string, p: string) => Number(p === 'KeyW'), isDown: () => false, pressed: () => false };
    const player = new Player(input as never, collision());
    player.spawn(0, 0);
    for (let i = 0; i < hz; i++) player.update(1 / hz, 0);
    const steps: number[] = [];
    for (let i = 0; i < 30; i++) {
      const z = player.viewPos.z;
      player.update(1 / hz, 0);
      steps.push(player.viewPos.z - z);
      expect(player.avatar.root.position.distanceTo(player.viewPos as THREE.Vector3)).toBeLessThan(1e-9);
    }
    expect(Math.max(...steps) - Math.min(...steps)).toBeLessThan(1e-6);
    player.spawn(20, 5);
    expect(player.viewPos.x).toBe(20);
    expect(player.avatar.root.position.x).toBe(20);
    player.avatar.dispose();
  });
});

describe('první osoba a zeď mířící ke kameře', () => {
  it('pěšky z první osoby jsou oči přesně v hlavě i při pádu', () => {
    const { rig } = makeRig(collision());
    rig.firstPerson = true;
    for (let i = 0; i < 30; i++) {
      rig.target.y -= 0.2;
      rig.update(1 / 60);
      expect(rig.camera.position.y).toBeCloseTo(rig.target.y + rig.height, 5);
    }
  });
  it('kamera neskončí uvnitř tenké, ale dlouhé zdi', () => {
    const c = collision(), wall = (ax: number, az: number, bx: number, bz: number) => ({ ax, az, bx, bz, base: 0, top: 8, id: -1 });
    // rameno vede po ose −z; zeď je široká 0,3 m a pokračuje za kameru
    c.addSegs('x', [wall(-0.15, -3, 0.15, -3), wall(0.15, -3, 0.15, -12), wall(0.15, -12, -0.15, -12), wall(-0.15, -12, -0.15, -3)]);
    const { rig } = makeRig(c);
    rig.motionMode = 'other'; rig.snap();
    for (let i = 0; i < 60; i++) rig.update(1 / 60);
    // ořezová rovina (0,3 m před kamerou) zůstane před zdí
    expect(rig.camera.position.z).toBeGreaterThan(-3.3);
  });
});

describe('ustálená poloha po snap()', () => {
  it('snap a update(0) dají místo, kde kamera zůstane, i u zdi vpravo a pod zdí nad průchodem', () => {
    for (const segs of [[], [{ ax: -0.8, az: -20, bx: -0.8, bz: 20, base: 0, top: 10, id: -1 }],
      [{ ax: -4, az: -3, bx: 4, bz: -3, base: 2.6, top: 10, id: -1 }]]) {
      const c = collision();
      c.addSegs('x', segs);
      const { rig } = makeRig(c);
      rig.update(0);
      const start = rig.camera.position.clone();
      for (let i = 0; i < 120; i++) { rig.update(1 / 60); expect(rig.camera.position.distanceTo(start)).toBeLessThan(0.01); }
    }
  });
});

describe('štít nad podloubím', () => {
  it('při vstupu pod zeď se štítem zůstane postava vidět pod jeho spodní hranou', () => {
    const c = collision();
    // zeď nad průchodem od 3,6 m, štít na ní od 3,04 m kolizi nemá
    c.addSegs('zeď', [{ ax: -8, az: 0, bx: 8, bz: 0, base: 3.6, top: 12, id: -1 }]);
    const { rig } = makeRig(c);
    rig.target.set(0, 0, -8); rig.snap();
    let lowest = Infinity;
    for (let i = 0; i < 60 * 12; i++) {
      rig.target.z = -8 + i / 60 * 1.5; rig.update(1 / 60);
      const cam = rig.camera.position, z = rig.target.z;
      // kde paprsek z kamery na hlavu (1,75 m) protne rovinu štítu
      if (cam.z < -0.12 && z > 0) lowest = Math.min(lowest, 3.04 - (cam.y + (1.75 - cam.y) * (-0.12 - cam.z) / (z - cam.z)));
    }
    expect(lowest).toBeGreaterThan(0);
  });
});

describe('kamera Péráka', () => {
  it('z náhle zakrytého místa přeskočí na volnou stranu a nepřilepí se k postavě', () => {
    const { rig } = makeRig(collision());
    let boxes: CameraBox[] = [];
    rig.cameraObstacles = () => boxes;
    rig.avoidBuildingClip = rig.heroAirborne = true;
    const distance = () => rig.camera.position.distanceTo(rig.target);
    for (let i = 0; i < 180; i++) rig.update(1 / 60);
    expect(distance()).toBeCloseTo(7.5, 1);
    // vysoký stánek těsně za zády, v celé šířce ramene
    boxes = [{ x: 0, y: 0, z: -1.6, heading: 0, length: 2.5, width: 3.6, bottom: 0, top: 10 }];
    rig.snap();
    rig.update(1 / 60);
    expect(distance()).toBeGreaterThan(6);
    for (let i = 0; i < 60; i++) { rig.update(1 / 60); expect(distance()).toBeGreaterThan(6); }
  });
});

describe('odsazení a sklonění kamery u zdí', () => {
  it('stojí vpravo, u pravé zdi přejde na volnou stranu a mezi zdmi míří na střed', () => {
    expect(shoulderWish(SIDE_REACH, SIDE_REACH)).toBeCloseTo(SHOULDER);
    expect(shoulderWish(SIDE_REACH, 0.5)).toBeCloseTo(SHOULDER);
    expect(shoulderWish(0.8, SIDE_REACH)).toBeCloseTo(-SHOULDER);
    expect(shoulderWish(0.8, 0.8)).toBeCloseTo(0);
  });
  it('zeď platí hned, uvolnění přichází pozvolna', () => {
    expect(stepRoom(1.8, 0.6, 1 / 60)).toBe(0.6);
    expect(stepRoom(0.6, 1.8, 0.1)).toBeCloseTo(0.69);
    expect(stepRoom(1.79, 1.8, 0.1)).toBe(1.8);
  });
  it('pod zeď nad průchodem se skloní jen o tolik, kolik je třeba', () => {
    expect(overheadDrop(0.25, () => false)).toBe(0);
    expect(overheadDrop(0.26, p => p > 0.17)).toBeCloseTo(0.1);
    expect(overheadDrop(0.26, p => p > 0.1)).toBeCloseTo(0.2);
  });
  it('kvůli obyčejné zdi za zády ani při pohledu zdola se neskloní', () => {
    expect(overheadDrop(0.25, () => true)).toBe(0);
    expect(overheadDrop(-0.3, () => true)).toBe(0);
  });
});

describe('kamera zády těsně u zdi', () => {
  const wallAt = (z: number, aspect = 16 / 9) => {
    const c = collision();
    c.addSegs('zeď', [{ ax: -20, az: z, bx: 20, bz: z, base: 0, top: 15, id: -1 }]);
    const { rig } = makeRig(c);
    const lens = (rig as unknown as { camera: THREE.PerspectiveCamera }).camera;
    lens.aspect = aspect; lens.updateProjectionMatrix();
    rig.pitch = 0.25; rig.target.set(0, 0, 0); rig.snap();
    for (let i = 0; i < 60; i++) rig.update(1 / 60);
    const cam = (rig as unknown as { camera: THREE.PerspectiveCamera }).camera;
    return { rig, cam, near: cam.getWorldDirection(new THREE.Vector3()).multiplyScalar(cam.near).add(cam.position) };
  };
  it('blízká rovina zůstane před zdí i s menším odstupem, než je nejkratší rameno', () => {
    for (const gap of [0.36, 0.5, 0.7, 0.9, 1.5]) expect(wallAt(-gap).near.z, `zeď ${gap} m za zády`).toBeGreaterThan(-gap);
  });
  it('zvedne se nad hlavu a dívá se dopředu, ne do postavy', () => {
    const { cam } = wallAt(-0.36), forward = cam.getWorldDirection(new THREE.Vector3());
    expect(cam.position.y).toBeGreaterThan(2);
    expect(forward.z).toBeGreaterThan(0.7);
  });
  it('na výšku drží postavu u zdi v obraze: odsazení přes rameno se zmenší podle šířky záběru', () => {
    for (const gap of [0.36, 0.9, 1.5, 2.5]) {
      const { cam } = wallAt(-gap, 390 / 844);
      cam.updateMatrixWorld();
      const head = new THREE.Vector3(0, 1.6, 0).project(cam);
      expect(Math.abs(head.x), `zeď ${gap} m za zády`).toBeLessThan(0.6);
    }
  });
  it('na výšku posune u zdi záběr, aby hlava byla nad tlačítky; sklon se nemění a na šířku se neposouvá', () => {
    const { rig, cam: portrait } = wallAt(-0.36, 390 / 844), wide = wallAt(-0.36).cam;
    portrait.updateMatrixWorld();
    expect(new THREE.Vector3(0, 1.7, 0).project(portrait).y).toBeGreaterThan(-0.5);
    expect(portrait.view?.enabled).toBe(true);
    expect(portrait.aspect).toBeCloseTo(390 / 844);
    expect(portrait.getWorldDirection(new THREE.Vector3()).y).toBeCloseTo(wide.getWorldDirection(new THREE.Vector3()).y, 6);
    expect(wide.view?.enabled ?? false).toBe(false);
    // fotorežim a volná kamera posun nepřeberou
    expect(rig.photoCamera().view?.enabled ?? false).toBe(false);
    // normální chůze na výšku: hlava je uprostřed, záběr se neposouvá
    expect(wallAt(-30, 390 / 844).cam.view?.enabled ?? false).toBe(false);
  });
  it('na výšku se posun záběru nemění skokem: ke zdi, otočka u zdi a zpět', () => {
    for (const aspect of [390 / 844, 0.6, 0.75, 0.9, 0.999]) for (const pitch of [0.25, 0.7]) {
      const c = collision();
      c.addSegs('zeď', [{ ax: -40, az: 0, bx: 40, bz: 0, base: 0, top: 15, id: -1 }]);
      const { rig } = makeRig(c);
      const cam = (rig as unknown as { camera: THREE.PerspectiveCamera }).camera;
      cam.aspect = aspect; cam.updateProjectionMatrix();
      rig.pitch = pitch; rig.target.set(0, 0, 8); rig.snap(); rig.update(0);
      let z = 8, shift = 0, jump = 0, most = 0;
      const frame = () => {
        rig.target.set(0, 0, z); rig.update(1 / 60);
        const next = cam.view?.enabled ? cam.view.offsetY : 0;
        jump = Math.max(jump, Math.abs(next - shift)); most = Math.max(most, next); shift = next;
      };
      while (z > 0.36) { z -= 1.5 / 60; frame(); }
      for (let i = 0; i < 90; i++) frame();
      for (let k = 1; k <= 240; k++) { rig.yaw = k * Math.PI / 120; frame(); }
      for (let i = 0; i < 90; i++) frame();
      while (z < 8) { z += 1.5 / 60; frame(); }
      for (let i = 0; i < 90; i++) frame();
      // nejvýš 1,2 % výšky obrazu za snímek (na 844 px asi 10 px), bez vyhlazení to bylo 2,9 %
      expect(jump, `poměr ${aspect.toFixed(2)}, sklon ${pitch}`).toBeLessThan(0.012);
      expect(shift, 'daleko od zdi zmizí').toBe(0);
      if (aspect < 0.5 && pitch === 0.25) expect(most).toBeGreaterThan(0.1);
    }
  });
  it('u šikmé zdi za zády zůstane před ní i roh obrazu', () => {
    // zeď pod 45° za postavou: dál od osy pohledu je blíž než v ose
    for (const gap of [0.9, 1.4, 2]) {
      const c = collision(), n = Math.SQRT1_2;
      c.addSegs('zeď', [{ ax: -20 - gap * n, az: 20 - gap * n, bx: 20 - gap * n, bz: -20 - gap * n, base: 0, top: 15, id: -1 }]);
      const { rig } = makeRig(c);
      rig.pitch = 0.25; rig.centered = true; rig.target.set(0, 0, 0); rig.snap();
      for (let i = 0; i < 60; i++) rig.update(1 / 60);
      const cam = (rig as unknown as { camera: THREE.PerspectiveCamera }).camera, h = Math.tan(cam.fov * Math.PI / 360) * cam.near;
      cam.updateMatrixWorld();
      for (const [x, y] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const p = new THREE.Vector3(x * h * cam.aspect, y * h, -cam.near).applyMatrix4(cam.matrixWorld);
        expect((p.x + p.z) * n, `zeď ${gap} m, roh ${x} ${y}`).toBeGreaterThan(-gap);
      }
    }
  });
  it('při otáčení těsně u zdi žádný roh obrazu nezajede za ni', () => {
    for (const gap of [0.36, 0.5, 0.8, 1.2]) {
      const c = collision();
      c.addSegs('zeď', [{ ax: -20, az: -gap, bx: 20, bz: -gap, base: 0, top: 15, id: -1 }]);
      const { rig } = makeRig(c);
      rig.pitch = 0.25; rig.target.set(0, 0, 0); rig.snap();
      const cam = (rig as unknown as { camera: THREE.PerspectiveCamera }).camera, h = Math.tan(cam.fov * Math.PI / 360) * cam.near;
      let past = 0;
      for (let k = 0; k < 180; k++) {
        rig.yaw = k * Math.PI / 90; rig.update(1 / 60); cam.updateMatrixWorld();
        // čelem ke zdi blíž než 0,45 m sahá roh za ni vždy, proto jen pohledy s kamerou na straně zdi
        if (cam.position.z > 0) continue;
        for (const [x, y] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) if (new THREE.Vector3(x * h * cam.aspect, y * h, -cam.near).applyMatrix4(cam.matrixWorld).z < -gap) past++;
      }
      expect(past, `zeď ${gap} m`).toBe(0);
    }
  });
  it('přitažená kamera neskončí v hlavě postavy: zvedne se, pod nízkým stropem se tělo skryje', () => {
    for (const pitch of [-0.2, 0, 0.12, 0.25, 0.5]) for (const gap of [0.36, 0.5, 0.8]) {
      const c = collision();
      c.addSegs('zeď', [{ ax: -20, az: -gap, bx: 20, bz: -gap, base: 0, top: 15, id: -1 }]);
      const { rig } = makeRig(c);
      rig.pitch = pitch; rig.target.set(0, 0, 0); rig.snap();
      const cam = (rig as unknown as { camera: THREE.PerspectiveCamera }).camera;
      for (let k = 0; k < 180; k++) {
        rig.yaw = k * Math.PI / 90; rig.pitch = pitch; rig.update(1 / 60);
        const { x, y, z } = cam.position;
        if (Math.hypot(x, z) < 0.45) expect(y > 2 || rig.inHead, `sklon ${pitch}, zeď ${gap} m, úhel ${k * 2}: ${[x, y, z].map(v => v.toFixed(2))}`).toBe(true);
      }
    }
  });
  it('bez překážek zvedání nad hlavu výšku kamery nemění, ani při pohledu vzhůru', () => {
    // výšky změřené před zavedením zvedání (4741a362d)
    for (const [pitch, height] of [[-0.8, 0.6], [-0.5, 0.6], [-0.3, 0.6], [-0.1, 1.1], [0.1, 2.3], [0.25, 3.18]]) {
      const { rig } = makeRig(collision());
      rig.pitch = pitch; rig.target.set(0, 0, 0); rig.snap();
      for (let i = 0; i < 60; i++) rig.update(1 / 60);
      const cam = (rig as unknown as { camera: THREE.PerspectiveCamera }).camera;
      expect(cam.position.y, `sklon ${pitch}`).toBeCloseTo(height, 1);
      expect(rig.inHead).toBe(false);
    }
  });
  it('při odchodu od zdi se výška mění plynule i při pohledu vzhůru', () => {
    for (const pitch of [-0.5, -0.2, 0.1]) {
      const c = collision();
      c.addSegs('zeď', [{ ax: -20, az: -0.5, bx: 20, bz: -0.5, base: 0, top: 15, id: -1 }]);
      const { rig } = makeRig(c);
      rig.pitch = pitch; rig.target.set(0, 0, 0); rig.snap();
      const cam = (rig as unknown as { camera: THREE.PerspectiveCamera }).camera;
      for (let i = 0; i < 60; i++) rig.update(1 / 60);
      let last = cam.position.y, jump = 0;
      for (let i = 1; i <= 180; i++) { rig.target.z = i * 1.4 / 60; rig.update(1 / 60); jump = Math.max(jump, Math.abs(cam.position.y - last)); last = cam.position.y; }
      expect(jump, `sklon ${pitch}`).toBeLessThan(0.12);
    }
  });
  it('po přemístění od zdi do volna začne kamera hned v plném odstupu', () => {
    const c = collision();
    c.addSegs('zeď', [{ ax: -20, az: -0.36, bx: 20, bz: -0.36, base: 0, top: 15, id: -1 }]);
    const { rig } = makeRig(c), cam = (rig as unknown as { camera: THREE.PerspectiveCamera }).camera;
    const squeeze = () => (rig as unknown as { squeeze: number }).squeeze;
    rig.pitch = 0.25; rig.target.set(0, 0, 0); rig.snap();
    let least = 1;
    for (let k = 0; k < 180 && least > 0.7; k++) { rig.yaw = k * Math.PI / 90; rig.update(1 / 60); least = squeeze(); }
    expect(least).toBeLessThan(0.7);
    rig.yaw = 0; rig.target.set(0, 0, 50); rig.snap(); rig.update(1 / 60);
    expect(Math.hypot(cam.position.x, cam.position.z - 50)).toBeGreaterThan(4);
  });
});

describe('kamera do kopce', () => {
  const up = (slope: number) => new Collision({ ...terrain, heightAt: (x: number) => slope * x } as never, { walls: [], deckAt: () => null } as never);
  /** Vidí kamera hlavu postavy bez předmětu v cestě? */
  const seen = (rig: CameraRig, eye: THREE.Vector3, box: CameraBox) => {
    const { camera } = rig;
    camera.updateMatrixWorld();
    return cameraBoxHitDistance(eye, new THREE.Vector3(0, 0, -camera.near).applyMatrix4(camera.matrixWorld), box, 0) === null;
  };
  const bench = (slope: number, x: number): CameraBox => ({ x, y: slope * x, z: 0, heading: 0, length: 1.7, width: 0.5, bottom: slope * x - 0.3, top: slope * x + 0.9 });

  it.each([['kolizi města', false], ['obálku vozidla nebo stánku', true]])('zvednutá zemí nestojí v předmětu na svahu: platí pro %s', (_, asBox) => {
    for (const x of [3, 4, 5, 5.4, 5.8]) for (const pitch of [-0.1, 0.08, 0.25]) {
      const c = up(0.45), box = bench(0.45, x);
      if (!asBox) c.addSegs('f', footSegs(x, 0, Math.PI / 2, 0.85, 0.25, box.bottom, box.top));
      const { rig } = makeRig(c);
      if (asBox) rig.cameraObstacles = () => [box];
      rig.yaw = -Math.PI / 2; rig.pitch = pitch; rig.snap();
      for (let i = 0; i < 30; i++) {
        rig.update(i ? 1 / 60 : 0);
        expect(seen(rig, new THREE.Vector3(0, 1.7, 0), box), `předmět ${x} m, sklon ${pitch}, snímek ${i}`).toBe(true);
      }
    }
  });

  it('u kasemat na Vyšehradě zůstane před lavičkou a hned v ustálené poloze', () => {
    const heights = decodeTerrain(readFileSync('public/data/terrain.bin'));
    fitBrickGateTerrain(heights);
    const at = (x: number, z: number) => sampleHeight(heights, x, z), x = -149.27, z = 2484.92, bx = -144.2, bz = 2486.5, y = at(bx, bz);
    const c = new Collision({ bbox: { minX: -400, minZ: 2300, maxX: 100, maxZ: 2700 }, heightAt: at, water: { pool: () => 0, levels: [0] } } as never, { walls: [], deckAt: () => null } as never);
    c.addSegs('f', footSegs(bx, bz, 4.6633, ...FURN_FOOT.bench.slice(0, 2) as [number, number], y - 0.3, y + FURN_FOOT.bench[2]));
    const { rig } = makeRig(c);
    rig.yaw = Math.atan2(-1, 0) - 0.3; rig.pitch = 0.08; rig.target.set(x, at(x, z), z); rig.snap(); rig.update(0);
    const first = rig.camera.position.clone();
    for (let i = 0; i < 60; i++) rig.update(1 / 60);
    expect(rig.camera.position.distanceTo(first)).toBeLessThan(0.01);
    expect(Math.hypot(first.x - x, first.z - z)).toBeLessThan(5.2);
    expect(Math.hypot(first.x - x, first.z - z)).toBeGreaterThan(4.5);
  });
});

describe('kamera nad vodou', () => {
  /** Řeka pro x < 0 s hladinou v nule; břeh pod hladinou sahá až do x = 5, stejně jako pod Karlovým mostem. */
  const river = (level = 0) => new Collision({ ...terrain, heightAt: (x: number) => x < 0 ? -3 : (x - 5) * 0.5,
    water: { pool: (x: number) => x < 0 ? 1 : 0, levels: [0, level], levelAt: () => level } } as never, { walls: [], deckAt: () => null } as never);
  const run = (rig: CameraRig, frames = 60, check: (i: number) => void = () => {}) => { for (let i = 0; i < frames; i++) { rig.update(i ? 1 / 60 : 0); check(i); } };

  it('při plavání, v kajaku i na šlapadle zůstane 0,3 m nad hladinou, ať se dívá kamkoli', () => {
    for (const [feet, height, distance, mode] of [[-1.15, 1.7, 6, 'foot'], [0, 2.2, 8, 'vehicle'], [0, 2, 6, 'vehicle']] as const)
      for (const pitch of [-0.9, -0.3, 0, 0.25]) for (const yaw of [0, Math.PI / 2, -Math.PI / 2]) {
        const { rig } = makeRig(river());
        rig.motionMode = mode; rig.height = height; rig.distance = rig.targetDistance = distance; rig.yaw = yaw; rig.pitch = pitch;
        rig.target.set(-3, feet, 0); rig.snap();
        run(rig, 40, (i) => expect(rig.camera.position.y, `${mode} ${pitch} ${yaw} snímek ${i}`).toBeGreaterThanOrEqual(0.3));
      }
  });

  it('na břehu pod hladinou mimo masku řeky platí stejná mez, výš na břehu a za nárazu taky', () => {
    for (const x of [1, 2, 4]) for (const yaw of [0, Math.PI / 2, -Math.PI / 2]) {
      const { rig } = makeRig(river());
      rig.yaw = yaw; rig.pitch = -0.3; rig.target.set(x, (x - 5) * 0.5, 0); rig.snap();
      rig.landed(6);
      run(rig, 40, (i) => expect(rig.camera.position.y, `x ${x}, směr ${yaw}, snímek ${i}`).toBeGreaterThanOrEqual(0.3 - 1e-9));
    }
  });

  it('peřeje zvednou kameru o výšku vlny', () => {
    const { rig } = makeRig(river());
    rig.motionMode = 'vehicle'; rig.pitch = -0.4; rig.target.set(-3, 0, 0);
    let time = 0;
    rig.waves = () => 0.12 + 0.12 * Math.sin(time * 2);
    rig.snap();
    run(rig, 240, () => { expect(rig.camera.position.y - rig.waves!(0, 0)).toBeGreaterThanOrEqual(0.3); time += 1 / 60; });
  });

  it('oči plavce po skoku nezapadnou pod hladinu, sedadlo ani suchá zem se nemění', () => {
    const { rig } = makeRig(river());
    rig.firstPerson = true; rig.target.set(-3, -2.4, 0); rig.snap(); run(rig, 2);
    expect(rig.camera.position.y).toBeCloseTo(0.3);
    rig.target.set(40, 17.5, 0); rig.snap(); run(rig, 2);
    expect(rig.camera.position.y).toBeCloseTo(19.2);
  });

  it('na břehu pod jezem platí nižší hladina', () => {
    const c = new Collision({ ...terrain, heightAt: () => -4, water: { pool: (x: number, z: number) => x < 0 ? z < 0 ? 1 : 2 : 0, levels: [0, 0, -4.4], levelAt: (_x: number, _z: number, pool: number) => [0, 0, -4.4][pool] } } as never, { walls: [], deckAt: () => null } as never);
    expect(c.waterNear(4, 4)).toBe(-4.4);
    expect(c.waterNear(40, 0)).toBeUndefined();
  });

  it('v dokreslené vodě u břehu platí její hladina, i nad jezem', () => {
    // brodí se ve výšce -0,6 m, maska řeky tu není a pod jezem je hladina -4,4 m
    const c = new Collision({ ...terrain, heightAt: () => -0.6, water: { pool: (x: number, z: number) => x < 0 ? z < 0 ? 1 : 2 : 0, levels: [0, 0, -4.4],
      levelAt: (_x: number, _z: number, pool: number) => [0, 0, -4.4][pool], shoreLevel: (x: number) => x >= 0 && x < 20 ? 0 : undefined } } as never, { walls: [], deckAt: () => null } as never);
    expect(c.waterNear(4, 4)).toBe(0);
    const { rig } = makeRig(c);
    rig.yaw = 0; rig.pitch = -0.4; rig.target.set(6, -0.6, 4); rig.snap();
    run(rig, 40, (i) => expect(rig.camera.position.y, `snímek ${i}`).toBeGreaterThanOrEqual(0.3));
  });
});
