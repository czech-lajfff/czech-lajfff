import { afterEach, expect, it, vi } from 'vitest';
import { Game } from '../../src/core/Game';
import { AutoQuality } from '../../src/core/autoQuality';
import { readAutoMemory, writeAutoMemory } from '../../src/core/autoMemory';
import { QUALITY_PRESETS } from '../../src/settings/Settings';

afterEach(() => { vi.unstubAllGlobals(); });

it('změna měřítka monitoru bez změny rozměrů přenastaví plátno a probudí Auto jednou', () => {
  vi.stubGlobal('window', { devicePixelRatio: 1.5 });
  const setPixelRatio = vi.fn(), wake = vi.fn();
  const game = Object.assign(Object.create(Game.prototype), {
    deviceRatio: 1, settings: { autoQuality: false, pixelRatio: 2 },
    renderer: { setPixelRatio }, resolution: { scale: 1 }, autoQuality: { wake },
  }) as Game;
  game['syncDeviceRatio']();
  game['syncDeviceRatio']();
  expect(setPixelRatio).toHaveBeenCalledExactlyOnceWith(1.5);
  expect(wake).toHaveBeenCalledTimes(1);
});

it.each([false, true])('s rezervou vrátí uložené stupně i plný základ (economy = %s)', (economy) => {
  const data = new Map<string, string>();
  const localStorage = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v); } };
  vi.stubGlobal('window', { localStorage });
  writeAutoMemory(localStorage, { machine: 'm', taken: [0, 1], economy, good: 0 });
  for (let run = 1; run <= 4; run++) {
    const memory = readAutoMemory(localStorage, 'm');
    const q = new AutoQuality();
    q.restore(memory.taken);
    const game = Object.assign(Object.create(Game.prototype), {
      settings: { ...QUALITY_PRESETS.ultra, autoQuality: true },
      autoLight: memory.economy, autoCounted: false, autoQuality: q, autoMemory: memory,
    }) as Game;
    expect(game.autoEconomy).toBe(economy && run <= 3);
    const base = game['autoBase'];
    for (let i = 0; i < 120 * 60; i++) game['rememberAuto'](q.add(16.7, 8, base));
    expect(q.level).toBe(0);
    expect(readAutoMemory(localStorage, 'm')).toEqual({
      machine: 'm', taken: [], economy: economy && run < 3, good: economy && run < 3 ? run : 0,
    });
  }
});

it('ubere při 40 ms i při pravidelném otevření velké mapy', () => {
  const q = new AutoQuality();
  const game = Object.assign(Object.create(Game.prototype), {
    covered: true, lastFrameAt: 1, framePeriod: 40, autoQuality: q,
    syncDeviceRatio() {}, resolution: { hold() {} }, syncTouch() {},
    loretaBells: {}, floodScenario: {}, god: { frame: () => true },
    reveal() {}, peds: { chat: { hide() {} } },
    interiors: {}, metro: {}, player: { pos: { x: 0, z: 0 } }, landmarks: { placeNear() {} },
    input: { pressed: () => false, endFrame() {} },
  }) as Game;
  for (let cycle = 0; cycle < 4; cycle++) {
    for (let i = 0; i < 45; i++) q.add(40, 8, QUALITY_PRESETS.ultra);
    game['frame'](1800 * (cycle + 1), 0.04);
  }
  expect(q.level).toBeGreaterThan(0);
});
