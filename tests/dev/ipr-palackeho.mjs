// A/B nad dvěma servery. Příprava a parametry: docs/IPR-REVIZE-PALACKEHO.md.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';
import { T } from '../lib/browser.mjs';

const option = key => process.argv.find(s => s.startsWith('--' + key + '='))?.slice(key.length + 3);
const mode = option('mode') ?? 'davka';
const out = option('out') ?? 'test-results/ipr-palackeho';
const forced = process.argv.includes('--no-multidraw');
const name = mode + (forced ? '-fallback' : '');
assert.ok(mode === 'main' || option('srovnat'), 'Chybí --srovnat s odpovídajícím main.');
const views = [
  ['ulice', [158, null, 737.5], [160, 30, 722]],
  ['zahrada', [170.3, null, 626.1], [169, 34, 710]],
  ['nad-zahradou', [180, 59, 646], [165, 34, 715]],
  ['zapad', [149, 43, 709], [163, 35, 715]],
  ['dvur', [174, 45, 697], [168, 34, 710]],
  ['pruchod', [129, null, 714], [138, 14, 694]],
];
const path = [[129.8, 712.1], [130.5, 710.5], [153.6, 657.7], [155.1, 654.4], [156.9, 650.4],
  [159.9, 644], [167.9, 640.1], [173.3, 637.9], [170.3, 626.1]];

// Jedním tahem bez přesunu uvnitř průchodu, skutečný Player a Collision, 60 kroků/s jako passages.mjs.
function walk(route) {
  const { player: p, input, collision: c } = window.game;
  p.spawn(...route[0]);
  input.setVirtual('KeyW', 1);
  let steps = 0;
  try {
    for (const [x, z] of [...route.slice(1), ...route.slice(0, -1).reverse()]) {
      while (Math.hypot(x - p.pos.x, z - p.pos.z) > .12) {
        if (++steps > 6500) throw Error('Neprůchozí u ' + p.pos.toArray() + ' směrem na ' + [x, z]);
        p.update(1 / 60, Math.atan2(x - p.pos.x, z - p.pos.z));
        const ground = c.groundAt(p.pos.x, p.pos.z).y;
        if (Math.abs(ground - p.pos.y) > .3 || c.inside(p.pos.x, p.pos.z, ground + .5)) {
          throw Error('Hráč mimo cestu ' + p.pos.toArray());
        }
      }
    }
  } finally { input.setVirtual('KeyW', 0); }
  return steps;
}

// Vzdálenost pro výběr LOD měníme odděleně od kamery; přechod musí být skutečně v půli.
async function frames(page, key) {
  for (const hour of [13, 22]) {
    await page.evaluate(h => { window.game.time.seconds = h * 3600; }, hour);
    await page.waitForFunction(h => {
      const night = window.game.buildings.night.value;
      return h === 22 ? night > .7 : night < .05;
    }, hour, { timeout: 30_000 * T });
    for (const [label, eye, look] of views) {
      for (const level of ['lod0', 'lod1', 'prolnuti']) {
        const { jpg, near, far, steps } = await page.evaluate(({ key, eye, look, level }) => {
          const g = window.game, b = g.buildings, c = g.camera;
          const [x, y, z] = eye;
          c.position.set(x, y ?? g.terrain.heightAt(x, z) + 1.65, z);
          c.lookAt(...look);
          c.updateMatrixWorld(true);
          const lod = c.position.clone();
          if (level === 'lod1') lod.y = b.doorEnd + 100;
          if (level === 'prolnuti') lod.set(14 - b.doorEnd, 32, 750);
          b.updateLod(lod, 1800, b.doorEnd);
          const entry = b.lodTiles.find(t => t.key === key);
          g.renderer.render(g.scene, c);
          return {
            jpg: g.renderer.domElement.toDataURL('image/jpeg', .94).split(',')[1],
            near: b.tiles.get(key).meshes.some(m => m.visible),
            far: b.lod[0].getVisibleAt(entry.ids[0]),
            steps: b.activeDoors.find(d => d.key === key)?.steps,
          };
        }, { key, eye, look, level });
        assert.deepEqual([near, far], [level !== 'lod1', level !== 'lod0']);
        if (level === 'prolnuti') assert.equal(steps, 8);
        writeFileSync(join(out, [name, label, hour, level].join('-') + '.jpg'), Buffer.from(jpg, 'base64'));
      }
    }
  }
  await page.evaluate(() => { window.game.time.seconds = 13 * 3600; });
}

// Přípona indexu detailů LOD0 závisí na předchozích kamerách. Před/po návratu
// porovnáme vykreslený rozsah při stejné kameře, celé buffery navíc srovná společný test.
async function snapshot(page, key) {
  return page.evaluate(async key => {
    const g = window.game, b = g.buildings;
    b.updateLod(g.camera.position.clone().set(158, 14, 737.5), 1800, b.doorEnd);
    const block = b.lod[0], entry = b.lodTiles.find(t => t.key === key);
    const r = block.getGeometryRangeAt(block.getGeometryIdAt(entry.ids[0]));
    const digest = async data => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', data)),
      n => n.toString(16).padStart(2, '0')).join('');
    const color = block.geometry.attributes.color;
    let blind = 0;
    for (let i = r.vertexStart; i < r.vertexStart + r.vertexCount; i++) if (color.getW(i) === 0) blind++;
    const near = b.tiles.get(key).meshes.map(({ geometry: m }) => [
      m.attributes.position.array.slice(), m.index.array.slice(0, m.drawRange.count),
    ]);
    const far = [block.geometry.attributes.position.array.slice(r.vertexStart * 3, (r.vertexStart + r.vertexCount) * 3),
      Uint32Array.from(block.geometry.index.array.subarray(r.indexStart, r.indexStart + r.indexCount), j => j - r.vertexStart)];
    return { blind, vertices: r.vertexCount, indices: r.indexCount,
      hashes: await Promise.all([...near.flat(), ...far].map(digest)) };
  }, key);
}

async function inspect(page, { key, active }) {
  const collision = await page.evaluate(path => {
    const g = window.game, c = g.collision;
    const points = [...path, [142.05, 684.1], [145, 684], [161, 720], [170.5, 704.5], [174, 697]];
    const probes = points.map(([x, z]) => {
      const y = c.groundAt(x, z).y;
      return [x, z, y, c.inside(x, z, y + .5), c.inside(x, z, y + 5), !!c.freeSpot(x, z, .35, 0)];
    });
    const doors = g.places.doors.filter(d => d.x > 120 && d.x < 190 && d.z > 690 && d.z < 744)
      .map(d => [d.type, d.x, d.z, d.seed]).sort();
    return { probes, doors };
  }, path);
  console.log('Kolize', JSON.stringify(collision));
  const { probes } = collision;
  assert.deepEqual(probes.at(-5).slice(3), [false, true, true], 'Volná cesta pod překladem');
  assert.deepEqual(probes.slice(-3).map(p => p[3]), [true, false, true], 'Dům – mezera – dvorní část');
  const before = await snapshot(page, key);
  assert.equal(before.blind > 0, active);
  const multi = await page.evaluate(() => {
    const { active, forced } = window.game.multiDrawFallback;
    return { active, forced };
  });
  console.log('Náhrada multi_draw', multi, 'LOD1', before.vertices, before.indices, before.blind);
  if (active || mode === 'main') {
    await frames(page, key);
    console.log('Průchod tam i zpět, kroky:', await page.evaluate(walk, path));
  }
  // Skutečný streaming, nikoli mazání map nebo nové načtení stránky.
  await page.evaluate(() => {
    const g = window.game;
    window.palWorker = g.world.worker;
    g.player.spawn(2500, 750);
    g.rig.target.copy(g.player.pos);
    g.rig.snap();
  });
  await page.waitForFunction(k => !window.game.world.tiles.has(k) && !window.game.buildings.tiles.has(k),
    key, { timeout: 60_000 * T });
  await page.evaluate(() => {
    const g = window.game;
    g.player.spawn(158, 737.5);
    g.rig.target.copy(g.player.pos);
    g.rig.snap();
    g.rig.update = () => {
      g.camera.position.set(158, g.terrain.heightAt(158, 737.5) + 1.65, 737.5);
      g.camera.lookAt(160, 30, 722);
    };
  });
  await page.waitForFunction(k => {
    const g = window.game;
    return g.buildings.tiles.has(k) && g.world.isAreaLoaded(158, 737.5, 600) && !g.world.pendingApply && !g.terrain.uploading;
  }, key, { timeout: 60_000 * T });
  assert.ok(await page.evaluate(() => window.game.world.worker === window.palWorker));
  assert.deepEqual(await snapshot(page, key), before, 'Po návratu musí souhlasit pozice a indexy obou LOD.');
  return { collision, multi, before };
}

await checkIprBuildingBatch({
  label: 'ipr-palackeho', tile: [0, 1], previous: [], views, inspect,
  ridges: [[167.3, 39.6, 710.2]],
  routes: [[[148, 726.9], [166, 736.8], [179.7, 744.3]]],
  entrances: [{ osm: 338836383, type: 'restaurant' }],
  walkViewport: { width: 640, height: 360 },
});
