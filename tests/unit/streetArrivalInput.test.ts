import { afterEach, expect, it, vi } from 'vitest';
import { Game } from '../../src/core/Game';
import { Input } from '../../src/core/Input';
import type { Interaction } from '../../src/core/ctx';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function arrival() {
  const win = new EventTarget();
  vi.stubGlobal('window', win);
  vi.stubGlobal('document', Object.assign(new EventTarget(), { querySelectorAll: () => [], querySelector: () => null }));
  const input = new Input(new EventTarget() as HTMLElement);
  const old = vi.fn();
  const game = {
    input, peds: { chat: { hide() {} } }, syncTouch() {}, loretaBells: {}, floodScenario: {},
    started: true, paused: false, touchContext: Game.prototype['touchContext'],
    god: { frame: () => false }, vehicles: { setGuestView() {} }, photoMode: {},
    outdoors: true, player: { mode: 'foot', pos: { x: 150, z: 0 } }, streetX: 0, streetZ: 0, arrivalUntil: 0,
    city: { pedestrianWeather() {} }, world: { has: () => true, travelReady: () => false, update() {} },
    landmarks: { placeNear() {} },
    preparingStreet: Game.prototype['preparingStreet'], simTime: 7, simWaits: [],
    offers: [{ key: 'KeyF', label: 'Původní místo', dist: 0, action: old }] as Interaction[],
    offerKeys: { e: false, f: true }, offerButtons: { e: '', f: '' }, cellExercise: {}, autoWatch: {},
    sledding: {}, missions: {}, photo: {}, winterPark: {}, inspector: { note: 'test' }, hud: { setPrompt() {} },
    lastFrameAt: 0, handleGlobalKeys: vi.fn(),
  };
  const ctx = game as unknown as Game;
  const clock = vi.spyOn(performance, 'now');
  const frame = (now: number) => {
    clock.mockReturnValue(now);
    game.lastFrameAt = 0; // bez telemetrie
    Game.prototype['frame'].call(ctx, now, 0.05);
  };
  const key = (type: 'keydown' | 'keyup', code: string) => win.dispatchEvent(Object.assign(new Event(type), { code }));
  // Ostatní části simulace tu nepotřebujeme. Zastavíme se u prvního čtení kláves.
  const resume = () => {
    game.handleGlobalKeys.mockImplementation(() => { throw new Error('běžný snímek'); });
    expect(() => frame(1900)).toThrow('běžný snímek');
    expect(game.simTime).toBeCloseTo(7.05);
  };
  return { input, game, old, frame, key, resume, resolve: () => Game.prototype['resolveInteractions'].call(ctx) };
}

it.each([['KeyF', true], ['KeyE', false], ['KeyE', true]] as const)('po přípravě ulice použije %s (dotyk: %s) právě jednou a jen pro aktuální nabídku', (code, touch) => {
  const { input, game, old, frame, key, resume, resolve } = arrival();
  frame(100);
  if (touch) { input.touchMode = true; input.press(code); }
  else { key('keydown', code); key('keyup', code); }
  frame(300);
  frame(1899);
  expect(game.simTime).toBe(7);
  expect(game.arrivalUntil).toBe(1900);
  expect(game.offerKeys[code === 'KeyE' ? 'e' : 'f']).toBe(false);
  resume();
  const action = vi.fn();
  game.offers = [{ key: code, label: 'V cíli', dist: 0, action }];
  resolve();
  input.endFrame();
  resolve();
  expect(action).toHaveBeenCalledTimes(1);
  expect(old).not.toHaveBeenCalled();
});

it('bez nabídky v cíli stisk propadne na konci prvního běžného snímku', () => {
  const { input, game, old, frame, resume, resolve } = arrival();
  input.press('KeyF');
  frame(100);
  resume();
  expect(input.pressed('KeyF')).toBe(true);
  const [expired] = game.offers;
  game.offers = [];
  resolve();
  input.endFrame();
  game.offers = [expired];
  resolve();
  expect(old).not.toHaveBeenCalled();
});

it('zachová zkratky a držení, nikoli uvolněný pohyb ani posun kamery včetně posledního intervalu', () => {
  const { input, frame, key, resume } = arrival();
  frame(100);
  for (const code of ['KeyW', 'KeyA', 'KeyM', 'KeyP', 'Escape']) key('keydown', code);
  input.setVirtual('KeyS', 0.8);
  input.look(74, -18);
  input.zoom(2);
  frame(500);
  key('keyup', 'KeyA');
  input.setVirtual('KeyS', 0);
  input.look(12, 14);
  input.zoom(1);
  resume();
  expect([input.mouseDX, input.mouseDY, input.wheel]).toEqual([0, 0, 0]);
  for (const code of ['KeyM', 'KeyP', 'Escape']) expect(input.pressed(code)).toBe(true);
  expect(input.isDown('KeyA')).toBe(false);
  expect(input.isDown('KeyS')).toBe(false);
  input.endFrame();
  expect(input.isDown('KeyW')).toBe(true);
  for (const code of ['KeyM', 'KeyP', 'Escape']) expect(input.pressed(code)).toBe(false);
});

it('po výstupu z metra přepne pěší dotyk až s vykreslenou ulicí a respektuje pauzu', () => {
  const game = {
    autoScene: 'metro',
    touchContext: vi.fn(() => 'foot'),
    touch: { update: vi.fn() },
    player: {},
    input: {},
    offerKeys: {},
    offerButtons: {},
    basketball: {},
    airport: { balloon: {} },
    metro: { scene: null },
    transitSys: {},
    taxi: {},
    photo: {},
    bmx: {},
    maps: {},
    canSwitchView: () => false,
  };
  const sync = () => Game.prototype['syncTouch'].call(game as unknown as Game);
  sync();
  expect(game.touch.update).toHaveBeenLastCalledWith(expect.objectContaining({ ctx: 'hidden' }));
  game.touchContext.mockReturnValue('ui');
  sync();
  expect(game.touch.update).toHaveBeenLastCalledWith(expect.objectContaining({ ctx: 'ui' }));
  game.touchContext.mockReturnValue('hidden');
  sync();
  expect(game.touch.update).toHaveBeenLastCalledWith(expect.objectContaining({ ctx: 'hidden' }));
  game.autoScene = 'city';
  game.touchContext.mockReturnValue('foot');
  sync();
  expect(game.touch.update).toHaveBeenLastCalledWith(expect.objectContaining({ ctx: 'foot' }));
});
