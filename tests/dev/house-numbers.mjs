// Ověření workeru a sdílené dávky na lokálním fixture bez přestavby produkčních dat.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const baseline = process.argv.includes('--baseline');
const tmp = mkdtempSync(join(tmpdir(), 'pl-house-browser-'));
let browser;
try {
  const fx = 'tests/fixtures/pipeline';
  execFileSync(process.execPath, ['tools/build-world.mjs', `--osm=${fx}/osm.json`, `--addr=${fx}/osm-addr.json`,
    `--out=${tmp}`, '--bbox=50.085,14.408,50.089,14.418']);
  const world = join(tmp, 'world'), tiles = new Map();
  let view, frontage;
  for (const f of readdirSync(world).filter(f => f.startsWith('t_'))) {
    const bytes = readFileSync(join(world, f));
    const t = decodeTile(bytes);
    const rec = t.houseNumbers?.find(a => a.red === '148' && a.blue === '12a');
    if (!rec) continue;
    const { p } = t.buildings[rec.building], i = rec.edge * 2, j = (i + 2) % p.length;
    const x = p[i] + (p[j] - p[i]) * rec.u, z = p[i + 1] + (p[j + 1] - p[i + 1]) * rec.u;
    const shop = t.pois.find(poi => poi.k === 'shop' && poi.id === 5018);
    assert.ok(shop, 'fixture musí obsahovat obchod při jižním průčelí');
    frontage = { p: Array.from(p), edge: rec.edge, y: rec.y, shop };
    view = { x, z }; // adresa je na jižním průčelí, z ulice se díváme na sever
    tiles.set(f, bytes);
  }
  assert.ok(view, 'fixture musí obsahovat kombinaci 148/12a');
  browser = await launchBrowser();
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  // Zachovej celý svět včetně DMR, grafu silnic i mapy lamp; nahraď pouze ověřovanou dlaždici.
  await context.route('**/world/t_*.bin', r => {
    const body = tiles.get(new URL(r.request().url()).pathname.split('/').pop());
    return body ? r.fulfill({ contentType: 'application/octet-stream', body }) : r.continue();
  });
  const page = await context.newPage(), errs = [];
  page.on('pageerror', e => errs.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  const url = gameUrl();
  url.searchParams.set('quality', 'medium');
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180_000 * T });
  await startGame(page);
  await page.waitForFunction(() => window.game?.started, null, { timeout: 120_000 * T });
  await page.evaluate(({ x, z }) => {
    const g = window.game;
    g.time.setDate(2026, 6, 15);
    g.time.paused = true;
    g.time.seconds = 13 * 3600;
    g.city.weather.force('clear', 999, true);
    g.player.spawn(x, z + 4);
    g.player.avatar.root.visible = false;
    document.querySelectorAll('#hud, #minimap, .hud').forEach(e => { e.style.visibility = 'hidden'; });
    window.__houseShotDistance = 3;
    g.rig.update = () => {
      const y = g.collision.groundAt(x, z).y + 2;
      g.camera.position.set(x, y, z + window.__houseShotDistance);
      g.camera.lookAt(x, y, z);
    };
  }, view);
  // Znovu slož rozsah otvorů z os průčelí a dat terénu, ne z uložené polohy tabulky.
  // Původní kotva musí opravdu ležet ve výloze, jinak by šlo o planý regresní test.
  const checkOpenings = () => page.evaluate(async ({ p, edge, y, x, z, shop }) => {
    const { shopOpening, streetRise, wallRuns } = await import('/src/world/facade.ts');
    const { planShopFront, SHOP_ENTRANCE, SHOP_WINDOW } = await import('/src/world/shopFrontPlan.ts');
    const { sampleHeight } = await import('/src/world/heightfield.ts');
    const { plateSize } = await import('/src/world/houseNumberLayout.ts');
    const g = window.game, i = edge * 2, j = (i + 2) % p.length;
    const ax = p[i], az = p[i + 1], bx = p[j], bz = p[j + 1];
    const len = Math.hypot(bx - ax, bz - az), ex = (bx - ax) / len, ez = (bz - az) / len;
    const along = (px, pz) => (px - ax) * ex + (pz - az) * ez;
    const onWall = (px, pz) => Math.abs((px - ax) * ez - (pz - az) * ex) < 0.003;
    const height = (px, pz) => sampleHeight(g.world.init.terrain, px, pz);
    const base = Math.min(...p.filter((_, k) => k % 2 === 0).map((px, k) => height(px, p[k * 2 + 1])));
    const r0 = streetRise(height(ax, az) - base), r1 = streetRise(height(bx, bz) - base);
    const runs = wallRuns(p), start = runs.start[edge];
    // Po změně parteru má výlohy jen skupina kolem POI, nikoli každé pole stěny.
    const openings = planShopFront(runs.len[edge], [start + along(shop.x, shop.z)])
      .filter(s => s.kind === SHOP_ENTRANCE || s.kind === SHOP_WINDOW)
      .map(s => shopOpening((s.from + s.to) / 2, s.to - s.from, s.kind === SHOP_ENTRANCE));
    const intersects = plate => {
      const [w, h] = plateSize(plate.blue), u = along(plate.x, plate.z);
      const lo = u - w / 2, hi = u + w / 2;
      const rise = du => base + r0 + (r1 - r0) * du / len;
      const low = plate.y - h / 2 - Math.max(rise(lo), rise(hi)), high = plate.y + h / 2 - Math.min(rise(lo), rise(hi));
      return openings.some(r => start + lo < r.u1 && start + hi > r.u0 && low < r.y1 && high > r.y0);
    };
    const active = g.shopSigns.activeNumbers.filter(s => Math.hypot(s.x - x, s.z - z) < 4);
    return {
      shop: g.shopSigns.active.some(s => onWall(s.x, s.z) && along(s.x, s.z) >= 0 && along(s.x, s.z) <= len),
      oldHit: intersects({ x, z, y: height(x, z) + y, blue: false }),
      platesClear: active.length === 4 && active.every(s => onWall(s.x, s.z) && !intersects(s)),
      separate: active.every((a, i) => active.slice(i + 1).every(b => {
        const [aw, ah] = plateSize(a.blue), [bw, bh] = plateSize(b.blue);
        return Math.abs(a.y - b.y) >= (ah + bh) / 2 || Math.hypot(a.x - b.x, a.z - b.z) >= (aw + bw) / 2;
      })),
    };
  }, { ...frontage, ...view });
  const out = 'test-results/cisla-domu-fixture' + (baseline ? '-main' : '');
  mkdirSync(out, { recursive: true });
  for (const [label, hour] of [['den', 13], ['noc', 23]]) {
    await page.evaluate(hour => { window.game.time.seconds = hour * 3600; }, hour);
    if (baseline) await page.waitForFunction(() => {
      const g = window.game, p = g.player.pos;
      return g.world.missingAround(p.x, p.z).missing === 0;
    }, null, { timeout: 30_000 * T });
    else await page.waitForFunction(({ x, z, night }) => {
      const s = window.game.shopSigns;
      const plates = s.activeNumbers.filter(p => Math.hypot(p.x - x, p.z - z) < 4);
      // #378 přidalo na tentýž dům druhou adresu 12/3a vedle adresy vchodu.
      const pairs = [['148', '12a'], ['12', '3a']];
      return plates.length === 4 && pairs.every(([r, b]) => {
        const red = plates.find(p => p.text === r && !p.blue);
        const blue = plates.find(p => p.text === b && p.blue);
        return red && blue && red.y > blue.y && red.x === blue.x && red.z === blue.z;
      })
        && s.mesh.visible && !s.mesh.castShadow && !Array.isArray(s.mesh.material)
        && ('NIGHT_ON' in s.mesh.material.defines) === night;
    }, { ...view, night: hour === 23 }, { timeout: 30_000 * T });
    if (!baseline) assert.deepEqual(await checkOpenings(), { shop: true, oldHit: true, platesClear: true, separate: true },
      'původní kotva zasahuje do výlohy, obě dvojice tabulek musejí ležet na téže stěně mimo otvory');
    await waitForSim(page, 0.3, Math.max(30_000, (0.3) * 6000));
    await page.screenshot({ path: `${out}/${label}.jpg`, type: 'jpeg', quality: 90 });
  }
  if (!baseline) {
    await page.evaluate(() => { window.__houseShotDistance = 40; });
    await page.waitForFunction(() => window.game.shopSigns.activeNumbers.every(
      p => !['148', '12a', '12', '3a'].includes(p.text)), null, { timeout: 30_000 * T });
    console.log('✓ Adresy 148/12a a 12/3a načtené workerem, mimo otvory, společná dávka den/noc bez stínu, zaniknou za dosahem.');
  }
  assert.deepEqual(errs, [], 'chyby prohlížeče');
} finally {
  await browser?.close();
  rmSync(tmp, { recursive: true, force: true });
}
