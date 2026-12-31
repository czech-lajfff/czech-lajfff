// Náhledy úrovní grafiky do nastavení (src/ui/previews/*.webp): stejný záběr (náměstí na Kampě očima postavy) v nízké, střední, vysoké a Ultra kvalitě.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/quality-previews.mjs [výstupní složka] [low,medium…]; bez GPU PW_GL=mesa pod xvfb-run
import { mkdirSync, writeFileSync } from 'node:fs';
import { startGame } from '../lib/start-game.mjs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';

const out = process.argv[2] ?? 'src/ui/previews';
mkdirSync(out, { recursive: true });
// Stanoviště na ulici: z původního (o 8,6 m dál) kamera stála v domě a jeho římsa trčela nahoře ve snímku.
const [x, z] = toLocal(50.0860975, 14.4079556), [tx, tz] = toLocal(50.0868475, 14.4078056);
const browser = await launchBrowser({ longRun: true });
for (const quality of process.argv[3]?.split(',') ?? ['low', 'medium', 'high', 'ultra']) {
  const page = await browser.newPage({ viewport: { width: 960, height: 540 }, locale: 'cs-CZ' });
  page.setDefaultTimeout(240_000 * T);
  await fixClock(page, [2026, 6, 15, 12]);
  const url = gameUrl();
  url.searchParams.set('quality', quality);
  await page.goto(url.href);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 * T });
  await checkRenderer(page);
  await startGame(page);
  await page.evaluate(async ([x, z, yaw]) => {
    const g = window.game;
    document.querySelector('#hud').style.visibility = 'hidden';
    g.time.seconds = 15.5 * 3600;
    g.city.weather.force('clear', 999, true); g.city.weather.wet = 0;
    g.player.spawn(x, z, yaw);
    g.rig.yaw = yaw; g.rig.pitch = -0.03; g.rig.firstPerson = true; g.rig.target.copy(g.player.pos); g.rig.snap();
    await g.waitSim(12);
  }, [x, z, Math.atan2(tx - x, tz - z)]);
  await page.evaluate(() => window.game.view.ready);
  const png = (await page.screenshot({ type: 'png' })).toString('base64');
  const webp = await page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = 480; canvas.height = 270;
    const c = canvas.getContext('2d');
    c.imageSmoothingQuality = 'high';
    c.drawImage(image, 0, 0, 480, 270);
    return canvas.toDataURL('image/webp', 0.78).split(',')[1];
  }, png);
  writeFileSync(`${out}/${quality}.webp`, Buffer.from(webp, 'base64'));
  console.log(quality, Math.round(webp.length * 0.75 / 1024), 'kB');
  await page.close();
}
await browser.close();
