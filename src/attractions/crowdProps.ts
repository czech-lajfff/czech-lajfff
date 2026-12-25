// Předměty v rukou davu (sklenička, prskavka, telefon): jeden BatchedMesh, tedy jedno volání na celý dav. Drží je lidé
// nablízku a v mezistupni; dál by z nich byl zlomek pixelu.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ARCHETYPES, HOLD_HAND, PIVOTS, REST_HAND } from '../people/archetypes';
import { JOINT, JOINT_STRIDE, STATE, poseVertexState } from '../people/rig';
import type { PersonLook } from '../people/generator';
import { applyLampLight } from '../world/lampLight';

export type PropKind = 'glass' | 'sparkler' | 'phone';

/** obarví díl; složka barvy nad 1 sama svítí (`propMaterial`) */
function paint(g: THREE.BufferGeometry, r: number, gr: number, b: number): THREE.BufferGeometry {
  const q = g.index ? g.toNonIndexed() : g, n = q.getAttribute('position').count, c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.set([r, gr, b], i * 3);
  q.deleteAttribute('uv');
  return q.setAttribute('color', new THREE.BufferAttribute(c, 3));
}

const BUILD: Record<PropKind, () => THREE.BufferGeometry[]> = {
  // flétna se sektem: dlaň drží stopku
  glass: () => [
    paint(new THREE.CylinderGeometry(0.003, 0.003, 0.08, 5, 1, true), 0.75, 0.8, 0.85),
    paint(new THREE.CylinderGeometry(0.024, 0.026, 0.003, 10).translate(0, -0.042, 0), 0.75, 0.8, 0.85),
    paint(new THREE.CylinderGeometry(0.024, 0.008, 0.08, 10).translate(0, 0.08, 0), 0.82, 0.6, 0.2),
    paint(new THREE.CylinderGeometry(0.025, 0.024, 0.04, 10, 1, true).translate(0, 0.14, 0), 0.8, 0.85, 0.9),
  ],
  // drátek a na konci hvězda jisker
  sparkler: () => {
    const parts = [paint(new THREE.CylinderGeometry(0.0022, 0.0022, 0.26, 4, 1, true).translate(0, 0.1, 0), 0.25, 0.24, 0.24), paint(new THREE.OctahedronGeometry(0.014).translate(0, 0.235, 0), 9, 7.5, 5)];
    const dir = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), turn = new THREE.Quaternion();
    // jiskry rovnoměrně do všech stran (zlatý úhel), každá jinak dlouhá
    for (let i = 0; i < 14; i++) {
      const y = 1 - (2 * i + 1) / 14, a = i * 2.39996, r = Math.sqrt(1 - y * y), l = 0.05 + 0.045 * ((i * 7) % 5) / 4;
      parts.push(paint(new THREE.ConeGeometry(0.0022, l, 3, 1, true).translate(0, l / 2, 0).applyQuaternion(turn.setFromUnitVectors(up, dir.set(r * Math.cos(a), y, r * Math.sin(a)))).translate(0, 0.235, 0), 7, 5, 2.4));
    }
    return parts;
  },
  // displej míří k tomu, kdo fotí (−z)
  phone: () => [
    paint(new THREE.BoxGeometry(0.075, 0.155, 0.009), 0.04, 0.045, 0.05),
    paint(new THREE.PlaneGeometry(0.068, 0.145).rotateY(Math.PI).translate(0, 0, -0.0052), 1.35, 1.45, 1.6),
  ],
};
const KINDS = Object.keys(BUILD) as PropKind[];

let material: THREE.MeshStandardMaterial | undefined;
function propMaterial(): THREE.MeshStandardMaterial {
  if (material) return material;
  const m = (material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4 }));
  m.name = 'crowd-props';
  m.userData.shared = true;
  applyLampLight(m, 'object');
  const lamps = m.onBeforeCompile, key = m.customProgramCacheKey();
  m.onBeforeCompile = (sh, r) => {
    lamps.call(m, sh, r);
    sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += max(vColor.rgb - 1.0, 0.0);');
  };
  m.customProgramCacheKey = () => `${key}-props`;
  return m;
}

/** místo předmětu u nehybné postavy v její soustavě při měřítku 1: úchop pravé ruky, u telefonu střed mezi dlaněmi */
const spots = new Map<string, THREE.Vector3>();
function spotOf(kind: PropKind, body: number): THREE.Vector3 {
  const key = `${kind === 'phone'}:${body}`;
  let v = spots.get(key);
  if (!v) {
    v = new THREE.Vector3().fromArray(HOLD_HAND, body * 3);
    if (kind === 'phone') {
      v.set(0, 0, 0);
      for (const side of [-1, 1]) {
        const p = [side * Math.abs(REST_HAND[body * 3]), REST_HAND[body * 3 + 1], REST_HAND[body * 3 + 2]];
        poseVertexState(PIVOTS, body * JOINT_STRIDE + (side < 0 ? JOINT.R_FOREARM : JOINT.L_FOREARM), STATE.PHOTO, STATE.PHOTO, 1, 0, 1, p, [0, 1, 0]);
        v.add(new THREE.Vector3(...(p as [number, number, number])).multiplyScalar(0.5));
      }
    }
    spots.set(key, v);
  }
  return v;
}

const M = new THREE.Matrix4(), P = new THREE.Vector3(), Q = new THREE.Quaternion(), R = new THREE.Quaternion(), ONE = new THREE.Vector3(1, 1, 1), X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0);
/** o kolik se prskavka kloní dopředu od těla (rad) a kolikrát za sekundu jiskry přeskočí */
const TILT = 0.55, SPARKS = 18;

export class CrowdProps {
  readonly mesh: THREE.BatchedMesh;
  private shown: Uint8Array;
  private t = 0;
  private spin = 0;

  constructor(readonly kinds: readonly PropKind[]) {
    const geo = KINDS.map((k) => mergeGeometries(BUILD[k]())!), sum = geo.reduce((n, g) => n + g.getAttribute('position').count, 0);
    const mesh = (this.mesh = new THREE.BatchedMesh(kinds.length, sum, 0, propMaterial()));
    mesh.name = 'crowd-props';
    mesh.frustumCulled = false; mesh.sortObjects = false; mesh.castShadow = false; mesh.matrixAutoUpdate = false;
    const ids = geo.map((g) => { const id = mesh.addGeometry(g); g.dispose(); return id; });
    for (const k of kinds) mesh.setVisibleAt(mesh.addInstance(ids[KINDS.indexOf(k)]), false);
    this.shown = new Uint8Array(kinds.length);
    mesh.visible = false;
  }

  get count(): number { return this.shown.reduce((n, v) => n + v, 0); }

  /** jiskry přeskakují: hvězda se pootočí kolem drátku */
  tick(dt: number): void { this.t += dt * SPARKS; this.spin = Math.floor(this.t) * 2.4; }

  place(k: number, at: THREE.Vector3, heading: number): void {
    Q.setFromAxisAngle(Y, heading);
    if (this.kinds[k] === 'sparkler') Q.multiply(R.setFromAxisAngle(X, TILT)).multiply(R.setFromAxisAngle(Y, this.spin + k));
    this.mesh.setMatrixAt(k, M.compose(at, Q, ONE));
    if (!this.shown[k]) { this.shown[k] = 1; this.mesh.setVisibleAt(k, true); this.mesh.visible = true; }
  }

  /** u nehybné postavy s počátkem `pos[o…]` */
  stand(k: number, look: PersonLook, pos: ArrayLike<number>, o: number, heading: number): void {
    P.copy(spotOf(this.kinds[k], ARCHETYPES[look.arch].body)).multiplyScalar(look.scale).applyAxisAngle(Y, heading);
    P.x += pos[o]; P.y += pos[o + 1]; P.z += pos[o + 2];
    this.place(k, P, heading);
  }

  hide(k: number): void {
    if (!this.shown[k]) return;
    this.shown[k] = 0; this.mesh.setVisibleAt(k, false);
    if (!this.count) this.mesh.visible = false;
  }
}
