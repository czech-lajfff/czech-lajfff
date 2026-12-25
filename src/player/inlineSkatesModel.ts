import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { applyLampLight } from '../world/lampLight';

/** Small, unbranded four-wheel skates sized to the player's ankle bones. */
export function inlineSkatesModel(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const coloured = (geometry: THREE.BufferGeometry, colour: number) => {
    const c = new THREE.Color(colour), n = geometry.attributes.position.count, rgb = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) c.toArray(rgb, i * 3);
    geometry.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
    parts.push(geometry);
  };

  // Shell, padded ankle cuff, tongue and two low-profile rails; z+ is the direction the avatar faces.
  coloured(new THREE.BoxGeometry(0.12, 0.065, 0.255).translate(0, -0.005, 0.005), 0x394751);
  coloured(new THREE.BoxGeometry(0.11, 0.09, 0.12).translate(0, 0.06, -0.065), 0x52636c);
  coloured(new THREE.BoxGeometry(0.04, 0.045, 0.115).translate(0, 0.035, 0.075), 0x9ba9aa);
  for (const x of [-0.052, 0.052]) {
    coloured(new THREE.BoxGeometry(0.016, 0.021, 0.30).translate(x, -0.055, 0), 0xb7bdba);
  }
  for (const z of [-0.025, 0.025, 0.075]) {
    coloured(new THREE.BoxGeometry(0.098, 0.012, 0.014).translate(0, 0.057, z), 0xd5d3c8);
  }
  for (let i = 0; i < 4; i++) {
    const z = -0.105 + i * 0.07;
    // Polyurethane wheels, transverse axles: one row, not a side-by-side quad setup.
    coloured(new THREE.CylinderGeometry(0.045, 0.045, 0.037, 12).rotateZ(Math.PI / 2).translate(0, -0.025, z), 0x858d90);
    coloured(new THREE.CylinderGeometry(0.014, 0.014, 0.039, 10).rotateZ(Math.PI / 2).translate(0, -0.025, z), 0xc58b45);
  }

  const merged = mergeGeometries(parts, false);
  if (!merged) throw new Error('Inline skate geometry could not be merged');
  merged.computeVertexNormals();
  return merged;
}

export function inlineSkatesMaterial(): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.76, metalness: 0.08 });
  applyLampLight(material, 'object');
  return material;
}
