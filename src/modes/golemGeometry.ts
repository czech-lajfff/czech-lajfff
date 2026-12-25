import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Výška modelu od paty k temeni, v metrech. */
export const GOLEM_HEIGHT = 5.4;

const CLAY = 0x896747;
const CLAY_LIGHT = 0x987650;
const CLAY_DARK = 0x634a35;
const SOCKET = 0x30251f;

type RigPart = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
type Point = readonly [number, number, number];

interface Piece {
  geometry: THREE.BufferGeometry;
  part: RigPart;
  pivot: Point;
  color: number;
}

const _axis = new THREE.Vector3(0, 1, 0);

function noise(x: number, y: number, z: number, seed: number): number {
  return Math.sin(x * 7.13 + y * 4.71 + z * 5.37 + seed * 9.17)
    * Math.cos(x * 3.91 - y * 8.23 + z * 2.81 + seed * 2.39);
}

/** Jednoduchá nepravidelnost povrchu, pevná pro každé místo modelu. */
function roughen(g: THREE.BufferGeometry, strength: number, seed: number): THREE.BufferGeometry {
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const n = noise(x, y, z, seed);
    const r = 1 + strength * (0.55 * n + 0.25 * Math.sin(x * 11 + z * 7 + seed));
    p.setXYZ(i, x * r, y * r, z * r);
  }
  p.needsUpdate = true;
  g.computeVertexNormals();
  return g;
}

function line(a: Point, b: Point, radiusA: number, radiusB = radiusA, sides = 9): THREE.BufferGeometry {
  const from = new THREE.Vector3(...a), to = new THREE.Vector3(...b);
  const delta = to.clone().sub(from), length = delta.length();
  const geo = roughen(new THREE.CylinderGeometry(radiusB, radiusA, length, sides, 3, false), 0.035, a[0] + a[1] * 3 + b[2]);
  geo.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(_axis, delta.normalize()));
  geo.translate((from.x + to.x) / 2, (from.y + to.y) / 2, (from.z + to.z) / 2);
  return geo;
}

function ellipsoid(center: Point, scale: Point, part: RigPart, pivot: Point, color = CLAY,
                   segments = 12, rings = 8, roughness = 0.045, seed = 1): Piece {
  const geo = roughen(new THREE.SphereGeometry(1, segments, rings), roughness, seed);
  geo.scale(scale[0], scale[1], scale[2]).translate(center[0], center[1], center[2]);
  geo.computeVertexNormals();
  return { geometry: geo, part, pivot, color };
}

function segment(a: Point, b: Point, ra: number, rb: number, part: RigPart, pivot: Point,
                 color = CLAY, sides = 10): Piece {
  return { geometry: line(a, b, ra, rb, sides), part, pivot, color };
}

function torso(): THREE.BufferGeometry {
  // Široký trup bez oděvu: nestejnoměrné hliněné prstence od břicha k ramenům.
  const rings: readonly (readonly [number, number, number, number])[] = [
    [1.38, 0.57, 0.39, -0.015], [1.62, 0.68, 0.44, 0], [2.12, 0.71, 0.46, 0.01],
    [2.62, 0.77, 0.48, 0], [3.12, 0.84, 0.49, -0.015], [3.52, 0.99, 0.46, -0.02],
    [3.82, 1.04, 0.42, -0.015], [4.02, 0.86, 0.36, 0],
  ];
  const sides = 20, vertices: number[] = [], indices: number[] = [];
  for (let r = 0; r < rings.length; r++) {
    const [y, rx, rz, zc] = rings[r];
    for (let i = 0; i < sides; i++) {
      const a = i / sides * Math.PI * 2;
      const n = noise(Math.cos(a), y, Math.sin(a), r + 7);
      const rough = 1 + 0.035 * n + 0.012 * Math.sin(3 * a + r * 1.7);
      vertices.push(Math.sin(a) * rx * rough, y + 0.018 * n, zc + Math.cos(a) * rz * rough);
    }
  }
  for (let r = 0; r < rings.length - 1; r++) {
    for (let i = 0; i < sides; i++) {
      const a = r * sides + i, b = r * sides + (i + 1) % sides, c = a + sides, d = b + sides;
      indices.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

function crack(points: Point[], radius = 0.018): THREE.BufferGeometry {
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p))),
    Math.max(5, points.length * 2), radius, 4, false);
}

function applyPart(g: THREE.BufferGeometry, part: RigPart, pivot: Point, hex: number): THREE.BufferGeometry {
  const geo = g.index ? g.toNonIndexed() : g;
  if (geo !== g) g.dispose();
  const pos = geo.getAttribute('position');
  const tint = new THREE.Color(hex);
  const colors = new Float32Array(pos.count * 3);
  const rig = new Float32Array(pos.count * 4);
  for (let i = 0; i < pos.count; i++) {
    tint.toArray(colors, i * 3);
    rig.set([part, pivot[0], pivot[1], pivot[2]], i * 4);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setAttribute('aGolemRig', new THREE.Float32BufferAttribute(rig, 4));
  geo.deleteAttribute('uv');
  return geo;
}

/**
 * Vlastní hliněný golem. Všechny tvary včetně prohlubní, znaménka a prasklin jsou sloučené do jednoho meshe;
 * každá končetina má kód a pivot pro pomalé kývání ve vertex shaderu. Model nemá lidský střih ani doplňky.
 */
export function buildGolemGeometry(): THREE.BufferGeometry {
  const pieces: Piece[] = [];
  const fixed: Point = [0, 0, 0];
  pieces.push({ geometry: torso(), part: 0, pivot: fixed, color: CLAY });

  // Hrudní oblouky a široká, hliněná záda/ramena.
  pieces.push(ellipsoid([0, 3.63, -0.015], [0.95, 0.39, 0.45], 0, fixed, CLAY_LIGHT, 14, 9, 0.055, 11));
  pieces.push(ellipsoid([0, 1.55, 0], [0.68, 0.38, 0.44], 0, fixed, CLAY, 12, 8, 0.05, 12));
  pieces.push(segment([0, 3.86, 0], [0, 4.49, 0], 0.27, 0.23, 0, fixed, CLAY_LIGHT, 12));

  // Hlava bez vlasů: těžká čelist, hluboko vsazené oči a výrazné obočí z téže hlíny.
  pieces.push(ellipsoid([0, 4.80, 0.035], [0.39, 0.43, 0.34], 0, fixed, CLAY, 16, 11, 0.045, 17));
  pieces.push(ellipsoid([0, 4.57, 0.085], [0.34, 0.23, 0.32], 0, fixed, CLAY_LIGHT, 14, 9, 0.05, 18));
  pieces.push(ellipsoid([0, 4.69, 0.345], [0.10, 0.18, 0.125], 0, fixed, CLAY_LIGHT, 10, 7, 0.025, 19));
  for (const side of [-1, 1]) {
    pieces.push(ellipsoid([side * 0.155, 4.84, 0.326], [0.105, 0.073, 0.042], 0, fixed, SOCKET, 10, 6, 0.01, 20 + side));
    pieces.push(segment([side * 0.28, 4.94, 0.305], [side * 0.04, 4.955, 0.355], 0.065, 0.052, 0, fixed, CLAY_LIGHT, 8));
  }
  // Jednoduchá hliněná destička s vyrytým znakem šému na čele (nikoli převzatý obrázek či postava).
  pieces.push(ellipsoid([0, 5.125, 0.292], [0.105, 0.13, 0.047], 0, fixed, CLAY_DARK, 9, 6, 0.015, 25));
  pieces.push(segment([-0.035, 5.17, 0.338], [0.035, 5.08, 0.339], 0.012, 0.012, 0, fixed, CLAY_LIGHT, 5));
  pieces.push(segment([0, 5.18, 0.338], [0.008, 5.075, 0.34], 0.010, 0.010, 0, fixed, CLAY_LIGHT, 5));
  // Úzká, tmavá štěrbina úst.
  pieces.push(segment([-0.13, 4.52, 0.337], [0.12, 4.51, 0.338], 0.014, 0.012, 0, fixed, CLAY_DARK, 5));

  // Silné nohy s těžkými chodidly; krátké holeně a široké prsty.
  for (const side of [-1, 1]) {
    const x = side * 0.49, hip: Point = [x, 1.60, 0], knee: Point = [side * 0.52, 0.91, 0.025];
    const ankle: Point = [side * 0.53, 0.22, 0.055];
    const hipPivot: Point = [x, 1.58, 0];
    const kneePivot: Point = [knee[0], knee[1], knee[2]];
    const upper = (side === 1 ? 5 : 7) as RigPart, lower = (side === 1 ? 6 : 8) as RigPart;
    pieces.push(ellipsoid(hip, [0.39, 0.42, 0.38], upper, hipPivot, CLAY, 12, 8, 0.055, 31 + side));
    pieces.push(segment([x, 1.53, 0], knee, 0.37, 0.29, upper, hipPivot, CLAY, 10));
    pieces.push(ellipsoid(knee, [0.30, 0.30, 0.31], lower, kneePivot, CLAY_LIGHT, 11, 7, 0.06, 34 + side));
    pieces.push(segment(knee, ankle, 0.29, 0.23, lower, kneePivot, CLAY, 9));
    pieces.push(ellipsoid([side * 0.53, 0.17, 0.27], [0.34, 0.18, 0.52], lower, kneePivot, CLAY_LIGHT, 12, 7, 0.055, 39 + side));
    for (let toe = -1; toe <= 1; toe++) {
      pieces.push(ellipsoid([side * 0.53 + toe * 0.18, 0.12, 0.62], [0.15, 0.115, 0.22], lower, kneePivot, CLAY, 8, 5, 0.05, 43 + toe));
    }
  }

  // Dlouhé paže s těžkými klouby a rukama; lokty se při kroku nepatrně zpožďují.
  for (const side of [-1, 1]) {
    const shoulder: Point = [side * 0.94, 3.82, 0], elbow: Point = [side * 1.22, 2.67, 0.035];
    const wrist: Point = [side * 1.34, 1.27, 0.12];
    const upperPivot: Point = [side * 0.94, 3.82, 0], lowerPivot: Point = [side * 1.22, 2.67, 0.035];
    const upper = (side === 1 ? 1 : 3) as RigPart, lower = (side === 1 ? 2 : 4) as RigPart;
    pieces.push(ellipsoid(shoulder, [0.40, 0.39, 0.42], upper, upperPivot, CLAY_LIGHT, 12, 8, 0.055, 51 + side));
    pieces.push(segment(shoulder, elbow, 0.36, 0.27, upper, upperPivot, CLAY, 10));
    pieces.push(ellipsoid(elbow, [0.29, 0.29, 0.30], lower, lowerPivot, CLAY, 11, 7, 0.05, 53 + side));
    pieces.push(segment(elbow, wrist, 0.27, 0.21, lower, lowerPivot, CLAY_LIGHT, 9));
    pieces.push(ellipsoid([side * 1.35, 0.99, 0.17], [0.34, 0.36, 0.30], lower, lowerPivot, CLAY, 11, 7, 0.05, 56 + side));
    for (let finger = -1; finger <= 1; finger++) {
      pieces.push(ellipsoid([side * 1.35 + finger * 0.16, 0.73, 0.22], [0.105, 0.20, 0.115], lower, lowerPivot, CLAY_LIGHT, 8, 5, 0.04, 60 + finger));
    }
    pieces.push(ellipsoid([side * 1.08, 0.98, 0.21], [0.14, 0.22, 0.13], lower, lowerPivot, CLAY, 8, 5, 0.05, 64 + side));
  }

  // Praskliny jsou mělké, tmavší hliněné rýhy v přední ploše trupu a na pažích.
  const cracks: Point[][] = [
    [[-0.52, 3.53, 0.28], [-0.42, 3.36, 0.39], [-0.48, 3.18, 0.405], [-0.32, 3.02, 0.445]],
    [[0.38, 3.31, 0.40], [0.29, 3.15, 0.45], [0.39, 2.98, 0.455], [0.27, 2.79, 0.463]],
    [[-0.14, 2.71, 0.455], [-0.04, 2.54, 0.468], [-0.15, 2.36, 0.456]],
    [[0.92, 3.56, 0.34], [1.04, 3.39, 0.33], [0.99, 3.22, 0.35]],
    [[-0.23, 4.71, 0.32], [-0.16, 4.65, 0.37], [-0.21, 4.59, 0.37]],
  ];
  for (const [i, path] of cracks.entries()) pieces.push({ geometry: crack(path, i < 3 ? 0.019 : 0.013), part: 0, pivot: fixed, color: CLAY_DARK });

  const geometries = pieces.map((p) => applyPart(p.geometry, p.part, p.pivot, p.color));
  const merged = mergeGeometries(geometries, false);
  for (const g of geometries) g.dispose();
  if (!merged) throw new Error('Nepodařilo se sloučit geometrii golema.');
  merged.computeVertexNormals();
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  if (merged.boundingSphere) merged.boundingSphere.radius += 0.4;
  return merged;
}

/** Trojúhelníky hlavního meshe; rozpočet golema je jeden model do 6 000 trojúhelníků. */
export function golemTriangleCount(g: THREE.BufferGeometry): number {
  return g.index ? g.index.count / 3 : g.getAttribute('position').count / 3;
}
