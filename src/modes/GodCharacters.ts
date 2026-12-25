import * as THREE from 'three';
import { applyLampLight } from '../world/lampLight';
import { ARCHETYPES, BODIES, PIVOTS, proportions } from '../people/archetypes';
import { advancePhase, poseParams, poseVertexAngles, strideFromHip, STATE, POSE_PARAMS } from '../people/rig';
import { buildFigure } from '../people/figure';
import { handOf, MAN, robeGeometry, type Fig } from '../world/monumentModels';
import type { Collision } from '../world/Collision';
import type { LandmarkRuntime } from '../world/Landmarks';
import { NEPOMUK_BRONZE, NEPOMUK_GOLD, NEPOMUK_POSE, NEPOMUK_SCALE, PEDESTAL_DEPTH, PEDESTAL_TOP } from '../world/charlesStatues';
import { catchUpSpeed, statuePathPose, stepFollower, type SoftObstacle } from './manifestationLogic';
import { buildGolemGeometry, GOLEM_HEIGHT, golemTriangleCount } from './golemGeometry';

/** Karlův most: datový uzel sochy sv. Jana Nepomuckého z OpenStreetMap. */
export const LIVING_STATUE_ID = 1326769332;

interface ManifestationContext {
  readonly canTravel: boolean;
  readonly outdoors: boolean;
  readonly scene: THREE.Scene;
  readonly camera: THREE.Camera;
  player: { pos: THREE.Vector3; heading: number; godMode: boolean };
  readonly collision: Collision;
  readonly landmarks: Pick<LandmarkRuntime, 'charlesStatues' | 'setCharlesStatueAtPedestal'>;
}

interface Actor {
  x: number;
  y: number;
  z: number;
  heading: number;
  phase: number;
  walking: boolean;
}

type StatueStage = 'descending' | 'following' | 'returning' | 'ascending';
interface StatueActor extends Actor {
  stage: StatueStage;
  elapsed: number;
  returnRequested: boolean;
}

const GOLEM_NEAR_SPEED = 0.48;
const STATUE_NEAR_SPEED = 0.95;
const MAX_WALK_SPEED = 3;
const GOLEM_RADIUS = 1.55;
const GOLEM_OBSTACLE_RADIUS = 2.4;
const STATUE_OBSTACLE_RADIUS = 0.8;
const STATUE_BODY = BODIES[ARCHETYPES[MAN].body];
const STATUE_HEIGHT = STATUE_BODY.height * NEPOMUK_SCALE;
const STATUE_HEAD = proportions(STATUE_BODY);
/** výška kyčle: v jejích násobcích klesá při chůzi pánev */
const STATUE_LEG = STATUE_HEAD.hipY * NEPOMUK_SCALE;
/** rozmach nohou sochy a dvojkrok, který mu odpovídá: stojná noha po dlažbě neklouže */
const STATUE_SWING = 0.8, STATUE_STRIDE = strideFromHip(STATUE_LEG, STATUE_SWING);
/** z chůze: úhly nohou a kotníky; pokles pánve dostane celá socha i s rouchem, křížem a svatozáří */
const WALK_PARAMS = [4, 5, 6, 7, 21, 22] as const;
const DESCENT_SECONDS = 2.8;
const ASCENT_SECONDS = DESCENT_SECONDS;
// Tělo i roucho musí být celé před čelní stěnou, než začne sestup pod její horní hranu.
const STEP_FORWARD = PEDESTAL_DEPTH / 2 + 0.86;
const ARC_FORWARD = 0.82;

type Shader = THREE.WebGLProgramParametersWithUniforms;
const _matrix = new THREE.Matrix4();
const _position = new THREE.Vector3();
const _rotation = new THREE.Quaternion();
const _scale = new THREE.Vector3(1, 1, 1);

function crucifixGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-0.09, -0.45); shape.lineTo(0.09, -0.45); shape.lineTo(0.09, -0.04); shape.lineTo(0.32, -0.04);
  shape.lineTo(0.32, 0.1); shape.lineTo(0.09, 0.1); shape.lineTo(0.09, 0.43); shape.lineTo(-0.09, 0.43);
  shape.lineTo(-0.09, 0.1); shape.lineTo(-0.32, 0.1); shape.lineTo(-0.32, -0.04); shape.lineTo(-0.09, -0.04); shape.closePath();
  return new THREE.ExtrudeGeometry(shape, { depth: 0.055, bevelEnabled: false }).translate(0, 0, -0.0275);
}

const GOLEM_GLSL = `
attribute vec4 aGolemRig;
uniform float uGolemPhase;
uniform float uGolemWalk;
float golemAngle(float part) {
  float s = sin(uGolemPhase) * uGolemWalk;
  float liftL = max(0.0, cos(uGolemPhase)) * uGolemWalk;
  float liftR = max(0.0, -cos(uGolemPhase)) * uGolemWalk;
  if (part == 1.0) return -0.24 * s;
  if (part == 2.0) return -0.09 * s - 0.08 * liftL;
  if (part == 3.0) return 0.24 * s;
  if (part == 4.0) return 0.09 * s - 0.08 * liftR;
  if (part == 5.0) return 0.31 * s;
  if (part == 6.0) return 0.18 * liftL;
  if (part == 7.0) return -0.31 * s;
  if (part == 8.0) return 0.18 * liftR;
  return 0.0;
}
vec3 golemRotateX(vec3 p, vec3 pivot, float a) {
  float c = cos(a), s = sin(a);
  vec2 d = p.yz - pivot.yz;
  return vec3(p.x, pivot.y + d.x * c - d.y * s, pivot.z + d.x * s + d.y * c);
}
`;

function animateGolem(shader: Shader, uniforms: { uGolemPhase: THREE.IUniform<number>; uGolemWalk: THREE.IUniform<number> }, depth: boolean): void {
  Object.assign(shader.uniforms, uniforms);
  shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${GOLEM_GLSL}`);
  if (!depth) shader.vertexShader = shader.vertexShader.replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
    { float a = golemAngle(aGolemRig.x); float c = cos(a), s = sin(a);
      objectNormal.yz = vec2(c * objectNormal.y - s * objectNormal.z, s * objectNormal.y + c * objectNormal.z); }`);
  shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
    transformed = golemRotateX(transformed, aGolemRig.yzw, golemAngle(aGolemRig.x));`);
}

function makeGolemMaterial(uniforms: { uGolemPhase: THREE.IUniform<number>; uGolemWalk: THREE.IUniform<number> }): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, roughness: 0.96, metalness: 0.0, flatShading: true });
  material.name = 'god-golem-clay';
  material.onBeforeCompile = (shader) => animateGolem(shader, uniforms, false);
  material.customProgramCacheKey = () => 'god-golem-clay-v1';
  applyLampLight(material, 'object');
  return material;
}

function makeGolemDepthMaterial(uniforms: { uGolemPhase: THREE.IUniform<number>; uGolemWalk: THREE.IUniform<number> }): THREE.MeshDepthMaterial {
  const material = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  material.name = 'god-golem-clay-depth';
  material.onBeforeCompile = (shader) => animateGolem(shader, uniforms, true);
  material.customProgramCacheKey = () => 'god-golem-clay-depth-v1';
  return material;
}

/** Tiché, neškodné postavy božského režimu. Golem je jeden vlastní mesh, socha vychází z modelu pomníku. */
export class GodCharacters {
  private golem: Actor | null = null;
  private statue: StatueActor | null = null;
  private readonly soft: SoftObstacle[] = [];
  private lastPlayer: { x: number; z: number } | null = null;
  private readonly golemUniforms = { uGolemPhase: { value: 0 }, uGolemWalk: { value: 0 } };
  private readonly golemMesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private readonly golemDepth: THREE.MeshDepthMaterial;
  private readonly statueRoot = new THREE.Group();
  private readonly statueMesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private readonly statueGeometry: THREE.BufferGeometry;
  private readonly statueRig: THREE.BufferAttribute;
  private readonly statueBasePositions: Float32Array;
  private readonly statueBaseNormals: Float32Array;
  private readonly statuePose = new Float64Array(POSE_PARAMS);
  private readonly statueWalkPose = new Float64Array(POSE_PARAMS);
  private readonly posePoint = [0, 0, 0];
  private readonly poseNormal = [0, 1, 0];
  private readonly halo: THREE.InstancedMesh;
  private readonly cross: THREE.Mesh;

  constructor(private readonly g: ManifestationContext) {
    const clay = buildGolemGeometry();
    if (golemTriangleCount(clay) > 6000) throw new Error(`Golem má příliš mnoho trojúhelníků: ${golemTriangleCount(clay)}`);
    const golemMaterial = makeGolemMaterial(this.golemUniforms);
    this.golemDepth = makeGolemDepthMaterial(this.golemUniforms);
    this.golemMesh = new THREE.Mesh(clay, golemMaterial);
    this.golemMesh.name = 'god-golem';
    this.golemMesh.visible = false;
    this.golemMesh.castShadow = true;
    this.golemMesh.receiveShadow = false;
    this.golemMesh.customDepthMaterial = this.golemDepth;
    g.scene.add(this.golemMesh);

    const statueMaterial = new THREE.MeshStandardMaterial({ color: NEPOMUK_BRONZE, metalness: 0.3, roughness: 0.6 });
    statueMaterial.name = 'god-nepomuk-bronze';
    applyLampLight(statueMaterial, 'object');
    this.statueGeometry = buildFigure(MAN, 0);
    this.statueRig = this.statueGeometry.getAttribute('aRig') as THREE.BufferAttribute;
    this.statueBasePositions = Float32Array.from(this.statueGeometry.getAttribute('position').array as Float32Array);
    this.statueBaseNormals = Float32Array.from(this.statueGeometry.getAttribute('normal').array as Float32Array);
    this.statueGeometry.computeBoundingBox();
    this.statueGeometry.computeBoundingSphere();
    if (this.statueGeometry.boundingSphere) this.statueGeometry.boundingSphere.radius += 0.35;
    this.statueMesh = new THREE.Mesh(this.statueGeometry, statueMaterial);
    this.statueMesh.name = 'god-statue-body';
    this.statueMesh.scale.setScalar(NEPOMUK_SCALE);
    this.statueMesh.castShadow = true;
    this.statueMesh.receiveShadow = false;
    const robe = new THREE.Mesh(robeGeometry(MAN, 0), statueMaterial);
    robe.name = 'god-statue-robe';
    robe.scale.setScalar(NEPOMUK_SCALE);
    robe.castShadow = true;
    robe.receiveShadow = false;
    this.statueRoot.name = 'god-nepomuk';
    this.statueRoot.visible = false;
    this.statueRoot.add(this.statueMesh, robe);

    const gold = new THREE.MeshStandardMaterial({ color: NEPOMUK_GOLD, metalness: 0.7, roughness: 0.3 });
    gold.name = 'god-nepomuk-gold';
    this.halo = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.11, 0).scale(1, 1, 0.4), gold, 5);
    this.halo.name = 'god-statue-stars';
    this.halo.frustumCulled = false;
    this.halo.castShadow = true;
    this.cross = new THREE.Mesh(crucifixGeometry(), statueMaterial);
    this.cross.name = 'god-statue-cross';
    this.cross.castShadow = true;
    this.cross.receiveShadow = false;
    this.setStatueAccessories();
    this.statueRoot.add(this.halo, this.cross);
    g.scene.add(this.statueRoot);
  }

  get golemActive(): boolean { return this.golem !== null; }
  get statueActive(): boolean { return this.statue !== null; }
  get statueReturning(): boolean { return !!this.statue && (this.statue.returnRequested || this.statue.stage === 'returning' || this.statue.stage === 'ascending'); }
  get obstacles(): readonly SoftObstacle[] { return this.soft; }
  get golemPosition(): readonly [number, number, number] | null { return this.golem ? [this.golem.x, this.golem.y, this.golem.z] : null; }
  get statuePosition(): readonly [number, number, number] | null { return this.statue ? [this.statue.x, this.statue.y, this.statue.z] : null; }
  get statueStage(): StatueStage | null { return this.statue?.stage ?? null; }
  get statueProgress(): number { return this.statue ? (this.statue.stage === 'descending' || this.statue.stage === 'ascending' ? Math.min(1, this.statue.elapsed / DESCENT_SECONDS) : 0) : 0; }
  get golemTriangles(): number { return golemTriangleCount(this.golemMesh.geometry); }

  summonGolem(): boolean {
    if (this.golem || !this.g.canTravel || !this.g.player.godMode) return false;
    const p = this.g.player.pos, h = this.g.player.heading;
    const fx = Math.sin(h), fz = Math.cos(h), rx = Math.cos(h), rz = -Math.sin(h);
    const x0 = p.x + fx * 3.2 + rx * 2.8, z0 = p.z + fz * 3.2 + rz * 2.8;
    const floor = this.g.collision.groundAt(x0, z0, Infinity).y;
    const clear = this.g.collision.resolve(x0, z0, GOLEM_RADIUS, floor, GOLEM_HEIGHT);
    const x = clear.hit ? clear.x : x0, z = clear.hit ? clear.z : z0;
    const y = this.g.collision.groundAt(x, z, Infinity).y;
    this.golem = { x, y, z, heading: h, phase: 0, walking: false };
    this.golemMesh.visible = true;
    this.golemUniforms.uGolemPhase.value = 0;
    this.golemUniforms.uGolemWalk.value = 0;
    this.writeGolem(this.golem, false, 0);
    this.lastPlayer = { x: p.x, z: p.z };
    return true;
  }

  dismissGolem(): boolean {
    if (!this.golem) return false;
    this.golem = null;
    this.golemMesh.visible = false;
    this.golemUniforms.uGolemWalk.value = 0;
    return true;
  }

  toggleGolem(): boolean { return this.golem ? this.dismissGolem() : this.summonGolem(); }

  summonStatue(): boolean {
    if (this.statue || !this.g.canTravel || !this.g.player.godMode) return false;
    const site = this.statueSite();
    if (!site || !this.g.landmarks.setCharlesStatueAtPedestal(LIVING_STATUE_ID, false)) return false;
    const y = site.y + PEDESTAL_TOP;
    this.statue = { x: site.x, y, z: site.z, heading: site.rotY, phase: 0, walking: false,
      stage: 'descending', elapsed: 0, returnRequested: false };
    this.statueRoot.visible = true;
    this.halo.visible = this.cross.visible = true;
    this.writeStatue(this.statue, false, 0);
    this.lastPlayer = { x: this.g.player.pos.x, z: this.g.player.pos.z };
    return true;
  }

  returnStatue(): boolean {
    if (!this.statue || this.statue.stage === 'returning' || this.statue.stage === 'ascending') return false;
    this.statue.returnRequested = true;
    if (this.statue.stage === 'following') {
      this.statue.elapsed = 0;
      const site = this.statueSite(), end = site && this.pathEnd(site);
      if (site && end && Math.hypot(this.statue.x - end.x, this.statue.z - end.z) > 120) {
        // Velká vzdálenost je mimo záběr; návrat se zjeví až před podstavcem a dokončí stejný bezpečný oblouk.
        this.statue.x = end.x; this.statue.z = end.z; this.statue.y = end.y; this.statue.heading = site.rotY;
        this.statue.stage = 'ascending';
      } else this.statue.stage = 'returning';
    }
    return true;
  }

  toggleStatue(): boolean { return this.statue ? this.returnStatue() : this.summonStatue(); }

  /** Obnoví původní pomník před odchodem z relace nebo při jejím zahození. */
  restore(): void {
    this.dismissGolem();
    this.statue = null;
    this.statueRoot.visible = false;
    this.halo.visible = this.cross.visible = false;
    this.g.landmarks.setCharlesStatueAtPedestal(LIVING_STATUE_ID, true);
    this.soft.length = 0;
    this.lastPlayer = null;
  }

  update(dt: number): void {
    // Interiéry a metro používají jiné souřadnice kolem počátku; venkovní postavy tam zůstávají zmrazené.
    if (!this.g.outdoors) return;
    this.soft.length = 0;
    const p = this.g.player.pos;
    if (this.lastPlayer && Math.hypot(p.x - this.lastPlayer.x, p.z - this.lastPlayer.z) > 120) {
      if (this.golem) this.relocateNearPlayer(this.golem, GOLEM_RADIUS, GOLEM_HEIGHT, 1);
      if (this.statue?.stage === 'following') this.relocateNearPlayer(this.statue, 0.48, STATUE_HEIGHT, -1);
    }
    this.lastPlayer = { x: p.x, z: p.z };

    if (this.golem) {
      const h = this.g.player.heading, fx = Math.sin(h), fz = Math.cos(h), rx = Math.cos(h), rz = -Math.sin(h);
      const target = { x: p.x + fx * 2.2 + rx * 1.8, z: p.z + fz * 2.2 + rz * 1.8 };
      const gap = Math.hypot(target.x - this.golem.x, target.z - this.golem.z);
      const distance = this.walk(this.golem, target, catchUpSpeed(gap, GOLEM_NEAR_SPEED, MAX_WALK_SPEED), 0.3, GOLEM_RADIUS, GOLEM_HEIGHT, dt);
      this.writeGolem(this.golem, distance > 0.02, distance);
      this.soft.push({ x: this.golem.x, y: this.golem.y, z: this.golem.z, radius: GOLEM_OBSTACLE_RADIUS, trafficRadius: 1.5 });
    }

    const statue = this.statue;
    if (statue) {
      const site = this.statueSite();
      if (!site) return;
      if (statue.stage === 'descending') {
        const before = [statue.x, statue.z] as const;
        statue.elapsed = Math.min(DESCENT_SECONDS, statue.elapsed + Math.max(0, dt));
        this.applyStatuePath(statue, site, statue.elapsed / DESCENT_SECONDS, false);
        const distance = Math.hypot(statue.x - before[0], statue.z - before[1]);
        this.writeStatue(statue, distance > 0.015, distance);
        if (statue.elapsed >= DESCENT_SECONDS) {
          statue.stage = statue.returnRequested ? 'returning' : 'following';
          statue.elapsed = 0;
        }
      } else if (statue.stage === 'ascending') {
        const before = [statue.x, statue.z] as const;
        statue.elapsed = Math.min(ASCENT_SECONDS, statue.elapsed + Math.max(0, dt));
        this.applyStatuePath(statue, site, statue.elapsed / ASCENT_SECONDS, true);
        const distance = Math.hypot(statue.x - before[0], statue.z - before[1]);
        this.writeStatue(statue, distance > 0.015, distance);
        if (statue.elapsed >= ASCENT_SECONDS) {
          // Zobrazíme původní sochu dříve, než skryjeme animovaný model: podstavec nikdy nezůstane prázdný.
          this.g.landmarks.setCharlesStatueAtPedestal(LIVING_STATUE_ID, true);
          this.statueRoot.visible = false;
          this.halo.visible = this.cross.visible = false;
          this.statue = null;
        }
      } else {
        const end = this.pathEnd(site);
        const returning = statue.stage === 'returning';
        const target = returning ? end : {
          x: this.g.player.pos.x - Math.sin(this.g.player.heading) * 4.6,
          z: this.g.player.pos.z - Math.cos(this.g.player.heading) * 4.6,
        };
        const gap = Math.hypot(target.x - statue.x, target.z - statue.z);
        const distance = this.walk(statue, target, catchUpSpeed(gap, STATUE_NEAR_SPEED, MAX_WALK_SPEED),
          returning ? 0.2 : 2.1, 0.48, STATUE_HEIGHT, dt);
        this.writeStatue(statue, distance > 0.02, distance);
        if (returning && Math.hypot(statue.x - end.x, statue.z - end.z) <= 0.32) {
          statue.x = end.x; statue.z = end.z; statue.y = end.y; statue.heading = site.rotY;
          statue.stage = 'ascending'; statue.elapsed = 0;
          this.writeStatue(statue, false, 0);
        }
      }
      if (this.statue) this.soft.push({ x: statue.x, y: statue.y, z: statue.z, radius: STATUE_OBSTACLE_RADIUS, trafficRadius: 0.6 });
    }
  }

  private statueSite() {
    return this.g.landmarks.charlesStatues.find((s) => s.id === LIVING_STATUE_ID) ?? null;
  }

  private pathEnd(site: { x: number; z: number; y: number; rotY: number }): { x: number; z: number; y: number } {
    const forward = STEP_FORWARD + ARC_FORWARD;
    const x = site.x + Math.sin(site.rotY) * forward, z = site.z + Math.cos(site.rotY) * forward;
    return { x, z, y: this.g.collision.groundAt(x, z, Infinity).y };
  }

  private applyStatuePath(statue: StatueActor, site: { x: number; z: number; y: number; rotY: number }, progress: number, reverse: boolean): void {
    const t = reverse ? 1 - progress : progress;
    const end = this.pathEnd(site);
    const pose = statuePathPose(t, site.y + PEDESTAL_TOP, end.y, STEP_FORWARD, ARC_FORWARD);
    statue.x = site.x + Math.sin(site.rotY) * pose.forward;
    statue.z = site.z + Math.cos(site.rotY) * pose.forward;
    statue.y = pose.y;
    statue.heading = site.rotY;
  }

  /** Pomalé přibližování; stěny a vysoké překážky stále řeší běžná městská kolize. */
  private walk(actor: Actor, target: { x: number; z: number }, speed: number, stop: number,
               radius: number, height: number, dt: number): number {
    const step = stepFollower(actor, target, speed, stop, dt);
    const floor = this.g.collision.groundAt(actor.x, actor.z, Infinity).y;
    const resolved = this.g.collision.resolve(step.x, step.z, radius, floor, height);
    const x = resolved.hit ? resolved.x : step.x, z = resolved.hit ? resolved.z : step.z;
    const distance = Math.hypot(x - actor.x, z - actor.z);
    actor.x = x; actor.z = z;
    actor.y = this.g.collision.groundAt(x, z, Infinity).y;
    if (distance > 0.002) actor.heading = step.heading;
    return distance;
  }

  private relocateNearPlayer(actor: Actor, radius: number, height: number, preferredSide: number): void {
    const p = this.g.player.pos;
    const vx = p.x - this.g.camera.position.x, vz = p.z - this.g.camera.position.z;
    const len = Math.hypot(vx, vz);
    const fx = len > 0.1 ? vx / len : Math.sin(this.g.player.heading);
    const fz = len > 0.1 ? vz / len : Math.cos(this.g.player.heading);
    const sx = -fz, sz = fx;
    const attempts = [preferredSide * 18, -preferredSide * 18, preferredSide * 24, -preferredSide * 24, preferredSide * 12, -preferredSide * 12];
    let chosen: { x: number; z: number; y: number } | null = null;
    for (const side of attempts) {
      const x = p.x + sx * side - fx * 2, z = p.z + sz * side - fz * 2;
      const y = this.g.collision.groundAt(x, z, Infinity).y;
      const clear = this.g.collision.resolve(x, z, radius, y, height);
      if (!clear.hit) { chosen = { x, z, y }; break; }
      if (!chosen) chosen = { x: clear.x, z: clear.z, y: this.g.collision.groundAt(clear.x, clear.z, Infinity).y };
    }
    const point = chosen ?? { x: p.x + sx * 18, z: p.z + sz * 18, y: this.g.collision.groundAt(p.x + sx * 18, p.z + sz * 18, Infinity).y };
    actor.x = point.x; actor.z = point.z; actor.y = point.y;
    actor.heading = Math.atan2(p.x - actor.x, p.z - actor.z);
    actor.phase = 0; actor.walking = false;
    if (actor === this.golem) this.writeGolem(actor, false, 0);
    if (actor === this.statue) this.writeStatue(actor as StatueActor, false, 0);
  }

  private writeGolem(actor: Actor, walking: boolean, distance: number): void {
    if (walking && distance > 0) actor.phase = advancePhase(actor.phase, distance, GOLEM_HEIGHT);
    actor.walking = walking;
    this.golemUniforms.uGolemPhase.value = actor.phase;
    this.golemUniforms.uGolemWalk.value = walking ? 1 : 0;
    const impact = walking ? Math.pow(Math.max(0, Math.cos(actor.phase * 2)), 8) : 0;
    // Při dopadu se tělo stáhne k zemi, ale chodidlo nikdy neklesne pod ni.
    this.golemMesh.position.set(actor.x, actor.y + (walking ? (1 - impact) * 0.035 : 0), actor.z);
    this.golemMesh.rotation.y = actor.heading;
  }

  private writeStatue(actor: StatueActor, walking: boolean, distance: number): void {
    if (walking && distance > 0) actor.phase = advancePhase(actor.phase, distance, STATUE_HEIGHT, STATUE_STRIDE);
    actor.walking = walking;
    this.statuePose.set(NEPOMUK_POSE);
    let dip = 0;
    if (walking) {
      poseParams(PIVOTS, ARCHETYPES[MAN].body, { state: STATE.WALK, phase: actor.phase, amp: STATUE_SWING }, this.statueWalkPose);
      for (const i of WALK_PARAMS) this.statuePose[i] = this.statueWalkPose[i];
      dip = this.statueWalkPose[19] * STATUE_LEG;
    }
    const positions = this.statueGeometry.getAttribute('position');
    const normals = this.statueGeometry.getAttribute('normal');
    for (let i = 0; i < positions.count; i++) {
      const o = i * 3;
      this.posePoint[0] = this.statueBasePositions[o]; this.posePoint[1] = this.statueBasePositions[o + 1]; this.posePoint[2] = this.statueBasePositions[o + 2];
      this.poseNormal[0] = this.statueBaseNormals[o]; this.poseNormal[1] = this.statueBaseNormals[o + 1]; this.poseNormal[2] = this.statueBaseNormals[o + 2];
      poseVertexAngles(PIVOTS, this.statueRig.getX(i), this.statuePose, this.posePoint, this.poseNormal);
      positions.setXYZ(i, this.posePoint[0], this.posePoint[1], this.posePoint[2]);
      normals.setXYZ(i, this.poseNormal[0], this.poseNormal[1], this.poseNormal[2]);
    }
    positions.needsUpdate = normals.needsUpdate = true;
    this.statueRoot.position.set(actor.x, actor.y + dip, actor.z);
    this.statueRoot.rotation.y = actor.heading;
  }

  private setStatueAccessories(): void {
    const radius = STATUE_HEAD.headR * 2.6 * NEPOMUK_SCALE;
    for (let i = 0; i < 5; i++) {
      const a = Math.PI * (0.1 + (0.8 * i) / 4);
      _position.set(Math.cos(a) * radius, STATUE_HEAD.headY * NEPOMUK_SCALE + Math.sin(a) * radius,
        STATUE_HEAD.headZ * NEPOMUK_SCALE - 0.05);
      _matrix.compose(_position, _rotation, _scale);
      this.halo.setMatrixAt(i, _matrix);
    }
    this.halo.instanceMatrix.needsUpdate = true;
    const figure: Fig = { arch: MAN, s: 1, x: 0, y: 0, z: 0, pose: [...NEPOMUK_POSE] };
    const left = handOf(figure, 1), right = handOf(figure, -1);
    const mid = left.add(right).multiplyScalar(0.5);
    this.cross.position.set(mid.x * NEPOMUK_SCALE, mid.y * NEPOMUK_SCALE,
      (mid.z + 0.13) * NEPOMUK_SCALE);
    this.cross.scale.setScalar(NEPOMUK_SCALE * 0.72);
  }
}
