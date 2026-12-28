import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeBase, decodeLod, decodeTile } from '../../src/data/worldCodec.mjs';
import { buildTileGeometry, buildLodGeometry, facadeRoofHeight, buildingStyle, markArcades } from '../../src/world/buildingGeometry';
import { BARRACKS, BARRACKS_PLAN, JOSEPH, josephAnnex } from '../../src/world/republicSquare';

import { NIGHT_MODEL_PANE } from '../../src/world/shopRooms';
import { OPUKA_WALL } from '../../src/world/opukaWall';
import { type PortalMesh } from '../../src/world/portalParts';
import { letnaChateau } from '../../src/world/letnaChateau';
import { addSchierPortal } from '../../src/world/schierPortal';
import { strakaRoof } from '../../src/world/strakaAcademy';
import { drawTollhouse } from '../../src/world/tollhouse';
import { tollhouse } from '../../src/world/tollhousePlan';
import { passagePlanner } from '../../src/world/passagePlan';
import { isBuildingPassage } from '../../src/world/passageRoad';

const tile = decodeTile(readFileSync('public/data/world/t_1_-1.bin'));
const lod = decodeLod(readFileSync('public/data/world/lod.bin')).tiles.find(t => t.tx === 1 && t.tz === -1)!;

it('z obou částí sv. Josefa je nízký přístavek jen u náměstí', () => {
  for (const list of [tile.buildings,lod.buildings]) {
    const parts = list.filter(b => b.id === 31696345);
    expect(parts).toHaveLength(2);
    expect(parts.filter(josephAnnex)).toHaveLength(1);
  }
});

it('průčelí v obou detailech sledují skutečný obrys a vejdou se do rozpočtu', () => {
  let total = 0;
  for (const id of [BARRACKS,JOSEPH]) {
    const rec = tile.buildings.find(b => b.id === id)!;
    if (id === BARRACKS) expect(rec.p).toEqual(BARRACKS_PLAN);
    const b = lod.buildings.find(b => b.id === id)!;
    const near = buildTileGeometry([{rec,base:0,top:rec.h}],()=>false)!;
    const far = buildLodGeometry([{b,base:0,tx:1,tz:-1}],undefined,true)!;
    expect(buildingStyle(rec).roofShape).toBe(id === JOSEPH ? "gabled" : "hipped");
    expect(facadeRoofHeight(rec)).toBeGreaterThan(4);
    total += near.index.length/3;
    expect(far.index.length).toBeLessThan(near.index.length);
    for (const mesh of [near,far]) expect(mesh.position.every(Number.isFinite)).toBe(true);
  }
  expect(total).toBeLessThanOrEqual(6000);
});


it('v každém okně vlastního modelu má sklo stálý klíč světla', () => {
  expect(Math.abs(NIGHT_MODEL_PANE - OPUKA_WALL)).toBeGreaterThan(0.1);
  const academy = decodeTile(readFileSync('public/data/world/t_-2_-2.bin')).buildings.find(b => b.id === 456174853)!;
  const keys = (draw: (mesh: PortalMesh) => void) => {
    const extra: number[][] = [], panes = new Set<string>();
    draw({
      setColor() {},
      vert(_x, _y, _z, _nx, _ny, _nz, u, v, code, span) { return extra.push([u,v,code,span ?? 0])-1; },
      tri(a,b,c) {
        const key = extra[a];
        if (![a,b,c].some(i => extra[i][2] === NIGHT_MODEL_PANE)) return;
        expect(key[2]).toBe(NIGHT_MODEL_PANE);
        expect(extra[b]).toEqual(key);
        expect(extra[c]).toEqual(key);
        expect(Number.isInteger(key[0])).toBe(true);
        expect(Number.isInteger(key[1]) && key[1] <= -2).toBe(true);
        expect(key[3]*20).toBeCloseTo(Math.round(key[3]*20), 8);
        panes.add(key.join(','));
      },
    });
    return panes.size;
  };
  expect(keys(g => letnaChateau(g,40))).toBeGreaterThan(20);
  expect(keys(g => addSchierPortal(g,13,'near'))).toBe(1);
  expect(keys(g => drawTollhouse(g,tollhouse))).toBe(4);
  expect(keys(g => strakaRoof(g,academy,8,8+academy.h))).toBeGreaterThan(20);
  expect(keys(g => letnaChateau(g,40,[0,-2]))).toBe(0);
  expect(keys(g => drawTollhouse(g,tollhouse,[-2,-1]))).toBe(0);

  for (const [id,count] of [[BARRACKS,35],[JOSEPH,0]]) {
    const rec = tile.buildings.find(b => b.id === id)!;
    const geometry = buildTileGeometry([{rec,base:0,top:rec.h}],()=>false)!;
    const panes = new Set<string>();
    for (let i=0;i<geometry.extra.length;i+=4) if (geometry.extra[i+2] === NIGHT_MODEL_PANE) {
      panes.add(geometry.extra.slice(i,i+4).join(','));
    }
    expect(panes.size).toBe(count);
  }
});

it('světla a nová průčelí nepřekrývají průchod ani podloubí ve vydaných datech', () => {
  const base = decodeBase(readFileSync('public/data/world/base.bin'));
  const plan = passagePlanner(base.passages.filter(isBuildingPassage), () => 0);
  const sites = [
    ['1_-1', [BARRACKS, JOSEPH]],
    ['0_-2', [25401471]],
    ['-1_-1', [479284826]],
    ['-2_-1', [tollhouse, 481427430, 481427429, 754257849]],
    ['-2_-2', [456174853, 754257850]],
  ] as const;
  for (const [key, ids] of sites) {
    const data = decodeTile(readFileSync(`public/data/world/t_${key}.bin`));
    const placed = data.buildings.map(rec => ({ rec, base: 0, top: rec.h, arcades: undefined }));
    markArcades(placed, data.roads);
    for (const id of ids) {
      const parts = placed.filter(b => b.rec.id === id);
      expect(parts.length, String(id)).toBeGreaterThan(0);
      for (const {rec,arcades} of parts) {
        expect(arcades, String(id)).toBeUndefined();
        expect(plan([rec.p, ...(rec.holes ?? [])]), String(id)).toBeUndefined();
      }
    }
  }
});
