import type { TerrainData } from '../data/types';
import type { GeoArrays } from './buildingGeometry';
import type { IprRoof } from './iprRoof';

interface Side {
  joins?: IprRoof['joins'];
  owner: number;
  eligible: boolean;
  outward: boolean;
  low: number;
  high: number;
  start: number;
  end: number;
}

// Jen pro jeden mesh jednoho kvadrantu. Fasády z různých LOD nebo
// dlaždic se nikdy navzájem nezakrývají při výběru indexů.
export class PartyWalls {
  private edges = new Map<string, Side[]>();

  private ranges?: Map<number, [number, number]>;

  constructor(private readonly terrain?: TerrainData, private readonly hideFills = false, readonly continuous = false, private readonly profiles = false) {}

  // Jen svislé výplně mezi fasádou a okapem, nikdy stupně krytiny.
  fills(owner: number, start: number, end: number): void {
    if (this.hideFills) (this.ranges ??= new Map()).set(owner, [start, end]);
  }

  private profileByVertex?: Map<number, Cover>;

  private covered(g: GeoArrays, edge: string, inner: Side, outer: Side, top: number, omit: Uint32Array | Uint8Array, cover?: Cover): void {
    const range = this.ranges?.get(inner.owner);
    if (!range) return;
    const [ax, az, bx, bz] = edge.split(',').map(Number);
    const dx = bx - ax, dz = bz - az, length = Math.hypot(dx, dz);
    // Vrchol a oba konce stěny se zaokrouhlují nezávisle do Float32.
    // V každé ose celkem nejvýše dvě poloviny posledního místa.
    const ex = Math.max(Math.abs(ax), Math.abs(bx)) * 2 ** -23;
    const ez = Math.max(Math.abs(az), Math.abs(bz)) * 2 ** -23;
    for (let v = range[0]; v < range[1]; v++) {
      const k = 3 * v, x = g.position[k] - ax, z = g.position[k + 2] - az;
      const along = x * dx + z * dz, y = g.position[k + 1];
      if (!(along >= 0 && along <= dx * dx + dz * dz && y >= outer.low && (cover || y < top))) continue;
      if (Math.abs(x * dz - z * dx) > ex * Math.abs(dz) + ez * Math.abs(dx)) continue;
      const dot = (g.normal[k] * dz - g.normal[k + 2] * dx) * (inner.outward ? 1 : -1);
      if (g.normal[k + 1] !== 0 || !(dot > 0.99999 * length)) continue;
      if (y < top) omit[v] = inner.start + 2;
      if (cover?.spans.length) this.profileByVertex?.set(v, cover);
    }
  }

  // Vyšší zeď musí zakrýt nižší až po zem. Pokud má mělčí základ,
  // ověříme i terén nad rozdílem soklů. V dosahu LOD0 (900 m, šířka
  // dlaždice 500 m, posun středu sítě do 80 m) platí krok 10 až 80 m.
  // Každý trojúhelník clipmapy má minimum na úseku v koncovém bodě
  // nebo na průsečíku s mřížkou či její úhlopříčkou.
  private buried(edge: string, top: number): boolean {
    const t = this.terrain;
    if (!t || t.cell !== 10 || t.x0 % 10 || t.z0 % 10) return false;
    const [ax, az, bx, bz] = edge.split(',').map(Number);
    const height = (x: number, z: number) => {
      const col = (x - t.x0) / t.cell, row = (z - t.z0) / t.cell;
      return col >= 0 && col < t.nx && row >= 0 && row < t.nz ? t.heights[row * t.nx + col] : NaN;
    };
    for (let s = 10; s <= 80; s *= 2) {
      // Na švu Terrain zprůměruje lichý vrchol se sousedy.
      const minHeight = (x: number, z: number) => {
        let y = height(x, z);
        if (s < 80 && x % 160 === 0 && (z / s) % 2) y = Math.min(y, (height(x, z - s) + height(x, z + s)) / 2);
        if (s < 80 && z % 160 === 0 && (x / s) % 2) y = Math.min(y, (height(x - s, z) + height(x + s, z)) / 2);
        return y;
      };
      const above = (u: number) => {
        const x = ax + u * (bx - ax), z = az + u * (bz - az);
        const i = Math.floor(x / s) * s, j = Math.floor(z / s) * s;
        const a = (x - i) / s, b = (z - j) / s;
        const side = a > b ? minHeight(i + s, j) : minHeight(i, j + s);
        return (1 - Math.max(a, b)) * minHeight(i, j) + Math.abs(a - b) * side +
          Math.min(a, b) * minHeight(i + s, j + s) > top + 0.1;
      };
      if (!above(0) || !above(1)) return false;
      for (const [a, b] of [[ax, bx], [az, bz], [ax - az, bx - bz]]) {
        for (let k = (Math.floor(Math.min(a, b) / s) + 1) * s; k < Math.max(a, b); k += s) {
          if (!above((k - a) / (b - a))) return false;
        }
      }
    }
    return true;
  }

  add(ax: number, az: number, bx: number, bz: number, side: Side,
    joins?: IprRoof['joins']): void {
    const forward = ax < bx || ax === bx && az < bz;
    const k = (forward ? [ax, az, bx, bz] : [bx, bz, ax, az]).join();
    const pair = this.edges.get(k) ?? [];
    pair.push({ ...side, joins: this.continuous ? joins : undefined, outward: side.outward === forward });
    this.edges.set(k, pair);
  }

  // Kontrola na skutečných vrcholech po převodu do Float32. Přijímáme
  // jen obdélník v rovině stěny, případně dva přesně nad sebou.
  private rectangle(p: Float32Array, edge: string, side: Side): boolean {
    const { start, end, low, high } = side;
    if (!side.eligible || !(low < high) || (end - start !== 4 && end - start !== 8)) return false;
    const ax = p[3*start], az = p[3*start + 2], bx = p[3*start + 3], bz = p[3*start + 5];
    if (ax === bx && az === bz) return false;
    const key = ax < bx || ax === bx && az < bz ? [ax, az, bx, bz] : [bx, bz, ax, az];
    if (key.join() !== edge) return false;
    let y = low;
    for (let v = start; v < end; v += 4) {
      const next = p[3*v + 7];
      if (!(next > y)) return false;
      for (let i = 0; i < 4; i++) {
        const a = i === 0 || i === 3;
        const j = 3 * (v + i);
        if (p[j] !== (a ? ax : bx) || p[j + 2] !== (a ? az : bz) || p[j + 1] !== (i < 2 ? y : next)) return false;
      }
      y = next;
    }
    return y === high;
  }

  reduce(g: GeoArrays): void {
    // Až po sbalení vodorovných krytů a ještě před rozdělením do
    // pásů, aby se všechny obálky počítaly z konečných trojic.
    const { index, detail } = g;
    // Stěny mají vlastní vrcholy. U navazujících výplní odlišujeme
    // společné hrany, aby trojici nemohli společně schovat dva sousedé.
    this.profileByVertex = this.profiles ? new Map() : undefined;
    const Mask = this.hideFills ? Uint32Array : Uint8Array;
    const omit = new Mask(g.position.length / 3);
    for (const [edge, pair] of this.edges) {
      if (pair.length !== 2) continue;
      const [a, b] = pair;
      if (a.owner === b.owner || a.outward === b.outward) continue;
      if (!this.rectangle(g.position, edge, a) || !this.rectangle(g.position, edge, b)) continue;
      // Při stejné koruně ponecháme celou hlubší stěnu. Stejnou
      // dvojici rozlišíme podle směru, nezávisle na pořadí domů.
      const first = a.high !== b.high ? a.high < b.high :
        a.low !== b.low ? a.low > b.low : a.outward;
      const [inner, outer] = first ? [a, b] : [b, a];
      if (this.hideFills) {
        // Společnou zeď uzavírá i protější štít. Jeho nejnižší
        // ověřená výška platí pro celou délku, ne jen pro oba rohy.
        const profile = (): Cover | undefined => this.profiles ? { axis: 0, spans: [] } : undefined;
        const under = profile(), over = profile();
        const top = (side: Side, cover?: Cover) => side.joins?.length
          ? coveringHeight(edge, side.high, side.outward, side.joins, cover) : side.high;
        const innerTop = top(inner, under);
        this.covered(g, edge, inner, outer, top(outer, over), omit, over);
        if (this.continuous) {
          this.covered(g, edge, outer, inner, innerTop, omit, under);
          if (outer.high <= innerTop &&
              (outer.low >= inner.low || this.buried(edge, inner.low))) {
            omit.fill(1, outer.start, outer.end);
          }
        }
        // Spodní obdélník vyššího domu může rovněž ležet celý
        // ve společné stěně, i když horní část zůstane vidět.
        if (outer.end - outer.start === 8 && g.position[3 * outer.start + 7] <= innerTop &&
            (outer.low >= inner.low || this.buried(edge, inner.low))) {
          omit.fill(1, outer.start, outer.start + 4);
        }
      }
      if (!this.terrain && inner.high === outer.high) continue;
      if (inner.low >= outer.low || this.buried(edge, outer.low)) {
        omit.fill(1, inner.start, inner.end);
      } else if (this.terrain && inner.end - inner.start === 8 &&
          g.position[3 * inner.start + 7] >= outer.low) {
        // Samostatná horní čtveřice je celá uvnitř, sokl ponecháme.
        omit.fill(1, inner.start + 4, inner.end);
      }
    }
    const suffix = detail?.start ?? index.length;
    let at = g.capLevels?.at(-1)?.end ?? 0;
    for (let i = at; i < suffix; i += 3) {
      const a = index[i], b = index[i + 1], c = index[i + 2];
      if (omit[a] && omit[a] === omit[b] && omit[a] === omit[c]) continue;
      if (this.profileByVertex) {
        const profile = this.profileByVertex.get(a);
        if (profile && this.profileByVertex.get(b) === profile && this.profileByVertex.get(c) === profile &&
            belowProfile(g.position, a, b, c, profile)) continue;
      }
      index[at++] = a;
      index[at++] = b;
      index[at++] = c;
    }
    const removed = suffix - at;
    if (!removed) return;
    index.copyWithin(at, suffix);
    if (detail) detail.start = at;
    for (const r of g.near ?? []) r.start -= removed;
    g.index = index.slice(0, index.length - removed);
  }
}

// Horní průběh je po částech lineární. Společný spodní odhad proto
// určí obě výšky na každém zlomu, i když jde o svislý schod.
function coveringHeight(edge: string, eave: number, outward: boolean, joins: IprRoof['joins'], cover?: Cover): number {
  const [ax, az, bx, bz] = edge.split(',').map(Number);
  const dx = bx - ax, dz = bz - az;
  const axis = Math.abs(dx) >= Math.abs(dz) ? 0 : 2;
  const reverse = (axis ? dz : dx) < 0;
  // Jen chyba výpočtu průsečíku s původní přímkou v double.
  // Konce ve výsledném Float32 musí navazovat přesně v obou osách.
  const error = 16 * Number.EPSILON * (Math.abs(dx) + Math.abs(dz)) *
    Math.max(1, Math.abs(ax), Math.abs(az), Math.abs(bx), Math.abs(bz));
  const on = (p: number[]) => Math.abs((p[0] - ax) * dz - (p[2] - az) * dx) <= error;
  const spans: IprRoof['joins'] = [];
  for (const j of joins) {
    if (!on(j.a) || !on(j.b)) continue;
    const [a, b] = j.a[axis] < j.b[axis] ? [j.a, j.b] : [j.b, j.a];
    if (Math.fround(b[axis]) <= Math.min(axis ? az : ax, axis ? bz : bx) ||
        Math.fround(a[axis]) >= Math.max(axis ? az : ax, axis ? bz : bx)) continue;
    if (!((j.nx * dz - j.nz * dx) * (outward ? 1 : -1) > 0)) return eave;
    spans.push({ ...j, a, b });
  }
  const pieces: Span[] | undefined = cover ? [] : undefined;
  let x = reverse ? bx : ax, z = reverse ? bz : az, top = Infinity;
  for (const { a, b } of spans.sort((l, r) => l.a[axis] - r.a[axis])) {
    const y = Math.fround(Math.min(a[1], b[1]));
    // Výplň musí opravdu vzniknout i u běžného milimetrového
    // prahu a po nezávislém zaokrouhlení výšek do Float32.
    if (Math.fround(a[0]) !== x || Math.fround(a[2]) !== z ||
        Math.fround(a[axis]) >= Math.fround(b[axis])) return eave;
    const min = eave + 0.001 + Math.max(Math.abs(eave), Math.abs(y)) * 2 ** -23;
    if (y <= min) {
      if (!cover) return eave;
      top = eave;
    }
    if (pieces) {
      // U paty může vzniknout jediný trojúhelník. Bez doložené
      // výplně platí v celém úseku jen koruna obdélníku.
      const u = Math.fround(a[1]), v = Math.fround(b[1]);
      const fill = y >= eave && Math.max(u, v) > min;
      pieces.push([Math.fround(a[axis]), Math.fround(b[axis]), fill ? u : eave, fill ? v : eave]);
    }
    top = Math.min(top, y);
    x = Math.fround(b[0]);
    z = Math.fround(b[2]);
  }
  if (x !== (reverse ? ax : bx) || z !== (reverse ? az : bz)) return eave;
  if (cover && pieces) {
    cover.axis = axis;
    cover.spans = pieces;
  }
  return Math.max(eave, top);
}

type Span = [number, number, number, number];
type Cover = { axis: 0 | 2; spans: Span[] };

// Na každém překryvu hrany trojúhelníku s úsekem štítu je rozdíl
// výšek lineární. Zkoušíme oba konce včetně obou stran schodu.
// Volající ověřil totožnost stěny, normálu, patu a souvislost úseků.
function belowProfile(p: Float32Array, a: number, b: number, c: number, { axis, spans }: Cover): boolean {
  const x = (v: number) => p[3*v + axis];
  const y = (v: number) => p[3*v + 1];
  const left = Math.min(x(a), x(b), x(c)), right = Math.max(x(a), x(b), x(c));
  if (!(left < right && left >= spans[0][0] && right <= spans[spans.length - 1][1])) return false;
  for (const [l, r, h, k] of spans) {
    if (r < left || l > right) continue;
    const edge = (i: number, j: number) => {
      if (x(i) > x(j)) [i, j] = [j, i];
      if (x(j) < l || x(i) > r) return true;
      for (const t of [Math.max(x(i), l), Math.min(x(j), r)]) {
        const wall = h + (k - h) * (t - l) / (r - l);
        const face = x(i) === x(j) ? Math.max(y(i), y(j)) : y(i) + (y(j) - y(i)) * (t - x(i)) / (x(j) - x(i));
        if (!(wall - face > Math.max(Math.abs(wall), Math.abs(face)) * 2 ** -22)) return false;
      }
      return true;
    };
    if (!edge(a, b) || !edge(b, c) || !edge(c, a)) return false;
  }
  return true;
}
