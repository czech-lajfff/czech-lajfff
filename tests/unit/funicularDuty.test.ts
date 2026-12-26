import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { FunicularDuty } from '../../src/transit/FunicularDuty';
import {
  FUNICULAR_DOCK, funicularCentre, funicularDutyFront, funicularHeadway, funicularIntervalScore, funicularPassengerExchange, funicularPassingOffset,
  funicularCabView, funicularService, funicularServiceHours, funicularSmoothnessScore, funicularStopScore,
  nextFunicularDeparture, FUNICULAR_MAX_SPEED, FUNICULAR_RIDE_SECONDS, FUNICULAR_ROUTE_METRES,
} from '../../src/transit/funicularDutyLogic';
import { funicularBay } from '../../src/transit/models';

type DutyCycle = {
  start(station: string): void;
  update(dt: number): void;
  end(completed: boolean): void;
  follow(shift: unknown): void;
  shift: unknown;
  cabFace: string | null;
};

const date = (m: number, d: number) => new Date(2026, m - 1, d, 12);
const h = (n: number) => n * 3600;

describe('provozní doba petřínské lanovky', () => {
  it('nové vozy nejsou v provozu před obnovením 22. 9. 2026', () => {
    expect(funicularService(date(9, 21), h(12))).toMatchObject({ running: false, closure: 'reconstruction' });
    expect(funicularService(date(9, 22), h(7))).toMatchObject({ running: true, hours: [h(7), h(22) + 15 * 60] });
    expect(funicularService(date(9, 22), h(6) + 59 * 60)).toMatchObject({ running: false, closure: 'hours' });
    expect(funicularService(date(9, 22), h(22) + 15 * 60)).toMatchObject({ running: false, closure: 'hours' });
  });

  it('neprovozuje směnu při zveřejněném přerušení 10.–13. 11.', () => {
    for (let d = 10; d <= 13; d++) expect(funicularService(date(11, d), h(12))).toMatchObject({ running: false, closure: 'filming' });
    expect(funicularService(date(11, 14), h(12)).running).toBe(true);
  });

  it('přeruší směnu i při DPP ohlášené jarní údržbě 8.–25. 3. 2027', () => {
    expect(funicularService(new Date(2027, 2, 7), h(12)).running).toBe(true);
    expect(funicularService(new Date(2027, 2, 8), h(12))).toMatchObject({ running: false, closure: 'maintenance' });
    expect(funicularService(new Date(2027, 2, 25), h(12))).toMatchObject({ running: false, closure: 'maintenance' });
    expect(funicularService(new Date(2027, 2, 26), h(12)).running).toBe(true);
  });

  it('ctí zvláštní provozní dobu na Štědrý den a Silvestra', () => {
    expect(funicularServiceHours(date(12, 24))).toEqual([h(7), h(16)]);
    expect(funicularServiceHours(date(12, 31))).toEqual([h(7), h(18)]);
    expect(funicularService(date(12, 24), h(16)).running).toBe(false);
  });

  it('použije 15minutový okrajový a desetiminutový denní interval', () => {
    const d = date(12, 18);
    expect(funicularHeadway(h(8) + 45 * 60)).toBe(900);
    expect(funicularHeadway(h(9))).toBe(600);
    expect(funicularHeadway(h(19) + 50 * 60)).toBe(600);
    expect(funicularHeadway(h(20))).toBe(900);
    expect(nextFunicularDeparture(d, h(7))).toBe(h(7));
    expect(nextFunicularDeparture(d, h(7) + 1)).toBe(h(7) + 15 * 60);
    expect(nextFunicularDeparture(d, h(8) + 45 * 60 + 1)).toBe(h(9));
    expect(nextFunicularDeparture(d, h(9) + 1)).toBe(h(9) + 10 * 60);
    expect(nextFunicularDeparture(d, h(19) + 50 * 60 + 1)).toBe(h(20));
    expect(nextFunicularDeparture(d, h(20) + 1)).toBe(h(20) + 15 * 60);
    expect(nextFunicularDeparture(d, h(22) + 15 * 60)).toBe(h(22) + 15 * 60);
    expect(nextFunicularDeparture(d, h(22) + 15 * 60 + 1)).toBeNull();
    expect(nextFunicularDeparture(date(11, 12), h(12))).toBeNull();
  });

  it('má zveřejněný čas 3,2 min a rychlost 4 m/s', () => {
    expect(FUNICULAR_RIDE_SECONDS).toBe(192);
    expect(FUNICULAR_MAX_SPEED).toBe(4);
    expect(FUNICULAR_ROUTE_METRES).toBe(509);
  });
});

describe('hodnocení a cestující obsluhy', () => {
  it('odjezd v plánovaném slotu je přesný a zpoždění se projeví', () => {
    expect(funicularIntervalScore(8 * 3600, 8 * 3600)).toBe(100);
    expect(funicularIntervalScore(8 * 3600 + 30, 8 * 3600)).toBe(75);
    expect(funicularIntervalScore(8 * 3600 + 120, 8 * 3600)).toBe(0);
  });

  it('přesnost zastavení klesá s odstupem od značky', () => {
    expect(funicularStopScore(0)).toBe(100);
    expect(funicularStopScore(2)).toBe(100);
    expect(funicularStopScore(5)).toBe(75);
    expect(funicularStopScore(8)).toBe(50);
    expect(funicularStopScore(Infinity)).toBe(0);
  });

  it('plynulost penalizuje jen celé hrubé manévry', () => {
    expect(funicularSmoothnessScore(0)).toBe(100);
    expect(funicularSmoothnessScore(2.8)).toBe(60);
    expect(funicularSmoothnessScore(8)).toBe(0);
  });

  it('druhá kolej nabíhá a zaniká plynule mimo střed výhybny', () => {
    expect(funicularPassingOffset(0, 500, 1)).toBe(0);
    expect(funicularPassingOffset(120, 500, 1)).toBe(0);
    expect(funicularPassingOffset(224, 500, 1)).toBe(3.6);
    expect(funicularPassingOffset(250, 500, 1)).toBe(3.6);
    expect(funicularPassingOffset(276, 500, 1)).toBe(3.6);
    expect(funicularPassingOffset(380, 500, 1)).toBe(0);
    expect(funicularPassingOffset(250, 500, 0)).toBe(0);
  });

  it('cestující vystupují na konečné, mezistanice mění jen část obsazenosti a kapacita je omezena', () => {
    const terminal = funicularPassengerExchange(40, true, 17);
    expect(terminal.alighted).toBe(40);
    expect(terminal.aboard).toBeGreaterThan(0);
    expect(terminal.aboard).toBeLessThanOrEqual(120);
    const middle = funicularPassengerExchange(40, false, 17);
    expect(middle.alighted).toBeGreaterThan(0);
    expect(middle.alighted).toBeLessThan(40);
    expect(middle.aboard).toBeGreaterThan(0);
    expect(funicularPassengerExchange(150, false, 17).aboard).toBeLessThanOrEqual(120);
  });

  it('směna začíná i končí ve stanici na stejném místě jako běžný provoz', () => {
    const length = 505, half = 5.95, dock = FUNICULAR_DOCK['Újezd'], end = FUNICULAR_DOCK['Petřín'];
    const at = (centre: number) => funicularCentre(funicularDutyFront(centre, half), length, dock, end);
    expect(at(half)).toBeCloseTo(funicularCentre(0, length, dock, end), 6);
    expect(at(length - half)).toBeCloseTo(funicularCentre(length, length, dock, end), 0);
    expect(at(250)).toBeCloseTo(250, 6);
    for (let s = half, last = at(half); s + 0.5 <= length - half; s += 0.5) { const next = at(s + 0.5); expect(next - last).toBeGreaterThan(0.3); expect(next - last).toBeLessThan(0.7); last = next; }
  });

  it('z kabiny se řidič dívá po směru jízdy a stojí v čelním oddílu', () => {
    const meshYaw = 1.776;
    const up = funicularCabView('up', meshYaw), down = funicularCabView('down', meshYaw);
    expect(up.yaw).toBeCloseTo(meshYaw + Math.PI, 6);
    expect(down.yaw).toBeCloseTo(meshYaw, 6);
    expect(up.bay).toBe(3);
    expect(down.bay).toBe(0);
    for (const cab of [up, down]) {
      const bay = funicularBay(cab.bay);
      expect(cab.floor).toBe(bay.floor);
      expect(Math.abs(cab.z - bay.z)).toBeLessThan(1.5);
      const outer = cab.bay === 0 ? bay.z + 1.5 : bay.z - 1.5;
      expect(Math.abs(cab.z - outer)).toBeGreaterThan(1.5);
    }
    expect(Math.sign(up.z)).toBe(-1);
    expect(Math.sign(down.z)).toBe(1);
  });

  it('po ukončení směny další nástup ve stejném směru znovu srovná pohled', () => {
    const meshYaw = 1.776;
    const line = (from: string, to: string) => ({
      route: { mode: 'funicular' }, variant: { stops: [{ name: from, x: 0, z: 0 }, { name: to, x: 10, z: 10 }] },
      stopS: [0, 500], track: { length: 500, sample: () => [0, 0, meshYaw] },
    });
    const car = () => {
      const mesh = new THREE.Object3D();
      mesh.rotation.y = meshYaw;
      mesh.position.set(0, 5, 0);
      return { kind: 'funicular', mesh, line: null as unknown, speed: 0, passengers: 0, s: 0, stoppedAt: 0, next: 1, dwell: 0 };
    };
    const cars = [car(), car()];
    const player = {
      mode: 'foot' as string, speed: 0, pos: new THREE.Vector3(0, 5, 0),
      setVisible() {}, spawn(x: number, z: number) { this.mode = 'foot'; this.pos.set(x, 5, z); },
    };
    const rig = {
      firstPerson: false, yaw: 0.4, followYaw: 0, height: 1.7,
      target: new THREE.Vector3(), setMode() {}, snap() {},
    };
    const ctx = {
      outdoors: true, canTravel: true, player, rig,
      time: { date: new Date(2026, 11, 18, 12), seconds: 12 * 3600, today: { d: 18 } },
      hud: { notify() {}, setMission() {}, dialog() {} },
      audio: { chime() {}, stopEngine() {}, engine() {}, bell() {}, say() {} },
      input: { bindings: {}, isDown: () => false },
      economy: { earn() {} },
      collision: { groundAt: () => ({ y: 5, water: false }), inside: () => false, blocksExit: () => false, resolve: (x: number, z: number) => ({ x, z, hit: false }) },
      offerInteraction() {},
    };
    const duty = Object.assign(Object.create(FunicularDuty.prototype), {
      ctx, busy: () => false, last: null, shift: null, cabFace: 'up:3',
      cameraTarget: new THREE.Vector3(), passengerFigures: new Set(), passengerSeed: 1, lastRoughAge: -Infinity,
      up: line('Újezd', 'Petřín'), down: line('Petřín', 'Újezd'),
      transit: {
        cars, workingFunicular: null, funicularDock: new Map(),
        setFunicularDoors() {}, setFunicularPose() {}, updateFunicularDoors() {},
        funicularExit: () => ({ x: 1, z: 1, yHint: 5 }),
      },
      passengers: { remove() {} },
      placePair() {}, exchangeFigures() {}, setDoors() {}, assignLines() {},
    }) as DutyCycle;

    duty.start('Újezd');
    expect(duty.shift).not.toBeNull();
    expect(duty.cabFace).toBeNull();
    rig.firstPerson = true;
    duty.follow(duty.shift);
    const up = funicularCabView('up', meshYaw);
    expect(rig.yaw).toBeCloseTo(up.yaw, 6);
    rig.yaw = 0.15;
    duty.follow(duty.shift);
    expect(rig.yaw).toBeCloseTo(0.15, 6);

    duty.end(true);
    expect(duty.shift).toBeNull();
    expect(duty.cabFace).toBeNull();
    player.mode = 'foot';
    player.pos.set(0, 5, 0);
    rig.firstPerson = false;
    rig.yaw = 0.15;

    duty.start('Újezd');
    expect(duty.cabFace).toBeNull();
    rig.firstPerson = true;
    duty.follow(duty.shift);
    expect(rig.yaw).toBeCloseTo(up.yaw, 6);
  });

  it.each([
    ['klávesou F', 'f'],
    ['přechodem na chůzi', 'chuze'],
    ['ztrátou vozu', 'vuz'],
  ] as const)('po ukončení směny %s další nástup ve stejném směru znovu srovná pohled', (_label, how) => {
    const meshYaw = 1.776;
    const line = (from: string, to: string) => ({
      route: { mode: 'funicular' }, variant: { stops: [{ name: from, x: 0, z: 0 }, { name: to, x: 10, z: 10 }] },
      stopS: [0, 500], track: { length: 500, sample: () => [0, 0, meshYaw] },
    });
    const car = () => {
      const mesh = new THREE.Object3D();
      mesh.rotation.y = meshYaw;
      mesh.position.set(0, 5, 0);
      return { kind: 'funicular', mesh, line: null as unknown, speed: 0, passengers: 0, s: 0, stoppedAt: 0, next: 1, dwell: 0 };
    };
    const cars = [car(), car()];
    const player = {
      mode: 'foot' as string, speed: 0, pos: new THREE.Vector3(0, 5, 0),
      setVisible() {}, spawn(x: number, z: number) { this.mode = 'foot'; this.pos.set(x, 5, z); },
    };
    const rig = {
      firstPerson: false, yaw: 0.4, followYaw: 0, height: 1.7,
      target: new THREE.Vector3(), setMode() {}, snap() {},
    };
    const offered: { key: string; action: () => void }[] = [];
    const ctx = {
      outdoors: true, canTravel: true, player, rig,
      time: { date: new Date(2026, 11, 18, 12), seconds: 12 * 3600, today: { d: 18 } },
      hud: { notify() {}, setMission() {}, dialog() {} },
      audio: { chime() {}, stopEngine() {}, engine() {}, bell() {}, say() {} },
      input: { bindings: {}, isDown: () => false },
      economy: { earn() {} },
      collision: { groundAt: () => ({ y: 5, water: false }), inside: () => false, blocksExit: () => false, resolve: (x: number, z: number) => ({ x, z, hit: false }) },
      offerInteraction(item: { key: string; action: () => void }) { offered.push(item); },
    };
    const transit = {
      cars, workingFunicular: null as unknown, funicularDock: new Map(),
      setFunicularDoors() {}, setFunicularPose() {}, updateFunicularDoors() {},
      funicularExit: () => ({ x: 1, z: 1, yHint: 5 }),
    };
    const duty = Object.assign(Object.create(FunicularDuty.prototype), {
      ctx, busy: () => false, last: null, shift: null, cabFace: null,
      cameraTarget: new THREE.Vector3(), passengerFigures: new Set(), passengerSeed: 1, lastRoughAge: -Infinity,
      up: line('Újezd', 'Petřín'), down: line('Petřín', 'Újezd'),
      transit,
      passengers: { remove() {} },
      placePair() {}, exchangeFigures() {}, setDoors() {}, assignLines() {},
    }) as DutyCycle;
    const up = funicularCabView('up', meshYaw);
    const board = () => {
      player.mode = 'foot';
      player.pos.set(0, 5, 0);
      duty.start('Újezd');
      expect(duty.shift).not.toBeNull();
      rig.firstPerson = true;
      duty.update(0.016);
    };

    board();
    expect(rig.yaw).toBeCloseTo(up.yaw, 6);
    rig.yaw = 0.15;
    duty.update(0.016);
    expect(rig.yaw).toBeCloseTo(0.15, 6);

    if (how === 'f') {
      offered.length = 0;
      duty.update(4);
      const end = offered.find(item => item.key === 'KeyF');
      expect(end).toBeTruthy();
      end!.action();
    } else if (how === 'chuze') {
      player.mode = 'foot';
      duty.update(0.016);
    } else {
      transit.workingFunicular = null;
      duty.update(0.016);
    }
    expect(duty.shift).toBeNull();

    rig.firstPerson = false;
    rig.yaw = 0.15;
    board();
    expect(rig.yaw).toBeCloseTo(up.yaw, 6);
  });

  it('po ukončení směny na Petříně se hráč i kamera otočí směrem z funicularExit', () => {
    const meshYaw = 1.776, exitHeading = -1.25;
    const mesh = new THREE.Object3D();
    mesh.rotation.y = meshYaw;
    mesh.position.set(0, 5, 0);
    const car = { kind: 'funicular', mesh, line: { route: { mode: 'funicular' }, variant: { stops: [{ name: 'Petřín', x: 0, z: 0 }, { name: 'Újezd', x: 10, z: 10 }] }, stopS: [0, 500], track: { length: 500, sample: () => [0, 0, meshYaw] } }, speed: 0, passengers: 0, s: 0, stoppedAt: 0, next: 1, dwell: 0 };
    const spawned: unknown[][] = [];
    const player = {
      mode: 'transit' as string, speed: 5, pos: new THREE.Vector3(0, 5, 0),
      setVisible() {}, spawn(...args: unknown[]) { spawned.push(args); this.mode = 'foot'; this.pos.set(args[0] as number, 5, args[1] as number); },
    };
    const rig = { firstPerson: false, yaw: 0.4, pitch: 0.3, followYaw: 0, height: 1.7, target: new THREE.Vector3(), setMode() {}, snap() {} };
    const ctx = {
      outdoors: true, player, rig,
      hud: { notify() {}, setMission() {}, dialog() {} },
      audio: { stopEngine() {} },
      economy: { earn() {} },
      collision: { groundAt: () => ({ y: 5, water: false }), inside: () => false, blocksExit: () => false, resolve: (x: number, z: number) => ({ x, z, hit: false }) },
    };
    const duty = Object.assign(Object.create(FunicularDuty.prototype), {
      ctx, last: null, cabFace: 'down:0', passengerFigures: new Set(),
      shift: { car, counter: car, station: 'Petřín', direction: 'down', worked: 0, credited: 0, completedLegs: 0, stops: 0, smoothEvents: [], intervalScores: [] },
      transit: { workingFunicular: car, setFunicularDoors() {}, funicularExit: () => ({ x: 1, z: 2, yHint: 5, heading: exitHeading }) },
      passengers: { remove() {} },
      setDoors() {}, assignLines() {},
    }) as DutyCycle;
    duty.end(false);
    expect(spawned).toHaveLength(1);
    expect(spawned[0][2]).toBe(exitHeading);
    expect(rig.yaw).toBe(exitHeading);
    expect(rig.pitch).toBe(0);
  });
});
