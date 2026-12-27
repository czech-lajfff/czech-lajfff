import { readFileSync } from 'node:fs';
import { MeshStandardMaterial } from 'three';
import { describe, expect, it } from 'vitest';
import { decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { buildLodGeometry, buildTileGeometry, markShopEdges, buildWalkableRoofSupport, type PlacedBuilding } from '../../src/world/buildingGeometry';
import { Collision } from '../../src/world/Collision';
import { BARE_WALL, CASTLE_CODE, CASTLE_DATUM, CASTLE_STREET_SCALE, CASTLE_FACADE, CASTLE_FAR, CASTLE_FAR_SURFACE } from '../../src/world/castle/castleFacade';
import { applyFloodlight } from '../../src/world/floodlight';
import { TOWERS } from '../../src/world/landmarkRules';
import { SAINTS } from '../../src/world/castle/courtyardModels';
import { hallFaces } from '../../src/world/castle/castlePassages';
import { CASTLE_PARTS, castlePlates, castleTriangles, palaceHalls, toWorld } from '../../src/world/castle/castleMesh';
import { BLACK_TOWER, EAST_GATE, FOREWALL } from '../../src/world/castle/blackTowerPlan';
import { LOBKOWICZ } from '../../src/world/castle/lobkowiczPlan';
import { CASTLE_COVERED, CHAPEL, LADIES_TERRACES, PALACE_PARTS, FRONT } from '../../src/world/castle/castlePlan';
import { modernFacadeProfileCodes, PROFILE_FLAG } from '../../src/world/modernFacadeProfile';

const buildings = [-4, -3].flatMap((tx) => decodeTile(readFileSync(
  new URL('../../public/data/world/' + tileFile(tx, -1), import.meta.url),
)).buildings);
/** východní brána s Černou věží, vlastní test v blackTower.test.ts */
const EAST_SIDE = [BLACK_TOWER, FOREWALL, EAST_GATE];
const palace = (id: number) => PALACE_PARTS.has(id) || CASTLE_COVERED.has(id);
const place = (list: typeof buildings) => list.map((rec): PlacedBuilding => ({ rec, base: 57, top: 57 + rec.h }) as PlacedBuilding);
const model = (list: PlacedBuilding[]) => [buildTileGeometry(list, () => false)!,
  buildLodGeometry(list.map(({ rec }) => ({ b: rec, base: 57, tx: -4, tz: -1 })), undefined, true)!] as const;
const placed = place(buildings.filter((b) => palace(b.id))), church = place(buildings.filter((b) => CASTLE_PARTS.has(b.id) && !palace(b.id)));
const [near, far] = model(placed), [churchNear, churchFar] = model(church);

/** vzdálenost bodu od nejbližší hrany obrysů OSM */
function outlineDistance(x: number, z: number): number {
  let best = Infinity;
  for (const { rec: { p, holes } } of placed) for (const r of [p, ...(holes ?? [])]) for (let i = 0; i < r.length; i += 2) {
    const j = (i + 2) % r.length, dx = r[j] - r[i], dz = r[j + 1] - r[i + 1];
    const t = Math.max(0, Math.min(1, ((x - r[i]) * dx + (z - r[i + 1]) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(x - r[i] - dx * t, z - r[i + 1] - dz * t));
  }
  return best;
}

describe('Pražský hrad podle castlePlan.ts', () => {
  it('výška dlažby pro lampy sleduje svah a nemění okna ani holé kvádry', () => {
    const streetHeight = (x: number) => 70 + (x + 1500) * 0.02;
    const g = buildTileGeometry(placed.map(b => ({ ...b, streetHeight })), () => false)!;
    let walls = 0, bare = 0, errors = 0;
    for (let i = 0, j = 0; i < g.extra.length; i += 4, j += 3) {
      const w = g.extra[i + 3];
      if (Math.floor(near.extra[i + 2] / PROFILE_FLAG) === CASTLE_CODE) {
        walls++;
        if (Math.floor(w) !== near.extra[i + 3] || Math.abs((w % 1) * CASTLE_STREET_SCALE - streetHeight(g.position[j])) > 0.063) errors++;
      } else {
        if (near.extra[i] >= BARE_WALL && near.extra[i + 1] === -1) bare++;
        if (w !== near.extra[i + 3]) errors++;
      }
      for (let k = 0; k < 3; k++) if (g.extra[i + k] !== near.extra[i + k]) errors++;
    }
    expect(walls).toBeGreaterThan(0);
    expect(bare).toBeGreaterThan(0);
    expect(errors).toBe(0);
  });

  it('nemá výlohy ani markýzy, domy na Malé Straně pod hradbami ano', () => {
    const marked = [[-4, -1], [-3, -1], [-3, -2]].flatMap(([tx, tz]) => {
      const tile = decodeTile(readFileSync(new URL('../../public/data/world/' + tileFile(tx, tz), import.meta.url))), list = place(tile.buildings);
      markShopEdges(list, tile.pois, [], tile.roads);
      return list.filter((b) => b.shopEdges || b.signPois).map((b) => b.rec.id);
    });
    // Vikářská, Jiřská, Zlatá ulička
    for (const id of [28650, 628001627, 3367881, 26426932, 26426915, 1568419041]) expect(marked).not.toContain(id);
    expect(marked.filter((id) => palace(id) || CASTLE_PARTS.has(id))).toEqual([]);
    // Terasa U Zlaté studně je ve 4. patře, původní výloha byla ve společné zdi s 92531.
    expect(marked).not.toContain(440126187);
    for (const id of [92531, 93075, 30765450]) expect(marked).toContain(id);
  });
  it('shader průčelí nepojmenuje proměnnou vyhrazeným slovem GLSL, jinak by se nepřeložily fasády celého města', () => {
    const reserved = 'long|short|double|half|fixed|unsigned|input|output|filter|common|partition|active|asm|class|union|enum|typedef|template|this|resource|goto|inline|noinline|public|static|extern|external|interface|superp|sizeof|cast|namespace|using|patch|sample|subroutine|coherent|volatile|restrict|readonly|writeonly|atomic_uint|attribute|varying|noperspective|hvec[234]|dvec[234]|fvec[234]|sampler3DRect|texture';
    for (const code of [...Object.values(CASTLE_FACADE), CASTLE_FAR_SURFACE]) {
      const plain = String(code).replace(/\/\/.*$/gm, '');
      expect(plain.match(new RegExp(`(?:[,;{(]|\\b(?:float|int|bool|[ib]?vec[234]|mat[234]))\\s*(?:${reserved})\\s*[=,;)]`, 'g')) ?? []).toEqual([]);
    }
  });
  it('nese geometrii stávajícími budovami OSM, takže zůstávají kolize, vstupy i noční zóny', () => {
    expect(placed.map(({ rec }) => rec.id).sort()).toEqual([...PALACE_PARTS.keys(), ...CASTLE_COVERED].sort());
  });

  it('nestojí víc trojúhelníků než dřívější obrysy s jednou střechou (771 zblízka, 133 v dálce), k tomu Matyášova brána, balkon, kaple a chodba', () => {
    const gate = castlePlates(PALACE_PARTS.get(3367557)!().plates!).length;
    expect(gate).toBeLessThanOrEqual(460); // deska s otvory průjezdu a obou vchodů a spáry po jejich stranách
    const portico = castleTriangles(629914929, false, [])!;
    const farPortico = castleTriangles(28649, true, [])!.filter(t => t.p.includes(76.4) || t.p.includes(79.6));
    expect(farPortico.length).toBeLessThanOrEqual(32);
    // Podstavec se znakem, koruna a štítonoši jsou nad deskou. Dříky mají
    // šestnáct stran, pod římsou jsou dvě voluty na každé ze šesti hlavic.
    expect(portico.length).toBeLessThanOrEqual(1200);
    const balcony = castleTriangles(479465454, false, [])!;
    expect(balcony.length).toBeLessThanOrEqual(670); // z toho 80 ostění a křídla dvojích dveří
    const chapel = [false, true].map((away) => castleTriangles(1568419064, away, [])!.length), passage = [false, true].map((away) => castleTriangles(901190410, away, [])!.length);
    expect(passage[0]).toBeLessThanOrEqual(30);
    expect(chapel[0]).toBeLessThanOrEqual(602); // s výklenky vyříznutými do zdi
    expect(chapel[1]).toBeLessThanOrEqual(24);
    const lobkowicz = [false, true].map((away) => castleTriangles(LOBKOWICZ, away, [])!.length);
    expect(lobkowicz[0]).toBeLessThanOrEqual(560); // vlastní test v lobkowicz.test.ts
    expect(lobkowicz[1]).toBeLessThanOrEqual(80);
    const east = [false, true].map((away) => EAST_SIDE.reduce((sum, id) => sum + castleTriangles(id, away, [])!.length, 0));
    expect(east[0]).toBeLessThanOrEqual(480);
    expect(east[1]).toBeLessThanOrEqual(60);
    const halls = palaceHalls().reduce((sum, h) => sum + hallFaces(h).length * 2, 0); // chodby průjezdů, osmnáct otvorů po 18 a čtyři otvory postranních vchodů brány za 30 a jejich zaoblené rohy navíc
    const terraces = LADIES_TERRACES.map(([, , id]) => castleTriangles(id, false, [])!);
    for (const tris of terraces) {
      expect(tris).toHaveLength(24);
      expect(Math.max(...tris.flatMap(t => [t.p[1], t.p[4], t.p[7]]))).toBeCloseTo(68.9);
      expect(tris.filter(t => t.p.includes(48) && t.p.includes(64.2))).toHaveLength(10);
      expect(tris.filter(t => t.p[1] === 68.9 && t.p[4] === 68.9 && t.p[7] === 68.9)).toHaveLength(4);
    }
    // Jiřská: 18 mříží po jedenácti pásech, 75 kvádrů, zeď a krycí deska (2 bloky) a zábradlí (7 bloků).
    const street = castlePlates(PALACE_PARTS.get(28649)!().plates!).length;
    expect(street).toBe(18 * 11 * 2 + 75 * 2);
    expect(PALACE_PARTS.get(28649)!().blocks).toHaveLength(9);
    expect(near.index.length / 3 - street - 90 - terraces.flat().length - gate - portico.length - balcony.length - chapel[0] - passage[0] - lobkowicz[0] - east[0] - halls).toBeLessThanOrEqual(771 + 18 * 18 + 30 + 56);
    const faces = placed.flatMap(({ rec }) => castleTriangles(rec.id, true, rec.p) ?? []);
    const stacks = faces.filter(t => t.p.includes(99.2) && t.p.includes(95.5));
    const attic = faces.filter(t => t.color === '#ebe2cc' && t.p.includes(79.3));
    expect(stacks).toHaveLength(14);
    expect(attic).toHaveLength(3);
    expect(far.index.length / 3 - farPortico.length - stacks.length - attic.length - chapel[1] - passage[1] - lobkowicz[1] - east[1]).toBeLessThanOrEqual(133);
  });

  it('katedrála stojí méně než části OSM (596 zblízka, 289 v dálce, věnec kaplí 213) a sahá po hřeben a špici', () => {
    expect(church).toHaveLength(30);
    expect(churchNear.index.length / 3).toBeLessThanOrEqual(596 + 213);
    expect(churchFar.index.length / 3).toBeLessThanOrEqual(289 + 213); // dálka tu má plný obrys, v bloku LOD1 jen 4 až 5 vrcholů
    for (const g of [churchNear, churchFar]) {
      const ys = [...g.position].filter((_, i) => i % 3 === 1);
      expect(Math.max(...ys)).toBeCloseTo(148.9, 1);
      expect(ys.some((y) => Math.abs(y - 123.3) < 0.01)).toBe(true);
      expect(ys.filter((y) => Math.abs(y - 116) < 0.01)).toHaveLength(16 * 4); // čtyři stěny každé fiály sdílejí špičku
    }
  });

  it('jižní průčelí drží líc obrysu OSM', () => {
    const south = PALACE_PARTS.get(3367557)!().walls.filter((w) => w.front === FRONT.south);
    expect(south.length).toBeGreaterThan(1);
    for (const { p } of south) for (const [u, v] of p) expect(outlineDistance(...toWorld(u, v)), `${u}, ${v}`).toBeLessThan(1.2);
  });

  it('v dálce okap sedí na vnějších zdech, takže shora není vidět do hmoty', () => {
    type P = readonly number[];
    const off = (u: number, v: number, a: P, b: P) => {
      const du = b[0] - a[0], dv = b[1] - a[1], t = Math.max(0, Math.min(1, ((u - a[0]) * du + (v - a[1]) * dv) / (du * du + dv * dv || 1)));
      return Math.hypot(u - a[0] - du * t, v - a[1] - dv * t);
    };
    for (const [id, part] of PALACE_PARTS) {
      if (EAST_SIDE.includes(id)) continue; // okap tu líc přesahuje, krytí celého půdorysu shora hlídá vlastní test
      const { walls, slopes } = part().far;
      for (const { p, top, front } of walls) {
        if (id === 28649 && top === 76.4) continue; // sloupy a zadní zeď končí pod deskou
        if (front !== FRONT.south && front !== FRONT.ladies && front !== FRONT.ladiesStreet && front !== FRONT.plain && p[0][0] !== -167 && p[0][0] !== -114.5) continue;
        for (let i = 0; i + 1 < p.length; i++) for (let k = 0; k <= 8; k++) {
          const u = p[i][0] + (p[i + 1][0] - p[i][0]) * k / 8, v = p[i][1] + (p[i + 1][1] - p[i][1]) * k / 8;
          let best = Infinity;
          for (const { eave } of slopes) for (let j = 0; j + 1 < eave.length; j++) if (Math.abs(eave[j][2] - top) < 0.05 && Math.abs(eave[j + 1][2] - top) < 0.05) best = Math.min(best, off(u, v, eave[j], eave[j + 1]));
          expect(best, `${id}: ${u.toFixed(1)}, ${v.toFixed(1)}`).toBeLessThan(0.15);
        }
      }
    }
  });

  it.each([['paláce LOD0', near], ['paláce LOD1', far], ['katedrála LOD0', churchNear], ['katedrála LOD1', churchFar]] as const)('%s: strany trojúhelníků sedí s normálami a střechy mají výšku pro odtávání', (_, g) => {
    let melting = 0;
    for (let i = 0; i < g.index.length; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => g.index[i + k]);
      const P = (v: number, k: number) => g.position[v * 3 + k];
      const e = [0, 1, 2].map((k) => P(b, k) - P(a, k)), f = [0, 1, 2].map((k) => P(c, k) - P(a, k));
      const n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]];
      expect(n[0] * g.normal[a * 3] + n[1] * g.normal[a * 3 + 1] + n[2] * g.normal[a * 3 + 2]).toBeGreaterThan(0);
      if (g.normal[a * 3 + 1] > 0.3 && g.normal[a * 3 + 1] < 0.999 && g.extra[a * 4 + 3] <= -1) melting++;
    }
    expect(melting).toBeGreaterThan(20);
  });

  it('okna nese vlastní profil fasády, v dálce kód v alfa kanálu', () => {
    expect(modernFacadeProfileCodes().filter((c) => c === CASTLE_CODE)).toHaveLength(1);
    const codes = new Set<number>(), fronts = new Set<number>();
    for (let i = 0; i < near.extra.length; i += 4) if (near.extra[i + 1] > 0) codes.add(Math.floor(near.extra[i + 2] / PROFILE_FLAG));
    for (let i = 3; i < far.extra.length; i += 4) if (far.extra[i] > 0) fronts.add(far.extra[i] - CASTLE_FAR);
    expect([...codes]).toEqual([CASTLE_CODE]);
    expect([...fronts].sort()).toEqual([FRONT.plain, FRONT.south, FRONT.court, FRONT.ladies, FRONT.ludvik, FRONT.vladislav, FRONT.church, FRONT.chapel, FRONT.lobkowicz].sort());
  });

  it('věnec kaplí má kámen lodi, okna jen v širokých polích a zdi až pod stany', () => {
    const rec = church.find((b) => b.rec.id === 901132773)!.rec, walls = castleTriangles(rec.id, false, rec.p)!.filter((t) => t.eave === undefined);
    const nave = castleTriangles(565398669, false, [])!.find((t) => t.eave === undefined)!;
    const bays = walls.map((t) => (t.e[3] % 800) / 100);
    for (const t of walls) { expect(Math.floor(t.e[3] / 800)).toBe(FRONT.aisle); expect(t.color).toBe(nave.color); expect(Math.max(t.p[1], t.p[4], t.p[7])).toBeCloseTo(88.6, 5); }
    expect(bays.filter((b) => b > 2.6).length).toBeGreaterThan(30);
    expect(Math.max(...bays)).toBeLessThanOrEqual(7.99);
    // stěna u hlavní lodi (39 m) a u transeptu (22 m) není vidět a nestaví se
    const long = walls.map((t) => { const [x, z] = [0, 1, 2].map((i) => [t.p[i * 3], t.p[i * 3 + 2]]).reduce((m, q) => [Math.max(m[0], Math.abs(q[0] - t.p[0])), Math.max(m[1], Math.abs(q[1] - t.p[2]))], [0, 0]); return Math.hypot(x, z); });
    expect(Math.max(...long)).toBeLessThan(21.5);
  });

  it('štít katedrály nese kresbu se středem pod vrcholem a v dálce nemá noční okna', () => {
    const tris = castleTriangles(565398669, false, [])!.filter((t) => Math.floor(t.e[3] / 800) === FRONT.gable);
    expect(tris).toHaveLength(1);
    const { p, e } = tris[0], tip = [0, 1, 2].reduce((a, b) => (p[b * 3 + 1] > p[a * 3 + 1] ? b : a));
    const bay = (e[3] % 800) / 100, u = [0, 1, 2].map((i) => e[i * 4]);
    expect(u[tip]).toBeCloseTo(bay, 0);
    expect(Math.max(...u) - Math.min(...u)).toBeCloseTo(bay * 2, 1);
    for (let i = 0; i < 3; i++) expect(e[i * 4 + 1]).toBeCloseTo(p[i * 3 + 1] - CASTLE_DATUM, 5);
    let far = 0;
    for (let i = 3; i < churchFar.extra.length; i += 4) if (churchFar.extra[i] === CASTLE_FAR + FRONT.gable) { far++; expect(churchFar.extra[i - 1]).toBe(1); }
    expect(far).toBe(3);
  });

  it('podíl modré odlišuje žlutá nádvorní průčelí od krémových a sgrafitových', () => {
    const share = new Set<number>();
    for (let i = 0; i < near.extra.length / 4; i++) if (near.extra[i * 4 + 1] > 0 && Math.floor(near.extra[i * 4 + 3] / 800) === FRONT.court) share.add(near.color[i * near.color.length / (near.position.length / 3) + 2] / near.color[i * near.color.length / (near.position.length / 3)]);
    const list = [...share];
    expect(list.filter((s) => s < 0.5).length).toBeGreaterThan(0);
    expect(list.filter((s) => s > 0.62).length).toBeGreaterThan(0);
    expect(list.filter((s) => s >= 0.5 && s <= 0.62)).toEqual([]);
  });

  it('komíny, vikýře a štíty nesou výšku nad datem pro noční nasvícení', () => {
    let bare = 0;
    for (let i = 0; i < near.extra.length / 4; i++) {
      const [x, y, z] = near.extra.subarray(i * 4, i * 4 + 3);
      if (y !== -1 || z !== 0) continue;
      expect(x).toBeCloseTo(BARE_WALL + near.position[i * 3 + 1] - CASTLE_DATUM, 2);
      bare++;
    }
    expect(bare).toBeGreaterThan(500);
    const sh = { uniforms: {}, vertexShader: '#include <common>\n#include <project_vertex>', fragmentShader: '#include <common>\n#include <emissivemap_fragment>' };
    const m = new MeshStandardMaterial();
    applyFloodlight(m, 'buildings');
    m.onBeforeCompile(sh as never, null as never);
    expect(sh.fragmentShader).toContain(`vFac.x - ${BARE_WALL.toFixed(1)}`);
  });

  it('Matyášova brána vystupuje z průčelí západního křídla a hranol z OSM se nekreslí', () => {
    expect(CASTLE_COVERED.has(479512076)).toBe(true);
    const gate = PALACE_PARTS.get(3367557)!().plates!, [a, b] = [[-141.5, 30.4], [-135.3, 55.5]], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    // líc kladně do nádvoří a pod podrobnou bránou v Ultra (0,34 + 0,42 m), kresba vždy aspoň 4 cm nad podkladem
    for (const { c, z1, z0 } of gate) {
      const out = -((c[0] - a[0]) * (b[1] - a[1]) - (c[1] - a[1]) * (b[0] - a[0])) / l + z1;
      expect(out).toBeGreaterThan(0.15);
      expect(out).toBeLessThan(0.7);
      if (z0) expect(z1 - z0).toBeGreaterThan(0.03);
    }
    // stojí mezi dlažbou a okapem, obrysy jdou proti směru hodin
    for (const { pts } of gate) {
      for (const [x, y] of pts) { expect(Math.abs(x)).toBeLessThan(7); expect(y).toBeGreaterThan(70); expect(y).toBeLessThan(90); }
      expect(pts.reduce((sum, [x, y], i) => { const [q, h] = pts[(i + 1) % pts.length]; return sum + x * h - q * y; }, 0)).toBeGreaterThan(0);
    }
  });

  it('balkon na III. nádvoří stojí na sloupech místo plné budovy a drží její obrys', () => {
    const rec = buildings.find((b) => b.id === 479465454)!, list = castleTriangles(rec.id, false, rec.p)!;
    const xs = rec.p.filter((_, i) => !(i % 2)), zs = rec.p.filter((_, i) => i % 2);
    for (const { p } of list) for (let i = 0; i < 9; i += 3) {
      expect(p[i]).toBeGreaterThan(Math.min(...xs) - 1.5); expect(p[i]).toBeLessThan(Math.max(...xs) + 1.5);
      expect(p[i + 2]).toBeGreaterThan(Math.min(...zs) - 1.5); expect(p[i + 2]).toBeLessThan(Math.max(...zs) + 1.5);
    }
    // deska je vidět zdola i shora; pod ní zůstává volno mezi sloupy
    expect(list.some(({ n, p }) => n[1] < -0.9 && p[1] > 75)).toBe(true);
    const low = list.filter(({ p, n }) => Math.min(p[1], p[4], p[7]) < 72 && Math.abs(n[1]) < 0.1);
    expect(Math.max(...low.map(({ p }) => Math.max(Math.hypot(p[3] - p[0], p[5] - p[2]), Math.hypot(p[6] - p[3], p[8] - p[5]))))).toBeLessThan(2.5);
    // sokly i dveře sahají pod nejnižší terén u průčelí (68,48 m), nic nevisí ve vzduchu
    expect(Math.min(...list.flatMap(({ p }) => [p[1], p[4], p[7]]))).toBeLessThan(68.4);
    for (const id of [1175378493, 1175378494]) expect(CASTLE_COVERED.has(id)).toBe(true);
  });

  it('pod balkonem na III. nádvoří se projde ke dveřím, zastaví jen sokly sloupů a průčelí', () => {
    const y = 68.7, terrain = { bbox: { minX: -3000, minZ: -3000, maxX: 3000, maxZ: 3000 }, heightAt: () => y, water: { pool: () => 0, levels: [0] } };
    const c = new Collision(terrain as never, { walls: [], deckAt: () => null } as never);
    c.addTile('hrad', buildings.filter((b) => palace(b.id)).map((rec) => ({ rec, base: y, top: y + rec.h })) as never);
    // s podél průčelí, d od něj do nádvoří (stejně jako balcony v castlePlan.ts)
    const at = (s: number, d: number) => toWorld(6.3 + 0.8847 * s - 0.4662 * d, 74.63 - 0.4662 * s - 0.8847 * d);
    for (const s of [-6.6, 2]) for (let d = 9; d >= 0.8; d -= 0.2) {
      const [x, z] = at(s, d);
      expect(c.resolve(x, z, 0.35, y).hit, `s ${s}, d ${d.toFixed(1)}`).toBe(false);
      expect(c.inside(x, z, y + 0.5)).toBe(false);
      expect(c.groundAt(x, z, y).y).toBe(y);
    }
    // průčelí za dveřmi a sokl sloupu drží, deska nese shora
    expect(c.resolve(...at(2, -0.1), 0.35, y).hit).toBe(true);
    expect(c.resolve(...at(0.2, 5.15 + 0.5), 0.35, y).hit).toBe(true);
    expect(c.solidSurfaceAt(...at(0.2, 3), 80)).toBeCloseTo(76.1, 2);
  });

  it('kaple sv. Kříže drží obrys OSM, stojí na dlažbě a lucerna z OSM se nekreslí dvakrát', () => {
    expect(CASTLE_COVERED.has(455569006)).toBe(true);
    const rec = buildings.find((b) => b.id === 1568419064)!, { walls } = PALACE_PARTS.get(rec.id)!(), top = castleTriangles(rec.id, false, rec.p)!.flatMap(({ p }) => [p[1], p[4], p[7]]);
    for (const { p } of walls) for (const [u, v] of p) expect(outlineDistance(...toWorld(u, v)), `${u}, ${v}`).toBeLessThan(0.1);
    expect(Math.max(...top)).toBeCloseTo(93.6, 1);
    // sochy stojí na římsách výklenků, i kdyby se terén pod kaplí změnil
    expect(TOWERS.find((t) => t.key === 'holyCrossSaints')!.datum).toBe(CHAPEL.ground);
    expect(top.some((y) => Math.abs(y - CHAPEL.ground - SAINTS.foot) < 1e-6)).toBe(true);
    // stěny míří ven: součet normál vážený polohou od středu je kladný
    for (const { p, n } of castleTriangles(rec.id, true, rec.p)!) if (Math.abs(n[1]) < 0.01) { const [x, z] = toWorld(-88.8, 46); expect((p[0] + p[3] - 2 * x) * n[0] + (p[2] + p[5] - 2 * z) * n[2]).toBeGreaterThan(0); }
  });

  it('komíny vyrůstají ze střechy, žádný nevisí nad hřebenem', () => {
    const { blocks, slopes } = PALACE_PARTS.get(3367557)!();
    for (const { c: [u, v], y0 } of blocks) {
      const spots = slopes.flatMap(({ ridge }) => ridge.slice(1).flatMap((q, i) => Array.from({ length: 21 }, (_, k) => ridge[i].map((x, j) => x + (q[j] - x) * k / 20))));
      const [, , top] = spots.reduce((a, p) => (Math.hypot(p[0] - u, p[1] - v) < Math.hypot(a[0] - u, a[1] - v) ? p : a));
      expect(y0).toBeLessThan(top);
    }
  });

  it('po střechách se dá chodit', () => {
    const faces = buildWalkableRoofSupport(placed.find(({ rec }) => rec.id === 3367557)!)!;
    expect(faces.length % 9).toBe(0);
    expect(faces.length / 9).toBeGreaterThan(80);
  });
});
