// Stopy pneumatik na vozovce: pevný kruhový zásobník úseků v jedné geometrii (jeden draw call, jen dokud nějaká stopa je).
// Nejstarší úseky se přepisují, paměť se za hry nemění.
import * as THREE from 'three';

export const TIRE_SEGMENTS = 1024;
/** nejkratší úsek (m); delší skok než `JUMP` je přemístění, stopa se nenapojí */
const STEP = 0.3, JUMP = 2.5;
const ALPHA = 0.6;

/**
 * Stejný posun po paprsku ke kameře, jakým si vozovky drží přednost (`RoadMeshes`): pás trati se tak kreslí o 4,5 cm
 * výš, než leží jeho trojúhelníky, a mostovky několika mostů leží do 5 cm nad výškou z kolizí. Poloha na obraze se nemění.
 */
export function liftMarks(shader: { vertexShader: string }): void {
  shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
float mdist = length(mvPosition.xyz), mfar = clamp((mdist - 20.0) / 80.0, 0.0, 1.0);
vec3 mray = mvPosition.xyz / mdist;
float msin = max(abs(dot(mray, normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz))), 0.02);
vec3 mpos = mvPosition.xyz - mray * min((0.07 + 0.03 * mfar) / msin, 0.25 * mdist);
gl_Position = projectionMatrix * vec4(mpos * (1.0 - clamp((mdist - 40.0) * 0.000004, 0.0, 0.004)), 1.0);`);
}

interface Tail { x: number; y: number; z: number; lx: number; lz: number; a: number }

export class TireMarks {
  readonly mesh: THREE.Mesh;
  /** kolik úseků je v zásobníku */
  count = 0;
  private next = 0;
  private readonly pos = new THREE.BufferAttribute(new Float32Array(TIRE_SEGMENTS * 12), 3).setUsage(THREE.DynamicDrawUsage);
  private readonly rgba = new THREE.BufferAttribute(new Float32Array(TIRE_SEGMENTS * 16), 4).setUsage(THREE.DynamicDrawUsage);
  private readonly box = new THREE.Box3();
  private readonly point = new THREE.Vector3();
  private readonly tails: (Tail | undefined)[] = [];

  constructor(scene: THREE.Scene) {
    const geo = new THREE.BufferGeometry(), index = new Uint16Array(TIRE_SEGMENTS * 6);
    for (let i = 0; i < TIRE_SEGMENTS; i++) index.set([0, 1, 2, 2, 1, 3].map((v) => i * 4 + v), i * 6);
    geo.setIndex(new THREE.BufferAttribute(index, 1));
    geo.setAttribute('position', this.pos);
    geo.setAttribute('color', this.rgba);
    geo.boundingSphere = new THREE.Sphere();
    const material = new THREE.MeshBasicMaterial({
      color: 0x000000, vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });
    material.onBeforeCompile = liftMarks;
    material.customProgramCacheKey = () => 'tire-marks';
    this.mesh = new THREE.Mesh(geo, material);
    this.mesh.name = 'tire-marks';
    this.mesh.matrixAutoUpdate = false;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  /** bod dotyku kola `wheel`: `width` šířka pláště, `strength` 0–1; 0 stopu přeruší */
  add(wheel: number, x: number, y: number, z: number, width: number, strength: number): void {
    const tail = this.tails[wheel];
    if (strength <= 0) { this.tails[wheel] = undefined; return; }
    const dx = tail ? x - tail.x : 0, dz = tail ? z - tail.z : 0, d = Math.hypot(dx, dz), a = strength * ALPHA;
    if (!tail || d > JUMP) { this.tails[wheel] = { x, y, z, lx: 0, lz: 0, a }; return; }
    if (d < STEP) return;
    const lx = -dz / d * width / 2, lz = dx / d * width / 2, first = !tail.lx && !tail.lz;
    const ax = first ? lx : tail.lx, az = first ? lz : tail.lz, i = this.next, p = this.pos, c = this.rgba;
    p.array.set([tail.x + ax, tail.y, tail.z + az, tail.x - ax, tail.y, tail.z - az, x + lx, y, z + lz, x - lx, y, z - lz], i * 12);
    for (let v = 0; v < 4; v++) c.array[i * 16 + v * 4 + 3] = v < 2 ? tail.a : a;
    p.addUpdateRange(i * 12, 12); c.addUpdateRange(i * 16, 16);
    p.needsUpdate = c.needsUpdate = true;
    this.next = (i + 1) % TIRE_SEGMENTS;
    this.count = Math.min(TIRE_SEGMENTS, this.count + 1);
    this.box.expandByPoint(this.point.set(x, y, z)).expandByPoint(this.point.set(tail.x, tail.y, tail.z));
    this.box.getBoundingSphere(this.mesh.geometry.boundingSphere!);
    this.mesh.geometry.setDrawRange(0, this.count * 6);
    this.mesh.visible = true;
    this.tails[wheel] = { x, y, z, lx, lz, a };
  }

  /** napadl sníh: stopy pod ním zmizí */
  clear(): void {
    this.count = this.next = 0;
    this.tails.length = 0;
    this.box.makeEmpty();
    this.mesh.visible = false;
  }
}
