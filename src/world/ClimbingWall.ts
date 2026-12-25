import * as THREE from 'three';
import { applyLampLight } from './lampLight';
import { applySnow } from './surfaceWeather';
import type { WorldStream } from './WorldStream';
import type { Collision } from './Collision';
import { STRAHOV_CLIMBING_WALL } from '../data/climbingSites';
import { WALL_CLIMB_ROUTES } from '../sports/climbingLogic';
import { holdScale, holdYaw, routeLane, wallFaceOffset, type ClimbHold, type ClimbRoute } from '../sports/climbingLogic';

const HOLD_COLOURS = [0xc84c42, 0xd69a3b, 0x3f8d9a, 0x78924b, 0x80609a, 0x3f9b7c];
const LINE = new THREE.LineBasicMaterial({ color: '#586368', transparent: true, opacity: 0.62 });
const ROPE = new THREE.MeshStandardMaterial({ color: '#e79b32', roughness: 0.8 });
/** body lana, stěny jeho průřezu a poloměr (m) */
const ROPE_POINTS = 14, ROPE_SIDES = 6, ROPE_RADIUS = 0.0055;
const UP = new THREE.Vector3(0, 1, 0), along = new THREE.Vector3(), across = new THREE.Vector3(), over = new THREE.Vector3();
LINE.userData.shared = true;
ROPE.userData.shared = true;

function surface(height: number, y: number): number {
  return wallFaceOffset(y, height, STRAHOV_CLIMBING_WALL.overhang, 3.6);
}

function wallPrism(): THREE.BufferGeometry {
  const { width, height, overhang } = STRAHOV_CLIMBING_WALL;
  const vertical = 3.6, depth = 0.18;
  const profile: Array<[number, number]> = [[0, 0], [vertical, 0], [height, overhang]];
  const positions: number[] = [];
  const addQuad = (a: [number, number, number], b: [number, number, number], c: [number, number, number], d: [number, number, number]) => {
    positions.push(...a, ...b, ...c, ...a, ...c, ...d);
  };
  for (let i = 0; i < profile.length - 1; i++) {
    const [y0, z0] = profile[i]!, [y1, z1] = profile[i + 1]!;
    addQuad([-width / 2, y0, z0], [width / 2, y0, z0], [width / 2, y1, z1], [-width / 2, y1, z1]);
    addQuad([width / 2, y0, z0 - depth], [-width / 2, y0, z0 - depth], [-width / 2, y1, z1 - depth], [width / 2, y1, z1 - depth]);
    addQuad([-width / 2, y0, z0 - depth], [-width / 2, y0, z0], [-width / 2, y1, z1], [-width / 2, y1, z1 - depth]);
    addQuad([width / 2, y0, z0], [width / 2, y0, z0 - depth], [width / 2, y1, z1 - depth], [width / 2, y1, z1]);
  }
  addQuad([-width / 2, 0, 0], [width / 2, 0, 0], [width / 2, 0, -depth], [-width / 2, 0, -depth]);
  addQuad([-width / 2, height, overhang], [width / 2, height, overhang], [width / 2, height, overhang - depth], [-width / 2, height, overhang - depth]);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  return geometry;
}

function panelSeams(): THREE.BufferGeometry {
  const { width, height } = STRAHOV_CLIMBING_WALL;
  const p: number[] = [];
  const line = (a: [number, number, number], b: [number, number, number]) => p.push(...a, ...b);
  for (let y = 1; y < height; y += 1) {
    const z = surface(height, y) + 0.006;
    line([-width / 2, y, z], [width / 2, y, z]);
  }
  for (let x = -width / 2 + 1.15; x < width / 2; x += 1.15) {
    for (let y = 0; y < height; y += 0.5) {
      const y1 = Math.min(height, y + 0.5);
      line([x, y, surface(height, y) + 0.007], [x, y1, surface(height, y1) + 0.007]);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  return geometry;
}

function instanceMatrix(x: number, y: number, z: number, sx: number, sy: number, sz: number, yaw: number): THREE.Matrix4 {
  return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), new THREE.Vector3(sx, sy, sz));
}

/** Presky na linii cesty po 1,2 m a slaňák nahoře: tudy vede lano podél převislé stěny. */
export function ropeAnchors(route: ClimbRoute): THREE.Vector3[] {
  const { height, overhang } = STRAHOV_CLIMBING_WALL, x = routeLane(route), out: THREE.Vector3[] = [];
  for (let y = 2; y < height - 0.8; y += 1.2) out.push(new THREE.Vector3(x, y, surface(height, y) + 0.05));
  out.push(new THREE.Vector3(x, height - 0.16, overhang + 0.04));
  return out;
}

function allWallHolds(): Array<{ point: ClimbHold; route: number; index: number; start: boolean }> {
  const holds: Array<{ point: ClimbHold; route: number; index: number; start: boolean }> = [];
  WALL_CLIMB_ROUTES.forEach((route, routeIndex) => {
    for (const limb of ['leftHand', 'rightHand', 'leftFoot', 'rightFoot'] as const)
      holds.push({ point: route.initial[limb], route: routeIndex, index: holds.length, start: true });
    for (const [i, move] of route.moves.entries()) holds.push({ point: move.hold, route: routeIndex, index: i, start: false });
  });
  return holds;
}

function disposeObject(root: THREE.Object3D): void {
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh) && !(o instanceof THREE.Line)) return;
    const mesh = o as THREE.Mesh | THREE.Line;
    if (!mesh.geometry.userData.shared) mesh.geometry.dispose();
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    materials.forEach((m) => { if (!m.userData.shared) m.dispose(); });
    if (mesh instanceof THREE.InstancedMesh) mesh.dispose();
  });
}

/** Streamed, anonymous model for the mapped outdoor wall; all holds share one instanced draw. */
export class ClimbingWall {
  private lod?: THREE.LOD;
  private group?: THREE.Group;
  private rope?: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private readonly tile: { tx: number; tz: number };
  private readonly key: string;

  constructor(private readonly scene: THREE.Scene, world: WorldStream, private readonly collision: Collision) {
    const size = world.manifest.tileSize;
    this.tile = { tx: Math.floor(STRAHOV_CLIMBING_WALL.x / size), tz: Math.floor(STRAHOV_CLIMBING_WALL.z / size) };
    this.key = `climbing-wall:${this.tile.tx},${this.tile.tz}`;
    world.onTileLoaded.push((tile) => {
      if (tile.tx === this.tile.tx && tile.tz === this.tile.tz && !this.group) this.build();
    });
    world.onTileUnloaded.push((tile) => {
      if (tile.tx === this.tile.tx && tile.tz === this.tile.tz) this.clear();
    });
    if (world.tilesNear(STRAHOV_CLIMBING_WALL.x, STRAHOV_CLIMBING_WALL.z, 1).length) this.build();
  }

  setRope(points: readonly THREE.Vector3[] | null): void {
    const rope = this.rope;
    if (!rope) return;
    if (!points || points.length < 2) { rope.visible = false; return; }
    rope.visible = true;
    const at = rope.geometry.getAttribute('position') as THREE.BufferAttribute, normal = rope.geometry.getAttribute('normal') as THREE.BufferAttribute;
    const n = Math.min(points.length, ROPE_POINTS), origin = this.lod!.position;
    for (let i = 0; i < n; i++) {
      const p = points[i]!;
      along.subVectors(points[Math.min(n - 1, i + 1)]!, points[Math.max(0, i - 1)]!).normalize();
      across.crossVectors(along, Math.abs(along.y) > 0.9 ? over.set(1, 0, 0) : UP).normalize();
      over.crossVectors(across, along);
      for (let k = 0; k < ROPE_SIDES; k++) {
        const angle = k / ROPE_SIDES * Math.PI * 2, c = Math.cos(angle), s = Math.sin(angle), v = i * ROPE_SIDES + k;
        const nx = across.x * c + over.x * s, ny = across.y * c + over.y * s, nz = across.z * c + over.z * s;
        normal.setXYZ(v, nx, ny, nz);
        at.setXYZ(v, p.x - origin.x + nx * ROPE_RADIUS, p.y - origin.y + ny * ROPE_RADIUS, p.z - origin.z + nz * ROPE_RADIUS);
      }
    }
    at.needsUpdate = normal.needsUpdate = true;
    rope.geometry.setDrawRange(0, (n - 1) * ROPE_SIDES * 6);
  }

  private build(): void {
    const site = STRAHOV_CLIMBING_WALL;
    const baseY = this.collision.terrain.heightAt(site.x, site.z);
    const lod = new THREE.LOD();
    lod.name = 'climbing-wall';
    lod.position.set(site.x, baseY, site.z);
    const group = new THREE.Group();
    group.name = 'climbing-wall-detail';

    const wallMat = new THREE.MeshStandardMaterial({ color: '#b8beb9', roughness: 0.88, flatShading: true, side: THREE.DoubleSide });
    applySnow(wallMat);
    applyLampLight(wallMat, 'object');
    const panel = new THREE.Mesh(wallPrism(), wallMat);
    panel.castShadow = true;
    panel.receiveShadow = true;
    group.add(panel);
    const seam = new THREE.LineSegments(panelSeams(), LINE);
    group.add(seam);

    const holdData = allWallHolds();
    const holds = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0),
      new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.52, flatShading: true }), holdData.length);
    applySnow(holds.material as THREE.MeshStandardMaterial);
    applyLampLight(holds.material as THREE.MeshStandardMaterial, 'object');
    holdData.forEach(({ point, route, index }, i) => {
      const color = new THREE.Color(HOLD_COLOURS[route]!);
      holds.setMatrixAt(i, instanceMatrix(point.x, point.y, point.z, ...holdScale(point.size), holdYaw(index, route)));
      holds.setColorAt(i, color);
    });
    holds.instanceMatrix.needsUpdate = true;
    if (holds.instanceColor) holds.instanceColor.needsUpdate = true;
    holds.name = 'climbing-wall-holds';
    holds.castShadow = true;
    group.add(holds);

    const rings = WALL_CLIMB_ROUTES.map(ropeAnchors);
    const anchors = new THREE.InstancedMesh(new THREE.TorusGeometry(0.075, 0.018, 5, 14),
      new THREE.MeshStandardMaterial({ color: '#9c9c91', metalness: 0.58, roughness: 0.42 }), rings.flat().length);
    let ring = 0;
    for (const line of rings) line.forEach((p, i) => {
      const size = i === line.length - 1 ? 1 : 0.4;
      anchors.setMatrixAt(ring++, instanceMatrix(p.x, p.y, p.z, size, size, size, i === line.length - 1 ? 0 : Math.PI / 2));
    });
    anchors.instanceMatrix.needsUpdate = true;
    anchors.name = 'climbing-wall-anchors';
    anchors.castShadow = true;
    group.add(anchors);

    const plaques = new THREE.InstancedMesh(new THREE.BoxGeometry(0.34, 0.21, 0.055),
      new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.68 }), WALL_CLIMB_ROUTES.length);
    const usable = site.width - 0.8;
    WALL_CLIMB_ROUTES.forEach((route, i) => {
      const x = -usable / 2 + usable * i / (WALL_CLIMB_ROUTES.length - 1);
      plaques.setMatrixAt(i, instanceMatrix(x, 0.22, 0.14, 1, 1, 1, 0));
      plaques.setColorAt(i, new THREE.Color(HOLD_COLOURS[i]!));
    });
    plaques.instanceMatrix.needsUpdate = true;
    if (plaques.instanceColor) plaques.instanceColor.needsUpdate = true;
    group.add(plaques);

    // Modular padded landing strip: the boulder room uses the deeper, continuous mat.
    const pad = new THREE.InstancedMesh(new THREE.BoxGeometry(1.48, 0.16, 1.05),
      new THREE.MeshStandardMaterial({ color: '#789ca1', roughness: 0.94, emissive: '#233f42', emissiveIntensity: 0.2 }), 3);
    for (let i = 0; i < 3; i++) {
      const x = (i - 1) * 1.42;
      pad.setMatrixAt(i, instanceMatrix(x, 0.08, 0.72, 1, 1, 1, 0));
      pad.setColorAt(i, new THREE.Color(i === 1 ? '#d1e0df' : '#bacfd0'));
    }
    pad.instanceMatrix.needsUpdate = true;
    if (pad.instanceColor) pad.instanceColor.needsUpdate = true;
    pad.name = 'climbing-wall-pad';
    pad.receiveShadow = true;
    group.add(pad);

    const ropeGeometry = new THREE.BufferGeometry(), strip: number[] = [];
    for (const name of ['position', 'normal']) ropeGeometry.setAttribute(name, new THREE.Float32BufferAttribute(new Float32Array(ROPE_POINTS * ROPE_SIDES * 3), 3));
    for (let i = 0; i + 1 < ROPE_POINTS; i++) for (let k = 0; k < ROPE_SIDES; k++) {
      const a = i * ROPE_SIDES + k, b = i * ROPE_SIDES + (k + 1) % ROPE_SIDES;
      strip.push(a, b, a + ROPE_SIDES, b, b + ROPE_SIDES, a + ROPE_SIDES);
    }
    ropeGeometry.setIndex(strip);
    const rope = new THREE.Mesh(ropeGeometry, ROPE);
    rope.name = 'climbing-wall-rope';
    rope.frustumCulled = false;
    rope.visible = false;
    group.add(rope);

    const empty = new THREE.Group();
    lod.addLevel(group, 0);
    lod.addLevel(empty, 130);
    this.scene.add(lod);
    this.lod = lod;
    this.group = group;
    this.rope = rope;
    this.collision.addSegs(this.key, [{ ax: site.x - site.width / 2, bx: site.x + site.width / 2,
      az: site.z, bz: site.z, base: baseY, top: baseY + site.height, id: -1 }]);
  }

  private clear(): void {
    if (this.lod) this.scene.remove(this.lod);
    if (this.group) disposeObject(this.group);
    this.collision.removeTile(this.key);
    this.lod = undefined;
    this.group = undefined;
    this.rope = undefined;
  }
}
