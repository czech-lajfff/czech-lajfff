// Ptačí perspektiva (#1806): bliká něco v dálce, když se kvůli blízkému ptákovi posune přední ořez kamery?
// Stejný záběr ve 150, 300 a 600 m nad Vltavou a centrem se vykreslí s ořezem 1 m (bez ptáka) a s nižšími hodnotami
// a porovnají se obrazové body; krátký posun kamery ukáže, jestli se rozdíl mezi snímky mění.
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';

const browser = await launchBrowser({ longRun: true });
try {
  const page = await browser.newPage({ locale: 'cs-CZ', viewport: { width: 1280, height: 720 } });
  const url = gameUrl();
  url.searchParams.set('mode', 'bird-view');
  url.searchParams.set('quality', process.env.BIRD_QUALITY ?? 'medium');
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForFunction(() => window.game?.started && window.game.bird, null, { timeout: 420_000 * T });
  await page.locator('#dialog .opts button', { hasText: 'Rorýs' }).click({ timeout: 90_000 * T });
  await page.evaluate(() => { const g = window.game; g.city.weather.force('clear'); g.time.seconds = 13 * 3600; });
  await page.evaluate(() => window.game.waitSim(20));
  for (const height of [150, 300, 600]) {
    const result = await page.evaluate(h => {
      const g = window.game, c = g.camera, r = g.renderer, p = g.player.pos;
      g.bird.model.group.visible = false;
      const copy = document.createElement('canvas'), w = copy.width = r.domElement.width, t = copy.height = r.domElement.height;
      const d = copy.getContext('2d', { willReadFrequently: true });
      // od Starého Města k řece a Hradu
      const shot = (near, step) => {
        c.position.set(p.x + 100 + step, p.y + h, p.z + step);
        c.lookAt(p.x - 900 + step, p.y, p.z + 100 + step);
        c.near = near; c.updateProjectionMatrix(); c.updateMatrixWorld();
        r.setRenderTarget(null); r.render(g.scene, c);
        d.drawImage(r.domElement, 0, 0);
        return d.getImageData(0, 0, w, t).data;
      };
      const differ = (a, b) => { let n = 0; for (let i = 0; i < a.length; i += 4) if (Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2])) > 24) n++; return +(100 * n / (w * t)).toFixed(3); };
      const out = {};
      const base = [0, 0.3, 0.6].map(step => shot(1, step));
      for (const near of [0.64, 0.45, 0.3, 0.2]) {
        const low = [0, 0.3, 0.6].map(step => shot(near, step));
        out[near] = low.map((frame, i) => differ(frame, base[i]));
      }
      out.opakovani = differ(shot(1, 0), base[0]);
      return out;
    }, height);
    console.log(height, 'm: % odlišných bodů proti ořezu 1 m (tři polohy)', JSON.stringify(result));
  }
  await page.evaluate(() => { window.game.bird.model.group.visible = true; });
} finally {
  await browser.close();
}
