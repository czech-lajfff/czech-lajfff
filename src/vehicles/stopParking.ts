// Zaparkovaná auta nestojí v prostoru zastávky: 30 m před označníkem a 5 m za ním (zákon o provozu na pozemních
// komunikacích) a mezi kolejí a nástupní hranou vůbec. Místa v datech vyřazuje pipeline jen podle označníků a přístřešků
// z OSM, nástupiště tramvají bez přístřešku nezná. Tady rozhodují zastávky z jízdních řádů. Čistá logika bez three.js a DOM.
import type { TransitRoute } from '../data/types';
import type { StandGeo } from '../transit/stopStand';

/** prostor zastávky ve směru jízdy před označníkem a za ním (m) */
const BEFORE = 30, AFTER = 5;
/** půlka délky zaparkovaného auta (m) */
const HALF = 2.2;
/** vpravo od osy trasy: auta po směru jízdy u obrubníku, jinak natočená jen na nástupišti (m) */
const SIDE = 12, PLATFORM = 6;
const CELL = 50;

/** zastávky tramvají, autobusů a trolejbusů [x, z, směr]… na ose trasy; `stop` z jízdních řádů je u každého směru jiný */
export function parkingStops(routes: readonly TransitRoute[]): Float32Array {
  const out: number[] = [], seen = new Set<string>();
  for (const r of routes) {
    if (r.mode !== 'tram' && r.mode !== 'bus' && r.mode !== 'trolleybus') continue;
    for (const { shape: p, stops } of r.variants) for (const s of p.length < 4 ? [] : stops) {
      const key = `${Math.round(s.x)},${Math.round(s.z)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      let best = Infinity, bx = 0, bz = 0, h = 0;
      for (let i = 2; i < p.length; i += 2) {
        const ax = p[i - 2], az = p[i - 1], dx = p[i] - ax, dz = p[i + 1] - az, l2 = dx * dx + dz * dz;
        if (!l2) continue;
        const t = Math.max(0, Math.min(1, ((s.x - ax) * dx + (s.z - az) * dz) / l2)), d = Math.hypot(s.x - ax - dx * t, s.z - az - dz * t);
        if (d < best) { best = d; bx = ax + dx * t; bz = az + dz * t; h = Math.atan2(dx, dz); }
      }
      if (best < Infinity) out.push(bx, bz, h);
    }
  }
  return Float32Array.from(out);
}

export class StopZones {
  /** zastávky, jejichž okolí `r` zasahuje do obdélníku, ve stejném tvaru [x, z, směr]… */
  around(x0: number, z0: number, x1: number, z1: number, r: number): number[] {
    const out: number[] = [], s = this.stops;
    for (let i = 0; i < s.length; i += 3) if (s[i] > x0 - r && s[i] < x1 + r && s[i + 1] > z0 - r && s[i + 1] < z1 + r) out.push(s[i], s[i + 1], s[i + 2]);
    return out;
  }

  private cells = new Map<number, number[]>();
  constructor(private stops: ArrayLike<number>) {
    for (let i = 0; i < stops.length; i += 3) {
      const k = this.key(Math.floor(stops[i] / CELL), Math.floor(stops[i + 1] / CELL)), l = this.cells.get(k);
      if (l) l.push(i); else this.cells.set(k, [i]);
    }
  }
  private key(i: number, j: number): number { return (i + 4096) * 8192 + j + 4096; }

  /** směr zastávky, v délce jejíhož nástupiště bod vpravo od koleje leží (do SIDE m od ní), jinak null */
  platform(x: number, z: number): number | null {
    const i = Math.floor(x / CELL), j = Math.floor(z / CELL), s = this.stops;
    for (let a = i - 1; a <= i + 1; a++) for (let b = j - 1; b <= j + 1; b++) for (const k of this.cells.get(this.key(a, b)) ?? []) {
      const fx = Math.sin(s[k + 2]), fz = Math.cos(s[k + 2]), dx = x - s[k], dz = z - s[k + 1], ahead = dx * fx + dz * fz, right = dz * fx - dx * fz;
      if (ahead > -PLATFORM_BEFORE && ahead < PLATFORM_AFTER && right > 0 && right < SIDE) return s[k + 2];
    }
    return null;
  }

  /** zasahuje auto se středem (x, z) a směrem h do prostoru některé zastávky? */
  hit(x: number, z: number, h: number): boolean {
    const i = Math.floor(x / CELL), j = Math.floor(z / CELL), s = this.stops;
    for (let a = i - 1; a <= i + 1; a++) for (let b = j - 1; b <= j + 1; b++) for (const k of this.cells.get(this.key(a, b)) ?? []) {
      const fx = Math.sin(s[k + 2]), fz = Math.cos(s[k + 2]), dx = x - s[k], dz = z - s[k + 1], behind = -(dx * fx + dz * fz), right = dz * fx - dx * fz;
      if (behind < -AFTER - HALF || behind > BEFORE + HALF || right < 0) continue;
      if (right < (Math.cos(h - s[k + 2]) > 0.7 ? SIDE : PLATFORM)) return true;
    }
    return false;
  }
}

/** místa parkování [x, z, směr]… bez těch v prostoru zastávek */
export function filterParkingStops(cars: Float32Array, zones: StopZones): Float32Array {
  const out: number[] = [];
  for (let i = 0; i + 2 < cars.length; i += 3) if (!zones.hit(cars[i], cars[i + 1], cars[i + 2])) out.push(cars[i], cars[i + 1], cars[i + 2]);
  return out.length === cars.length ? cars : Float32Array.from(out);
}

/** nástupiště: zvýšená plocha u koleje (těžiště od osy) před označníkem a za ním; bývá delší než zákonných 30 m */
const PLATFORM_AXIS = 4.5, PLATFORM_BEFORE = 50, PLATFORM_AFTER = 10;
/** střed auta od nástupiště: v pruhu mezi ostrůvkem a protějším obrubníkem by stál v cestě (m) */
const ALONG = 3.5;

/** nakreslená nástupiště a ostrůvky dlaždice: trojúhelníky [ax, az, bx, bz, cx, cz]…; `axis` = vzdálenost od osy tramvajové koleje,
 *  `stops` = [x, z, směr]… z `parkingStops`, `mapped` = obrysy nástupišť z OSM, ty platí v celé délce */
export function platformFaces(geo: readonly (StandGeo | null)[], axis: (x: number, z: number) => number, stops: ArrayLike<number>, raised: (kind: number) => boolean, mapped: readonly (readonly number[])[] = []): Float32Array {
  const out: number[] = [];
  const atStop = (x: number, z: number): boolean => {
    for (let i = 0; i < stops.length; i += 3) {
      const dx = x - stops[i], dz = z - stops[i + 1], ahead = dx * Math.sin(stops[i + 2]) + dz * Math.cos(stops[i + 2]);
      if (ahead > -PLATFORM_BEFORE && ahead < PLATFORM_AFTER && dx * dx + dz * dz - ahead * ahead < 144) return true;
    }
    return mapped.some((p) => {
      for (let i = 2; i < p.length; i += 2) {
        const dx = p[i] - p[i - 2], dz = p[i + 1] - p[i - 1], t = Math.max(0, Math.min(1, ((x - p[i - 2]) * dx + (z - p[i - 1]) * dz) / (dx * dx + dz * dz || 1)));
        if (Math.hypot(x - p[i - 2] - dx * t, z - p[i - 1] - dz * t) < 2.5) return true;
      }
      return false;
    });
  };
  if (!stops.length && !mapped.length) return new Float32Array(0);
  for (const g of geo) if (g) for (let i = 0; i < g.index.length; i += 3) {
    const a = g.index[i] * 3, b = g.index[i + 1] * 3, c = g.index[i + 2] * 3, p = g.position;
    if (!raised(Math.round(g.road[g.index[i] * 4 + 3]) >> 8)) continue;
    // svislá čela obrubníků nemají v půdorysu plochu
    if (Math.abs((p[b] - p[a]) * (p[c + 2] - p[a + 2]) - (p[c] - p[a]) * (p[b + 2] - p[a + 2])) < 0.02) continue;
    const x = (p[a] + p[b] + p[c]) / 3, z = (p[a + 2] + p[b + 2] + p[c + 2]) / 3;
    if (axis(x, z) > PLATFORM_AXIS || !atStop(x, z)) continue;
    out.push(p[a], p[a + 2], p[b], p[b + 2], p[c], p[c + 2]);
  }
  return Float32Array.from(out);
}

/** místa parkování bez těch na nástupištích a těsně podél nich */
export function filterParkingPlatforms(cars: Float32Array, faces: Float32Array): Float32Array {
  if (!faces.length) return cars;
  const out: number[] = [];
  for (let i = 0; i + 2 < cars.length; i += 3) if (!nearFace(faces, cars[i], cars[i + 1])) out.push(cars[i], cars[i + 1], cars[i + 2]);
  return out.length === cars.length ? cars : Float32Array.from(out);
}

/** místa parkování bez těch mezi kolejí a jízdním pruhem v délce nástupiště: od koleje dál má takové auto zase vozovku,
 *  auto u obrubníku tam má chodník. `axis` = vzdálenost od osy tramvajové koleje, `road` = leží bod na vozovce? */
export function filterParkingRefuges(cars: Float32Array, zones: StopZones, axis: (x: number, z: number) => number, road: (x: number, z: number) => boolean): Float32Array {
  const out: number[] = [];
  for (let i = 0; i + 2 < cars.length; i += 3) {
    const x = cars[i], z = cars[i + 1], h = axis(x, z) < 6 ? zones.platform(x, z) : null;
    if (h !== null && [2, 2.75, 3.5].every((u) => road(x - Math.cos(h) * u, z + Math.sin(h) * u))) continue;
    out.push(x, z, cars[i + 2]);
  }
  return out.length === cars.length ? cars : Float32Array.from(out);
}

function nearFace(f: Float32Array, x: number, z: number): boolean {
  for (let i = 0; i < f.length; i += 6) {
    if (Math.min(f[i], f[i + 2], f[i + 4]) > x + ALONG || Math.max(f[i], f[i + 2], f[i + 4]) < x - ALONG) continue;
    if (Math.min(f[i + 1], f[i + 3], f[i + 5]) > z + ALONG || Math.max(f[i + 1], f[i + 3], f[i + 5]) < z - ALONG) continue;
    let left = 0, right = 0;
    for (let k = 0; k < 6; k += 2) {
      const ax = f[i + k], az = f[i + k + 1], dx = f[i + (k + 2) % 6] - ax, dz = f[i + (k + 2) % 6 + 1] - az, l2 = dx * dx + dz * dz || 1;
      if (dx * (z - az) - dz * (x - ax) > 0) left++; else right++;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
      if (Math.hypot(x - ax - dx * t, z - az - dz * t) < ALONG) return true;
    }
    if (!left || !right) return true;
  }
  return false;
}
