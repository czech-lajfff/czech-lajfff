import { setImmediate } from 'node:timers/promises';
// Model památky skrývá části budov z OSM (`ids`): jejich půdorys musí zakrýt sám, nebo jiný dům, jinak ve městě zůstane díra.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { Mesh, Vector3 } from 'three';
import { decodeTile, tileFile, TILE_SIZE } from '../../src/data/worldCodec.mjs';
import type { BuildingRec } from '../../src/data/types';
import { pointInRing } from '../../src/core/util';
import { isHiddenBuilding, TOWERS, type TowerSite } from '../../src/world/landmarkRules';
import { TOWER_MODELS, TowerKit } from '../../src/world/towerModels';
import { Mason } from '../../src/world/ultra/landmarks/mason';
import { MODELS } from '../../src/world/ultra/landmarks/models';
import { parseStatues, type Statues } from '../../src/world/ultra/landmarks/statues';

const STEP = 0.5;
const tiles = new Map<string, BuildingRec[]>();
const around = (x: number, z: number, r: number): BuildingRec[] => {
  const out = new Map<number, BuildingRec>(), n = (v: number) => Math.floor(v / TILE_SIZE);
  for (let tz = n(z - r); tz <= n(z + r); tz++) for (let tx = n(x - r); tx <= n(x + r); tx++) {
    const f = tileFile(tx, tz);
    if (!tiles.has(f)) tiles.set(f, decodeTile(readFileSync(new URL(`../../public/data/world/${f}`, import.meta.url))).buildings);
    for (const b of tiles.get(f)!) out.set(b.id, b);
  }
  return [...out.values()];
};
/** mřížka po půl metru nad rozsahem skrytých částí */
class Grid {
  readonly x0: number; readonly z0: number; readonly nx: number; readonly nz: number; readonly cell: Uint8Array;
  constructor(rings: number[][]) {
    const xs = rings.flatMap((p) => p.filter((_, i) => i % 2 === 0)), zs = rings.flatMap((p) => p.filter((_, i) => i % 2));
    this.x0 = Math.min(...xs) - 1; this.z0 = Math.min(...zs) - 1;
    this.nx = Math.ceil((Math.max(...xs) + 1 - this.x0) / STEP); this.nz = Math.ceil((Math.max(...zs) + 1 - this.z0) / STEP);
    this.cell = new Uint8Array(this.nx * this.nz);
  }
  openSquare(i: number, j: number): boolean {
    for (let row = j - 1; row <= j + 1; row++) {
      const k = row * this.nx + i;
      if (this.cell[k - 1] !== 2 || this.cell[k] !== 2 || this.cell[k + 1] !== 2) return false;
    }
    return true;
  }
  /** vyplní body uvnitř obrysů (sudá–lichá, dvory jako další obrysy) po řádcích */
  fill(rings: number[][], value = 1, only?: number): void {
    let lo = Infinity, hi = -Infinity;
    for (const p of rings) for (let i = 1; i < p.length; i += 2) { lo = Math.min(lo, p[i]); hi = Math.max(hi, p[i]); }
    for (let j = Math.max(0, Math.floor((lo - this.z0) / STEP)); j < this.nz; j++) {
      const z = this.z0 + (j + 0.5) * STEP, cut: number[] = [];
      if (z > hi) break;
      for (const p of rings) for (let i = 0, k = p.length - 2; i < p.length; k = i, i += 2)
        if (p[i + 1] > z !== p[k + 1] > z) cut.push(p[i] + (z - p[i + 1]) / (p[k + 1] - p[i + 1]) * (p[k] - p[i]));
      cut.sort((a, b) => a - b);
      for (let c = 1; c < cut.length; c += 2)
        for (let i = Math.max(0, Math.ceil((cut[c - 1] - this.x0) / STEP - 0.5)); i < this.nx && this.x0 + (i + 0.5) * STEP <= cut[c]; i++)
          if (only === undefined || this.cell[j * this.nx + i] === only) this.cell[j * this.nx + i] = value;
    }
  }
}
const ULTRA = 3;
const statues = (name?: string): Statues => {
  if (!name) return new Map();
  const raw = inflateSync(readFileSync(`public/models/ultra/sochy-${name}.bin`));
  return parseStatues(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer);
};
interface Hole { id: number; m2: number; at: [number, number] }
/** kusy půdorysu skrytých částí bez náhrady, aspoň 1,5 m široké; `solid` = místo modelu jeho kolize */
function holes(t: TowerSite, lod: number, solid: boolean): Hole[] {
  const own = new Set(t.ids), parts = around(t.c[0], t.c[1], t.reach ?? Math.max(60, Math.hypot(t.w, t.d) / 2 + 30));
  const cs = Math.cos(t.a), sn = Math.sin(t.a);
  const rings = (b: BuildingRec): number[][] => [b.p, ...(b.holes ?? [])].map((p) => {
    const out: number[] = [];
    for (let i = 0; i < p.length; i += 2) { const x = p[i] - t.c[0], z = p[i + 1] - t.c[1]; out.push(x * cs + z * sn, -x * sn + z * cs); }
    return out;
  });
  const hidden = parts.filter((b) => own.has(b.id));
  if (!hidden.length) return [];
  const g = new Grid(hidden.flatMap(rings));
  if (lod === ULTRA) {
    const model = MODELS[t.key], m = new Mason(3);
    if (!model) return [];
    model.build(m, statues(model.statues));
    const { base, fine } = m.pack();
    const triangle = [[0, 0, 0, 0, 0, 0]];
    for (const q of [base, fine]) if (q) for (let i = 0; i < q.index.length; i += 3) {
      for (let n = 0; n < 3; n++) {
        const e = q.index[i + n] * 3;
        triangle[0][2 * n] = q.position[e];
        triangle[0][2 * n + 1] = q.position[e + 2];
      }
      g.fill(triangle);
    }
  }
  const k = new TowerKit(); k.lod = lod % ULTRA; if (lod !== ULTRA) TOWER_MODELS[t.key](k); k.group.updateMatrixWorld(true);
  if (solid) for (const w of k.walls) g.fill([w.p]);
  else k.group.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    const pos = o.geometry.attributes.position, ix = o.geometry.index, v = new Vector3();
    for (let i = 0; i < (ix?.count ?? pos.count); i += 3) {
      const p: number[] = [];
      for (let n = 0; n < 3; n++) { v.fromBufferAttribute(pos, ix ? ix.getX(i + n) : i + n).applyMatrix4(o.matrixWorld); p.push(v.x, v.z); }
      g.fill([p]);
    }
  });
  for (const b of parts) if (!own.has(b.id)) g.fill(rings(b)); // sousední dům, nebo část jiné památky
  const out: Hole[] = [];
  for (const b of hidden) {
    g.fill(rings(b), 2, 0);
    let m2 = 0, at: [number, number] = [0, 0];
    for (let j = 1; j < g.nz - 1; j++) for (let i = 1; i < g.nx - 1; i++)
      if (g.cell[j * g.nx + i] === 2 && g.openSquare(i, j)) {
        if (!m2) at = [g.x0 + i * STEP, g.z0 + j * STEP];
        m2 += STEP * STEP;
      }
    if (m2) out.push({ id: b.id, m2, at: [Math.round(at[0]), Math.round(at[1])] });
    g.fill(rings(b), 0, 2);
  }
  return out;
}
/** památky přestavěné v #1412 */
const REBUILT = ['agnesConvent', 'krizovnici', 'belfry', 'mikulas', 'mikulasOldTown', 'brevnovMargaret', 'emauzy', 'pinkasSynagogue', 'klausSynagogue',
  'maiselSynagogue', 'jewishTownHall', 'spanishSynagogue', 'jubileeSynagogue', 'staronovaSynagogue', 'stUrsula', 'svIgnac', 'svProkop', 'svJakub', 'fantaStation',
  'sitkovWater', 'oldTownWater', 'petrzilkaWater', 'strahovMonastery', 'salvator', 'powder', 'rudolfinum', 'stateOpera'];
/**
 * Povolená volná místa v m² [model blízko, střední, dálka, kolize]; Ultra má stejnou mez jako model blízko. Mezera nikam nevede, nebo tudy vede skutečný průchod;
 * hodnoty jsou změřené, větší díra test shodí.
 */
const FREE: Record<number, [number, number, number, number]> = {
  2390824: [3, 3, 3, 3], // Anežský klášter: cíp dvora vedle chodby
  30825232: [34, 37, 63, 37], // Židovská radnice: pruh dvora na východě, v IPR tam nic nestojí; v dálce chybí i nízká spojka
  28518987: [5, 5, 5, 5], // Maiselova synagoga: výklenek na jižní straně, obrys OSM je tam o metr větší než IPR
  27113302: [0, 0, 0, 60], // sv. Ignác: průchozí sloupový portikus
  27895500: [11, 11, 20, 16], // sv. Prokop: okraj obrysu OSM, dřívější model tu měl 31–37 m²
  458091993: [12, 12, 12, 12], // Fantova budova: pás do 1,5 m podél volné strany křídla
  458092749: [0, 0, 0, 73], // Fantova budova: průchozí vjezd
  34638497: [4, 4, 253, 0], 6268801: [0, 0, 1072, 36], 455093460: [0, 0, 4, 0], // Strahov: nízké části se v dálce vynechávají
  1269006776: [0, 0, 0, 18], // sv. Salvátor: průchozí portikus
  27124370: [0, 0, 0, 109], 225234255: [0, 0, 0, 29], 482524681: [0, 0, 0, 108], 482524682: [0, 0, 0, 85], // Prašná brána: průjezd
  497192157: [0, 0, 0, 1], 497192160: [0, 0, 0, 2], 497192161: [0, 0, 0, 1], 668207433: [0, 0, 0, 11], 1366644296: [0, 0, 0, 29], // Rudolfinum: schody a krytý nájezd
  456415617: [16, 16, 16, 0], 489754216: [0, 0, 0, 8], 489754219: [0, 0, 0, 24], // Státní opera: okraj zadní strany, portikus
};

// Každá památka je samostatný test: mez jedné už nezávisí na počtu ostatních. Ultra se počítá zvlášť.
describe('půdorysy skrytých částí OSM zakrývá model nebo sousední dům ve všech úrovních i v kolizích', () => {
  const site = (key: string) => TOWERS.find((x) => x.key === key)!;
  it.each(REBUILT)('%s', async (key) => {
    await setImmediate();
    const t = site(key);
    expect(t, key).toBeDefined();
    [0, 1, 2, 3].forEach((n) => {
      const open = holes(t, n % 3, n === 3).filter((h) => h.m2 > (FREE[h.id]?.[n] ?? 0));
      expect(open, `${key}: ${n === 3 ? 'kolize' : `úroveň ${n}`}`).toEqual([]);
    });
  }, 10_000);
  it.each(REBUILT)('%s v Ultra', async (key) => {
    await setImmediate();
    const open = holes(site(key), ULTRA, false).filter((h) => h.m2 > (FREE[h.id]?.[0] ?? 0));
    expect(open, `${key}: Ultra`).toEqual([]);
  }, 10_000);
});

// Ostatní památky mají volná místa daná běžným modelem, Ultra je nesmí zvětšit (1 m² = mřížka u šikmých hran).
describe('Ultra model ostatních památek nenechává v půdorysu větší díru než model zblízka', () => {
  const rest = TOWERS.filter((t) => t.ids.length && MODELS[t.key] && !REBUILT.includes(t.key));
  it('je jich přes dvacet', () => expect(rest.length).toBeGreaterThan(20));
  it.each(rest.map((t) => [t.key, t] as const))('%s', async (_, t) => {
    await setImmediate();
    const near = new Map(holes(t, 0, false).map((h) => [h.id, h.m2]));
    expect(holes(t, ULTRA, false).filter((h) => h.m2 > (near.get(h.id) ?? 0) + 1), t.key).toEqual([]);
  }, 10_000);
});

it('mezera vedle průčelí sv. Mikuláše na Malé Straně je zavřená a střecha spojovacího křídla nepřesahuje korunu lodi', () => {
  const t = TOWERS.find((x) => x.key === 'mikulas')!, { a, c } = t, k = new TowerKit(); TOWER_MODELS.mikulas(k);
  const at = (x: number, z: number): [number, number] => [c[0] + x * Math.cos(a) - z * Math.sin(a), c[1] + x * Math.sin(a) + z * Math.cos(a)];
  const near = around(c[0], c[1], 60).filter((b) => !isHiddenBuilding(b));
  // příčný řez mezerou po 10 cm od lodi k fakultě: hráč nikde neprojde
  for (const x of [-15, -10, -5, -1]) for (let z = -15; z > -18.6; z -= 0.1) {
    const [wx, wz] = at(x, z);
    expect(k.walls.some((w) => pointInRing(x, z, w.p)) || near.some((b) => pointInRing(wx, wz, b.p)), `${x}, ${z.toFixed(1)}`).toBe(true);
  }
});
