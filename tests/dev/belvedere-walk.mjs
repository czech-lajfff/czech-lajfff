// Letohrádek královny Anny: postava vejde ze zahrady prostředním polem na ochoz, projde pod arkádou a zase sejde;
// jinde ji zastaví balustráda. Snímky do složky z prvního argumentu.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { startGame } from '../lib/start-game.mjs';
import { checkRenderer, describe, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const out = process.argv[2] ?? 'test-results/letohradek-chuze';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser({ longRun: true });
try {
  const page = await browser.newPage({ viewport: { width: 960, height: 540 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  const url = gameUrl();
  url.searchParams.set('quality', process.env.QUALITY ?? 'medium');
  await fixClock(page, [2026, 6, 15]);
  await page.goto(url.href);
  console.log(describe(browser), await checkRenderer(page));
  await startGame(page, { buttonTimeout: 60000 * T });
  await page.waitForFunction(() => window.game?.started, null, { timeout: 60000 * T });
  await clearWeather(page);

  // souřadnice paláce: u podél dlouhého průčelí, v do zahrady
  const place = (u, v) => page.evaluate(async ([u, v]) => {
    const { TOWERS } = await import('/src/world/landmarkRules.ts');
    const g = window.game, t = TOWERS.find(s => s.key === 'belvedere'), c = Math.cos(t.a), s = Math.sin(t.a);
    g.letohradek = { t, at: (u, v) => [t.c[0] + u * c - v * s, t.c[1] + u * s + v * c] };
    const [x, z] = g.letohradek.at(u, v), [cx, cz] = g.letohradek.at(u, v - 5);
    g.player.spawn(x, z, Math.atan2(cx - x, cz - z));
    g.rig.yaw = Math.atan2(cx - x, cz - z);
    g.rig.target.copy(g.player.pos);
    g.rig.snap();
  }, [u, v]);
  /** jde rovně k bodu nejvýš `limit` simulovaných sekund, vrací polohu v osách paláce a největší schod */
  const walk = (u, v, limit = 14) => page.evaluate(async ([u, v, limit]) => {
    const g = window.game, p = g.player.pos, { t, at } = g.letohradek, [x, z] = at(u, v), c = Math.cos(t.a), s = Math.sin(t.a);
    let time = 0, top = -Infinity;
    g.input.setVirtual('KeyW', 1);
    try {
      while (Math.hypot(x - p.x, z - p.z) > 0.5 && time < limit) {
        g.rig.yaw = Math.atan2(x - p.x, z - p.z);
        await g.waitSim(0.1);
        time += 0.1; top = Math.max(top, p.y);
      }
    } finally { g.input.setVirtual('KeyW', 0); }
    await g.waitSim(0.5);
    const dx = p.x - t.c[0], dz = p.z - t.c[1], n = (q) => Math.round(q * 100) / 100;
    return { u: n(dx * c + dz * s), v: n(-dx * s + dz * c), y: n(p.y), podlaha: t.datum, top: n(top), zem: n(g.terrain.heightAt(p.x, p.z)), mode: g.player.mode, cas: n(time) };
  }, [u, v, limit]);
  const step = async (name, u, v, limit) => {
    const r = await walk(u, v, limit);
    console.log(name, JSON.stringify(r));
    await page.screenshot({ path: `${out}/${name}.jpg`, type: 'jpeg', quality: 90 });
    return r;
  };

  await place(0, 16);
  await page.waitForFunction(() => {
    const g = window.game, p = g.player.pos, { missing, total } = g.world.missingAround(p.x, p.z);
    return total && !missing && !g.world.pendingApply && g.world.lodDone && !g.terrain.uploading;
  }, null, { timeout: 60000 * T });
  await place(0, 16);
  await waitForSim(page, 1, Math.max(30_000, (1) * 6000));

  const up = await step('1-ochoz', 0, 8.2);
  assert.ok(Math.abs(up.v - 8.2) < 0.7 && Math.abs(up.y - up.podlaha) < 0.05, 'postava stojí na ochozu');
  const along = await step('2-arkada', 12, 8.2);
  assert.ok(Math.abs(along.u - 12) < 0.7 && Math.abs(along.y - along.podlaha) < 0.05, 'pod arkádou se dá projít');
  const inside = await step('3-balustrada-zevnitr', 12.46, 15, 5);
  assert.ok(inside.v < 10.5 && Math.abs(inside.y - inside.podlaha) < 0.05, 'balustráda drží zevnitř');
  await walk(0, 8.2);
  const down = await step('4-zahrada', 0, 16);
  assert.ok(Math.abs(down.v - 16) < 0.7 && Math.abs(down.y - down.zem) < 0.3, 'postava sešla do zahrady');
  await place(12.46, 16);
  const outside = await step('5-balustrada-zvenku', 12.46, 8, 6);
  assert.ok(outside.v > 10.5, 'balustráda drží ze zahrady');
  assert.deepEqual(errors, []);
  console.log('✓ výstup na ochoz i zpět, bez chyb v konzoli');
} finally { await browser.close(); }
