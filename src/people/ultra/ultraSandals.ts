// Sandály na bosé noze: podrážka podle obrysu chodidla a tři řemínky položené na kůži. Vlastní tvar bez značek; obě boty
// jsou jedna síť na kostech chodidla a prstů, takže se v chůzi ohýbají s nohou.
import * as THREE from 'three';
import { BONE, type AvatarDims } from '../../player/avatarPose';
import { nearShadowOnly } from '../../render/nearShadow';
import { shadowDepth } from '../../world/colorBatch';
import { bodyCaches } from './ultraBuild';
import type { UltraBodyData } from './ultraAssets';
import { Sheet } from './ultraGear';
import { Surface } from './ultraGuard';
import { trimMaterial } from './ultraMaterials';
import { ultraBone } from './ultraRig';

/** tloušťka podrážky, její přesah kolem chodidla a odstup řemínku od kůže (m) */
const SOLE = 0.014, RIM = 0.005, LIFT = 0.0025;

export function sandalGeometry(body: UltraBodyData, dims: AvatarDims): THREE.BufferGeometry {
  const skin = body.parts.get('skin')!, p = skin.geometry.getAttribute('position'), k = dims.height / 1.78, s = new Sheet(), foot = new Surface().add(skin, 0);
  const toe = body.bones[ultraBone('L_TOES')], ankle = body.bones[BONE.L_FOOT];
  let z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i < p.count; i++) if (p.getX(i) > 0 && p.getY(i) < 0.035 * k) { z0 = Math.min(z0, p.getZ(i)); z1 = Math.max(z1, p.getZ(i)); }
  const N = 24, length = z1 - z0, slices = Array.from({ length: N + 1 }, (_, j) => {
    const z = z0 + length * j / N; let a = Infinity, b = -Infinity;
    for (let i = 0; i < p.count; i++) if (p.getX(i) > 0 && p.getY(i) < 0.035 * k && Math.abs(p.getZ(i) - z) < length * 0.045) { a = Math.min(a, p.getX(i)); b = Math.max(b, p.getX(i)); }
    return a < b ? { a, b } : { a: toe[0], b: toe[0] };
  });
  const side = (j: number, key: 'a' | 'b') => (slices[Math.max(0, j - 1)][key] + 2 * slices[j][key] + slices[Math.min(N, j + 1)][key]) / 4;
  for (const m of [1, -1]) {
    /** obrys podrážky: na špičce a patě se zaoblí do půlkruhu */
    const at = (j: number) => {
      const v = j / N, round = Math.sqrt(Math.max(0, 1 - Math.max(0, 1 - v / 0.14) ** 2)) * Math.sqrt(Math.max(0, 1 - Math.max(0, 1 - (1 - v) / 0.17) ** 2));
      const a = side(j, 'a') - RIM, b = side(j, 'b') + RIM, c = (a + b) / 2, w = (b - a) / 2 * round;
      return { x0: c - w, x1: c + w, z: z0 - RIM + (length + 2 * RIM) * v };
    };
    const ring = (tone: string, from: readonly [0 | 1, number], to: readonly [0 | 1, number]) => s.grid(1, N, tone, (u, v) => {
      const q = at(Math.round(v * N)), [edge, y] = u < 0.5 === m > 0 ? from : to;
      return [m * (edge ? q.x1 : q.x0), y * k, q.z];
    });
    ring('#e6d8c6', [0, SOLE], [1, SOLE]);
    ring('#6a5a4c', [1, SOLE], [1, 0]);
    ring('#6a5a4c', [0, 0], [0, SOLE]);
    /** řemínek přes nárt: oblouk kolem průřezu chodidla v daném místě, nakloněný dozadu */
    const band = (z: number, width: number, lean: number) => s.grid(20, 2, '#ffffff', (u, v) => {
      const j = THREE.MathUtils.clamp(Math.round((z - z0) / length * N), 0, N), c = (side(j, 'a') + side(j, 'b')) / 2, a = (m > 0 ? u : 1 - u) * Math.PI, zz = z + (v - 0.5) * width * k;
      const dx = -Math.cos(a), dy = Math.sin(a), far = foot.far(c, SOLE * k, zz, dx, dy, 0, 0.11 * k), wide = (side(j, 'b') - side(j, 'a')) / 2;
      const r = (far > 0 ? far : wide) + LIFT;
      return [m * (c + dx * r), SOLE * k + dy * r, zz - lean * dy * r];
    });
    band(toe[2] - 0.012 * k, 0.026, 0.25);
    band(toe[2] - 0.062 * k, 0.02, 0.3);
    // řemínek kolem kotníku
    s.grid(30, 1, '#ffffff', (u, v) => {
      const a = m * u * Math.PI * 2, y = (0.066 + 0.014 * v) * k, z = ankle[2] - 0.008 * k, far = foot.far(ankle[0] + 0.004, y, z, Math.sin(a), 0, Math.cos(a), 0.09 * k);
      const r = (far > 0 ? Math.min(far, 0.066 * k) : 0.045 * k) + LIFT;
      return [m * (ankle[0] + 0.004 + Math.sin(a) * r), y + 0.012 * k * Math.cos(a), z + Math.cos(a) * r];
    });
  }
  const g = s.build([0, 0, 0]), q = g.getAttribute('position'), index = new Uint16Array(q.count * 4), weight = new Float32Array(q.count * 4);
  for (let i = 0; i < q.count; i++) {
    const left = q.getX(i) > 0, w = THREE.MathUtils.smoothstep(q.getZ(i), toe[2] - 0.02 * k, toe[2] + 0.015 * k);
    index.set([left ? BONE.L_FOOT : BONE.R_FOOT, ultraBone(left ? 'L_TOES' : 'R_TOES')], i * 4);
    weight.set([1 - w, w], i * 4);
  }
  g.setAttribute('skinIndex', new THREE.BufferAttribute(index, 4));
  g.setAttribute('skinWeight', new THREE.BufferAttribute(weight, 4));
  return g;
}

const cache = new Map<string, THREE.BufferGeometry>();
bodyCaches.push(cache);
export function sandalMesh(id: string, body: UltraBodyData, dims: AvatarDims, color: THREE.ColorRepresentation): THREE.SkinnedMesh<THREE.BufferGeometry, THREE.MeshStandardMaterial> {
  let g = cache.get(id);
  if (!g) { g = sandalGeometry(body, dims); g.userData.shared = true; cache.set(id, g); }
  const mesh = new THREE.SkinnedMesh(g, trimMaterial(0.62));
  mesh.material.color.set(color);
  mesh.name = 'ultra-wear-sandals';
  mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, dims.height * 0.35, 0), dims.height * 0.95);
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.customDepthMaterial = shadowDepth.skinned;
  nearShadowOnly(mesh);
  return mesh;
}
