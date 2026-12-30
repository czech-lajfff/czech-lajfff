// Data postav Ultra (public/people-ultra, MakeHuman CC0, tools/people-ultra). Stahují se až při prvním použití:
// jedno tělo = jeden GLB se všemi účesy a oděvy, textury zvlášť a sdílené mezi těly.
import * as THREE from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { loadIdleGltf, loadIdleTexture } from '../../render/idleAssets';
import { BONE } from '../../player/avatarPose';
import { PART } from '../rig';
import { Surface } from './ultraGuard';
import { roundBust } from './ultraBust';
import { bodyCaches, disposeWith, releaseBuilds } from './ultraBuild';
import { fitHead } from './ultraGear';
import { garmentMask } from './ultraLook';
import { INNER_HAIR, strandSteps } from './ultraHairStrands';
import { splitFingertips } from './ultraFingers';
import { joinCoat } from './ultraCoat';
import { evenShares, setWeights } from './ultraWeights';
import { bendNape, EDGE_REACH, fullBun, lowerHairlineSteps, pulledCapSteps, rimCoverSteps } from './ultraBun';
import { FINGER_ENDS, ULTRA_BONES, ultraBone } from './ultraRig';
import { Nearest } from './ultraNearest';
import { atOnce, paced } from './ultraPace';
import { closeEnds } from './ultraScarf';
import { markLapels } from './ultraTuck';
import { earOutline, onEar, scalpOffset, skullSide, type Points } from './ultraScalp';

const ROOT = `${import.meta.env.BASE_URL}people-ultra/`;
/** Zjednodušená těla pro hráče mimo Ultra (tools/people-light): id těla s touto předponou bere data z public/people-light. */
export const LIGHT = 'light:';
export const isLight = (body: string): boolean => body.startsWith(LIGHT);
/** těla, která `public/people-light` má (tools/people-light/build.ts); ostatní zůstávají jednoduchá */
export const LIGHT_BODIES: readonly string[] = ['man', 'woman'];
const LIGHT_ROOT = `${import.meta.env.BASE_URL}people-light/`;

export interface UltraPart {
  geometry: THREE.BufferGeometry;
  /** původní index (bez skrytých míst) */
  index: ArrayLike<number>;
}
export interface UltraBodyData {
  bones: number[][];
  /** směr od hřbetu ruky k dlani a od ukazováku k malíku v klidové póze */
  palm: Record<'L' | 'R', number[]>;
  across: Record<'L' | 'R', number[]>;
  parts: Map<string, UltraPart>;
}

/** normalizované celočíselné atributy GLB → metry (posun a měřítko dílu nese uzel) */
function* decode(mesh: THREE.Mesh): Generator<void, UltraPart> {
  const src = mesh.geometry, g = new THREE.BufferGeometry();
  const s = mesh.scale.x, o = mesh.position;
  const p = src.getAttribute('position'), pos = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    pos[i * 3] = p.getX(i) * s + o.x; pos[i * 3 + 1] = p.getY(i) * s + o.y; pos[i * 3 + 2] = p.getZ(i) * s + o.z;
  }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  for (const [from, to] of [['normal', 'normal'], ['uv', 'uv'], ['skinIndex', 'skinIndex'], ['skinWeight', 'skinWeight'], ['_meta', 'aMeta']] as const) {
    const a = src.getAttribute(from);
    if (!a) continue;
    // díl palety a bity zakrytí jsou celá čísla, ne podíly
    if (to === 'aMeta') a.normalized = false;
    g.setAttribute(to, a);
  }
  const morphs = src.morphAttributes.position;
  if (morphs) {
    g.morphTargetsRelative = true;
    const list: THREE.BufferAttribute[] = [];
    for (const m of morphs) {
      yield;
      const d = new Float32Array(m.count * 3);
      for (let i = 0; i < m.count; i++) { d[i * 3] = m.getX(i) * s; d[i * 3 + 1] = m.getY(i) * s; d[i * 3 + 2] = m.getZ(i) * s; }
      list.push(new THREE.BufferAttribute(d, 3));
    }
    g.morphAttributes.position = list;
  }
  g.setIndex(src.getIndex());
  g.userData.shared = true;
  return { geometry: g, index: src.getIndex()!.array };
}

/**
 * Střih sukně má vpředu uprostřed hranu, která dole vybíhá do špičky a drží se pánve: vsedě a v předklonu trčela mezi nohama.
 * Přední osa se srovná k sousedním sloupcům sítě a jde napůl s oběma stehny.
 */
export function flattenSkirtFront(g: THREE.BufferGeometry): void {
  const p = g.getAttribute('position'), bone = g.getAttribute('skinIndex'), weight = g.getAttribute('skinWeight');
  let top = -Infinity;
  for (let i = 0; i < p.count; i++) top = Math.max(top, p.getY(i));
  const near: number[] = [], mid: number[] = [];
  for (let i = 0; i < p.count; i++) {
    if (p.getZ(i) <= 0) continue;
    const x = Math.abs(p.getX(i));
    if (x < 0.005) { if (p.getY(i) < top - 0.15) mid.push(i); } else if (x > 0.02 && x < 0.06) near.push(i);
  }
  if (!near.length || !mid.length) return;
  const hem = Math.min(...mid.map((i) => p.getY(i)));
  for (const i of mid) {
    const y = p.getY(i), j = near.reduce((a, b) => (Math.abs(p.getY(b) - y) < Math.abs(p.getY(a) - y) ? b : a));
    p.setXYZ(i, p.getX(i), y < hem + 0.002 ? p.getY(j) - 0.001 : y, Math.min(p.getZ(i), p.getZ(j) + 0.005));
    let pelvis = 0;
    for (let c = 0; c < 4; c++) if (bone.getComponent(j, c) !== BONE.L_THIGH && bone.getComponent(j, c) !== BONE.R_THIGH) pelvis += weight.getComponent(j, c);
    bone.setXYZW(i, BONE.PELVIS, BONE.L_THIGH, BONE.R_THIGH, 0);
    weight.setXYZW(i, pelvis, (1 - pelvis) / 2, (1 - pelvis) / 2, 0);
  }
}

/**
 * Půlky střihu držely každá jen na své noze: při kroku se sukně vzadu i vpředu rozdělila na dvě nohavice. Podíl teď mezi osami
 * nohou plynule přechází z jednoho stehna na druhé. První dvě kosti každého vrcholu jsou stehna (levé, pravé), podle rozkročení
 * mezi nimi podíl posouvá `SKIRT_TAUT` v shaderu. `leg` = osa nohy (m).
 */
export function tautSkirt(g: THREE.BufferGeometry, leg: number): void {
  const p = g.getAttribute('position'), bone = g.getAttribute('skinIndex'), weight = g.getAttribute('skinWeight');
  const thighs: readonly number[] = [BONE.L_THIGH, BONE.R_THIGH], halves: readonly number[] = [ultraBone('L_HIP_HALF'), ultraBone('R_HIP_HALF')];
  for (let i = 0; i < p.count; i++) {
    const t = THREE.MathUtils.clamp(0.5 + p.getX(i) / (2 * leg), 0, 1), rest = new Map<number, number>();
    let limb = 0;
    for (let c = 0; c < 4; c++) {
      const b = bone.getComponent(i, c), w = weight.getComponent(i, c), half = halves.includes(b) ? 0.5 : 0;
      if (thighs.includes(b)) { limb += w; continue; }
      limb += w * half;
      const to = half ? BONE.PELVIS : b;
      if (w > 0) rest.set(to, (rest.get(to) ?? 0) + w * (1 - half));
    }
    const [a, b] = [...rest].sort((u, v) => v[1] - u[1]), all = limb + (a?.[1] ?? 0) + (b?.[1] ?? 0);
    bone.setXYZW(i, thighs[0], thighs[1], a?.[0] ?? 0, b?.[0] ?? 0);
    const [left, right, first, second] = evenShares(weight, [limb * t / all, limb * (1 - t) / all, (a?.[1] ?? 0) / all, (b?.[1] ?? 0) / all]);
    weight.setXYZW(i, left, right, first, second);
  }
}

/** kde se dělí hrana od středu předku k sousednímu sloupci */
const FRONT_CUTS = [0.18, 0.55];
/**
 * Mezi středem předku a sousedním sloupcem má sukně prázdných 5–6 cm: vsedě by látka spuštěná mezi kolena vedla rovně
 * skrz stehno. Každá taková hrana dostane dva body navíc, takže látka stehno obejde. Vrací nové trojúhelníky.
 */
export function refineSkirtFront(g: THREE.BufferGeometry, index: ArrayLike<number>): number[] {
  const p = g.getAttribute('position'), out: number[] = [], cuts = new Map<string, number[]>(), added: [number, number, number][] = [];
  let top = -Infinity;
  for (let i = 0; i < p.count; i++) top = Math.max(top, p.getY(i));
  const mid = (i: number) => Math.abs(p.getX(i)) < 0.005 && p.getZ(i) > 0 && p.getY(i) < top - 0.1, side = (i: number) => Math.abs(p.getX(i)) > 0.015 && p.getZ(i) > 0;
  /** body na hraně od středu `a` k `b` */
  const cut = (a: number, b: number): number[] => {
    const key = `${a}:${b}`;
    let c = cuts.get(key);
    if (!c) cuts.set(key, c = FRONT_CUTS.map((t) => { added.push([a, b, t]); return p.count + added.length - 1; }));
    return c;
  };
  for (let t = 0; t < index.length; t += 3) {
    const v = [index[t], index[t + 1], index[t + 2]], m = v.filter(mid).length;
    if (!m || m === 3 || !v.every((i) => mid(i) || side(i))) { out.push(...v); continue; }
    // natočit tak, aby první byl osamocený vrchol: jeden středový, nebo jeden postranní
    while (v.filter(mid).length === 1 ? !mid(v[0]) : mid(v[0])) v.push(v.shift()!);
    const [a, b, c] = v, one = mid(a), ab = one ? cut(a, b) : [...cut(b, a)].reverse(), ac = one ? cut(a, c) : [...cut(c, a)].reverse(), left = [a, ...ab, b], right = [a, ...ac, c];
    out.push(a, left[1], right[1]);
    for (let i = 1; i < left.length - 1; i++) out.push(left[i], left[i + 1], right[i + 1], left[i], right[i + 1], right[i]);
  }
  for (const [name, a] of Object.entries(g.attributes)) {
    const old = a as THREE.BufferAttribute, n = old.itemSize, array = new (old.array.constructor as Float32ArrayConstructor)((old.count + added.length) * n), to = new THREE.BufferAttribute(array, n, old.normalized);
    for (let i = 0; i < old.count; i++) for (let c = 0; c < n; c++) to.setComponent(i, c, old.getComponent(i, c));
    if (name !== 'skinIndex' && name !== 'skinWeight') added.forEach(([i, j, t], k) => {
      for (let c = 0; c < n; c++) to.setComponent(old.count + k, c, name === 'aMeta' ? old.getComponent(t < 0.5 ? i : j, c) : THREE.MathUtils.lerp(old.getComponent(i, c), old.getComponent(j, c), t));
    });
    g.setAttribute(name, to);
  }
  const bone = g.getAttribute('skinIndex'), weight = g.getAttribute('skinWeight');
  added.forEach(([i, j, t], k) => {
    const sum = new Map<number, number>();
    for (const [v, w] of [[i, 1 - t], [j, t]]) for (let c = 0; c < 4; c++) sum.set(bone.getComponent(v, c), (sum.get(bone.getComponent(v, c)) ?? 0) + w * weight.getComponent(v, c));
    const most = [...sum].filter((e) => e[1] > 0).sort((a, b) => b[1] - a[1]).slice(0, 4), all = most.reduce((n, e) => n + e[1], 0);
    for (let c = 0; c < 4; c++) { bone.setComponent(p.count + k, c, most[c]?.[0] ?? 0); weight.setComponent(p.count + k, c, (most[c]?.[1] ?? 0) / all); }
  });
  return out;
}

/**
 * Díl látky pod středem předního lemu. Vestoje je složený na hraně lemu a není vidět; vsedě ho `SKIRT_PANEL` spustí mezi
 * stehna, protože látka napjatá přes ně by mezeru mezi nohama nechala otevřenou. Vrací trojúhelníky i s ním.
 */
export function hangSkirtPanel(g: THREE.BufferGeometry, index: ArrayLike<number>): number[] {
  const p = g.getAttribute('position'), out = Array.from(index), open = new Map<string, [number, number]>(), key = (i: number) => `${p.getX(i).toFixed(4)},${p.getY(i).toFixed(4)},${p.getZ(i).toFixed(4)}`;
  let hem = Infinity;
  for (let i = 0; i < p.count; i++) hem = Math.min(hem, p.getY(i));
  const front = (i: number) => p.getZ(i) > 0 && p.getY(i) < hem + 0.02 && Math.abs(p.getX(i)) < 0.1;
  for (let t = 0; t < index.length; t += 3) for (let c = 0; c < 3; c++) {
    const a = index[t + c], b = index[t + (c + 1) % 3];
    // hrana se dvěma trojúhelníky má druhý průchod opačně
    if (front(a) && front(b) && !open.delete(`${key(b)}|${key(a)}`)) open.set(`${key(a)}|${key(b)}`, [a, b]);
  }
  const low = new Map<number, number>(), under = (i: number) => { if (!low.has(i)) low.set(i, p.count + low.size); return low.get(i)!; };
  for (const [a, b] of open.values()) out.push(b, a, under(a), b, under(a), under(b));
  const from = [...low.keys()], hang = new Float32Array(p.count + from.length).fill(1, p.count);
  for (const [name, a] of Object.entries(g.attributes)) {
    const old = a as THREE.BufferAttribute, n = old.itemSize, to = new THREE.BufferAttribute(new (old.array.constructor as Float32ArrayConstructor)(hang.length * n), n, old.normalized);
    for (let i = 0; i < hang.length; i++) for (let c = 0; c < n; c++) to.setComponent(i, c, old.getComponent(i < old.count ? i : from[i - old.count], c));
    g.setAttribute(name, to);
  }
  g.setAttribute('aHang', new THREE.BufferAttribute(hang, 1));
  return out;
}

/** podíl obou stehen na váze vrcholu */
function thighShare(g: THREE.BufferGeometry, i: number): number {
  const bone = g.getAttribute('skinIndex'), weight = g.getAttribute('skinWeight');
  let w = 0;
  for (let c = 0; c < 4; c++) if (bone.getComponent(i, c) === BONE.L_THIGH || bone.getComponent(i, c) === BONE.R_THIGH) w += weight.getComponent(i, c);
  return w;
}
/**
 * Předek kabátu a bundy pod pasem jde se stehny stejně jako nohavice pod ním. Díl sám se jich drží jen ze dvou třetin:
 * vsedě se bořil do nohou a vyčnívaly z nich klopy kapes. Poměr obou stehen se nemění, záda dál visí od pánve.
 */
export function* layOnThighs(g: THREE.BufferGeometry, trousers: THREE.BufferGeometry, hip: number): Generator<void> {
  const p = g.getAttribute('position'), q = trousers.getAttribute('position'), bone = g.getAttribute('skinIndex'), weight = g.getAttribute('skinWeight');
  const front: number[] = [];
  for (let j = 0; j < q.count; j++) if (q.getY(j) < hip + 0.12 && q.getZ(j) > -0.03) front.push(j);
  const grid = new Nearest(q, front, 0.03);
  for (let i = 0; i < p.count; i++) {
    if (i % 256 === 255) yield;
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), own = thighShare(g, i);
    if (y > hip + 0.1 || z < 0 || own < 0.01) continue;
    if (!front.length) continue;
    grid.find(x, y, z, 1);
    const near = grid.index[0], to = own + Math.max(0, thighShare(trousers, near) - own) * THREE.MathUtils.smoothstep(z, 0, 0.05);
    for (let c = 0; c < 4; c++) {
      const thigh = bone.getComponent(i, c) === BONE.L_THIGH || bone.getComponent(i, c) === BONE.R_THIGH;
      weight.setComponent(i, c, weight.getComponent(i, c) * (thigh ? to / own : own < 0.999 ? (1 - to) / (1 - own) : 1));
    }
  }
}

/** od kolika stupňů od předku se lem bundy srovnává, kolik smí na zádech stoupnout (m) a jak vysoko nad ním posun doznívá (m) */
const HEM = { from: 118, rise: 0.004, fade: 0.16 } as const;
/**
 * Střih bundy má vzadu uprostřed lem vyříznutý nahoru do špičky: z boku druhá půlka vyčnívala jako ostrý hrot.
 * Záda se svezou do výšky boků, vrcholy ani trojúhelníky nepřibudou.
 */
export function levelHem(g: THREE.BufferGeometry, index: ArrayLike<number>, hip: number): void {
  const p = g.getAttribute('position'), ids = new Map<string, number>(), same = new Int32Array(p.count), edges = new Map<number, number>();
  const around = (i: number) => Math.abs(Math.atan2(p.getX(i), p.getZ(i))) * THREE.MathUtils.RAD2DEG;
  // na švech jsou vrcholy zdvojené, okraj se pozná podle polohy
  for (let i = 0; i < p.count; i++) { const k = `${Math.round(p.getX(i) * 5000)},${Math.round(p.getY(i) * 5000)},${Math.round(p.getZ(i) * 5000)}`; same[i] = ids.get(k) ?? i; ids.set(k, same[i]); }
  for (let t = 0; t < index.length; t += 3) for (let c = 0; c < 3; c++) {
    const a = same[index[t + c]], b = same[index[t + (c + 1) % 3]], k = Math.min(a, b) * p.count + Math.max(a, b);
    edges.set(k, (edges.get(k) ?? 0) + 1);
  }
  const hem = new Map<number, { a: number; y: number }>();
  for (const [k, n] of edges) if (n === 1) for (const i of [k % p.count, Math.floor(k / p.count)]) {
    // manžety jsou dál od osy a před tělem, límec vysoko
    if (p.getZ(i) < 0 && p.getY(i) < hip + 0.12 && Math.hypot(p.getX(i), p.getZ(i)) < 0.24 && around(i) > HEM.from - 25) hem.set(i, { a: around(i), y: p.getY(i) });
  }
  const line = [...hem.values()].sort((u, v) => u.a - v.a), side = line.filter((v) => v.a <= HEM.from);
  if (!side.length || line.length === side.length) return;
  const base = side[side.length - 1].y;
  const at = (a: number) => { const j = line.findIndex((v) => v.a >= a); if (j <= 0) return line[j < 0 ? line.length - 1 : 0].y; const u = line[j - 1], v = line[j]; return v.a - u.a < 1e-6 ? v.y : u.y + (v.y - u.y) * (a - u.a) / (v.a - u.a); };
  for (let i = 0; i < p.count; i++) {
    const a = around(i);
    if (a <= HEM.from || p.getZ(i) >= 0 || Math.hypot(p.getX(i), p.getZ(i)) > 0.24) continue;
    const y = at(a), over = Math.max(0, y - base - HEM.rise * (a - HEM.from) / (180 - HEM.from)), up = p.getY(i) - y;
    if (over && up < HEM.fade) p.setY(i, p.getY(i) - over * (1 - THREE.MathUtils.smoothstep(up, 0, HEM.fade)));
  }
}

/** ohyb boty (m, tělo 1,78 m): prsty hýbou jen špičkou kolem bříška chodidla, svršek od `low` do `high` nad kotníkem přechází k holeni */
const SHOE_BEND = { toe: 0.022, low: -0.03, high: 0.05 } as const;
/**
 * Data mají váhu prstů rozlitou po celé botě: při odrazu se s ohnutou špičkou stáhl i lem boty a před nohou zela díra.
 * Podrážka a svršek teď drží s chodidlem, lem s holení; nohavici zůstanou její váhy, jen bez prstů.
 */
export function bendShoes(shoes: THREE.BufferGeometry, jeans: THREE.BufferGeometry | undefined, bones: readonly (readonly number[])[], k: number): void {
  const L = [BONE.L_SHIN, BONE.L_FOOT, ultraBone('L_TOES')], R = [BONE.R_SHIN, BONE.R_FOOT, ultraBone('R_TOES')], [, ankle] = bones[BONE.L_FOOT], ball = bones[L[2]][2];
  const p = shoes.getAttribute('position'), si = shoes.getAttribute('skinIndex'), sw = shoes.getAttribute('skinWeight');
  for (let i = 0; i < p.count; i++) {
    const [shin, foot, toes] = p.getX(i) > 0 ? L : R;
    const up = THREE.MathUtils.smoothstep(p.getY(i), ankle + SHOE_BEND.low * k, ankle + SHOE_BEND.high * k), tip = (1 - up) * THREE.MathUtils.smoothstep(p.getZ(i), ball - SHOE_BEND.toe * k, ball + SHOE_BEND.toe * k);
    // váhy jsou v bajtech: součet musí zůstat přesně 1, jinak by se vrchol posunul
    const u = Math.round(up * 255) / 255, t = Math.round(tip * 255) / 255;
    si.setXYZW(i, shin, foot, toes, 0); sw.setXYZW(i, u, 1 - u - t, t, 0);
  }
  if (!jeans) return;
  const ji = jeans.getAttribute('skinIndex');
  // nohavice až nad patu: díl prstů převezme chodidlo
  for (let i = 0; i < ji.count; i++) for (let c = 0; c < 4; c++) { const b = ji.getComponent(i, c); if (b === L[2]) ji.setComponent(i, c, L[1]); else if (b === R[2]) ji.setComponent(i, c, R[1]); }
}

/**
 * Okraje víček: 1 = horní, 2 = dolní, 0 = zbytek. Horní je okraj, který mrknutí (první cíl tvaru) posune nejvíc, dolní ten,
 * na který po zavření dosedne.
 */
export function lidRims(skin: THREE.BufferGeometry): Uint8Array {
  const p = skin.getAttribute('position'), blink = skin.morphAttributes.position![0], out = new Uint8Array(p.count), shut: number[] = [], far = (i: number) => Math.hypot(blink.getX(i), blink.getY(i), blink.getZ(i));
  let most = 0;
  for (let i = 0; i < p.count; i++) most = Math.max(most, far(i));
  if (!most) return out;
  for (let i = 0; i < p.count; i++) if (far(i) > 0.6 * most) { out[i] = 1; shut.push(p.getX(i) + blink.getX(i), p.getY(i) + blink.getY(i), p.getZ(i) + blink.getZ(i)); }
  const low = Math.min(...shut.filter((_, k) => k % 3 === 1)) - 0.002, high = Math.max(...shut.filter((_, k) => k % 3 === 1)) + 0.002, front = Math.min(...shut.filter((_, k) => k % 3 === 2)) - 0.002;
  for (let i = 0; i < p.count; i++) if (p.getY(i) > low && p.getY(i) < high && p.getZ(i) > front) for (let k = 0; !out[i] && k < shut.length; k += 3) if (Math.hypot(p.getX(i) - shut[k], p.getY(i) - shut[k + 1], p.getZ(i) - shut[k + 2]) < 0.002) out[i] = 2;
  return out;
}

/** díly a kostra z načteného GLB těla najednou (testy) */
export function bodyOf(gltf: Pick<GLTF, 'asset' | 'scene'>): UltraBodyData {
  return atOnce(bodySteps(gltf));
}
function* bodySteps(gltf: Pick<GLTF, 'asset' | 'scene'>): Generator<void, UltraBodyData> {
  const extras = gltf.asset.extras as { bones: number[][]; palm: UltraBodyData['palm']; across: UltraBodyData['across'] };
  const parts = new Map<string, UltraPart>(), meshes: THREE.Mesh[] = [];
  gltf.scene.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh); });
  for (const m of meshes) { parts.set(m.name, yield* decode(m)); yield; }
  const skirt = parts.get('skirt'), bun = parts.get('hair-bun');
  if (bun) { bun.index = fullBun(bun, extras.bones[ultraBone('L_EYE')]); bun.geometry.setIndex(Array.from(bun.index)); }
  if ((extras as { light?: boolean }).light) {
    // úpravy níže už jsou v datech; díl pod lemem nese vlastní atribut a shader sukně čeká stehna na prvních dvou místech
    if (skirt) { skirt.index = hangSkirtPanel(skirt.geometry, skirt.index); tautSkirt(skirt.geometry, extras.bones[BONE.L_THIGH][0]); skirt.geometry.setIndex(Array.from(skirt.index)); }
    return { bones: extras.bones, palm: extras.palm, across: extras.across, parts };
  }
  if (skirt) { flattenSkirtFront(skirt.geometry); const index = hangSkirtPanel(skirt.geometry, refineSkirtFront(skirt.geometry, skirt.index)); tautSkirt(skirt.geometry, extras.bones[BONE.L_THIGH][0]); skirt.index = index; skirt.geometry.setIndex(index); }
  for (const name of PULLED) { const part = parts.get(name); yield; if (part) { yield* lowerHairlineSteps(part, parts.get('skin')!.geometry, extras.bones[ultraBone('L_EYE')]); yield; bendNape(part, parts.get('skin')!.geometry, extras.bones[ultraBone('L_EYE')]); } }
  const scarf = parts.get('scarf');
  if (scarf) { const index = closeEnds(scarf); scarf.index = index; scarf.geometry.setIndex(index); }
  const jacket = parts.get('jacket');
  if (jacket) levelHem(jacket.geometry, jacket.index, extras.bones[BONE.L_THIGH][1]);
  yield;
  for (const name of ['tee', 'shirt'] as const) { const part = parts.get(name); if (part) yield* roundBust(name, part.geometry, part.index, extras.bones, ARM_BONES); }
  const jeans = parts.get('jeans'), shoes = parts.get('shoes');
  if (shoes) bendShoes(shoes.geometry, jeans?.geometry, extras.bones, extras.bones[BONE.L_THIGH][1] / 0.93);
  if (jeans) for (const name of ['coat', 'jacket']) { const part = parts.get(name); if (part) yield* layOnThighs(part.geometry, jeans.geometry, extras.bones[BONE.L_THIGH][1]); }
  const coat = parts.get('coat');
  if (coat && jacket) yield* joinCoat(coat, jacket);
  yield;
  for (const part of [coat, jacket]) if (part) { markLapels(part, extras.bones[BONE.L_UPPER_ARM][1]); yield; }
  splitFingertips(parts.get('skin')!.geometry, extras.bones, extras.across);
  yield;
  // v datech Ultra má čtvrtá složka jiný význam; ztmavuje se podle ní jen zjednodušená kůže (tools/people-light/shade.ts)
  const meta = parts.get('skin')!.geometry.getAttribute('aMeta');
  for (let i = 0; i < meta.count; i++) meta.setW(i, 0);
  return { bones: extras.bones, palm: extras.palm, across: extras.across, parts };
}

const bodies = new Map<string, Promise<UltraBodyData>>();
/** tělo podle id v BODIES; po chybě sítě půjde zkusit znovu */
export function loadUltraBody(id: string): Promise<UltraBodyData> {
  let p = bodies.get(id);
  if (!p) {
    const file = isLight(id) ? `${id.slice(LIGHT.length)}.glb` : `${id}.glb`;
    const root = isLight(id) ? LIGHT_ROOT : ROOT;
    p = loadIdleGltf(`${root}${file}`, root, file).then(async (gltf) => (await paced(bodySteps(gltf)))!);
    bodies.set(id, p);
    p.catch(() => bodies.delete(id));
  }
  return p;
}

const textures = new Map<string, Promise<THREE.Texture>>();
export function loadUltraTexture(name: string, color = false, light = false): Promise<THREE.Texture> {
  const key = light ? LIGHT + name : name;
  let p = textures.get(key);
  if (!p) {
    const file = `${name}.webp`;
    p = loadIdleTexture(`${light ? LIGHT_ROOT : ROOT}${file}`, file).then((t) => {
      t.flipY = false;
      t.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
      t.anisotropy = 8;
      t.userData.shared = true;
      return t;
    });
    textures.set(key, p);
    p.catch(() => textures.delete(key));
  }
  return p;
}

/**
 * Po delším vypnutí Ultra uvolní z grafické karty textury a sítě podrobných postav (#1712). Stažené soubory, obrázky
 * i pole vrcholů zůstávají, takže další zapnutí nic nestahuje ani nepočítá. Zjednodušenou postavu hráče nechá být.
 */
export function releaseUltraGpu(): void {
  for (const [key, p] of textures) if (!isLight(key)) void p.then((t) => t.dispose(), () => {});
  for (const [id, p] of bodies) if (!isLight(id)) void p.then((body) => { for (const part of body.parts.values()) part.geometry.dispose(); }, () => {});
  releaseBuilds(isLight);
}

const variants = new Map<string, THREE.BufferGeometry>();
bodyCaches.push(variants);

type AnyAttribute = THREE.BufferAttribute | THREE.InterleavedBufferAttribute;
/** stejný obsah atributu: tentýž objekt, nebo stejný typ, tvar a bajty */
function sameData(a: AnyAttribute | null, b: AnyAttribute | null): boolean {
  if (a === b) return true;
  if (!a || !b || (a as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute || (b as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute) return false;
  const x = a.array, y = b.array;
  if (a.itemSize !== b.itemSize || a.normalized !== b.normalized || x.constructor !== y.constructor || x.length !== y.length) return false;
  for (let i = 0; i < x.length; i++) if (!Object.is(x[i], y[i])) return false;
  return true;
}
function sameGeometry(a: THREE.BufferGeometry, b: THREE.BufferGeometry): boolean {
  const names = Object.keys(a.attributes), morphs = a.morphAttributes.position, other = b.morphAttributes.position;
  return a.getIndex()!.count === b.getIndex()!.count && names.length === Object.keys(b.attributes).length && a.morphTargetsRelative === b.morphTargetsRelative
    && morphs?.length === other?.length && (morphs ?? []).every((m, i) => m === other![i])
    && names.every((n) => sameData(a.getAttribute(n), b.getAttribute(n) ?? null)) && sameData(a.getIndex(), b.getIndex());
}
/**
 * Uloží variantu dílu pod `key`. Různé masky a účesy často vyjdou na tutéž síť (džínám je jedno, jaké je tričko): pak se vrátí
 * hotová geometrie téhož těla, aby v paměti nebyla podruhé i se svou texturou morfů, stínovým dílem a spojenými sítěmi.
 */
function keepVariant(body: string, key: string, g: THREE.BufferGeometry): THREE.BufferGeometry {
  for (const [k, other] of variants) if (k.startsWith(`${body}:`) && sameGeometry(g, other)) { variants.set(key, other); return other; }
  g.userData.shared = true;
  variants.set(key, g);
  return g;
}
const HAND_BONES = new Set<number>([...(['L_FINGERS', 'R_FINGERS', 'L_FINGERTIPS', 'R_FINGERTIPS', 'L_THUMB', 'R_THUMB'] as const).map(ultraBone), ...FINGER_ENDS]);
const ARM_BONES = new Set<number>([BONE.L_UPPER_ARM, BONE.L_FOREARM, BONE.R_UPPER_ARM, BONE.R_FOREARM, ultraBone('L_ELBOW_HALF'), ultraBone('R_ELBOW_HALF')]);
const SHOES_BIT = garmentMask(['shoes']), TEE_BIT = garmentMask(['tee']), SHIRT_BIT = garmentMask(['shirt']), HAT_BIT = garmentMask(['hat']);
/** výřez tílka: rameno v klidové póze, výška postavy / 1,78 m a šířka ramínka (m na `k` = 1) */
export interface TankCut { shoulder: readonly [number, number, number]; k: number; strap: number; /** kůže, na které leží průramky */ skin?: UltraPart }
/** Jak hluboko pod látkou tílka místo leží, měřeno k nejbližšímu okraji výřezu (m, záporně = holé); stejně počítá shader `TANK_CUT`. */
export function tankCover({ shoulder: [ax, ay], k, strap }: TankCut, x: number, y: number, z: number, arm: number): number {
  const tx = Math.abs(x), ty = (ay - y) / k, side = 0.62 * ax + 0.5 * strap * k, neck = side - strap * k, t = THREE.MathUtils.smoothstep(ty, 0.02, 0.19) ** 1.4;
  const cutNeck = tx > neck ? Infinity : (ty - (z > 0 ? 0.1 : 0.02) * Math.sqrt(1 - (tx / neck) ** 2)) * k;
  return ty < 0.3 ? Math.min(cutNeck, side + (0.965 * ax - side) * t + 0.3 * ax * THREE.MathUtils.smoothstep(ty, 0.15, 0.2) - tx, (0.5 - arm) * 0.08) : cutNeck;
}
/** kůže se pod tílkem vynechá až takhle hluboko od okraje výřezu (m): lopatky by jinak látkou prorážely */
const TANK_EDGE = 0.012;
/** odtud nahoru (m pod ramenem) zůstává kůže i pod látkou, jen stažená: ramínka odstávají a z boku by pod nimi byla vidět díra */
const TANK_STRAPS = 0.22;
/** o kolik je zbylá kůže kolem okraje výřezu pod látkou (m); v běhu se látka a kůže posunou o pár milimetrů */
const TANK_GAP = 0.006;
/** výšky, nad kterými boty (nízké ponožky) kůži nezakrývají, a výřez tílka */
export interface BareSkin { shoes: number; tank?: TankCut & { tee: UltraPart }; /** pod touto výškou kůži nezakrývá košile: mikina je kratší a legíny jsou malované na kůži */ hem?: number }
/** nejnižší okraj boty je u všech těl nad 5,4 cm (na výšku dospělého `k` = 1); kůže pod touto mezí by jen prorážela podrážkou */
const SHOE_SKIN = 0.045;
/** odkud je vidět kůže nad ponožkou uříznutou ve výšce `sock` (bez ní až těsně pod okrajem boty) */
export const skinAboveShoe = (sock: number, k: number): number => Math.max(sock - 0.012, SHOE_SKIN * k);
const bareKey = (b?: BareSkin): string => (b && (b.shoes < Infinity || b.tank || b.hem !== undefined) ? `:${b.shoes}:${b.tank?.strap ?? ''}:${b.hem ?? ''}` : '');
/** díl bez trojúhelníků zakrytých oděvem (`mask` = bity oděvů v aMeta.yz); atributy zůstávají sdílené. */
export const maskedGeometry = (...a: Parameters<typeof maskedSteps>): THREE.BufferGeometry => atOnce(maskedSteps(...a));
export function* maskedSteps(body: string, name: string, part: UltraPart, mask: number, bare?: BareSkin): Generator<void, THREE.BufferGeometry> {
  const meta = part.geometry.getAttribute('aMeta');
  const key = `${body}:${name}:${mask}${bareKey(bare)}`, pos = part.geometry.getAttribute('position');
  let g = variants.get(key);
  if (g) return g;
  const src = part.index, keep: number[] = [];
  // svěšené prsty leží v klidové póze u stehna a nohavice by je zakryla; ruka ale oděv nikdy pod sebou nemá
  const bone = name === 'skin' ? part.geometry.getAttribute('skinIndex') : undefined, weight = part.geometry.getAttribute('skinWeight');
  const share = (i: number, bones: ReadonlySet<number>) => { let w = 0; if (bone) for (let c = 0; c < 4; c++) if (bones.has(bone.getComponent(i, c))) w += weight.getComponent(i, c); return w; };
  const finger = (i: number) => share(i, HAND_BONES) > 0.5, arm = (i: number) => share(i, ARM_BONES);
  const hidden = (i: number) => ((meta.getY(i) | (meta.getZ(i) << 8)) & (bare ? mask & ~((pos.getY(i) > bare.shoes ? SHOES_BIT : 0) | (bare.tank && (pos.getY(i) > bare.tank.shoulder[1] - TANK_STRAPS * bare.tank.k || tankCover(bare.tank, pos.getX(i), pos.getY(i), pos.getZ(i), arm(i)) < TANK_EDGE * bare.tank.k) ? TEE_BIT : 0) | (pos.getY(i) < (bare.hem ?? -Infinity) ? SHIRT_BIT : 0)) : mask)) !== 0 && !finger(i);
  for (let i = 0; i < src.length; i += 3) {
    if (i % 6144 === 6141) yield;
    if (hidden(src[i]) && hidden(src[i + 1]) && hidden(src[i + 2])) continue;
    keep.push(src[i], src[i + 1], src[i + 2]);
  }
  g = new THREE.BufferGeometry();
  for (const [k, a] of Object.entries(part.geometry.attributes)) g.setAttribute(k, a);
  g.morphAttributes = part.geometry.morphAttributes;
  g.morphTargetsRelative = part.geometry.morphTargetsRelative;
  g.setIndex(keep);
  if (name.startsWith('hair-') && mask & HAT_BIT) g.setAttribute('position', underBrim(pos, meta, keep));
  if (bare?.tank) g.setAttribute('position', yield* underTank(body, g, keep, bare.tank, arm));
  return variants.get(key) ?? keepVariant(body, key, g);
}

/** Vlasy pod kloboukem: trojúhelník na okraji zůstává celý a jeho horní rohy by prošly krempou, proto se stáhnou do výšky, kde vlasy pod kloboukem mizí. */
function underBrim(p: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, meta: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, index: readonly number[]): THREE.BufferAttribute {
  const under = (i: number) => ((meta.getY(i) | (meta.getZ(i) << 8)) & HAT_BIT) !== 0, out = new THREE.BufferAttribute(new Float32Array(p.count * 3), 3);
  let brim = Infinity;
  for (let i = 0; i < p.count; i++) { out.setXYZ(i, p.getX(i), p.getY(i), p.getZ(i)); if (under(i)) brim = Math.min(brim, p.getY(i)); }
  for (const i of new Set(index)) if (under(i)) out.setY(i, brim - 0.003);
  return out;
}

/** Kůže u okraje výřezu tílka stažená těsně pod látku; na holé straně okraje posun do 1,5 cm zmizí. */
function* underTank(body: string, skin: THREE.BufferGeometry, index: readonly number[], tank: TankCut & { tee: UltraPart }, arm: (i: number) => number): Generator<void, THREE.BufferAttribute> {
  const cloth = yield* trimmedSteps(body, 'tee', tank.tee, 0, Infinity, tank), tee = new Surface().add({ geometry: cloth, index: Array.from(cloth.getIndex()!.array) }, 0);
  yield;
  let n = 0;
  const p = skin.getAttribute('position'), normal = skin.getAttribute('normal'), meta = skin.getAttribute('aMeta'), out = new THREE.BufferAttribute(new Float32Array(p.count * 3), 3);
  for (let i = 0; i < p.count; i++) out.setXYZ(i, p.getX(i), p.getY(i), p.getZ(i));
  for (const i of new Set(index)) {
    if (!(meta.getY(i) & TEE_BIT)) continue;
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), r = Math.hypot(x, z), near = THREE.MathUtils.smoothstep(tankCover(tank, x, y, z, arm(i)) / tank.k, -0.015, 0);
    if (!near || r < 0.02) continue;
    // pod průramkem leží látka těsně na kůži a její hrubší síť by vypouklé rameno protínala: kůže ustoupí kolmo dovnitř
    const under = THREE.MathUtils.smoothstep(tankCover(tank, x, y, z, arm(i)) / tank.k, -0.004, 0.004) * (1 - THREE.MathUtils.smoothstep((tank.shoulder[1] - y) / tank.k, ...STRAP_FADE)) * STRAP_SKIN * tank.k;
    if (under) { out.setXYZ(i, x - normal.getX(i) * under, y - normal.getY(i) * under, z - normal.getZ(i) * under); }
    if (n++ % 64 === 63) yield;
    const d = tee.far(0, y, 0, x / r, 0, z / r, r + 0.05);
    if (d > r - 0.05 && d - TANK_GAP * tank.k < r) { const t = THREE.MathUtils.lerp(1, (d - TANK_GAP * tank.k) / r, near); out.setXYZ(i, out.getX(i) * t, out.getY(i), out.getZ(i) * t); }
  }
  return out;
}

/** odstup průramku od kůže, o kolik kůže pod ním ustoupí, kde pod ramenem průramek přechází k volné látce a v jakém okolí se posun průměruje (m) */
const STRAP_GAP = 0.005, STRAP_SKIN = 0.007, STRAP_FADE = [0.06, 0.13] as const, STRAP_SMOOTH = 0.01;
/**
 * Tílko je síť trička, která kolem ramen stojí volně: pod průramkem byla vidět štěrbina a při běhu se rozevírala. Průramky proto
 * dosednou na kůži a převezmou její váhy kostí, níž přejdou k původní látce.
 */
function* layStraps(g: THREE.BufferGeometry, tank: TankCut, skin: THREE.BufferGeometry, whole: ReadonlySet<number>): Generator<void> {
  // vlastní kopie: ostatní oděvy sdílejí původní pole (`clone` prokládaného pole by psal do konzole)
  for (const name of ['position', 'skinIndex', 'skinWeight']) {
    const src = g.getAttribute(name), own = new THREE.BufferAttribute(new (src.array.constructor as Float32ArrayConstructor)(src.count * src.itemSize), src.itemSize, src.normalized);
    for (let i = 0; i < src.count; i++) for (let c = 0; c < src.itemSize; c++) own.setComponent(i, c, src.getComponent(i, c));
    g.setAttribute(name, own);
    yield;
  }
  const p = g.getAttribute('position'), bone = g.getAttribute('skinIndex'), weight = g.getAttribute('skinWeight');
  const sp = skin.getAttribute('position'), sn = skin.getAttribute('normal'), sb = skin.getAttribute('skinIndex'), sw = skin.getAttribute('skinWeight'), { shoulder: [, top], k } = tank, body: number[] = [];
  for (let i = 0; i < sp.count; i++) if (sp.getY(i) > top - 0.3 * k && sp.getY(i) < top + 0.12 * k) body.push(i);
  yield;
  const near = new Nearest(sp, body, 0.02), at = new THREE.Vector3(), out = new THREE.Vector3(), v = new THREE.Vector3();
  yield;
  // zdvojené vrcholy na švech textury se posouvají společně; celá síť trička i s tím, co výřez skryje, aby kraj průramku neměl jiné okolí než střed
  const node = new Map<string, number>(), of = new Map<number, number>(), first: number[] = [];
  for (const i of whole) {
    if (top - p.getY(i) >= STRAP_FADE[1] * k) continue;
    const key = [p.getX(i), p.getY(i), p.getZ(i)].map((c) => Math.round(c * 2e4)).join();
    if (!node.has(key)) { node.set(key, first.length); first.push(i); }
    of.set(i, node.get(key)!);
    if (of.size % 256 === 0) yield;
  }
  yield;
  // o kolik se má vrchol posunout a o kolik změnit podíl každé kosti, aby dosedl na kůži
  const BONES = ULTRA_BONES.length, moves = new Float32Array(first.length * 3), shift = new Float32Array(first.length * BONES);
  for (const [m, i] of first.entries()) {
    if (m % 64 === 63) yield;
    if (!near.find(p.getX(i), p.getY(i), p.getZ(i), 4, 0.05)) continue;
    let all = 0;
    for (let q = 0; q < near.count; q++) all += 1 / (near.square[q] + 1e-5);
    at.set(0, 0, 0); out.set(0, 0, 0);
    for (let q = 0; q < near.count; q++) {
      const j = near.index[q], w = 1 / (near.square[q] + 1e-5) / all;
      at.addScaledVector(v.fromBufferAttribute(sp, j), w); out.addScaledVector(v.fromBufferAttribute(sn, j), w);
      for (let c = 0; c < 4; c++) shift[m * BONES + sb.getComponent(j, c)] += sw.getComponent(j, c) * w;
    }
    for (let c = 0; c < 4; c++) shift[m * BONES + bone.getComponent(i, c)] -= weight.getComponent(i, c);
    out.normalize();
    out.multiplyScalar(STRAP_GAP * k - v.fromBufferAttribute(p, i).sub(at).dot(out)).toArray(moves, m * 3);
  }
  yield;
  // obojí se zprůměruje v okolí: řasy trička by se jinak na kůži složily a okraj výřezu by byl zubatý
  const wide = STRAP_SMOOTH * k, rest = Float64Array.from(first.flatMap((i) => [p.getX(i), p.getY(i), p.getZ(i)])), mixed = new Map<number, number>(), shown = new Set<number>();
  for (const i of new Set(g.getIndex()!.array)) if (of.has(i)) shown.add(of.get(i)!);
  const change: ({ move: THREE.Vector3; bones: Float32Array } | undefined)[] = [];
  let n = 0;
  for (const m of shown) {
    if (n++ % 32 === 0) yield;
    const i = first[m];
    const hold = 1 - THREE.MathUtils.smoothstep((top - p.getY(i)) / k, ...STRAP_FADE), move = new THREE.Vector3(), bones = new Float32Array(BONES);
    const x = rest[m * 3], y = rest[m * 3 + 1], z = rest[m * 3 + 2];
    let all = 0;
    for (let q = 0; q < first.length; q++) {
      const d = (x - rest[q * 3]) ** 2 + (y - rest[q * 3 + 1]) ** 2 + (z - rest[q * 3 + 2]) ** 2;
      if (d > 6 * wide * wide) continue;
      const w = Math.exp(-d / (wide * wide));
      all += w; move.x += moves[q * 3] * w; move.y += moves[q * 3 + 1] * w; move.z += moves[q * 3 + 2] * w;
      for (let b = 0; b < BONES; b++) bones[b] += shift[q * BONES + b] * w;
    }
    change[m] = { move: move.multiplyScalar(hold / all), bones: bones.map((b) => b * hold / all) };
  }
  yield;
  for (const [i, m] of of) {
    const to = change[m];
    if (!to) continue;
    if (n++ % 128 === 0) yield;
    const { move, bones } = to;
    mixed.clear();
    for (let c = 0; c < 4; c++) mixed.set(bone.getComponent(i, c), (mixed.get(bone.getComponent(i, c)) ?? 0) + weight.getComponent(i, c));
    bones.forEach((b, id) => { if (b) mixed.set(id, (mixed.get(id) ?? 0) + b); });
    p.setXYZ(i, p.getX(i) + move.x, p.getY(i) + move.y, p.getZ(i) + move.z);
    setWeights(bone, weight, i, mixed);
  }
}

const mean = (v: readonly number[], of: (i: number) => number): number => v.reduce((s, i) => s + of(i), 0) / v.length;
/**
 * Oděv bez trojúhelníků, které shader celé vyřízne (ponožka nad `above`, rukávy tílka): stínový průchod výřez nezná
 * a neviditelná látka by vrhala stín na kůži.
 */
export const trimmedGeometry = (...a: Parameters<typeof trimmedSteps>): THREE.BufferGeometry => atOnce(trimmedSteps(...a));
export function* trimmedSteps(body: string, name: string, part: UltraPart, mask: number, above: number, tank?: TankCut): Generator<void, THREE.BufferGeometry> {
  const src = yield* maskedSteps(body, name, part, mask);
  if (above === Infinity && !tank) return src;
  const key = `${body}:${name}:${mask}:trim:${above}:${tank?.strap ?? ''}${tank?.skin ? ':skin' : ''}`, cached = variants.get(key);
  if (cached) return cached;
  const pos = src.getAttribute('position'), bone = src.getAttribute('skinIndex'), weight = src.getAttribute('skinWeight'), idx = src.getIndex()!.array, keep: number[] = [];
  const arm = (i: number) => { let w = 0; for (let c = 0; c < 4; c++) if (ARM_BONES.has(bone.getComponent(i, c))) w += weight.getComponent(i, c); return w; };
  const meta = src.getAttribute('aMeta'), cut = (i: number) => (pos.getY(i) > above && Math.round(meta.getX(i)) === PART.DETAIL) || (tank !== undefined && tankCover(tank, pos.getX(i), pos.getY(i), pos.getZ(i), arm(i)) < -0.002);
  // velký trojúhelník přes roh výřezu má venku všechny vrcholy, ale ne střed nebo hrany: bez nich by byl okraj zubatý
  const inside = (...v: number[]) => tank !== undefined && v.every((i) => !(pos.getY(i) > above)) && tankCover(tank, mean(v, (i) => pos.getX(i)), mean(v, (i) => pos.getY(i)), mean(v, (i) => pos.getZ(i)), mean(v, arm)) > -0.002;
  for (let i = 0; i < idx.length; i += 3) {
    if (i % 1536 === 1533) yield;
    const [a, b, c] = [idx[i], idx[i + 1], idx[i + 2]];
    if (!(cut(a) && cut(b) && cut(c)) || inside(a, b, c) || inside(a, b) || inside(b, c) || inside(c, a)) keep.push(a, b, c);
  }
  const g = new THREE.BufferGeometry();
  for (const [k, a] of Object.entries(src.attributes)) g.setAttribute(k, a);
  g.morphAttributes = src.morphAttributes; g.morphTargetsRelative = src.morphTargetsRelative;
  g.setIndex(keep);
  yield;
  if (tank) {
    // výřez se počítá z tvaru a vah před dosednutím průramků, jinak by se jeho okraj zvlnil s látkou
    const shape = new Float32Array(pos.count * 4);
    for (let i = 0; i < pos.count; i++) shape.set([pos.getX(i), pos.getY(i), pos.getZ(i), arm(i)], i * 4);
    g.setAttribute('aCut', new THREE.BufferAttribute(shape, 4));
  }
  if (tank?.skin) yield* layStraps(g, tank, tank.skin.geometry, new Set(idx));
  return keepVariant(body, key, g);
}

/**
 * Kůže s atributem `aHair` (0–1): jak hustě vrchol lebky zakrývají vlasy účesu. Shader pod nimi kůži obarví, takže
 * mezi prameny a pod čepicí neprosvítá holá lebka. Prameny na tvářích, krku a ramenou se nepočítají.
 */
export const hairySkin = (...a: Parameters<typeof hairySkinSteps>): THREE.BufferGeometry => atOnce(hairySkinSteps(...a));
export function* hairySkinSteps(body: string, data: UltraBodyData, hair: string, mask: number, eye: readonly number[], bare?: BareSkin): Generator<void, THREE.BufferGeometry> {
  const key = `${body}:skin:${mask}:${hair}${bareKey(bare)}`;
  const cached = variants.get(key);
  if (cached) return cached;
  const src = yield* maskedSteps(body, 'skin', data.parts.get('skin')!, mask, bare), p = src.getAttribute('position'), own = data.parts.get(hair)!, h = isLight(body) ? spread(own) : own.geometry.getAttribute('position');
  yield;
  // zakrytí lebky závisí jen na účesu, ne na oděvu
  const cover = covers.get(`${body}:${hair}`) ?? (yield* coverSteps(p, h, eye, PULLED.includes(hair) && !isLight(body) ? yield* rimCoverSteps(own, eye) : undefined)), attr = new THREE.BufferAttribute(cover, 1, true), g = new THREE.BufferGeometry();
  covers.set(`${body}:${hair}`, cover);
  for (const [k, a] of Object.entries(src.attributes)) g.setAttribute(k, a);
  g.setAttribute('aHair', attr);
  if (isLight(body)) g.setAttribute('position', underHair(p, src.getAttribute('normal'), cover));
  g.morphAttributes = src.morphAttributes; g.morphTargetsRelative = src.morphTargetsRelative;
  g.setIndex(src.getIndex());
  const other = variants.get(key);
  if (other) return other;
  return keepVariant(body, key, g);
}

/**
 * Rozpuštěné vlasy: okraj kolem obličeje i konce prořídnou po vláscích a přibudou volné prameny (ultraHairStrands.ts).
 */
export const looseHair = (...a: Parameters<typeof looseHairSteps>): THREE.BufferGeometry => atOnce(looseHairSteps(...a));
export function* looseHairSteps(body: string, name: string, part: UltraPart, mask: number, skin: UltraPart, eye: readonly number[], chin: number): Generator<void, THREE.BufferGeometry> {
  const key = `${body}:${name}:${mask}:loose`;
  const cached = variants.get(key);
  if (cached) return cached;
  const src = maskedGeometry(body, name, part, mask);
  yield;
  const at = src.getAttribute('position'), edge = hairEdge(at, src.getIndex()!.array, eye, true);
  // v řidší síti by okraje pramenů na temeni prořídly přes celý velký trojúhelník: nahoře zůstávají plné
  if (isLight(body)) for (let i = 0; i < at.count; i++) if (at.getY(i) > eye[1] + 0.07 && at.getZ(i) < eye[2] - 0.055) edge[i] = 255;
  // jinde by přes ten trojúhelník prosvítalo čelo jako řada teček: okraj u obličeje je plný, řídnou jen konce pod bradou
  if (isLight(body)) for (let i = 0; i < edge.length; i++) edge[i] = Math.max(edge[i], at.getY(i) > chin ? INNER_HAIR : 140);
  yield;
  const g = yield* strandSteps(src, edge, fitHead(skin.geometry.getAttribute('position') as THREE.BufferAttribute, eye, chin), name === 'hair-bob', isLight(body));
  // mezitím mohl stejný účes dokončit někdo jiný
  const other = variants.get(key);
  if (other) return other;
  if (!isLight(body)) solidCrown(g, at, eye);
  return keepVariant(body, key, g);
}
/** jak hluboko pod vrcholem účesu (m) se prameny neředí */
const CROWN_SOLID = 0.02;
/** na temeni se prameny scházejí okraji a pod nimi není další vrstva: proříděné tam dělaly tmavou díru */
function solidCrown(g: THREE.BufferGeometry, hair: Points & { count: number }, eye: readonly number[]): void {
  const edge = g.getAttribute('aEdge');
  let top = -Infinity;
  for (let i = 0; i < hair.count; i++) top = Math.max(top, hair.getY(i));
  for (let i = 0; i < hair.count; i++) if (hair.getY(i) > top - CROWN_SOLID && hair.getZ(i) < eye[2] - 0.055) edge.setX(i, INNER_HAIR / 255);
}
/**
 * Stažené vlasy: `aEdge` roste od hranice u obličeje dovnitř (200 = plné vlasy), shader tam účes prořídne po vláscích, aby
 * nekončil ostrou zubatou linií. Barvu pod okrajem drží `aHair` na kůži. `aCap` odliší vlasy na hlavě od culíku a drdolu.
 */
export const edgedHair = (...a: Parameters<typeof edgedHairSteps>): THREE.BufferGeometry => atOnce(edgedHairSteps(...a));
export function* edgedHairSteps(body: string, name: string, part: UltraPart, mask: number, eye: readonly number[], skin: UltraPart, chin: number): Generator<void, THREE.BufferGeometry> {
  const key = `${body}:${name}:${mask}:edge`;
  const cached = variants.get(key);
  if (cached) return cached;
  const src = yield* maskedSteps(body, name, part, mask);
  yield;
  let g = new THREE.BufferGeometry();
  for (const [k, a] of Object.entries(src.attributes)) g.setAttribute(k, a);
  g.setIndex(src.getIndex());
  if (isLight(body)) g.setAttribute('aEdge', new THREE.BufferAttribute(hairEdge(src.getAttribute('position'), src.getIndex()!.array, eye).map((v) => Math.min(v, INNER_HAIR)), 1, true));
  else {
    const cap = yield* pulledCapSteps(part, eye);
    g.setAttribute('aCap', new THREE.BufferAttribute(cap.kind, 1));
    g.setIndex(Array.from(src.getIndex()!.array).filter((i, k, all) => cap.kind[all[k - k % 3]] >= 0));
    yield;
    g = yield* strandSteps(g, Uint8Array.from(cap.soft, (d) => Math.round(INNER_HAIR * Math.min(1, d / EDGE_REACH))), fitHead(skin.geometry.getAttribute('position') as THREE.BufferAttribute, eye, chin), false, false, true);
  }
  return variants.get(key) ?? keepVariant(body, key, g);
}
/** okraj sítě = hrana jediného trojúhelníku; vrcholy se stejnou polohou se berou jako jeden (švy textury okrajem nejsou); `all` = i pod očima a vzadu */
export function hairEdge(p: Points, index: ArrayLike<number>, eye: readonly number[], all = false): Uint8Array {
  const at = new Map<string, number>(), id = Array.from({ length: p.count }, (_, i) => {
    const k = `${Math.round(p.getX(i) * 1e4)},${Math.round(p.getY(i) * 1e4)},${Math.round(p.getZ(i) * 1e4)}`;
    if (!at.has(k)) at.set(k, i);
    return at.get(k)!;
  });
  const uses = new Map<number, number>(), border = new Set<number>(), edge = (a: number, b: number) => Math.min(a, b) * p.count + Math.max(a, b);
  for (let i = 0; i < index.length; i++) { const e = edge(id[index[i]], id[index[i - (i % 3) + ((i + 1) % 3)]]); uses.set(e, (uses.get(e) ?? 0) + 1); }
  for (const [e, n] of uses) if (n === 1) { border.add(Math.floor(e / p.count)); border.add(e % p.count); }
  return Uint8Array.from(id, (v) => (border.has(v) && (all || p.getZ(v) > eye[2] - 0.08 && p.getY(v) > eye[1] - 0.03) ? 0 : 255));
}

/** body rovnoměrně po ploše dílu, nejvýš asi 8 mm od sebe: řídká síť má vrcholy tak daleko, že by se vlasy mezi nimi nepočítaly */
function spread({ geometry, index }: UltraPart): THREE.BufferAttribute {
  const p = geometry.getAttribute('position'), v = [0, 1, 2].map(() => new THREE.Vector3()), out: number[] = [];
  for (let i = 0; i < index.length; i += 3) {
    v.forEach((q, c) => q.fromBufferAttribute(p, index[i + c]));
    const n = Math.max(1, Math.ceil(Math.max(v[0].distanceTo(v[1]), v[1].distanceTo(v[2]), v[2].distanceTo(v[0])) / 0.008));
    for (let a = 0; a <= n; a++) for (let b = 0; b <= n - a; b++) for (const k of ['x', 'y', 'z'] as const) out.push((v[0][k] * a + v[1][k] * b + v[2][k] * (n - a - b)) / n);
  }
  return new THREE.BufferAttribute(new Float32Array(out), 3);
}

/** o kolik se lebka zjednodušené postavy schová pod vlasy (m): dlouhé hrany řídké sítě vlasů by jinak vedly pod kůží */
const SCALP_SINK = 0.016;
function underHair(p: Points & { count: number }, normal: Points, cover: Uint8Array): THREE.BufferAttribute {
  const out = new THREE.BufferAttribute(new Float32Array(p.count * 3), 3);
  for (let i = 0; i < p.count; i++) { const d = SCALP_SINK * (cover[i] / 255) ** 2; out.setXYZ(i, p.getX(i) - normal.getX(i) * d, p.getY(i) - normal.getY(i) * d, p.getZ(i) - normal.getZ(i) * d); }
  return out;
}

/** účesy stažené dozadu */
const PULLED = ['hair-ponytail', 'hair-bun'];
const HAIR_CELL = 0.02;
const covers = new Map<string, Uint8Array>();
bodyCaches.push(covers);
/** zakrytí vrcholů kůže vlasy 0–255; `eye` = střed levého oka v klidové póze */
export const hairCover = (skin: Points, hair: Points, eye: readonly number[]): Uint8Array => atOnce(coverSteps(skin, hair, eye));
function* coverSteps(skin: Points, hair: Points, eye: readonly number[], rim?: (x: number, y: number, z: number) => number | null): Generator<void, Uint8Array> {
  const cells = new Map<number, number[]>(), at = (v: number) => Math.floor(v / HAIR_CELL) + 512, id = (x: number, y: number, z: number) => (x * 1024 + y) * 1024 + z;
  for (let i = 0; i < hair.count; i++) { if (i % 2048 === 2047) yield; const k = id(at(hair.getX(i)), at(hair.getY(i)), at(hair.getZ(i))), c = cells.get(k); if (c) c.push(i); else cells.set(k, [i]); }
  yield;
  const out = new Uint8Array(skin.count), step = THREE.MathUtils.smoothstep, ear = earOutline(skin, eye);
  yield;
  const side = skullSide(skin, eye);
  let until = performance.now() + 0.6;
  for (let i = 0; i < skin.count; i++) {
    // Vrchol u hranice účesu vyžaduje hledání v okolí, většinu těla přeskočíme.
    if (i % 16 === 0 && performance.now() >= until) { yield; until = performance.now() + 0.6; }
    const x = skin.getX(i), y = skin.getY(i), z = skin.getZ(i), up = y - eye[1], back = eye[2] - z;
    // ucho je holé: vlasy by na něm udělaly tmavé tečky a čepice by ho stáhla k hlavě
    if (up < -0.11 || Math.abs(x) > 0.12 || ear && onEar(ear, x, y, z, side)) continue;
    const front = rim?.(x, y, z) ?? null;
    if (front !== null) { out[i] = Math.round(255 * front); continue; }
    // lebka: nad hranicí vlasů (síť účesu sahá i přes čelo, je tam průhledná), od spánků dozadu nad uchem a za uchem až k zátylku
    const skull = Math.max(step(up, 0.08, 0.095), step(back, 0.05, 0.065) * step(up, -0.02, 0), step(back, 0.115, 0.13));
    if (skull <= 0) continue;
    let d = 1;
    const cx = at(x), cy = at(y), cz = at(z);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) for (const j of cells.get(id(cx + a, cy + b, cz + c)) ?? []) {
      // pod dolním okrajem účesu na zátylku je holá kůže: vlasy nad ní ji zakryjí jen do 6 mm
      const drop = hair.getY(j) - y;
      d = Math.min(d, (hair.getX(j) - x) ** 2 + (up < 0 && drop > 0 ? 9 : 1) * drop ** 2 + (hair.getZ(j) - z) ** 2);
    }
    out[i] = Math.round(255 * skull * (1 - step(Math.sqrt(d), 0.009, 0.018)));
  }
  return out;
}

const FUR_SHELLS = 6;
/** zjednodušená postava: hustý základ a jedna vrstva pramínků nad ním */
const LIGHT_SHELLS = [0, 0.45];
/** zdálky stačí tři ze šesti slupek (stejné atributy, kratší index) */
const FAR_SHELLS = [0, 3, 5];
/** vlasy s objemem: tatáž síť v několika slupkách nad sebou (`aShell` 0–1); shader nechá ve vyšších jen pramínky */
export const furGeometry = (...a: Parameters<typeof furSteps>): THREE.BufferGeometry => atOnce(furSteps(...a));
export function* furSteps(body: string, name: string, part: UltraPart, mask: number, skin: UltraPart, eye: readonly number[]): Generator<void, THREE.BufferGeometry> {
  const key = `${body}:${name}:${mask}:fur`;
  const cached = variants.get(key);
  if (cached) return cached;
  const levels = isLight(body) ? LIGHT_SHELLS : Array.from({ length: FUR_SHELLS }, (_, s) => s / (FUR_SHELLS - 1)), shells = levels.length;
  const src = maskedGeometry(body, name, part, mask), at = src.getAttribute('position'), n = at.count;
  const head = skin.geometry.getAttribute('position'), ear = earOutline(head, eye), idx = src.getIndex()!.array;
  yield;
  const skull = yield* scalpOffset(at, head, skin.geometry.getAttribute('normal'), eye, ear), toSkull = new Float32Array(skull.length * shells);
  for (let s = 0; s < shells; s++) toSkull.set(skull, s * skull.length);
  const g = new THREE.BufferGeometry();
  g.setAttribute('aSkull', new THREE.BufferAttribute(toSkull, 3));
  for (const [k, a] of Object.entries(src.attributes)) {
    const b = a as THREE.BufferAttribute, C = b.array.constructor as new (length: number) => THREE.TypedArray, d = new C(b.array.length * shells);
    for (let s = 0; s < shells; s++) d.set(b.array, s * b.array.length);
    g.setAttribute(k, new THREE.BufferAttribute(d, b.itemSize, b.normalized));
  }
  // prameny sítě míří všemi směry a svítily by skvrnitě: normály se přikloní ke kulovité ploše kolem hlavy
  const pos = g.getAttribute('position'), nor = g.getAttribute('normal'), box = new THREE.Box3().setFromBufferAttribute(pos as THREE.BufferAttribute);
  const mid = box.getCenter(new THREE.Vector3()), p = new THREE.Vector3(), v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    if (i % 2048 === 0) yield;
    p.fromBufferAttribute(pos, i).sub(mid).normalize();
    v.fromBufferAttribute(nor, i).multiplyScalar(0.3).addScaledVector(p, 0.7).normalize();
    nor.setXYZ(i, v.x, v.y, v.z);
  }
  const shell = new Float32Array(n * shells), index = new Uint32Array(idx.length * shells);
  for (let s = 0; s < shells; s++) {
    shell.fill(levels[s], s * n, (s + 1) * n);
    for (let i = 0; i < idx.length; i++) index[s * idx.length + i] = idx[i] + s * n;
  }
  g.setAttribute('aShell', new THREE.BufferAttribute(shell, 1));
  g.setIndex(new THREE.BufferAttribute(index, 1));
  const other = variants.get(key); // mezitím ji mohl dopočítat někdo jiný
  if (other) return other;
  return keepVariant(body, key, g);
}

const BEARD_SHELLS = 5;
/** spodní část obličeje v několika slupkách (`aShell` 0,2–1) pro vousy s chloupky; kde vousy opravdu jsou, rozhoduje shader */
export const beardGeometry = (...a: Parameters<typeof beardSteps>): THREE.BufferGeometry => atOnce(beardSteps(...a));
export function* beardSteps(body: string, skin: UltraPart, eye: readonly number[]): Generator<void, THREE.BufferGeometry> {
  const key = `${body}:beard`, cached = variants.get(key);
  if (cached) return cached;
  const p = skin.geometry.getAttribute('position'), fu = eye[0], src = skin.index, of = new Map<number, number>(), from: number[] = [], idx: number[] = [];
  const grows = (i: number) => { const y = (p.getY(i) - eye[1]) / fu, back = (eye[2] - p.getZ(i)) / fu; return y > -5.2 && y < 0.5 && back < 3.7; };
  for (let i = 0; i < src.length; i += 3) {
    if (!grows(src[i]) || !grows(src[i + 1]) || !grows(src[i + 2])) continue;
    for (let c = 0; c < 3; c++) { const v = src[i + c]; let n = of.get(v); if (n === undefined) { n = from.length; of.set(v, n); from.push(v); } idx.push(n); }
  }
  const n = from.length, g = new THREE.BufferGeometry(), shell = new Float32Array(n * BEARD_SHELLS), index = new Uint32Array(idx.length * BEARD_SHELLS);
  for (const [k, a] of Object.entries(skin.geometry.attributes)) {
    yield;
    const b = a as THREE.BufferAttribute, d = new (b.array.constructor as new (length: number) => THREE.TypedArray)(n * BEARD_SHELLS * b.itemSize), out = new THREE.BufferAttribute(d, b.itemSize, b.normalized);
    for (let i = 0; i < n * BEARD_SHELLS; i++) for (let c = 0; c < b.itemSize; c++) out.setComponent(i, c, b.getComponent(from[i % n], c));
    g.setAttribute(k, out);
  }
  for (let s = 0; s < BEARD_SHELLS; s++) {
    shell.fill((s + 1) / BEARD_SHELLS, s * n, (s + 1) * n);
    for (let i = 0; i < idx.length; i++) index[s * idx.length + i] = idx[i] + s * n;
  }
  g.setAttribute('aShell', new THREE.BufferAttribute(shell, 1));
  g.setAttribute('aHair', new THREE.BufferAttribute(new Uint8Array(n * BEARD_SHELLS), 1, true));
  g.setIndex(new THREE.BufferAttribute(index, 1));
  const other = variants.get(key);
  if (other) return other;
  return keepVariant(body, key, g);
}

export function farFurGeometry(near: THREE.BufferGeometry): THREE.BufferGeometry {
  const cached = near.userData.far as THREE.BufferGeometry | undefined;
  if (cached) return cached;
  const all = near.getIndex()!.array as Uint32Array, n = all.length / FUR_SHELLS, g = new THREE.BufferGeometry(), index = new Uint32Array(n * FAR_SHELLS.length);
  FAR_SHELLS.forEach((s, i) => index.set(all.subarray(s * n, (s + 1) * n), i * n));
  for (const [k, a] of Object.entries(near.attributes)) g.setAttribute(k, a);
  g.setIndex(new THREE.BufferAttribute(index, 1));
  g.userData.shared = true;
  near.userData.far = g; disposeWith(near, g);
  return g;
}
