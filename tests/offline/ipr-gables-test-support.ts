import * as wiehl from '../../src/world/wiehl';
import * as martinicky from '../../src/world/martinickyPalace';
import * as tuscan from '../../src/world/tuscanPalace';
import * as smetana from '../../src/world/smetanaMuseum';
import * as lamb from '../../src/world/stoneLambFacade';
import * as surveyed from '../../src/world/surveyedFacade';
import { portalParts } from '../../src/world/portalParts';
import { checkPalaceParts, palaceEdges } from './ipr-palace-walls';
import { EXACT_ROOFS, joinRoofFaces } from '../../src/world/iprRoofFaces';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Ray, Vector3 } from 'three';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { tileScope } from './ipr-scope.mjs';
import { checkMeshValue } from '../lib/ipr-mesh';
import { pointInRing, ringArea } from '../../src/core/util';
import { decodeIprTile, type IprFace } from '../../src/data/ipr3d';
import { sharedPanels, stableRoof } from '../../src/data/iprStable.mjs';
import bridgeTiles from '../../src/data/iprBridgeTiles.json';
import { iprBuildingFile } from '../../src/data/iprTileFiles.mjs';
import catalog from '../../src/data/iprBuildingTiles.json';
import type { BuildingRec } from '../../src/data/types';
import { decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { facadeLevels, frontLevels, profiledEdges } from '../../src/world/iprFacadeLevels';
import { buildLodGeometry, buildTileGeometry, facadeRoofHeight, ownEaves, type GeoArrays } from '../../src/world/buildingGeometry';
import { sampleHeight } from '../../src/world/heightfield';
import { LOD_EAVE_BIAS } from '../../src/world/iprEavesWindows';
import { fitIprRoof, fitRidgeRoofs, roofNormal, type IprRoof } from '../../src/world/iprRoof';
import { passagePlanner } from '../../src/world/passagePlan';
import { isCastle } from '../../src/world/castle/castleMesh';
import { PRACHARNA } from '../../src/world/pracharna';
import { isHiddenBuilding } from '../../src/world/landmarkRules';
import { canopyColumns, canopySlab, isOpenCanopy } from '../../src/world/openCanopy';

const data = (file: string) => Uint8Array.from(readFileSync(`public/data/${file}`)).buffer;
const terrain = decodeTerrain(data('terrain.bin'));
const f = Math.fround;
let steepWindowTriangles = 0;

// Sdílený test obou funkcí postaví stejnou dávku LOD1 jednou a zkontroluje
// současně orientaci/uzavření štítu i značky zákazu oken v krytině.
function checkWindowMask(g: GeoArrays, rec: BuildingRec, base: number, tops: number[]) {
  let facade = 0;
  // Pás fasády s výplní nese kótu okapu svého průčelí.
  const bands = new Set(tops.map(top => Math.fround(LOD_EAVE_BIAS + Math.fround(top))));
  const floor = Math.fround(base - 3);
  for (let i = 0; i < g.index.length; i += 3) {
    const a = g.index[i], b = g.index[i + 1], c = g.index[i + 2];
    const ny = Math.abs(g.normal[3 * a + 1]);
    const wall = g.position[3 * a + 1] === floor || g.position[3 * b + 1] === floor || g.position[3 * c + 1] === floor;
    if (wall) facade++;
    else if (ny > 0 && ny < .3) steepWindowTriangles++;
    const expected = !wall && ny < .3 ? 1 : 0;
    for (let j = i; j < i + 3; j++) {
      const v = g.index[j], actual = g.extra[4 * v + 2];
      if (actual !== expected && !(wall && ny === 0 && bands.has(actual))) {
        throw new Error(`OSM ${rec.id}, index ${i}, vrchol ${v}: maska ${actual}, očekáváno ${expected}`);
      }
    }
  }
  expect(facade).toBeGreaterThan(0);
}

// Střecha bez stěn: pod okapem jen deska. Zdálky nesmí mít nic pod její spodní hranou ani okna.
function checkCanopyMask(g: GeoArrays, id: number, soffit: number) {
  for (let i = 1; i < g.position.length; i += 3) {
    if (g.position[i] < f(soffit)) throw new Error(`OSM ${id}: střecha bez stěn sahá pod desku (${g.position[i]} < ${soffit})`);
  }
  for (let i = 0; i < g.index.length; i++) {
    const v = g.index[i], expected = Math.abs(g.normal[3 * v + 1]) < .3 ? 1 : 0;
    if (g.extra[4 * v + 2] !== expected) throw new Error(`OSM ${id}, vrchol ${v}: maska ${g.extra[4 * v + 2]}, očekáváno ${expected}`);
  }
}

// Zblízka následuje za boky desky podhled a sloupky. Vrací index, kde začíná výplň štítů.
function checkCanopyUnderside(g: GeoArrays, rec: BuildingRec, base: number, eave: number, soffit: number, start: number): number {
  const at = (i: number) => [0, 1, 2].map(k => g.position[3 * g.index[i] + k]);
  const up = (i: number) => g.normal[3 * g.index[i] + 1];
  let i = start, area = 0;
  for (; up(i) === -1; i += 3) {
    const [a, b, c] = [at(i), at(i + 1), at(i + 2)];
    for (const point of [a, b, c]) checkMeshValue(point[1], f(soffit), 'výška podhledu', i, rec.id);
    // Podhled je vidět zdola: ve směru normály -y.
    const cross = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
    expect(cross, `podhled ${rec.id}`).toBeLessThanOrEqual(0);
    area -= cross / 2;
  }
  const floor = Math.abs(ringArea(rec.p)) - (rec.holes ?? []).reduce((sum, h) => sum + Math.abs(ringArea(h)), 0);
  expect(Math.abs(area - floor), `plocha podhledu ${rec.id}`).toBeLessThan(Math.max(.01, floor * 1e-4));
  for (const post of canopyColumns(rec, eave, () => base)) {
    for (const end = i + 24; i < end; i++) {
      const [x, y, z] = at(i);
      if (y !== f(post.base) && y !== f(post.top)) throw new Error(`OSM ${rec.id}: sloupek končí ve výšce ${y}`);
      expect([0, 2, 4, 6].some(k => x === f(post.p[k]) && z === f(post.p[k + 1])), `sloupek ${rec.id}`).toBe(true);
      expect(up(i)).toBe(0);
    }
  }
  return i;
}

// Normála vnitřního styku musí mířit k nižší z obou skutečných ploch.
function checkRisers(risers: IprRoof['risers'], surface: IprRoof['near'], paired: boolean, probeLimit = .015) {
  const faces = surface.map(([a, b, c]) => [new Vector3(...a), new Vector3(...b), new Vector3(...c)] as const);
  const ray = new Ray(new Vector3(0, 1000, 0), new Vector3(0, -1, 0));
  const point = new Vector3();
  const height = (x: number, z: number) => {
    ray.origin.set(x, 1000, z);
    let y = -Infinity;
    for (const [a, b, c] of faces) {
      const hit = ray.intersectTriangle(a, b, c, true, point);
      if (hit) y = Math.max(y, hit.y);
    }
    return y;
  };
  for (const { a, b, nx, nz, lowA, lowB } of risers) {
    const x = (a[0] + b[0]) / 2, z = (a[2] + b[2]) / 2;
    let d = Math.min(probeLimit, Math.hypot(b[0] - a[0], b[2] - a[2]) / 5);
    if (paired) {
      // U úzké výplně může 15 mm zasáhnout již třetí plochu. V obou
      // přilehlých trojúhelnících zůstaneme uvnitř a nejvýše čtvrtinu
      // výšky schodu od kóty na hraně. Vzdálenost nevolíme podle zásahu.
      const rise = (a[1] - lowA + b[1] - lowB) / 2;
      const same = (p: number[], q: number[]) => f(p[0]) === f(q[0]) && f(p[2]) === f(q[2]);
      const faces = surface.filter(t => t.some(p => same(p, a)) && t.some(p => same(p, b)));
      expect(faces).toHaveLength(2);
      for (const t of faces) {
        const [u, v, w] = roofNormal(t);
        const slope = Math.abs((u * nx + w * nz) / v);
        if (slope) d = Math.min(d, rise / (4 * slope));
        for (const [i, p] of t.entries()) {
          const q = t[(i + 1) % 3];
          if ((same(p, a) && same(q, b)) || (same(p, b) && same(q, a))) continue;
          const dx = q[0] - p[0], dz = q[2] - p[2];
          d = Math.min(d, Math.abs(dx * (z - p[2]) - dz * (x - p[0])) / (2 * Math.hypot(dx, dz)));
        }
      }
      expect(d).toBeGreaterThan(0);
    }
    const lower = height(x + nx * d, z + nz * d);
    expect(Number.isFinite(lower)).toBe(true);
    expect(height(x - nx * d, z - nz * d)).toBeGreaterThan(lower);
  }
}

// Pod výzdobou Wiehlova domu jsou celé nosné zdi. Pro sondy na hraně
// půdorysu vyjmeme jen indexy přidané oběma dekorativními funkcemi.
function checkWiehlParts(build: () => GeoArrays, far: boolean): GeoArrays {
  const { wiehlFront, wiehlRoof } = wiehl;
  const ranges: [number, number][] = [];
  const offset = (gb: object) => (gb as { i: number }).i;
  const front = vi.spyOn(wiehl, 'wiehlFront').mockImplementation((...args) => {
    const start = offset(args[0]);
    wiehlFront(...args);
    ranges.push([start, offset(args[0])]);
  });
  const roof = vi.spyOn(wiehl, 'wiehlRoof').mockImplementation((...args) => {
    const start = offset(args[0]);
    wiehlRoof(...args);
    ranges.push([start, offset(args[0])]);
  });
  try {
    const g = build();
    expect(front.mock.calls.map(args => args[3])).toEqual(far ? [] : [0, 2, 3]);
    expect(roof).toHaveBeenCalledTimes(1);
    for (const [a,b] of ranges) expect(b).toBeGreaterThan(a);
    return { ...g, index: g.index.filter((_, i) => !ranges.some(([a,b]) => i >= a && i < b)) };
  } finally {
    front.mockRestore();
    roof.mockRestore();
  }
}

// Pod výzdobou Muzea Bedřicha Smetany zůstávají celé nosné zdi. Pro sondy
// na hraně půdorysu vyjmeme jen indexy přidané průčelím a štíty.
function checkSmetanaParts(build: () => GeoArrays, far: boolean): GeoArrays {
  const { smetanaFront, smetanaRoof } = smetana;
  const ranges: [number, number][] = [];
  const offset = (gb: object) => (gb as { i: number }).i;
  const front = vi.spyOn(smetana, 'smetanaFront').mockImplementation((...args) => {
    const start = offset(args[0]);
    smetanaFront(...args);
    ranges.push([start, offset(args[0])]);
  });
  const roof = vi.spyOn(smetana, 'smetanaRoof').mockImplementation((...args) => {
    const start = offset(args[0]);
    smetanaRoof(...args);
    ranges.push([start, offset(args[0])]);
  });
  try {
    const g = build();
    expect(front.mock.calls.map(args => args[3])).toEqual(far ? [] : [0, 1, 2, 3]);
    expect(roof).toHaveBeenCalledTimes(1);
    for (const [a, b] of ranges) expect(b).toBeGreaterThan(a);
    return { ...g, index: g.index.filter((_, i) => !ranges.some(([a, b]) => i >= a && i < b)) };
  } finally {
    front.mockRestore();
    roof.mockRestore();
  }
}

// Paláce zachovávají všechny nosné zdi. Oddělíme pouze indexy ozdobného
// líce, který ověřují tuscanPalace.test.ts a martinickyPalace.test.ts.
function checkHradcanyFront(build: () => GeoArrays, id: number): GeoArrays {
  let start = 0, end = 0;
  const capture = (mesh: Parameters<typeof tuscan.tuscanFront>[0], render: () => void) => {
    const builder = mesh as typeof mesh & { i: number };
    start = builder.i;
    render();
    end = builder.i;
  };
  const { tuscanFront } = tuscan, { martinickyFront } = martinicky;
  const front = id === tuscan.TUSCAN
    ? vi.spyOn(tuscan, 'tuscanFront').mockImplementation((...args) => capture(args[0], () => tuscanFront(...args)))
    : vi.spyOn(martinicky, 'martinickyFront').mockImplementation((...args) => capture(args[0], () => martinickyFront(...args)));
  try {
    const g = build();
    expect(front).toHaveBeenCalledTimes(1);
    expect(end - start).toBeGreaterThan(0);
    // Toskánský palác má schválených +350 proti původnímu líci o 1 750 trojúhelnících.
    const limit = id === tuscan.TUSCAN ? 1750 + 350 : 2000;
    expect(end - start).toBeLessThanOrEqual(3 * limit);
    return { ...g, index: g.index.filter((_, i) => i < start || i >= end) };
  } finally {
    front.mockRestore();
  }
}

// U Kamenného beránka jsou před hotovým štítem dvě předsazené půdní výplně.
// Každou ověříme samostatně, aby dál platila sonda pro celý nosný líc štítu.
function checkLambAttic(g: GeoArrays, rec: BuildingRec, eave: number, far: boolean): GeoArrays {
  const [ax, az, bx, bz] = rec.p.slice(2, 6);
  const [x, z] = far ? [ax, az] : rec.p.slice(36, 38);
  const [endX, endZ] = far ? [bx, bz] : rec.p.slice(12, 14);
  const length = Math.hypot(endX - x, endZ - z), ux = (endX - x) / length, uz = (endZ - z) / length;
  const sign = Math.sign(ringArea(rec.p)), nx = uz * sign, nz = -ux * sign;
  const depth = far ? 0.18 : 0.674, half = far ? 0.28 : 0.43;
  const bottom = eave + (far ? 0.58 : 0.38), top = eave + (far ? 1.28 : 1.48);
  const panes = [0.37, 0.72].map(f => ({
    center: (ax + f * (bx - ax) - x) * ux + (az + f * (bz - az) - z) * uz,
    triangles: 0, vertices: new Set<number>(),
  }));
  const indices = g.index.filter((_, offset) => {
    const first = offset - offset % 3;
    const vertices = g.index.subarray(first, first + 3);
    const pane = panes.find(({ center }) => vertices.every(v => {
      const [px, y, pz] = g.position.subarray(3 * v, 3 * v + 3);
      const dx = px - x, dz = pz - z, u = dx * ux + dz * uz;
      return Math.abs(Math.abs(u - center) - half) < 0.0001 &&
        Math.min(Math.abs(y - bottom), Math.abs(y - top)) < 0.0001 &&
        Math.abs(dx * nx + dz * nz - depth) < 0.0001;
    }));
    if (!pane) return true;
    if (offset === first) {
      pane.triangles++;
      for (const v of vertices) {
        pane.vertices.add(v);
        expect(g.normal[3 * v] * nx + g.normal[3 * v + 2] * nz).toBeCloseTo(1, 6);
      }
      const points = [...vertices].map(v => new Vector3(g.position[3 * v], g.position[3 * v + 1], g.position[3 * v + 2]));
      const cross = points[1].sub(points[0]).cross(points[2].sub(points[0]));
      expect(cross.dot(new Vector3(nx, 0, nz))).toBeCloseTo(2 * half * (top - bottom), 4);
    }
    return false;
  });
  for (const pane of panes) {
    expect(pane.triangles).toBe(2);
    expect(pane.vertices.size).toBe(4);
  }
  return { ...g, index: indices };
}

// Arkýř a ozdobný líc jsou před nosnou stěnou. Kontrola plochy štítu
// dál zahrnuje celý původní plášť, výřezy oken i stupně pod krytinou.
function checkLambRelief(build: () => GeoArrays): GeoArrays {
  let start = 0, end = 0;
  const { stoneLambFacade } = lamb;
  const detail = vi.spyOn(lamb, 'stoneLambFacade').mockImplementation((...args) => {
    const builder = args[0] as typeof args[0] & { i: number };
    start = builder.i;
    stoneLambFacade(...args);
    end = builder.i;
  });
  try {
    const g = build();
    expect(detail).toHaveBeenCalledTimes(1);
    expect(end - start).toBeGreaterThan(0);
    expect(end - start).toBeLessThanOrEqual(3 * 2000);
    const a = new Vector3(), b = new Vector3(), c = new Vector3();
    for (let i = start; i < end; i += 3) {
      a.fromArray(g.position, g.index[i] * 3);
      b.fromArray(g.position, g.index[i + 1] * 3);
      c.fromArray(g.position, g.index[i + 2] * 3);
      expect(b.sub(a).cross(c.sub(a)).lengthSq()).toBeGreaterThan(0);
    }
    return { ...g, index: g.index.filter((_, i) => i < start || i >= end) };
  } finally {
    detail.mockRestore();
  }
}

// Zapuštěný otvor a římsa nebývají v půdorysné rovině. Přezkoušíme
// jejich skutečné trojúhelníky a zbytek sítě musí být bitově shodný
// s analytickou variantou se dvěma rovnými stěnami.
function checkBlackEagleFront(build: () => GeoArrays): GeoArrays {
  const { addSurveyedFacade } = surveyed;
  const ranges: [number, number][] = [];
  let planar = false;
  const detail = vi.spyOn(surveyed, 'addSurveyedFacade').mockImplementation((...args) => {
    const [mesh, profile, a, b, bottom, top, ground] = args;
    const builder = mesh as typeof mesh & { i: number };
    const start = builder.i;
    if (planar) {
      mesh.setColor(profile.colour);
      const bay = portalParts(mesh, ground, a, b);
      bay.flat(-bay.half, bay.half, bottom - ground, top - ground, 0);
    } else addSurveyedFacade(...args);
    ranges.push([start, builder.i]);
  });
  try {
    const g = build();
    expect(ranges).toHaveLength(2);
    expect(g.index.length / 3).toBeLessThanOrEqual(950);
    const a = new Vector3(), b = new Vector3(), c = new Vector3(), normal = new Vector3();
    for (const [start, end] of ranges) for (let i = start; i < end; i += 3) {
      a.fromArray(g.position, g.index[i] * 3);
      b.fromArray(g.position, g.index[i + 1] * 3);
      c.fromArray(g.position, g.index[i + 2] * 3);
      normal.fromArray(g.normal, g.index[i] * 3);
      expect(b.sub(a).cross(c.sub(a)).dot(normal), `průčelí, index ${i}`).toBeGreaterThan(0);
    }
    const unchanged = (mesh: GeoArrays) => {
      const data: number[] = [];
      for (const [i, v] of mesh.index.entries()) {
        if (ranges.some(([a, b]) => i >= a && i < b)) continue;
        const k = 3 * v;
        data.push(...mesh.position.subarray(k, k + 3), ...mesh.normal.subarray(k, k + 3),
          ...mesh.color.subarray(k, k + 3), ...mesh.extra.subarray(4 * v, 4 * v + 4));
      }
      return data;
    };
    const actual = unchanged(g);
    ranges.length = 0;
    planar = true;
    const reference = build();
    expect(ranges).toHaveLength(2);
    expect(unchanged(reference)).toEqual(actual);
    return reference;
  } finally {
    detail.mockRestore();
  }
}

// Kontrolujeme indexy hotové dávky, ne jen normály z fitIprRoof. Obsah lichoběžníků
// počítáme nezávisle z obou výšek, aby test neprošel ani s vynechanou půlkou štítu.
function checkWalls(rec: BuildingRec, base: number, roof: IprRoof, far: boolean, paired = false, windowMask = false, neighbours: BuildingRec[] = []) {
  const info = { rec, base, top: base + rec.h, iprRoof: roof };
  const build = () => far
    ? buildLodGeometry([{ b: rec, base, tx: -2, tz: -1 }], undefined, true, new Map([[rec.id, info]]))!
    : buildTileGeometry([info], () => false)!;
  const palace = rec.id === 303388;
  let g = !far && (rec.id === tuscan.TUSCAN || rec.id === martinicky.MARTINICKY) ? checkHradcanyFront(build, rec.id)
    : rec.id === wiehl.WIEHL ? checkWiehlParts(build, far) : rec.id === smetana.SMETANA ? checkSmetanaParts(build, far) : palace ? checkPalaceParts(build, rec, neighbours, far, base - 3, roof.eave)
    : rec.id === 34114710 ? checkLambRelief(build)
    : !far && rec.id === surveyed.BLACK_EAGLE ? checkBlackEagleFront(build) : build();
  const inside = (x: number, z: number) => pointInRing(x, z, rec.p) && !rec.holes?.some(h => pointInRing(x, z, h));
  const joins = far ? roof.farJoins : roof.joins;
  const risers = far ? roof.farRisers : roof.risers;
  // U členěné fasády se ve Float32 délky samostatných částí štítu
  // nesčítají přesně na délku zdi. Spočteme tedy obě plochy na jejich
  // vlastních hranách, nikoli od společného minima celé střechy.
  const rings = [rec.p, ...(rec.holes ?? [])];
  const profile = !far && profiledEdges.has(rec.id)
    ? facadeLevels(roof, rings, base, info.top - facadeRoofHeight(rec), undefined, false, profiledEdges.get(rec.id), rec.id)
    : undefined;
  // Okap podle průčelí (holé zdi): vyšší zeď a o to nižší výplň nad ní.
  const open = isOpenCanopy(rec), soffit = roof.eave - canopySlab(rec.p);
  const eaves = open ? undefined : ownEaves(info, far ? -750 : NaN, far ? -250 : NaN);
  if (open && far) checkCanopyMask(g, rec.id, soffit);
  else if (windowMask) checkWindowMask(g, rec, base, [roof.eave, ...(eaves ?? []).flat().filter(top => top !== undefined)]);
  const lambEave = rec.id === 34114710 ? eaves?.[0][1] : undefined;
  if (lambEave !== undefined) g = checkLambAttic(g, rec, lambEave, far);
  const raised = (eaves ?? []).flatMap((row, ri) => row.flatMap((top, i) => {
    const p = rings[ri], j = (2 * i + 2) % p.length;
    return top === undefined ? [] : [{ a: [p[2 * i], p[2 * i + 1]], b: [p[j], p[j + 1]], top }];
  }));
  const levels = profile?.levels ?? (eaves && frontLevels(joins, raised, roof.eave));
  let expected = 0;
  for (const [ri, p] of rings.entries()) {
    for (let i = 0; i < p.length; i += 2) {
      const j = (i + 2) % p.length;
      if (palace && !far && !ri && palaceEdges.includes(i / 2)) continue;
      const length = Math.hypot(p[i] - p[j], p[i + 1] - p[j + 1]);
      if (open) expected += length < .001 ? 0 : length * (f(roof.eave) - f(soffit));
      else if (length >= .05 && (ri || i / 2 !== roof.internalEdge)) expected += length * (f(profile?.walls[ri][i/2].top ?? eaves?.[ri][i/2] ?? roof.eave) - f(base - 3));
    }
  }
  const surface = far ? roof.far : roof.near;
  // U OSM 49759379 široká sonda dosáhne přes úzký líc až na další rovinu.
  checkRisers(risers, surface, paired, rec.id === 49759379 ? .005 : .015);
  if (paired) {
    const point = ([x, y, z]: number[]): [number, number, number] => [f(x), f(y), f(z)];
    checkRisers(risers.map(r => ({
      ...r, a: point(r.a), b: point(r.b), lowA: f(r.lowA), lowB: f(r.lowB),
    })), surface.map(([a, b, c]) => [point(a), point(b), point(c)]), true);
  }
  // U společného řezu musí být krytý i klín nižší než 1 mm,
  // pokud ve výsledných souřadnicích pořád má plochu.
  const fills = joins.map(j => {
    const low = levels?.get(j) ?? roof.eave;
    return { ...j, lowA: low, lowB: low };
  }).filter(({ a, b, lowA }) => sharedPanels(rec.id)
    ? f(Math.max(a[1], b[1])) > f(lowA)
    : Math.max(a[1], b[1]) - lowA >= .001);
  for (const { a, b, lowA, lowB } of [...fills, ...risers]) {
    const length = Math.hypot(f(b[0]) - f(a[0]), f(b[2]) - f(a[2]));
    expected += length * (f(a[1]) - f(lowA) + f(b[1]) - f(lowB)) / 2;
  }

  let area = 0, reversed = 0, flat = 0;
  // Za stěnami následuje krytina a v LOD0 také detaily (včetně svislých).
  // Úlomky téže roviny se zblízka kreslí spojené (iprRoofFaces.ts), krytiny je proto méně než ploch modelu.
  // Domy z EXACT_ROOFS se nespojují ani ve hře.
  const near = EXACT_ROOFS.has(rec.id) ? roof.near.length
    : joinRoofFaces(roof.near, t => !!roof.wing?.has(t) || rec.id === tuscan.TUSCAN && tuscan.tuscanPavilionRoof(t))
      .reduce((n, face) => n + face.tris.length, 0);
  const end = g.index.length - 3 * (far ? roof.far.length : near + roof.details.length);
  const pointKey = (x: number, z: number) => `${f(x)},${f(z)}`;
  const edgeKey = (a: string, b: string) => a < b ? `${a}|${b}` : `${b}|${a}`;
  const steps = new Map<string, IprRoof['risers'][number]>();
  for (const step of risers) steps.set(edgeKey(pointKey(step.a[0], step.a[2]), pointKey(step.b[0], step.b[2])), step);
  const positions = g.position, normals = g.normal, indices = g.index;
  const sides = 6 * rings.reduce((n, p) => n + Array.from({ length: p.length / 2 }, (_, k) => {
    const j = (2 * k + 2) % p.length;
    return Number(Math.hypot(p[j] - p[2 * k], p[j + 1] - p[2 * k + 1]) >= .001);
  }).reduce((a, b) => a + b, 0), 0);
  const fillsFrom = open && !far ? checkCanopyUnderside(g, rec, base, roof.eave, soffit, sides) : sides;
  for (let i = 0; i < end; i += 3) {
    if (i === sides) i = fillsFrom;
    if (i >= end) break;
    const ia = indices[i] * 3, ib = indices[i + 1] * 3, ic = indices[i + 2] * 3;
    const ax = positions[ia], ay = positions[ia + 1], az = positions[ia + 2];
    const bx = positions[ib], by = positions[ib + 1], bz = positions[ib + 2];
    const cx = positions[ic], cy = positions[ic + 1], cz = positions[ic + 2];
    const keyA = pointKey(ax, az), keyB = pointKey(bx, bz), keyC = pointKey(cx, cz);
    const step = steps.get(edgeKey(keyA, keyB)) ?? steps.get(edgeKey(keyB, keyC)) ?? steps.get(edgeKey(keyC, keyA));
    const nx = normals[ia], ny = normals[ia + 1], nz = normals[ia + 2];
    if (step) {
      checkMeshValue(nx, f(step.nx), 'normála X', i, rec.id);
      checkMeshValue(nz, f(step.nz), 'normála Z', i, rec.id);
    } else {
      // Sonda těsně po obou stranách fasády včetně děr (dvorů).
      const x = (Math.min(ax, bx, cx) + Math.max(ax, bx, cx)) / 2;
      const z = (Math.min(az, bz, cz) + Math.max(az, bz, cz)) / 2;
      checkMeshValue(inside(x + .00025 * nx, z + .00025 * nz), false, 'vně fasády', i, rec.id);
      checkMeshValue(inside(x - .00025 * nx, z - .00025 * nz), true, 'uvnitř fasády', i, rec.id);
    }
    const abx = bx - ax, aby = by - ay, abz = bz - az;
    const acx = cx - ax, acy = cy - ay, acz = cz - az;
    const crossX = aby * acz - abz * acy;
    const crossY = abz * acx - abx * acz;
    const crossZ = abx * acy - aby * acx;
    const size = Math.hypot(crossX, crossY, crossZ) / 2;
    checkMeshValue(ny, 0, 'normála Y', i, rec.id);
    if (!size) flat++;
    else if (!(crossX * nx + crossY * ny + crossZ * nz > 0)) reversed += size;
    area += size;
  }
  // Přehled spojuje fasádu s výplní do pásu od paty k vrcholům profilu,
  // které po zápisu do Float32 neleží přesně v jedné rovině. Odchylka součtu
  // je pod polovinou relativního kroku Float32 celé plochy (D179).
  if (far) expect(Math.abs(area - expected), String(rec.id)).toBeLessThanOrEqual(Math.max(5e-6, expected * 2 ** -24));
  else expect(area, String(rec.id)).toBeCloseTo(expected, 5);
  expect({ reversed, flat }, String(rec.id)).toEqual({ reversed: 0, flat: 0 });
}

const strip = (x0: number, x1: number, y0: number, y1: number): IprFace[] => [
  { kind: 1, points: [[x0, y0, 0], [x1, y1, 10], [x1, y0, 0]] },
  { kind: 1, points: [[x0, y0, 0], [x0, y1, 10], [x1, y1, 10]] },
];

function testTile(file: string, rows: { id: number; slot: number }[], bytes?: ArrayBuffer) {
  const { buildings, tx, tz } = decodeTile(data(`world/${file}`));
  const buildingById = new Map<number, BuildingRec>();
  for (const building of buildings) if (!buildingById.has(building.id)) buildingById.set(building.id, building);
  rows = rows.filter(({ id }) => {
    const rec = buildingById.get(id);
    // Hmoty Hradu (#1411) mají vlastní zdi i střechu z castle/, worker jim střechu IPR nedává.
    // Prachárna má vlastní zdi na měřených okapech, ne na obrysu OSM. Obě LOD hlídá vysehradRock.test.ts.
    // 49810585 má vlastní sedlo IPR s přesahem a podhledem. Uzavření obou LOD hlídá vysehradBurgrave.test.ts.
    return !!rec && !isHiddenBuilding(rec) && !isCastle(id) && id !== PRACHARNA && id !== 49810585;
  });
  const measured = decodeIprTile(bytes ?? data('ipr-3d/' + iprBuildingFile(tx, tz, bridgeTiles)), tx, tz);
  const baseAt = ({ p }: Pick<BuildingRec, 'p'>) => {
    let base = Infinity;
    for (let i = 0; i < p.length; i += 2) base = Math.min(base, sampleHeight(terrain, p[i], p[i + 1]));
    return base;
  };
  const ridge = fitRidgeRoofs(buildings, new Map(rows.map(({ id, slot }) => [id, measured.get(slot)!])), baseAt);
  it.each(rows)(file + ' · OSM $id · LOD0 a LOD1', ({ id, slot }) => {
    const rec = buildingById.get(id)!;
    const base = baseAt(rec);
    const faces = measured.get(slot)!;
    const roof = ridge?.get(id) ?? fitIprRoof(rec, faces, base);
    expect(roof, String(id)).not.toBeNull();
    const paired = stableRoof(id, faces);
    checkWalls(rec, base, roof!, false, paired, false, buildings);
    checkWalls(rec, base, roof!, true, paired, true, buildings);
  });
}

export function registerIprGablesShard(shard: number, shardCount: number) {
  const tiles = Object.entries(catalog).filter((_, index) => index % shardCount === shard);
  const checked = tileScope('tests/offline/ipr-gables-test-support.ts');
  for (const [index, [file, rows]] of tiles.entries()) if (checked(index)) testTile(file, rows);
  if (shard !== 0) return;
  afterAll(() => expect(steepWindowTriangles).toBeGreaterThan(0));
  describe.each([false, true])('Stěny IPR (vzdálené: %s)', far => {
    it.each([false, true])('uzavře oba konce šikmé střechy i dvůr (obrácený obrys: %s)', reverse => {
      const p = reverse ? Float32Array.of(0, 0, 0, 10, 10, 10, 10, 0) : Float32Array.of(0, 0, 10, 0, 10, 10, 0, 10);
      const rec = { id: 1, h: 12, p, holes: [Float32Array.of(3, 3, 7, 3, 7, 7, 3, 7)] };
      const roof = fitIprRoof(rec, strip(0, 10, 9, 13), 0)!;
      checkWalls(rec, 0, roof, far);
    });

    it.each([[13, 9], [9, 13], [13, 9 + 1e-8], [13, 13]])('styk míří k nižší desce i při splynutí konců ve Float32 (%s → %s)', (y0, y1) => {
      const rec = { id: 1, h: 12, p: Float32Array.of(0, 0, 10, 0, 10, 10, 0, 10) };
      const roof = fitIprRoof(rec, [...strip(0, 5, y0, y1), ...strip(5, 10, 9, 9)], 0)!;
      const steps = far ? roof.farRisers : roof.risers;
      expect(steps).toHaveLength(1);
      expect(steps[0].nx).toBe(1);
      checkWalls(rec, 0, roof, far);
    });

  });
  const sample = process.env.IPR_GABLES;
  if (sample) describe('Letenská – dočasný převod listu 57-1', () => {
    const bytes = Uint8Array.from(readFileSync(sample)).buffer;
    it('ověří otisk vzorku', () => expect(createHash('sha256').update(new Uint8Array(bytes)).digest('hex'))
      .toBe('e5adcdd0d48ecd577e01f21d2dea77a9734bbf9cfa65526f13f7b7ef07dca52c'));
    testTile('t_-2_-1.bin', [{ id: 29169060, slot: 101 }, { id: 29169061, slot: 102 }], bytes);
  });

  it('LOD0 nechá skutečný otvor pod štítem, ale nad ním zůstane zeď až ke střeše', () => {
    const rec = { id: 1, h: 12, p: Float32Array.of(0, 0, 10, 0, 10, 10, 0, 10) };
    const iprRoof = fitIprRoof(rec, strip(0, 10, 9, 13), 0)!;
    const streetHeight = () => 0;
    const passage = passagePlanner([{ id: 2, t: 'footway', w: 3, bp: 1, p: Float32Array.of(-1, 5, 11, 5) }],
      streetHeight)([rec.p]);
    const g = buildTileGeometry([{ rec, base: 0, top: 12, iprRoof, passage, streetHeight }], () => false)!;
    const hitsWall = (y: number, z: number) => {
      const ray = new Ray(new Vector3(-1, y, z), new Vector3(1, 0, 0));
      const at = (i: number) => new Vector3().fromArray(g.position, g.index[i] * 3);
      for (let i = 0; i < g.index.length; i += 3) {
        if (ray.intersectTriangle(at(i), at(i + 1), at(i + 2), true, new Vector3())) return true;
      }
      return false;
    };
    expect(hitsWall(1.65, 5)).toBe(false);
    expect(hitsWall(1.65, 2)).toBe(true);
    expect(hitsWall(5, 5)).toBe(true);
    expect(hitsWall(10, 5)).toBe(true);
    expect(hitsWall(12, 5)).toBe(false);
  });
}
