// Surface materials #211: fixed views of facades, setts and asphalt before/after.
// Usage: GAME_URL=http://localhost:5173/ node tests/dev/surface-texture-shots.mjs <output> [filter]
// --verify-atlas checks development-browser loading and reports the renderer texture count.
import { pos, shootViews } from './lib/fixed-views.mjs';

const verifyAtlas = process.argv.includes('--verify-atlas');
const out = pos[0] ?? 'test-results/surface-textures';
let resolveAtlasResponse;
const atlasResponsePromise = new Promise((resolve) => { resolveAtlasResponse = resolve; });

await shootViews({
  out,
  only: pos[1]?.split(','),
  cols: 3,
  states: [{ label: 'den', date: '2026-06-15', hour: 13 }],
  views: [
    // Karlova: the reference-photo street, with facades and uneven granite setts.
    ['karlova', 50.08603, 14.41749, 50.08614, 14.41793, 0.02, 0.08],
    ['celetna-fasada', 50.08714, 14.42424, 50.08722, 14.42413, 0.015, 0.08],
    // Karlova has no asphalt; Vinohradská is a separate road-surface check.
    ['vinohradska-asfalt', 50.0770486, 14.4452587, 50.0770494, 14.4452810, 0.65, 0.08],
  ],
  metricsPath: `${out}/metrics.json`,
  diagnosticsPath: `${out}/diagnostics.json`,
  setupPage: verifyAtlas ? (page) => page.on('response', async (response) => {
    if (!new URL(response.url()).pathname.endsWith('/textures/surface-atlas.webp')) return;
    resolveAtlasResponse({ status: response.status(), bytes: (await response.body()).byteLength });
  }) : undefined,
  prepareView: verifyAtlas ? async (page, name) => {
    await page.evaluate(() => import('/src/world/surfaceAtlas.ts').then((m) => { window.__surfaceAtlas = m; }));
    await page.waitForFunction(() => {
      const image = window.__surfaceAtlas.surfaceAtlasTexture().image;
      return image instanceof HTMLImageElement && image.complete && image.naturalWidth === 780 && image.naturalHeight === 260;
    }, null, { timeout: 30_000 });
    if (name === 'karlova') {
      const details = await page.evaluate(async () => {
        const { surfaceAtlasTexture } = await import('/src/world/surfaceAtlas.ts');
        const image = surfaceAtlasTexture().image;
        return {
          width: image?.naturalWidth,
          height: image?.naturalHeight,
          textureCount: window.game.renderer.info.memory.textures,
        };
      });
      const transfer = await Promise.race([
        atlasResponsePromise,
        new Promise((_, reject) => setTimeout(() => reject(new Error('Atlas request did not finish.')), 5000)),
      ]);
      console.log(`atlas: ${JSON.stringify({ ...details, ...transfer })}`);
      if (details.width !== 780 || details.height !== 260 || details.textureCount < 1) throw new Error('The atlas texture is not ready.');
      if (transfer.status !== 200 || transfer.bytes !== 19_966) throw new Error('Atlas response size or status changed.');
    }
  } : undefined,
});
