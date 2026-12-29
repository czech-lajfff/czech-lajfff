import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { Interiors } from '../../src/interiors/Interiors';

type Builder = () => unknown;

function setup() {
  const city = {
    groundAt: () => ({ y: 0, water: false, bridge: false, level: 0 }), inside: () => false,
    resolve: (x: number, z: number) => ({ x, z, hit: false }), blocksExit: () => false, freeSpot: () => null,
  };
  const spawn = vi.fn(), notify = vi.fn(), leaveUltra = vi.fn(), onChange = vi.fn();
  const player = {
    collision: city as unknown, mode: 'foot', heading: 0, pos: new THREE.Vector3(), sync() {}, spawn,
    avatar: { root: new THREE.Object3D(), setBoxingGloves() {}, setBoxingHeadguard() {}, animate() {}, snapPose() {} },
  };
  const rig = { collision: city as unknown, yaw: 0, pitch: 0, firstPerson: false, target: new THREE.Vector3(), setMode() {}, snap() {} };
  const ctx = {
    player, rig, scene: new THREE.Scene(), collision: city, world: { tiles: new Map(), tilesNear: () => [] },
    time: { hours: 12 }, hud: { notify },
    fade: async (cb: () => unknown, ready?: Promise<unknown>) => { await ready?.catch(() => {}); await cb(); },
  };
  const rooms = Object.assign(Object.create(Interiors.prototype), {
    ctx, scene: null, spots: [], current: null, savedCollision: null, exitPos: { x: 1, z: 2, heading: 0 },
    performance: { active: false, clear() {} }, ultraRooms: { prepare: async () => {}, leave: leaveUltra },
    crowd: null, cityView: null, boxingActors: null, bout: null, onChange,
  }) as Interiors & Record<string, unknown>;
  const enter = (name: string, builder: Builder) => (rooms as unknown as {
    enterWithBuilder(type: string, name: string, x: number, z: number, seed: number, footprint: undefined, builder: Builder): void;
  }).enterWithBuilder(name, name, 1, 2, 1, undefined, builder);
  return { city, player, rig, rooms, enter, spawn, notify, leaveUltra, onChange };
}

const room = () => {
  const collision = {}, dispose = vi.fn();
  const built = { scene: new THREE.Scene(), collision, spots: [], spawn: { x: 0, z: 0 }, dispose };
  return { collision, dispose, built, builder: vi.fn(() => built) };
};
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('vstup do interiéru a odchod z něj', () => {
  it('uvnitř odmítne další vstup dřív, než ho začne stavět', async () => {
    const { city, player, rooms, enter, leaveUltra, onChange } = setup();
    const a = room(), b = room();
    enter('a', a.builder);
    await settle();
    enter('b', b.builder);
    await settle();
    expect(b.builder).not.toHaveBeenCalled();
    expect(rooms.scene).toBe(a.built.scene);
    expect(a.dispose).not.toHaveBeenCalled();
    expect(leaveUltra).not.toHaveBeenCalled();
    expect(player.collision).toBe(a.collision);
    expect(onChange).toHaveBeenCalledOnce();
    await rooms.exit();
    expect(player.collision).toBe(city);
    expect(a.dispose).toHaveBeenCalledOnce();
  });

  it('během přípravy odmítne druhý vstup a po odchodu pustí další', async () => {
    const { rooms, enter } = setup();
    const a = room(), b = room();
    let finish!: (built: unknown) => void;
    enter('a', () => new Promise((resolve) => { finish = resolve; }));
    enter('b', b.builder);
    await settle();
    expect(b.builder).not.toHaveBeenCalled();
    finish(a.built);
    await settle();
    expect(rooms.scene).toBe(a.built.scene);
    await rooms.exit();
    enter('b', b.builder);
    await settle();
    expect(rooms.scene).toBe(b.built.scene);
  });

  it('po nepovedené přípravě jde vstoupit znovu', async () => {
    const { rooms, enter, notify } = setup();
    enter('a', () => { throw new Error('modul'); });
    await settle();
    expect(notify).toHaveBeenCalledOnce();
    const b = room();
    enter('b', b.builder);
    await settle();
    expect(rooms.scene).toBe(b.built.scene);
  });

  it('odchod mimo interiér ani druhý odchod nepřepíše kolizi města a hráče nepřesune', async () => {
    const { city, player, rig, rooms, enter, spawn, onChange } = setup();
    await rooms.exit();
    expect(player.collision).toBe(city);
    expect(rig.collision).toBe(city);
    expect(spawn).not.toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();
    enter('a', room().builder);
    await settle();
    const first = rooms.exit();
    const second = rooms.exit();
    expect(second).toBe(first);
    await Promise.all([first, second]);
    await rooms.exit();
    expect(player.collision).toBe(city);
    expect(rig.collision).toBe(city);
    expect(spawn).toHaveBeenCalledOnce();
  });

  it('odchod zahodí rozdané údery i doznívající sérii', async () => {
    const { rooms, enter } = setup();
    enter('a', room().builder);
    await settle();
    Object.assign(rooms, { pendingPlayerHit: {}, pendingOpponentHit: {}, pendingTrainingHit: {}, trainingFinishAt: 500 });
    await rooms.exit();
    expect(rooms).toMatchObject({ pendingPlayerHit: null, pendingOpponentHit: null, pendingTrainingHit: null, trainingFinishAt: 0 });
  });

  it('nákup divadla neúčtuje a nespustí představení, když hráč během zatmívání odejde', async () => {
    let runFade!: () => unknown;
    let items: { label: string; action: () => void }[] = [];
    const canSpend = vi.fn(() => true);
    const spend = vi.fn(() => true);
    const coin = vi.fn();
    const start = vi.fn();
    const ctx = {
      gameMode: 'sports',
      player: { mode: 'foot', stamina: 1 },
      time: { hours: 18, seconds: 18 * 3600, abs: 18 * 3600, today: { y: 2026, m: 12, d: 20, wd: 0 } },
      economy: { canSpend, spend },
      audio: { coin },
      hud: { notify: vi.fn(), dialog: (_t: string, _b: string, opts: typeof items) => { items = opts; } },
      fade: (cb: () => unknown) => { runFade = cb; return Promise.resolve(); },
    };
    const rooms = Object.assign(Object.create(Interiors.prototype), {
      ctx, windowLights: new WeakMap(), performance: { active: false, start }, scene: null,
    }) as Interiors;
    const built = (rooms as unknown as {
      build(type: string, name: string, seed: number): { scene: THREE.Scene; spots: { x: number; z: number; action: () => void }[] };
    }).build('theatre', 'Divadlo', 1);
    rooms.scene = built.scene;
    expect(built.spots).toHaveLength(2);
    built.spots[1].action();
    expect(items.length).toBeGreaterThan(0);
    items[0].action();
    expect(canSpend).toHaveBeenCalledOnce();
    expect(spend).not.toHaveBeenCalled();
    expect(coin).not.toHaveBeenCalled();
    rooms.scene = null;
    await runFade();
    expect(spend).not.toHaveBeenCalled();
    expect(coin).not.toHaveBeenCalled();
    expect(start).not.toHaveBeenCalled();
  });
});
