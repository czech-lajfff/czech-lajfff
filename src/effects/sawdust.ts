import * as THREE from 'three';
import { applyLampLight } from '../world/lampLight';

const CELLS = 6;
/** dosah pilin od řezu: podél kmene a napříč, kam je pila odhazuje (m) */
const ALONG = 0.62, ACROSS = 1.05;

/** Piliny na zemi pod řezy: u řezu souvislá vrstva, ke kraji řídnou v jednotlivá zrnka. Jeden draw call. */
export class Sawdust {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;

  /** `wet` = mokro na zemi z počasí; `spots` = místa řezů v souřadnicích výjezdu (X napříč ulicí), `heading` = natočení ulice. */
  constructor(x: number, z: number, heading: number, spots: readonly { x: number; z: number }[], ground: (x: number, z: number) => number, wet: THREE.IUniform<number> = { value: 0 }) {
    const position: number[] = [], uv: number[] = [], index: number[] = [], s = Math.sin(heading), c = Math.cos(heading), y0 = ground(x, z);
    spots.forEach((spot, k) => {
      const first = position.length / 3;
      for (let j = 0; j <= CELLS; j++) for (let i = 0; i <= CELLS; i++) {
        const u = i / CELLS * 2 - 1, v = j / CELLS * 2 - 1, lx = spot.x + u * ALONG, lz = spot.z + 0.2 + v * ACROSS;
        const px = lx * c + lz * s, pz = -lx * s + lz * c;
        position.push(px, ground(x + px, z + pz) - y0 + 0.06, pz);
        // celá část = pořadí místa, aby se skvrny lišily
        uv.push(u + k * 8, v);
        if (i < CELLS && j < CELLS) { const a = first + j * (CELLS + 1) + i, b = a + CELLS + 1; index.push(a, b, a + 1, a + 1, b, b + 1); }
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    g.setAttribute('aDust', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(index);
    g.computeVertexNormals();
    const material = new THREE.MeshStandardMaterial({ color: '#cdb491', roughness: 1, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    material.onBeforeCompile = sh => {
      sh.uniforms.uWet = wet;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec2 aDust; varying vec2 vDust;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvDust = aDust;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
varying vec2 vDust; uniform float uWet;
float dustHash(vec2 p) { p = fract(p * vec2(0.1031, 0.11369)); p += dot(p, p + 34.56); return fract(p.x * p.y); }
float dustNoise(vec2 p) {
  vec2 i = floor(p), f = smoothstep(0.0, 1.0, fract(p));
  return mix(mix(dustHash(i), dustHash(i + vec2(1, 0)), f.x), mix(dustHash(i + vec2(0, 1)), dustHash(i + 1.0), f.x), f.y);
}`)
        .replace('#include <map_fragment>', `
float dK = floor((vDust.x + 1.0) / 8.0 + 0.001);
vec2 dP = vec2(vDust.x - dK * 8.0, vDust.y), dM = dP * vec2(${ALONG.toFixed(2)}, ${ACROSS.toFixed(2)}) + dK * 13.7 + 20.0;
float dR = length(dP) + (dustNoise(dM * 5.0) - 0.5) * 0.55 + (dustNoise(dM * 14.0) - 0.5) * 0.25;
float dHeap = smoothstep(1.0, 0.1, dR) * smoothstep(1.0, 0.8, length(dP));
// zrnka asi 7 mm; zdálky splynou do průměru
vec2 dG = dM * 140.0;
// mokrá zrnka drží u sebe v chomáčích po pár centimetrech
float dWet = smoothstep(0.1, 0.7, uWet);
float dGrain = mix(dustHash(floor(dG)), smoothstep(0.2, 0.8, dustNoise(dM * 34.0)) * 0.85 + 0.15 * dustHash(floor(dG)), dWet), dFar = smoothstep(0.4, 1.2, max(fwidth(dG.x), fwidth(dG.y)));
// zdálky drží hromádky a řídká místa, ne hladký závoj
float dSpread = min(1.0, dHeap * 1.15) * mix(0.35, 1.0, smoothstep(0.3, 0.62, dustNoise(dM * 17.0) * 0.6 + dustNoise(dM * 41.0) * 0.4 + dHeap * 0.22));
diffuseColor.a = 0.92 * mix(smoothstep(dGrain - 0.08, dGrain + 0.08, dHeap * 1.15), dSpread, dFar) * step(0.01, dHeap);
diffuseColor.rgb *= 0.72 + 0.34 * mix(dustHash(floor(dG) + 7.0), 0.5, dFar) + 0.14 * (dustNoise(dM * 22.0) - 0.5);
// voda dřevo ztmaví do šedohněda
diffuseColor.rgb *= mix(vec3(1.0), vec3(0.5, 0.47, 0.43), dWet);`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.72, dWet);');
    };
    material.customProgramCacheKey = () => 'sawdust';
    applyLampLight(material, 'ground');
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.name = 'sawdust';
    this.mesh.position.set(x, y0, z);
    this.mesh.receiveShadow = true;
    // Do rozřezání se nic nekreslí, ale shader se přeloží už při přijetí výjezdu a po dořezání obraz neškubne.
    g.setDrawRange(0, 0);
    this.mesh.frustumCulled = false;
  }

  show(): void {
    this.mesh.geometry.setDrawRange(0, Infinity);
    this.mesh.frustumCulled = true;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
