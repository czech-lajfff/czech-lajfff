import * as THREE from 'three';
import type { FloodGridResult } from '../sim/floodModel';
import { FLOOD_SURFACE_MIN, FLOOD_SURFACE_STEP } from '../sim/floodModel';

const DEPTH_METRES_MAX = 25.5;
const GRID_STEP = 16;

function floodGeometry(bounds: NonNullable<FloodGridResult['bounds']>): THREE.BufferGeometry {
  const step = GRID_STEP;
  const minX = Math.floor(bounds.minX / step) * step - step;
  const minZ = Math.floor(bounds.minZ / step) * step - step;
  const maxX = Math.ceil(bounds.maxX / step) * step + step;
  const maxZ = Math.ceil(bounds.maxZ / step) * step + step;
  const nx = Math.max(1, Math.ceil((maxX - minX) / step));
  const nz = Math.max(1, Math.ceil((maxZ - minZ) / step));
  // Keep the entire spill mesh under the project's triangle budget even if the flood reaches most of the city.
  const scale = Math.max(1, Math.ceil(Math.sqrt((nx * nz * 2) / 180_000)));
  const sx = Math.ceil(nx / scale), sz = Math.ceil(nz / scale), verts = (sx + 1) * (sz + 1);
  const positions = new Float32Array(verts * 3);
  for (let z = 0; z <= sz; z++) for (let x = 0; x <= sx; x++) {
    const i = (z * (sx + 1) + x) * 3;
    positions[i] = minX + Math.min(nx, x * scale) * step;
    positions[i + 1] = 0;
    positions[i + 2] = minZ + Math.min(nz, z * scale) * step;
  }
  const indices = new Uint32Array(sx * sz * 6);
  let k = 0;
  for (let z = 0; z < sz; z++) for (let x = 0; x < sx; x++) {
    const a = z * (sx + 1) + x, b = a + 1, c = a + sx + 1, d = c + 1;
    indices[k++] = a; indices[k++] = c; indices[k++] = b;
    indices[k++] = b; indices[k++] = c; indices[k++] = d;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

/** One transparent, no-shadow draw call for every 4 m depth cell reachable from the river. */
export class FloodLayer {
  readonly mesh: THREE.Mesh;
  readonly uniforms: Record<string, THREE.IUniform>;
  private readonly depthTexture: THREE.DataTexture;
  private depth: Uint8Array = new Uint8Array(1);
  private surface: Uint8Array = new Uint8Array(1);
  private geometryBounds: FloodGridResult['bounds'] = null;
  private time = 0;

  constructor(readonly bbox: FloodGridResult['bbox'], readonly cell: number, readonly nx: number, readonly nz: number) {
    this.depthTexture = new THREE.DataTexture(new Uint8Array(nx * nz), nx, nz, THREE.RedFormat, THREE.UnsignedByteType);
    this.depthTexture.minFilter = this.depthTexture.magFilter = THREE.LinearFilter;
    this.depthTexture.generateMipmaps = false;
    this.depthTexture.unpackAlignment = 1;
    this.depthTexture.needsUpdate = true;
    this.uniforms = {
      uDepth: { value: this.depthTexture },
      uGridRect: { value: new THREE.Vector4(bbox.minX, bbox.minZ, bbox.maxX - bbox.minX, bbox.maxZ - bbox.minZ) },
      uDepthRange: { value: DEPTH_METRES_MAX },
      uTime: { value: 0 },
      ...THREE.UniformsLib.fog,
    };
    const material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      fog: true,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      forceSinglePass: true,
      vertexShader: `
        varying vec3 vWorld;
        varying vec2 vFloodUv;
        uniform vec4 uGridRect;
        #include <fog_pars_vertex>
        void main() {
          vec4 world = modelMatrix * vec4(position, 1.0);
          vFloodUv = (world.xz - uGridRect.xy) / uGridRect.zw;
          world.y = position.y + 0.08;
          vWorld = world.xyz;
          vec4 mvPosition = viewMatrix * world;
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: `
        uniform sampler2D uDepth;
        uniform float uDepthRange, uTime;
        varying vec3 vWorld;
        varying vec2 vFloodUv;
        #include <fog_pars_fragment>
        void main() {
          float depth = texture2D(uDepth, vFloodUv).r * uDepthRange;
          if (depth < 0.055) discard;
          vec2 uv = vFloodUv;
          float dL = texture2D(uDepth, uv - vec2(${(4 / (bbox.maxX - bbox.minX)).toFixed(7)}, 0.0)).r * uDepthRange;
          float dR = texture2D(uDepth, uv + vec2(${(4 / (bbox.maxX - bbox.minX)).toFixed(7)}, 0.0)).r * uDepthRange;
          float dN = texture2D(uDepth, uv - vec2(0.0, ${(4 / (bbox.maxZ - bbox.minZ)).toFixed(7)})).r * uDepthRange;
          float dS = texture2D(uDepth, uv + vec2(0.0, ${(4 / (bbox.maxZ - bbox.minZ)).toFixed(7)})).r * uDepthRange;
          float shore = 1.0 - smoothstep(0.16, 0.72, min(min(dL, dR), min(dN, dS)));
          vec2 along = vec2(dot(vWorld.xz, vec2(0.61, -0.79)), dot(vWorld.xz, vec2(0.79, 0.61)));
          float current = sin(along.x * 0.115 - uTime * 1.55 + sin(along.y * 0.075 + uTime * 0.48));
          float streaks = smoothstep(0.48, 0.94, sin(along.x * 0.22 - uTime * 2.05 + sin(along.y * 0.14)));
          vec3 muddy = mix(vec3(0.075, 0.105, 0.067), vec3(0.21, 0.18, 0.105), clamp(0.42 + current * 0.16 + streaks * 0.22, 0.0, 1.0));
          float foam = shore * (0.40 + 0.42 * smoothstep(0.0, 1.0, sin(along.x * 0.34 + uTime * 1.15)));
          vec3 colour = mix(muddy, vec3(0.61, 0.62, 0.51), foam);
          float opacity = mix(0.94, 0.98, clamp(depth / 1.2, 0.0, 1.0));
          gl_FragColor = vec4(colour, opacity);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
    this.mesh.visible = false;
    this.mesh.name = 'historical-flood-spill';
    this.mesh.renderOrder = 2;
    this.mesh.frustumCulled = false;
  }

  apply(result: FloodGridResult): void {
    this.depth = result.depth;
    this.surface = result.surface;
    this.depthTexture.image.data = result.depth;
    this.depthTexture.needsUpdate = true;
    this.mesh.visible = result.wetCells > 0;
    if (!result.bounds) return;
    const old = this.geometryBounds;
    const merged = old ? {
      minX: Math.min(old.minX, result.bounds.minX), minZ: Math.min(old.minZ, result.bounds.minZ),
      maxX: Math.max(old.maxX, result.bounds.maxX), maxZ: Math.max(old.maxZ, result.bounds.maxZ),
    } : result.bounds;
    if (!old || merged.minX !== old.minX || merged.minZ !== old.minZ || merged.maxX !== old.maxX || merged.maxZ !== old.maxZ) {
      const previous = this.mesh.geometry;
      this.mesh.geometry = floodGeometry(merged);
      previous.dispose();
      this.geometryBounds = merged;
    }
    const position = this.mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    const nx = result.nx, nz = result.nz, { minX, minZ } = result.bbox;
    const surfaceAt = (x: number, z: number): number => {
      const ix = Math.max(0, Math.min(nx - 1, Math.floor((x - minX) / result.cell)));
      const iz = Math.max(0, Math.min(nz - 1, Math.floor((z - minZ) / result.cell)));
      const code = result.surface[iz * nx + ix];
      if (code) return FLOOD_SURFACE_MIN + code * FLOOD_SURFACE_STEP;
      for (let radius = 1; radius <= 4; radius++) {
        for (let dz = -radius; dz <= radius; dz++) for (let dx = -radius; dx <= radius; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== radius) continue;
          const x2 = ix + dx, z2 = iz + dz;
          if (x2 < 0 || z2 < 0 || x2 >= nx || z2 >= nz) continue;
          const value = result.surface[z2 * nx + x2];
          if (value) return FLOOD_SURFACE_MIN + value * FLOOD_SURFACE_STEP;
        }
      }
      return 0;
    };
    for (let i = 0; i < position.count; i++) position.setY(i, surfaceAt(position.getX(i), position.getZ(i)));
    position.needsUpdate = true;
    this.mesh.geometry.computeBoundingSphere();
  }

  depthAt(x: number, z: number): { depth: number; level: number } | null {
    const ix = Math.floor((x - this.bbox.minX) / this.cell), iz = Math.floor((z - this.bbox.minZ) / this.cell);
    if (ix < 0 || iz < 0 || ix >= this.nx || iz >= this.nz) return null;
    const i = iz * this.nx + ix, depth = this.depth[i] * 0.1;
    if (!depth) return null;
    return { depth, level: FLOOD_SURFACE_MIN + this.surface[i] * FLOOD_SURFACE_STEP };
  }

  update(dt: number): void { this.time += dt; this.uniforms.uTime.value = this.time; }

  clear(): void {
    this.mesh.visible = false;
    this.depth.fill(0);
    this.surface.fill(0);
    this.depthTexture.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    if (Array.isArray(this.mesh.material)) this.mesh.material.forEach((material) => material.dispose());
    else this.mesh.material.dispose();
    this.depthTexture.dispose();
  }
}
