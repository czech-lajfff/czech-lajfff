// Zjednodušená podrobná postava hráče pro střední kvalitu: sítě a textury z public/people-ultra → public/people-light.
// Stejná těla, kostra, názvy dílů a atributy, jen méně trojúhelníků a poloviční textury. Úpravy, které Ultra dělá po
// načtení (poprsí, konečky prstů, přední díl sukně …), jsou už zapečené. Po změně oblečení stačí pustit znovu:
//   npx vite-node tools/people-light/build.ts [tělo …]        (sharp se bere z npm balíku v SHARP_DIR)
import { copyFileSync, mkdirSync, readFileSync, writeFileSync, statSync, existsSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptSimplifier } from 'meshoptimizer';
import { BONE } from '../../src/player/avatarPose';
import { bodyOf, hairEdge, hairySkin, lidRims, LIGHT, maskedGeometry, type UltraBodyData, type UltraPart } from '../../src/people/ultra/ultraAssets';
import { garmentMask } from '../../src/people/ultra/ultraLook';
import { ultraBone } from '../../src/people/ultra/ultraRig';
import { insideMouth, markShade } from './shade';

const FROM = 'public/people-ultra', TO = 'public/people-light';
const BODIES = ['man', 'woman'];
/** cíl trojúhelníků dílu; kůže se počítá po skrytí toho, co zakrývá letní oblečení */
const TARGET: Record<string, number> = {
  skin: 3000, eyes: 200, brows: 48, lashes: 120, tee: 1100, jeans: 700, shorts: 380, skirt: 500, shoes: 850,
  'hair-short': 1000, 'hair-crop': 900, 'hair-long': 1700, 'hair-bob': 1700, 'hair-ponytail': 1900, 'hair-bun': 1610,
};
/** celá kůže i s tím, co letní oblečení skryje (kreslí se v plavkách) */
const MOST: Record<string, number> = { man: 3648, woman: 3788 };
/** tvář a ruce jsou blízko kamery: odchylka tvaru se tam počítá tolikrát větší; lebku zakrývají vlasy */
const FACE = 5, SCALP = 2.6, HAND = 1.6, NECK = 2.4, ELBOW = 3;
/** ruce se zjednodušují zvlášť: ve společném rozpočtu kůže na ně zbylo tak málo, že prsty byly zubaté */
const HAND_TRIS = 500;
/** kolik z rozpočtu kůže připadalo na obě ruce před oddělením: zbytek těla zůstává stejně jemný */
const HANDS_BEFORE = 340;
const WEIGHT = { normal: 0.25, uv: 1, bone: 0.35, morph: 3, meta: 1 };

type Attr = THREE.BufferAttribute;
const attr = (g: THREE.BufferGeometry, name: string) => g.getAttribute(name) as Attr | undefined;

/** jak moc místo patří k tváři (0–1): od brady po obočí před ušima, uši skoro stejně */
function face(p: Attr, i: number, eye: readonly number[]): number {
  const s = THREE.MathUtils.smoothstep, y = p.getY(i) - eye[1];
  const ear = s(Math.abs(p.getX(i)), 0.066, 0.074) * s(y, -0.08, -0.06) * (1 - s(y, 0.03, 0.05));
  return Math.max(0.6 * ear, s(p.getZ(i), eye[2] - 0.05, eye[2] - 0.01) * s(y, -0.13, -0.1) * (1 - s(y, 0.025, 0.06)));
}

/**
 * Loket se ohýbá: co je v klidu rovná paže s dlouhými trojúhelníky, je v ohybu zub. Kůže paže se proto u kloubu
 * počítá zvětšená; zvětšení plynule slábne, skoková hranice sama dělala na předloktí hrany.
 */
function elbow(g: THREE.BufferGeometry, body: UltraBodyData, pos: Float32Array): void {
  const p = attr(g, 'position')!, bone = attr(g, 'skinIndex')!, share = attr(g, 'skinWeight')!, v = new THREE.Vector3(), j = new THREE.Vector3(), w = new THREE.Vector3();
  for (const side of ['L', 'R'] as const) {
    const arm = new Set<number>([BONE[`${side}_UPPER_ARM`], BONE[`${side}_FOREARM`]]);
    j.fromArray(body.bones[BONE[`${side}_FOREARM`]]);
    for (let i = 0; i < p.count; i++) {
      let a = 0;
      for (let c = 0; c < 4; c++) if (arm.has(bone.getComponent(i, c))) a += share.getComponent(i, c);
      const d = v.fromBufferAttribute(p, i).distanceTo(j);
      if (a === 0 || d >= 0.35) continue;
      const k = (ELBOW - 1) * Math.min(1, a) * (1 - THREE.MathUtils.smoothstep(d, 0.05, 0.35));
      v.sub(j).multiplyScalar(k);
      w.fromArray(pos, i * 3).add(v).toArray(pos, i * 3);
    }
  }
}

/** poloha pro výpočet chyby: hlava zvětšená od krku, ruce od zápěstí */
function warped(g: THREE.BufferGeometry, body: UltraBodyData): Float32Array {
  const p = attr(g, 'position')!, out = new Float32Array(p.count * 3), neck = body.bones[BONE.HEAD], eye = body.bones[ultraBone('L_EYE')], v = new THREE.Vector3(), c = new THREE.Vector3();
  const hands = (['L_HAND', 'R_HAND'] as const).map((n) => body.bones[ultraBone(n)]);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    if (v.y > neck[1]) { c.fromArray(neck); v.sub(c).multiplyScalar(THREE.MathUtils.lerp(SCALP, FACE, face(p, i, eye))).add(c); }
    else if (v.y > eye[1] - 0.24 && Math.abs(v.x) < 0.11) { c.set(0, neck[1], neck[2]); v.sub(c).multiplyScalar(THREE.MathUtils.lerp(1, NECK, THREE.MathUtils.smoothstep(v.y + neck[1], eye[1] - 0.24, eye[1] - 0.18))).add(c); }
    else for (const h of hands) if (Math.sign(h[0]) === Math.sign(v.x) && v.y < h[1] && Math.abs(v.x) > Math.abs(h[0]) - 0.07) { c.fromArray(h); v.sub(c).multiplyScalar(HAND).add(c); }
    v.toArray(out, i * 3);
  }
  return out;
}

/** vlastnosti, které má zjednodušení zachovat: normála, textura, váhy kostí, výrazy tváře, díl palety */
function features(g: THREE.BufferGeometry, scale: number, eye: readonly number[]): { data: Float32Array; stride: number; weights: number[] } {
  const p = attr(g, 'position')!, n = p.count, cols: ((i: number) => number)[] = [], weights: number[] = [];
  const put = (w: number, f: (i: number) => number) => { cols.push(f); weights.push(w); };
  const nor = attr(g, 'normal')!, uv = attr(g, 'uv')!, bone = attr(g, 'skinIndex')!, share = attr(g, 'skinWeight')!, meta = attr(g, 'aMeta')!;
  // krk nad výstřihem je hladký a svítí na něj světlo zboku: každý přeskok normály je tam vidět jako hrana
  const neck = (i: number) => { const s = THREE.MathUtils.smoothstep, y = p.getY(i) - eye[1]; return s(y, -0.25, -0.2) * (1 - s(y, -0.09, -0.06)) * (1 - s(Math.abs(p.getX(i)), 0.09, 0.12)); };
  for (let c = 0; c < 3; c++) put(WEIGHT.normal, (i) => nor.getComponent(i, c) * (1 + 2 * face(p, i, eye) + 3 * neck(i)));
  for (let c = 0; c < 2; c++) put(WEIGHT.uv, (i) => uv.getComponent(i, c));
  put(WEIGHT.meta, (i) => meta.getX(i) / 12);
  put(WEIGHT.meta, (i) => meta.getW(i) / 255);
  // nejčastější kosti dílu, víc než 32 vlastností najednou nejde
  const used = new Map<number, number>();
  for (let i = 0; i < n; i++) for (let c = 0; c < 4; c++) if (share.getComponent(i, c) > 0) used.set(bone.getComponent(i, c), (used.get(bone.getComponent(i, c)) ?? 0) + share.getComponent(i, c));
  const morphs = g.morphAttributes.position ?? [], room = 32 - cols.length - morphs.length * 3;
  for (const [b] of [...used].sort((a, z) => z[1] - a[1]).slice(0, room)) put(WEIGHT.bone, (i) => { let w = 0; for (let c = 0; c < 4; c++) if (bone.getComponent(i, c) === b) w += share.getComponent(i, c); return w; });
  for (const m of morphs) for (let c = 0; c < 3; c++) put(WEIGHT.morph * FACE / scale, (i) => (m as Attr).getComponent(i, c));
  const stride = cols.length, data = new Float32Array(n * stride);
  for (let i = 0; i < n; i++) for (let c = 0; c < stride; c++) data[i * stride + c] = cols[c](i);
  return { data, stride, weights };
}

/** Lem sukně zůstává vrchol po vrcholu: závěs mezi koleny se k němu připojuje bod po bodu. */
function hem(g: THREE.BufferGeometry): Uint8Array {
  const p = attr(g, 'position')!;
  let low = Infinity;
  for (let i = 0; i < p.count; i++) low = Math.min(low, p.getY(i));
  return Uint8Array.from({ length: p.count }, (_, i) => (p.getZ(i) > 0 && p.getY(i) < low + 0.02 && Math.abs(p.getX(i)) < 0.12 ? 1 : 0));
}

/** Na temeni se překrývají prameny bez společných hran: kdyby se jejich okraje posunuly každý jinak, zůstala by mezi nimi díra. */
function crown(g: THREE.BufferGeometry, index: number[], eye: readonly number[]): Uint8Array {
  const p = attr(g, 'position')!, edge = hairEdge(p, index, eye, true);
  return Uint8Array.from({ length: p.count }, (_, i) => (edge[i] === 0 && p.getY(i) > eye[1] + 0.04 ? 1 : 0));
}

/** Rty a víčka se při výrazu rozestoupí nebo zavřou proti sobě: bez vlastních vrcholů by zůstala škvíra nebo by se do úst natáhla kůže rtů. */
function openings(g: THREE.BufferGeometry, index: number[], eye: readonly number[]): Uint8Array {
  const p = attr(g, 'position')!, [, , open] = g.morphAttributes.position as Attr[], fu = Math.abs(eye[0]), out = lidRims(g).map((v) => (v ? 1 : 0)), a = new THREE.Vector3(), b = new THREE.Vector3(), near: number[] = [], rims = lidRims(g);
  // i sousedé hrany dolního víčka: její tmavý stín by se jinak roztáhl přes celý dlouhý trojúhelník pod oko
  for (let t = 0; t < index.length; t += 3) if ([0, 1, 2].some((c) => rims[index[t + c]] === 2)) for (let c = 0; c < 3; c++) out[index[t + c]] = 1;
  // totéž za rty: tmavý vnitřek úst musí začínat hned za nimi, ne až na konci dlouhého trojúhelníku
  const dark = new Set(insideMouth(g, index, eye));
  for (let t = 0; t < index.length; t += 3) { const n = [0, 1, 2].filter((c) => dark.has(index[t + c])).length; if (n === 1 || n === 2) for (let c = 0; c < 3; c++) out[index[t + c]] = 1; }
  for (let i = 0; i < p.count; i++) { const y = (p.getY(i) - eye[1]) / fu; if (Math.abs(p.getX(i)) < 1.3 * fu && y < -1.3 && y > -3.2 && p.getZ(i) > eye[2] - 3 * fu) near.push(i); }
  for (const i of near) for (const j of near) if (a.fromBufferAttribute(p, i).distanceTo(b.fromBufferAttribute(p, j)) < 0.0015 && a.fromBufferAttribute(open, i).distanceTo(b.fromBufferAttribute(open, j)) > 0.004) { out[i] = 1; break; }
  return out;
}

/** Okraj výstřihu trička: každý vynechaný vrchol je na holém krku vidět jako zoubek. */
function neckline(g: THREE.BufferGeometry, index: number[], eye: readonly number[]): Uint8Array {
  const p = attr(g, 'position')!, id = new Map<string, number>(), at = (i: number) => { const k = [p.getX(i), p.getY(i), p.getZ(i)].map((v) => Math.round(v * 1e5)).join(); if (!id.has(k)) id.set(k, id.size); return id.get(k)!; }, edges = new Map<string, number>(), key = (a: number, b: number) => (a < b ? `${a},${b}` : `${b},${a}`), rim = new Set<number>();
  for (let t = 0; t < index.length; t += 3) for (let c = 0; c < 3; c++) { const k = key(at(index[t + c]), at(index[t + (c + 1) % 3])); edges.set(k, (edges.get(k) ?? 0) + 1); }
  for (const [k, n] of edges) if (n === 1) for (const v of k.split(',')) rim.add(+v);
  return Uint8Array.from({ length: p.count }, (_, i) => (rim.has(at(i)) && p.getY(i) > eye[1] - 0.3 && Math.abs(p.getX(i)) < 0.13 ? 1 : 0));
}

/**
 * Vlasy bez proužků: síť účesu je z několika dlouhých pramenů a z některých po zjednodušení zbyl jen pruh široký pár
 * milimetrů, který vedle tváře trčí a kreslí se jako samostatná čára. Vypouští se celý pramen, ne jednotlivé trojúhelníky.
 */
function loose(g: THREE.BufferGeometry, index: number[]): number[] {
  const p = attr(g, 'position')!, at = (i: number) => new THREE.Vector3().fromBufferAttribute(p, i), key = (i: number) => at(i).toArray().map((x) => Math.round(x * 1e5)).join();
  const up = new Map<string, string>(), root = (k: string): string => { const q = up.get(k); if (q === undefined) return k; const r = root(q); up.set(k, r); return r; };
  for (let t = 0; t < index.length; t += 3) for (const c of [1, 2]) { const a = root(key(index[t])), b = root(key(index[t + c])); if (a !== b) up.set(b, a); }
  const strands = new Map<string, number[]>();
  for (let t = 0; t < index.length; t += 3) { const k = root(key(index[t])); strands.set(k, [...(strands.get(k) ?? []), t]); }
  const out: number[] = [];
  for (const list of strands.values()) {
    // střední šířka = dvojnásobek plochy lomeno délkou okraje
    let area = 0, rim = 0;
    const edges = new Map<string, [number, number, number]>();
    for (const t of list) {
      const [a, b, c] = [at(index[t]), at(index[t + 1]), at(index[t + 2])];
      area += b.sub(a).cross(c.sub(a)).length() / 2;
      for (let e = 0; e < 3; e++) { const i = index[t + e], j = index[t + (e + 1) % 3], k = [key(i), key(j)].sort().join('|'), had = edges.get(k); edges.set(k, [i, j, had ? had[2] + 1 : 1]); }
    }
    for (const [i, j, n] of edges.values()) if (n === 1) rim += at(i).distanceTo(at(j));
    if (!(2 * area / rim < 0.006)) for (const t of list) out.push(index[t], index[t + 1], index[t + 2]);
  }
  return out;
}

/** Kůže rozdělená na pravou ruku, levou ruku a zbytek; vrcholy na švu zůstávají, ať se díly po zjednodušení nerozejdou.
 * Šev je 3 cm nad zápěstím: přímo v zápěstí se v póze ukazoval jako schod. */
function splitHands(g: THREE.BufferGeometry, index: Uint32Array, body: UltraBodyData, fixed: Uint8Array): { tris: Uint32Array[]; rest: Uint32Array; lock: Uint8Array } {
  const p = attr(g, 'position')!, sides = (['L_HAND', 'R_HAND'] as const).map((n) => body.bones[ultraBone(n)]), out: number[][] = [[], [], []];
  const side = (i: number) => sides.findIndex((h) => Math.sign(h[0]) === Math.sign(p.getX(i)) && p.getY(i) < h[1] + 0.03 && Math.abs(p.getX(i)) > Math.abs(h[0]) - 0.07);
  for (let t = 0; t < index.length; t += 3) { const [a, b, c] = [side(index[t]), side(index[t + 1]), side(index[t + 2])]; out[a >= 0 && a === b && b === c ? a : 2].push(index[t], index[t + 1], index[t + 2]); }
  const key = (i: number) => [p.getX(i), p.getY(i), p.getZ(i)].map((v) => Math.round(v * 1e5)).join(), sets = out.map((l) => new Set(l.map(key)));
  const lock = Uint8Array.from({ length: p.count }, (_, i) => (fixed[i] || sets.filter((s) => s.has(key(i))).length > 1 ? 1 : 0));
  return { tris: [Uint32Array.from(out[0]), Uint32Array.from(out[1])], rest: Uint32Array.from(out[2]), lock };
}

const SUMMER = garmentMask(['tee', 'jeans', 'shoes']);
function simplify(name: string, part: UltraPart, body: UltraBodyData, most: number): number[] {
  const g = part.geometry, hang = attr(g, 'aHang');
  // díl pod lemem sukně přidá až načtení (`hangSkirtPanel`)
  const own = !hang ? Array.from(part.index) : Array.from(part.index).filter((_, i, all) => [0, 1, 2].every((c) => hang.getX(all[i - (i % 3) + c]) === 0));
  const pos = warped(g, body);
  if (name === 'skin') elbow(g, body, pos);
  const index = Uint32Array.from(own), f = features(g, MeshoptSimplifier.getScale(pos, 3), body.bones[ultraBone('L_EYE')]), want = TARGET[name];
  const fixed = name === 'skin' ? openings(g, own, body.bones[ultraBone('L_EYE')]) : name === 'tee' ? neckline(g, own, body.bones[ultraBone('L_EYE')]) : name === 'skirt' ? hem(g) : /^hair-(long|bob|ponytail|bun)$/.test(name) ? crown(g, own, body.bones[ultraBone('L_EYE')]) : null;
  if (fixed && process.env.VYPIS) console.log(name, 'zamčeno', fixed.reduce((n, v) => n + v, 0));
  const reduce = (from: Uint32Array, lock: Uint8Array | null, triangles: number) => Array.from(MeshoptSimplifier.simplifyWithAttributes(from, pos, 3, f.data, f.stride, f.weights, lock, Math.floor(triangles) * 3, 1, name === 'skin' ? ['Regularize'] : [])[0]);
  if (name !== 'skin') return reduce(index, fixed, want);
  const hands = splitHands(g, index, body, fixed!), arms = hands.tris.flatMap((t) => reduce(t, hands.lock, HAND_TRIS));
  const run = (triangles: number) => reduce(hands.rest, hands.lock, triangles);
  const seen = (idx: number[]) => { const h = new THREE.BufferGeometry(); h.setAttribute('aMeta', g.getAttribute('aMeta')); h.setAttribute('position', g.getAttribute('position')); h.setAttribute('skinIndex', g.getAttribute('skinIndex')); h.setAttribute('skinWeight', g.getAttribute('skinWeight')); return maskedGeometry(`light${Math.random()}`, 'skin', { geometry: h, index: idx }, SUMMER).getIndex()!.count / 3; };
  const rest = want - HANDS_BEFORE;
  let low = rest, high = hands.rest.length / 3, best = run(low);
  for (let k = 0; k < 10; k++) { const mid = (low + high) / 2, idx = run(mid); if (seen(idx) <= rest && idx.length / 3 <= most - HANDS_BEFORE) { best = idx; low = mid; } else high = mid; }
  return best.concat(arms);
}

/**
 * Dlouhá hrana řídké sítě může vést pod kůží, která tam nemá obarvené kořínky: na čele nebo na spánku by svítil kus holé hlavy.
 * Paprsky ze všech stran najdou místa, kde v plné síti hlavu kryjí vlasy a ve zjednodušené ne, a vlasy se tam o chybějící milimetry nadzvednou.
 */
function lift(id: string, hair: string, full: UltraBodyData, light: UltraBodyData): number {
  const eye = full.bones[ultraBone('L_EYE')], part = light.parts.get(hair)!, p = part.geometry.getAttribute('position') as THREE.BufferAttribute, mat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const mesh = (at: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, index: ArrayLike<number>) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', at); g.setIndex(Array.from(index).filter((_, i, a) => [0, 1, 2].some((c) => at.getY(a[i - (i % 3) + c]) > eye[1] - 0.02))); return new THREE.Mesh(g, mat); };
  const skin = hairySkin(`${LIGHT}${id}`, light, hair, 0, eye), at = skin.getAttribute('position'), cover = skin.getAttribute('aHair'), S = mesh(at, skin.getIndex()!.array), fullSkin = full.parts.get('skin')!, S0 = mesh(fullSkin.geometry.getAttribute('position'), fullSkin.index), H0 = mesh((p.clone() as THREE.BufferAttribute), full.parts.get(hair)!.index);
  const same = new Map<string, number[]>(), key = (i: number) => [p.getX(i), p.getY(i), p.getZ(i)].map((v) => Math.round(v * 1e5)).join();
  for (const i of new Set(Array.from(part.index))) same.set(key(i), [...(same.get(key(i)) ?? []), i]);
  const groups = new Map<number, number[]>([...same.values()].flatMap((l) => l.map((i): [number, number[]] => [i, l]))), ray = new THREE.Raycaster(), c = new THREE.Vector3(0, eye[1] + 0.03, eye[2] - 0.09), d = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), e = new THREE.Vector3(), w = new THREE.Vector3();
  let left = 0;
  for (let round = 0; round < 8; round++) {
    const H = mesh(p, part.index), up = new Map<number[], THREE.Vector3>();
    left = 0;
    for (let el = 0; el < 90; el += 1) for (let az = 0; az < 360; az += 1 / Math.max(0.05, Math.cos(el * DEG))) {
      d.set(Math.sin(az * DEG) * Math.cos(el * DEG), Math.sin(el * DEG), Math.cos(az * DEG) * Math.cos(el * DEG)); ray.set(a.copy(c).addScaledVector(d, 0.4), b.copy(d).negate());
      const s = ray.intersectObject(S)[0], h = ray.intersectObject(H)[0];
      if (!s || !h || h.distance < s.distance || h.distance - s.distance > 0.012) continue;
      const f = s.face!; THREE.Triangle.getBarycoord(s.point, a.fromBufferAttribute(at, f.a), b.fromBufferAttribute(at, f.b), e.fromBufferAttribute(at, f.c), w);
      if (w.x * cover.getX(f.a) + w.y * cover.getX(f.b) + w.z * cover.getX(f.c) > 0.5) continue;
      const h0 = ray.intersectObject(H0)[0], s0 = ray.intersectObject(S0)[0];
      if (!h0 || s0 && s0.distance < h0.distance) continue;
      left++;
      const by = h.distance - s.distance + 0.001;
      for (const i of [h.face!.a, h.face!.b, h.face!.c]) { const l = groups.get(i)!; if (!up.has(l) || up.get(l)!.length() < by) up.set(l, d.clone().multiplyScalar(by)); }
    }
    if (!left) break;
    for (const [l, by] of up) for (const i of l) p.setXYZ(i, p.getX(i) + by.x, p.getY(i) + by.y, p.getZ(i) + by.z);
  }
  return left;
}
const DEG = Math.PI / 180;

/** nejmenší místo mezi kůží a rukávem trička (m) */
const SLEEVE_GAP = 0.0065;
/**
 * Rovná plocha řídké sítě rukávu vede blíž k paži než oblá látka a kůže jí při pohybu prostoupila jako světlá skvrna.
 * Kde má paže pod rukávem málo místa, vrcholy látky se o chybějící milimetry nadzvednou.
 */
function clearSleeve(light: UltraBodyData): number {
  const skin = light.parts.get('skin')!, tee = light.parts.get('tee')!, g = maskedGeometry(`light-sleeve${Math.random()}`, 'skin', skin, SUMMER), p = g.getAttribute('position'), n = g.getAttribute('normal'), meta = g.getAttribute('aMeta'), idx = g.getIndex()!.array, q = tee.geometry.getAttribute('position') as THREE.BufferAttribute;
  const arm = (at: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, i: number) => Math.abs(at.getX(i)) > 0.12 && at.getY(i) > light.bones[ultraBone('L_HAND')][1] + 0.1, covered = garmentMask(['tee']);
  const cloth = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })); cloth.geometry.setAttribute('position', q); cloth.geometry.setIndex(Array.from(tee.index).filter((_, i, a) => [0, 1, 2].every((c) => arm(q, a[i - (i % 3) + c]))));
  const same = new Map<string, number[]>(), key = (i: number) => [q.getX(i), q.getY(i), q.getZ(i)].map((v) => Math.round(v * 1e5)).join();
  for (const i of new Set(Array.from(tee.index))) same.set(key(i), [...(same.get(key(i)) ?? []), i]);
  const groups = new Map<number, number[]>([...same.values()].flatMap((l) => l.map((i): [number, number[]] => [i, l]))), ray = new THREE.Raycaster(), at = new THREE.Vector3(), out = new THREE.Vector3(), v = new THREE.Vector3(), w = new THREE.Vector3();
  // stejné ustoupení zakryté kůže jako v shaderu (skinMaterial)
  const under = (i: number) => v.fromBufferAttribute(p, i).addScaledVector(w.fromBufferAttribute(n, i), ((meta.getY(i) | meta.getZ(i) << 8) & covered) !== 0 ? -0.009 : 0);
  let left = 0;
  for (let round = 0; round < 8; round++) {
    const up = new Map<number[], THREE.Vector3>(); left = 0;
    cloth.geometry.boundingSphere = null;
    for (let t = 0; t < idx.length; t += 3) {
      const f = [idx[t], idx[t + 1], idx[t + 2]]; if (!f.every((i) => arm(p, i))) continue;
      for (let a = 0; a <= 8; a++) for (let b = 0; b <= 8 - a; b++) {
        at.set(0, 0, 0); out.set(0, 0, 0);
        f.forEach((i, c) => { const k = [a, b, 8 - a - b][c] / 8; at.addScaledVector(under(i), k); out.addScaledVector(w.fromBufferAttribute(n, i), k); });
        out.normalize(); ray.set(at.clone().addScaledVector(out, -0.012), out); ray.far = 0.012 + SLEEVE_GAP;
        const h = ray.intersectObject(cloth)[0]; if (!h || h.face!.normal.dot(out) < 0.3) continue;
        left++;
        const by = 0.012 + SLEEVE_GAP - h.distance + 0.0005;
        for (const i of [h.face!.a, h.face!.b, h.face!.c]) { const l = groups.get(i)!; if (!up.has(l) || up.get(l)!.length() < by) up.set(l, out.clone().multiplyScalar(by)); }
      }
    }
    if (!left) break;
    for (const [l, by] of up) for (const i of l) q.setXYZ(i, q.getX(i) + by.x, q.getY(i) + by.y, q.getZ(i) + by.z);
  }
  return left;
}

/** GLB jako tools/people-ultra/glb.py: kvantizované atributy, řídké výrazy */
class Glb {
  private bin: Buffer[] = []; private size = 0;
  private readonly views: object[] = []; private readonly acc: object[] = []; private readonly meshes: object[] = []; private readonly nodes: object[] = [];
  private view(a: ArrayBufferView, target?: number, byteStride?: number): number {
    const b = Buffer.from(a.buffer, a.byteOffset, a.byteLength), pad = (4 - (b.length % 4)) % 4;
    this.views.push({ buffer: 0, byteOffset: this.size, byteLength: b.length, ...(target && { target }), ...(byteStride && { byteStride }) });
    this.bin.push(b, Buffer.alloc(pad)); this.size += b.length + pad;
    return this.views.length - 1;
  }
  private put(a: ArrayBufferView, componentType: number, type: string, count: number, o: { normalized?: boolean; stride?: number; min?: number[]; max?: number[]; target?: number } = {}): number {
    const { stride, target = 34962, ...rest } = o;
    this.acc.push({ bufferView: this.view(a, target, stride), componentType, count, type, ...rest });
    return this.acc.length - 1;
  }
  mesh(name: string, g: THREE.BufferGeometry, index: number[]): void {
    // jen použité vrcholy, v pořadí prvního použití
    const to = new Map<number, number>(), from: number[] = [], idx = index.map((v) => { let k = to.get(v); if (k === undefined) { to.set(v, k = from.length); from.push(v); } return k; }), n = from.length;
    const p = attr(g, 'position')!, box = new THREE.Box3(), v = new THREE.Vector3();
    for (const i of from) box.expandByPoint(v.fromBufferAttribute(p, i));
    const c = box.getCenter(new THREE.Vector3()), s = box.getSize(v), h = Math.max(s.x, s.y, s.z) / 2, mid = c.toArray();
    const pos = new Int16Array(n * 4), nor = new Int8Array(n * 4), uv = new Uint16Array(n * 2), joint = new Uint8Array(n * 4), weight = new Uint8Array(n * 4), meta = new Uint8Array(n * 4), min = [32767, 32767, 32767], max = [-32767, -32767, -32767];
    from.forEach((i, k) => {
      for (let q = 0; q < 3; q++) {
        const w = Math.round((p.getComponent(i, q) - mid[q]) / h * 32767); pos[k * 4 + q] = w; min[q] = Math.min(min[q], w); max[q] = Math.max(max[q], w);
        nor[k * 4 + q] = Math.round(THREE.MathUtils.clamp(attr(g, 'normal')!.getComponent(i, q), -1, 1) * 127);
      }
      for (let q = 0; q < 2; q++) uv[k * 2 + q] = Math.round(THREE.MathUtils.clamp(attr(g, 'uv')!.getComponent(i, q), 0, 1) * 65535);
      const w = [0, 1, 2, 3].map((q) => Math.round(attr(g, 'skinWeight')!.getComponent(i, q) * 255)); w[w.indexOf(Math.max(...w))] += 255 - w.reduce((a, b) => a + b);
      for (let q = 0; q < 4; q++) { joint[k * 4 + q] = attr(g, 'skinIndex')!.getComponent(i, q); weight[k * 4 + q] = w[q]; meta[k * 4 + q] = attr(g, 'aMeta')!.getComponent(i, q); }
    });
    const attributes = { POSITION: this.put(pos, 5122, 'VEC3', n, { normalized: true, stride: 8, min, max }), NORMAL: this.put(nor, 5120, 'VEC3', n, { normalized: true, stride: 4 }), JOINTS_0: this.put(joint, 5121, 'VEC4', n),
      WEIGHTS_0: this.put(weight, 5121, 'VEC4', n, { normalized: true }), TEXCOORD_0: this.put(uv, 5123, 'VEC2', n, { normalized: true }), _META: this.put(meta, 5121, 'VEC4', n, { normalized: true }) };
    const indices = this.put(Uint16Array.from(idx), 5123, 'SCALAR', idx.length, { target: 34963 });
    const targets = (g.morphAttributes.position ?? []).map((m) => {
      const hit: number[] = [], val: number[] = [], lo = [0, 0, 0], hi = [0, 0, 0];
      from.forEach((i, k) => {
        const d = [0, 1, 2].map((q) => Math.round((m as Attr).getComponent(i, q) / h * 32767));
        if (d.some(Boolean)) { hit.push(k); val.push(...d); d.forEach((w, q) => { lo[q] = Math.min(lo[q], w); hi[q] = Math.max(hi[q], w); }); }
      });
      // prázdný řídký atribut není platný
      if (!hit.length) { hit.push(0); val.push(0, 0, 0); }
      this.acc.push({ componentType: 5122, normalized: true, count: n, type: 'VEC3', min: lo, max: hi, sparse: { count: hit.length, indices: { bufferView: this.view(Uint16Array.from(hit)), componentType: 5123 }, values: { bufferView: this.view(Int16Array.from(val)) } } });
      return { POSITION: this.acc.length - 1 };
    });
    this.meshes.push({ name, primitives: [{ attributes, indices, ...(targets.length && { targets }) }] });
    this.nodes.push({ name, mesh: this.meshes.length - 1, translation: mid, scale: [h, h, h] });
  }
  save(path: string, extras: object): void {
    const json = Buffer.from(JSON.stringify({ asset: { version: '2.0', generator: 'tools/people-light', copyright: 'CC0 1.0 (MakeHuman)', extras }, extensionsUsed: ['KHR_mesh_quantization'], extensionsRequired: ['KHR_mesh_quantization'],
      scene: 0, scenes: [{ nodes: this.nodes.map((_, i) => i) }], nodes: this.nodes, meshes: this.meshes, accessors: this.acc, bufferViews: this.views, buffers: [{ byteLength: this.size }] }));
    const js = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, 32)]), head = Buffer.alloc(20), mid = Buffer.alloc(8);
    head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(28 + js.length + this.size, 8); head.writeUInt32LE(js.length, 12); head.writeUInt32LE(0x4e4f534a, 16);
    mid.writeUInt32LE(this.size, 0); mid.writeUInt32LE(0x004e4942, 4);
    writeFileSync(path, Buffer.concat([head, js, mid, ...this.bin]));
  }
}

/** textury na polovinu; obočí a řasy zůstávají, jsou malé a z poloviny by se rozpadly */
async function textures(bodies: readonly string[]): Promise<void> {
  const sharp = createRequire(`${process.env.SHARP_DIR ?? `${process.env.HOME}/.cache/postavy-ultra/nastroje`}/node_modules/`)('sharp') as (path: string) => { metadata(): Promise<{ width: number }>; resize(w: number): { webp(o: object): { toFile(path: string): Promise<unknown> } } };
  const f = bodies.some((b) => /woman|girl/.test(b)), m = bodies.some((b) => !/woman|girl/.test(b));
  for (const file of readdirSync(FROM).filter((n) => /^(skin-[mf]|eye|brows-[mf]|lashes|hair-\w+|(tee|jeans)(-f)?-[dn]|shoes-[dn]|skirt-[dn])\.webp$/.test(n))) {
    if (/^skin-m|^brows-m|^(tee|jeans)-[dn]/.test(file) && !m || /-f(-[dn])?\.webp$/.test(file) && !f) continue;
    if (/^(brows|lashes|eye)/.test(file)) { copyFileSync(`${FROM}/${file}`, `${TO}/${file}`); continue; }
    const image = sharp(`${FROM}/${file}`), { width } = await image.metadata();
    await image.resize(width / 2).webp({ quality: 80, alphaQuality: 85, effort: 6 }).toFile(`${TO}/${file}`);
  }
}

await MeshoptSimplifier.ready;
const bodies = process.argv.slice(2).filter((a) => existsSync(`${FROM}/${a}.glb`)), list = bodies.length ? bodies : BODIES;
mkdirSync(TO, { recursive: true });
for (const id of list) {
  const gltf = await new GLTFLoader().parseAsync(new Uint8Array(readFileSync(`${FROM}/${id}.glb`)).buffer, ''), body = bodyOf(gltf), light: UltraBodyData = { ...body, parts: new Map() }, out = new Glb(), row: string[] = [];
  markShade(body.parts.get('skin')!.geometry, body.parts.get('skin')!.index, body.bones[ultraBone('L_EYE')]);
  for (const [name, part] of body.parts) {
    if (!(name in TARGET)) continue;
    const index = simplify(name, part, body, MOST[id] ?? Infinity);
    light.parts.set(name, { ...part, index: /^hair-(long|bob)$/.test(name) ? loose(part.geometry, index) : index });
  }
  const tight = clearSleeve(light);
  if (tight) console.log(id, 'rukáv: těsná místa', tight);
  for (const [name, part] of light.parts) {
    const bare = name.startsWith('hair-') ? lift(id, name, body, light) : 0;
    out.mesh(name, part.geometry, Array.from(part.index));
    row.push(`${name} ${body.parts.get(name)!.index.length / 3}→${part.index.length / 3}${bare ? ` (holá místa ${bare})` : ''}`);
  }
  out.save(`${TO}/${id}.glb`, { ...(gltf.asset.extras as object), light: true });
  console.log(id, Math.round(statSync(`${TO}/${id}.glb`).size / 1024), 'kB:', row.join(', '));
}
await textures(list);
