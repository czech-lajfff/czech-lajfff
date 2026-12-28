import { BoxGeometry, Group, Mesh, MeshBasicMaterial, Scene, Vector3 } from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import type { GameCtx, Interaction } from '../../src/core/ctx';
import { Interiors, type BuiltInterior } from '../../src/interiors/Interiors';
import { missionRooms } from '../../src/interiors/missionRooms';
import { retryDelay } from '../../src/world/tileRetry';
import { t } from '../../src/i18n';

type MissionRoomsModule = typeof import('../../src/interiors/missionRooms');

const flush = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };

function setup(load: () => Promise<MissionRoomsModule>, options: { deferFade?: boolean } = {}) {
  const player = {
    pos: new Vector3(1, 0, 0), heading: 0, mode: 'foot',
    avatar: { root: new Group(), snapPose() {} },
    collision: null as unknown as GameCtx['collision'],
    sync() {}, spawn: vi.fn(),
  };
  const interactions: Interaction[] = [];
  const notify = vi.fn();
  const collision = {
    resolve: vi.fn((x: number, z: number) => ({ x, z })),
    groundAt: vi.fn(() => ({ y: 0 })),
  };
  let fadeCalls = 0, fading = false, transition = Promise.resolve();
  let releaseFade: (() => void) | null = null;
  const fadeGate = options.deferFade ? new Promise<void>(resolve => { releaseFade = resolve; }) : Promise.resolve();
  const ctx = {
    time: { hours: 12, today: { y: 2026, m: 6, d: 16 }, seconds: 43200 },
    player, collision,
    rig: { target: new Vector3(), snap() {}, setMode() {}, collision: null, yaw: 0, firstPerson: false },
    hud: { notify, closeDialog() {} },
    canTravel: true, outdoors: true, scene: new Scene(), cityPos: player.pos,
    input: { uiOpen: false, pressed: () => false, isDown: () => false, axis: () => 0 },
    offerInteraction(i: Interaction) { interactions.push(i); },
    fade(cb: () => void | Promise<void>, ready?: Promise<unknown>) {
      fadeCalls++;
      fading = true;
      transition = Promise.resolve(ready).then(() => fadeGate).then(cb).finally(() => { fading = false; });
      return transition;
    },
  };
  const rooms = new Interiors(ctx as unknown as GameCtx, load);
  const actionFor = (label: string) => {
    interactions.length = 0;
    rooms.update();
    const item = interactions.find(i => i.label === label);
    if (!item) throw new Error(`Chybí interakce ${label}`);
    return item.action;
  };
  const offer = () => {
    interactions.length = 0;
    rooms.update();
    const last = interactions.at(-1);
    if (!last) throw new Error('Nabídka vchodu do místnosti mise chybí');
    return last.action;
  };
  return {
    rooms, player, collision,
    notify,
    state: () => ({ fadeCalls, fading }),
    done: () => transition,
    releaseFade: () => releaseFade?.(),
    offer,
    actionFor,
    objective: vi.fn(),
    exitAction() {
      interactions.length = 0;
      player.pos.set(0, 0, 3.74);
      rooms.update();
      const leave = interactions.find(i => i.label === t('interior.leave'));
      if (!leave) throw new Error('Interiér nemá východ');
      return leave.action;
    },
  };
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('po výpadku načtení místností nezavře hráče v zatmavení a obnoví se s rostoucí prodlevou', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('document', { hidden: false });
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  const load = vi.fn<() => Promise<MissionRoomsModule>>()
    .mockRejectedValueOnce(new Error('offline'))
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce({ missionRooms });
  const f = setup(load);
  const clear = f.rooms.setMissionDoor('ambulance', { x: 0, z: 0 }, f.objective);
  const action = f.offer();

  action();
  await flush();
  expect(load).toHaveBeenCalledTimes(1);
  expect(error).toHaveBeenCalledTimes(1);
  expect(f.notify).toHaveBeenCalledWith(t('ui.lateLoadFailed'), 'bad');
  expect(f.state()).toEqual({ fadeCalls: 0, fading: false });
  expect(f.rooms.scene).toBeNull();

  // Opakované stisknutí během prodlevy nezkouší síť znovu.
  action();
  await flush();
  expect(load).toHaveBeenCalledTimes(1);
  expect(f.notify).toHaveBeenCalledTimes(2);
  expect(f.state()).toEqual({ fadeCalls: 0, fading: false });

  const first = retryDelay(1), second = retryDelay(2);
  expect(second).toBeGreaterThan(first);
  await vi.advanceTimersByTimeAsync(first - 1);
  await flush();
  expect(load).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  await flush();
  expect(load).toHaveBeenCalledTimes(2);
  expect(error).toHaveBeenCalledTimes(2);
  expect(f.state()).toEqual({ fadeCalls: 0, fading: false });

  await vi.advanceTimersByTimeAsync(second - 1);
  await flush();
  expect(load).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(1);
  await flush();
  expect(load).toHaveBeenCalledTimes(3);
  expect(error).toHaveBeenCalledTimes(2);
  expect(f.rooms.scene).toBeNull();

  // Po obnově už akce vstoupí a v místnosti je východ ven.
  action();
  await f.done();
  await flush();
  expect(f.state()).toEqual({ fadeCalls: 1, fading: false });
  expect(f.rooms.current?.type).toBe('ambulance');
  expect(f.rooms.scene).not.toBeNull();
  const exit = f.exitAction();
  exit();
  await f.done();
  await flush();
  expect(f.rooms.scene).toBeNull();
  expect(f.player.spawn).toHaveBeenCalled();
  clear();
});

it('pomalu se načítající místnost neudrží hráče v zatmavení a po odchodu od dveří se neotevře', async () => {
  let resolve!: (module: MissionRoomsModule) => void;
  const load = vi.fn(() => new Promise<MissionRoomsModule>(res => { resolve = res; }));
  const f = setup(load);
  const clear = f.rooms.setMissionDoor('fire', { x: 0, z: 0 }, f.objective);
  const action = f.offer();

  action();
  await flush();
  expect(load).toHaveBeenCalledTimes(1);
  expect(f.state()).toEqual({ fadeCalls: 0, fading: false });
  action();
  await flush();
  expect(load).toHaveBeenCalledTimes(1);

  f.player.pos.set(5, 0, 0);
  resolve({ missionRooms });
  await flush();
  expect(f.state()).toEqual({ fadeCalls: 0, fading: false });
  expect(f.rooms.scene).toBeNull();

  f.player.pos.set(1, 0, 0);
  const retryAction = f.offer();
  retryAction();
  await f.done();
  await flush();
  expect(f.rooms.current?.type).toBe('fire');
  expect(f.rooms.scene).not.toBeNull();
  clear();
});

it('zrušení mise během stahování modulu místnost neotevře', async () => {
  let resolve!: (module: MissionRoomsModule) => void;
  const load = vi.fn(() => new Promise<MissionRoomsModule>(res => { resolve = res; }));
  const f = setup(load);
  const clear = f.rooms.setMissionDoor('ambulance', { x: 0, z: 0 }, f.objective);
  const action = f.offer();

  action();
  await flush();
  expect(load).toHaveBeenCalledTimes(1);
  clear();
  resolve({ missionRooms });
  await flush();
  await f.done();
  expect(f.state()).toEqual({ fadeCalls: 0, fading: false });
  expect(f.rooms.scene).toBeNull();
  expect(f.rooms.current).toBeNull();
  expect(f.player.spawn).not.toHaveBeenCalled();
  expect(f.objective).not.toHaveBeenCalled();
  // Zrušená mise už dveře nenabízí.
  expect(() => f.offer()).toThrow();
});

it('zrušení mise během zatmávání místnost neotevře a zatmavení ukončí', async () => {
  const load = vi.fn<() => Promise<MissionRoomsModule>>().mockResolvedValue({ missionRooms });
  const f = setup(load, { deferFade: true });
  const clear = f.rooms.setMissionDoor('fire', { x: 0, z: 0 }, f.objective);
  const action = f.offer();

  action();
  await flush();
  expect(load).toHaveBeenCalledTimes(1);
  expect(f.state()).toEqual({ fadeCalls: 1, fading: true });

  clear();
  f.releaseFade();
  await f.done();
  await flush();
  expect(f.state()).toEqual({ fadeCalls: 1, fading: false });
  expect(f.rooms.scene).toBeNull();
  expect(f.rooms.current).toBeNull();
  expect(f.player.spawn).not.toHaveBeenCalled();
  expect(f.objective).not.toHaveBeenCalled();
});

it('zahozená místnost uvolní materiály i geometrii právě jednou', async () => {
  const scene = new Scene();
  const geometry = new BoxGeometry(1, 1, 1);
  const material = new MeshBasicMaterial();
  // Dva meshe sdílejí zdroj: průchod scény ho musí uvolnit jen jednou.
  scene.add(new Mesh(geometry, material), new Mesh(geometry, material));
  const sharedGeometry = new BoxGeometry(1, 1, 1);
  const sharedMaterial = new MeshBasicMaterial();
  sharedGeometry.userData.shared = true;
  sharedMaterial.userData.shared = true;
  scene.add(new Mesh(sharedGeometry, sharedMaterial));
  const disposeGeometry = vi.spyOn(geometry, 'dispose');
  const disposeMaterial = vi.spyOn(material, 'dispose');
  const keepGeometry = vi.spyOn(sharedGeometry, 'dispose');
  const keepMaterial = vi.spyOn(sharedMaterial, 'dispose');
  const built: BuiltInterior = {
    scene, collision: {} as BuiltInterior['collision'], spots: [], spawn: { x: 0, z: 0 },
  };
  const load = vi.fn<() => Promise<MissionRoomsModule>>().mockResolvedValue({ missionRooms: () => built });
  const f = setup(load, { deferFade: true });
  const clear = f.rooms.setMissionDoor('fire', { x: 0, z: 0 }, f.objective);
  const action = f.offer();

  action();
  await flush();
  expect(f.state()).toEqual({ fadeCalls: 1, fading: true });
  clear();
  f.releaseFade();
  await f.done();
  await flush();

  expect(f.rooms.scene).toBeNull();
  expect(f.rooms.current).toBeNull();
  expect(disposeGeometry).toHaveBeenCalledTimes(1);
  expect(disposeMaterial).toHaveBeenCalledTimes(1);
  expect(keepGeometry).not.toHaveBeenCalled();
  expect(keepMaterial).not.toHaveBeenCalled();
});

it('zrušení mise po otevření místnosti zneplatní cíl, ale nechá východ ven', async () => {
  vi.stubGlobal('document', { hidden: false });
  const load = vi.fn<() => Promise<MissionRoomsModule>>().mockResolvedValue({ missionRooms });
  const f = setup(load);
  const clear = f.rooms.setMissionDoor('fire', { x: 0, z: 0 }, f.objective);
  const action = f.offer();

  action();
  await flush();
  await f.done();
  await flush();
  expect(f.rooms.scene).not.toBeNull();
  expect(f.rooms.current?.type).toBe('fire');

  clear();
  f.player.pos.set(3.9, 0, -2.25);
  f.actionFor(t('missionRoom.search'))();
  expect(f.objective).not.toHaveBeenCalled();

  const exit = f.exitAction();
  exit();
  await f.done();
  await flush();
  expect(f.rooms.scene).toBeNull();
  expect(f.rooms.current).toBeNull();
  expect(f.player.spawn).toHaveBeenCalled();
});
