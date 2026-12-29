// Říční: od ulice pěšky, E, dobrovolný odchod nebo zavření, pěšky zpět.
// --uplne: obě varianty odchodu v každém LOD se zahrádkami i bez nich.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { checkRenderer, describe, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const full = process.argv.includes('--uplne');
const tile = '-2,1', saveKey = 'prague-life-save';
// Kontrolní trasy #631. Cíl chůze je venku v dosahu, nikoli odhad polohy dveří.
const sites = [
  // Říční 563 A má vchod u rohu. Od původního cíle u zahrádky je to ke dveřím 3,55 m.
  { id: 3475171592, street: [-957, 615.08], via: [-964.18, 615.25], approach: [-965.05, 612.86] },
  { id: 6797087086, street: [-976.95, 606.7], approach: [-976.42, 613.99] },
  { id: 3721473749, street: [-961.45, 663.4], approach: [-961.65, 670.84] },
];
const browser = await launchBrowser({ longRun: true });
try {
  console.log(describe(browser));
  const page = await browser.newPage({ viewport: { width: 800, height: 480 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  const until = (fn, arg) => page.waitForFunction(fn, arg, { timeout: 45_000 * T });
  const url = gameUrl();
  url.searchParams.set('quality', 'medium');
  await fixClock(page, [2026, 6, 15]);
  await page.goto(url.href);
  await checkRenderer(page);

  async function start() {
    await startGame(page, { buttonTimeout: 60_000 * T });
    await until(() => window.game?.started);
    await clearWeather(page);
    await page.evaluate(async () => {
      const g = window.game;
      const { hash01, pointInRing } = await import('/src/core/util.ts');
      g.time.paused = true;
      // Pouze odečet v okamžiku potvrzení: před E hráč ještě zpomaluje, při zatmění se může pohnout.
      const enter = g.interiors.enter.bind(g.interiors);
      g.interiors.enter = (...args) => {
        const { pos: { x, y, z }, heading } = g.player;
        window.confirmed = { x, y, z, heading, seed: args[4] };
        enter(...args);
      };
      window.probe = { hash01, pointInRing };
    });
  }

  const ready = () => until(() => window.game.world.measurementStatus(-965, 640, 600).ready);
  const spawn = pos => page.evaluate(([x, z]) => {
    const g = window.game;
    g.player.spawn(x, z);
    g.rig.target.copy(g.player.pos);
    g.rig.snap();
  }, pos);
  const walk = async target => {
    const steer = ([x, z]) => {
      const g = window.game, p = g.player.pos;
      g.rig.yaw = Math.atan2(x - p.x, z - p.z);
      return Math.hypot(x - p.x, z - p.z) < .28 && g.player.onGround;
    };
    await page.evaluate(steer, target);
    await page.keyboard.down('KeyW');
    try {
      await until(steer, target);
    } finally {
      await page.keyboard.up('KeyW');
    }
    await waitForSim(page, .6, Math.max(30_000, (.6) * 6000));
    const remaining = await page.evaluate(({ target: [x, z], tile }) => {
      const g = window.game, p = g.player.pos;
      if (g.world.tiles.get(tile).data.buildings.some(b => window.probe.pointInRing(p.x, p.z, b.p)))
        throw Error('Hráč skončil uvnitř obrysu domu');
      return Math.hypot(x - p.x, z - p.z);
    }, { target, tile });
    assert.ok(remaining < .45, 'Do cíle zbývá ' + remaining);
  };
  const checkLevel = async lod => {
    const visible = await page.evaluate(tile => {
      const b = window.game.buildings;
      return [b.tiles.get(tile).meshes.some(m => m.visible), b.lod[0].getVisibleAt(b.lodTiles.find(t => t.key === tile).ids[0])];
    }, tile);
    assert.deepEqual(visible, [!lod, !!lod]);
  };

  async function visit({ id, street, via, approach }, lod) {
    await spawn(street);
    await ready();
    if (via) await walk(via);
    await walk(approach);
    await checkLevel(lod);
    await until(() => window.game.offers.filter(o => o.key === 'KeyE').sort((a, b) => a.dist - b.dist)[0]?.label.startsWith('Vstoupit'));
    await page.keyboard.press('KeyE');
    await until(() => window.game.interiors.current?.type === 'restaurant' && !window.game.fading);
    const from = await page.evaluate(({ id, tile, saveKey }) => {
      const g = window.game, p = window.confirmed;
      const matches = g.places.doors.filter(d => d.tile === tile && d.seed === p.seed);
      if (p.seed !== 1 + Math.floor(window.probe.hash01(id) * 1e6) || matches.length !== 1 ||
          Math.hypot(matches[0].x - p.x, matches[0].z - p.z) >= 2.2) throw Error('Nesouhlasí POI nebo dosah ' + id);
      if (!g.save()) throw Error('Uložení v restauraci selhalo');
      const s = JSON.parse(localStorage.getItem(saveKey));
      if (Math.hypot(s.pos[0] - p.x, s.pos[1] - p.z, s.height - p.y) > .02 || s.heading !== p.heading)
        throw Error('Uložení nezachovalo venkovní pozici');
      return p;
    }, { id, tile, saveKey });
    return from;
  }

  async function outside(from, heading, closing = false) {
    await until(() => window.game.canTravel && window.game.player.onGround);
    await waitForSim(page, .15, Math.max(30_000, (.15) * 6000));
    const at = await page.evaluate(({ tile, saveKey, closing }) => {
      const g = window.game, { pos: { x, y, z }, heading } = g.player;
      if (g.player.collision !== g.collision || g.world.tiles.get(tile).data.buildings.some(b => window.probe.pointInRing(x, z, b.p)))
        throw Error('Návrat za zeď nebo bez venkovní kolize');
      if (!closing && !g.save()) throw Error('Uložení venku selhalo');
      const s = JSON.parse(localStorage.getItem(saveKey));
      if (!s || (closing && s.time.seconds !== 23 * 3600) || Math.hypot(s.pos[0] - x, s.pos[1] - z, s.height - y) > .06 || s.heading !== heading)
        throw Error('Chybí uložení návratu');
      return { x, y, z, heading };
    }, { tile, saveKey, closing });
    assert.ok(Math.hypot(at.x - from.x, at.z - from.z, at.y - from.y) < .02, JSON.stringify({ at, from }));
    assert.equal(at.heading, heading);
  }

  await start();
  for (const month of [6, 11]) {
    if (month === 11) {
      await spawn([2400, 800]);
      await until(tile => {
        const g = window.game;
        return !g.world.tiles.has(tile) && !g.buildings.tiles.has(tile) && !g.places.doors.some(d => d.tile === tile);
      }, tile);
    }
    await spawn(sites[0].street);
    await ready();
    const gardens = await page.evaluate(month => {
      const g = window.game, c = g.collision;
      g.time.setDate(2026, month, 15);
      return [[-963.95, 616.04], [-975.87, 613.61]].map(([x, z]) => c.resolve(x, z, .35, c.groundAt(x, z).y).hit);
    }, month);
    assert.deepEqual(gardens, [month === 6, month === 6]);
    for (const lod of full ? [0, 1] : [Number(month === 11)]) {
      await page.evaluate(lod => {
        const b = window.game.buildings;
        delete b.updateLod;
        const update = b.updateLod.bind(b);
        b.updateLod = (cam, far) => update(cam, far, lod ? 0 : 250);
      }, lod);
      for (const closing of full ? [false, true] : [month === 11]) {
        for (const site of sites) {
          await page.evaluate(() => { window.game.time.seconds = 13 * 3600; });
          const from = await visit(site, lod);
          if (closing) {
            // Zápis ve 23 h odlišíme podle času a otočení. Mazání slotu mimo hru by spustilo ochranu #588.
            await page.evaluate(() => { window.game.time.seconds = 23 * 3600; });
          } else {
            await until(() => window.game.offers.some(o => o.label === 'Odejít ven'));
            await page.keyboard.press('KeyE');
          }
          await outside(from, from.heading + Math.PI, closing);
          await walk(site.street);
          await checkLevel(lod);
          console.log('✓', site.id, 'měsíc', month, 'LOD', lod, closing ? 'zavření' : 'E ven', from);
        }
      }
    }
  }

  // Skutečné pokračování po obnovení stránky přímo z interiéru.
  await page.evaluate(() => {
    const g = window.game;
    g.time.setDate(2026, 6, 15);
    g.time.seconds = 13 * 3600;
  });
  const from = await visit(sites[0], 1);
  await page.reload();
  await start();
  await ready();
  await outside(from, from.heading);
  await walk(sites[0].street);
  assert.deepEqual(errors, []);
  console.log('✓ Po načtení z restaurace venku a pěšky zpět na ulici');
} finally {
  await browser.close();
}
