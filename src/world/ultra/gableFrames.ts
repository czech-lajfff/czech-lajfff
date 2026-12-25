// Souřadnice štítů pro fasády Ultra. Zeď nad okapem nemá v síti domu míry: výplně pod střechou z IPR nenesou vůbec nic
// a průčelní štít nezná svou výšku. Tady se z hotové sítě dopočítají; tvar domů ani počet trojúhelníků se nemění.
import { BufferAttribute, type BufferGeometry } from 'three';
import { GABLE_STYLE, STREET_FLAG, STYLE_FLAG } from '../facade';
import { PROFILE_FLAG } from '../modernFacadeProfile';
import { SHOP_PACK_MIN } from '../shopFrontPlan';
import { addRoofRidges } from './roofRidges';

/** příznaky přičtené k výšce štítu v aGab.w: (styl + 1) × zdobený, obrys jiný než rovné šikminy k vrcholu */
export const GABLE_DECOR = 100, GABLE_CURVED = 1000;
/** aGab.z: šířka vlevo a vpravo od vrcholu po decimetrech */
export const GABLE_PACK = 1024;
/** aGab.z: přičteno, když štít stojí na slepé zdi; jen na něm pokračují její komínová tělesa */
export const GABLE_ON_BLANK = 0.5;
const MIN_H = 1.2, MIN_W = 1.8, MIN_DECOR_W = 1.8;
/** nástavba: od této výšky a šířky má rovná část stěny okna; na půdorysu do STEP_AREA (výtahová hlava, světlík) nikdy */
const STEP_H = 2.6, STEP_W = 4, STEP_AREA = 25;

interface Part { ids: number[]; gable: boolean; style: number }

/**
 * Styl oken pro každý vrchol stěny nástavby (−1 = hladká): největší styl zdí s okny téhož domu. Stěny se spojují svislými hranami,
 * skupina s malým půdorysem je výtahová hlava nebo světlík.
 */
function stepStyles(position: ArrayLike<number>, normal: ArrayLike<number>, steps: readonly number[], styleAt: (v: number) => number): Int8Array {
  const n = position.length / 3, out = new Int8Array(n).fill(-1);
  for (let s = 0; s < steps.length; s += 3) {
    const from = steps[s + 1], to = steps[s + 2];
    let style = -1;
    for (let v = steps[s]; v < from; v++) style = Math.max(style, styleAt(v));
    if (style < 0) continue;
    // každá stěna má čtyři vlastní vrcholy (iprWall)
    const group = new Map<string, number>(), parent: number[] = [];
    const find = (a: number): number => { while (parent[a] !== a) a = parent[a]; return a; };
    const at = (v: number): string => `${Math.round(position[v * 3] * 20)},${Math.round(position[v * 3 + 2] * 20)}`;
    for (let v = from, q = 0; v < to; v += 4, q++) {
      parent.push(q);
      for (const c of [v, v + 1]) { const k = at(c), o = group.get(k); if (o === undefined) group.set(k, q); else parent[find(q)] = find(o); }
    }
    const boxes = new Map<number, { tx: number; tz: number; a0: number; a1: number; b0: number; b1: number }>();
    for (let v = from; v < to; v++) {
      const root = find((v - from) >> 2);
      let b = boxes.get(root);
      if (!b) boxes.set(root, b = { tx: -normal[v * 3 + 2], tz: normal[v * 3], a0: Infinity, a1: -Infinity, b0: Infinity, b1: -Infinity });
      const x = position[v * 3], z = position[v * 3 + 2], a = x * b.tx + z * b.tz, c = z * b.tx - x * b.tz;
      b.a0 = Math.min(b.a0, a); b.a1 = Math.max(b.a1, a); b.b0 = Math.min(b.b0, c); b.b1 = Math.max(b.b1, c);
    }
    for (let v = from; v < to; v++) {
      const b = boxes.get(find((v - from) >> 2))!, wide = b.a1 - b.a0, deep = b.b1 - b.b0;
      if (deep < 0.5 || wide * deep >= STEP_AREA) out[v] = style;
    }
  }
  return out;
}

export interface GableFrames { main: Float32Array; ends: Float32Array }

/**
 * `ends` = výška levého a pravého kraje štítu nad okapem (0 u trojúhelníku) a výška okapu nad terénem (0 = neznámá). `main` (aGab): x = vodorovně od svislice pod vrcholem, y = nad okapem, z = šířky od vrcholu k oběma patám, w = výška štítu
 * s příznaky (0 = vrchol ke štítu nepatří). Slepý štít přiléhá k zdi bez oken a zůstane holý.
 */
export function gableFrames(position: ArrayLike<number>, normal: ArrayLike<number>, fac: ArrayLike<number>, index: ArrayLike<number>,
  steps: readonly number[] = []): GableFrames | null {
  const n = position.length / 3;
  const key = (v: number): string => `${Math.round(position[v * 3] * 50)},${Math.round(position[v * 3 + 1] * 50)},${Math.round(position[v * 3 + 2] * 50)},${Math.round(normal[v * 3] * 40)},${Math.round(normal[v * 3 + 2] * 40)}`;
  const upright = (v: number): boolean => Math.abs(normal[v * 3 + 1]) < 1e-3;
  const facade = (v: number): number => {
    const w = fac[v * 4 + 3];
    return w < 0 ? (-w - Math.floor(-w / STREET_FLAG) * STREET_FLAG) * 0.05 : w;
  };
  // kandidáti: svislé výplně beze jmenovek (v = −1, délka i styl 0) a líce průčelních štítů
  const kind = (v: number): number => {
    if (!upright(v)) return 0;
    const y = fac[v * 4 + 1], z = fac[v * 4 + 2], w = fac[v * 4 + 3];
    if (z === 0 && w === 0 && y === -1) return 1;
    // Jako gEdge v materiálu. Kratší plocha má vlastní členění bez podkrovních oken.
    return z >= 0.6 && w >= GABLE_STYLE * STYLE_FLAG ? 2 : 0;
  };
  const seen = new Uint8Array(n), nodes = new Map<string, number>(), parent: number[] = [], node = new Int32Array(n).fill(-1);
  const find = (a: number): number => { while (parent[a] !== a) a = parent[a] = parent[parent[a]]; return a; };
  const touch = (v: number): number => {
    if (seen[v]) return node[v];
    seen[v] = 1;
    const k = kind(v);
    if (!k) return -1;
    const name = `${k}|${key(v)}`;
    let id = nodes.get(name);
    if (id === undefined) { id = parent.length; parent.push(id); nodes.set(name, id); }
    return node[v] = id;
  };
  for (let i = 0; i < index.length; i += 3) {
    const a = touch(index[i]), b = touch(index[i + 1]), c = touch(index[i + 2]);
    if (a < 0 || b < 0 || c < 0) continue;
    parent[find(b)] = find(a); parent[find(c)] = find(a);
  }
  if (!parent.length) return null;
  const parts = new Map<number, Part>();
  for (let v = 0; v < n; v++) {
    if (node[v] < 0) continue;
    const root = find(node[v]);
    let p = parts.get(root);
    if (!p) parts.set(root, p = { ids: [], gable: kind(v) === 2, style: -1 });
    p.ids.push(v);
  }
  // horní rohy zdí s okny: styl domu, na který výplň navazuje
  const walls = new Map<string, number>(), eaves = new Map<string, number>(), windowed = new Set<string>(); // windowed: zdi s okny všech stylů
  const styleAt = (v: number): number => {
    const z = fac[v * 4 + 2];
    if (z < 0.6 || !upright(v) || fac[v * 4 + 1] <= 0 || (z >= PROFILE_FLAG && z < SHOP_PACK_MIN)) return -1;
    const style = Math.floor(facade(v) / STYLE_FLAG);
    return style <= 3 ? style : -1;
  };
  for (let v = 0; v < n; v++) {
    const z = fac[v * 4 + 2];
    if (fac[v * 4 + 1] > 0 && upright(v)) { eaves.set(key(v), fac[v * 4 + 1]); if (z >= 0.6) windowed.add(key(v)); }
    const style = styleAt(v);
    if (style >= 0) walls.set(key(v), Math.max(style, walls.get(key(v)) ?? 0));
  }
  const stepped = steps.length ? stepStyles(position, normal, steps, styleAt) : null;
  const out = new Float32Array(n * 4), ends = new Float32Array(n * 3);
  let any = false;
  for (const { ids, gable } of parts.values()) {
    const v0 = ids[0], tx = -normal[v0 * 3 + 2], tz = normal[v0 * 3];
    const U = ids.map((v) => position[v * 3] * tx + position[v * 3 + 2] * tz), Y = ids.map((v) => position[v * 3 + 1]);
    const y0 = Math.min(...Y), H = Math.max(...Y) - y0, u0 = Math.min(...U), u1 = Math.max(...U);
    if (H < MIN_H || H >= GABLE_DECOR || u1 - u0 < MIN_W || u1 - u0 > 100) continue;
    // vrchol: střed nejvyšších bodů
    const tops = U.filter((_, i) => Y[i] > y0 + H - 0.05);
    let apex = (Math.min(...tops) + Math.max(...tops)) / 2;
    let L = apex - u0, R = u1 - apex;
    const edge = (u: number): number => Math.max(0, ...Y.filter((_, i) => Math.abs(U[i] - u) < 0.05)) - y0;
    let hl = Math.min(H, Math.max(0, edge(u0))), hr = Math.min(H, Math.max(0, edge(u1)));
    // odchylka horního obrysu od přímky mezi krajem a vrcholem
    const off = U.map((u, i) => { const d = u - apex, side = d < 0 ? L : R, h = d < 0 ? hl : hr; return side < 0.05 || Y[i] - y0 < 0.05 ? 0 : Y[i] - y0 - (H - (H - h) * Math.abs(d) / side); });
    let style = -1, curved = off.some((d) => Math.abs(d) > 0.3);
    if (gable) { style = Math.floor(facade(v0) / STYLE_FLAG) - GABLE_STYLE; curved = true; }
    else {
      const feet = ids.filter((_, i) => Y[i] < y0 + 0.05).map((v) => walls.get(key(v)));
      // vyduté obrysy by okna uřízly, zůstanou holé
      const inside = off.every((d) => d > -0.35);
      if (inside && u1 - u0 >= MIN_DECOR_W && feet.length > 1 && feet.every((s) => s !== undefined)) style = Math.max(...feet as number[]);
      else {
        // nástavba: stěna nad nižší střechou téhož domu s rovnou patou, nebo výplň nad zdí s okny. Okna má jen část pod rovným vrchem,
        // nižší stupeň vedle ní zůstane hladký.
        const step = Math.max(-1, ...ids.map((v) => stepped?.[v] ?? -1)), high = U.filter((_, i) => Y[i] > y0 + H - 0.5), a = Math.min(...high), b = Math.max(...high);
        const foot = (u: number): number => Math.max(-1, ...ids.filter((_, i) => Y[i] < y0 + 0.05 && Math.abs(U[i] - u) < 0.05).map((v) => walls.get(key(v)) ?? -1));
        const own = step >= 0 ? (Y.every((y) => y < y0 + 0.3 || y > y0 + H - 0.5) ? step : -1) : Math.min(foot(u0), foot(u1)) < 0 ? -1 : Math.max(foot(u0), foot(u1));
        if (own >= 0 && H > STEP_H && b - a > STEP_W && U.every((u, i) => u < a + 0.05 || u > b - 0.05 || Y[i] < y0 + 0.3 || Y[i] > y0 + H - 0.5)) {
          style = own; curved = true; apex = (a + b) / 2; L = R = (b - a) / 2; hl = hr = H;
        }
      }
    }
    const eave = Math.max(0, ...ids.filter((_, i) => Y[i] < y0 + 0.05).map((v) => eaves.get(key(v)) ?? 0));
    const onBlank = !gable && eave > 0 && !ids.some((v, i) => Y[i] < y0 + 0.05 && windowed.has(key(v)));
    const z = Math.round(L * 10) + Math.round(R * 10) * GABLE_PACK + (onBlank ? GABLE_ON_BLANK : 0), w = H + (style >= 0 ? GABLE_DECOR * (style + 1) : 0) + (curved ? GABLE_CURVED : 0);
    ids.forEach((v, i) => { out.set([U[i] - apex, Y[i] - y0, z, w], v * 4); ends.set([hl, hr, eave], v * 3); });
    any = true;
  }
  return any ? { main: out, ends } : null;
}

/**
 * Los výzdoby podle čísla domu (GeoArrays.houses) do `ends.x` vrcholů mimo štíty a střechy s hřebenem. Výška okapu na to nestačí,
 * jeden dům může mít okap po průčelích různý a každá zeď by dostala jinou výzdobu.
 */
export function addHouseDraws(frames: GableFrames, houses: readonly number[]): void {
  const { main, ends } = frames, n = ends.length / 3;
  for (let h = 0; h < houses.length; h += 2) {
    const end = houses[h + 2] ?? n;
    for (let v = houses[h]; v < end; v++) if (main[v * 4 + 2] === 0 && main[v * 4 + 3] === 0) ends[v * 3] = houses[h + 1];
  }
}

/** doplní štítům souřadnice; opakované volání nic nedělá */
export function addGableFrames(geo: BufferGeometry): void {
  if (geo.getAttribute('aGab')) return;
  const { position, normal, aFac } = geo.attributes;
  if (!aFac || !geo.index) return;
  const n = position.count, frames = gableFrames(position.array, normal.array, aFac.array, geo.index.array, geo.userData.steps) ?? { main: new Float32Array(n * 4), ends: new Float32Array(n * 3) };
  addRoofRidges(position.array, normal.array, aFac.array, geo.index.array, frames);
  addHouseDraws(frames, geo.userData.houses ?? []);
  geo.setAttribute('aGab', new BufferAttribute(frames.main, 4));
  geo.setAttribute('aGabEnds', new BufferAttribute(frames.ends, 3));
}
