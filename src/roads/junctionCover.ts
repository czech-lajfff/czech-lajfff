// U severního předmostí Štefánikova mostu stojí rampa nábřeží nad kolejemi a mezi nimi byla díra (#1408). Zakryje ji asfalt
// od jižního kraje rampy k nakreslenému pásu trati (`junctionCover`, jen kresba). Zídky trati v klínu se ruší celé
// (`openWedge`): kresba, koruny ve výškách hry i překážky, jinak by na vozovce zůstala neviditelná zeď.
import type { RoadRec } from '../data/types';
import { BANK_CROWN, BANK_EDGE, C, KIND, roadCode, type RoadGeo, type WayAttr } from './roadGeometry';
import { carriageLift } from './surfaceLevels';
import { SIDEWALK_MIN_W, SIDEWALK_W } from './walkGauge';

const RAMP = { way: 115721673, minX: 470, maxX: 503, step: 1, reach: 4, under: 0.015 };
/** kde zídky trati pod rampou nejsou */
export const WEDGE = { minX: 486, maxX: 503, minZ: -920, maxZ: -915 };

type Rect = { minX: number; minZ: number; maxX: number; maxZ: number };

/**
 * Zídky trati v klínu: trojúhelníky stáhne do bodu (čísla vrcholů a počty zůstanou) a vyřadí je z překážek (`banks`,
 * po sedmi číslech, podle středu dílu). Volá se před výpočtem herních dat. Klín leží na dvou dlaždicích.
 */
export function openWedge(geo: readonly (RoadGeo | null)[], rect: Rect, banks: number[]): void {
  if (rect.minX >= WEDGE.maxX || rect.maxX <= WEDGE.minX || rect.minZ >= WEDGE.maxZ || rect.maxZ <= WEDGE.minZ) return;
  const inside = (x: number, z: number) => x > WEDGE.minX && x < WEDGE.maxX && z > WEDGE.minZ && z < WEDGE.maxZ;
  for (const g of geo) if (g) for (let t = 0; t < g.index.length; t += 3) {
    const code = g.road[4 * g.index[t] + 3], kind = (code >> 8) & 15;
    // stejné plochy, jaké `raisedFaces` bere jako koruny zídek, a kamenný líc pod nimi
    if (!(kind === KIND.curb && (code & 7) === BANK_CROWN || kind === KIND.sidewalk && (code & 7) === BANK_EDGE)) continue;
    const mid = (j: number) => (g.position[3 * g.index[t] + j] + g.position[3 * g.index[t + 1] + j] + g.position[3 * g.index[t + 2] + j]) / 3;
    if (inside(mid(0), mid(2))) g.index[t + 1] = g.index[t + 2] = g.index[t];
  }
  for (let i = banks.length - 7; i >= 0; i -= 7) if (inside((banks[i] + banks[i + 2]) / 2, (banks[i + 1] + banks[i + 3]) / 2)) banks.splice(i, 7);
}

export function junctionCover(geo: (RoadGeo | null)[], rect: Rect, roads: readonly RoadRec[],
  way: (id: number) => WayAttr | undefined, street: (id: number) => ((x: number, z: number) => number) | undefined): void {
  // rampu přidá jen dlaždice, kde začíná (přesah přes její okraj nevadí)
  const r = rect.minX <= RAMP.minX && rect.maxX > RAMP.minX ? roads.find((q) => q.id === RAMP.way) : undefined, road = r && street(r.id);
  const at = geo.findIndex((g) => g);
  if (!r || !road || at < 0) return;
  // nakreslený pás trati v okolí křižovatky
  const track: number[][] = [];
  for (const g of geo) if (g) for (let t = 0; t < g.index.length; t += 3) {
    if (g.road[4 * g.index[t] + 3] >> 8 !== KIND.tram) continue;
    const v = [0, 1, 2].flatMap((k) => [0, 1, 2].map((j) => g.position[3 * g.index[t + k] + j]));
    const x = (v[0] + v[3] + v[6]) / 3, z = (v[2] + v[5] + v[8]) / 3;
    if (x > RAMP.minX - 12 && x < RAMP.maxX + 12 && z > -935 && z < -900) track.push(v);
  }
  const trackY = (x: number, z: number): number | undefined => {
    let best: number | undefined;
    for (const v of track) {
      const d = (v[5] - v[8]) * (v[0] - v[6]) + (v[6] - v[3]) * (v[2] - v[8]);
      if (Math.abs(d) < 1e-6) continue;
      const a = ((v[5] - v[8]) * (x - v[6]) + (v[6] - v[3]) * (z - v[8])) / d, b = ((v[8] - v[2]) * (x - v[6]) + (v[0] - v[6]) * (z - v[8])) / d;
      if (a < -1e-4 || b < -1e-4 || a + b > 1.0001) continue;
      const y = a * v[1] + b * v[4] + (1 - a - b) * v[7];
      if (best === undefined || y > best) best = y;
    }
    return best;
  };
  const a = way(r.id), base = (a?.cls ?? r.t).replace('_link', ''), hw = r.w / 2 + ((a?.flags ?? 0) & 6 ? SIDEWALK_W[base] ?? SIDEWALK_MIN_W : 0);
  const rows: ([number, number, number][] | undefined)[] = [];
  for (let x = RAMP.minX; x <= RAMP.maxX; x += RAMP.step) {
    let row: [number, number, number][] | undefined;
    for (let k = 0; k + 3 < r.p.length && !row; k += 2) {
      const [ax, az, bx, bz] = [r.p[k], r.p[k + 1], r.p[k + 2], r.p[k + 3]], l = Math.hypot(bx - ax, bz - az);
      // kolmice od osy na jih
      let nx = -(bz - az) / l, nz = (bx - ax) / l;
      if (nz < 0) [nx, nz] = [-nx, -nz];
      const u = (x - nx * hw - ax) / (bx - ax), pz = az + (bz - az) * u + nz * hw;
      if (!(u >= 0 && u <= 1)) continue;
      for (let d = 0.05; d <= RAMP.reach; d += 0.05) {
        if (trackY(x + nx * d, pz + nz * d) === undefined) continue;
        // kraj pásu půlením: rampa na něm končí těsně pod povrchem trati
        let out = d - 0.05, inside = d;
        for (let i = 0; i < 8; i++) { const m = (out + inside) / 2; if (trackY(x + nx * m, pz + nz * m) === undefined) out = m; else inside = m; }
        const X = x + nx * inside, Z = pz + nz * inside;
        row = [[x, road(x, pz) + carriageLift(base), pz], [X, trackY(X, Z)! - RAMP.under, Z]];
        break;
      }
    }
    rows.push(row);
  }
  // Kvadrant u Štefánikova mostu má za základem záložní pásy, které most po osazení zahodí (stefanikSurface.ts):
  // rampa proto patří na konec základu, ne na konec pole.
  const g = geo[at]!, cut = g.stefanik, vertices = cut?.vertices ?? g.position.length / 3, indices = cut?.indices ?? g.index.length;
  const position: number[] = [], index: number[] = [];
  for (let i = 0; i + 1 < rows.length; i++) {
    const a = rows[i], b = rows[i + 1];
    if (!a || !b) continue;
    const n = vertices + position.length / 3;
    for (const p of [a[0], a[1], b[0], b[1]]) position.push(...p);
    // řada jde na východ a od rampy na jih: toto pořadí má líc vzhůru
    index.push(n, n + 1, n + 2, n + 2, n + 1, n + 3);
  }
  const added = position.length / 3, code = roadCode(0, false, 0, false, false, KIND.carriage);
  /** vloží `more` za prvních `at` položek */
  const insert = <T extends Float32Array | Uint8Array | Uint16Array | Uint32Array>(old: T, at: number, more: number[]): T => {
    const out = new (old.constructor as new (n: number) => T)(old.length + more.length);
    out.set(old.subarray(0, at)); out.set(more, at); out.set(old.subarray(at), at + more.length);
    return out;
  };
  const each = (of: (i: number) => number[]) => Array.from({ length: added }, (_, i) => of(i)).flat();
  g.color = insert(g.color, 3 * vertices, each(() => [...C.asphalt]));
  g.road = insert(g.road, 4 * vertices, each((i) => [position[3 * i], position[3 * i + 2], 50, code]));
  g.mask = insert(g.mask, vertices, each(() => [0]));
  g.lane = insert(g.lane, vertices, each(() => [0]));
  g.position = insert(g.position, 3 * vertices, position);
  g.index = insert(g.index.map((i) => i >= vertices ? i + added : i), indices, index);
  if (cut) { cut.vertices = vertices + added; cut.indices = indices + index.length; }
}
