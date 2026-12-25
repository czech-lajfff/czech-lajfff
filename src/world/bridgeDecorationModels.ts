import * as THREE from 'three';
import type { BridgeLampDesign } from './bridgeDecorationLayout';

const iron = new THREE.MeshStandardMaterial({ color: '#33413b', roughness: 0.62, metalness: 0.72 });
const brass = new THREE.MeshStandardMaterial({ color: '#b59a51', roughness: 0.52, metalness: 0.82 });
const glass = new THREE.MeshStandardMaterial({ color: '#c9c5a5', roughness: 0.32, metalness: 0.08 });
const relief = new THREE.MeshStandardMaterial({ color: '#776c5c', roughness: 0.88, metalness: 0.02 });

function add(root: THREE.Group, geometry: THREE.BufferGeometry, material: THREE.Material, x = 0, y = 0, z = 0): void {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  root.add(mesh);
}

function cylinder(root: THREE.Group, top: number, bottom: number, height: number, y: number, material: THREE.Material, sides = 6): void {
  add(root, new THREE.CylinderGeometry(top, bottom, height, sides, 1), material, 0, y);
}

function rod(root: THREE.Group, a: THREE.Vector3, b: THREE.Vector3, radius: number, material: THREE.Material, sides = 4): void {
  const d = b.clone().sub(a);
  const g = new THREE.CylinderGeometry(radius * 0.7, radius, d.length(), sides, 1, true);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()));
  add(root, g, material, (a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
}

function cechLamp(lod: number): THREE.Group {
  const g = new THREE.Group();
  add(g, new THREE.BoxGeometry(0.52, 0.13, 0.52), iron, 0, 0.09);
  cylinder(g, 0.13, 0.22, 0.44, 0.37, iron, 4);
  cylinder(g, 0.063, 0.11, 3.32, 2.25, iron, 6);
  cylinder(g, 0.13, 0.13, 0.12, 3.88, brass, 8);
  if (lod === 0) {
    // The flower basket and twin arms read as Art Nouveau candelabra;
    // individual masks and reliefs of uncertain authorship are intentionally omitted.
    cylinder(g, 0.25, 0.14, 0.16, 1.15, iron, lod === 0 ? 8 : 6);
    cylinder(g, 0.16, 0.21, 0.10, 1.28, brass, lod === 0 ? 8 : 6);
    if (lod === 0) {
      for (let i = 0; i < 8; i++) {
        const a = i * Math.PI / 4;
        rod(g, new THREE.Vector3(0, 1.32, 0), new THREE.Vector3(Math.cos(a) * 0.21, 1.18, Math.sin(a) * 0.21), 0.018, iron, 3);
      }
    }
    for (const side of [-1, 1]) {
      const end = new THREE.Vector3(side * 0.43, 4.11, 0);
      rod(g, new THREE.Vector3(0, 3.88, 0), new THREE.Vector3(side * 0.26, 4.05, 0), 0.037, iron);
      rod(g, new THREE.Vector3(side * 0.26, 4.05, 0), end, 0.03, iron);
      add(g, new THREE.SphereGeometry(0.17, lod === 0 ? 8 : 6, lod === 0 ? 6 : 4), glass, end.x, 4.26, end.z);
      add(g, new THREE.CylinderGeometry(0.14, 0.19, 0.10, 6, 1), iron, end.x, 4.44, end.z);
      add(g, new THREE.ConeGeometry(0.22, 0.18, 6), iron, end.x, 4.57, end.z);
    }
  } else if (lod === 1) {
    // At 500 m retain only the twin-arm silhouette, without small tracery or the basket.
    add(g, new THREE.BoxGeometry(0.72, 0.055, 0.055), iron, 0, 4.08, 0);
    for (const side of [-1, 1]) {
      add(g, new THREE.SphereGeometry(0.16, 4, 3), glass, side * 0.34, 4.29, 0);
      add(g, new THREE.ConeGeometry(0.19, 0.15, 4), iron, side * 0.34, 4.45, 0);
    }
  } else {
    add(g, new THREE.SphereGeometry(0.20, 4, 2), glass, 0, 4.13, 0);
  }
  cylinder(g, 0.12, 0.08, 0.24, 4.75, brass, lod === 0 ? 6 : 4);
  if (lod === 0) {
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4;
      const ray = new THREE.BoxGeometry(0.025, 0.42, 0.025).translate(0, 0.2, 0);
      ray.rotateZ(a);
      add(g, ray, brass, 0, 4.82, 0);
    }
  }
  return g;
}

function legiiLion(root: THREE.Group, lod: number): void {
  const detail = lod === 0;
  // Heraldic animal silhouette, with no portrait likeness or direct copy of a specific casting.
  const body = detail ? new THREE.IcosahedronGeometry(0.34, 0) : new THREE.OctahedronGeometry(0.34, 0);
  const head = detail ? new THREE.IcosahedronGeometry(0.19, 0) : new THREE.OctahedronGeometry(0.19, 0);
  add(root, body.scale(1.3, 0.72, 0.70), brass, 0, 8.04, 0.02);
  add(root, head.scale(0.9, 1.0, 0.82), brass, 0.30, 8.26, 0.07);
  if (detail) add(root, new THREE.IcosahedronGeometry(0.12, 0).scale(1, 0.7, 0.8), iron, 0.31, 8.28, 0.22);
  if (!detail) return;
  for (const x of [-0.28, 0.18]) for (const z of [-0.10, 0.16]) {
    const leg = new THREE.CylinderGeometry(0.065, 0.08, 0.42, 4, 1);
    leg.rotateZ(x < 0 ? 0.12 : -0.12);
    add(root, leg, brass, x, 7.83, z);
  }
  rod(root, new THREE.Vector3(-0.38, 8.16, -0.08), new THREE.Vector3(-0.60, 8.35, -0.04), 0.055, brass, 4);
  add(root, new THREE.SphereGeometry(0.065, 5, 3), brass, -0.60, 8.35, -0.04);
}

function legiiLamp(lod: number): THREE.Group {
  const g = new THREE.Group();
  add(g, new THREE.BoxGeometry(0.57, 0.18, 0.57), iron, 0, 0.10, 0);
  cylinder(g, 0.17, 0.28, 0.75, 0.55, iron, 6);
  cylinder(g, 0.065, 0.13, 6.30, 4.08, iron, 6);
  cylinder(g, 0.21, 0.20, 0.18, 7.34, brass, 8);
  if (lod === 0) {
    // A broad panel suggests the candelabrum relief; craft and plant motifs remain anonymous shallow facets.
    add(g, new THREE.BoxGeometry(0.42, 0.52, 0.075), relief, 0, 0.83, 0.24);
    add(g, new THREE.IcosahedronGeometry(0.13, 0).scale(0.85, 1.0, 0.22), brass, 0, 0.86, 0.29);
    cylinder(g, 0.29, 0.29, 0.12, 7.55, iron, 12);
  }
  // The ring, lion and foot are simple heraldic volumes; distant LODs omit modeled limbs.
  const ring = new THREE.TorusGeometry(0.43, 0.037, lod === 0 ? 5 : 2, lod === 0 ? 12 : 6);
  add(g, ring, brass, 0, 8.05, 0.12);
  legiiLion(g, lod);
  return g;
}

/** Generic candelabrum models based on documented silhouettes, not copies of photographs or specific reliefs. */
export function bridgeLampModel(design: Exclude<BridgeLampDesign, 'manes'>, lod: 0 | 1 | 2): THREE.Group {
  return design === 'cech' ? cechLamp(lod) : legiiLamp(lod);
}
