// Stejné kamery na main, s dávkou a s jednou chybějící dlaždicí IPR.
// --mode=bez: srovnávací stav bez dávky dlaždice (BIN vrací 404) se všemi pohledy, i když ji main už
// obsahuje (doplnění vydané dávky); --mode=davka --srovnat=…/bez.json ji pak porovná s náhradní geometrií.
import { startGame } from '../../lib/start-game.mjs';
import { installIprLodProbe } from './ipr-lod-block.mjs';
import { installRidgeProbe } from './ipr-ridge.mjs';
import { countTile, crossfadeView, tileGeometry } from './ipr-tile-count.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { parts } from '../../lib/ipr-catalog.mjs';
import { iprCatalogFiles } from '../../../src/data/iprCatalogParts.mjs';
import { tileFile } from '../../../src/data/worldCodec.mjs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../../lib/browser.mjs';
import { clearWeather, fixClock, estimatedOpenings } from '../../lib/fixed-scene.mjs';
import { waitForSim } from '../../lib/sim-wait.mjs';

const opt = (key, fallback) => process.argv.find(a => a.startsWith(`--${key}=`))?.split('=')[1] ?? fallback;
let sharedBrowser;

// Víc dlaždic jednoho proudu lze v jednom Node procesu ověřit v jediném
// prohlížeči. Každá kontrola zavře svou stránku, vnější dávka zavře prohlížeč.
export async function withIprBuildingBatchBrowser(run) {
  if (sharedBrowser) throw new Error('Dávka A/B už používá sdílený prohlížeč.');
  const browser = await launchBrowser();
  sharedBrowser = browser;
  try {
    return await run();
  } finally {
    sharedBrowser = undefined;
    await browser.close();
  }
}

export async function checkIprBuildingBatch({
  label, tile, previous, views, route, routes = [route], ridges = [], entrances, bridge, bridgeAsl, inspect, walkViewport,
}) {
  const mode = opt('mode', 'davka');
  const noMulti = process.argv.includes('--no-multidraw');
  const name = noMulti ? `${mode}-fallback` : mode;
  const out = opt('out', `test-results/${label}`);
  const url = gameUrl(), date = [2026, 6, 15], key = tile.join(',');
  const batchFile = tileFile(...tile);
  const previousRidges = previous.map(({ tile, ridge }) => [tile.join(','), ridge]);
  const missing = mode === 'chybi', badHash = mode === 'chybny-hash', active = mode === 'davka', without = mode === 'bez';
  const fallback = missing || badHash;
  assert.ok(['main', 'bez', 'davka', 'chybi', 'chybny-hash'].includes(mode));
  mkdirSync(out, { recursive: true });
  url.searchParams.set('quality', 'medium');
  if (noMulti) url.searchParams.set('multidraw', '0');

  const browser = sharedBrowser ?? await launchBrowser();
  const keepBrowser = browser === sharedBrowser;
  let page;
  try {
    page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
    await installIprLodProbe(page);
    await installRidgeProbe(page);
    const errors = [], loaded = new Set();
    let blocked = false;
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => {
      if (m.type() === 'error' && !((missing || without) && /404/.test(m.text()))) errors.push(m.text());
    });
    page.on('response', r => { if (r.ok() && r.url().includes('/ipr-3d/')) loaded.add(r.url().split('/').pop()); });
    if (missing || without) await page.route(`**/ipr-3d/${batchFile}`, route => {
      blocked = true;
      return route.fulfill({ status: 404 });
    });
    if (badHash) await page.route('**/ipr-3d/' + iprCatalogFiles(parts[batchFile])[0], async route => {
      const response = await route.fetch();
      const json = await response.json();
      json.tiles.find(t => t.file === batchFile).sha256 = '0'.repeat(64);
      blocked = true;
      await route.fulfill({ response, json });
    });
    await fixClock(page, date);
    await estimatedOpenings(page);
    await page.goto(url.href);
    await checkRenderer(page);
    await startGame(page, { buttonTimeout: 60_000 * T });
    const until = (fn, arg, seconds = 55) => page.waitForFunction(fn, arg, { timeout: seconds * 1000 * T });
    await until(() => window.game?.started);
    if (noMulti) assert.equal(await page.evaluate(() => {
      const { active, forced } = window.game.multiDrawFallback;
      return active && forced;
    }), true);
    await clearWeather(page);
    await page.evaluate(date => {
      const g = window.game;
      g.time.setDate(...date);
      g.time.seconds = 13 * 3600;
      g.time.paused = true;
      g.city.weather.snowCover = g.city.weather.wet = 0;
      document.querySelectorAll('#hud, #minimap, .hud').forEach(e => { e.style.visibility = 'hidden'; });
    }, date);

    const shape = (key, ridge) => page.evaluate(async ([key, ridge]) => {
      const b = window.game.buildings;
      const { meshes, details } = b.tiles.get(key);
      const { mesh: lod, range } = window.iprLodBlock(key);
      // NearFacadeIndex přepisuje konec indexu (římsy) podle polohy kamery a za
      // drawRange nechává zbytky dřívějších výběrů. Hash proto bere původní pořadí,
      // jinak by závisel na tom, kudy kamera v testu prošla.
      const indices = geometry => {
        const array = geometry.index.array, near = details.find(d => d.geo === geometry)?.near;
        if (!near) return array;
        const original = array.slice();
        original.set(near.source, near.start);
        return original;
      };
      const slice = (p, start, count) => p.array.subarray(start * p.itemSize, (start + count) * p.itemSize);
      const sha = async bytes => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
        v => v.toString(16).padStart(2, '0')).join('');
      return {
        near: await Promise.all(meshes.map(async m => [
          await sha(m.geometry.attributes.position.array), await sha(indices(m.geometry)),
        ])),
        far: await sha(slice(lod.geometry.attributes.position, range.vertexStart, range.vertexCount)),
        farIndices: await sha(Uint32Array.from(
          lod.geometry.index.array.subarray(range.indexStart, range.indexStart + range.indexCount),
          index => index - range.vertexStart)),
        ...(ridge && {
          ridgeNear: meshes.some(m => window.iprHasRidge(m.geometry, null, ridge)),
          ridgeFar: window.iprHasRidge(lod.geometry, range, ridge),
        }),
      };
    }, [key, ridge ?? null]);

    const counts = {};
    for (const [view, eye, look] of (fallback ? views.slice(0, 1) : views)) {
      await page.evaluate(([x, y, z, look]) => {
        const g = window.game;
        g.player.spawn(x, z, 0);
        g.rig.target.copy(g.player.pos);
        g.rig.snap();
        const eyeY = y ?? g.terrain.heightAt(x, z) + 1.65;
        g.rig.update = () => { g.camera.position.set(x, eyeY, z); g.camera.lookAt(...look); };
        g.player.avatar.root.visible = false;
      }, [...eye, look]);
      await until(([x, z, keys]) => {
        const g = window.game;
        return g.world.isAreaLoaded(x, z, 600) && g.world.pendingApply === 0 && g.world.lodDone &&
          keys.every(k => g.buildings.tiles.has(k)) && !g.terrain.uploading;
      }, [eye[0], eye[2], [key, ...previousRidges.map(([key]) => key)]]);
      await waitForSim(page, .35, Math.max(30_000, (.35) * 6000));
      if (!fallback && !noMulti) await page.screenshot({ path: `${out}/${name}-${view}.jpg`, type: 'jpeg', quality: 87 });
      counts[view] = await countTile(page, key);
    }
    const earlier = await Promise.all(previousRidges.map(async ([key, ridge]) => {
      const roof = await shape(key, ridge);
      assert.ok(roof.ridgeNear && roof.ridgeFar, `Chybí hřeben starší střechy v dlaždici ${key}.`);
      return [key, roof];
    }));
    const door = entrances && await page.evaluate(async entrances => {
      const { hash01 } = await import('/src/core/util.ts');
      const g = window.game;
      for (const { osm, type } of entrances) {
        const d = g.places.doors.find(d => d.type === type && d.seed === 1 + Math.floor(hash01(osm) * 1e6));
        if (!d) continue;
        const points = [[d.x, d.z]];
        for (const radius of [.5, 1, 1.5, 2, 2.15]) for (let i = 0; i < 32; i++) {
          const a = i * Math.PI / 16;
          points.push([d.x + radius * Math.cos(a), d.z + radius * Math.sin(a)]);
        }
        for (const [x, z] of points) {
          const dist = Math.hypot(d.x - x, d.z - z);
          if (g.places.doors.some(o => o !== d && Math.hypot(o.x - x, o.z - z) < dist)) continue;
          const spot = g.collision.freeSpot(x, z, .35, 0);
          if (spot) return { osm, type, x: d.x, z: d.z, y: g.terrain.heightAt(d.x, d.z), spot };
        }
      }
      throw new Error('Žádný z vybraných vstupů není dostupný z ulice.');
    }, entrances);
    const bridgeDeck = bridge && await page.evaluate(([x, z]) => {
      const { collision } = window.game;
      const ground = collision.groundAt(x, z);
      return ground.bridge ? ground.y : null;
    }, bridge);
    if (bridge) assert.ok(Number.isFinite(bridgeDeck), 'Uprostřed lávky musí pod hráčem zůstat mostovka.');
    if (bridgeAsl !== undefined && mode !== 'main') {
      const datum = await page.evaluate(() => window.game.terrain.waterLevelAsl);
      assert.ok(Math.abs(bridgeDeck + datum - bridgeAsl) < 0.03, 'Zaměřená mostovka platí i bez doplňku střech.');
    }
    const observation = inspect && await inspect(page, { key, active });
    const geometry = await tileGeometry(page, key);
    const result = {
      shape: await shape(key), previous: Object.fromEntries(earlier), counts, geometry, door, bridgeDeck, observation,
    };
    assert.equal(loaded.has(batchFile), active || badHash);
    if (fallback || without) assert.ok(blocked, 'Výpadek musí skutečně zasáhnout požadavek workeru.');
    if (active) for (const ridge of ridges) {
      const roof = await shape(key, ridge);
      assert.ok(roof.ridgeNear && roof.ridgeFar, `Chybí hřeben ${ridge} v LOD0 nebo LOD1.`);
    }
    const baseline = opt('srovnat');
    if (baseline) {
      const main = JSON.parse(readFileSync(baseline, 'utf8'));
      assert.deepEqual(result.previous, main.previous, 'Geometrie starších dávek je stejná.');
      assert.deepEqual(door, main.door, 'Dveře i jejich kóta zůstaly stejné.');
      if (bridgeAsl === undefined || mode === 'main') {
        assert.equal(bridgeDeck, main.bridgeDeck, 'Mostovka má stejnou kolizní kótu jako main.');
      }
      if (observation?.collision) assert.deepEqual(observation.collision, main.observation.collision, 'Kolize a terén se shodují s main.');
      if (fallback) assert.deepEqual(result.shape, main.shape, 'Výpadek vrátí stejnou geometrii jako main v obou LOD.');
      if (active) {
        assert.notDeepEqual(result.shape.near, main.shape.near);
        assert.notEqual(result.shape.far, main.shape.far);
        // Režimy chybi/chybny-hash ukládají jen první kameru; porovnej pouze průnik.
        const sharedViews = Object.keys(counts).filter(view => Object.hasOwn(main.counts ?? {}, view));
        assert.ok(sharedViews.length > 0, 'Srovnávací baseline nemá žádný společný pohled.');
        // Varianta B: mez +2 000 trojúhelníků platí pro každou úroveň detailu zvlášť.
        // Starší baseline bez rozdělení na LOD0 a LOD1 se porovná součtem.
        for (const view of sharedViews) {
          const measured = counts[view], base = main.counts[view];
          assert.equal(measured.tileCalls, base.tileCalls, view);
          const delta = Number.isFinite(base.lod0Tris)
            ? Math.max(measured.lod0Tris - base.lod0Tris, measured.lod1Tris - base.lod1Tris)
            : measured.tileTris - base.tileTris;
          assert.ok(delta <= 2_000, `${view}: max(ΔLOD0, ΔLOD1) = ${delta} > 2 000`);
        }
        const d = key => result.geometry[key] - main.geometry?.[key];
        if (main.geometry) console.log(`Geometrie dlaždice: ΔLOD0 ${d('lod0')} (tělo ${d('lod0Body')}), ΔLOD1 ${d('lod1')}.`);
      }
    }
    if (active && !noMulti) {
      const fade = await page.evaluate(key => {
        const g = window.game, b = g.buildings, t = g.world.tiles.get(key);
        b.updateLod(g.camera.position.clone().set(t.rect.minX - b.doorEnd + 14, 32, (t.rect.minZ + t.rect.maxZ) / 2), 1800, b.doorEnd);
        const lod = b.activeDoors.find(d => d.key === key);
        return !!lod && lod.steps > 0 && lod.steps < 16 && b.tiles.get(key).meshes.some(m => m.visible) &&
          window.iprLodBlock(key).visible;
      }, key);
      assert.ok(fade, 'Při prolnutí jsou současně vidět obě úrovně detailu.');
      console.log('✓ LOD0 a LOD1 se prolínají.');
      if (walkViewport) await page.setViewportSize(walkViewport);
      for (const path of routes) {
        await page.evaluate(([x, z]) => {
          const g = window.game;
          delete g.rig.update;
          g.player.avatar.root.visible = true;
          g.player.spawn(x, z, Math.PI / 2);
          g.rig.target.copy(g.player.pos);
          g.rig.snap();
        }, path[0]);
        for (const end of [...path.slice(1), ...path.slice(0, -1).reverse()]) {
          await page.keyboard.down('ShiftLeft');
          await page.keyboard.down('KeyW');
          try {
            await until(([x, z, onBridge]) => {
              const g = window.game, p = g.player.pos;
              g.rig.yaw = Math.atan2(x - p.x, z - p.z);
              const ground = g.collision.groundAt(p.x, p.z, p.y + .5);
              return Math.hypot(p.x - x, p.z - z) < 1 && Math.abs(ground.y - p.y) < .3 && (!onBridge || ground.bridge);
            }, [...end, end === bridge], 18).catch(async cause => {
              const state = await page.evaluate(() => {
                const { player, collision } = window.game;
                const { x, y, z } = player.pos;
                return { x, y, z, ground: collision.groundAt(x, z, y + .5) };
              });
              throw new Error(`Nedošlo se k bodu ${end}, stav ${JSON.stringify(state)}.`, { cause });
            });
          } finally {
            await page.keyboard.up('KeyW');
            await page.keyboard.up('ShiftLeft');
          }
        }
        console.log(`✓ Pěšky z ${path[0].join('/')} do ${path.at(-1).join('/')} a zpět.`);
      }
      console.log('✓ Hranice dávky průchozí oběma směry.');
      if (door) {
        await page.evaluate(({ x, z }) => {
          const g = window.game;
          g.player.spawn(x, z, 0);
          g.rig.target.copy(g.player.pos);
          g.rig.snap();
        }, door.spot);
        await until(() => document.querySelector('#hud-prompt.show')?.textContent.includes('Vstoupit'));
        await page.keyboard.press('KeyE');
        await until(type => window.game.interiors.current?.type === type && !window.game.fading, door.type);
        await page.evaluate(() => window.game.interiors.exit());
        await until(({ x, z }) => {
          const g = window.game, p = g.player.pos;
          return g.outdoors && g.canTravel && Math.hypot(p.x - x, p.z - z) < 4;
        }, door);
        console.log(`✓ Vstup do stávajícího interiéru OSM ${door.osm} a návrat ke dveřím.`);
      }
    }
    // Pohled z pásu prolnutí jen informuje (součet obou úrovní hlídá celkový rozpočet CI). Až na
    // konec: kamera odjede stovky metrů a okolí dlaždice se může uvolnit.
    if (!fallback && !noMulti && !process.argv.includes('--bez-prolnuti')) {
      await page.setViewportSize({ width: 1280, height: 720 });
      const eye = await crossfadeView(page, tile, {
        settle: (x, z) => until(([x, z, key]) => {
          const g = window.game;
          return g.world.isAreaLoaded(x, z, 600) && g.world.pendingApply === 0 && g.world.lodDone &&
            g.buildings.tiles.has(key) && !g.world.iprQueue.size && !g.terrain.uploading;
        }, [x, z, key], 90),
      });
      const fade = result.crossfade = { eye, ...await countTile(page, key) };
      const base = baseline && JSON.parse(readFileSync(baseline, 'utf8')).crossfade;
      console.log(`Prolnutí z ${eye.join('/')}: LOD0 ${fade.lod0Tris}, LOD1 ${fade.lod1Tris}, obě úrovně ${fade.state.fading && fade.state.lod1}.`);
      if (base) {
        console.log(`Prolnutí (informativně, mimo mez): ΔLOD0 ${fade.lod0Tris - base.lod0Tris}, ` +
          `ΔLOD1 ${fade.lod1Tris - base.lod1Tris}, součet ${fade.tileTris - base.tileTris}.`);
      }
    }
    writeFileSync(`${out}/${name}.json`, JSON.stringify(result, null, 2));
    console.log(name, JSON.stringify(counts));
    assert.deepEqual(errors, [], 'Chyby prohlížeče');
  } finally {
    if (keepBrowser) await page?.close();
    else {
      try { await page?.close(); }
      finally { await browser.close(); }
    }
  }
}
