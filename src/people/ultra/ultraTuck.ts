import * as THREE from 'three';
import { PART } from '../rig';
import type { UltraPart } from './ultraAssets';
import { disposeWith } from './ultraBuild';
import { atOnce, paced } from './ultraPace';

const tucked = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();
/** jak hluboko pod povrchem šály oděv leží (vnitřní díl zapnuté bundy se ve výstřihu vysouvá o centimetr) */
const DEEP = 0.022;
/** do jaké vzdálenosti od okraje šály ještě oděv ustupuje */
const REACH = 0.045;

/** Věc ležící na oděvu (popruh tašky): počátek její geometrie v klidové póze a o kolik zůstane nad zatlačeným oděvem (m). */
export interface Worn { origin: readonly number[]; above: number }

/** o kolik hlouběji než předek leží vnitřní díl (`PART.DETAIL`), který shader ve výstřihu vysouvá o centimetr */
const INNER = 0.02;
/** největší posun vrcholu */
const MOST = 0.04;

/**
 * Oděv, přes který je omotaná šála: límec a klopy zatlačí pod její vnější povrch, aby jí neprorážely. Posunuté
 * polohy má vlastní atribut, ostatní atributy zůstávají sdílené. `k` = výška postavy / 1,78 m, `shoulder` = výška ramene.
 */
export function tuckUnderScarf(g: THREE.BufferGeometry, scarf: UltraPart, shoulder: number, k: number, on?: Worn): THREE.BufferGeometry {
  const known = tucked.get(g);
  if (known) return known;
  return atOnce(tuckSteps(g, scarf, shoulder, k, on));
}

/** Totéž předem po kouskách, aby první člověk se šálou nezdržel snímek; výsledek vrátí `tuckUnderScarf`. */
export async function prepareTuck(g: THREE.BufferGeometry, scarf: UltraPart, shoulder: number, k: number, order = 0, on?: Worn): Promise<void> {
  if (!tucked.has(g)) await paced(tuckSteps(g, scarf, shoulder, k, on), order, () => tucked.has(g));
}

function* tuckSteps(g: THREE.BufferGeometry, scarf: UltraPart, shoulder: number, k: number, on?: Worn): Generator<void, THREE.BufferGeometry> {
  const sp = scarf.geometry.getAttribute('position'), sn = scarf.geometry.getAttribute('normal'), p = g.getAttribute('position'), pn = g.getAttribute('normal');
  // jen vnější strana smyčky kolem krku; cíp visí volně před oděvem
  const outer: number[] = [], c = new THREE.Vector3(), n = new THREE.Vector3(), v = new THREE.Vector3(), own = new THREE.Vector3(), from = new THREE.Vector3();
  for (let i = 0; i < sp.count; i++) {
    c.fromBufferAttribute(sp, i); n.fromBufferAttribute(sn, i).normalize();
    if (c.y > shoulder - 0.09 * k && c.x * n.x + (c.y - shoulder + 0.06 * k) * n.y + (c.z - 0.02 * k) * n.z > 0.35 * Math.hypot(c.x, c.y - shoulder + 0.06 * k, c.z - 0.02 * k)) outer.push(c.x, c.y, c.z, n.x, n.y, n.z);
  }
  const meta = g.getAttribute('aMeta'), used = new Set<number>(g.getIndex()!.array), out = new Float32Array(p.count * 3), reach = REACH * k, deep = (DEEP - (on?.above ?? 0)) * k, zero = new THREE.Vector3(...(on?.origin as [number, number, number] | undefined ?? [0, 0, 0]));
  for (let i = 0; i < p.count; i++) {
    if (i % 32 === 31) yield;
    from.copy(v.fromBufferAttribute(p, i).add(zero)); own.fromBufferAttribute(pn, i).normalize();
    const inner = meta && Math.round(meta.getX(i)) === PART.DETAIL ? INNER * k : 0;
    if (used.has(i) && v.y > shoulder - 0.13 * k) for (let pass = 0; pass < 3; pass++) {
      // vážený průměr okolního povrchu: posun je hladký a mizí s odstupem od okraje šály
      let sum = 0, over = 0, near = Infinity;
      n.set(0, 0, 0);
      for (let j = 0; j < outer.length; j += 6) {
        const dx = v.x - outer[j], dy = v.y - outer[j + 1], dz = v.z - outer[j + 2], d = dx * outer[j + 3] + dy * outer[j + 4] + dz * outer[j + 5], side = Math.sqrt(Math.max(0, dx * dx + dy * dy + dz * dz - d * d));
        if (d < -0.05 * k || d > 0.03 * k || side > reach) continue;
        // rameno vedle šály míří jinam než její bok: zůstane na místě
        const w = Math.exp(-((side / (0.012 * k)) ** 2)) * THREE.MathUtils.smoothstep(Math.abs(own.x * outer[j + 3] + own.y * outer[j + 4] + own.z * outer[j + 5]), 0.3, 0.7);
        if (w < 1e-6) continue;
        near = Math.min(near, side); sum += w; over += w * (d + deep + inner);
        n.x += w * outer[j + 3]; n.y += w * outer[j + 4]; n.z += w * outer[j + 5];
      }
      if (sum < 1e-6) break;
      // na rameni leží pod svrškem hned košile nebo kůže: vedle šály smí klesnout jen o málo, jinak by prosvitly
      const flat = THREE.MathUtils.smoothstep(own.y, 0.45, 0.8), push = Math.max(0, over / sum - 0.35 * deep * flat) * (1 - THREE.MathUtils.smoothstep(near, 0.012 * k, reach * (1 - 0.3 * flat)));
      if (push < 5e-4) break;
      v.addScaledVector(n.normalize(), -push);
      if (v.distanceTo(from) > MOST * k + inner) { v.sub(from).setLength(MOST * k + inner).add(from); break; }
    }
    v.sub(zero).toArray(out, i * 3);
  }
  const known = tucked.get(g); // mezitím ho mohl dopočítat někdo jiný
  if (known) return known;
  const r = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(g.attributes)) r.setAttribute(name, a);
  r.setAttribute('position', new THREE.BufferAttribute(out, 3));
  r.morphAttributes = g.morphAttributes; r.morphTargetsRelative = g.morphTargetsRelative;
  r.setIndex(dropCollar(g, shoulder, k));
  r.userData.shared = true;
  tucked.set(g, r); disposeWith(g, r);
  return r;
}

/** nad touto výškou (m nad ramenem) límec zpod šály vyčnívá a zůstává */
const COLLAR_TOP = 0.03, INNER_LOW = 0.2, INNER_TOP = 0.015;
/**
 * Límec s klopami je samostatný díl (`PART.DETAIL`) položený na předku. Pod šálou z něj stejně nic vidět není a ohnutý
 * do hloubky by oděvem prorážel jako tmavé trojúhelníky, proto se jeho část pod smyčkou nekreslí. Druhý díl téže značky
 * (vnitřní předek) sahá až k pasu, z něj zmizí jen kus vedle výstřihu.
 */
function dropCollar(g: THREE.BufferGeometry, shoulder: number, k: number): THREE.BufferAttribute {
  const index = g.getIndex()!, p = g.getAttribute('position');
  if (!g.getAttribute('aMeta')) return index;
  const gone = new Set<number>();
  for (const [t, collar] of detailTriangles(g, index.array, shoulder, k)) {
    const v = [0, 1, 2].map((c) => index.getX(t + c)), y = v.map((i) => p.getY(i) - shoulder);
    // límec: jen část pod smyčkou; vnitřní předek: stranou od výstřihu ho zakrývá svršek, zatlačený až k němu
    if (collar ? Math.max(...y) < COLLAR_TOP * k : Math.min(...y) > -INNER_LOW * k && Math.max(...y) < INNER_TOP * k && v.every((i) => p.getZ(i) > -0.02 * k && Math.abs(p.getX(i)) > 0.05 * k)) gone.add(t);
  }
  return gone.size ? new THREE.BufferAttribute(new Uint32Array(Array.from(index.array).filter((_, i) => !gone.has(i - i % 3))), 1) : index;
}

/** Trojúhelníky dílu `PART.DETAIL` (začátek v indexu) a jestli patří límci s klopami; ten na rozdíl od vnitřního předku nesahá k pasu. */
function detailTriangles(g: THREE.BufferGeometry, index: ArrayLike<number>, shoulder: number, k: number): [number, boolean][] {
  const meta = g.getAttribute('aMeta'), p = g.getAttribute('position');
  const own = new Map<string, number>(), parent: number[] = [], low: number[] = [];
  const at = (i: number): number => {
    const key = `${Math.round(p.getX(i) * 2e4)},${Math.round(p.getY(i) * 2e4)},${Math.round(p.getZ(i) * 2e4)}`;
    let n = own.get(key);
    if (n === undefined) { n = parent.length; own.set(key, n); parent.push(n); low.push(p.getY(i)); }
    return n;
  };
  const root = (n: number): number => { while (parent[n] !== n) n = parent[n] = parent[parent[n]]; return n; };
  const detail: [number, number][] = [];
  for (let t = 0; t < index.length; t += 3) {
    const a = index[t];
    if (Math.round(meta.getX(a)) !== PART.DETAIL) continue;
    const r = root(at(a));
    for (const c of [1, 2]) { const q = root(at(index[t + c])); if (q !== r) { parent[q] = r; low[r] = Math.min(low[r], low[q]); } }
    detail.push([t, r]);
  }
  return detail.map(([t, r]) => [t, low[root(r)] > shoulder - 0.25 * k]);
}

/** Límec s klopami označí v `aMeta.w`: shader je pak ve výstřihu odliší od vnitřního předku, který má stejnou značku dílu. */
export function markLapels({ geometry, index }: UltraPart, shoulder: number): void {
  const meta = geometry.getAttribute('aMeta');
  for (const [t, collar] of detailTriangles(geometry, index, shoulder, shoulder / 1.459)) for (let c = 0; c < 3; c++) meta.setW(index[t + c], collar ? 1 : 0);
}
