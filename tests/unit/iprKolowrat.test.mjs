import { checkTrim } from '../lib/ipr-trim.mjs';
import { importWorldWorker, isolatedWorkerSelf } from '../offline/import-world-worker.mjs';
import { webcrypto } from 'node:crypto';
import { iprDigest } from '../../src/data/ipr3d';
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeLod, decodeTerrain, decodeTile, unpackTerrainSync } from '../../src/data/worldCodec.mjs';
import { ARCADE_WALL, buildLodGeometry, buildTileQuadrants, markArcades, markFreeEdges } from '../../src/world/buildingGeometry';
import { bayCount, floorCount, FLOOR_H, snapFacade, STREET_FLAG, STYLE_FLAG } from '../../src/world/facade';
import { sampleHeight } from '../../src/world/heightfield';
import { collectIprLodNeighbours, restoreIprLodSeams } from '../../src/world/iprLodSeams';
import { fitIprRoof } from '../../src/world/iprRoof';
import { ARCADE_H } from '../../src/world/arcades';
import { Collision } from '../../src/world/Collision';
import { Player } from '../../src/player/Player';
import { multiArea, ringArea } from '../../tools/ipr-3d/geometry.mjs';
import pc from 'polygon-clipping';

const read = f => Uint8Array.from(readFileSync('public/data/' + f)).buffer;
const terrain = decodeTerrain(read('terrain.bin'));
const manifest = JSON.parse(readFileSync('public/data/world/index.json'));
// Node 18 nemá globální `crypto`. První načtení modulů workeru je na vytíženém stroji
// nejdražší, proto patří k načtení souboru, ne do limitu prvního scénáře.
vi.stubGlobal('crypto', webcrypto);
vi.stubGlobal('self', {});
const terrainSha = await iprDigest(unpackTerrainSync(read('terrain.bin')));
await importWorldWorker();
vi.unstubAllGlobals();

describe.each([
  { name: 'Václavské náměstí', tx: 0, tz: 1, id: 30249560, wing: 30249558, slot: 1226, q: 2, count: 4 },
  { name: 'Kolowratský palác', tx: -3, tz: -1, id: 32119687, wing: 32119682, slot: 3904, q: 2, count: 11 },
  { name: 'Rytířská 81778', tx: -1, tz: 0, id: 30824387, slot: 4343, q: 0, count: 3 },
  { name: 'Rytířská s podloubím', tx: -1, tz: 0, id: 2850988, slot: 4340, q: 3, count: 3 },
  { name: 'Rytířská 80060', tx: -1, tz: 0, id: 27859062, slot: 4344, q: 1, count: 6 },
  { name: 'U Zelené žáby', tx: -1, tz: 0, id: 27859077, slot: 4342, q: 1, count: 13 },
  { name: 'Čp. 526', tx: -1, tz: 0, id: 30279219, slot: 4341, q: 3, count: 3 },
  { name: 'Tržiště', tx: -3, tz: 0, id: 30286744, slot: 4027, q: 3, count: 6 },
  { name: 'Klárov', tx: -2, tz: -1, id: 30867772, slot: 4381, q: 2, count: 4 },
  { name: 'Josefov 73674', tx: -1, tz: -1, id: 141898351, slot: 199, q: 1, count: 16 },
  { name: 'Josefov', tx: -1, tz: -1, id: 27820694, slot: 198, q: 3, count: 6 },
  { name: 'U Dorflerů', tx: 0, tz: 0, id: 173673188, wing: 173673111, slot: 2514, q: 2, count: 2 },
  { name: 'U Herzogů', tx: -1, tz: 1, id: 37075829, wing: 37075828, slot: 383, q: 1, count: 8 },
])('$name', ({ tx, tz, id, wing, slot, q, count }) => {
  const file = `t_${tx}_${tz}.bin`, key = `${tx},${tz}`;
  const mx = tx * 500 + 250, mz = tz * 500 + 250;
  const heightAt = (x, z) => sampleHeight(terrain, x, z);
  const { buildings: detail, roads } = decodeTile(read('world/' + file));
  const rytirska = slot === 4340 || slot === 4341 || slot === 4342 || slot === 4343 || slot === 4344;
  const far = decodeLod(read('world/lod.bin')).tiles.find(t => t.tx === tx && t.tz === tz).buildings;
  const roofs = decodeIprTile(read('ipr-3d/' + file), tx, tz);
  const ring = p => Array.from({ length: p.length / 2 }, (_, i) => [p[2*i], p[2*i+1]]);
  const levels = b => {
    const ys = ring(b.p).map(([x, z]) => heightAt(x, z));
    return { rec: b, base: Math.min(...ys), top: Math.max(...ys) + b.h, streetHeight: heightAt };
  };
  const placed = detail.map(levels);
  markFreeEdges(placed);
  if (rytirska) markArcades(placed, roads);
  const house = placed.find(b => b.rec.id === id);
  const iprRoof = fitIprRoof(house.rec, roofs.get(slot), house.base);

  it('zachová všechny původní pásy i jejich viditelné líce mezi okny', () => {
    const build = b => {
      const g = buildTileQuadrants([b], () => false, mx, mz)[q];
      const trim = Array.from(g.index.slice(g.detail.start), v => [g.position, g.normal, g.color]
        .flatMap(a => Array.from(a.slice(3*v, 3*v+3))));
      return { trim, g, ledges: b.ledges };
    };
    const old = build({ ...house }), active = build({ ...house, iprRoof });
    expect(old.ledges).toHaveLength(count * 9);
    expect(active.ledges).toEqual(old.ledges);
    expect(old.trim.length).toBeGreaterThanOrEqual(count * 6 * 3);
    checkTrim(old.trim, active.trim, active.g.detailStrips);
    const ys = active.trim.map(p => p[1]);
    expect(Math.max(...ys)).toBeLessThan(Math.min(...iprRoof.near.flat().map(p => p[1])));
    // Stejný kód rozteče jako ve vertex shaderu včetně zakódovaného sklonu ulice.
    const H = snapFacade(active.ledges[0] - .02 - house.base);
    const fh = (H - FLOOR_H) / floorCount(H);
    const { position, extra } = active.g;
    if (slot === 4340 || slot === 4342 || slot === 4343 || slot === 4344) {
      // Podloubí včetně zadní výlohy, u domů bez oblouků celé průčelí až po římsu.
      const lower = g => {
        const triangles = [];
        for (let i = 0; i < g.index.length; i += 3) {
          const tri = [...g.index.slice(i, i + 3)];
          if (slot !== 4340 ? tri.some(v => g.position[3*v+1] === Math.fround(house.base - 3))
            : tri.every(v => g.position[3*v+1] <= house.base + ARCADE_H + .9)) {
            triangles.push(tri.map(v => [...[g.position, g.normal, g.color].flatMap(a =>
              [...a.slice(3*v, 3*v+3)]), ...g.extra.slice(4*v, 4*v+4)]));
          }
        }
        return triangles.sort();
      };
      const prior = lower(old.g);
      // Rytířská 2850988 po rozdělení podloubí na pole. Proti původním 264
      // přibylo po 10 na líci a rubu pěti dělených pilířů (74 → 84 na každé straně).
      // Řezy mezi výlohami dělí klenbu (24 → 36) a zadní stěnu (2 → 12). Dva trojúhelníky
      // doplňku u šikmé zdi (3,2 cm) zůstávají před prvním řezem výloh.
      // Ostění a boky zůstaly na 88, celkem 306.
      expect(prior).toHaveLength(slot === 4344 ? 14 : slot === 4343 ? 18 : slot === 4342 ? 28 : 306);
      expect(lower(active.g)).toEqual(prior);
    }
    let walls = 0, masonry = 0;
    for (let i = 0; i < position.length / 3; i++) {
      if (position[3*i+1] !== Math.fround(house.base - 3) || !extra[4*i+2]) continue;
      const v = extra[4*i+3];
      // Pilíře a chodba podloubí mají jen značku hladkého zdiva, délku průčelí s okny ne (#1408).
      if (slot === 4340 && extra[4*i+2] === Math.fround(ARCADE_WALL)) {
        expect(v).toBe(0);
        masonry++;
        continue;
      }
      if (slot === 4340 && v === 0) {
        expect(extra[4*i+2]).toBe(Math.fround(snapFacade(house.arcades[0].t1)));
        continue;
      }
      expect((v < 0 ? (-v % STREET_FLAG) / 20 : v) % STYLE_FLAG).toBeCloseTo(H, 3);
      walls++;
    }
    expect(walls).toBeGreaterThan(0);
    expect(masonry > 0).toBe(slot === 4340);
    if (slot === 4381 || slot === 4027 || slot === 4343) {
      if (slot === 4343) {
        expect([...house.freeEdges]).toEqual([5, 6, 8]);
        expect(active.trim).toHaveLength(26 * 3);
        expect(floorCount(H)).toBe(3);
        expect(active.ledges[0]).toBeCloseTo(16.842898616074123, 8);
        // První dvě hrany sdílejí rozteč, každou osu počítáme jen v jejím úseku.
        const windows = [];
        for (let i = 0; i < position.length / 3; i++) {
          if (position[3*i+1] !== Math.fround(house.base - 3)) continue;
          const u = extra[4*i], end = extra[4*i+4], width = extra[4*i+2];
          const bays = width ? bayCount(width) : 0;
          let n = 0;
          for (let k = 0; k < bays; k++) {
            const axis = width * (k + .5) / bays;
            if (axis >= u && axis < end) n++;
          }
          windows.push(n * floorCount(H));
          i++;
        }
        expect(windows).toEqual([12, 6, 3, 3, 0, 3, 0, 12, 6]);
      } else if (slot === 4027) {
        expect([...house.freeEdges]).toEqual([0, 2, 3, 6, 8, 10]);
        expect(Math.fround(active.ledges[0])).toBe(Math.fround(24.285079722285765));
        expect(floorCount(H)).toBe(4);
      } else {
        expect([...house.freeEdges]).toEqual([4, 5, 6, 8]);
        expect(Math.fround(active.ledges[0])).toBe(Math.fround(14.076847833296215));
        expect(floorCount(H)).toBe(2);
      }
      expect(house.base + FLOOR_H + (floorCount(H) - 1) * fh + 2.75 * fh / FLOOR_H).toBeLessThan(Math.min(...ys));
      // Nad původní římsou zbývá jen úzký pás omítky.
      const bottom = Math.fround(active.ledges[0] - .02), top = Math.fround(iprRoof.eave);
      expect(top - bottom).toBeLessThan(slot === 4027 ? .4 : slot === 4343 ? .73 : 1.4);
      const upper = [];
      for (let i = 0; i < position.length / 3; i++) {
        if (position[3*i+1] !== bottom || extra[4*i+1] <= FLOOR_H || extra[4*i+1] >= 4) continue;
        upper.push(i);
        expect(extra[4*i+2]).toBe(0);
        const j = position[3*(i+1)+1] === top ? i + 1 : i + 3;
        expect(position[3*j+1]).toBe(top);
        expect(extra[4*j+2]).toBe(0);
      }
      expect(upper).toHaveLength(house.rec.p.length);
      const wrongTile = { ...house, iprRoof };
      buildTileQuadrants([wrongTile], () => false, mx + 500, mz);
      expect(wrongTile.ledges).toBeUndefined();
      return;
    }
    if (slot === 198 || slot === 199 || slot === 2514 || slot === 1226 || rytirska) {
      if (slot === 2514 || slot === 1226) {
        expect([...house.freeEdges]).toEqual(slot === 1226 ? [1, 4, 7, 11] : [4, 8]);
        expect(active.trim).toHaveLength(count * 10 * 3);
        expect(floorCount(H)).toBe(4);
        expect(house.base + FLOOR_H + 3 * fh + 2.75 * fh / FLOOR_H).toBeLessThan(Math.min(...ys));
      } else if (slot === 4344) {
        expect(active.trim).toHaveLength(40 * 3);
        expect([...house.freeEdges]).toEqual([0, 1, 3, 4, 5, 6]);
        expect(active.ledges[0]).toBeCloseTo(17.352642461319622, 8);
        expect(floorCount(H)).toBe(2);
        expect(house.base + FLOOR_H + fh + 2.75 * Math.min(fh, 3.9) / FLOOR_H).toBeLessThan(Math.min(...ys));
      } else if (rytirska) {
        expect(active.trim).toHaveLength((slot === 4342 ? 82 : 22) * 3);
        expect([...house.freeEdges]).toEqual(slot === 4342 ? [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 13] :
          slot === 4340 ? [1, 2, 3] : [0, 4, 5]);
        if (slot === 4340) expect(house.arcades).toMatchObject([{ edge: 1, t0: 0 }]);
        expect(floorCount(H)).toBe(slot === 4340 ? 3 : 2);
        const window = cy => house.base + FLOOR_H + (floorCount(H) - 1) * fh +
          cy * Math.min(fh, 3.9) / FLOOR_H;
        if (slot === 4342) {
          // Původní římsa překrývá necelý milimetr rámu, nikoli sklo.
          expect(window(2.68)).toBeLessThan(Math.min(...ys));
          expect(window(2.75) - Math.min(...ys)).toBeCloseTo(.00098526, 7);
        } else expect(window(2.75)).toBeLessThan(Math.min(...ys));
      } else if (slot === 199) {
        expect([...house.freeEdges]).toEqual([0, 1, 2, 3, 4, 5, 6, 8, 10, 12, 14, 16, 17, 18, 19, 20]);
        expect(active.trim).toHaveLength(120 * 3);
        expect(Math.fround(active.ledges[0])).toBe(Math.fround(17.576626095228253));
        expect(house.base + FLOOR_H + (floorCount(H) - 1) * fh +
          2.75 * Math.min(fh, 3.9) / FLOOR_H).toBeLessThan(Math.min(...ys));
      } else {
        expect([...house.freeEdges]).toEqual([0, 1, 2, 4, 6, 7]);
        expect(active.trim).toHaveLength(48 * 3);
        expect(Math.fround(active.ledges[0])).toBe(Math.fround(18.00981828075745));
        expect(house.base + FLOOR_H + 2 * fh + 2.75 * fh / FLOOR_H).toBeLessThan(Math.min(...ys));
      }
      // Nad římsou jsou v Josefově dvě nebo čtyři celé řady, v Rytířské jedna nebo dvě. Čteme skutečné souřadnice oken z obou konců pásu.
      const bottom = Math.fround(active.ledges[0] - .02), top = Math.fround(iprRoof.eave);
      const upper = [];
      for (let i = 0; i < position.length / 3; i++) {
        const y = position[3*i+1], v = extra[4*i+1], code = extra[4*i+3];
        if (!extra[4*i+2] || code <= 0 || (y !== bottom && y !== top)) continue;
        if (y === bottom && v > FLOOR_H && v < 4) upper.push([i, code % STYLE_FLAG]);
      }
      expect(upper.length).toBeGreaterThan(0);
      for (const [i, height] of upper) {
        const rows = slot === 4342 || slot === 4344 ? 2 : rytirska ? 1 : slot === 199 ? 4 : 2;
        expect(floorCount(height)).toBe(rows);
        const j = position[3*(i+1)+1] === top ? i + 1 : i + 3;
        expect(position[3*j+1]).toBe(top);
        const from = extra[4*i+1], to = extra[4*j+1];
        expect(from).toBeGreaterThan(3.6);
        const pitch = (height - FLOOR_H) / rows;
        const level = v => bottom + (top - bottom) * (v - from) / (to - from);
        expect(level(FLOOR_H + .6 * Math.min(3.9, pitch) / FLOOR_H)).toBeGreaterThan(Math.max(...ys));
        expect(level(FLOOR_H + (rows - 1) * pitch + 2.9 * Math.min(3.9, pitch) / FLOOR_H)).toBeLessThan(top);
      }
      const wrongTile = { ...house, iprRoof };
      buildTileQuadrants([wrongTile], () => false, mx, mz + 500);
      expect(wrongTile.ledges).toBeUndefined();
      return;
    }
    if (slot === 383) {
      const scale = Math.min(fh, 3.9) / FLOOR_H;
      expect(house.base + FLOOR_H + 2.9 * scale).toBeLessThan(Math.min(...ys));
      expect(house.base + FLOOR_H + fh + .6 * scale).toBeGreaterThan(Math.max(...ys));
      expect(house.base + FLOOR_H + fh + 2.9 * scale).toBeLessThan(iprRoof.eave);
      return;
    }
    expect(house.base + FLOOR_H + fh + 2.75 * fh / FLOOR_H).toBeLessThan(Math.min(...ys));
    expect(house.base + FLOOR_H + 2 * fh + .6 * fh / FLOOR_H).toBeGreaterThan(Math.max(...ys));
    expect(house.base + FLOOR_H + 2 * fh + 2.9 * fh / FLOOR_H).toBeLessThan(iprRoof.eave);
  });

  it('na původní uliční římse lze viset i přeručkovat oběma směry', ({ onTestFinished }) => {
    const b = { ...house, iprRoof };
    buildTileQuadrants([b], () => false, mx, mz);
    const ledges = Array.from({ length: count }, (_, i) => ({
      y: Math.fround(b.ledges[i*9]), p: Float32Array.from(b.ledges.slice(i*9+1, i*9+9)),
    }));
    const c = new Collision({ bbox: JSON.parse(readFileSync('public/data/world/index.json')).bbox, heightAt, water: { pool: () => 0 } }, { walls: [], deckAt: () => null });
    c.addTile(key, placed.map(o => o === house ? { ...o, ledges } : o));
    for (const { p, y } of ledges) {
      expect(c.groundAt((p[0]+p[2]+p[4]+p[6])/4, (p[1]+p[3]+p[5]+p[7])/4, y).y).toBe(y);
    }
    const tested = rytirska || slot === 1226 || slot === 2514 || slot === 383 || slot === 4381 ? ledges :
      [ledges[slot === 4027 || slot === 199 ? 0 : slot === 198 ? 5 : 9]];
    for (const [k, { p, y }] of tested.entries()) {
      const a = Math.atan2(p[7] - p[5], p[4] - p[6]);
      const x = (p[4]+p[6])/2 - .4*Math.sin(a), z = (p[5]+p[7])/2 - .4*Math.cos(a);
      let side = 0;
      const player = new Player({
        pressed: () => false, isDown: key => key === 'Space', axis: key => key === 'KeyA' ? -side : 0,
      }, c);
      onTestFinished(() => player.avatar.dispose());
      player.spawn(x, z, a);
      player.pos.y = y - 1.7;
      player.onGround = false;
      player.update(1 / 60, a);
      expect(player.moveState).toBe('hang');
      const start = player.pos.clone();
      for (side of [1, -1]) {
        const frames = slot === 4344 && k === 4 ? 12 : slot === 4342 && k === 3 ? 20 : 30;
        for (let frame = 0; frame < frames; frame++) player.update(1 / 60, a);
        expect(player.moveState).toBe('shimmy');
        expect(player.pos.distanceTo(start)).toBeCloseTo(side === 1 ? frames / 60 : 0, 5);
      }
    }
  });

  if (slot === 383 || slot === 2514) {
    it('vrátí skutečný obrys souseda jen při všech protisměrných hranách a jednoznačných kotvách', () => {
      const full = detail.find(b => b.id === wing), box = far.find(b => b.id === wing);
      const neighbours = collectIprLodNeighbours(detail, [house.rec]);
      const owners = new Map([[id, house.rec]]);
      const restored = restoreIprLodSeams(far, neighbours, owners).get(wing);
      const dorfler = slot === 2514;
      expect(ring(restored)).toEqual(dorfler ? ring(full.p).reverse() : ring(full.p));
      expect(ringArea(ring(restored))).toBeGreaterThan(0);
      const overlap = p => multiArea(pc.intersection([ring(p)], [ring(house.rec.p)]));
      expect(overlap(box.p)).toBeCloseTo(dorfler ? 43.06112 : 181.1023, 3);
      expect(overlap(restored)).toBe(0);
      const path = dorfler ? ring(restored).slice(11, 15).reverse() : ring(full.p).slice(14, 17).reverse();
      const owner = ring(house.rec.p);
      expect(dorfler ? owner.slice(5) : [owner.at(-1), owner[0], owner[1]]).toEqual(path);
      const shift = (b, at = 0) => ({ ...b, p: b.p.map((x, i) => i === at ? x + .1 : x) });
      for (const at of dorfler ? [10, 12, 14, 16] : [0, 2, house.rec.p.length - 2]) {
        expect(restoreIprLodSeams(far, neighbours, new Map([[id, shift(house.rec, at)]])).has(wing)).toBe(false);
      }
      const ambiguous = new Map([...owners, [42, { ...house.rec, id: 42 }]]);
      expect(restoreIprLodSeams(far, neighbours, ambiguous).has(wing)).toBe(false);
      expect(restoreIprLodSeams(far, neighbours, new Map()).has(wing)).toBe(false);
      expect(restoreIprLodSeams([...far, box], neighbours, owners).has(wing)).toBe(false);
      expect(restoreIprLodSeams(far.map(b => b === box ? shift(b) : b), neighbours, owners).has(wing)).toBe(false);
      expect(restoreIprLodSeams(far, new Map([[wing, shift(full).p]]), owners).has(wing)).toBe(false);
      expect(collectIprLodNeighbours([...detail, full], [house.rec]).has(wing)).toBe(false);
      expect(collectIprLodNeighbours([{ ...full, id: wing + 2 ** 32 }], [house.rec]).has(wing)).toBe(false);
      expect(restoreIprLodSeams(far.filter(b => b.id !== id), neighbours, owners).has(wing)).toBe(false);
      expect(collectIprLodNeighbours([{ ...full, holes: [full.p] }], [house.rec]).has(wing)).toBe(false);
      const courtId = 173673076;
      if (dorfler) {
        const court = detail.find(b => b.id === courtId), reduced = far.find(b => b.id === courtId);
        const fixed = restoreIprLodSeams(far, neighbours, owners).get(courtId);
        expect(ring(fixed)).toEqual([...ring(reduced.p).slice(0, 2), ring(court.p)[5], ...ring(reduced.p).slice(2)]);
        expect(ring(fixed).slice(2, 5)).toEqual(ring(restored).slice(0, 3).reverse());
        expect(ring(fixed).slice(0, 2)).toEqual(ring(restored).slice(9, 11).reverse());
        expect(pc.intersection([ring(fixed)], [ring(restored)])).toHaveLength(0);
        const missing = new Map(neighbours);
        missing.delete(courtId);
        // Na druhé straně domu zůstává nezávislá obnova společné tětivy.
        for (const result of [
          restoreIprLodSeams(far, missing, owners),
          restoreIprLodSeams([...far, reduced], neighbours, owners),
          restoreIprLodSeams(far, new Map(neighbours).set(courtId, shift(court, 10).p), owners),
          restoreIprLodSeams(far.map(b => b === reduced ? shift(b) : b), neighbours, owners),
        ]) expect([...result.keys()]).toEqual([173673208]);
      }
      const list = far.filter(b => b.id === id || b.id === wing || (dorfler && b.id === courtId)).map(b => {
        const { top, base } = levels(b);
        return { b: { ...b, h: top - base }, base, tx, tz };
      });
      const g = buildLodGeometry(list, heightAt, true, new Map([[id, { ...house, iprRoof }]]), neighbours);
      const cap = [];
      for (let i = 0; i < g.position.length; i += 3) {
        if (g.position[i+1] === Math.fround(levels(box).top) && g.normal[i+1] === 1) cap.push([g.position[i], g.position[i+2]]);
      }
      expect(cap).toEqual(ring(restored));
      expect(buildLodGeometry(list, heightAt, true, undefined, neighbours)).toEqual(buildLodGeometry(list, heightAt, true));
    });
  } else if (slot === 3904) it('obnoví konkrétní opsaný obdélník mezi dvěma aktivními domy, včetně opačného vinutí', () => {
    const selected = detail.filter(b => b.id === id || b.id === 93062);
    const owners = new Map(selected.map(b => [b.id, b]));
    const neighbours = collectIprLodNeighbours(detail, selected);
    const full = detail.find(b => b.id === wing), box = far.find(b => b.id === wing);
    const restored = restoreIprLodSeams(far, neighbours, owners).get(wing);
    expect(ring(restored)).toEqual(ring(full.p).reverse());
    expect(ringArea(ring(restored))).toBeGreaterThan(0);
    for (const b of selected) {
      const overlap = p => multiArea(pc.intersection([ring(p)], [ring(b.p)]));
      expect(overlap(box.p)).toBeGreaterThan(5);
      expect(overlap(restored)).toBe(0);
      const r = ring(restored), s = ring(b.p);
      expect(r.some(([x,z], i) => s.some(([u,v], j) => x === s[(j+1)%s.length][0] && z === s[(j+1)%s.length][1]
        && u === r[(i+1)%r.length][0] && v === r[(i+1)%r.length][1]))).toBe(true);
      expect(restoreIprLodSeams(far, neighbours, new Map([[b.id,b]])).has(wing)).toBe(false);
    }
    const shifted = b => ({ ...b, p: b.p.map((x, i) => i ? x : x + .1) });
    expect(restoreIprLodSeams(far.map(b => b === box ? shifted(b) : b), neighbours, owners).has(wing)).toBe(false);
    expect(restoreIprLodSeams(far, new Map([[wing, shifted(full).p]]), owners).has(wing)).toBe(false);
    expect(restoreIprLodSeams([...far, box], neighbours, owners).has(wing)).toBe(false);
    expect(collectIprLodNeighbours([...detail, full], selected).has(wing)).toBe(false);
    const list = far.filter(b => [wing, id, 93062].includes(b.id)).map(b => {
      const { top, base } = levels(b);
      return { b: { ...b, h: top - base }, base, tx: -3, tz: -1 };
    });
    const active = new Map(selected.map(b => {
      const info = levels(b);
      return [b.id, { ...info, iprRoof: fitIprRoof(b, roofs.get(b.id === id ? 3904 : 3890), info.base) }];
    }));
    const g = buildLodGeometry(list, heightAt, true, active, neighbours);
    const top = Math.fround(levels(box).top);
    const cap = [];
    for (let i = 0; i < g.position.length; i += 3) {
      if (g.position[i+1] === top && g.normal[i+1] === 1) cap.push([g.position[i], g.position[i+2]]);
    }
    expect(cap).toEqual(ring(restored));
    expect(buildLodGeometry(list, heightAt, true, undefined, neighbours)).toEqual(buildLodGeometry(list, heightAt, true));
  });

  describe('pomalý příchod IPR', () => {
    let exchange;
    beforeEach(async ({ onTestFinished }) => {
      let messages = [], ended = false;
      const { worker, send: post, isCurrent } = isolatedWorkerSelf({ push: m => messages.push(m) });
      vi.stubGlobal('crypto', webcrypto);
      vi.stubGlobal('self', worker);
      onTestFinished(() => { ended = true; exchange = undefined; vi.restoreAllMocks(); vi.unstubAllGlobals(); });
      let release;
      const gate = new Promise(resolve => { release = resolve; });
      vi.stubGlobal('fetch', async path => {
        if (path === 'roads.bin') return new Response(null, { status: 404 });
        if (path === 'ipr-3d/' + file) await gate;
        return new Response(read(path));
      });
      // První požadavek vyprší před doručením BIN. Výpočet a výměna běží v reálném workeru.
      // Náhradu smí spotřebovat jen vlastní worker, ne opožděný z předchozího scénáře.
      const cache = await import('../../src/world/iprTileCache'), wait = cache.waitForIpr;
      let skipped = false;
      vi.spyOn(cache, 'waitForIpr').mockImplementation(first => {
        if (skipped || !isCurrent()) return wait(first);
        skipped = true;
        return Promise.resolve();
      });
      await importWorldWorker();
      const send = (t, options) => {
        expect(ended).toBe(false);
        post({ t, tx, tz, ...options });
      };
      const next = async type => {
        const msg = await vi.waitUntil(() => messages.find(
          m => m.t === type || /error$/i.test(m.t)), { timeout: 3000, interval: 5 });
        expect(msg.t, msg.message).toBe(type);
        messages = [];
        return msg;
      };
      send('init', { dataUrl: '', terrain, terrainSha, base: read('world/base.bin'), manifest });
      send('tile');
      const first = await next('tile');
      const index = detail.indexOf(house.rec);
      const strips = Array.from({ length: first.ledges.length / 10 }, (_, i) => first.ledges.slice(10*i, 10*i+10));
      const owned = strips.filter(s => s[0] === index);
      const old = { ...house };
      buildTileQuadrants([old], () => false, mx, mz);
      expect(owned).toHaveLength(count);
      expect(owned.flatMap(s => [...s.slice(1)])).toEqual(old.ledges.map(Math.fround));
      expect(first.flats.includes(index)).toBe(false);
      const selected = JSON.parse(readFileSync('src/data/iprBuildingTiles.json'))[file].map(o => o.id);
      const permanent = rytirska ? [2850988, 30279219, 27859077, 30824387, 27859062] : key === '-1,-1' ? [27820694, 141898351] : [id];
      const additions = {
        '-3,-1': [5651348, 77397, 31543533, 30808710, 29168890, 26426952, 74162],
        '-3,0': [518304500, 512579220, 30789603, 60020, 73769, 73783, 29169107, 30790254, 5651356, 69196, 30325707],
        '-2,-1': [28269723, 511467471, 30872470],
        '0,0': [2318351, 173673120, 128154, 34114711, 31776867, 27909063, 12549009, 5120077, 31776143, 5117185, 173673013, 173673110, 173673227, 927257805, 585128463],
        '-1,-1': [27820566, 37086978, 37086992, 27820567, 27859076, 640315982, 37086981, 30825236, 37052860, 27820478, 67242, 27820691, 37052876, 30825681, 30123528, 27820693],
        '-1,0': [2850989, 37086054, 27820578, 2318356, 173673070],
        '0,1': [31516049, 68416, 4265915, 30158147, 27909228, 27851038, 30158144, 5912240, 27850912, 30247535, 30249558, 30745816],
      };
      permanent.push(...(additions[key] ?? []));
      expect(strips.some(s => !permanent.includes(detail[s[0]].id) && selected.includes(detail[s[0]].id))).toBe(false);
      // Stejný worker čeká na BIN až do kontroly první podoby dlaždice.
      exchange = { first, release, next, send };
    }, 15000);

    it('zachová pásy při výměně sítě i návratu, ostatní dočasné římsy nevydá', async () => {
      const { first, release, next, send } = exchange;
      release();
      const { near } = await next('iprUpgrade');
      expect(near[q].index.length).not.toBe(first.geo[q].index.length);
      send('iprApplied', { key, ok: true });
      send('drop');
      send('tile');
      const again = await next('tile');
      expect(again.ledges).toEqual(first.ledges);
      expect(again.arcades).toEqual(first.arcades);
      expect(again.shops).toEqual(first.shops);
      expect(again.passages).toEqual(first.passages);
      expect(again.flats).toEqual(first.flats);
      expect(again.geo[q].position.every((v, i) => v === near[q].position[i])).toBe(true);
      expect(again.geo[q].position.length).toBe(near[q].position.length);
    }, 15000);
  });
});
