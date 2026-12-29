import { readFileSync } from 'node:fs';
import type { TransitData } from '../../src/data/types';
import { tramTrack } from '../../src/transit/tramTrack';
import { roadTrack } from '../../src/transit/laneShift';
import { arrivalSeconds, stopsAlong } from '../../src/transit/transitMotion';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { Polyline } from '../../src/core/util';
import { GameTime } from '../../src/core/GameTime';
import { Transit } from '../../src/transit/Transit';
import { TransitSpacing } from '../../src/transit/transitSpacing';
import { EventClosure } from '../../src/transit/eventClosure';
import { HISTORIC_41_RUN_SECONDS, HISTORIC_41_STOPS } from '../../src/transit/historicTramSchedule';
import { NoticeLog } from '../../src/ui/phoneHome';

/** Přímá ulice na sever–jih a skutečný krok vozů z Transit.updateVehicles, bez scény a dat. */
function street({ from = 0, to = 600, eye = [8, 300], look = [0, 0], player = eye, active = true, startSec = 12 * 3600, time }: { from?: number; to?: number; eye?: number[]; look?: number[]; player?: number[]; active?: boolean; startSec?: number; time?: GameTime } = {}) {
  const track = new Polyline([0, from, 0, to]), stopS = [20, (to - from) / 2, to - from - 20];
  const line = { track, stopS, route: { mode: 'bus', short: '207' }, variant: { stops: stopS.map((_, i) => ({ name: `Z${i}` })), headwaySec: 60 } };
  const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 3000);
  const aim = (x: number, z: number) => { camera.position.set(eye[0], 2, eye[1]); camera.lookAt(x, 1, z); camera.updateMatrixWorld(true); };
  aim(look[0], look[1]);
  const on = { active };
  if (!time) {
    time = new GameTime(startSec);
    time.setDate(2026, 12, 1);
  }
  const tr = Object.assign(Object.create(Transit.prototype), {
    ctx: {
      gameMode: 'simulation', camera, time,
      player: { pos: new THREE.Vector3(player[0], 0, player[1]), mode: 'transit', setVisible: vi.fn(), spawn: vi.fn() },
      rig: { setMode: vi.fn(), firstPersonSeat: false, followPitch: 0, firstPerson: false, yaw: 0, pitch: 0, target: new THREE.Vector3(), snap: vi.fn() },
      hud: { notify: vi.fn() },
      world: { tiles: new Map() },
      collision: { groundAt: () => ({ y: 0 }), inside: () => false, resolve: () => ({ hit: false }), freeSpot: (x: number, z: number) => ({ x, z }), blocksExit: () => false },
    },
    cars: [], lines: [line], poles: new Map(), focus: { x: 0, z: 0 }, closure: new EventClosure(), spacing: new TransitSpacing(), lineOn: new Map(), statusTimer: 1, enabled: true, age: 0, filling: true,
    lastClockJumps: NaN, onRide: [], early: { car: null }, rideTunnel: { hide: vi.fn() }, inside: null, footView: false, seatNode: null, attending: null, underground: false,
    overhead: { clock: 0 }, leftTram: null, ghost: null, ghostBody: null, riding: null, controlledRoadVehicle: null, cruises: { update: vi.fn() }, terminalTrackPlans: new Map(), policeTrackPlans: new Map(), group: { remove: vi.fn() }, bodyOf: new Map(),
    policeControl: () => null, terminalJunction: () => null, updateLockBoat: vi.fn(), syncBodies: vi.fn(), lineActive: () => on.active,
    offerBoarding: vi.fn(), offerInfo: vi.fn(),
    place(car: Car) { const [x, z] = track.sample(car.s); car.mesh.position.set(x, 0, z); car.mesh.visible = car.placed = true; },
  });
  type Car = { mesh: THREE.Object3D; s: number; placed?: boolean };
  const add = (s: number, more = {}) => {
    const car = { line, kind: 'bus', s, speed: 0, dwell: 0, next: stopS.findIndex((x) => x > s), stoppedAt: -1, length: 12, y: 0, mesh: new THREE.Object3D(), cycle: 0, ...more };
    if (car.next < 0) car.next = stopS.length;
    car.mesh.visible = false; tr.cars.push(car); return car;
  };
  const frustum = new THREE.Frustum(), inShot = (p: THREE.Vector3) => { frustum.setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)); return frustum.containsPoint(p) && p.distanceTo(camera.position) < 250; };
  const log = { born: 0, gone: 0 };
  const run = (seconds: number) => {
    for (let t = 0; t < seconds; t += 0.05) {
      const was = new Map(tr.cars.map((c: Car) => [c, c.mesh.visible ? c.mesh.position.clone() : null]));
      time.advance(0.05);
      tr.updateVehicles(0.05, { x: player[0], z: player[1] }, false);
      if (tr.age < 3.1) continue;
      for (const [c, p] of was as Map<Car, THREE.Vector3 | null>) {
        const now = tr.cars.includes(c) && c.mesh.visible ? c.mesh.position : null;
        if (!p && now && inShot(now)) log.born++;
        if (p && inShot(p) && (!now || now.distanceTo(p) > 5)) log.gone++;
      }
    }
  };
  return { tr, add, run, log, aim, on, line, time };
}

describe('vozy MHD v záběru kamery', () => {
  it('na konečné v záběru vůz stojí a odjede na začátek trasy, až když se hráč odvrátí', () => {
    const s = street({ eye: [8, 500], look: [0, 600] }), bus = s.add(450);
    s.run(90);
    expect(s.log).toEqual({ born: 0, gone: 0 });
    expect(bus.s).toBeCloseTo(600, 0);
    s.aim(0, -1000);
    s.run(1);
    expect(bus.s).toBeLessThan(20);
  });

  it('konec provozu vůz v ulici nesmaže: dojede z očí', () => {
    const s = street({ eye: [8, 200], look: [0, 600] }), bus = s.add(250);
    s.run(4);
    s.on.active = false;
    s.run(5);
    expect(bus.mesh.visible).toBe(true);
    s.run(120);
    expect(s.log).toEqual({ born: 0, gone: 0 });
    s.aim(0, -1000);
    s.run(1);
    expect(s.tr.spacing.has(bus)).toBe(false);
  });

  it('vůz se v záběru neobjeví, ani když tam má začátek trasy; mimo záběr vyjede hned', () => {
    const s = street({ eye: [8, 100], look: [0, 0] });
    s.run(4);
    const bus = s.add(0);
    s.run(60);
    expect(bus.mesh.visible).toBe(false);
    s.aim(0, 1000);
    s.run(2);
    expect(bus.mesh.visible).toBe(true);
    expect(s.log.born).toBe(0);
  });

  it('kdo čeká na výchozí zastávce a dívá se na ni, spoje se dočká', () => {
    const s = street({ eye: [8, 30], look: [0, 0] });
    s.run(4);
    const bus = s.add(0);
    s.run(25);
    expect(bus.mesh.visible).toBe(false);
    s.run(10);
    expect(bus.mesh.visible).toBe(true);
  });

  it('vůz, ze kterého hráč vystoupil, jede dál a zruší se až z dálky', () => {
    const s = street({ to: 1600, eye: [8, 300], look: [0, 600] }), bus = s.add(290, { temp: true });
    s.tr.removeCar = vi.fn((c) => { s.tr.cars.splice(s.tr.cars.indexOf(c), 1); });
    s.run(5);
    expect(s.tr.removeCar).not.toHaveBeenCalled();
    s.run(120);
    expect(s.tr.removeCar).toHaveBeenCalledWith(bus);
    expect(s.log.gone).toBe(0);
  });

  it('ruční posun o minutu (00:59:30 → 01:00:30) denní vůz v záběru stáhne', () => {
    const startMs = Date.UTC(2026, 11, 2, 0, 59, 30) - 3600_000;
    const time = new GameTime(undefined, () => startMs);
    time.setInstant(startMs);
    const s = street({ eye: [8, 200], look: [0, 600], time }), tram = s.add(250, { kind: 'tram' });
    s.run(0.2);
    expect(tram.mesh.visible).toBe(true);
    s.on.active = false;
    time.setInstant(startMs + 60_000);
    s.tr.updateVehicles(0.05, { x: 8, z: 200 }, false);
    expect(tram.mesh.visible).toBe(false);
    expect(s.tr.spacing.has(tram)).toBe(false);
  });

  it('návrat po 180s pauze živých hodin nechá vůz v záběru', () => {
    let now = Date.UTC(2026, 11, 2, 0, 59, 30) - 3600_000;
    const time = new GameTime(undefined, () => now);
    const s = street({ eye: [8, 200], look: [0, 600], time }), tram = s.add(250, { kind: 'tram' });
    s.tr.updateVehicles(0.05, { x: 8, z: 200 }, false);
    expect(tram.mesh.visible).toBe(true);
    now += 180_000;
    time.update(0.05);
    s.on.active = false;
    s.tr.updateVehicles(0.05, { x: 8, z: 200 }, false);
    expect(tram.mesh.visible).toBe(true);
  });

  it.each([
    ['letní změna času', Date.UTC(2026, 2, 28, 22, 59, 59, 500)],
    ['zimní změna času', Date.UTC(2026, 9, 24, 21, 59, 59, 500)],
    ['běžná půlnoc', Date.UTC(2026, 11, 1, 22, 59, 59, 500)],
  ])('plynulý přechod přes půlnoc (%s) vůz v záběru nesmaže', (_label, startMs) => {
    let now = startMs;
    const time = new GameTime(undefined, () => now);
    const s = street({ eye: [8, 200], look: [0, 600], time }), tram = s.add(250, { kind: 'tram' });
    s.tr.updateVehicles(0.05, { x: 8, z: 200 }, false);
    expect(tram.mesh.visible).toBe(true);
    now += 1000;
    time.update(0.05);
    s.on.active = false;
    s.tr.updateVehicles(0.05, { x: 8, z: 200 }, false);
    expect(tram.mesh.visible).toBe(true);
  });

  it.each([
    ['09:00', Date.UTC(2026, 8, 5, 7, 0, 0)],
    ['02:00 dalšího dne', Date.UTC(2026, 8, 6, 0, 0, 0)],
    ['20:00', Date.UTC(2026, 8, 5, 18, 0, 0)],
  ])('historická 41 s hráčem uvnitř při ručním skoku z 12:10 na %s provede skutečný forceExit a vůz stáhne', (_label, jumpMs) => {
    // 5. 9. 2026 (sobota) 12:10 SELČ
    const startMs = Date.UTC(2026, 8, 5, 10, 10, 0);
    const time = new GameTime(undefined, () => startMs);
    time.setInstant(startMs);
    const s = street({ eye: [8, 0], look: [0, 600], time });
    const stopS = HISTORIC_41_STOPS.map((_, i) => (i / (HISTORIC_41_STOPS.length - 1)) * 600);
    const tram = s.add(100, { kind: 'tram', historic: true, historicRunStart: 12 * 3600, line: { ...s.line, stopS } });
    s.tr.place(tram);
    s.tr.riding = tram;
    s.tr.announce = vi.fn();
    s.tr.departed = vi.fn();
    s.tr.updateRide = vi.fn();
    const withdraw = vi.spyOn(s.tr, 'withdraw');
    s.tr.updateVehicles(0.05, { x: 8, z: 0 }, false);
    expect(tram.mesh.visible).toBe(true);
    // skok mimo provozní čas: skutečný forceExit vysadí hráče a vůz se stáhne
    time.setInstant(jumpMs);
    s.tr.updateVehicles(0.05, { x: 8, z: 0 }, false);
    expect(s.tr.riding).toBeNull();
    expect(s.tr.ctx.player.spawn).toHaveBeenCalledTimes(1);
    expect(withdraw).toHaveBeenCalledWith(tram);
    expect(tram.mesh.visible).toBe(false);
  });

  it('historická 41: skok 12:10 → 12:30 (platná jízda) vysadí hráče na původním místě, pak se vůz přesune', () => {
    const startMs = Date.UTC(2026, 8, 5, 10, 10, 0);
    const time = new GameTime(undefined, () => startMs);
    time.setInstant(startMs);
    const s = street({ eye: [8, 0], look: [0, 600], time });
    const stopS = HISTORIC_41_STOPS.map((_, i) => (i / (HISTORIC_41_STOPS.length - 1)) * 600);
    const tram = s.add(100, { kind: 'tram', historic: true, historicRunStart: 12 * 3600, line: { ...s.line, stopS } });
    s.tr.place(tram);
    s.tr.riding = tram;
    s.tr.announce = vi.fn();
    s.tr.departed = vi.fn();
    s.tr.updateRide = vi.fn();
    s.tr.updateVehicles(0.05, { x: 8, z: 0 }, false);
    const beforeZ = tram.mesh.position.z;
    s.tr.updateVehicles(1 / 60, { x: 8, z: 0 }, false);
    time.setInstant(Date.UTC(2026, 8, 5, 10, 30, 0)); // 12:30 (pořád platná jízda)
    s.tr.updateVehicles(0.05, { x: 8, z: 0 }, false);
    expect(s.tr.riding).toBeNull();
    expect(s.tr.ctx.player.spawn).toHaveBeenCalledTimes(1);
    const [, spawnZ] = s.tr.ctx.player.spawn.mock.calls[0];
    expect(Math.abs(spawnZ - beforeZ)).toBeLessThan(3);
    expect(tram.s).toBeGreaterThan(300); // teprve po výstupu se vůz přesunul na nový čas
  });

  it('historická 41: skok 12:10 → 09:00 → 12:30 s obsazeným okolím nechá vůz i hráče stát až do uvolnění', () => {
    const startMs = Date.UTC(2026, 8, 5, 10, 10, 0);
    const time = new GameTime(undefined, () => startMs);
    time.setInstant(startMs);
    const s = street({ eye: [8, 0], look: [0, 600], time });
    const stopS = HISTORIC_41_STOPS.map((_, i) => (i / (HISTORIC_41_STOPS.length - 1)) * 600);
    const tram = s.add(100, { kind: 'tram', historic: true, historicRunStart: 12 * 3600, line: { ...s.line, stopS } });
    s.tr.place(tram);
    s.tr.riding = tram;
    s.tr.announce = vi.fn();
    s.tr.departed = vi.fn();
    s.tr.updateRide = vi.fn();
    const withdraw = vi.spyOn(s.tr, 'withdraw');
    s.tr.updateVehicles(0.05, { x: 8, z: 0 }, false);
    const beforePos = tram.mesh.position.clone();
    const beforeS = tram.s;
    let blocked = true;
    s.tr.ctx.collision.inside = () => blocked;
    s.tr.ctx.collision.resolve = () => ({ hit: blocked });
    s.tr.ctx.collision.freeSpot = (x: number, z: number) => blocked ? null : { x, z };
    s.tr.ctx.collision.blocksExit = () => blocked;
    // 1. skok mimo provoz
    time.setInstant(Date.UTC(2026, 8, 5, 7, 0, 0)); // 09:00
    s.tr.updateVehicles(0.05, { x: 8, z: 0 }, false);
    expect(s.tr.riding).toBe(tram);
    expect(tram.mesh.visible).toBe(true);
    expect(tram.s).toBe(beforeS);
    expect(tram.mesh.position).toEqual(beforePos);
    expect(withdraw).not.toHaveBeenCalled();
    // 2. další skok do platné jízdy při stále obsazeném okolí: vůz ani hráč se nesmějí pohnout
    s.tr.updateVehicles(1 / 60, { x: 8, z: 0 }, false);
    time.setInstant(Date.UTC(2026, 8, 5, 10, 30, 0)); // 12:30
    s.tr.updateVehicles(0.05, { x: 8, z: 0 }, false);
    expect(s.tr.riding).toBe(tram);
    expect(tram.mesh.visible).toBe(true);
    expect(tram.s).toBe(beforeS);
    expect(tram.mesh.position).toEqual(beforePos);
    // po uvolnění místa hráč vystoupí u původní polohy a teprve pak se vůz přesune podle 12:30
    blocked = false;
    s.tr.updateVehicles(0.05, { x: 8, z: 0 }, false);
    expect(s.tr.riding).toBeNull();
    const [, spawnZ] = s.tr.ctx.player.spawn.mock.calls[0];
    expect(Math.abs(spawnZ - beforePos.z)).toBeLessThan(3);
    expect(tram.s).toBeGreaterThan(300);
  });

  it('historická 41: 60 snímků s obsazeným okolím ohlásí jen první pokus a zachová starší historii v NoticeLog', () => {
    const startMs = Date.UTC(2026, 8, 5, 10, 10, 0);
    const time = new GameTime(undefined, () => startMs);
    time.setInstant(startMs);
    const s = street({ eye: [8, 0], look: [0, 600], time });
    const log = new NoticeLog();
    log.add('Starší zpráva', 'info', '12:00');
    s.tr.ctx.hud.notify = (text: string, kind: 'info' | 'good' | 'bad') => log.add(text, kind, '12:30');
    const stopS = HISTORIC_41_STOPS.map((_, i) => (i / (HISTORIC_41_STOPS.length - 1)) * 600);
    const tram = s.add(100, { kind: 'tram', historic: true, historicRunStart: 12 * 3600, line: { ...s.line, stopS } });
    s.tr.place(tram);
    s.tr.riding = tram;
    s.tr.announce = vi.fn();
    s.tr.departed = vi.fn();
    s.tr.updateRide = vi.fn();
    let blocked = true;
    s.tr.ctx.collision.inside = () => blocked;
    s.tr.ctx.collision.resolve = () => ({ hit: blocked });
    s.tr.ctx.collision.freeSpot = (x: number, z: number) => blocked ? null : { x, z };
    s.tr.ctx.collision.blocksExit = () => blocked;
    s.tr.updateVehicles(1 / 60, { x: 8, z: 0 }, false);
    time.setInstant(Date.UTC(2026, 8, 5, 10, 30, 0)); // 12:30
    for (let i = 0; i < 60; i++) s.tr.updateVehicles(1 / 60, { x: 8, z: 0 }, false);
    expect(log.list).toHaveLength(3); // 1 starší + 1 konečná + 1 nemožnost vystoupit
    expect(log.list.at(-1)!.text).toBe('Starší zpráva');
    // po uvolnění místa se výstup dokončí bez dalšího hlášení
    blocked = false;
    s.tr.updateVehicles(1 / 60, { x: 8, z: 0 }, false);
    expect(s.tr.riding).toBeNull();
    expect(log.list).toHaveLength(3);
  });

  it('historická 41: běžné dokončení jízdy beze skoku se zpožděním 90 s vysadí až na konečné', () => {
    const startMs = Date.UTC(2026, 8, 5, 10, 0, 0) + (HISTORIC_41_RUN_SECONDS - 1) * 1000;
    const time = new GameTime(undefined, () => startMs);
    time.setInstant(startMs);
    const s = street({ eye: [8, 550], look: [0, 600], time });
    const stopS = HISTORIC_41_STOPS.map((_, i) => (i / (HISTORIC_41_STOPS.length - 1)) * 600);
    const tram = s.add(580, { kind: 'tram', historic: true, historicRunStart: 12 * 3600, late: 90, line: { ...s.line, stopS } });
    s.tr.place(tram);
    s.tr.riding = tram;
    s.tr.announce = vi.fn();
    s.tr.departed = vi.fn();
    s.tr.updateRide = vi.fn();
    const withdraw = vi.spyOn(s.tr, 'withdraw');
    s.tr.updateVehicles(0.05, { x: 8, z: 550 }, false);
    expect(tram.s).toBeLessThan(595); // stále zpožděný před konečnou
    time.advance(2); // plynulý dojezd přes konec jízdy beze skoku
    s.tr.updateVehicles(0.05, { x: 8, z: 550 }, false);
    expect(s.tr.riding).toBeNull();
    expect(tram.s).toBe(600);
    const [, spawnZ] = s.tr.ctx.player.spawn.mock.calls[0];
    expect(Math.abs(spawnZ - 600)).toBeLessThan(3); // vysazen až na konečné
    expect(withdraw).not.toHaveBeenCalled();
    expect(tram.mesh.visible).toBe(true);
  });

  it('změna tempa při živém čase (setInstant na stejný čas) vůz v záběru neskryje', () => {
    const startMs = Date.UTC(2026, 11, 2, 0, 59, 30) - 3600_000;
    const time = new GameTime(undefined, () => startMs);
    const s = street({ eye: [8, 200], look: [0, 600], time }), tram = s.add(250, { kind: 'tram' });
    s.tr.updateVehicles(0.05, { x: 8, z: 200 }, false);
    expect(tram.mesh.visible).toBe(true);
    s.on.active = false;
    const beforeJumps = time.jumps;
    time.setInstant(time.abs * 1000);
    expect(time.jumps).toBe(beforeJumps);
    s.tr.updateVehicles(0.05, { x: 8, z: 200 }, false);
    expect(tram.mesh.visible).toBe(true);
    // následný ruční posun o minutu už vůz stáhne
    time.setInstant(time.abs * 1000 + 60_000);
    expect(time.jumps).toBe(beforeJumps + 1);
    s.tr.updateVehicles(0.05, { x: 8, z: 200 }, false);
    expect(tram.mesh.visible).toBe(false);
  });

  it('první snímek po vytvoření není skok, ale ruční změna abs > 1 s ano', () => {
    const now = Date.UTC(2026, 11, 2, 11, 0, 0);
    const time = new GameTime(undefined, () => now);
    expect(time.jumps).toBe(0);
    const s = street({ eye: [8, 200], look: [0, 600], time }), tram = s.add(250, { kind: 'tram' });
    s.on.active = false;
    s.tr.age = 4; // po zahřívacím okně FILL
    s.tr.updateVehicles(0.05, { x: 8, z: 200 }, false);
    expect(s.tr.filling).toBe(false);
    expect(tram.mesh.visible).toBe(false);
    time.seconds = time.seconds + 10;
    expect(time.jumps).toBe(1);
    time.seconds = time.seconds; // beze změny času
    expect(time.jumps).toBe(1);
    time.day = time.day + 1;
    expect(time.jumps).toBe(2);
    time.setInstant(now + 60_000);
    expect(time.jumps).toBe(3);
    time.resumeLive();
    expect(time.jumps).toBe(4);
    time.update(0.05);
    time.advance(10);
    time.stepCalendar(10);
    expect(time.jumps).toBe(4);
  });
});

it('na volných trasách MHD odhad neroste, příjezd do 30 s od odhadu', () => {
  const data = JSON.parse(readFileSync('public/data/transit.json', 'utf8')) as TransitData;
  for (const kind of ['tram', 'bus'] as const) {
    for (const short of kind === 'tram' ? ['9', '17', '22', '24'] : ['112', '135', '139', '175']) {
      const route = data.routes.find(r => r.mode === kind && r.short === short)!;
      const v = route.variants[0];
      const track = new Polyline(kind === 'tram' ? tramTrack(route, v) : roadTrack(route, v));
      const stopS = stopsAlong(track, v.stops);
      const { tr, add, line, time } = street();
      Object.assign(line, { track, stopS, route, variant: v });
      const car = Object.assign(add(stopS[0], { next: 1, dwell: 7, stoppedAt: 0 }), { kind });
      tr.spacing.add(car);
      const estimates = stopS.map((_, i) => arrivalSeconds(car, i));
      let previous = estimates[6], maxIncrease = 0;
      for (let frame = 1; frame <= 24000 && car.next <= 6; frame++) {
        const target = car.next;
        time.advance(0.05);
        tr.updateVehicles(0.05, { x: 0, z: 0 }, false);
        if (car.next <= 6) {
          const left = arrivalSeconds(car, 6);
          maxIncrease = Math.max(maxIncrease, left - previous);
          previous = left;
        }
        if (car.next !== target && [1, 3, 6].includes(target)) {
          expect(Math.abs(estimates[target] - frame * 0.05), `linka ${short}, zastávka ${target}`).toBeLessThan(30);
        }
      }
      expect(maxIncrease).toBeLessThan(1e-8);
      expect(car.next).toBe(7);
    }
  }
});

describe('vozy MHD mimo dohled', () => {
  it('s řidším krokem ujedou stejný kus cesty jako s krokem v každém snímku', () => {
    const ride = (far: boolean) => {
      const s = street({ to: 3000 }), cars = [100, 600, 1100, 1600].map((at) => s.add(at));
      if (far) s.tr.place = (c: { placed?: boolean }) => { c.placed = false; };
      s.run(40);
      return cars.map((c) => c.s);
    };
    const near = ride(false), far = ride(true);
    far.forEach((s, i) => expect(Math.abs(s - near[i])).toBeLessThan(3));
  });
});
