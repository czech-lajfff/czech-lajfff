import * as THREE from 'three';
import { applyLampLight } from '../world/lampLight';

/** hadice C 52 (útočná) a B 75 (přívodní): poloměr pod tlakem (m) a barva opletu */
export const HOSES = { C: { radius: 0.027, color: '#a63a2c' }, B: { radius: 0.039, color: '#c9c3b2' } } as const;
export const HOSE_SEGMENTS = 44;
/** Vykreslená vozovka leží až o 7 cm výš než povrch pro chůzi; níž položená hadice by se v ní ztratila. */
export const HOSE_LIFT = 0.045;
/** proudnice v rukou: délka od zadní ruky k ústí a kus, který přečnívá před dlaň přední ruky (m) */
export const NOZZLE_LENGTH = 0.56, NOZZLE_AHEAD = 0.2;

/** Ústí proudnice držené v přední (levé) ruce; `yaw` a `pitch` jsou směr proudu, kladný sklon nahoru. Meze sklonu má i póza `hose`. */
export function nozzleMouth(palm: THREE.Vector3, yaw: number, pitch: number, out: THREE.Vector3): THREE.Vector3 {
  return out.copy(palm).addScaledVector(nozzleDirection(yaw, pitch, DIRECTION), NOZZLE_AHEAD);
}

function nozzleDirection(yaw: number, pitch: number, out: THREE.Vector3): THREE.Vector3 {
  const p = Math.max(-0.5, Math.min(1, pitch));
  return out.set(Math.sin(yaw) * Math.cos(p), Math.sin(p), Math.cos(yaw) * Math.cos(p));
}

/** Dlaně hasiče (metry od postavy): pravá drží konec hadice u proudnice před břichem, levá hlavici o 32 cm dál ve směru proudu. */
export function nozzleGrip(pitch: number): { leftHand: [number, number, number]; rightHand: [number, number, number] } {
  const p = Math.max(-0.5, Math.min(1, pitch)), at = (d: number): [number, number, number] => [-0.13, 1.08 + d * Math.sin(p), 0.33 + d * Math.cos(p)];
  return { rightHand: at(0), leftHand: at(0.32) };
}

type Ground = (x: number, z: number) => number;
type Spot = { x: number; z: number };

/** Vývod cisterny (metry od středu vozu): výška, poloha od středu k zádi, bok a rohy, které hadice obchází. */
const OUTLET = { y: 0.72, z: -1.05, side: 1.08, clear: 0.65, front: 3.4 } as const;

/** Vývod na boku cisterny bližším k hasiči a místa, kudy hadice vůz obejde, aby nevedla pod ním. */
export function truckOutlet(truck: { pos: { x: number; y: number; z: number }; heading: number }, to: Spot, from: THREE.Vector3): Spot[] {
  const s = Math.sin(truck.heading), c = Math.cos(truck.heading), dx = to.x - truck.pos.x, dz = to.z - truck.pos.z;
  const ahead = dx * s + dz * c, side = dx * c - dz * s < 0 ? -1 : 1;
  const at = (x: number, z: number) => ({ x: truck.pos.x + c * x + s * z, z: truck.pos.z - s * x + c * z });
  const out = at(side * OUTLET.side, OUTLET.z), wide = side * (OUTLET.side + OUTLET.clear), end = OUTLET.front + 0.5;
  from.set(out.x, truck.pos.y + OUTLET.y, out.z);
  const via = [at(wide, OUTLET.z)];
  if (Math.abs(dx * c - dz * s) < Math.abs(wide) + 1 && Math.abs(ahead) > OUTLET.front) via.push(at(wide, Math.sign(ahead) * end));
  return via;
}
const UP = new THREE.Vector3(0, 1, 0), DIRECTION = new THREE.Vector3();

/**
 * Body osy hadice od vývodu vozu k proudnici: pod vývodem se prověsí na zem, volně zvlněná po ní leží a k rukám se zvedá.
 * `heading` je směr proudnice; hadice k ní přichází zezadu, ne skrz hasiče.
 */
export function hosePath(from: THREE.Vector3, to: THREE.Vector3, ground: Ground, radius: number, heading?: number, via: readonly Spot[] = []): THREE.Vector3[] {
  const tail = to.clone();
  if (heading !== undefined) tail.add(new THREE.Vector3(-Math.sin(heading) * 1.9 - Math.cos(heading) * 0.25, 0, -Math.cos(heading) * 1.9 + Math.sin(heading) * 0.25));
  // Od posledního rohu vozu leží hadice volně zvlněná.
  const start = via.at(-1) ?? from;
  const dx = tail.x - start.x, dz = tail.z - start.z, length = Math.hypot(dx, dz) || 1;
  const drop = Math.min(0.9, length * 0.25), sway = Math.min(0.55, length * 0.06);
  const lie = (s: number, side: number) => {
    const x = start.x + dx * s + (dz / length) * side, z = start.z + dz * s - (dx / length) * side;
    return new THREE.Vector3(x, ground(x, z) + radius + HOSE_LIFT, z);
  };
  const points = [from.clone(), ...via.map(p => new THREE.Vector3(p.x, ground(p.x, p.z) + radius + HOSE_LIFT, p.z))];
  if (!via.length) points.push(lie(drop / length, 0));
  points.push(lie(0.36, sway), lie(0.66, -sway));
  if (heading !== undefined) {
    points.push(lie(1, 0));
    // kousek za proudnicí vede hadice téměř vodorovně podél boku
    points.push(to.clone().lerp(tail, 0.32).setY(to.y - 0.16));
  } else points.push(lie(1 - drop / length, 0));
  points.push(to.clone());
  return points;
}

/** Dlažba i vozovka se kreslí o pár centimetrů výš než povrch pro chůzi; ležící díly proto v hloubce předstoupí před ni. */
function aboveGround(m: THREE.MeshStandardMaterial): void {
  m.onBeforeCompile = sh => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aLay;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        vec4 hoseNear = projectionMatrix * vec4(mvPosition.xyz * (1.0 - aLay * min(0.12, 0.05 + 0.1 / length(mvPosition.xyz))), 1.0);
        gl_Position.z = hoseNear.z / hoseNear.w * gl_Position.w;`);
  };
  m.customProgramCacheKey = () => 'hose';
}

/** Jedna hadice = jeden draw call z krátkých válečků podél křivky. */
export class HoseLine {
  readonly mesh: THREE.InstancedMesh<THREE.CylinderGeometry, THREE.MeshStandardMaterial>;
  private readonly radius: number;
  /** 1 = díl leží na zemi, 0 = visí ve vzduchu */
  private readonly lying = new THREE.InstancedBufferAttribute(new Float32Array(HOSE_SEGMENTS + 2), 1);
  private readonly a = new THREE.Vector3();
  private readonly b = new THREE.Vector3();
  private readonly dir = new THREE.Vector3();
  private readonly rear = new THREE.Vector3();
  private readonly segment = new THREE.Object3D();

  constructor(kind: keyof typeof HOSES) {
    const { radius, color } = HOSES[kind];
    this.radius = radius;
    this.mesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(radius, radius, 1, 6, 1, true),
      new THREE.MeshStandardMaterial({ roughness: 0.9 }), HOSE_SEGMENTS + 2);
    // poslední dva díly jsou tělo a hubice proudnice
    const paint = new THREE.Color();
    for (let i = 0; i < HOSE_SEGMENTS + 2; i++) this.mesh.setColorAt(i, paint.set(i < HOSE_SEGMENTS ? color : i === HOSE_SEGMENTS ? '#25272a' : '#a9adb0'));
    this.mesh.count = HOSE_SEGMENTS;
    this.mesh.geometry.setAttribute('aLay', this.lying);
    aboveGround(this.mesh.material);
    applyLampLight(this.mesh.material, 'object');
    this.mesh.frustumCulled = false;
  }

  /** Hadice s proudnicí, jejíž ústí je v `mouth`. */
  hold(from: THREE.Vector3, mouth: THREE.Vector3, ground: Ground, yaw: number, pitch: number, via?: readonly Spot[]): void {
    const { dir, rear, segment, radius, mesh } = this;
    nozzleDirection(yaw, pitch, dir);
    rear.copy(mouth).addScaledVector(dir, -NOZZLE_LENGTH);
    this.lay(from, rear, ground, yaw, via);
    nozzleDirection(yaw, pitch, dir);
    const tip = 0.14, body = NOZZLE_LENGTH - tip;
    segment.quaternion.setFromUnitVectors(UP, dir);
    for (const [i, start, length, r] of [[HOSE_SEGMENTS, 0, body, 0.034], [HOSE_SEGMENTS + 1, body, tip, 0.024]]) {
      segment.position.copy(rear).addScaledVector(dir, start + length / 2);
      segment.scale.set(r / radius, length, r / radius);
      segment.updateMatrix();
      mesh.setMatrixAt(i, segment.matrix);
    }
    mesh.count = HOSE_SEGMENTS + 2;
  }

  lay(from: THREE.Vector3, to: THREE.Vector3, ground: Ground, heading?: number, via?: readonly Spot[]): void {
    const curve = new THREE.CatmullRomCurve3(hosePath(from, to, ground, this.radius, heading, via), false, 'centripetal');
    // stejně dlouhé díly i mezi blízkými body u vozu
    curve.arcLengthDivisions = 90;
    const { a, b, dir, segment } = this;
    a.copy(from);
    for (let i = 0; i < HOSE_SEGMENTS; i++) {
      curve.getPointAt((i + 1) / HOSE_SEGMENTS, b);
      b.y = Math.max(b.y, ground(b.x, b.z) + this.radius + HOSE_LIFT);
      segment.position.copy(a).lerp(b, 0.5);
      // malý přesah zakryje spáry v ohybech
      segment.scale.set(1, a.distanceTo(b) + this.radius * 0.6, 1);
      segment.quaternion.setFromUnitVectors(UP, dir.subVectors(b, a).normalize());
      segment.updateMatrix();
      this.mesh.setMatrixAt(i, segment.matrix);
      this.lying.setX(i, 1 - Math.min(1, Math.max(0, (segment.position.y - ground(segment.position.x, segment.position.z) - 0.12) / 0.2)));
      a.copy(b);
    }
    this.mesh.instanceMatrix.needsUpdate = this.lying.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.mesh.dispose();
  }
}
