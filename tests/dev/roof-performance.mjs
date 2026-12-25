// Měření ceny Collision.addTile v běžné hře; stejné vstupy, prohlížeč a stroj pro obě větve.
import { launchBrowser, checkRenderer, gameUrl } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';

const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  const url = gameUrl();
  url.searchParams.set('quality', 'medium');
  await page.goto(url.href);
  await checkRenderer(page);
  await startGame(page, { timeout: 300_000 });
  await page.waitForFunction(() => window.game?.started && window.game.world.tiles.size > 0,
    null, { timeout: 300_000 });
  const result = [];
  for (const [x, z] of [[0, 0], [-900, 300], [1200, 1500]]) {
    console.log(`Měřím dlaždice u ${x}/${z}`);
    await page.evaluate(([x, z]) => {
      const g = window.game;
      g.player.spawn(x, z, 0);
      g.rig.target.copy(g.player.pos);
      g.rig.snap();
    }, [x, z]);
    await page.waitForFunction(([x, z]) => {
      const g = window.game, T = g.world.manifest.tileSize;
      return g.world.tiles.has(`${Math.floor(x / T)},${Math.floor(z / T)}`);
    }, [x, z], { timeout: 180_000 });
    await page.waitForTimeout(12000);
    const measurement = await page.evaluate(async () => {
      const g = window.game;
      const { Collision } = await import('/src/world/Collision.ts');
      const tiles = [...g.world.tiles.values()];
      const samples = [];
      let faces = 0;
      for (let pass = 0; pass < 3; pass++) {
        const c = new Collision(g.terrain, g.collision.bridges);
        for (const tile of tiles) {
          const start = performance.now();
          c.addTile(tile.key, tile.infos, tile.data.roads, tile.roofFaces, tile.roofIndex);
          samples.push(performance.now() - start);
          if (!pass) faces += (tile.roofFaces?.length ?? 0) / 9;
        }
      }
      return { samples, faces, tiles: tiles.length };
    });
    const samples = measurement.samples;
    result.push({ x, z, tiles: measurement.tiles, faces: measurement.faces, count: samples.length,
      mean: samples.reduce((a, b) => a + b, 0) / samples.length, max: Math.max(...samples) });
  }
  console.log(JSON.stringify(result, null, 2));
} finally {
  await browser.close();
}
