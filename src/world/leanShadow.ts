// Stínové mapy PCF čtou jen hloubkovou texturu, barevný cíl rámce nikdo nečte. Three.js mu přesto dává RGBA8
// (4 B na texel: u mapy 2048² 16 MB, u 4096² 64 MB). Mapu proto založíme dřív než ono, s barvou po 1 B; hloubka je stejná.
import * as THREE from 'three';

export function leanShadowMaps(renderer: THREE.WebGLRenderer, lights: readonly THREE.Light[]): void {
  const sm = renderer.shadowMap;
  // s obrácenou hloubkou mapu necháme three.js (hra ji nepoužívá)
  if (!sm.enabled || sm.type !== THREE.PCFShadowMap || (!sm.autoUpdate && !sm.needsUpdate) || renderer.state.buffers.depth.getReversed()) return;
  for (const light of lights) {
    if (!(light instanceof THREE.DirectionalLight || light instanceof THREE.SpotLight)) continue;
    const { shadow } = light, { x, y } = shadow.mapSize;
    if (shadow.map || (!shadow.autoUpdate && !shadow.needsUpdate) || Math.max(x, y) > renderer.capabilities.maxTextureSize) continue;
    // stejná hloubková textura jako v WebGLShadowMap
    const depth = new THREE.DepthTexture(x, y, THREE.UnsignedIntType);
    depth.name = `${light.name}.shadowMap`;
    depth.compareFunction = THREE.LessEqualCompare;
    depth.minFilter = depth.magFilter = THREE.LinearFilter;
    const map = new THREE.WebGLRenderTarget(x, y, { format: THREE.RedFormat });
    map.depthTexture = depth;
    shadow.map = map;
    shadow.camera.updateProjectionMatrix();
  }
}
