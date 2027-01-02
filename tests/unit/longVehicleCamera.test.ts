import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { CameraRig } from '../../src/player/CameraRig';
import { chaseCamera, chaseEyesSpent, longChaseAction, rearBlocked, FREE_HOLD, PULL_AWAY, REAR_CLEAR } from '../../src/player/longChase';
import { roadSpeedAfterStep } from '../../src/vehicles/roadPhysics';
import { Collision } from '../../src/world/Collision';
import { sampleHeight } from '../../src/world/heightfield';
import { BODY_SPECS } from '../../src/vehicles/carSpecs';
import { Vehicle, VehicleManager } from '../../src/vehicles/Vehicles';

vi.stubGlobal('matchMedia', () => ({ matches: false }));

const truck = { x: -5792.2772341511045, z: 137.07180403984682, h: 1.0359128426255055 };
/** Sklon z chůze, při kterém zkouška naměřila kameru 5,118 m od cisterny. Stojící vůz ho sám nevrátí. */
const WALK_PITCH = -0.12;
const tile = decodeTile(readFileSync('public/data/world/t_-12_0.bin'));
const terrainData = decodeTerrain(readFileSync('public/data/terrain.bin'));
const ground = (x: number, z: number) => sampleHeight(terrainData, x, z);

function stationCollision() {
  const hall = tile.buildings.find((b: { id: number }) => b.id === 45286326);
  if (!hall) throw new Error('Ve dlaždici stanice chybí budova 45286326');
  const terrain = { bbox: { minX: -6000, minZ: 0, maxX: -5600, maxZ: 300 }, heightAt: ground, water: { pool: () => 0, levels: [0] } };
  const collision = new Collision(terrain as never, { walls: [], deckAt: () => null } as never);
  const segs = [];
  const p = hall.p as Float32Array;
  let base = Infinity;
  for (let i = 0; i < p.length; i += 2) base = Math.min(base, ground(p[i], p[i + 1]));
  for (let i = 0; i < p.length; i += 2) {
    const j = (i + 2) % p.length;
    segs.push({ ax: p[i], az: p[i + 1], bx: p[j], bz: p[j + 1], base, top: base + hall.h, id: hall.id });
  }
  collision.addSegs('stanice', segs);
  return collision;
}

function openCollision() {
  const terrain = { bbox: { minX: -6000, minZ: 0, maxX: -5600, maxZ: 300 }, heightAt: ground, water: { pool: () => 0, levels: [0] } };
  return new Collision(terrain as never, { walls: [], deckAt: () => null } as never);
}

function boarded(aspect: number, dist: number, height: number, pitch: number) {
  const camera = new THREE.PerspectiveCamera(62, aspect, 0.3, 500);
  const input = { mouseDX: 0, mouseDY: 0, wheel: 0, uiOpen: false };
  const rig = new CameraRig(camera, input as never, openCollision());
  rig.motionMode = 'foot';
  rig.yaw = truck.h + 1.2;
  rig.pitch = pitch;
  const y = ground(truck.x, truck.z);
  rig.target.set(truck.x + 2, y, truck.z);
  rig.snap();
  for (let i = 0; i < 30; i++) rig.update(1 / 60);
  rig.motionMode = 'vehicle';
  rig.driving = true;
  rig.setMode(dist, height, true);
  rig.yaw = rig.followYaw = truck.h;
  rig.followPitch = 0.22;
  rig.pitch = pitch;
  rig.target.set(truck.x, y, truck.z);
  for (let i = 0; i < 90; i++) rig.update(1 / 60);
  return rig;
}

describe('kamera za dlouhým vozem u stanice Petřiny', () => {
  it('cisterna dostane delší odstup a stejnou výšku, hatchback si nechá [8, 2,2]', () => {
    expect(chaseCamera(BODY_SPECS.hatchback.length, BODY_SPECS.hatchback.height, 8, 2.2)).toEqual([8, 2.2]);
    expect(chaseCamera(BODY_SPECS.van.length, BODY_SPECS.van.height, 9.5, 2.6)).toEqual([9.5, 2.6]);
    const fire = chaseCamera(BODY_SPECS.fire.length, BODY_SPECS.fire.height, 9.5, 2.6);
    expect(fire[0]).toBeGreaterThanOrEqual(BODY_SPECS.fire.length / 2 + 8);
    expect(fire[1]).toBe(2.6);
    expect(chaseCamera(BODY_SPECS.wasteTruck.length, BODY_SPECS.wasteTruck.height, 9.5, 2.6)[1]).toBe(2.6);
  });

  it('nouzový pohled řidiče jen při nástupu a rozjezdu, nejvýš jednou za jízdu', () => {
    const base = { blocked: true, speed: 0, auto: false, used: false, chosen: false, driving: true, clearFor: 0 };
    expect(longChaseAction(base)).toBe('enter');
    expect(longChaseAction({ ...base, auto: true })).toBe('idle');
    expect(longChaseAction({ ...base, auto: true, speed: PULL_AWAY + 0.1 })).toBe('idle');
    expect(longChaseAction({ ...base, speed: 10 })).toBe('idle');
    expect(longChaseAction({ ...base, used: true })).toBe('idle');
    expect(longChaseAction({ ...base, auto: true, blocked: false, clearFor: FREE_HOLD - 0.1 })).toBe('idle');
    expect(longChaseAction({ ...base, auto: true, blocked: false, clearFor: FREE_HOLD })).toBe('leave');
    expect(longChaseAction({ ...base, chosen: true, auto: true })).toBe('leave');
    expect(longChaseAction({ ...base, driving: false, auto: true })).toBe('leave');
    expect(chaseEyesSpent(false, PULL_AWAY)).toBe(false);
    expect(chaseEyesSpent(false, PULL_AWAY + 0.1)).toBe(true);
    const hold = readFileSync('src/core/Game.ts', 'utf8');
    expect(hold).toContain('chaseEyesSpent(this.vehicles.chaseEyesUsed, car.speed)');
    expect(hold.indexOf('chaseEyesSpent(this.vehicles.chaseEyesUsed, car.speed)')).toBeLessThan(hold.indexOf('rearBlocked(car.pos.x, car.pos.z, car.heading, length'));
    expect(hold).toContain('if (!this.vehicles.autoEyes && (this.vehicles.chaseEyesUsed || this.vehicles.eyesChosen))');
  });

  it('po prvním rozjezdu už zpomalení u zdi kabinu samo nezapne', () => {
    const collision = stationCollision();
    const fire = BODY_SPECS.fire;
    const hit = (x: number, z: number) => {
      const y = ground(x, z);
      return collision.inside(x, z, y + 0.5) || collision.resolve(x, z, 0.3, y, 1.6).hit;
    };
    const sx = Math.sin(truck.h), sz = Math.cos(truck.h), dt = 1 / 60;
    let x = truck.x + sx * 40, z = truck.z + sz * 40, speed = 0, dist = 0, braking = false;
    let auto = false, used = false, clear = 0, entered = false, pulled = false;
    for (let i = 0; i < 60 * 40; i++) {
      if (!braking) {
        speed = roadSpeedAfterStep(fire, fire.payloadCapacityKg, speed, -1, 26, 1, dt);
        if (speed < -4) speed = -4;
        if (speed <= -4 && dist > 30) braking = true;
      } else speed = roadSpeedAfterStep(fire, fire.payloadCapacityKg, speed, 1, 26, 1, dt);
      x += sx * speed * dt; z += sz * speed * dt;
      dist += Math.abs(speed) * dt;
      const blocked = rearBlocked(x, z, truck.h, fire.length, hit);
      if (blocked) clear = 0; else clear += dt;
      used = chaseEyesSpent(used, speed);
      if (Math.abs(speed) > PULL_AWAY) pulled = true;
      const act = longChaseAction({ blocked, speed, auto, used, chosen: false, driving: true, clearFor: clear });
      if (act === 'enter') entered = true;
      if (act === 'leave') { auto = false; used = true; }
      if (braking && speed >= -0.02) break;
    }
    expect(pulled, 'couvání má překročit rychlost rozjezdu').toBe(true);
    expect(entered, 'po rozjezdu se kabina při pozdějším zpomalení zapnula').toBe(false);
  });

  it('za cisternou u zdi stanice není 14 m volna', () => {
    const collision = stationCollision();
    const y = ground(truck.x, truck.z);
    expect(rearBlocked(truck.x, truck.z, truck.h, BODY_SPECS.fire.length, (x, z) => collision.inside(x, z, y + 0.5) || collision.resolve(x, z, 0.3, y, 1.6).hit)).toBe(true);
    expect(REAR_CLEAR).toBe(14);
  });

  it.each([['na výšku', 360 / 740], ['na šířku', 1280 / 720]] as const)('%s: běžný pohled za cisternou má sklon nejvýš 30° a kameru za zádí', (_label, aspect) => {
    const fire = BODY_SPECS.fire;
    const cam = chaseCamera(fire.length, fire.height, 9.5, 2.6);
    const rig = boarded(aspect, cam[0], cam[1], 0.22);
    const back = (rig.camera.position.x - truck.x) * -Math.sin(truck.h) + (rig.camera.position.z - truck.z) * -Math.cos(truck.h);
    expect(back, 'kamera není za zádí').toBeGreaterThan(fire.length / 2);
    expect(Math.abs(rig.pitch), 'sklon pohledu přes 30°').toBeLessThanOrEqual(Math.PI / 6);
  });

  it('nástup do cisterny zachová sklon z chůze a výstup ho vrátí', () => {
    const fire = BODY_SPECS.fire;
    const y = ground(truck.x, truck.z);
    const camera = new THREE.PerspectiveCamera(62, 1280 / 720, 0.3, 500);
    const input = { mouseDX: 0, mouseDY: 0, wheel: 0, uiOpen: false, bindings: {}, controlDevice: 'keyboard' };
    const rig = new CameraRig(camera, input as never, stationCollision());
    rig.pitch = WALK_PITCH;
    const truckV = new Vehicle('fire', truck.x, truck.z, truck.h, '#c0392b');
    truckV.pos.y = y; truckV.speed = 0;
    const player = {
      mode: 'foot' as 'foot' | 'vehicle', swimming: false, drinkPending: false, drunk: 0, bore: undefined as unknown,
      pos: new THREE.Vector3(truck.x, y, truck.z), vel: new THREE.Vector3(), onGround: true,
      setVisible() {}, sync() {},
      spawn(x: number, z: number, _h: number, yHint?: number) { this.mode = 'foot'; this.pos.set(x, yHint ?? y, z); },
    };
    const manager = Object.assign(Object.create(VehicleManager.prototype), {
      current: null, vehicles: [truckV], heldCar: null, walkPitch: null, eyesChosen: false, autoEyes: false, chaseEyesUsed: false, onEnter: [], onExit: [], onExitAttempt: [],
      licenseBanActive: () => false,
      ctx: {
        outdoors: true, player, rig, time: { abs: 0 },
        economy: { spend: () => true }, hud: { notify() {}, dismissSource() {} },
        audio: { stopEngine() {}, stopPlayerSiren() {} },
        input, collision: {
          groundAt: (x: number, z: number) => ({ y: ground(x, z), water: false, level: 0 }),
          inside: () => false, resolve: () => ({ hit: false }), blocksExit: () => false,
        },
      },
    }) as VehicleManager;
    manager.enter(truckV);
    expect(player.mode).toBe('vehicle');
    expect(rig.pitch).toBe(WALK_PITCH);
    expect(manager.eyesChosen).toBe(false);
    rig.pitch = 0.41;
    manager.tryExit();
    expect(player.mode).toBe('foot');
    expect(rig.pitch).toBe(WALK_PITCH);
    expect(fire.length).toBeGreaterThanOrEqual(6);
  });

  it('ruční přepnutí pohledu zůstane volbou hráče', () => {
    const y = ground(truck.x, truck.z);
    const camera = new THREE.PerspectiveCamera(62, 1280 / 720, 0.3, 500);
    const input = { mouseDX: 0, mouseDY: 0, wheel: 0, uiOpen: false, bindings: {}, controlDevice: 'keyboard' };
    const rig = new CameraRig(camera, input as never, stationCollision());
    const truckV = new Vehicle('fire', truck.x, truck.z, truck.h, '#c0392b');
    truckV.pos.y = y;
    const manager = Object.assign(Object.create(VehicleManager.prototype), {
      current: truckV, autoEyes: true, eyesChosen: false,
      eyeView: () => false,
      ctx: { rig },
    }) as VehicleManager;
    expect(manager.toggleEyes()).toBe(true);
    expect(rig.firstPerson).toBe(true);
    expect(manager.eyesChosen).toBe(true);
    expect(manager.autoEyes).toBe(false);
  });

  it('běžná klávesa V kameru nepřesouvá plynule, nouzový návrat jede s vozem', () => {
    const fire = BODY_SPECS.fire;
    const cam = chaseCamera(fire.length, fire.height, 9.5, 2.6);
    const rig = boarded(1280 / 720, cam[0], cam[1], 0.22);
    const chase = rig.camera.position.clone();
    rig.firstPerson = true;
    rig.firstPersonSeat = true;
    rig.firstPersonOffset.set(0.4, 1.4, 0.2);
    rig.firstPersonHeading = truck.h;
    rig.update(1 / 60);
    expect(rig.camera.position.distanceTo(chase), 'klávesa V má kameru přesunout hned').toBeGreaterThan(1);

    const cabin = rig.camera.position.clone();
    rig.softEyes = true;
    rig.firstPerson = false;
    rig.update(1 / 60);
    expect(rig.camera.position.distanceTo(cabin), 'nouzový návrat má začít u kabiny').toBeLessThan(0.4);
    const before = rig.camera.position.clone();
    rig.target.x += 3;
    rig.update(1 / 60);
    expect(rig.camera.position.x - before.x, 'při návratu má kamera jet s vozem').toBeGreaterThan(1);
  });

  it('nouzový návrat z kabiny skončí v konečné poloze a dál sleduje vůz', () => {
    const fire = BODY_SPECS.fire;
    const terrain = { bbox: { minX: -50, minZ: -50, maxX: 50, maxZ: 50 }, heightAt: () => 0, water: { pool: () => 0, levels: [0] } };
    const collision = new Collision(terrain as never, { walls: [], deckAt: () => null } as never);
    collision.addSegs('zed', [{ ax: 4, az: 1, bx: 4, bz: 5, base: 0, top: 8, id: 1 }]);
    const camera = new THREE.PerspectiveCamera(62, 1280 / 720, 0.3, 500);
    const input = { mouseDX: 0, mouseDY: 0, wheel: 0, uiOpen: false };
    const rig = new CameraRig(camera, input as never, collision);
    rig.motionMode = 'vehicle';
    rig.driving = true;
    rig.setMode(11.4, 2.6, true);
    rig.yaw = rig.followYaw = -Math.PI / 2;
    rig.followPitch = 0.22;
    rig.pitch = 0.22;
    rig.target.set(0, 0, 0);
    rig.firstPersonSeat = true;
    rig.firstPersonOffset.set(...fire.cockpit.camera);
    rig.firstPersonHeading = 0;
    rig.snap();
    for (let i = 0; i < 90; i++) rig.update(1 / 60);
    const chase = rig.camera.position.clone();
    expect(chase.x).toBeCloseTo(11.125, 2);
    rig.firstPerson = true;
    rig.update(1 / 60);
    const cabin = rig.camera.position.clone();
    rig.softEyes = true;
    rig.firstPerson = false;
    let ended = false;
    for (let i = 0; i < 90; i++) {
      rig.update(1 / 60);
      const now = rig.camera.position;
      const atEnd = now.distanceTo(chase) < 0.05;
      if (!ended && !atEnd) {
        expect(collision.rayDistance3d(cabin.x, cabin.y, cabin.z, now.x, now.y, now.z), `snímek ${i} není vidět z kabiny`).toBeNull();
      }
      if (atEnd) ended = true;
    }
    expect(ended, 'přechod má skončit v konečné poloze').toBe(true);
    expect(rig.camera.position.distanceTo(chase), 'návrat má skončit v bočním pohledu').toBeLessThan(0.05);
    const before = rig.camera.position.clone();
    for (let i = 0; i < 60; i++) {
      rig.target.x += 3 / 60;
      rig.update(1 / 60);
    }
    expect(rig.camera.position.x - before.x, 'po ukončení má kamera dál sledovat jedoucí vůz').toBeGreaterThan(2);
    expect(rig.camera.position.x, 'kamera má zůstat za jedoucím vozem').toBeGreaterThan(rig.target.x + fire.length / 2);
  });

  it('tenká zeď hned za zádí cisterny uzavře 14 m volna', () => {
    const terrain = { bbox: { minX: -50, minZ: -50, maxX: 50, maxZ: 50 }, heightAt: () => 0, water: { pool: () => 0, levels: [0] } };
    const collision = new Collision(terrain as never, { walls: [], deckAt: () => null } as never);
    collision.addSegs('wall', [{ ax: -10, az: -3.9, bx: 10, bz: -3.9, base: 0, top: 8, id: 1 }]);
    const hit = (x: number, z: number) => collision.inside(x, z, 0.5) || collision.resolve(x, z, 0.3, 0, 1.6).hit;
    expect(BODY_SPECS.fire.length).toBe(6.8);
    expect(hit(0, -3.9), 'zeď bez půdorysu má kolizi').toBe(true);
    expect(rearBlocked(0, 0, 0, 6.8, hit), 'zeď 0,5 m za zádí má vyjít blokováno').toBe(true);
  });

  it('výstup během návratu z kabiny ukončí přechod v prvním pěším snímku', () => {
    const y = ground(truck.x, truck.z);
    const camera = new THREE.PerspectiveCamera(62, 1280 / 720, 0.3, 500);
    const input = { mouseDX: 0, mouseDY: 0, wheel: 0, uiOpen: false, bindings: {}, controlDevice: 'keyboard' };
    const rig = new CameraRig(camera, input as never, stationCollision());
    rig.pitch = WALK_PITCH;
    const truckV = new Vehicle('fire', truck.x, truck.z, truck.h, '#c0392b');
    truckV.pos.y = y; truckV.speed = 0;
    const player = {
      mode: 'foot' as 'foot' | 'vehicle', swimming: false, drinkPending: false, drunk: 0, bore: undefined as unknown,
      pos: new THREE.Vector3(truck.x, y, truck.z), vel: new THREE.Vector3(), onGround: true,
      setVisible() {}, sync() {},
      spawn(x: number, z: number, _h: number, yHint?: number) { this.mode = 'foot'; this.pos.set(x, yHint ?? y, z); },
    };
    const manager = Object.assign(Object.create(VehicleManager.prototype), {
      current: null, vehicles: [truckV], heldCar: null, walkPitch: null, eyesChosen: false, autoEyes: false, chaseEyesUsed: false, onEnter: [], onExit: [], onExitAttempt: [],
      licenseBanActive: () => false,
      ctx: {
        outdoors: true, player, rig, time: { abs: 0 },
        economy: { spend: () => true }, hud: { notify() {}, dismissSource() {} },
        audio: { stopEngine() {}, stopPlayerSiren() {} },
        input, collision: {
          groundAt: (x: number, z: number) => ({ y: ground(x, z), water: false, level: 0 }),
          inside: () => false, resolve: () => ({ hit: false }), blocksExit: () => false,
        },
      },
    }) as VehicleManager;
    manager.enter(truckV);
    rig.motionMode = 'vehicle';
    rig.driving = true;
    rig.target.copy(truckV.pos);
    rig.snap();
    rig.firstPerson = true;
    rig.update(1 / 60);
    rig.softEyes = true;
    rig.firstPerson = false;
    rig.update(1 / 60);
    expect((rig as unknown as { viewBlend: number }).viewBlend, 'návrat z kabiny má právě běžet').toBeLessThan(1);
    manager.tryExit();
    rig.motionMode = 'foot';
    rig.driving = false;
    rig.target.copy(player.pos);
    rig.update(1 / 60);
    expect((rig as unknown as { viewBlend: number }).viewBlend, 'první pěší snímek má mít viewBlend = 1').toBe(1);
  });

  it('běžný výstup z auta nechá plynulý přechod kamery k chůzi', () => {
    const y = ground(truck.x, truck.z);
    const camera = new THREE.PerspectiveCamera(62, 1280 / 720, 0.3, 500);
    const input = { mouseDX: 0, mouseDY: 0, wheel: 0, uiOpen: false, bindings: {}, controlDevice: 'keyboard' };
    const rig = new CameraRig(camera, input as never, openCollision());
    const car = new Vehicle('car', truck.x, truck.z, truck.h, '#c0392b');
    car.pos.y = y; car.speed = 0;
    const player = {
      mode: 'foot' as 'foot' | 'vehicle', swimming: false, drinkPending: false, drunk: 0, bore: undefined as unknown,
      pos: new THREE.Vector3(truck.x, y, truck.z), vel: new THREE.Vector3(), onGround: true,
      setVisible() {}, sync() {},
      spawn(x: number, z: number, _h: number, yHint?: number) { this.mode = 'foot'; this.pos.set(x, yHint ?? y, z); },
    };
    const manager = Object.assign(Object.create(VehicleManager.prototype), {
      current: null, vehicles: [car], heldCar: null, walkPitch: null, eyesChosen: false, autoEyes: false, chaseEyesUsed: false, onEnter: [], onExit: [], onExitAttempt: [],
      licenseBanActive: () => false,
      ctx: {
        outdoors: true, player, rig, time: { abs: 0 },
        economy: { spend: () => true }, hud: { notify() {}, dismissSource() {} },
        audio: { stopEngine() {}, stopPlayerSiren() {} },
        input, collision: {
          groundAt: (x: number, z: number) => ({ y: ground(x, z), water: false, level: 0 }),
          inside: () => false, resolve: () => ({ hit: false }), blocksExit: () => false,
        },
      },
    }) as VehicleManager;
    manager.enter(car);
    rig.motionMode = 'vehicle';
    rig.driving = true;
    rig.yaw = rig.followYaw = truck.h;
    rig.target.copy(car.pos);
    for (let i = 0; i < 90; i++) rig.update(1 / 60);
    const inCar = rig.camera.position.clone();
    manager.tryExit();
    const frames = [inCar];
    for (let i = 0; i < 42; i++) {
      rig.motionMode = 'foot';
      rig.driving = false;
      rig.target.copy(player.pos);
      rig.update(1 / 60);
      frames.push(rig.camera.position.clone());
    }
    expect(frames[1]!.distanceTo(inCar), 'první snímek po výstupu nesmí kameru přesunout naráz').toBeLessThan(0.2);
    expect(frames[1]!.distanceTo(frames[frames.length - 1]!), 'kamera má k chůzi dojíždět postupně').toBeGreaterThan(0.4);
    let step = 0;
    for (let i = 1; i < frames.length; i++) step = Math.max(step, frames[i]!.distanceTo(frames[i - 1]!));
    expect(step, 'žádný snímek přechodu nesmí skočit jako snap').toBeLessThan(0.3);
  });

  it('potopení cisterny vrátí sklon, příznaky i sedadlo stejně jako výstup', () => {
    const fire = BODY_SPECS.fire;
    const y = ground(truck.x, truck.z);
    const camera = new THREE.PerspectiveCamera(62, 1280 / 720, 0.3, 500);
    const input = {
      mouseDX: 0, mouseDY: 0, wheel: 0, uiOpen: false, bindings: {}, controlDevice: 'keyboard',
      axis: () => 0, isDown: () => false, pressed: () => false,
    };
    const rig = new CameraRig(camera, input as never, stationCollision());
    rig.pitch = WALK_PITCH;
    const truckV = new Vehicle('fire', truck.x, truck.z, truck.h, '#c0392b');
    truckV.pos.y = y; truckV.speed = 0;
    const player = {
      mode: 'foot' as 'foot' | 'vehicle', swimming: false, drinkPending: false, drunk: 0, bore: undefined as unknown,
      pos: new THREE.Vector3(truck.x, y, truck.z), vel: new THREE.Vector3(), onGround: true, skills: { driving: 0 },
      setVisible() {}, sync() {},
      spawn(x: number, z: number, _h: number, yHint?: number) { this.mode = 'foot'; this.pos.set(x, yHint ?? y, z); },
    };
    let wet = false;
    const manager = Object.assign(Object.create(VehicleManager.prototype), {
      current: null, vehicles: [truckV], heldCar: null, walkPitch: null, eyesChosen: false, autoEyes: false, chaseEyesUsed: false,
      onEnter: [], onExit: [], onExitAttempt: [], ownCar: null, carPhysics: null, bores: [], group: { remove() {} }, version: 0,
      surfaceGrip: 1, gravity: 9.81, grip: 1, wind: { x: 0, y: 0, z: 0 }, simTime: 0,
      licenseBanActive: () => false, vehicleBanned: () => false,
      roadSurfaceAt: () => 'asphalt', roadWet: 0, snowCover: 0,
      ctx: {
        outdoors: true, player, rig, time: { abs: 0 }, simTime: 0,
        economy: { spend: () => true }, hud: { notify() {}, dismissSource() {} },
        audio: { stopEngine() {}, stopPlayerSiren() {}, crash() {} },
        input, collision: {
          groundAt: (x: number, z: number) => wet ? { y: 0, water: true, level: 0 } : { y: ground(x, z), water: false, level: 0 },
          inside: () => false, resolve: (x: number, z: number) => ({ x, z, hit: false, nx: 0, nz: 0 }), blocksExit: () => false,
        },
      },
    }) as VehicleManager;
    manager.enter(truckV);
    expect(rig.firstPersonSeat).toBe(true);
    rig.pitch = 0.41;
    rig.firstPerson = true;
    manager.eyesChosen = true;
    manager.autoEyes = true;
    manager.chaseEyesUsed = true;
    wet = true;
    (manager as unknown as { drive(v: Vehicle, dt: number, slowing: boolean): void }).drive(truckV, 1 / 60, false);
    expect(player.mode).toBe('foot');
    expect(rig.pitch).toBe(WALK_PITCH);
    expect(rig.firstPerson).toBe(false);
    expect(rig.firstPersonSeat).toBe(false);
    expect(manager.eyesChosen).toBe(false);
    expect(manager.autoEyes).toBe(false);
    expect(manager.chaseEyesUsed).toBe(false);
    expect(fire.length).toBe(6.8);
  });
});
