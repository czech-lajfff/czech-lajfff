// Roucho Mikuláše ke kotníkům: vlastní síť od pasu dolů, nahoře ji kryje kabát. Váhy přecházejí z pánve na stehna a holeně, látka proto
// kráčí s nohama. Obvod vychází z kalhot téhož těla, geometrie je pro tělo společná.
import * as THREE from 'three';
import { BONE, type AvatarDims } from '../../player/avatarPose';
import { nearShadowOnly } from '../../render/nearShadow';
import { shadowDepth } from '../../world/colorBatch';
import { bodyCaches } from './ultraBuild';
import type { UltraBodyData } from './ultraAssets';
import { Sheet } from './ultraGear';
import { Surface } from './ultraGuard';
import { trimMaterial } from './ultraMaterials';

const TAU = Math.PI * 2, smooth = THREE.MathUtils.smoothstep, COLS = 56, ROWS = 22;

export function robeGeometry(body: UltraBodyData, dims: AvatarDims): THREE.BufferGeometry {
  const rest = body.bones, k = dims.height / 1.78, top = rest[BONE.PELVIS][1] - 0.02 * k, hem = 0.055 * k, knee = rest[BONE.L_SHIN][1], zc = 0.005;
  const legs = new Surface().add(body.parts.get('jeans')!, 0), radius: number[][] = [];
  for (let r = 0; r <= ROWS; r++) {
    const v = r / ROWS, y = top + (hem - top) * v;
    // u kotníků by paprsek mezi nohama minul, od kolen dolů se proto obvod jen rozšiřuje
    const line = Array.from({ length: COLS }, (_, c) => { const a = c / COLS * TAU; return y < knee ? 0 : Math.max(0, legs.far(0, y, zc, Math.sin(a), 0, Math.cos(a), 0.3, 0)); });
    radius.push(line.map((_, c) => { let s = 0; for (let j = -4; j <= 4; j++) s += line[(c + j + COLS) % COLS]; return Math.max(s / 9, line[c]) + 0.012 * k; }));
    if (r) for (let c = 0; c < COLS; c++) radius[r][c] = Math.max(radius[r][c], radius[r - 1][c] + 0.0035 * k);
  }
  const at = (u: number, v: number, out: number): [number, number, number] => {
    const c = Math.round(u * COLS) % COLS, r = Math.round(v * ROWS), a = u * TAU, d = radius[r][c] + out + 0.011 * k * v * Math.cos(a * 9 + 0.6);
    return [Math.sin(a) * d, top + (hem - top) * v, zc + Math.cos(a) * d];
  };
  const s = new Sheet();
  s.grid(COLS, ROWS, '#ffffff', (u, v) => at(u, v, 0));
  // zlatý lem nad spodním okrajem
  s.grid(COLS, 1, '#c79a3c', (u, v) => at(u, (ROWS - 2 + v) / ROWS, 0.003));
  const g = s.build([0, 0, 0]), p = g.getAttribute('position'), index = new Uint16Array(p.count * 4), weight = new Float32Array(p.count * 4);
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i), leg = 0.88 * smooth(top + 0.03 - y, 0, 0.2 * k), left = smooth(p.getX(i), -0.09 * k, 0.09 * k), shin = 0.55 * smooth(knee + 0.08 * k - y, 0, 0.22 * k);
    // přední a zadní okraj spojuje obě nohy, holeň táhne látku jen zčásti
    index.set([BONE.PELVIS, BONE.L_THIGH, BONE.R_THIGH, left > 0.5 ? BONE.L_SHIN : BONE.R_SHIN], i * 4);
    const own = leg * shin * Math.abs(left - 0.5) * 2;
    weight.set([1 - leg, leg * left - (left > 0.5 ? own * left : 0), leg * (1 - left) - (left > 0.5 ? 0 : own * (1 - left)), left > 0.5 ? own * left : own * (1 - left)], i * 4);
  }
  g.setAttribute('skinIndex', new THREE.BufferAttribute(index, 4));
  g.setAttribute('skinWeight', new THREE.BufferAttribute(weight, 4));
  return g;
}

const cache = new Map<string, THREE.BufferGeometry>();
bodyCaches.push(cache);
export function robeMesh(id: string, body: UltraBodyData, dims: AvatarDims, color: THREE.ColorRepresentation): THREE.SkinnedMesh<THREE.BufferGeometry, THREE.MeshStandardMaterial> {
  let g = cache.get(id);
  if (!g) { g = robeGeometry(body, dims); g.userData.shared = true; cache.set(id, g); }
  const mesh = new THREE.SkinnedMesh(g, trimMaterial(0.85));
  mesh.material.color.set(color);
  mesh.name = 'ultra-wear-robe';
  mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, dims.height * 0.35, 0), dims.height * 0.95);
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.customDepthMaterial = shadowDepth.skinned;
  nearShadowOnly(mesh);
  return mesh;
}
