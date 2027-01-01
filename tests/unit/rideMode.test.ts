import { afterEach, expect, it, vi } from 'vitest';
import { Game } from '../../src/core/Game';
import { ensureLanguage, setLanguage, t } from '../../src/i18n';
import { RideMode } from '../../src/modes/rideMode';
import { RIDE_CHOICES } from '../../src/modes/rideChoices';
import { HUD } from '../../src/ui/HUD';
import { NoticeQueue } from '../../src/ui/noticeQueue';
import { NoticeLog } from '../../src/ui/phoneHome';
import { VehicleManager } from '../../src/vehicles/Vehicles';

const travel = vi.hoisted(() => ({ done: (_ready: boolean) => {} }));
vi.mock('../../src/world/waitForTravel', () => ({ waitForTravel: () => new Promise<boolean>(resolve => { travel.done = resolve; }) }));

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  setLanguage('cs');
});

it.each(['snímek', 'skrytí karty', 'hlavní nabídka', 'pád grafiky', 'vypršení čekání'] as const)(
  'letadlo s omezeným pohybem uvolní výběr po události %s', async event => {
    vi.useFakeTimers();
    const g = fakeGame();
    const target = new EventTarget();
    Object.assign(target, { hidden: false });
    vi.stubGlobal('document', target);
    vi.stubGlobal('window', {
      matchMedia: () => ({ matches: true }),
      setTimeout: globalThis.setTimeout,
      clearTimeout: globalThis.clearTimeout,
    });
    const picker = {
      isOpen: true,
      close: vi.fn(() => { picker.isOpen = false; }),
      open: vi.fn(() => { picker.isOpen = true; }),
      lock: vi.fn(),
    };
    const mode = Object.assign(Object.create(RideMode.prototype), {
      g, picker, vehicle: async () => true, keepClear: vi.fn(),
    });
    const pending = mode.choose(RIDE_CHOICES.find(choice => choice.id === 'plane'));
    await Promise.resolve();
    expect(picker.lock).toHaveBeenLastCalledWith(true);
    expect(g.hud.notify).not.toHaveBeenCalled();
    expect(picker.close).not.toHaveBeenCalled();

    switch (event) {
      case 'snímek': mode.afterCityDraw(); break;
      case 'skrytí karty':
        Object.assign(target, { hidden: true });
        target.dispatchEvent(new Event('visibilitychange'));
        break;
      case 'hlavní nabídka': mode.suspend(); break;
      case 'pád grafiky': {
        const stopped = new Error('test ukončení vykreslování');
        const game = Object.assign(Object.create(Game.prototype), {
          rideMode: mode, reveal: vi.fn(),
          telemetry: { frames: { stats: () => ({}) } },
          renderer: { setAnimationLoop: () => { throw stopped; } },
        });
        expect(() => game.crash('gpu')).toThrow(stopped);
        break;
      }
      case 'vypršení čekání': await vi.advanceTimersByTimeAsync(2000); break;
    }

    await pending;
    expect(picker.lock).toHaveBeenLastCalledWith(false);
    expect(vi.getTimerCount()).toBe(0);
    expect(g.hud.notify).toHaveBeenCalledTimes(event === 'snímek' ? 1 : 0);
    expect(picker.isOpen).toBe(event === 'skrytí karty' || event === 'vypršení čekání');
    if (picker.isOpen) {
      expect(picker.open).toHaveBeenCalledWith(true);
      expect(picker.open.mock.invocationCallOrder[0]).toBeGreaterThan(picker.lock.mock.invocationCallOrder.at(-1)!);
    }
  },
);

/** Skutečný `Game.fade` a `canTravel`; svět nahrazují jen dvojníci, kteří mimo `canTravel` nic nepustí. */
function fakeGame() {
  vi.stubGlobal('document', { getElementById: () => ({ classList: { add() {}, remove() {} } }) });
  vi.stubGlobal('window', { matchMedia: () => ({ matches: true }) });
  const canTravel = Object.getOwnPropertyDescriptor(Game.prototype, 'canTravel')!.get!;
  const canSwap = Object.getOwnPropertyDescriptor(Game.prototype, 'canSwapRide')!.get!;
  const g = {
    fading: false, gameMode: 'ride', outdoors: true,
    // jako ve hře: ve vozidle hráč není pěší
    get outdoorsOnFoot() { return !this.vehicles.current; }, arrivalUntil: 0, sky: { night: 0 },
    missions: { interrupt() {} }, sport: { cancel() {} }, ballSports: { stop() {} },
    player: { heading: 0, spawn: vi.fn() },
    fade: Game.prototype.fade,
    vehicles: {
      current: null as unknown,
      rideSpot: () => ({ x: 1, z: 2, h: 0, y: 0 }),
      summonGodVehicle: (kind: string) => (canSwap.call(g) ? { kind } : null),
      enter(v: unknown) { this.current = v; },
      discardCurrent: vi.fn(), dropSummoned: vi.fn(),
    },
    skateboard: { mount: () => canTravel.call(g) as boolean, stop: vi.fn() },
    input: { touchMode: false, bindings: {} },
    hud: { notify: vi.fn(), dismissNotice: vi.fn() },
  };
  return g;
}

it.each(['hatchback', 'ebike', 'kayak', 'skateboard', 'scooter'])('výběr %s uspěje přes skutečný průběh zatmívačky', async id => {
  const picker = { close: vi.fn(), message: vi.fn(), lock: vi.fn(), open: vi.fn(), isOpen: true };
  await (RideMode.prototype as unknown as { choose(choice: unknown): Promise<void> })
    .choose.call(Object.assign(Object.create(RideMode.prototype), { g: fakeGame(), picker, busy: false }), RIDE_CHOICES.find(c => c.id === id));
  expect(picker.message).not.toHaveBeenCalled();
  expect(picker.close).toHaveBeenCalledOnce();
});

it('prkno nestaví na místo, které se mezitím obsadilo', async () => {
  const g = fakeGame(), picker = { close: vi.fn(), message: vi.fn(), lock: vi.fn(), open: vi.fn(), isOpen: true };
  let free = 1;
  g.vehicles.rideSpot = () => ({ x: free, z: 0, h: 0, y: 0 });
  // kdyby mezi výběrem místa a přesunem běžela zatmívačka, herní smyčka stihne místo obsadit
  g.fade = async function (this: unknown, cb: () => void) { free = 2; return Game.prototype.fade.call(this as Game, cb); } as typeof g.fade;
  let spawnedWhileFree = false;
  g.player.spawn.mockImplementation((x: number) => { spawnedWhileFree = x === free; });
  await (RideMode.prototype as unknown as { choose(choice: unknown): Promise<void> })
    .choose.call(Object.assign(Object.create(RideMode.prototype), { g, picker, busy: false }), RIDE_CHOICES.find(c => c.id === 'skateboard'));
  expect(spawnedWhileFree).toBe(true);
});

it('neúspěšná výměna nechá hráče v dosavadním prostředku', async () => {
  const g = fakeGame(), picker = { close: vi.fn(), message: vi.fn(), lock: vi.fn(), open: vi.fn(), isOpen: true }, old = { kind: 'car' };
  g.vehicles.current = old;
  g.vehicles.summonGodVehicle = () => null;
  Object.assign(g, { world: { pinFocus: () => vi.fn() } });
  const pending = (RideMode.prototype as unknown as { choose(choice: unknown): Promise<void> })
    .choose.call(Object.assign(Object.create(RideMode.prototype), { g, picker, busy: false }), RIDE_CHOICES.find(c => c.id === 'sedan'));
  travel.done(true);
  await pending;
  expect(g.vehicles.discardCurrent).not.toHaveBeenCalled();
  expect(g.vehicles.current).toBe(old);
  expect(picker.message).toHaveBeenLastCalledWith(t('ride.failed'));
});

it('první nasednutí i výměna se skutečnou evidencí vozidel: nový vůz zůstane, starý zmizí', async () => {
  const g = fakeGame(), picker = { close: vi.fn(), message: vi.fn(), lock: vi.fn(), open: vi.fn(), isOpen: true };
  type Car = { kind: string; godSummoned: boolean; occupied: boolean; dispose(): void; model: { root: object } };
  const make = (kind: string): Car => ({ kind, godSummoned: true, occupied: false, dispose: vi.fn(), model: { root: {} } });
  const manager = Object.assign(Object.create(VehicleManager.prototype), {
    ctx: { gameMode: 'ride' }, vehicles: [] as Car[], current: null as Car | null, group: { remove() {} }, version: 0,
  });
  Object.assign(manager, {
    summonGodVehicle: (kind: string) => { const v = make(kind); manager.vehicles.push(v); return v; },
    // jako skutečný `enter`: vůz mimo evidenci odmítne
    enter: (v: Car) => { if (manager.vehicles.includes(v)) { manager.current = v; v.occupied = true; } },
    // výstup bez světa; úklid a mazání jsou skutečné metody
    discardCurrent() { const v = manager.current as Car | null; if (!v) return; manager.current = null; v.occupied = false; manager.removeVehicle(v); },
  });
  Object.assign(g, { vehicles: manager });
  const mode = Object.assign(Object.create(RideMode.prototype), { g, picker, busy: false });
  const choose = (id: string) => (RideMode.prototype as unknown as { choose(choice: unknown): Promise<void> })
    .choose.call(mode, RIDE_CHOICES.find(c => c.id === id));
  await choose('sedan');
  const first = manager.current;
  expect(manager.vehicles).toEqual([first]);
  await choose('kayak');
  expect(manager.current).not.toBe(first);
  expect(manager.vehicles).toEqual([manager.current]);
  expect(picker.message).not.toHaveBeenCalled();
});

it.each([[false, 'přistoupí k plavidlu'], [true, 'pod nabídkou nic nezmění']])('opožděné přístaviště (nabídka %s): %s', async atTitle => {
  const g = fakeGame(), old = { kind: 'car' };
  const picker = { close: vi.fn(), message: vi.fn(), lock: vi.fn(), open: vi.fn(), isOpen: false };
  picker.open.mockImplementation(() => { picker.isOpen = true; });
  g.vehicles.current = old;
  let near = false;
  g.vehicles.summonGodVehicle = ((kind: string, _b?: unknown, _p?: unknown, at?: unknown) => { near = !!at; return at ? { kind } : null; }) as typeof g.vehicles.summonGodVehicle;
  Object.assign(g, { world: { pinFocus: () => vi.fn() } });
  const done = (RideMode.prototype as unknown as { choose(choice: unknown): Promise<void> })
    .choose.call(Object.assign(Object.create(RideMode.prototype), { g, picker, busy: false }), RIDE_CHOICES.find(c => c.id === 'kayak'));
  // čeká se: výběr je otevřený a zamčený, dosavadní vůz zůstává
  expect(picker.isOpen).toBe(true);
  expect(picker.lock).toHaveBeenLastCalledWith(true);
  expect(g.vehicles.current).toBe(old);
  Object.assign(g, { atTitle });
  travel.done(true);
  await done;
  expect(picker.lock).toHaveBeenLastCalledWith(false);
  expect(near).toBe(!atTitle);
  expect(g.vehicles.discardCurrent).toHaveBeenCalledTimes(atTitle ? 0 : 1);
});

it.each(['sedan', 'ebike', 'skateboard'])('%s bez ulice v okolí (letiště) se vymění na náměstí', async id => {
  const g = fakeGame(), picker = { close: vi.fn(), message: vi.fn(), lock: vi.fn(), open: vi.fn(), isOpen: true };
  const plane = { kind: 'plane' };
  g.vehicles.current = plane;
  let at: unknown;
  g.vehicles.summonGodVehicle = ((kind: string, _b?: unknown, _p?: unknown, near?: unknown) => { at = near; return near ? { kind } : null; }) as typeof g.vehicles.summonGodVehicle;
  g.vehicles.rideSpot = ((_s?: unknown, _sh?: unknown, _a?: unknown, near?: unknown) => { at = near; return near ? { x: 1, z: 2, h: 0, y: 0 } : null; }) as unknown as typeof g.vehicles.rideSpot;
  g.vehicles.discardCurrent.mockImplementation(() => { g.vehicles.current = null; });
  Object.assign(g, { world: { pinFocus: () => vi.fn() } });
  const pending = (RideMode.prototype as unknown as { choose(choice: unknown): Promise<void> })
    .choose.call(Object.assign(Object.create(RideMode.prototype), { g, picker, busy: false }), RIDE_CHOICES.find(c => c.id === id));
  expect(g.vehicles.current).toBe(plane);
  travel.done(true);
  await pending;
  expect(at).toEqual({ x: 0, z: 0 });
  expect(picker.close).toHaveBeenCalledOnce();
});

it('odložení do nabídky zavře výběr a po návratu ho nabídne znovu', () => {
  const g = fakeGame(), picker = { isOpen: true, close: vi.fn(() => { picker.isOpen = false; }), open: vi.fn(() => { picker.isOpen = true; }) };
  Object.assign(g.input, { uiOpen: false, pressed: () => false });
  const mode = Object.assign(Object.create(RideMode.prototype), { g, picker, busy: false, chosen: RIDE_CHOICES[0], clearAt: null, reoffer: false, bar: { show: vi.fn() } }) as RideMode;
  mode.suspend();
  expect(picker.close).toHaveBeenCalledOnce();
  Object.assign(g.input, { uiOpen: true });
  mode.update();
  expect(picker.open).not.toHaveBeenCalled();
  Object.assign(g.input, { uiOpen: false });
  mode.update();
  expect(picker.open).toHaveBeenCalledWith(true);
});

it.each(['cs', 'en'] as const)('při rychlé výměně zůstane jen nápověda aktuálního prostředku (%s)', async lang => {
  await ensureLanguage(lang);
  setLanguage(lang);
  const g = fakeGame();
  g.input.touchMode = true;
  const queue = new NoticeQueue();
  vi.stubGlobal('document', { body: { classList: { contains: () => true } } });
  vi.stubGlobal('window', { matchMedia: () => ({ matches: false }), setInterval: vi.fn(() => 0) });
  const hud = Object.assign(Object.create(HUD.prototype), {
    notices: new NoticeLog(), clock: { textContent: '' }, noticeQueue: queue,
    shownNotices: new Map<string, { el: { isConnected: boolean }; until: number }>(),
    phone: { matches: true }, notifyBox: { append: vi.fn(), hasAttribute: () => false },
    noticeReadingUntil: new WeakMap(), touchNotices: { update() {} },
    noticeElement: () => ({ isConnected: true, remove() { this.isConnected = false; } }),
  });
  const picker = { isOpen: false, close: vi.fn(), lock: vi.fn() };
  const vehicle = vi.fn(async () => true);
  const mode = Object.assign(Object.create(RideMode.prototype), {
    g: { ...g, hud }, picker, vehicle, keepClear: vi.fn(),
  });
  const choose = (id: string) => mode.choose(RIDE_CHOICES.find(choice => choice.id === id));
  const shown = () => [...hud.shownNotices.keys()];
  const car = t('ride.help.car.touch'), plane = t('ride.help.plane.touch'), boat = t('ride.help.boat.touch');
  hud.notify('Jiná zpráva');
  await choose('hatchback');
  expect(shown()).toEqual(['Jiná zpráva']);
  expect(queue.size).toBe(1);
  await choose('plane');
  expect(queue.size).toBe(1);
  hud.dismissNotice('Jiná zpráva');
  expect(shown()).toEqual([plane]);
  await choose('hatchback');
  expect(shown()).toEqual([car]);
  let arrived = (_result: boolean) => {};
  vehicle.mockImplementationOnce(() => new Promise(resolve => { arrived = resolve; }));
  const swapping = choose('boat');
  expect(shown()).toEqual([]);
  await choose('plane');
  expect(vehicle).toHaveBeenCalledTimes(4);
  arrived(true);
  await swapping;
  expect(shown()).toEqual([boat]);
  await choose('plane');
  expect(shown()).toEqual([plane]);
  mode.suspend();
  expect(shown()).toEqual([]);
  expect(queue.size).toBe(0);
});
