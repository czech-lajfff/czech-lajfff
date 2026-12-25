// Společné pomocníky atrakcí: líně stavěná místa, low-poly geometrie s barvami ve vrcholech, dav, značky vchodů.
import * as THREE from 'three';
import { toLocal } from '../geo/proj';
import { Crowd, type CrowdOpts } from './crowd';
import type { CrowdSpot } from '../people/crowdLayout';

export { Crowd } from './crowd';

export type ReadyFn = (x: number, z: number, r: number) => boolean;

/**
 * Uvolní nesdílené geometrie, materiály a textury objektu (`userData.shared` = sdílené, např. postavy C1b
 * a `vcMaterial`). BatchedMesh uvolní i své datové textury; objekt s `userData.onDispose` (např. dav, který
 * půjčuje postavy game.people) dostane zavolání.
 */
export function disposeObject(o: THREE.Object3D): void {
  o.traverse((c) => {
    if (typeof c.userData.onDispose === 'function') (c.userData.onDispose as () => void)();
    const m = c as THREE.Mesh;
    if (!m.isMesh && !(c as THREE.Points).isPoints && !(c as THREE.LineSegments).isLineSegments) return;
    if ((c as THREE.BatchedMesh).isBatchedMesh && !m.geometry.userData.shared) (c as THREE.BatchedMesh).dispose();
    else {
      if ((c as THREE.InstancedMesh).isInstancedMesh && !c.userData.shared) (c as THREE.InstancedMesh).dispose();
      if (m.geometry && !m.geometry.userData.shared) m.geometry.dispose();
    }
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    for (const mat of mats) {
      if (!mat || mat.userData.shared) continue;
      for (const v of Object.values(mat)) if (v instanceof THREE.Texture && !v.userData.shared) v.dispose();
      mat.dispose();
    }
  });
}

/**
 * Místo, jehož geometrie se staví líně, až se hráč přiblíží (a jsou načtené okolní dlaždice kvůli výškám terénu),
 * a uvolní se, když se vzdálí nebo když místo přestane být aktivní (např. skončí sezónní event).
 */
export class LazySite {
  obj: THREE.Object3D | null = null;
  constructor(
    readonly x: number, readonly z: number,
    private readonly scene: THREE.Scene,
    private readonly build: () => THREE.Object3D,
    readonly near = 700, readonly far = 950,
    private readonly onDispose?: () => void,
  ) {}

  /** vrací true, když je místo postavené */
  update(px: number, pz: number, ready: ReadyFn, active = true): boolean {
    const d = Math.hypot(px - this.x, pz - this.z);
    if (!this.obj && active && d < this.near && ready(this.x, this.z, 120)) {
      this.obj = this.build();
      this.scene.add(this.obj);
    } else if (this.obj && (!active || d > this.far)) this.dispose();
    return !!this.obj;
  }

  dispose(): void {
    if (!this.obj) return;
    this.scene.remove(this.obj);
    disposeObject(this.obj);
    this.obj = null;
    this.onDispose?.();
  }
}

/** lokální souřadnice z WGS84 */
export const at = (lat: number, lon: number): { x: number; z: number } => { const [x, z] = toLocal(lat, lon); return { x, z }; };

// ---------- low-poly geometrie s barvami ve vrcholech ----------

export interface PartOpts { color: string; pos?: [number, number, number]; rot?: [number, number, number]; scale?: [number, number, number]; extra?: Record<string, number[]> }

/** připraví díl: bez UV, s barvou ve vrcholech, transformovaný; extra = konstantní atributy (např. aLeg) */
export function part(geo: THREE.BufferGeometry, o: PartOpts): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  if (g !== geo) geo.dispose();
  g.deleteAttribute('uv');
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(...(o.pos ?? [0, 0, 0])),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(...(o.rot ?? [0, 0, 0]))),
    new THREE.Vector3(...(o.scale ?? [1, 1, 1])),
  );
  g.applyMatrix4(m);
  const n = g.attributes.position.count;
  const c = new THREE.Color(o.color);
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  for (const [name, v] of Object.entries(o.extra ?? {})) {
    const a = new Float32Array(n * v.length);
    for (let i = 0; i < n; i++) a.set(v, i * v.length);
    g.setAttribute(name, new THREE.BufferAttribute(a, v.length));
  }
  return g;
}

/** sloučí neindexované díly se stejnými atributy (chybějící extra atributy doplní nulami) */
export function mergeParts(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const names = new Map<string, number>();
  for (const p of parts) for (const [k, a] of Object.entries(p.attributes)) names.set(k, (a as THREE.BufferAttribute).itemSize);
  let n = 0;
  for (const p of parts) n += p.attributes.position.count;
  const out = new THREE.BufferGeometry();
  for (const [k, size] of names) {
    const arr = new Float32Array(n * size);
    let o = 0;
    for (const p of parts) {
      const a = p.attributes[k] as THREE.BufferAttribute | undefined;
      if (a) arr.set(a.array as Float32Array, o * size);
      o += p.attributes.position.count;
    }
    out.setAttribute(k, new THREE.BufferAttribute(arr, size));
  }
  for (const p of parts) p.dispose();
  out.computeBoundingSphere();
  return out;
}

const vcCache = new Map<string, THREE.MeshStandardMaterial>();
/**
 * Materiál s barvami ve vrcholech, sdílený podle parametrů (`userData.shared`: `disposeObject` ho při úklidu místa
 * neuvolní, další stavba ho použije znovu). Kdo materiál mění (barva, průhlednost), ať si udělá `clone()`. Jeden
 * materiál nemá sdílet Mesh s InstancedMesh nebo BatchedMesh ve stejném snímku (přepočet parametrů programu).
 */
export function vcMaterial(rough = 0.85, extra: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
  const key = `${rough}|${JSON.stringify(extra)}`;
  let m = vcCache.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: rough, ...extra });
    m.userData.shared = true;
    vcCache.set(key, m);
  }
  return m;
}

/**
 * Dav diváků (C2b): postavy C1a na statické úrovni s pózou (stání, tleskání, sezení), jeden draw call, culling po
 * buňkách, nablízku animovaní přes `opts.people`. Místa [x, y, z, natočení, stav?] (u sezení y = výška sedáku).
 * Vlastník volá každý snímek `crowd.update(kamera, dt)`; viz `crowd.ts`.
 */
export function makeCrowd(spots: CrowdSpot[], rnd: () => number, opts: CrowdOpts = {}): Crowd {
  return new Crowd(spots, rnd, opts);
}

/** nejbližší stěna budovy k bodu: střed úseku, směr úseku a vnější normála (k bodu) */
export function nearestWall(x: number, z: number, rings: ArrayLike<number>[], maxD = 30): { x: number; z: number; ux: number; uz: number; nx: number; nz: number; len: number } | null {
  let best: ReturnType<typeof nearestWall> = null, bd = maxD;
  for (const p of rings) {
    for (let k = 0; k < p.length; k += 2) {
      const ax = p[k], az = p[k + 1], bx = p[(k + 2) % p.length], bz = p[(k + 3) % p.length];
      const dx = bx - ax, dz = bz - az, l = Math.hypot(dx, dz);
      if (l < 6) continue;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (l * l)));
      const px = ax + dx * t, pz = az + dz * t;
      const d = Math.hypot(x - px, z - pz);
      if (d < bd) {
        bd = d;
        let nx = dz / l, nz = -dx / l;
        if ((x - px) * nx + (z - pz) * nz < 0) { nx = -nx; nz = -nz; }
        best = { x: (ax + bx) / 2, z: (az + bz) / 2, ux: dx / l, uz: dz / l, nx, nz, len: l };
      }
    }
  }
  return best;
}
