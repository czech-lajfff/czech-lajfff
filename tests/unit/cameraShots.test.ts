import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { CameraRig } from '../../src/player/CameraRig';
import { BOARD_WALK, boardingStep, clearestView, shotPlace, SHOT_TIME, shotPoint, shotViews } from '../../src/player/cameraShots';

globalThis.matchMedia ??= (() => ({ matches: false, addEventListener() {} })) as never;
const subject = { x: 10, y: 2, z: -5, heading: 0, half: 15 };

const make = (blocked = false) => {
  const input = { mouseDX: 0, mouseDY: 0, wheel: 0, uiOpen: false, active: false, axis: () => 0, isDown: () => false, pressed: () => false };
  const collision = { rayDistance3d: () => blocked ? 0.5 : null, groundAt: () => ({ y: 2, water: false }) };
  const rig = new CameraRig(new THREE.PerspectiveCamera(62, 16 / 9, 0.3, 100), input as never, collision as never);
  rig.shots = true;
  rig.target.set(10, 2, -5); rig.snap();
  return { rig, input };
};
const run = (rig: CameraRig, seconds: number) => { for (let i = 0; i < Math.round(seconds * 60); i++) rig.update(1 / 60); };

describe('krátké záběry', () => {
  it('stojí mimo vůz, dívají se na něj a jen zvolna najíždějí', () => {
    for (const kind of ['board', 'arrive', 'done'] as const) for (const view of shotViews(kind, kind === 'board' ? subject : { ...subject, half: 0 })) {
      const half = kind === 'board' ? 15 : 0;
      expect(Math.abs(view.from.z - subject.z)).toBeGreaterThan(half + 2);
      expect(Math.hypot(view.to.x - view.from.x, view.to.z - view.from.z)).toBeLessThan(1.2);
      expect(shotPoint(view, 0, 2)).toEqual(view.from);
      expect(shotPoint(view, 2, 2).x).toBeCloseTo(view.to.x, 8);
    }
  });

  it('první postavení je vpravo od vozu, kde bývá zastávka', () => {
    expect(shotViews('board', subject)[0].from.x).toBeLessThan(subject.x); // při jízdě na jih je vpravo západ
  });

  it('skončí sám a vrátí kameru, kde by jinak byla', () => {
    const { rig } = make(), { rig: plain } = make();
    expect(rig.playShot('done', { ...subject, half: 0 })).toBe(true);
    run(rig, 0.5); run(plain, 0.5);
    expect(rig.shotActive).toBe(true);
    expect(rig.camera.position.distanceTo(plain.camera.position)).toBeGreaterThan(1);
    run(rig, SHOT_TIME.done); run(plain, SHOT_TIME.done);
    expect(rig.shotActive).toBe(false);
    expect(rig.camera.position.distanceTo(plain.camera.position)).toBeLessThan(1e-6);
  });

  it('v první osobě ukáže postavu celou a po skončení vrátí pohled z očí', () => {
    const { rig } = make();
    rig.firstPerson = true; run(rig, 0.1);
    expect(rig.fromEyes).toBe(true);
    rig.playShot('done', { ...subject, half: 0 }); run(rig, 0.5);
    expect(rig.fromEyes).toBe(false);
    expect(rig.camera.position.distanceTo(rig.target)).toBeGreaterThan(2.5);
    run(rig, SHOT_TIME.done);
    expect(rig.fromEyes).toBe(true);
    expect(Math.hypot(rig.camera.position.x - rig.target.x, rig.camera.position.z - rig.target.z)).toBeLessThan(0.01);
  });

  it('přemístění ho ukončí', () => {
    const { rig } = make();
    rig.playShot('done', { ...subject, half: 0 }); run(rig, 0.3);
    rig.target.x += 500; rig.snap(); rig.update(1 / 60);
    expect(rig.shotActive).toBe(false);
    expect(rig.camera.position.distanceTo(rig.target)).toBeLessThan(10);
  });

  it('libovolný vstup ho přeskočí, ale stisk, který ho vyvolal, ne', () => {
    const { rig, input } = make();
    rig.playShot('board', subject);
    input.active = true; run(rig, 0.1);
    expect(rig.shotActive).toBe(true);
    input.active = false; run(rig, 0.3);
    input.active = true; run(rig, 1 / 60);
    expect(rig.shotActive).toBe(false);
  });

  it('nespustí se při omezeném pohybu, bez volného místa ani hned znovu', () => {
    const calm = make().rig; calm.reducedMotion = true;
    expect(calm.playShot('done', subject)).toBe(false);
    expect(make(true).rig.playShot('done', subject)).toBe(false);
    const { rig } = make();
    rig.playShot('board', subject); run(rig, 3);
    expect(rig.playShot('board', subject)).toBe(false);
    run(rig, 180);
    expect(rig.playShot('board', subject)).toBe(true);
  });

  it('omezený pohyb zapnutý během záběru ho hned ukončí', () => {
    const { rig } = make();
    rig.playShot('done', subject); run(rig, 0.2);
    rig.reducedMotion = true; run(rig, 1 / 60);
    expect(rig.shotActive).toBe(false);
  });

  it('nástup stojí na straně dveří a má postavu blízko', () => {
    const door = { x: 8.8, y: 2, z: 3, outX: -1, outZ: 0 }, views = shotViews('board', { ...subject, door });
    for (const v of views.slice(0, 6)) for (const p of [v.from, v.to]) {
      expect(p.x).toBeLessThan(door.x - 1);
      expect(Math.hypot(p.x - door.x, p.z - door.z)).toBeLessThan(6);
    }
    expect(views.length).toBe(10); // když u dveří není místo, zůstává pohled na celý vůz
    const start = boardingStep(door, 0)!, end = boardingStep(door, BOARD_WALK - 1e-6)!;
    expect(door.x - start.x).toBeGreaterThan(1);
    expect(end.x).toBeGreaterThan(door.x);
    expect(boardingStep(door, BOARD_WALK)).toBeNull();
  });

  it('po splněném kroku je místo za postavou', () => {
    for (const toward of [{ x: 90, z: -5 }, { x: 10, z: -90 }, { x: -40, z: 60 }]) for (const v of shotViews('done', { ...subject, half: 0, toward }).slice(0, 2)) {
      const to = [toward.x - v.from.x, toward.z - v.from.z], me = [subject.x - v.from.x, subject.z - v.from.z];
      const cos = (to[0] * me[0] + to[1] * me[1]) / Math.hypot(to[0], to[1]) / Math.hypot(me[0], me[1]);
      expect(cos).toBeGreaterThan(Math.cos(0.45));
    }
  });

  it('místo kroku má přednost, zakryté a příliš vzdálené se vynechá', () => {
    const own = { x: 100, z: 0, own: true }, tyn = { x: 40, z: 0 }, tree = { x: 60, z: 0 }, at = { x: 0, z: 0 };
    expect(shotPlace(at, [tyn, own], () => true)).toBe(own);
    expect(shotPlace(at, [tree, tyn, own], p => p !== own)).toBe(tyn);
    expect(shotPlace(at, [{ x: 900, z: 0, own: true }, { x: 5, z: 0 }], () => true)).toBeNull();
  });

  it('vypnuté v nastavení se nespustí', () => {
    const { rig } = make();
    rig.shotsAllowed = false;
    expect(rig.playShot('done', { ...subject, half: 0 })).toBe(false);
  });

  it('když u dveří stojí auto, natáčí nástup z druhé strany', () => {
    const door = { x: 8.8, y: 2, z: 3, outX: -1, outZ: 0 };
    const { rig } = make();
    // auto před dveřmi ve směru jízdy (jih), zakrývá pohled z první strany
    const box = { x: 7.6, y: 2, z: 5.6, heading: 0, length: 3, width: 1.6, bottom: 2, top: 3.5 };
    rig.cameraObstacles = () => [box];
    expect(rig.playShot('board', { ...subject, door })).toBe(true);
    rig.update(1 / 60);
    expect(rig.camera.position.z).toBeLessThan(door.z);
    const { rig: free } = make();
    free.playShot('board', { ...subject, door }); free.update(1 / 60);
    expect(free.camera.position.z).toBeGreaterThan(door.z);
  });

  it('bez výhledu na dveře se nástup neukáže, bez dveří zbývá pohled na celý vůz', () => {
    const door = { x: 8.8, y: 2, z: 3, outX: -1, outZ: 0 }, views = shotViews('board', { ...subject, door });
    expect(clearestView(views, () => true)).toBeNull();
    // vidět je jen čtvrtina, nebo polovina bodů
    expect(clearestView(views, (_, point) => point !== views[0].see![0])).toBeNull();
    expect(clearestView(views, (_, point) => views[0].see!.indexOf(point) < 2)).toBe(views[0]);
    const whole = shotViews('board', subject);
    expect(clearestView(whole, () => true)).toBe(whole[0]);
    expect(clearestView(views, () => false)).toBe(views[0]);
    expect(clearestView(views, (from) => from !== views[3].from && from !== views[3].to)).toBe(views[3]);
    expect(clearestView([], () => false)).toBeNull();
  });
});
