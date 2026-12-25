// Obraz podrobné postavy v zrcadle: kopie celého podstromu postavy, která každý snímek převezme pózu, výraz i předměty.
// Sítě a textury sdílí s originálem, kostru a uniformy ořezu má vlastní: z první osoby hráč nevidí svůj trup ani hlavu, v zrcadle ano.
import * as THREE from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';

export interface MirrorImage {
  readonly root: THREE.Object3D;
  /** srovná obraz s postavou; `false` = postava se mezitím přestavěla a je třeba nový obraz */
  sync(): boolean;
  dispose(): void;
}

/** týž materiál a program, jen bez ořezu první osoby a bez rozplynutí u kamery */
export function mirrorMaterial(m: THREE.Material): THREE.Material {
  const copy = m.clone(), key = m.customProgramCacheKey();
  copy.onBeforeCompile = (sh, renderer) => {
    m.onBeforeCompile(sh, renderer);
    if (sh.uniforms.uFade) sh.uniforms.uFade = { value: 1 };
    if (sh.uniforms.uFirst) sh.uniforms.uFirst = { value: new THREE.Vector4(0, 0, 0, 0) }; // w = 0: ořez vypnutý;
  };
  copy.customProgramCacheKey = () => key;
  return copy;
}

/**
 * @param collapsed kosti, které pohled z první osoby smrští na bod; obraz je má v plné velikosti
 * @param layers skutečné vrstvy předmětů, které pohled z první osoby skryl
 */
export function mirrorImage(source: THREE.Object3D, collapsed: readonly THREE.Object3D[], layers: (o: THREE.Object3D) => number): MirrorImage {
  const root = clone(source), pairs: { from: THREE.Object3D; to: THREE.Object3D; parent: THREE.Object3D | null; children: number }[] = [];
  const own = new Map<THREE.Material, THREE.Material>(), skeletons = new Map<THREE.Skeleton, THREE.Skeleton>();
  const pair = (from: THREE.Object3D, to: THREE.Object3D): void => {
    pairs.push({ from, to, parent: from.parent, children: from.children.length });
    from.children.forEach((child, i) => pair(child, to.children[i]));
  };
  pair(source, root);
  for (const { from, to } of pairs) {
    const mesh = to as THREE.Mesh;
    if (!mesh.isMesh) continue;
    mesh.castShadow = false;
    const material = (m: THREE.Material) => { let c = own.get(m); if (!c) own.set(m, c = mirrorMaterial(m)); return c; };
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(material) : material(mesh.material);
    if (!(from as THREE.SkinnedMesh).isSkinnedMesh) continue;
    // díly oděvu mají i v obraze jednu společnou kostru, tedy jednu texturu kostí
    const skinned = to as THREE.SkinnedMesh, shared = (from as THREE.SkinnedMesh).skeleton, bones = skeletons.get(shared);
    if (bones) { skinned.skeleton.dispose(); skinned.skeleton = bones; } else skeletons.set(shared, skinned.skeleton);
  }
  const full = new Set(collapsed);
  const sync = (): boolean => {
    for (const p of pairs) if (p.from.children.length !== p.children || p.from !== source && p.from.parent !== p.parent) return false;
    for (const { from, to } of pairs) {
      to.visible = from.visible && !(from as THREE.Light).isLight;
      to.layers.mask = layers(from);
      if (from === source) continue; // umístění celého obrazu určuje zrcadlo
      to.position.copy(from.position); to.quaternion.copy(from.quaternion);
      if (full.has(from)) to.scale.setScalar(1); else to.scale.copy(from.scale);
      const a = from as THREE.Mesh, b = to as THREE.Mesh;
      if (!a.isMesh) continue;
      b.geometry = a.geometry;
      a.morphTargetInfluences?.forEach((w, i) => { b.morphTargetInfluences![i] = w; });
    }
    root.visible = true;
    return true;
  };
  return {
    root, sync,
    dispose() {
      root.removeFromParent();
      for (const m of own.values()) m.dispose();
      for (const s of skeletons.values()) s.dispose();
    },
  };
}
