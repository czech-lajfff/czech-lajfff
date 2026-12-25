// Pevné záběry stejných povrchů na main a na větvi. Fixture nevytváří vydávaná data:
// k již existujícím testovacím plochám přidá sport, na který se dívá kamera.
import assert from 'node:assert/strict';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { decodeTile, encodeTile } from '../../src/data/worldCodec.mjs';
import { fitPitch } from '../../tools/lib/pitches.mjs';
import { toLatLon, toLocal } from '../../tools/lib/proj.mjs';
import { arg, pos, shootViews } from './lib/fixed-views.mjs';
import { checkRenderer } from '../lib/browser.mjs';

const spots = [
  // pohled [m vpravo, m podél dlouhé osy, m nad terénem] vůči středu hřiště
  ['letna', 456174858, 'soccer', 50.099819, 14.415916, 0.078, [30, 59, 43]],
  ['stvanice', 185885809, 'tennis', 50.095430, 14.438646, 0.116, [6.8, 15, 7]],
  ['holesovice', 433244966, 'volleyball;basketball;soccer', 50.099697, 14.450633, 1.578, [-9, 18, 8]],
  ['liben', 817200043, 'beachvolleyball', 50.096064, 14.448645, 1.671, [-6.4, -11, 6]],
];
const out = arg('prepare', '');
if (out) {
  const dir = 'public/data/world';
  mkdirSync(out, { recursive: true });
  const found = new Set();
  for (const file of readdirSync(dir).filter((f) => /^t_.*\.bin$/.test(f))) {
    const t = decodeTile(readFileSync(join(dir, file)));
    let changed = false;
    for (const a of t.areas) {
      const spot = spots.find(([, id]) => id === a.id);
      if (!spot || !a.k.startsWith('pitch')) continue;
      const p = fitPitch({ leisure: 'pitch', sport: spot[2] }, [...a.p], a.holes);
      assert(p, `Nevyhovující testovací obrys ${spot[0]}`);
      a.pitch = p;
      found.add(a.id); changed = true;
    }
    if (changed) writeFileSync(join(out, file), encodeTile(t));
  }
  assert.equal(found.size, spots.length);
  process.exit(0);
}

const baseline = process.argv.includes('--baseline');
const eyes = new Map();
const views = spots.map(([name, id, , lat, lon, h, [u, v, y]]) => {
  const [x, z] = toLocal(lat, lon), c = Math.cos(h), s = Math.sin(h);
  const px = x + c * u + s * v, pz = z - s * u + c * v;
  eyes.set(name, { id, x, z, px, pz, y });
  return [name, ...toLatLon(px, pz), lat, lon, 0, 0.08];
});

await shootViews({
  views, out: pos[0] ?? 'test-results/pitches', only: pos[1]?.split(','), cols: 2,
  states: [{ label: 'den', date: '2026-06-15', hour: 13 }],
  prepareView: async (page, name) => {
    const spot = eyes.get(name);
    await page.waitForFunction(({ px, pz }) => {
      const g = window.game;
      return g.world.isAreaLoaded(px, pz, 600) && g.world.pendingApply === 0 && !g.terrain.uploading;
    }, spot, { timeout: 120000 });
    if (!baseline && name === 'letna') {
      await checkRenderer(page);
      const result = await page.evaluate(async () => {
        const { paintGround } = await import('/src/world/groundPaint.ts');
        const C = 64, ctx = new OffscreenCanvas(C, C).getContext('2d');
        const pitch = { sport: 'basketball', x: 32, z: 31.5, h: 0, width: 14, length: 28 };
        const area = (maxX, minX) => ({ id: 1, k: 'pitch_hard', pitch,
          p: Float32Array.of(minX, 17, maxX, 17, maxX, 47, minX, 47) });
        const left = area(33, 24), right = area(40, 31);
        const road = { t: 'footway', w: 2, p: Float32Array.of(35, 18, 35, 46) };
        const draw = (areas, roads, offset = 0) => {
          paintGround(ctx, { minX: offset, minZ: 0, maxX: offset + C, maxZ: C }, C,
            { areas, roads, rails: [], buildings: [] });
          return (x, z) => ctx.getImageData(x - offset, z, 1, 1).data[0];
        };
        const seam = draw([left, right], []);
        const joined = seam(32, 31), outside = seam(43, 31);
        const partial = draw([left], []);
        const unloaded = partial(36, 31);
        const crossed = draw([left, right], [road])(34, 31);
        const shifted = draw([left, right], [], 4)(32, 31);
        return { joined, outside, unloaded, crossed, shifted };
      });
      assert(result.joined > result.outside && result.crossed < result.joined, JSON.stringify(result));
      assert.equal(result.unloaded, result.outside);
      assert.equal(result.joined, result.shifted);
    }
    const check = await page.evaluate(async ({ x, z, px, pz, y, id, baseline }) => {
      const g = window.game;
      const eyeY = g.terrain.heightAt(px, pz) + y, targetY = g.terrain.heightAt(x, z);
      g.rig.update = () => { g.camera.position.set(px, eyeY, pz); g.camera.lookAt(x, targetY, z); };

      if (baseline) return null;
      const multiDraw = !!g.renderer.getContext().getExtension('WEBGL_multi_draw');
      const { pitchEquipment } = await import('/src/world/pitchLayout.ts');
      const { GOAL_DEPTH } = await import('/src/city/pitchModels.ts');
      const { FURN_DRAW_M } = await import('/src/city/StreetFurniture.ts');
      let owner, pitch, owned;
      g.world.forEachTile((t) => {
        const a = t.data.areas.find((a) => a.id === id && a.pitch);
        if (a && Math.floor(a.pitch.x / 500) === t.data.tx && Math.floor(a.pitch.z / 500) === t.data.tz) {
          owner = t.key; pitch = a.pitch;
          owned = t.data.areas.filter(({ pitch: p }) => p &&
            Math.floor(p.x / 500) === t.data.tx && Math.floor(p.z / 500) === t.data.tz).length;
        }
      });
      if (!owner) throw new Error('Dlaždice nemá popis hřiště: připrav fixture nebo přestav svět');
      const f = g.furniture;
      const source = f.sources.find((s) => s.constructor.name === 'PitchFurniture');
      // V produkci je na téže dlaždici i v dosahu vzdáleného bodu více kurtů.
      // Ověříme oba sloupky či obě branky vybraného hřiště a počet kolizí celé dlaždice.
      const items = pitchEquipment(pitch);
      const feet = items.flatMap(e => {
        const c = Math.cos(e.h), s = Math.sin(e.h);
        if (e.kind === 'net') return [-1, 1].map(k => [e.x + k * c * e.width / 2, e.z - k * s * e.width / 2]);
        const d = e.kind === 'goal' ? GOAL_DEPTH / 2 : 0;
        return [[e.x - d * s, e.z - d * c]];
      });
      const segs = g.collision.tileSegs.get(`pitch:${owner}`);
      for (const [x, z] of feet) {
        let matches = 0;
        for (let i = 0; i < segs.length; i += 4) {
          const a = segs[i], b = segs[i + 2];
          if (Math.hypot((a.ax + b.ax) / 2 - x, (a.az + b.az) / 2 - z) < 0.001) matches++;
        }
        if (matches !== 1) throw new Error(`Kolizní obdélník hřiště ${id} nalezen ${matches}×`);
      }
      const count = (x, z) => {
        let tris = 0, selected = 0;
        source.collect(x, z, 0, (m, mx, _, mz) => {
          if (Math.hypot(mx - x, mz - z) > FURN_DRAW_M) throw new Error('Vybavení mimo dosah');
          if (items.some(e => e.x === mx && e.z === mz)) selected++;
          tris += m.verts / 3;
        });
        return { tris, selected };
      };
      // A/B beze změny scény a kamery: pouze odebereme zdroj z dávky mobiliáře.
      const collect = source.collect, r = g.renderer, auto = r.shadowMap.autoUpdate;
      g.rig.update();
      const sample = () => {
        source.dirty = true; f.update(true);
        r.render(g.scene, g.camera);
        return { calls: r.info.render.calls, tris: r.info.render.triangles };
      };
      r.shadowMap.autoUpdate = false;
      let a, b;
      try {
        a = sample();
        source.collect = () => {};
        b = sample();
      } finally {
        source.collect = collect; source.dirty = true; f.update(true);
        r.shadowMap.autoUpdate = auto;
      }
      const near = count(px, pz);
      return { multiDraw, sport: pitch.sport, tris: near.tris, far: count(px + 200, pz).selected,
        near: near.selected, expected: items.filter(e => Math.hypot(e.x - px, e.z - pz) <= FURN_DRAW_M).length, totalSegs: segs.length, owned,
        callsDelta: a.calls - b.calls, trisDelta: a.tris - b.tris,
        segs: feet.length * 4 };
    }, { ...spot, baseline });
    if (check) {
      if (process.env.PW_BROWSER === 'firefox') assert.equal(check.multiDraw, false);
      assert(check.tris > 0 && check.tris < 1500, JSON.stringify(check));
      assert.equal(check.segs, 8);
      assert.equal(check.totalSegs, check.owned * 8);
      assert(check.expected > 0);
      assert.equal(check.near, check.expected);
      assert.equal(check.far, 0);
      assert.equal(check.callsDelta, 0);
      assert(check.trisDelta >= check.tris && check.trisDelta < 1500, JSON.stringify(check));
      console.log(`${name}: ${check.sport}, +${check.trisDelta} trojúhelníků / +${check.callsDelta} volání kreslení, ${check.segs} úseček kolize`);
    }
  },
});
