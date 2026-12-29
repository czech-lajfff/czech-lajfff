// Postava Ultra bez prohlížeče: kosti v póze, trojúhelníky viditelných dílů a co je z daného směru vidět první.
import { Color, Group, Vector3, type Mesh, type SkinnedMesh } from 'three';
import { bodyDims, makeBones } from '../../src/player/avatarRig';
import { BONE, newPose } from '../../src/player/avatarPose';
import type { PersonLook } from '../../src/people/generator';
import { STATE } from '../../src/people/rig';
import { loadUltraBody, tankCover, type TankCut } from '../../src/people/ultra/ultraAssets';
import { SKIRT_TAUT } from '../../src/people/ultra/ultraMaterials';
import { pedPose } from '../../src/people/ultra/ultraPedPose';
import { skirtLegs, UltraFigure } from '../../src/people/ultra/UltraFigure';
import { FINGER_ENDS, ultraBone } from '../../src/people/ultra/ultraRig';
import { ARCHETYPES, BODIES, type HairStyle } from '../../src/people/archetypes';
import { scalarGlsl } from './scalar-glsl';

const taut = scalarGlsl(SKIRT_TAUT) as (share: { x: number; y: number }, x: number, z: number, ahead: number, leg: number, thick: number) => void;

export const ARMS = new Set<number>([BONE.L_UPPER_ARM, BONE.L_FOREARM, BONE.R_UPPER_ARM, BONE.R_FOREARM, ultraBone('L_ELBOW_HALF'), ultraBone('R_ELBOW_HALF'), ultraBone('L_HAND'), ultraBone('R_HAND'),
  ...(['L_FINGERS', 'R_FINGERS', 'L_FINGERTIPS', 'R_FINGERTIPS', 'L_THUMB', 'R_THUMB'] as const).map(ultraBone), ...FINGER_ENDS]);
/** díl v póze: vrcholy a normály ve světě, klidová poloha a podíl paže */
export interface Posed { name: string; at: Float32Array; normal: Float32Array; index: ArrayLike<number>; rest: ArrayLike<number>; arm: Float32Array }

/** díl připevněný ke kosti (pokrývka hlavy) */
function pinned(mesh: Mesh): Posed {
  const g = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld), at = g.getAttribute('position').array as Float32Array;
  return { name: mesh.name, at, normal: g.getAttribute('normal').array as Float32Array, index: g.getIndex()!.array, rest: at, arm: new Float32Array(at.length / 3) };
}

export async function figureOf(look: PersonLook, hair: HairStyle = 'crop') {
  const dims = bodyDims(look.body), bones = makeBones(dims), root = new Group();
  const f = (await UltraFigure.create({ arch: look.arch, hair, palette: look.palette, swim: false, wear: look.wear!, gear: {} }, bones, look.palette.map((c) => new Color(c)), dims, () => true))!;
  const body = await loadUltraBody(BODIES[ARCHETYPES[look.arch].body].id), hip = body.bones[BONE.L_THIGH], thick = skirtLegs(body).near[0];
  root.add(bones[0], f.group);
  const out = newPose(), v = new Vector3(), n = new Vector3(), local = new Vector3();
  return {
    dims, figure: f,
    /** póza chodce ve fázi kroku; vrátí díly, které jméno propustí */
    pose(state: number, phase: number, keep: (name: string) => boolean): Posed[] {
      pedPose(dims, look.body, { state, prev: state, blend: 1, phase, amp: state === STATE.STAND ? 0 : 1, hold: 0, cycle: 1.4, time: 0 }, out);
      bones.forEach((b, i) => b.rotation.set(out.rot[i * 3], out.rot[i * 3 + 1], out.rot[i * 3 + 2]));
      bones[0].position.set(0, dims.hipY + out.pelvisY, out.pelvisZ);
      root.updateMatrixWorld(true);
      const list: Posed[] = [];
      root.traverse((o) => {
        const mesh = o as SkinnedMesh;
        if (!mesh.isMesh || !mesh.visible || !keep(mesh.name)) return;
        if (!mesh.isSkinnedMesh) { list.push(pinned(mesh)); return; }
        mesh.skeleton.update();
        const g = mesh.geometry, p = g.getAttribute('position'), q = g.getAttribute('normal'), bone = g.getAttribute('skinIndex'), weight = g.getAttribute('skinWeight'), index = g.getIndex()!.array;
        const at = new Float32Array(p.count * 3), normal = new Float32Array(p.count * 3), rest = new Float32Array(p.count * 3), arm = new Float32Array(p.count);
        const plain = mesh.name === 'ultra-skirt' ? weight.clone() : null, share = { x: 0, y: 0 };
        // napnutí sukně jinak dělá vertex shader
        if (plain) {
          const e = mesh.skeleton.boneMatrices!, ahead = e[BONE.R_THIGH * 16 + 6] - e[BONE.L_THIGH * 16 + 6];
          for (let i = 0; i < p.count; i++) { taut(share, p.getX(i), p.getZ(i), ahead * Math.max(0, hip[1] - p.getY(i)), hip[0], thick); const limb = plain.getX(i) + plain.getY(i); weight.setXY(i, share.x * limb, share.y * limb); }
        }
        for (let i = 0; i < p.count; i++) {
          local.fromBufferAttribute(p, i).toArray(rest, i * 3); mesh.applyBoneTransform(i, v.copy(local)); v.toArray(at, i * 3);
          n.fromBufferAttribute(q, i).multiplyScalar(1e-3).add(local); mesh.applyBoneTransform(i, n); n.sub(v).normalize().toArray(normal, i * 3);
          for (let c = 0; c < 4; c++) if (ARMS.has(bone.getComponent(i, c))) arm[i] += weight.getComponent(i, c);
        }
        const cut = g.getAttribute('aCut');
        if (cut) for (let i = 0; i < p.count; i++) { rest.set([cut.getX(i), cut.getY(i), cut.getZ(i)], i * 3); arm[i] = cut.getW(i); }
        if (plain) for (let i = 0; i < p.count; i++) weight.setXY(i, plain.getX(i), plain.getY(i));
        list.push({ name: mesh.name, at, normal, index, rest, arm });
      });
      return list;
    },
  };
}

/** pohled: vodorovný úhel (0 = zepředu), výřez výšek a velikost bodu (m) */
export interface View { turn: number; from: number; to: number; step: number }
export interface Seen { cols: number; rows: number; /** díl, který je vidět první (−1 = nic) */ part: Int16Array; depth: Float32Array; shade: Float32Array; arm: Float32Array; /** hloubka nejbližší látky */ cloth: Float32Array }
/** co je v pohledu vidět první; `cut` = výřez tílka, který jinak dělá shader */
export function look(parts: readonly Posed[], { turn, from, to, step }: View, isCloth: (name: string) => boolean, cut?: TankCut): Seen {
  const cols = Math.ceil(1.4 / step), rows = Math.ceil((to - from) / step), size = cols * rows, s = Math.sin(turn), c = Math.cos(turn);
  const seen: Seen = { cols, rows, part: new Int16Array(size).fill(-1), depth: new Float32Array(size).fill(-Infinity), shade: new Float32Array(size), arm: new Float32Array(size), cloth: new Float32Array(size).fill(-Infinity) };
  parts.forEach((part, id) => {
    const { at, normal, index, rest, arm } = part, cloth = isCloth(part.name), tank = part.name === 'ultra-tee' ? cut : undefined;
    // Vrchol se promítá jednou za pohled, i když ho sdílí více trojúhelníků.
    const x = new Float64Array(at.length / 3), y = new Float64Array(x.length), zAt = new Float64Array(x.length);
    for (let i = 0; i < x.length; i++) {
      x[i] = (at[i * 3] * c - at[i * 3 + 2] * s + 0.7) / step;
      y[i] = (at[i * 3 + 1] - from) / step;
      zAt[i] = at[i * 3] * s + at[i * 3 + 2] * c;
    }
    for (let t = 0; t < index.length; t += 3) {
      const a = index[t], b = index[t + 1], e = index[t + 2], ax = x[a], ay = y[a], bx = x[b], by = y[b], ex = x[e], ey = y[e], area = (bx - ax) * (ey - ay) - (ex - ax) * (by - ay);
      if (area <= 1e-9) continue; // odvrácené
      const az = zAt[a], bz = zAt[b], ez = zAt[e];
      const rowEnd = Math.min(rows - 1, Math.max(ay, by, ey));
      const colStart = Math.max(0, Math.ceil(Math.min(ax, bx, ex)));
      const colEnd = Math.min(cols - 1, Math.max(ax, bx, ex));
      for (let r = Math.max(0, Math.ceil(Math.min(ay, by, ey))); r <= rowEnd; r++) for (let l = colStart; l <= colEnd; l++) {
        const u = ((l - ax) * (ey - ay) - (ex - ax) * (r - ay)) / area, w = ((bx - ax) * (r - ay) - (l - ax) * (by - ay)) / area, q = 1 - u - w;
        if (u < 0 || w < 0 || q < 0) continue;
        const mix = (f: ArrayLike<number>, k: number, n: number) => f[a * n + k] * q + f[b * n + k] * u + f[e * n + k] * w;
        if (tank && tankCover(tank, mix(rest, 0, 3), mix(rest, 1, 3), mix(rest, 2, 3), mix(arm, 0, 1)) < 0) continue;
        const z = az * q + bz * u + ez * w, i = r * cols + l;
        if (cloth) seen.cloth[i] = Math.max(seen.cloth[i], z);
        if (z <= seen.depth[i]) continue;
        const nx = mix(normal, 0, 3), ny = mix(normal, 1, 3), nz = mix(normal, 2, 3), d = Math.hypot(nx, ny, nz) || 1;
        seen.depth[i] = z; seen.part[i] = id; seen.arm[i] = mix(arm, 0, 1);
        seen.shade[i] = Math.max(0, ((nx * c - nz * s) * 0.45 + ny * 0.55 + (nx * s + nz * c) * 0.7) / d);
      }
    }
  });
  return seen;
}
