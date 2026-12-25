// Samotné paintGround ve workeru (bez sítě, dekódování, stínové masky a nahrání na GPU).
// Stejné rozměry a obrysy jako ve hře. Jedno zahřátí, pak medián sedmi malování na CPU.
import { launchBrowser } from '../lib/browser.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';

const b = await launchBrowser();
try {
  const page = await b.newPage();
  const origin = new URL(process.env.GAME_URL ?? 'http://localhost:5174/').origin;
  await page.goto(origin + '/data/world/index.json');
  const worker = async ({ origin, spots }) => {
    const { paintGround } = await import(origin + '/src/world/groundPaint.ts');
    const { decodeTile, tileFile, decodeLod, decodeBase, decodeOverview, unpackWorld } = await import(origin + '/src/data/worldCodec.mjs');
    const file = (f) => fetch(origin + '/data/world/' + f).then(r => r.arrayBuffer()).then(unpackWorld);
    const { gardenFiles, gardenOverview } = await import(origin + '/src/world/gardens.ts');
    const gardens = gardenFiles(origin + '/data/');
    const m = await fetch(origin + '/data/world/index.json').then(r => r.json());
    const run = (name, px, rect, layers) => {
      const c = new OffscreenCanvas(px, px), ctx = c.getContext('2d', { willReadFrequently: true }), times = [];
      for (let i = 0; i < 8; i++) {
        const t = performance.now(); paintGround(ctx, rect, px, layers);
        // Vynutit dokončení odložených tahů Canvas2D stejně jako exportTex; jinak
        // by krátké běhy měřily jen záznam příkazů. V čase je i stejné čtení RGBA v obou verzích.
        ctx.getImageData(0, 0, px, px);
        if (i) times.push(performance.now() - t);
      }
      return { místo: name, px, ms: +times.sort((a,b) => a-b)[3].toFixed(1), plochy: layers.areas.length };
    };
    const ov = decodeOverview(await file('overview.bin')), lod = decodeLod(await file('lod.bin')), base = decodeBase(await file('base.bin'));
    const far = { ...ov, buildings: lod.tiles.flatMap(t => t.buildings.map(b => b.p)) };
    const rows = [run('přehled', 4096, m.bbox, { ...far, gardenShapes: await gardenOverview(origin + '/data/') }), run('přehled bez zahrad', 4096, m.bbox, far)];
    // Přehled se zahradami vzniká po dílcích až po startu: musí vyjít stejně jako malovaný najednou.
    {
      const { gardenPatches, PATCH_PX } = await import(origin + '/src/world/overviewGardens.ts');
      const shapes = await gardenOverview(origin + '/data/'), px = 4096, ctx = (n) => new OffscreenCanvas(n, n).getContext('2d', { willReadFrequently: true });
      const whole = ctx(px), part = ctx(PATCH_PX), times = [];
      const { groundWaterSampler } = await import(origin + '/src/world/groundWater.ts'), { joinRiver } = await import(origin + '/src/world/riverPools.mjs');
      const { decodeTerrain, unpackTerrain } = await import(origin + '/src/data/worldCodec.mjs'), get = (f) => fetch(origin + '/data/' + f);
      const terrain = decodeTerrain(await unpackTerrain(await (await get('terrain.bin')).arrayBuffer()));
      const river = joinRiver(await (await get('river.json')).json(), await (await get('river-levels.json')).json());
      const layers = { ...far, ...groundWaterSampler(base.water, terrain, m.bbox, river) };
      paintGround(whole, m.bbox, px, { ...layers, gardenShapes: shapes });
      const t0 = performance.now(), patches = gardenPatches({ layers, rect: m.bbox, px }, shapes), prepare = performance.now() - t0;
      let differs = 0, worst = 0;
      for (const { x, y, paint } of patches) {
        const t = performance.now(), got = paint(part);
        times.push(performance.now() - t);
        const want = whole.getImageData(x, y, PATCH_PX, PATCH_PX).data;
        for (let i = 0; i < got.length; i += 4) {
          const d = Math.max(Math.abs(got[i] - want[i]), Math.abs(got[i + 1] - want[i + 1]), Math.abs(got[i + 2] - want[i + 2]));
          if (d) { differs++; worst = Math.max(worst, d); }
        }
      }
      times.sort((a, b) => a - b);
      rows.push({ místo: `dílky (${patches.length}), příprava ${prepare.toFixed(0)} ms, nejdelší ${times.at(-1).toFixed(1)} ms`, px: PATCH_PX, ms: +times[times.length >> 1].toFixed(1), plochy: far.areas.length, 'jiné body': differs, 'největší rozdíl': worst });
    }
    for (const [name, [x, z]] of spots) {
      const rect = { minX: x-512, minZ: z-512, maxX: x+512, maxZ: z+512 };
      const layers = { areas: [...base.water], gardens: [], roads: [], rails: [], buildings: [] };
      for (const [tx,tz] of m.list) {
        const X = tx*m.tileSize, Z = tz*m.tileSize;
        if (X > rect.maxX+150 || X+m.tileSize < rect.minX-150 || Z > rect.maxZ+150 || Z+m.tileSize < rect.minZ-150) continue;
        const t = decodeTile(await file(tileFile(tx,tz)));
        for (const k of ['areas','roads','rails']) layers[k].push(...t[k]);
        layers.buildings.push(...t.buildings.map(b => b.p));
        layers.gardens.push(...await gardens.read(tx, tz) ?? []);
      }
      rows.push(run(name, 2048, rect, layers));
      if (layers.gardens.length) rows.push(run(name + ' bez zahrad', 2048, rect, { ...layers, gardens: [] }));
    }
    return rows;
  };
  const spots = [['Bubny', toLocal(50.10242,14.43905)], ['Masarykovo',toLocal(50.08795,14.43513)], ['Libeň',toLocal(50.10769,14.46384)], ['Dejvice, zahrady',[-3250,-2250]]];
  console.table(await page.evaluate(({ src, origin, spots }) => new Promise((resolve, reject) => {
    const u = URL.createObjectURL(new Blob([`(${src})(${JSON.stringify({origin,spots})}).then(x => postMessage(x)).catch(e => postMessage({ chyba: String(e) }));`], {type:'text/javascript'}));
    const w = new Worker(u, {type:'module'});
    w.onmessage = e => { if (e.data.chyba) reject(Error(e.data.chyba)); else resolve(e.data); w.terminate(); URL.revokeObjectURL(u); };
    w.onerror = e => reject(Error(e.message));
  }), { src: worker.toString(), origin, spots }));
} finally { await b.close(); }
