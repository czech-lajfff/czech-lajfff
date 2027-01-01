// Geometrie vánočního trhu Ultra bez scény a materiálů: počítá ji worker (marketWorker.ts), hra z ní skládá scénu
// po krocích (christmasMarket.ts). Výsledek závisí jen na zadání, semínka jsou pevná.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { findWeld, weldGeometry, weldStream, type VertexArray } from '../../render/weldVertices';
import type { CameraBox } from '../../player/cameraObstruction';
import { buildHut, HUT_GOODS, type HutLook } from './ultraHut';
import { hutVariant } from './marketLayout';
import { buildSquare, type SquarePlace } from './marketSquare';
import { buildTree } from './ultraTree';
import { bulbArrays, type Bulb, type BulbArrays, type LocalLights } from './ultraMaterials';
import { snowCap, snowClumps } from './ultraSnow';

const FAR_SPRIGS = 0.4;
/** každý druh zboží má dvě podoby stánku; sousední stánky v řadě se liší zbožím i podobou */
export const HUT_LOOKS: readonly (readonly [HutLook, HutLook])[] = [
  [{ roof: '#6b2a22', cover: 'sindele', gable: 'prkna', trim: 'masle' }, { roof: '#5a4a38', cover: 'prkna', gable: 'hvezda', trim: 'krapniky' }],
  [{ roof: '#4a3527', cover: 'sindele', gable: 'srdce', trim: 'pomerance' }, { roof: '#3f4a3c', cover: 'prkna', gable: 'prkna', trim: 'masle' }],
  [{ roof: '#5b5a56', cover: 'sindele', gable: 'hvezda', trim: 'krapniky' }, { roof: '#6a4a30', cover: 'prkna', gable: 'srdce', trim: 'pomerance' }],
  [{ roof: '#56402e', cover: 'sindele', gable: 'prkna', trim: 'pomerance' }, { roof: '#59302a', cover: 'prkna', gable: 'hvezda', trim: 'masle' }],
];
/** prvních `count` indexů geometrie jen s vrcholy, které používají (dávka kopíruje celé geometrie) */
export function firstPart(g: THREE.BufferGeometry, count: number): THREE.BufferGeometry {
  const src = g.index!.array, ids = new Map<number, number>(), index = new Uint32Array(count), out = new THREE.BufferGeometry();
  for (let i = 0; i < count; i++) {
    let id = ids.get(src[i]);
    if (id === undefined) ids.set(src[i], id = ids.size);
    index[i] = id;
  }
  for (const [name, a] of Object.entries(g.attributes)) {
    const from = a.array as Float32Array, to = new (from.constructor as Float32ArrayConstructor)(ids.size * a.itemSize);
    for (const [old, id] of ids) for (let k = 0; k < a.itemSize; k++) to[id * a.itemSize + k] = from[old * a.itemSize + k];
    out.setAttribute(name, new THREE.BufferAttribute(to, a.itemSize, a.normalized));
  }
  out.setIndex(new THREE.BufferAttribute(index, 1));
  return out;
}

/** podoba stánku: podrobná a hrubší geometrie jedné vrstvy (dřevo se zbožím, girlanda, sníh) */
export interface HutLayer { near: THREE.BufferGeometry; far: THREE.BufferGeometry; /** totéž mimo otevírací dobu; bez něj se vrstva nemění */ shut?: { near: THREE.BufferGeometry; far: THREE.BufferGeometry } }
interface Point { x: number; y: number; z: number }
export interface MarketPlan { tree: Point; stalls: readonly CameraBox[]; places: readonly SquarePlace[] }
interface Layer<G> { near: G; far: G; shut?: { near: G; far: G } }
/** `G` = geometrie, při přenosu z workeru holá pole */
interface Shapes<G> {
  tree: { foliage: G; solid: G; snow: G; baubles: { p: Point; r: number; color: string }[] };
  /** podoba každého stánku a vrstvy podob */
  looks: number[];
  solids: Layer<G>[]; greens: Layer<G>[]; snows: Layer<G>[];
  squares: { solid: G; garland: G; cover: G; lights: LocalLights; /** se spuštěnými okenicemi (kruhové občerstvení) */ shut?: G }[];
  bulbs: BulbArrays;
}
export type MarketShapes = Shapes<THREE.BufferGeometry>;

export function marketShapes({ tree: origin, stalls, places }: MarketPlan): MarketShapes {
  const bulbs: Bulb[] = [], tree = buildTree(), m = new THREE.Matrix4(), v = new THREE.Vector3();
  for (const b of tree.bulbs) bulbs.push({ ...b, x: b.x + origin.x, y: b.y + origin.y, z: b.z + origin.z });
  const place = (own: readonly Bulb[], s: Point & { heading: number }) => {
    m.makeRotationY(s.heading).setPosition(s.x, s.y, s.z);
    for (const b of own) { v.set(b.x, b.y, b.z).applyMatrix4(m); bulbs.push({ ...b, x: v.x, y: v.y, z: v.z }); }
  };
  const looks: number[] = [], solids: HutLayer[] = [], greens: HutLayer[] = [], snows: HutLayer[] = [];
  HUT_LOOKS.forEach((pair, k) => pair.forEach((look, v2) => {
    const kind = HUT_GOODS[k], mine = stalls.filter((_, i) => { const [a, b] = hutVariant(i); return a === k && b === v2; });
    if (!mine.length) return;
    const hut = buildHut(kind, look, 40 + k + v2 * 10), plainer = buildHut(kind, look, 40 + k + v2 * 10, true);
    const shut = buildHut(kind, look, 40 + k + v2 * 10, false, false).solid, plainShut = buildHut(kind, look, 40 + k + v2 * 10, true, false).solid;
    const caps = (near: THREE.BufferGeometry, far: THREE.BufferGeometry) => ({ near: mergeGeometries([snowCap(near, { floor: 2 }), snowClumps(hut.clumps, 40 + k)]), far: snowCap(far, { floor: 2, cell: 0.1, round: 0.16 }) });
    stalls.forEach((s, i) => { if (mine.includes(s)) looks[i] = solids.length; });
    solids.push({ near: hut.solid, far: plainer.solid, shut: { near: shut, far: plainShut } });
    // karty girlandy jsou v náhodném pořadí, první část ji pokryje rovnoměrně
    greens.push({ near: hut.garland, far: firstPart(hut.garland, Math.ceil(hut.garland.index!.count / 12 * FAR_SPRIGS) * 12) });
    snows.push({ ...caps(hut.solid, plainer.solid), shut: caps(shut, plainShut) });
    for (const s of mine) place(hut.bulbs, s);
  }));
  const squares = places.map((p) => {
    const o = buildSquare(p.kind);
    place(o.bulbs, p);
    return { solid: o.solid, garland: o.garland, lights: o.lights, shut: p.kind === 'obcerstveni' ? buildSquare(p.kind, false).solid : undefined, cover: mergeGeometries([snowCap(o.solid, { cell: 0.05, round: 0.13, depth: 0.12, floor: 1.9 }), snowClumps(o.clumps)]) };
  });
  return { tree: { foliage: tree.foliage, solid: tree.solid, snow: tree.snow, baubles: tree.baubles }, looks, solids, greens, snows, squares, bulbs: bulbArrays(bulbs) };
}

type Values = Float32Array | Uint32Array | Uint16Array;
interface PackedGeometry { attributes: [name: string, array: Values, itemSize: number, normalized: boolean][]; index: Values; box: number[] | null; sphere: number[] | null }
export type PackedMarket = Shapes<PackedGeometry>;
export type MarketReply = { shapes: PackedMarket } | { error: string };

function pack(g: THREE.BufferGeometry): PackedGeometry {
  return {
    attributes: Object.entries(g.attributes).map(([name, a]) => [name, a.array as Values, a.itemSize, a.normalized]), index: g.index!.array as Values,
    box: g.boundingBox && [...g.boundingBox.min.toArray(), ...g.boundingBox.max.toArray()], sphere: g.boundingSphere && [...g.boundingSphere.center.toArray(), g.boundingSphere.radius],
  };
}
function unpack(p: PackedGeometry, shared: Map<Values, THREE.BufferAttribute>): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  for (const [name, array, itemSize, normalized] of p.attributes) {
    let attribute = shared.get(array);
    if (!attribute) shared.set(array, attribute = new THREE.BufferAttribute(array, itemSize, normalized));
    g.setAttribute(name, attribute);
  }
  g.setIndex(new THREE.BufferAttribute(p.index, 1));
  if (p.box) g.boundingBox = new THREE.Box3(new THREE.Vector3().fromArray(p.box), new THREE.Vector3().fromArray(p.box, 3));
  if (p.sphere) g.boundingSphere = new THREE.Sphere(new THREE.Vector3().fromArray(p.sphere), p.sphere[3]);
  return g;
}
function convert<A, B>(s: Shapes<A>, to: (g: A) => B): Shapes<B> {
  const layer = (l: Layer<A>[]): Layer<B>[] => l.map(({ near, far, shut }) => ({ near: to(near), far: to(far), ...(shut && { shut: { near: to(shut.near), far: to(shut.far) } }) }));
  return {
    tree: { ...s.tree, foliage: to(s.tree.foliage), solid: to(s.tree.solid), snow: to(s.tree.snow) }, looks: s.looks, bulbs: s.bulbs,
    solids: layer(s.solids), greens: layer(s.greens), snows: layer(s.snows),
    squares: s.squares.map((q) => ({ lights: q.lights, solid: to(q.solid), garland: to(q.garland), cover: to(q.cover), shut: q.shut && to(q.shut) })),
  };
}

/**
 * Otevřené a zavřené občerstvení mají stejnou střechu a rám. Sdílejí vrcholové buffery, každé má vlastní indexy.
 * Zavřený stánek dál nemá sněhovou masku a otevřený dostane její původní hodnoty (snowCap ji počítá z polohy).
 */
function shareBar(open: THREE.BufferGeometry, shut: THREE.BufferGeometry): readonly [THREE.BufferGeometry, THREE.BufferGeometry] {
  const cover = open.getAttribute('aCover').array as Float32Array;
  const common = new THREE.BufferGeometry().setIndex(open.index);
  for (const [name, a] of Object.entries(open.attributes)) if (name !== 'aCover') common.setAttribute(name, a);
  const joined = mergeGeometries([common, shut]);
  const entries = Object.entries(joined.attributes);
  const streams = entries.map(([, a]) => ({ array: a.array as VertexArray, itemSize: a.itemSize }));
  const count = joined.getAttribute('position').count, weld = findWeld(streams, count);
  if (!weld) return [weldGeometry(open), weldGeometry(shut)];
  // Masku má jen otevřená varianta a její vrcholy jsou na začátku. První výskyt každého jejího vrcholu je tedy z ní.
  const mask = new Float32Array(weld.count);
  for (let i = 0; i < mask.length && weld.first[i] < cover.length; i++) mask[i] = cover[weld.first[i]];
  const attrs = entries.map(([name, a], i) => {
    const { array, itemSize } = streams[i];
    return [name, new THREE.BufferAttribute(weldStream(array, itemSize, weld), itemSize, a.normalized)] as const;
  });
  const split = (source: THREE.BufferGeometry, offset: number) => {
    const g = new THREE.BufferGeometry();
    for (const [name, a] of attrs) g.setAttribute(name, a);
    const raw = source.index!.array;
    g.setIndex(new THREE.BufferAttribute(Uint32Array.from(raw, (i) => weld.remap[i + offset]), 1));
    g.boundingSphere = source.boundingSphere;
    g.boundingBox = source.boundingBox;
    return g;
  };
  return [split(open, 0).setAttribute('aCover', new THREE.BufferAttribute(mask, 1)), split(shut, cover.length)];
}

/** holá pole a jejich buffery k předání bez kopie */
export function packMarket(shapes: MarketShapes): { shapes: PackedMarket; transfer: ArrayBuffer[] } {
  const buffers = new Set<ArrayBufferLike>(Object.values(shapes.bulbs).map((a) => (a as Float32Array).buffer));
  const bar = shapes.squares.find((s) => s.shut);
  const shared = bar?.shut ? shareBar(bar.solid, bar.shut) : null;
  const packed = convert(shapes, (g) => {
    const geometry = shared && bar && g === bar.solid ? shared[0] : shared && bar && g === bar.shut ? shared[1] : weldGeometry(g);
    const p = pack(geometry);
    for (const a of [...p.attributes.map((q) => q[1]), p.index]) buffers.add(a.buffer);
    return p;
  });
  return { shapes: packed, transfer: [...buffers] as ArrayBuffer[] };
}

export function unpackMarket(packed: PackedMarket): MarketShapes {
  const shared = new Map<Values, THREE.BufferAttribute>();
  const s = convert(packed, (g) => unpack(g, shared)), vec = ({ x, y, z }: Point) => new THREE.Vector3(x, y, z);
  // přenos z vektorů nechá jen čísla
  for (const q of s.squares) q.lights = { ...q.lights, lamp: vec(q.lights.lamp), eaveA: vec(q.lights.eaveA), eaveB: vec(q.lights.eaveB) };
  return s;
}
