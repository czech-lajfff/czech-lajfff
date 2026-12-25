// Brusle podrobných postav: nůž s držákem pod botou z oděvu. Osa vede od paty ke špičce boty, takže sedí každému tělu.
import * as THREE from 'three';
import { BONE } from '../../player/avatarPose';
import { nearShadowOnly } from '../../render/nearShadow';
import { BLADE } from '../rig';
import type { UltraBodyData } from './ultraAssets';
import { bodyCaches } from './ultraBuild';
import { Sheet } from './ultraGear';
import { trimMaterial } from './ultraMaterials';

const cache = new Map<string, THREE.BufferGeometry>();
bodyCaches.push(cache);

/** pata a špička podrážky (x, z) levé nebo pravé boty */
export function solePoints(shoes: Pick<THREE.BufferAttribute, 'count' | 'getX' | 'getY' | 'getZ'>, sign: number): { heel: [number, number]; toe: [number, number] } {
  let lo = Infinity, hi = -Infinity;
  const at: [number, number][] = [];
  for (let i = 0; i < shoes.count; i++) if (shoes.getX(i) * sign > 0 && shoes.getY(i) < 0.032) { const z = shoes.getZ(i); at.push([shoes.getX(i), z]); lo = Math.min(lo, z); hi = Math.max(hi, z); }
  const middle = (from: number, to: number): number => { const x = at.filter((p) => p[1] >= from && p[1] <= to).map((p) => p[0]); return (Math.min(...x) + Math.max(...x)) / 2; };
  return { heel: [middle(lo, lo + 0.05), lo], toe: [middle(hi - 0.06, hi), hi] };
}

/** obrys v rovině (podél boty, výška) vytažený do šířky `wide` */
function plate(points: [number, number][], wide: number): THREE.BufferGeometry {
  const g = new THREE.ExtrudeGeometry(new THREE.Shape(points.map(([z, y]) => new THREE.Vector2(z, y))), { depth: wide, bevelEnabled: false });
  // osa x obrysu míří ke špičce (+z), vytažení do strany
  return g.translate(0, 0, -wide / 2).rotateY(-Math.PI / 2);
}

function skateGeometry(body: UltraBodyData, side: number): THREE.BufferGeometry {
  const { heel, toe } = solePoints(body.parts.get('shoes')!.geometry.getAttribute('position') as THREE.BufferAttribute, side ? -1 : 1);
  const len = Math.hypot(toe[0] - heel[0], toe[1] - heel[1]), B = BLADE, top = 0.008, a = -0.004, b = len + 0.006;
  const m = new THREE.Matrix4().makeRotationY(Math.atan2(toe[0] - heel[0], toe[1] - heel[1])).setPosition(heel[0], 0, heel[1]);
  const s = new Sheet();
  // nůž: rovná hrana, vpředu zvednutá do oblouku
  s.metal(1).add(plate([[a, -B + 0.006], [a + 0.012, -B], [b - 0.05, -B], [b - 0.02, -B + 0.004], [b - 0.004, -B + 0.014], [b, -B + 0.026], [b - 0.03, -B + 0.024], [a + 0.004, -B + 0.024]], 0.0035), '#d5dbe0', m).metal(0);
  // držák: stojina u paty a pod bříškem, dole spojená lištou
  const post = (from: number, to: number): [number, number][] => [[from + 0.012, -B + 0.018], [to - 0.012, -B + 0.018], [to, top], [from, top]];
  s.add(plate(post(0.008, len * 0.3), 0.022), '#e8eaeb', m).add(plate(post(len * 0.55, len * 0.93), 0.026), '#e8eaeb', m);
  s.add(plate([[a + 0.01, -B + 0.017], [b - 0.02, -B + 0.017], [b - 0.03, -B + 0.028], [a + 0.012, -B + 0.028]], 0.01), '#e8eaeb', m);
  return s.build(body.bones[side ? BONE.R_FOOT : BONE.L_FOOT]);
}

/** levá a pravá brusle; geometrie je sdílená, materiál uvolní ten, kdo ji nasadil */
export function skateMeshes(id: string, body: UltraBodyData): { bone: number; mesh: THREE.Mesh }[] {
  if (!body.parts.has('shoes')) return [];
  return [0, 1].map((side) => {
    const key = `${id}:${side}`;
    let g = cache.get(key);
    if (!g) { g = skateGeometry(body, side); g.userData.shared = true; cache.set(key, g); }
    const mesh = new THREE.Mesh(g, trimMaterial(0.5));
    mesh.name = 'ultra-skate'; mesh.castShadow = mesh.receiveShadow = true;
    nearShadowOnly(mesh);
    return { bone: side ? BONE.R_FOOT : BONE.L_FOOT, mesh };
  });
}
