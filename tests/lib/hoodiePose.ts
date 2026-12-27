// Mikina a to, co je pod ní, v póze postavy bez prohlížeče: krytí kalhot, kraťasů a sukně látkou mikiny.
import { BufferAttribute, type BufferGeometry, Group, Matrix4, SkinnedMesh, Triangle, Vector3 } from 'three';
import { BODIES } from '../../src/people/archetypes';
import { PART, STATE } from '../../src/people/rig';
import type { UltraBodyData } from '../../src/people/ultra/ultraAssets';
import { hoodiePart } from '../../src/people/ultra/ultraHoodie';
import { SKIRT_DRAPE, SKIRT_PANEL, SKIRT_TAUT } from '../../src/people/ultra/ultraMaterials';
import { pedPose, SEAT_HIP } from '../../src/people/ultra/ultraPedPose';
import { extendSkeleton } from '../../src/people/ultra/ultraRig';
import { skirtLegs, thighSide } from '../../src/people/ultra/UltraFigure';
import { BONE, newPose } from '../../src/player/avatarPose';
import { bodyDims, makeBones } from '../../src/player/avatarRig';
import { scalarGlsl } from './scalar-glsl';

const taut = scalarGlsl(SKIRT_TAUT) as (share: { x: number; y: number }, x: number, z: number, ahead: number, leg: number, thick: number) => void;
const drape = scalarGlsl(SKIRT_DRAPE) as (p: Vector3, side: number, hip: Vector3, along: Vector3, len: number, near: Vector3, far: Vector3, sits: number) => void;
const panel = scalarGlsl(SKIRT_PANEL) as (p: Vector3, hip: Vector3, along: Vector3, len: number, far: Vector3, hangs: number) => void;

/** natočení stehen (m), nebo póza chodce ze hry */
export type HoodiePose = { thighs: [number, number] } | { state: number; phase: number };
export const HOODIE_POSES: Record<string, HoodiePose> = {
  klid: { thighs: [0, 0] }, 'vsedě rovně': { thighs: [-1.5, -1.5] }, 'vsedě ve hře': { state: STATE.SIT, phase: 0 }, schod: { thighs: [-1, 0] },
  krok: { state: STATE.WALK, phase: 0 }, 'krok druhou nohou': { state: STATE.WALK, phase: Math.PI },
};
type Tri = Float32Array;

export function hoodieRig(id: string, body: UltraBodyData) {
  const index = BODIES.findIndex((b) => b.id === id), dims = bodyDims(index), k = dims.height / 1.78, bones = makeBones(dims), rig = extendSkeleton(bones, body.bones), root = new Group(), out = newPose();
  root.add(bones[BONE.PELVIS]);
  const hoodie = hoodiePart(body), low = hoodie.geometry.userData.hem as number, at = (b: number) => bones[b].getWorldPosition(new Vector3());
  const hip = body.bones[BONE.L_THIGH], legs = skirtLegs(body), side = thighSide(body);
  const place = (g: BufferGeometry, used: Iterable<number>, skirt: boolean): Float32Array => {
    const m = new SkinnedMesh(g), p = g.getAttribute('position'), to = new Float32Array(p.count * 3), v = new Vector3(), bound = g.getAttribute('skinWeight') as BufferAttribute, plain = bound.clone();
    m.bind(rig.skeleton, new Matrix4());
    const e = rig.skeleton.boneMatrices!, up = (b: number) => Math.abs(e[b * 16 + 5]), ahead = e[BONE.R_THIGH * 16 + 6] - e[BONE.L_THIGH * 16 + 6], sits = Math.min(1, Math.max(0, (0.7 - Math.max(up(BONE.L_THIGH), up(BONE.R_THIGH))) / 0.25));
    const seat = at(BONE.PELVIS).y - SEAT_HIP * dims.height + 0.014, near = new Vector3(...legs.near), far = new Vector3(...legs.far), share = { x: 0, y: 0 };
    for (const i of used) {
      v.fromBufferAttribute(p, i);
      const own = v.x < 0 ? -1 : 1, height = v.y;
      if (skirt) { taut(share, v.x, v.z, ahead * Math.max(0, hip[1] - v.y), Math.abs(hip[0]), legs.near[0]); const limb = plain.getX(i) + plain.getY(i); bound.setXY(i, share.x * limb, share.y * limb); }
      m.applyBoneTransform(i, v);
      if (skirt && sits > 0) {
        // totéž co LAP_HEM ve vertex shaderu
        const joint = at(own > 0 ? BONE.L_THIGH : BONE.R_THIGH), along = at(own > 0 ? BONE.L_SHIN : BONE.R_SHIN).sub(joint).normalize(), aside = new Vector3(along.z, 0, -along.x).normalize().multiplyScalar(own), from = v.clone().sub(joint);
        const ease = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
        const past = Math.max(0, from.dot(aside) - side) * sits * (1 - ease(hip[1], hip[1] + 0.05, height)) * ease(-0.02, 0.05, from.dot(along));
        v.addScaledVector(aside, -past); v.y -= past;
        drape(v, own, joint, along, legs.len, near, far, sits); panel(v, joint, along, legs.len, far, (g.getAttribute('aHang')?.getX(i) ?? 0) * sits);
        v.y += (Math.max(v.y, seat - 0.05 * (seat - v.y)) - v.y) * sits;
      }
      v.toArray(to, i * 3);
    }
    if (skirt) for (const i of used) bound.setXY(i, plain.getX(i), plain.getY(i));
    return to;
  };
  const cut = (g: BufferGeometry, index: ArrayLike<number>, skirt: boolean, keep: (i: number) => boolean) => {
    const near: number[] = [];
    for (let t = 0; t < index.length; t += 3) if (keep(index[t])) near.push(index[t], index[t + 1], index[t + 2]);
    const where = place(g, new Set(near), skirt), tris: Tri = new Float32Array(near.length * 3);
    near.forEach((i, n) => tris.set(where.subarray(i * 3, i * 3 + 3), n * 3));
    return { where, tris, index: near };
  };
  return {
    k, low, hoodie, dims, place,
    pose(p: HoodiePose): void {
      if ('state' in p) { pedPose(dims, index, { state: p.state, prev: p.state, blend: 1, phase: p.phase, amp: 1, hold: 0, cycle: 1.4, time: 0 }, out); bones.forEach((b, i) => b.rotation.set(out.rot[i * 3], out.rot[i * 3 + 1], out.rot[i * 3 + 2])); }
      else { for (const b of bones) b.rotation.set(0, 0, 0); bones[BONE.L_THIGH].rotation.set(p.thighs[0], p.thighs[0] < -1.2 ? 0.06 : 0, 0); bones[BONE.R_THIGH].rotation.set(p.thighs[1], p.thighs[1] < -1.2 ? -0.06 : 0, 0); }
      root.updateMatrixWorld(true); rig.skeleton.update();
    },
    /**
     * Vrcholy oděvu `name` v pásu 12–120 mm nad lemem: paprsek podle normály ven má narazit na mikinu, nebo na týž oděv (záhyb).
     * Kde mine, rozhodne nejbližší místo mikiny: musí být do 3 cm a na vnější straně. `bare` = ostatní, `deep` = jak hluboko
     * pod povrchem mikina je (m; 9 = v okolí žádná není).
     */
    cover(name: string): { checked: number; bare: { x: number; up: number; z: number; deep: number }[] } | null {
      const part = body.parts.get(name);
      if (!part) return null;
      const g = part.geometry, p = g.getAttribute('position'), meta = hoodie.geometry.getAttribute('aMeta'), hp = hoodie.geometry.getAttribute('position');
      const over = cut(hoodie.geometry, hoodie.index, false, (i) => Math.round(meta.getX(i)) !== PART.SLEEVE && hp.getY(i) < low + 0.2 * k), under = cut(g, part.index, name === 'skirt', (i) => p.getY(i) > low - 0.2 * k);
      const normals = new Map<string, Vector3>(), key = (i: number) => `${Math.round(p.getX(i) * 1e4)},${Math.round(p.getY(i) * 1e4)},${Math.round(p.getZ(i) * 1e4)}`, a = new Vector3(), b = new Vector3(), c = new Vector3();
      for (let t = 0; t < under.index.length; t += 3) {
        const [i, j, l] = under.index.slice(t, t + 3); a.fromArray(under.where, i * 3); b.fromArray(under.where, j * 3).sub(a); c.fromArray(under.where, l * 3).sub(a); b.cross(c);
        for (const v of [i, j, l]) { const n = normals.get(key(v)) ?? new Vector3(); normals.set(key(v), n.add(b)); }
      }
      const bare: { x: number; up: number; z: number; deep: number }[] = [], seen = new Set<string>();
      for (const i of new Set(under.index)) {
        const y = p.getY(i) - low;
        if (y < 0.012 * k || y > 0.12 * k || seen.has(key(i))) continue;
        seen.add(key(i));
        const n = normals.get(key(i))!.normalize(), o = a.fromArray(under.where, i * 3);
        if (ray(over.tris, o, n, 1e-5, 0.15) < 9 || ray(under.tris, o, n, 1e-3, 0.15) < 9) continue;
        const near = nearest(over.tris, o, 0.03), deep = near ? -c.copy(near).sub(o).dot(n) : 9;
        if (deep > 0) bare.push({ x: p.getX(i), up: y, z: p.getZ(i), deep });
      }
      return { checked: seen.size, bare };
    },
    /**
     * Léga od lemu 28 cm vzhůru po 4 mm: co je v klidu zepředu navrchu, musí navrchu zůstat i v póze. `over` = místa, kde do 1 cm
     * nad ním leží jiná vrstva, `high` = nejvíc o kolik (m).
     */
    placket(): { checked: number; over: number; high: number } {
      const g = hoodie.geometry, p = g.getAttribute('position'), meta = g.getAttribute('aMeta'), near: number[] = [];
      for (let t = 0; t < hoodie.index.length; t += 3) { const i = hoodie.index[t]; if (meta.getW(i) === 0 && p.getZ(i) > 0 && Math.abs(p.getX(i)) < 0.1 * k && p.getY(i) < low + 0.33 * k) near.push(i, hoodie.index[t + 1], hoodie.index[t + 2]); }
      const where = place(g, new Set(near), false), tris: Tri = new Float32Array(near.length * 3), tri = new Triangle(), w = new Vector3(), q = new Vector3(), n = new Vector3();
      near.forEach((i, j) => tris.set(where.subarray(i * 3, i * 3 + 3), j * 3));
      let checked = 0, over = 0, high = 0;
      const box = Array.from({ length: near.length / 3 }, (_, t) => { const xs = [0, 1, 2].map((c) => p.getX(near[t * 3 + c])), ys = [0, 1, 2].map((c) => p.getY(near[t * 3 + c])); return [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]; });
      for (let y = 0.012; y < 0.28; y += 0.004) for (let x = -0.022; x < 0.044; x += 0.004) {
        let z = -9, hit = -1;
        for (let t = 0; t < near.length; t += 3) {
          const [ax, bx, cx, ay, by, cy] = [p.getX(near[t]), p.getX(near[t + 1]), p.getX(near[t + 2]), p.getY(near[t]), p.getY(near[t + 1]), p.getY(near[t + 2])], area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
          if (Math.abs(area) < 1e-10) continue;
          const u = ((x * k - ax) * (cy - ay) - (cx - ax) * (low + y * k - ay)) / area, v = ((bx - ax) * (low + y * k - ay) - (x * k - ax) * (by - ay)) / area;
          if (u < 0 || v < 0 || u + v > 1) continue;
          const d = p.getZ(near[t]) * (1 - u - v) + p.getZ(near[t + 1]) * u + p.getZ(near[t + 2]) * v;
          if (d > z) { z = d; hit = t; w.set(1 - u - v, u, v); }
        }
        checked++;
        if (hit < 0) { over++; high = 9; continue; }
        tri.a.fromArray(tris, hit * 3); tri.b.fromArray(tris, hit * 3 + 3); tri.c.fromArray(tris, hit * 3 + 6); tri.getNormal(n);
        q.set(0, 0, 0).addScaledVector(tri.a, w.x).addScaledVector(tri.b, w.y).addScaledVector(tri.c, w.z);
        // jen vrstvy téhož místa; protější stěna záhybu ve výšce boků k nim nepatří
        const same = box.flatMap((b, t) => (b[0] < x * k + 0.004 && b[1] > x * k - 0.004 && b[2] < low + y * k + 0.004 && b[3] > low + y * k - 0.004 ? [...tris.subarray(t * 9, t * 9 + 9)] : []));
        const d = ray(Float32Array.from(same), q, n, 1e-4, 0.01);
        if (d < 9) { over++; high = Math.max(high, d); }
      }
      return { checked, over, high };
    },
    dispose: () => rig.dispose(),
  };
}
/** vzdálenost k prvnímu trojúhelníku mezi `from` a `to` (m), jinak 9 */
export function ray(t: Tri, o: Vector3, d: Vector3, from: number, to: number): number {
  let best = 9;
  for (let i = 0; i < t.length; i += 9) {
    if (Math.abs(t[i] - o.x) > to + 0.06 || Math.abs(t[i + 1] - o.y) > to + 0.06 || Math.abs(t[i + 2] - o.z) > to + 0.06) continue;
    const ex = t[i + 3] - t[i], ey = t[i + 4] - t[i + 1], ez = t[i + 5] - t[i + 2], fx = t[i + 6] - t[i], fy = t[i + 7] - t[i + 1], fz = t[i + 8] - t[i + 2];
    const px = d.y * fz - d.z * fy, py = d.z * fx - d.x * fz, pz = d.x * fy - d.y * fx, det = ex * px + ey * py + ez * pz;
    if (Math.abs(det) < 1e-14) continue;
    const sx = o.x - t[i], sy = o.y - t[i + 1], sz = o.z - t[i + 2], u = (sx * px + sy * py + sz * pz) / det;
    if (u < -1e-4 || u > 1.0001) continue;
    const qx = sy * ez - sz * ey, qy = sz * ex - sx * ez, qz = sx * ey - sy * ex, w = (d.x * qx + d.y * qy + d.z * qz) / det;
    if (w < -1e-4 || u + w > 1.0001) continue;
    const at = (fx * qx + fy * qy + fz * qz) / det;
    if (at >= from && at <= to && at < best) best = at;
  }
  return best;
}
/** nejbližší místo trojúhelníků do `within` (m) */
function nearest(t: Tri, o: Vector3, within: number): Vector3 | null {
  const tri = new Triangle(), q = new Vector3(), best = new Vector3();
  let least = within;
  for (let i = 0; i < t.length; i += 9) {
    if (Math.abs(t[i] - o.x) > 0.1 || Math.abs(t[i + 1] - o.y) > 0.1 || Math.abs(t[i + 2] - o.z) > 0.1) continue;
    tri.a.fromArray(t, i); tri.b.fromArray(t, i + 3); tri.c.fromArray(t, i + 6);
    const d = tri.closestPointToPoint(o, q).distanceTo(o);
    if (d < least) { least = d; best.copy(q); }
  }
  return least < within ? best : null;
}
