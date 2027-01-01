// Přepíná povrch a sníh na mostech mezi běžným a Ultra. Materiál mostů zůstává týž, protože ho dál upravuje počasí.
// Stejně přepíná i kryt Štefánikova mostu a jeho předpolí (stefanikSurface.ts).
import * as THREE from 'three';
import { loadLate } from '../../core/loadLate';
import { ultraMode } from '../../render/ultraMode';
import { prepareUltra } from './prepare';

type Patch = (sh: THREE.WebGLProgramParametersWithUniforms) => void;
interface PatchKit { patch: Patch; release: () => void }

/** přihlásí materiál, který už má sníh a lampy, ale ještě ne počasí; `node` je síť ve scéně, `make` ji napodobí pro překlad předem */
function ultraSwitch(mat: THREE.MeshStandardMaterial, node: THREE.Object3D, name: string, load: () => Promise<PatchKit>, make: (geo: THREE.BufferGeometry, m: THREE.Material) => THREE.Object3D, onLive?: (on: boolean) => void): void {
  const key = mat.customProgramCacheKey, prev = mat.onBeforeCompile;
  let patch: Patch | null = null, live = false, probing = false;
  let probe: THREE.MeshStandardMaterial | null = null;
  mat.onBeforeCompile = (sh, r) => { prev.call(mat, sh, r); if (live || probing) patch?.(sh); };
  mat.customProgramCacheKey = () => key.call(mat) + (live || probing ? `|ultra-${name}` : '');
  const toggle = (on: boolean): void => { if (live !== on) { live = on; mat.needsUpdate = true; onLive?.(on); } };
  /** program předem přeloží dvojník, herní materiál zatím kreslí beze změny */
  const warm = async (current: () => boolean): Promise<boolean> => {
    if (!probe) {
      probe = mat.clone();
      probe.onBeforeCompile = mat.onBeforeCompile;
      probe.customProgramCacheKey = () => mat.customProgramCacheKey();
      (probe as unknown as { defines: object }).defines = { ...(mat as unknown as { defines: object }).defines };
    }
    const g = new THREE.PlaneGeometry();
    // shader i klíč se čtou hned při volání, čeká se už jen na překlad na kartě
    let done: Promise<boolean>;
    probing = true;
    try {
      done = prepareUltra(g, [probe], node, make, current);
    } finally { probing = false; }
    const ok = await done;
    g.dispose();
    return ok;
  };
  ultraMode.register({
    name, part: 'ground', load,
    apply: (kit, current) => {
      patch = kit.patch;
      return warm(current).then(ok => { if (ok && current()) toggle(true); });
    },
    remove: () => toggle(false),
    unload: (kit) => { patch = null; toggle(false); kit.release(); },
  });
}

/** dávka mostů */
export function ultraBridge(mat: THREE.MeshStandardMaterial, node: THREE.Object3D, onLive?: (on: boolean) => void): void {
  ultraSwitch(mat, node, 'mosty', () => loadLate(() => import('./bridgeSurface')).then((m) => m.loadBridgeSurface()), (geo, m) => {
    geo.deleteAttribute('uv');
    // čtyři složky jako dávka mostů: se třemi by se přeložil jiný program a ten skutečný až za běhu
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(16), 4));
    const b = new THREE.BatchedMesh(1, 4, 6, m);
    b.addInstance(b.addGeometry(geo));
    return b;
  }, onLive);
}

/** kryt s nakreslenou vozovkou */
export function ultraCover(mat: THREE.MeshStandardMaterial, node: THREE.Object3D): void {
  ultraSwitch(mat, node, 'kryt mostu', () => loadLate(() => import('./bridgeSurface')).then((m) => m.loadCoverSurface()), (geo, m) => new THREE.Mesh(geo, m));
}
