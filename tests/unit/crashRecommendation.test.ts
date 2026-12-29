import { expect, it, vi } from 'vitest';
import { Game } from '../../src/core/Game';
import { applyPreset, defaultSettings } from '../../src/settings/Settings';
import { nextStart, NO_FALLS } from '../../src/settings/startGuard';
import { showCrash } from '../../src/ui/CrashScreen';

vi.mock('../../src/ui/CrashScreen', () => ({ showCrash: vi.fn() }));

it('tlačítko po ztrátě Ultra při načítání slíbí stejnou úroveň jako příští start', () => {
  const settings = applyPreset(defaultSettings(), 'ultra');
  const failure = { level: 'ultra', state: 'failed' } as const;
  const game = Object.assign(Object.create(Game.prototype), {
    settings, defaultQuality: 'ultra', recommendedQuality: 'medium',
    gpuLoss: { mayLower: true }, startGuard: { stop() {}, previousFailure: () => failure },
    reveal() {}, makeReport: () => ({}), telemetry: { frames: { stats() {} } },
    renderer: { setAnimationLoop() {} }, input: { unlock() {} },
    audio: { stopEngine() {}, stopSirens() {}, stopIncidentSounds() {} },
  });
  game.crash('gpu');
  expect(vi.mocked(showCrash).mock.calls[0][4]).toBe(nextStart(settings, failure, NO_FALLS, 'medium', 1).lowering!.to);
});
