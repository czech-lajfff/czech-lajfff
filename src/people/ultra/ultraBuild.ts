// Stavba těla −1 (štíhlá) až 1 (silná): z dat těla se spočítá jeho varianta a všechno ostatní (oděvy, límec, taška, sandály)
// se skládá z ní, takže se přizpůsobí samo. Kůže i oděv se posouvají stejným plynulým zobrazením polohy, které zachovává
// pořadí bodů od osy těla: co bylo pod látkou, pod ní zůstane. Výšky, hlava, dlaně, chodidla a kostra se nemění.
import * as THREE from 'three';
import { BONE } from '../../player/avatarPose';
import { ULTRA_BONES } from './ultraRig';
import type { UltraBodyData, UltraPart } from './ultraAssets';

const LEVELS = 10;
/** o kolik tělo zesílí: do šířky, do hloubky (podíly) a dopředu (m); štíhlá stavba je mírnější, břicho nemá */
type Girth = readonly [wide: number, deep: number, front: number];
const NONE: Girth = [0, 0, 0];
interface Heights { ankle: number; knee: number; hip: number; waist: number; chest: number; shoulder: number; neck: number }
const heightsOf = (b: number[][]): Heights => ({ ankle: b[BONE.L_FOOT][1], knee: b[BONE.L_SHIN][1], hip: b[BONE.L_THIGH][1], waist: b[BONE.SPINE][1], chest: b[BONE.CHEST][1], shoulder: b[BONE.L_UPPER_ARM][1], neck: b[BONE.HEAD][1] });

function profile(h: Heights, female: boolean, k: number): [number, Girth][] {
  const mix = (a: number, b: number, t: number) => a + (b - a) * t;
  if (k < 0) return [
    [h.ankle, NONE], [mix(h.ankle, h.knee, 0.6), [0.05, 0.08, 0]], [h.knee, [0.03, 0.05, 0]], [mix(h.knee, h.hip, 0.75), [0.08, 0.11, 0]],
    [h.hip, [0.08, 0.1, 0]], [h.waist, [0.1, 0.11, 0.004]], [mix(h.waist, h.chest, 0.5), [0.1, 0.1, 0.004]], [h.chest, [0.07, 0.08, 0]],
    [h.shoulder, [0.035, 0.05, 0]], [h.neck, [0.05, 0.05, 0]], [h.neck + 0.045, NONE],
  ];
  const belly = female ? 0.65 : 1;
  return [
    [h.ankle, NONE], [mix(h.ankle, h.knee, 0.6), [0.1, 0.18, 0]], [h.knee, [0.09, 0.14, 0]], [mix(h.knee, h.hip, 0.75), [0.2, 0.25, 0]],
    [h.hip, [female ? 0.2 : 0.18, 0.2, 0.008 * belly]], [h.waist, [0.2, 0.17, 0.034 * belly]], [mix(h.waist, h.chest, 0.5), [0.21, 0.17, 0.038 * belly]],
    [h.chest, [0.13, 0.13, 0.012 * belly]], [h.shoulder, [0.06, 0.08, 0]], [mix(h.shoulder, h.neck, 0.6), [0.16, 0.13, 0]], [h.neck, [0.13, 0.1, 0]], [h.neck + 0.045, NONE],
  ];
}
const smooth = (t: number): number => t * t * (3 - 2 * t);
const ARMS = new Set(ULTRA_BONES.flatMap((n, i) => (/^[LR]_(UPPER_ARM|FOREARM|SHOULDER_HALF|ELBOW_HALF|HAND|FINGER|THUMB)/.test(n) ? [i] : [])));

/** zobrazení bodu klidové pózy; `arm` = podíl vrcholu, který drží paže */
export function buildMap(bones: number[][], female: boolean, build: number): (p: THREE.Vector3, arm: number) => THREE.Vector3 {
  const h = heightsOf(bones), all = profile(h, female, build), s = [bones[BONE.L_UPPER_ARM], bones[BONE.L_FOREARM], bones[ULTRA_BONES.indexOf('L_HAND')]];
  const girth: [number, number, number] = [0, 0, 0];
  const at = (y: number) => {
    let i = 0;
    while (i < all.length && all[i][0] < y) i++;
    const a = all[Math.max(0, i - 1)], b = all[Math.min(all.length - 1, i)], t = b[0] > a[0] ? smooth(Math.min(1, Math.max(0, (y - a[0]) / (b[0] - a[0])))) : 0;
    for (let c = 0; c < 3; c++) girth[c] = (a[1][c] + (b[1][c] - a[1][c]) * t) * build;
  };
  /** osa paže, její zesílení a odsazení od těla podle výšky: rameno → loket → zápěstí */
  const armAt = (y: number): [x: number, thick: number, out: number] => {
    const upper = y > s[1][1], [a, b] = upper ? [s[0], s[1]] : [s[1], s[2]], t = Math.min(1, Math.max(0, (a[1] - y) / (a[1] - b[1]))), e = smooth(t);
    const thick = upper ? 0.06 + (0.17 - 0.06) * smooth(Math.min(1, t * 2.5)) - 0.04 * e : 0.13 * (1 - e), out = upper ? 0.01 + 0.018 * e : 0.028 - 0.028 * e;
    return [a[0] + (b[0] - a[0]) * t, thick * build, out * build];
  };
  return (p, arm) => {
    at(p.y);
    const side = p.x < 0 ? -1 : 1, x = Math.abs(p.x);
    // dopředu se posouvá jen přední polovina těla, záda zůstávají rovná
    const front = girth[2] * smooth(Math.min(1, Math.max(0, p.z / 0.12 + 0.35)));
    let nx = x * (1 + girth[0]), nz = p.z * (1 + girth[1]) + front;
    // nad ramenem vliv paže mizí: i vrcholy pod bradou z ní mají zlomek váhy a hlava se měnit nesmí
    arm *= 1 - smooth(Math.min(1, Math.max(0, (p.y - h.shoulder) / (h.neck + 0.045 - h.shoulder))));
    if (arm > 0) {
      const [ax, thick, out] = armAt(p.y);
      nx += (ax + (x - ax) * (1 + thick) + out - nx) * arm;
      nz += (p.z * (1 + thick) - nz) * arm;
    }
    return p.set(nx * side, p.y, nz);
  };
}

function reshape(part: UltraPart, map: ReturnType<typeof buildMap>): UltraPart {
  const src = part.geometry, g = new THREE.BufferGeometry(), pos = src.getAttribute('position'), nor = src.getAttribute('normal'), bone = src.getAttribute('skinIndex'), weight = src.getAttribute('skinWeight');
  for (const [k, a] of Object.entries(src.attributes)) g.setAttribute(k, a);
  const p = new Float32Array(pos.count * 3), n = new Float32Array(pos.count * 3), at = new THREE.Vector3(), q = new THREE.Vector3(), normal = new THREE.Vector3(), u = new THREE.Vector3(), v = new THREE.Vector3(), E = 1e-3;
  for (let i = 0; i < pos.count; i++) {
    let arm = 0;
    for (let c = 0; c < 4; c++) if (ARMS.has(bone.getComponent(i, c))) arm += weight.getComponent(i, c);
    at.fromBufferAttribute(pos, i); normal.fromBufferAttribute(nor, i).normalize();
    map(q.copy(at), arm).toArray(p, i * 3);
    // normála zdeformované plochy z posunu dvou tečen
    u.set(Math.abs(normal.y) < 0.9 ? 0 : 1, Math.abs(normal.y) < 0.9 ? 1 : 0, 0).cross(normal).normalize(); v.crossVectors(normal, u);
    const dot = (d: THREE.Vector3) => map(d.multiplyScalar(E).add(at), arm).sub(q);
    dot(u).cross(dot(v)).normalize().toArray(n, i * 3);
  }
  g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.BufferAttribute(n, 3));
  g.morphAttributes = src.morphAttributes; g.morphTargetsRelative = src.morphTargetsRelative;
  g.setIndex(src.getIndex()); g.userData.shared = true;
  return { geometry: g, index: part.index };
}

/** Díly odvozené z jiných dílů těla: z předlohy se nepřebírají, každá stavba je má ze své košile. */
const DERIVED = new Set(['hoodie']);
/** díly se počítají, až když je postava potřebuje */
class ShapedParts extends Map<string, UltraPart> {
  constructor(private readonly source: Map<string, UltraPart>, private readonly map: ReturnType<typeof buildMap>) { super(); }
  override get(name: string): UltraPart | undefined {
    let part = super.get(name);
    const src = part || DERIVED.has(name) ? undefined : this.source.get(name);
    if (src) this.set(name, part = reshape(src, this.map));
    return part;
  }
  override has(name: string): boolean { return super.has(name) || (!DERIVED.has(name) && this.source.has(name)); }
}

/** Mezipaměti geometrií podle těla; klíč začíná jeho id. Tažení posuvníkem v editoru by v nich jinak nechalo každou vyzkoušenou stavbu. */
export const bodyCaches: Map<string, unknown>[] = [];
/** geometrie odvozená z jiné (oděv zasunutý pod šálu, vzdálené vlasy) se uvolní spolu s ní */
export const disposeWith = (source: THREE.BufferGeometry, derived: THREE.BufferGeometry): void => source.addEventListener('dispose', () => derived.dispose());
/** uvolní geometrii, materiál nebo sadu dílů */
function free(x: unknown): void {
  if (!x || typeof x !== 'object' || ArrayBuffer.isView(x)) return;
  if ('dispose' in x) (x as THREE.BufferGeometry).dispose(); else for (const v of Object.values(x)) free(v);
}

/** kolik nepoužívaných staveb zůstává po ruce (krok zpět v editoru, převlečení) */
const SPARE = 2;
interface Shaped { body: UltraBodyData; users: number }
const shaped = new Map<string, Shaped>();
/** `id` = klíč pro mezipaměti; `release` zavolá postava, až tělo ani jeho díly nebude kreslit ani připravovat */
export interface BodyLease { id: string; body: UltraBodyData; release(): void }

/** Tělo dané stavby. Dokud ho někdo má, jeho geometrie zůstávají; z nepoužívaných se drží jen poslední dvě. */
export function shapedBody(id: string, data: UltraBodyData, build = 0): BodyLease {
  const level = Math.round(Math.min(1, Math.max(-1, build)) * LEVELS);
  if (!level) return { id, body: data, release() {} };
  const key = `${id}~${level}~`;
  let entry = shaped.get(key);
  if (!entry) entry = { body: { ...data, parts: new ShapedParts(data.parts, buildMap(data.bones, id.includes('woman') || id === 'girl', level / LEVELS)) }, users: 0 };
  // naposledy použitá je v pořadí poslední
  shaped.delete(key); shaped.set(key, entry);
  entry.users++;
  let held = true;
  return { id: key, body: entry.body, release() { if (held) { held = false; entry.users--; trim(); } } };
}

/** Obraz všech geometrií na grafické kartě se uvolní (`releaseUltraGpu`); data v JS zůstávají a three.js je při dalším kreslení nahraje znovu. */
export function releaseBuilds(keep: (key: string) => boolean): void {
  for (const cache of bodyCaches) for (const [key, v] of cache) if (!keep(key)) free(v);
  for (const [key, { body }] of shaped) if (!keep(key)) for (const part of body.parts.values()) part.geometry.dispose();
}

function trim(): void {
  const idle = [...shaped].filter(([, e]) => !e.users);
  for (const [key, { body }] of idle.slice(0, Math.max(0, idle.length - SPARE))) {
    shaped.delete(key);
    for (const cache of bodyCaches) for (const [k, v] of cache) if (k.startsWith(key)) { cache.delete(k); free(v); }
    for (const part of body.parts.values()) part.geometry.dispose();
  }
}
