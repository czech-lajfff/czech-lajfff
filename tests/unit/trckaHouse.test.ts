import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeLod, decodeTile } from '../../src/data/worldCodec.mjs';
import { ARCADE_H, arcadeOpenings, arcadeSegments } from '../../src/world/arcades';
import {
  ARCADE_WALL, buildLodGeometry, buildTileGeometry, buildWalkableRoofSupport,
  markArcades, markShopEdges, type PlacedBuilding,
} from '../../src/world/buildingGeometry';
import { BAY_W, FLOOR_H, floorCount, wallRuns } from '../../src/world/facade';
import { shopFrontsForRing } from '../../src/world/shopFrontPlan';
import { arcadeTrim } from '../../src/world/ultra/arcadeTrim';
import { TRCKA, TRCKA_EAVE, trckaPlaster } from '../../src/world/trckaHouse';

const data = (file: string) => Uint8Array.from(readFileSync('public/data/world/'+file+'.bin')).buffer;
const tile = decodeTile(data('t_0_0'));
const base = 7.4;
const placed = tile.buildings.map(rec => ({ rec, base, top: base+rec.h+0.5 })) as PlacedBuilding[];
markShopEdges(placed,tile.pois,[],tile.roads);
markArcades(placed,tile.roads);
const info = placed.find(h => h.rec.id === TRCKA)!;
const p = info.rec.p;
const near = buildTileGeometry([info],()=>false)!;
const b = decodeLod(data('lod')).tiles.find(t => !t.tx && !t.tz)!.buildings.find(h => h.id === TRCKA)!;
const far = buildLodGeometry([{ b,base,tx:0,tz:0 }],undefined,true)!;

it('u Jednorožce zůstává podloubí, zadní výloha i plán provozovny na odskoku', () => {
  const arc = info.arcades!;
  expect(arc.map(a => a.edge)).toEqual([13]);
  const { walls } = arcadeOpenings(p,arc);
  expect(arcadeSegments(p,arc[0],walls[0]).piers).toHaveLength(6);
  const plans = shopFrontsForRing(p,wallRuns(p),info.shopPoints!,arc,[],info.shopFullRuns);
  for (const code of [plans.backs.get(arc[0]),plans.walls.get(11)]) {
    expect(code).toBeDefined();
    const wall = [];
    for (let k = 0; k < near.position.length/3; k++) if (near.extra[4*k+2] === code) wall.push(near.position[3*k+1]-base);
    expect(wall.length).toBeGreaterThanOrEqual(4);
    expect(Math.max(...wall)).toBeCloseTo(ARCADE_H);
    expect(Math.min(...wall)).toBeLessThan(0);
  }
});

it('tři řady oken na sedmi a dvou osách, štuky s výškou pro útlum lamp', () => {
  for (const count of [7,2]) {
    const corners = [];
    for (let k = 0; k < near.position.length/3; k++) {
      const w = near.extra[4*k+2], y = near.position[3*k+1]-base;
      if (Math.abs(w-count*BAY_W) < 0.001 && near.normal[3*k] < -0.9 && y>4) {
        corners.push(y);
        // Vstup do uh2 ve facadeShader pro původní #e1cfb9 s jediným svislým sloupkem.
        const [r,g,b] = near.color.subarray(3*k,3*k+3);
        expect([r+3*b,g]).toEqual([564,159]);
      }
      if (Math.abs(w-ARCADE_WALL)<0.001 && y>4) expect(near.extra[4*k+1]).toBeCloseTo(y,4);
    }
    expect(corners).toHaveLength(count*3*4);
    const levels = [...new Set(corners)].sort((a,b)=>a-b);
    expect(levels).toHaveLength(6);
    expect(levels[5]-levels[4]).toBeLessThan(levels[1]-levels[0]);
  }
});

it('kresba oken zachová rozteč příček a nad horní řadou už lampy nesvítí', () => {
  // Skutečná výška, kreslené patro, odchylka výšky pro lampy od skutečné.
  const edges = [
    [5.22,1,-1.06], [8.14,1,-2.10],
    [9.78,3,0.98], [12.52,3,0.12],
    [14.58,4,-0.52], [16.62,4,-0.68],
  ];
  const counts = edges.map(() => 0);
  for (let k = 0; k < near.position.length/3; k++) {
    const y = near.position[3*k+1]-base, width = near.extra[4*k+2];
    if (near.normal[3*k] >= -0.9 || y <= 4 || ![7,2].some(n => Math.abs(width-n*BAY_W)<0.001)) continue;
    const edge = edges.findIndex(([height]) => Math.abs(y-height)<0.001);
    expect(edge).toBeGreaterThanOrEqual(0);
    counts[edge]++;
    const [,floor,error] = edges[edge];
    const v = near.extra[4*k+1], eave = near.extra[4*k+3];
    const pitch = (eave-FLOOR_H)/floorCount(eave);
    expect(pitch).toBeCloseTo(FLOOR_H,5);
    expect(v-floor*pitch).toBeCloseTo(edge%2 ? 2.74 : 0.86,4);
    expect(v-y).toBeCloseTo(error,4);
    if (edge === 3) expect(Math.abs(v-y)).toBeLessThan(0.2);
    if (edge === 5) expect(Math.exp(-(((v-4)/5.5)**2))).toBeLessThan(0.01);
  }
  expect(counts).toEqual([18,18,18,18,18,18]);
});

it('v obou úrovních zachová odskok, čtyři vrcholy a rozpočet', () => {
  for (const [g,limit] of [[near,1500],[far,200]] as const) {
    expect(g.index.length/3).toBeLessThanOrEqual(limit);
    expect(g.extra.every(Number.isFinite)).toBe(true);
    const peaks = new Set<number>();
    for (let i = 0; i < g.position.length; i+=3) {
      const [x,y,z] = g.position.subarray(i,i+3);
      if (g.normal[i] > -0.8) continue;
      const rise = y-base-TRCKA_EAVE;
      if (x < 58 && (Math.abs(rise-3.66)<0.001 || Math.abs(rise-3.68)<0.001)) peaks.add(Math.round(z));
      if (z > 17 && Math.abs(rise-3.11)<0.001) peaks.add(Math.round(z));
    }
    expect(peaks.size).toBe(4);
  }
});

it('střecha přesně pokrývá obrys včetně dvora a sedí na pochozích plochách', () => {
  const walk = buildWalkableRoofSupport(info)!;
  let area = 0, footprint = 0;
  for (let i = 0; i < p.length; i+=2) {
    const j = (i+2)%p.length;
    footprint += (p[i]*p[j+1]-p[j]*p[i+1])/2;
  }
  for (let i = 0; i < walk.length; i+=9) {
    const [x,,z,a,,b,u,,v] = walk.subarray(i,i+9);
    const f = ((b-z)*(u-x)-(a-x)*(v-z))/2;
    expect(f).toBeGreaterThan(0);
    area += f;
  }
  expect(area).toBeCloseTo(Math.abs(footprint),2);
  for (const g of [near,far]) {
    const verts = new Set<string>();
    for (let i=0;i<g.position.length;i+=3) if (g.normal[i+1]>0.05) verts.add(g.position.subarray(i,i+3).join());
    for (let i=0;i<walk.length;i+=3) expect(verts.has(walk.subarray(i,i+3).join())).toBe(true);
  }
});

it('v Ultra má líc všech oblouků stejnou omítku jako průčelí a ostění jen její stín', () => {
  const geo = arcadeTrim([{ house: info, span: info.arcades![0] }]);
  const paint = geo.attributes.color.array;
  const face = trckaPlaster.toArray().map(c => Math.round(c * 255));
  const colours = new Set<string>();
  for (let i=0; i<paint.length; i+=3) colours.add(paint.slice(i,i+3).join(','));
  expect(colours).toEqual(new Set([face.join(','),face.map(c => Math.round(c * 0.9)).join(',')]));
  geo.dispose();
});

it('parapety v obou patrech vystupují i na ustupujícím křídle', () => {
  for (const y of [5.22, 9.78]) {
    let top = 0;
    for (let i = 1; i < near.position.length; i += 3)
      if (Math.abs(near.position[i] - base - y + 0.08) < 0.001 && near.normal[i] > 0.99) top++;
    expect(top).toBe(9 * 4);
  }
});
