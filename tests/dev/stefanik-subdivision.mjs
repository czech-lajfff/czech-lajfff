// Adaptér výhradně v testovací stránce. Kombinace --spojite vyžaduje
// dočasnou kopii s #635; postup pro původní --prisne viz IPR-STEFANIK-DMR.md.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { checkRenderer, describe, engine, gameUrl, launchBrowser } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { installTrial } from './stefanik-overhead.mjs';

export async function installSubdivision() {
  const { subdivideTerrainWire } = await import('/src/transit/tramWireSubdivision.ts');
  const { cityWeight } = await import('/src/world/regionHeight.ts');
  const { terrain, transitSys: { overhead }, world } = window.game;
  const grid = terrain.data;
  const outside = p => cityWeight(grid, p[0], p[2]) !== 1;
  // Jen při načtení. Pořadí a STEP podle TramOverhead.addTile, abychom
  // vyloučili mosty i nájezdy na profil, nikoli jen vrcholy odlišné od DMR.
  function refine(tile) {
    const lines = overhead.tiles.get(tile.key);
    if (!lines?.length) return;
    let index = 0;
    const result = [];
    for (const rail of tile.data.rails) {
      if (rail.t !== 'tram' || rail.tunnel) continue;
      const deck = overhead.approaches?.rail(rail);
      const onDeck = p => deck?.(p[0], p[2]) != null;
      const p = rail.p;
      for (let i = 2; i < p.length; i += 2) {
        const steps = Math.ceil(Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]) / 10);
        for (let j = 0; j < steps; j++) {
          const wire = lines[index++];
          const { a, b } = wire;
          if (rail.bridge || onDeck(a) || onDeck(b) || outside(a) || outside(b)) {
            result.push(wire);
          } else {
            const split = subdivideTerrainWire(grid, wire);
            if (!split) throw Error('Neověřená úsečka ' + tile.key + ': ' + JSON.stringify(wire));
            result.push(...split.wires);
          }
        }
      }
    }
    if (index !== lines.length) throw Error('Změna sestavení vedení ' + tile.key);
    overhead.tiles.set(tile.key, result);
    overhead.dirty = true;
  }
  world.forEachTile(refine);
  const add = overhead.addTile.bind(overhead);
  overhead.addTile = tile => { add(tile); refine(tile); };
}

// Východní 17 v místě největší chyby #635. Stejné staničení v A i B.
export async function fixedDMRView() {
  const g = window.game, sys = g.transitSys, oh = sys.overhead;
  const c = sys.cars.find(c => c.kind === 'tram' && c.line.route.short === '17'
    && Math.sin(c.line.track.sample(c.line.track.project(520, -918).s)[2]) > 0);
  for (const mesh of sys.bodyOf.keys()) mesh.visible = false;
  sys.cars.splice(0, sys.cars.length, c);
  sys.update = () => {
    c.s = 7987.304784 + c.partLen / 2;
    sys.place(c, g.player.pos);
    sys.syncBodies();
  };
  document.querySelectorAll('#hud,#minimap,.hud').forEach(e => { e.style.visibility = 'hidden'; });
  g.rig.update = () => {
    g.camera.position.set(524, 15, -905);
    g.camera.lookAt(520, 14, -918);
  };
  await g.waitSim(1);

  const p = c.mesh.position;
  if (!c.mesh.visible || !oh.group.visible || !oh.wire.visible) throw Error('Neviditelný vůz nebo drát');
  return {
    xyz: p.toArray(), gap: p.y - g.terrain.heightAt(p.x, p.z),
    contacts: new Set([...oh.nearby.values()].flat()).size,
    lines: oh.wire.geometry.drawRange.count / 2,
  };
}

async function shot(browser, continuity, trial) {
  const page = await browser.newPage({ locale: 'cs-CZ', viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page, [2026, 6, 15]);
  const url = gameUrl();
  url.searchParams.set('quality', 'medium');
  await page.goto(url.href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 180000 });
  await page.waitForFunction(() => window.game?.started);
  await page.evaluate(() => {
    const g = window.game;
    g.time.paused = true;
    g.time.seconds = 13 * 3600;
    g.city.weather.force('clear', 48, true);
    // Jasno neodstraní mokrou vozovku zděděnou po náhodném počasí.
    g.city.weather.wet = 0;
    g.city.weather.snowCover = 0;
    g.player.spawn(520, -918);
  });
  await page.waitForFunction(() => !window.game.world.missingAround(520, -918).missing, null, { timeout: 120000 });
  await page.evaluate(installTrial);
  if (trial) await page.evaluate(installSubdivision);
  if (continuity) await page.evaluate(continuity.installContinuity);
  const result = await page.evaluate(fixedDMRView);
  const out = 'test-results/stefanik-subdivision';
  mkdirSync(out, { recursive: true });
  const name = engine + (continuity ? '-635' : '') + (trial ? '-B' : '-A');
  console.log(name, result);
  await page.screenshot({ path: out + '/' + name + '.png' });
  await page.close();
  assert.deepEqual(errors, []);
  return result;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const continuity = process.argv.includes('--spojite') ? await import('./stefanik-continuity.mjs') : null;
  const browser = await launchBrowser({ longRun: true });
  try {
    console.log(describe(browser));
    const a = await shot(browser, continuity, false);
    const b = await shot(browser, continuity, true);
    assert.ok(a.gap > 0.2 && Math.abs(b.gap) < 0.1);
    assert.ok(b.contacts > a.contacts && b.lines - a.lines === b.contacts - a.contacts);
    for (const i of [0, 2]) assert.ok(Math.abs(a.xyz[i] - b.xyz[i]) < 1e-6);
  } finally {
    await browser.close();
  }
}
