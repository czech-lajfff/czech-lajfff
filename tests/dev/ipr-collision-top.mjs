// Revize 981 F: kolize budovy se střechou IPR vyšší než OSM sahá do vrcholu krytiny IPR.
// 0/−1, slot 526 (OSM 173770453, výchozí h = 4,3 m, IPR o 14 m výš): stěna i obrys platí nad
// výškou OSM, přízemí a průchody se nemění. S --base jen zapíše stav (main: bez zvýšení).
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';

const ID = 173770453, base = process.argv.includes('--base');
const browser = await launchBrowser();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
const url = gameUrl();
url.searchParams.set('quality', 'medium');
await fixClock(page, [2026, 6, 15]);
await page.goto(url.href);
await checkRenderer(page);
const until = (fn, arg) => page.waitForFunction(fn, arg, { timeout: 60_000 * T, polling: 100 });
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 60_000 * T });
await startGame(page);
await until(() => window.game?.started);
await page.evaluate(() => { const g = window.game; g.player.spawn(250, -250, 0); g.rig.target.copy(g.player.pos); g.rig.snap(); });
await until(() => { const w = window.game.world; return w.tiles.has('0,-1') && !w.pendingApply && !w.iprQueue.size; });
const row = await page.evaluate(id => {
  const g = window.game, t = g.world.tiles.get('0,-1');
  const b = t.infos.find(i => i.rec.id === id);
  const p = b.rec.p;
  let cx = 0, cz = 0;
  for (let i = 0; i < p.length; i += 2) { cx += p[i]; cz += p[i + 1]; }
  cx /= p.length / 2; cz /= p.length / 2;
  const mid = (b.top + (b.collisionTop ?? b.top)) / 2;
  return {
    top: b.top, collisionTop: b.collisionTop ?? null, raised: t.infos.filter(i => i.collisionTop !== undefined).length,
    insideMid: g.collision.inside(cx, cz, mid), insideAbove: g.collision.inside(cx, cz, (b.collisionTop ?? b.top) + 1),
    groundInside: g.collision.inside(cx, cz, b.base + 0.5),
  };
}, ID);
console.log(JSON.stringify(row));
if (!base) {
  assert.ok(row.collisionTop > row.top + 10, 'Kolize slotu 526 sahá do střechy IPR.');
  assert.ok(row.raised > 0);
  assert.equal(row.insideMid, true, 'Obrys platí i nad výškou OSM.');
  assert.equal(row.insideAbove, false, 'Nad vrcholem krytiny nic.');
} else assert.equal(row.collisionTop, null);
assert.equal(row.groundInside, true);
assert.deepEqual(errors, [], 'Chyby prohlížeče.');
await browser.close();
