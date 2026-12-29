import { expect, it, vi } from 'vitest';
import { Game } from '../../src/core/Game';
import { captureGpuLoss } from '../../src/core/diagnostics';

it('po zjištění ztráty ve snímku doplní pozdější zprávu ovladače jen jednou', () => {
  const game = Object.create(Game.prototype) as Game;
  const gpuLoss = captureGpuLoss({
    started: false, interior: false, flight: false, loadingStep: 'Mapa', hidden: false,
    width: 800, height: 600, pixelRatio: 1, scale: 1, fallback: false, titleFrames: 0, lastFrameAt: 50,
  }, new Event('webglcontextlost'), null, 100);
  const refresh = vi.fn(), fail = vi.fn();
  Object.assign(game, { crashed: true, gpuLoss, startGuard: { fail }, refreshCrashReport: refresh });
  const loss = (statusMessage: string) => game['noteGpuLoss'](Object.assign(new Event('webglcontextlost'), { statusMessage }));
  loss('');
  expect(refresh).not.toHaveBeenCalled();
  loss('GPU abc@example.cz');
  loss('další zpráva');
  expect(game['gpuLoss']).toEqual({ ...gpuLoss, status: 'GPU [e-mail]' });
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(fail).not.toHaveBeenCalled();
});
