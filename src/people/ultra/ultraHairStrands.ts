// Volné vlásky a prameny dlouhých vlasů Ultra: pár tenkých stužek v síti účesu (bez dalšího draw callu), aby obrys nebyl
// hladký jako přilba. Vlásky vyrůstají z povrchu účesu, prameny padají od spánků před uši. Stejné tělo = stejné prameny.
import * as THREE from 'three';
import { mulberry32 } from '../../core/util';
import { BONE } from '../../player/avatarPose';
import type { HeadFit } from './ultraGear';
import { atOnce } from './ultraPace';

interface Strand { /** natočení stužky kolem vlastní osy */ roll: number; at: (k: number) => THREE.Vector3; out: THREE.Vector3; width: number; /** jak velkou část šířky stužky vlásek vyplní */ fill: number }
const FULL = { hairs: 60, steps: 7 }, LIGHT = { hairs: 14, steps: 4 }, PULLED = { hairs: 30, steps: 7 };
/** `aEdge` vlasů uvnitř účesu; hodnotu 255 mají jen stužky */
export const INNER_HAIR = 200;

/** o kolik (m) se zvlní spodní okraj účesu v úhlu `az` kolem hlavy */
const endWave = (az: number): number => 0.007 * Math.sin(az * 19 + 0.6) + 0.006 * Math.sin(az * 47);
/** Kde má účes zvlněný spodní okraj: střed hlavy a výška, pod kterou vlna platí (m); v `userData.ends`. */
export interface HairEnds { z: number; below: number }
/** Posun, kterým `withStrands` zvlnil vrchol na okraji účesu; jinde 0. Kdo potřebuje rovný okraj, odečte ho. */
export function endShift(hair: THREE.BufferGeometry, i: number): number {
  const ends = hair.userData.ends as HairEnds | undefined, p = hair.getAttribute('position');
  if (!ends || hair.getAttribute('aEdge').getX(i) > 0) return 0;
  const wave = endWave(Math.atan2(p.getX(i), p.getZ(i) - ends.z));
  return p.getY(i) - wave < ends.below ? wave : 0;
}

/** jak hluboko pod vrcholem účesu (m) ještě platí `CROWN_GAP`; do `free` se mez uvolní na odstup běžných vlásků po stranách */
const CROWN = { deep: 0.035, free: 0.08 }, CROWN_GAP = 0.002, SIDE_GAP = 0.012, /** dál od bodu (m) trojúhelník účesu nezačíná */ REACH = 0.05;
/** Odstává vlásek u temene od účesu víc, než je dovoleno? Odstup se měří na trojúhelnících sítě paprskem ze středu hlavy. */
function overHair(pos: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, index: ArrayLike<number>, head: THREE.Vector3): (s: Strand) => boolean {
  let top = -Infinity;
  for (let i = 0; i < index.length; i++) top = Math.max(top, pos.getY(index[i]));
  const near: THREE.Vector3[] = [], ray = new THREE.Ray(head), hit = new THREE.Vector3();
  for (let i = 0; i < index.length; i += 3) if ([0, 1, 2].some((c) => pos.getY(index[i + c]) > top - CROWN.free - REACH)) for (let c = 0; c < 3; c++) near.push(new THREE.Vector3().fromBufferAttribute(pos, index[i + c]));
  return (s) => {
    const points = [0.2, 0.4, 0.6, 0.8, 1].map(s.at), deep = top - Math.max(...points.map((p) => p.y));
    if (deep > CROWN.free) return false;
    const limit = THREE.MathUtils.lerp(CROWN_GAP, SIDE_GAP, THREE.MathUtils.smoothstep(deep, CROWN.deep, CROWN.free));
    return points.some((at) => {
      const far = at.distanceTo(head); ray.direction.subVectors(at, head).divideScalar(far);
      let hair = 0;
      for (let i = 0; i < near.length; i += 3) if (near[i].distanceToSquared(at) < REACH * REACH && ray.intersectTriangle(near[i], near[i + 1], near[i + 2], false, hit)) hair = Math.max(hair, hit.distanceTo(head));
      return hair > 0 && far - hair > limit;
    });
  };
}

/** účes doplněný o stužky; `edge` = okraj účesu (0) až plné vlasy (255) z `hairEdge` */
export const withStrands = (...a: Parameters<typeof strandSteps>): THREE.BufferGeometry => atOnce(strandSteps(...a));
/** po částech: na stavbu jednoho účesu je toho moc na jeden snímek */
export function* strandSteps(src: THREE.BufferGeometry, edge: Uint8Array, fit: HeadFit, bob: boolean, light = false, /** vlasy stažené dozadu: bez vln a jen pár vlásků */ pulled = false): Generator<void, THREE.BufferGeometry> {
  const { hairs, steps: STEPS } = light ? LIGHT : pulled ? PULLED : FULL;
  const pos = src.getAttribute('position'), nor = src.getAttribute('normal'), index = src.getIndex()!.array, r = mulberry32(bob ? 77 : 41);
  const list: Strand[] = [], v = new THREE.Vector3(), n = new THREE.Vector3(), down = new THREE.Vector3(), u = fit.eyeX;
  const cap = pulled ? src.getAttribute('aCap') : undefined, used = Array.from(new Set(index)).filter((i) => !cap || cap.getX(i) > 0.5), head = new THREE.Vector3(0, fit.eye + 0.02, fit.z);
  // síť účesu sahá průhledně i přes čelo: vlasy jsou až nad hranicí čela a od spánků dozadu (stejně jako v hairCover)
  const onHair = (p: THREE.Vector3) => p.y > fit.eye + 0.095 || p.z < fit.eyeZ - 0.05;
  // vlásky odstávající od povrchu nad ušima a na temeni
  for (let tries = 0; list.length < hairs && tries < 4000; tries++) {
    if (pulled && tries % 512 === 0) yield;
    const i = used[Math.floor(r() * used.length)];
    if (pulled && (edge[i] > INNER_HAIR * 0.6 || pos.getY(i) < fit.eye + 1.8 * u)) continue; // chloupky u vlasové hranice, na hladkém temeni by vypadaly jako škrábance
    v.fromBufferAttribute(pos, i); n.subVectors(v, head).normalize();
    if (v.y < fit.eye - 0.05 || (v.z > fit.eyeZ - 0.02 && v.y < fit.eye + 0.05) || n.dot(down.fromBufferAttribute(nor, i)) < 0.3) continue;
    if (pulled) down.set((r() - 0.5) * 0.8, 0.5, -1); else down.set(r() - 0.5, -1.1, (r() - 0.65) * 1.2); down.addScaledVector(n, -down.dot(n));
    if (down.lengthSq() < 0.02) continue;
    down.normalize();
    const from = v.clone(), dir = down.clone(), out = n.clone(), len = (0.03 + 0.045 * r()) * (pulled ? 0.6 : 1), lift = (0.001 + 0.006 * r() ** 2) * (pulled ? 0.2 : 1), round = len * len * (pulled ? 9 : 5);
    const hair: Strand = { roll: (r() - 0.5) * 0.9, at: (k) => from.clone().addScaledVector(dir, len * k).addScaledVector(out, lift * Math.sin(Math.PI * Math.min(1, k * 0.8)) - round * k * k), out, width: 0.005, fill: 0.14 + 0.1 * r() };
    if (pulled || onHair(v) && onHair(hair.at(0.55)) && onHair(hair.at(1))) list.push(hair); // žádný nesmí sjet z účesu na čelo
  }
  yield;
  // na temeni by z vlásku s mizejícími konci zbyl oblouk vznášející se nad hlavou; vynechává se až tady, ať ostatní zůstanou, kde byly
  if (!pulled) { const above = overHair(pos, index, head); for (let q = list.length - 1; q >= 0; q--) if (above(list[q])) list.splice(q, 1); }
  yield;
  // prameny u spánků: od vlasové hranice před ucho; čelem ani přes tvář nevedou, vypadaly by tam jako škrábance
  const angle = (i: number) => Math.atan2(Math.abs(pos.getX(i)), pos.getZ(i) - fit.z);
  const front = used.filter((i) => edge[i] === 0 && pos.getY(i) > fit.eye + 0.01 && angle(i) > 0.85 && angle(i) < 1.25);
  for (let q = 0; q < (pulled ? 0 : bob ? 8 : 10) && front.length; q++) {
    const i = front[Math.floor(r() * front.length)], a = v.fromBufferAttribute(pos, i).clone(), side = a.x < 0 ? -1 : 1, thin = q % 4 !== 0;
    const az0 = Math.atan2(Math.abs(a.x), a.z - fit.z), az1 = Math.max(az0, 1.05) + 0.2 * r(), low = fit.eye - u * (0.6 + 2 * r()), gap = 0.003 + 0.004 * r(), r0 = Math.hypot(a.x / fit.rx, (a.z - fit.z) / fit.rz);
    const strand: Strand = {
      roll: (r() - 0.5) * 0.9, at: (k) => {
        const az = az0 + (az1 - az0) * k ** 0.75, y = a.y + (low - a.y) * k ** 1.25, w = r0 + (1 + gap / fit.rx - r0) * Math.min(1, k * 3) - 0.05 * k * k;
        return new THREE.Vector3(side * Math.sin(az) * fit.rx * w, y, fit.z + Math.cos(az) * fit.rz * w + 0.004 * Math.sin(k * Math.PI));
      },
      out: new THREE.Vector3(side * Math.sin(0.9), 0.1, Math.cos(0.9)), width: thin ? 0.005 : 0.008, fill: thin ? 0.22 + 0.15 * r() : 0.55 + 0.3 * r(),
    };
    // pramen, který by vedl přes čelo nebo tvář, se vynechá
    if ([0, 0.3, 0.55, 0.8, 1].every((k) => onHair(strand.at(k)))) list.push(strand);
  }
  yield;
  const per = (STEPS + 1) * 2, base = pos.count, count = base + list.length * per, g = new THREE.BufferGeometry();
  const grown = new Map<string, THREE.BufferAttribute>();
  for (const [k, a] of Object.entries(src.attributes)) {
    const b = a as THREE.BufferAttribute, C = b.array.constructor as new (length: number) => THREE.TypedArray, d = new C(count * b.itemSize), at = new THREE.BufferAttribute(d, b.itemSize, b.normalized);
    if ((b as unknown as { isInterleavedBufferAttribute?: boolean }).isInterleavedBufferAttribute) for (let i = 0; i < base; i++) for (let c = 0; c < b.itemSize; c++) at.setComponent(i, c, b.getComponent(i, c));
    else d.set(b.array);
    g.setAttribute(k, at); grown.set(k, at);
  }
  // prameny nejsou stejně dlouhé ani hladce uhlazené: pod temenem se vlní a spodní okraj je nerovný
  for (let i = 0; i < base && !pulled; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i) - fit.z, az = Math.atan2(x, z), deep = THREE.MathUtils.smoothstep(fit.top - y, 0.03, 0.2), d = Math.hypot(x, z) || 1;
    const wave = 0.0028 * Math.sin(az * 11 + 9 * y) + 0.0024 * Math.sin(az * 27 + 1.7 + 14 * y), end = edge[i] === 0 && y < fit.eye - 0.05 ? endWave(az) : 0;
    grown.get('position')!.setXYZ(i, x + (x / d) * wave * deep, y + end, z + fit.z + (z / d) * wave * deep);
  }
  const edges = new Uint8Array(count).fill(255); for (let i = 0; i < base; i++) edges[i] = Math.min(edge[i], INNER_HAIR);
  const bone = grown.get('skinIndex')!, weight = grown.get('skinWeight')!, meta = grown.get('aMeta'), p = grown.get('position')!, normal = grown.get('normal')!, coord = grown.get('uv')!;
  const idx = Array.from(index), one = new THREE.Vector3(), next = new THREE.Vector3(), across = new THREE.Vector3(), part = used[0];
  for (const [q, s] of list.entries()) {
    if (pulled && q % 16 === 0) yield;
    for (let k = 0; k <= STEPS; k++) {
      const t = k / STEPS, w = s.width * Math.sin(Math.PI * (0.12 + 0.86 * t)) ** 0.5;
      one.copy(s.at(t)); next.copy(s.at(Math.min(1, t + 0.05))).sub(s.at(Math.max(0, t - 0.05)));
      across.crossVectors(next, s.out).normalize().applyAxisAngle(next.normalize(), s.roll);
      for (let e = 0; e < 2; e++) {
        const j = base + q * per + k * 2 + e, m = e ? 1 : -1;
        p.setXYZ(j, one.x + across.x * w * m * 0.5, one.y + across.y * w * m * 0.5, one.z + across.z * w * m * 0.5);
        normal.setXYZ(j, s.out.x, s.out.y, s.out.z);
        coord.setXY(j, e, s.fill);
        bone.setXYZW(j, BONE.HEAD, 0, 0, 0); weight.setXYZW(j, 1, 0, 0, 0);
        if (meta) { meta.setXYZW(j, meta.getX(part), 0, 0, meta.getW(part)); }
      }
      if (k < STEPS) { const o = base + q * per + k * 2; idx.push(o, o + 1, o + 2, o + 2, o + 1, o + 3); }
    }
  }
  g.setAttribute('aEdge', new THREE.BufferAttribute(edges, 1, true));
  g.setIndex(idx);
  if (!pulled && !light) g.userData.ends = { z: fit.z, below: fit.eye - 0.05 } satisfies HairEnds;
  return g;
}
