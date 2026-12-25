import * as THREE from 'three';
import { applyLampLight } from '../world/lampLight';

const RINGS = 9, SEGMENTS = 30;

/** Mokrá zem po hašení: tmavá lesklá skvrna s nepravidelným okrajem položená na terén. */
export class WetPatch {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;

  /** `heading` = směr delší poloosy, atan2(dx, dz). */
  constructor(x: number, z: number, heading: number, long: number, wide: number, ground: (x: number, z: number) => number) {
    const position: number[] = [], color: number[] = [], index: number[] = [];
    const s = Math.sin(heading), c = Math.cos(heading), y0 = ground(x, z);
    for (let r = 0; r <= RINGS; r++) for (let k = 0; k < SEGMENTS; k++) {
      const a = k / SEGMENTS * Math.PI * 2, q = r / RINGS;
      const edge = 1 + 0.16 * Math.sin(a * 3 + x) + 0.1 * Math.sin(a * 5 + z) + 0.07 * Math.sin(a * 9);
      const along = Math.cos(a) * q * edge * long, side = Math.sin(a) * q * edge * wide;
      const px = x + s * along + c * side, pz = z + c * along - s * side;
      position.push(px - x, ground(px, pz) - y0 + 0.065, pz - z);
      // Od středu vysychá, okraj je úzký a měkký.
      color.push(1, 1, 1, (1 - THREE.MathUtils.smoothstep(q, 0.72, 1)) * (0.86 + 0.14 * Math.sin(a * 4 + r * 1.7)));
      if (r === RINGS) continue;
      const n = (k + 1) % SEGMENTS, i = r * SEGMENTS;
      index.push(i + k, i + SEGMENTS + k, i + SEGMENTS + n, i + k, i + SEGMENTS + n, i + n);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(color, 4));
    g.setIndex(index);
    g.computeVertexNormals();
    const material = new THREE.MeshStandardMaterial({ color: '#14171a', roughness: 0.16, vertexColors: true, transparent: true, opacity: 0,
      depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    // V ulici se v mokré zemi zrcadlí hlavně domy a jen pruh oblohy: odraz prostředí je slabší a méně modrý.
    material.onBeforeCompile = sh => {
      sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
#if defined( RE_IndirectSpecular )
  radiance = 0.55 * mix(vec3(dot(radiance, vec3(0.2126, 0.7152, 0.0722))), radiance, 0.35);
  #if defined( USE_ENVMAP ) && defined( ENVMAP_TYPE_PMREM )
  // Mapa prostředí má v noci náhradní lampy pro lak a sklo; na dlažbě by z nich byly bílé skvrny (stejně to hlídá render/UltraPipeline.ts).
  radiance *= min(1.0, (0.01 + 0.9 * dot(getIBLRadiance(geometryViewDir, geometryNormal, 1.0), vec3(0.2126, 0.7152, 0.0722))) / max(dot(radiance, vec3(0.2126, 0.7152, 0.0722)), 1e-3));
  #endif
#endif`).replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
  // Dlažba pod vodou je hrbolatá: Slunce ani Měsíc na ní nedělají jednu bílou skvrnu.
  reflectedLight.directSpecular *= 0.2;`);
    };
    material.customProgramCacheKey = () => 'wet-patch';
    applyLampLight(material, 'ground');
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.name = 'fire-wet-ground';
    this.mesh.position.set(x, y0, z);
    this.mesh.receiveShadow = true;
    this.mesh.visible = false;
  }

  /** 0 = suchá, 1 = promočená */
  set amount(v: number) {
    this.mesh.material.opacity = 0.62 * Math.min(1, Math.max(0, v));
    this.mesh.visible = v > 0.01;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
