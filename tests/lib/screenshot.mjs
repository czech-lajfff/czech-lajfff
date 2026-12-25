import { T } from './browser.mjs';

/** Snímek s delší lhůtou pro softwarové vykreslování a diagnostikou při vypršení. */
export async function captureScreenshot(page, options, target = page) {
  try {
    return await target.screenshot({ ...options, timeout: 30_000 * T });
  } catch (error) {
    if (error.name === 'TimeoutError') {
      // Stránka může být zablokovaná: diagnostika proto sama nikdy nesmí uvíznout.
      const sample = () => Promise.race([
        page.evaluate(() => {
          const g = window.game;
          return { started: g?.started ?? false, paused: g?.paused ?? null, simTime: g?.simTime ?? null,
            lastFrameAt: g?.lastFrameAt ?? null, frames: g?.telemetry?.frames?.stats() ?? null };
        }).catch(e => ({ error: e.message })),
        new Promise(resolve => setTimeout(() => resolve({ error: 'stránka neodpovídá' }), 2000)),
      ]);
      const before = await sample();
      await new Promise(resolve => setTimeout(resolve, 300));
      const after = await sample();
      const running = Number.isFinite(before.lastFrameAt) && Number.isFinite(after.lastFrameAt)
        ? after.lastFrameAt > before.lastFrameAt : null;
      console.error(`Snímek ${options.path ?? '(bez názvu)'} vypršel po ${30 * T} s:`, JSON.stringify({ running, before, after }));
    }
    throw error;
  }
}
