import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeLod, decodeTerrain, decodeTile, unpackWorldSync } from '../../src/data/worldCodec.mjs';
import { sampleHeight } from '../../src/world/heightfield';
import { LAZANSKY } from '../../src/world/lazanskyPalace';
import { TRCKA } from '../../src/world/trckaHouse';
import { ARCADE_WALL, customLodPlan, buildLodGeometry, buildTileGeometry, buildWalkableRoofSupport, type PlacedBuilding } from '../../src/world/buildingGeometry';
import { TYN_SCHOOL } from '../../src/world/tynSchool';
import { gableFrames } from '../../src/world/ultra/gableFrames';
import { BAY_W, GABLE_STYLE, STYLE_FLAG } from '../../src/world/facade';

const tile = decodeTile(unpackWorldSync(readFileSync('public/data/world/t_0_-1.bin')));
const rec = tile.buildings.find(b => b.id === TYN_SCHOOL)!;
const info = { rec, base: 0, top: rec.h } as PlacedBuilding;
const near = buildTileGeometry([info], () => false)!;
const terrain = decodeTerrain(readFileSync('public/data/terrain.bin'));
const lod = decodeLod(Uint8Array.from(readFileSync('public/data/world/lod.bin')).buffer);
const foot = (p: ArrayLike<number>) => Math.min(...Array.from({ length: p.length/2 },
  (_,i) => sampleHeight(terrain,p[2*i],p[2*i+1])));
const overview = (id: number, tx: number, tz: number) => {
  const b = lod.tiles.find(t => t.tx === tx && t.tz === tz)!.buildings.find(h => h.id === id)!;
  return { b,base:foot(customLodPlan(id) ?? b.p),tx,tz };
};

it.each([[TYN_SCHOOL,0,-1],[TRCKA,0,0],[LAZANSKY,-2,1]])('dům %i má v obou úrovních stejnou patu na skutečném terénu', (id,tx,tz) => {
  const t = decodeTile(unpackWorldSync(readFileSync(`public/data/world/t_${tx}_${tz}.bin`)));
  const house = t.buildings.find(h => h.id === id)!;
  expect(overview(id,tx,tz).base).toBeCloseTo(foot(house.p),5);
});

it('Týnská škola má v obou úrovních i pro chůzi stejné dva hřebeny a čtyři okapové hrany', () => {
  const base = foot(rec.p);
  const house = { ...info,base,top:base+rec.h };
  const detail = buildTileGeometry([house],()=>false)!;
  const far = buildLodGeometry([overview(TYN_SCHOOL,0,-1)],undefined,true)!;
  const ridges = (p: Float32Array) => {
    const points = new Set<string>();
    for (let i = 0; i < p.length; i += 3) if (Math.abs(p[i+1]-base-15.28) < 0.001)
      points.add([p[i],p[i+2]].map(n => n.toFixed(2)).join(','));
    return points;
  };
  const walk = buildWalkableRoofSupport(house)!;
  expect(ridges(walk).size).toBe(4);
  expect(ridges(detail.position)).toEqual(ridges(walk));
  expect(ridges(far.position)).toEqual(ridges(walk));
  let area = 0, slopes = 0;
  for (let i = 0; i < walk.length; i += 9) {
    const [x,y,z,u,v,w,a,b,c] = walk.subarray(i,i+9);
    const projected = ((w-z)*(a-x)-(u-x)*(c-z))/2;
    expect(projected).toBeGreaterThan(0);
    area += projected;
    expect(Math.min(y,v,b)-base).toBeCloseTo(11.17, 3);
    if (Math.max(y,v,b)-base > 12) slopes++;
  }
  expect(slopes).toBe(10); // čtyři sedlové plochy po dvou trojúhelnících a dvě zakončení za štíty
  let footprint = 0;
  const p = rec.p;
  for (let i = 0; i < p.length; i += 2) {
    const j = (i+2)%p.length;
    footprint += (p[i]*p[j+1]-p[j]*p[i+1])/2;
  }
  expect(area).toBeCloseTo(Math.abs(footprint), 2);
});

it('do náměstí vede šest oken v jedné řadě, nad ní jsou dvě stejně vysoké koruny štítů', () => {
  const panes = new Set<number>(), peaks = new Set<number>();
  for (let k = 0; k < near.position.length/3; k++) {
    const x = near.position[k*3], y = near.position[k*3+1];
    if (x > 50) continue;
    if (Math.abs(near.extra[4*k+2]-7*BAY_W) < 0.001 && near.normal[3*k] < -0.9) {
      expect(y).toBeGreaterThan(4.7);
      expect(y).toBeLessThan(7.3);
      panes.add(x);
    }
    if (y > 15.6) peaks.add(x);
  }
  expect(panes.size).toBe(12);
  expect(peaks.size).toBe(2);
  expect(Math.max(...near.position.filter((_,i) => i%3===1))).toBeLessThan(16);
});

it('na svahu se horní hrana zdi drží u okapu, i když je zadní část pozemku výše', () => {
  const g = buildTileGeometry([{ ...info, top: rec.h+1.15 }], () => false)!;
  const corner: number[] = [];
  for (let i = 0; i < g.position.length; i += 3) {
    if (g.position[i] === rec.p[2] && g.position[i+2] === rec.p[3] && g.normal[i+2] < -0.8)
      corner.push(g.position[i+1]);
  }
  expect(Math.max(...corner)).toBeCloseTo(11.17, 3);
});

it('omítka, římsy i makovice nesou pro lampy skutečnou výšku nad patou školy', () => {
  const base = 7.4;
  const g = buildTileGeometry([{ ...info, base, top: base+rec.h }], () => false)!;
  const [x,z,u,v] = rec.p, length = Math.hypot(x-u,z-v);
  const frames = gableFrames(g.position, g.normal, g.extra, g.index);
  const rows = new Set<number>();
  for (let i = 0; i < g.position.length; i += 3) {
    const y = g.position[i+1]-base;
    const depth = ((g.position[i]-x)*(v-z)+(g.position[i+2]-z)*(x-u))/length;
    if (depth < -0.01 || y < 3.65) continue;
    const j = i/3*4;
    if (g.extra[j+2] > 1 || g.normal[i+1] > 0.1 && g.extra[j+1] <= -1) continue; // sklo a krytina
    expect(g.extra[j+2]).toBeCloseTo(ARCADE_WALL, 4);
    expect(g.extra[j+1]).toBeCloseTo(y, 4);
    expect(g.extra[j+3]).toBeGreaterThanOrEqual(GABLE_STYLE*STYLE_FLAG);
    expect(frames?.main[j+3] ?? 0).toBe(0);
    rows.add(Math.floor(y));
  }
  expect([...rows]).toEqual(expect.arrayContaining([3,5,8,11,13,15]));
});

it('šest úzkých parapetů školy má pod okny vodorovnou horní plochu', () => {
  let top = 0;
  for (let i = 1; i < near.position.length; i += 3)
    if (Math.abs(near.position[i] - 4.74) < 0.001 && near.normal[i] > 0.99) top++;
  expect(top).toBe(6 * 4);
});
