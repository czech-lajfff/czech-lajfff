// Dům se známou kótou v ní vždy skončí (#1419): v detailu, v LOD, při chůzi a pro všechny vydané kóty.
import { readdirSync, readFileSync } from 'node:fs';
import { afterAll, describe, expect, it } from 'vitest';
import { TUSCAN } from '../../src/world/tuscanPalace';
import { ARCHBISHOP } from '../../src/world/archbishopPalace';
import { COLLOREDO, colloredoRoof } from '../../src/world/colloredoPalace';
import { COVER } from '../../src/world/roofDetails';
import { decodeTerrain, decodeTile, unpackTerrainSync, unpackWorldSync } from '../../src/data/worldCodec.mjs';
import type { BuildingRec } from '../../src/data/types';
import { buildLodGeometry, buildTileGeometry, buildWalkableRoofSupport, facadeRoofHeight, type PlacedBuilding } from '../../src/world/buildingGeometry';
import { LADIES_TERRACES } from '../../src/world/castle/castlePlan';
import { PORTICO } from '../../src/world/castle/porticoPlan';
import { INSURANCE_PORTAL } from '../../src/world/insurancePortal';
import { BURGRAVE } from '../../src/world/vysehradBurgrave';
import { PRACHARNA } from '../../src/world/pracharna';
import { PETRIN_CHURCH } from '../../src/world/petrinChurch';
import { RICHTER_PORTICO } from '../../src/world/richterPortico';
import { THEATRE } from '../../src/world/vinohradyPlan';
import { SCHIER_PORTAL } from '../../src/world/schierPortal';
import { MORZIN } from '../../src/world/morzinPalace';
import { LICHTENSTEIN_ARCADE } from '../../src/world/surveyedFacade';
import { publishedHeights, raise } from '../lib/roof-heights';

const topOf = (position: ArrayLike<number>) => { let y = -Infinity; for (let i = 1; i < position.length; i += 3) y = Math.max(y, position[i]); return y; };
/** nejstrmější plocha střechy (°): sahá k vrcholu domu, je vysoká aspoň 0,2 m (menší jsou jen odřezky v rozích) a není svislá jako zeď */
const hasRoofCover = (extra: Float32Array, vertex: number) => {
  const mark = extra[vertex * 4 + 2];
  return mark >= COVER.tile && mark <= COVER.copper;
};
const hasMorzinRoof = (extra: Float32Array, vertex: number) => extra[vertex * 4 + 3] <= -1;

function steepest(g: ReturnType<typeof buildTileGeometry>, h: number, markedRoof?: typeof hasRoofCover): number {
  let max = 0;
  if (g) for (let i = 0; i < g.index.length; i += 3) {
    const a = g.index[i] * 3, b = g.index[i + 1] * 3, c = g.index[i + 2] * 3, p = g.position;
    if (markedRoof && [a, b, c].some(k => !markedRoof(g.extra, k / 3))) continue;
    const top = Math.max(p[a + 1], p[b + 1], p[c + 1]);
    if (top < h - 0.1 || top - Math.min(p[a + 1], p[b + 1], p[c + 1]) < 0.2) continue;
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    const ny = uz * vx - ux * vz, l = Math.hypot(uy * vz - uz * vy, ny, ux * vy - uy * vx), up = Math.abs(ny) / l;
    if (l > 1e-4 && up > 1e-3) max = Math.max(max, Math.acos(Math.min(1, up)) * 180 / Math.PI);
  }
  return max;
}
const placed = (rec: BuildingRec) => ({ rec, base: 0, top: rec.h }) as PlacedBuilding;

// Odsazení hřebene u členitého obrysu nevyjde celé, střecha se proto staví po křídlech a dojde až do kóty domu. Jen obrys,
// který se rozdělit nedá (tady překřížený), zůstává plochý ve výšce kóty.
it.each([
  ['výběžek široký 1 m', [0, 0, 20, 0, 20, 12, 11, 12, 11, 16, 10, 16, 10, 12, 0, 12], false],
  ['výběžek široký 4 cm', [0, 0, 20, 0, 20, 12, 10.04, 12, 10.04, 16, 10, 16, 10, 12, 0, 12], false],
  ['překřížený obrys: plochý', [0, 0, 20, 0, 20, 12, 10, 12, 10, 14, 24, 14, 24, 5, 0, 5], true],
] as const)('členitý obrys: %s', (_, p, flat) => {
  const rec: BuildingRec = { id: 61582767, t: 'house', h: 10, p: Float32Array.from(p), fixedTop: true }, info = placed(rec);
  expect(topOf(buildTileGeometry([info], () => false)!.position)).toBeCloseTo(10, 3);
  // v dálce: ve vysokém detailu stejný hřeben, jinak plochý vršek v půli střechy
  const far = (wings: boolean) => topOf(buildLodGeometry([{ b: rec, base: 0, tx: 0, tz: 0 }], undefined, true, undefined, undefined, wings)!.position);
  expect(far(true)).toBeCloseTo(10, 3);
  expect(far(false)).toBeCloseTo(10 - facadeRoofHeight(rec) / 2, 3);
  expect(steepest(buildTileGeometry([info], () => false), 10)).toBeLessThan(50);
  const walk = buildWalkableRoofSupport(info);
  expect([facadeRoofHeight(rec) === 0, info.flatTop, walk === null]).toEqual([flat, flat, flat]);
  if (walk) expect(topOf(walk)).toBeCloseTo(10, 3);
  if (!flat) expect(topOf(buildTileGeometry([placed({ ...rec, fixedTop: undefined })], () => false)!.position)).toBeCloseTo(10, 3);
});

// Skutečný dům 42388910: zub na hraně by se dal vynechat, ale prvek na střeše by pak neměl pod sebou jednu rovinu, valba proto zůstává.
it('po střeše, která si kvůli komínu nechá zuby obrysu, se chodí tam, kde se kreslí', () => {
  const p = Float32Array.from([0, 0, 6.6, 3.5, 5.9, 4.7, 6.9, 5.3, 7.6, 4.1, 14.1, 7.7, 6.8, 21.5, -7.8, 14.1]);
  const info = placed({ id: 42388910, t: 'residential', h: 17.5, p } as BuildingRec);
  const g = buildTileGeometry([info], () => false)!, P = g.position, I = g.index, walk = buildWalkableRoofSupport(info)!;
  expect(g.roofs?.length).toBeGreaterThan(0);
  for (let a = 0; a < walk.length; a += 9) {
    const [x, y, z] = [0, 1, 2].map(k => (walk[a + k] + walk[a + 3 + k] + walk[a + 6 + k]) / 3);
    let gap = Infinity;
    for (let i = 0; i < I.length; i += 3) {
      const [u, v, w] = [I[i] * 3, I[i + 1] * 3, I[i + 2] * 3], ux = P[v] - P[u], uz = P[v + 2] - P[u + 2], vx = P[w] - P[u], vz = P[w + 2] - P[u + 2], det = ux * vz - uz * vx;
      if (Math.abs(det) < 1e-4) continue;
      const s = ((x - P[u]) * vz - (z - P[u + 2]) * vx) / det, t = (ux * (z - P[u + 2]) - uz * (x - P[u])) / det;
      if (s > -1e-3 && t > -1e-3 && s + t < 1.001) gap = Math.min(gap, Math.abs(y - P[u + 1] - s * (P[v + 1] - P[u + 1]) - t * (P[w + 1] - P[u + 1])));
    }
    expect(gap).toBeLessThan(0.02);
  }
});

describe('výšky a sklon střech v celém městě', () => {
  const terrain = decodeTerrain(unpackTerrainSync(readFileSync('public/data/terrain.bin'))), heights = publishedHeights();
  // Kopie téhož domu z různých dlaždic zůstanou v jednom dílu a v původním pořadí.
  const groups = Array.from({ length: 48 }, () => [] as BuildingRec[]);
  const group = (id: number) => Math.abs(id) % groups.length;
  for (const f of readdirSync('public/data/world').filter((n) => /^t_/.test(n)))
    for (const rec of decodeTile(unpackWorldSync(readFileSync(`public/data/world/${f}`))).buildings)
      groups[group(rec.id)].push(rec);

  // Portály bývalé pojišťovny a Schierova domu a portikus Richtrova domu střechu nemají, jsou to vlastní modely. Strmé jsou v portálu jen boky sošek na
  // balkonu a zlacené kartuše nad vchodem, do strmých střech proto nepatří. Tvar hlídají jejich testy.
  // U Prachárny měří obecný výběr také téměř svislý štít (89,91°). Čtyři plochy jejího sedla
  // včetně sklonu kontroluje vysehradRock.test.ts přímo proti pochozí střeše.
  // U Starého purkrabství se do výběru dostanou štíty (89,36° a 88,66°).
  // Sklon všech čtyř ploch sedla měří vysehradBurgrave.test.ts na hotovém modelu.
  // Sv. Vavřinec: nad 82° jsou dříky tří křížů (36 trojúhelníků) a lem lucerny kupole (16).
  // Sklon sedla a valby kontroluje petrinChurch.test.ts přímo na pochozích plochách.
  // Na Ústavu šlechtičen výběr podle výšky OSM zachytí šikmé boky soklů a reliéf gryfů a oválu.
  // Vodorovné desky arkýřů hlídá castleModel.test.ts, měděnou půlstřechu pod znakem portico.test.ts.
  // Divadlo má jeden vlastní model s absolutními kótami. Výška z OSM tu pustí do výběru i dekorace.
  // Sklon jeho střech proto měříme přímo z pochozích trojúhelníků.
  // Arcibiskupský palác: nad výšku z OSM sahají svislé boky ozdob a štítu průčelí. Střecha se nemění.
  // Toskánský palác: výběr podle výšky OSM zachytí 24 trojúhelníků dříků u obou portálů
  // (89,45°). Sklon každé plochy střechy měříme přímo na pochozí geometrii.
  // Nízký díl Lichtenštejnského paláce: nad výšku z OSM sahají svislé balustry zábradlí
  // balkonu. Díl má plochou střechu.
  const skipGenericSlope = new Set([LICHTENSTEIN_ARCADE, TUSCAN, ARCHBISHOP, THEATRE, PETRIN_CHURCH, PRACHARNA, BURGRAVE, INSURANCE_PORTAL, SCHIER_PORTAL, ...RICHTER_PORTICO,
    PORTICO, ...LADIES_TERRACES.map(([, , id]) => id)]);
  it('Toskánský palác má nad oběma portály střechu bez strmých ploch', () => {
    const rec = groups[group(TUSCAN)].find(r => r.id === TUSCAN)!;
    const roof = buildWalkableRoofSupport(placed(rec))!;
    expect(roof).toHaveLength(59 * 9);
    expect(topOf(roof)).toBeCloseTo(rec.h, 2);
    for (let i = 0; i < roof.length; i += 9) {
      const [ax, ay, az, bx, by, bz, cx, cy, cz] = roof.subarray(i, i + 9);
      const ux = bx - ax, uy = by - ay, uz = bz - az;
      const vx = cx - ax, vy = cy - ay, vz = cz - az;
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const slope = Math.atan2(Math.hypot(nx, nz), Math.abs(ny)) * 180 / Math.PI;
      expect(slope, `trojúhelník ${i / 9}`).toBeLessThanOrEqual(82);
    }
  });

  it('Colloredo má zaměřenou korunu a sklon měřený na kreslené krytině', () => {
    const rec = groups[group(COLLOREDO)].find(r => r.id === COLLOREDO)!;
    const roof = colloredoRoof(rec.id)!;
    const geo = buildTileGeometry([placed(rec)], () => false)!;
    const roofY = geo.position.filter((_, i) => i % 3 === 1 && hasRoofCover(geo.extra, (i - 1) / 3));
    expect(roofY.length).toBeGreaterThan(0);
    expect(Math.max(...roofY)).toBeCloseTo(roof.ridge, 3);
    expect(steepest(geo, roof.eave, hasRoofCover)).toBeLessThanOrEqual(82);
  });

  const steep = new Set<number>();
  const top = (rec: BuildingRec) => topOf(buildTileGeometry([placed(rec)], () => false)?.position ?? [0, rec.h]);
  it.each(groups.map((_, i) => i))('žádný z domů s vydanou kótou není dál od skutečnosti než s výškou z OSM, díl %i', (part) => {
    const worse: number[] = [], short: number[] = [], seen = new Set<number>(), all = new Set<number>();
    for (const rec of groups[part]) {
      const known = heights.has(rec.id), first = !all.has(rec.id);
      all.add(rec.id);
      if (!known) {
        // Morzinský palác i Colloredo mají absolutní výšky. Mez OSM by
        // u Colloreda započetla čtyři šikmé špičky pod frontony (85,8°).
        const marked = rec.id === COLLOREDO ? hasRoofCover : rec.id === MORZIN ? hasMorzinRoof : undefined;
        if (first && !skipGenericSlope.has(rec.id) &&
          steepest(buildTileGeometry([placed(rec)], () => false), rec.h, marked) > 82) steep.add(rec.id);
        continue;
      }
      const osm = top(rec);
      raise([rec], terrain, heights);
      const g = buildTileGeometry([placed(rec)], () => false), now = topOf(g?.position ?? [0, rec.h]);
      if (first && steepest(g, rec.h) > 82) steep.add(rec.id);
      if (Math.abs(now - rec.h) > Math.abs(osm - rec.h) + 0.05) worse.push(rec.id);
      if (Math.abs(now - rec.h) > 0.05) short.push(rec.id);
      seen.add(rec.id);
    }
    expect(seen.size).toBe([...heights.keys()].filter(id => group(id) === part).length);
    expect(worse).toEqual([]);
    expect(short).toEqual([]);
  });

  afterAll(() => {
    // Jeden společný strop pro věže, jehlany a pár úzkých domů jako před členitými obrysy (#1577).
    expect(steep.size).toBeLessThanOrEqual(129);
  });
});
