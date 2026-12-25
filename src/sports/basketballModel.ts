import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { applyLampLight } from '../world/lampLight';
import { BASKETBALL_BALL_RADIUS } from './basketballRules';

const ORANGE = new THREE.Color('#e87522'), SEAM = new THREE.Color('#26201d');

function painted(geometry: THREE.BufferGeometry, color: THREE.Color): THREE.BufferGeometry {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  g.deleteAttribute('uv');
  const position = g.getAttribute('position'), colors = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i++) colors.set([color.r, color.g, color.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

/** Nízkopolygonový míč s tříosými kanály; vše je ve vrcholových barvách v jediném draw callu. */
export function basketballModel(): THREE.Mesh {
  const radius = BASKETBALL_BALL_RADIUS;
  const parts: THREE.BufferGeometry[] = [painted(new THREE.SphereGeometry(radius, 28, 20), ORANGE)];
  for (let axis = 0; axis < 3; axis++) {
    const points: THREE.Vector3[] = [];
    for (let i = 0; i < 64; i++) {
      const a = i * Math.PI * 2 / 64, c = Math.cos(a) * (radius + 0.0007), s = Math.sin(a) * (radius + 0.0007);
      points.push(axis === 0 ? new THREE.Vector3(c, 0, s)
        : axis === 1 ? new THREE.Vector3(0, c, s) : new THREE.Vector3(c, s, 0));
    }
    const curve = new THREE.CatmullRomCurve3(points, true, 'centripetal');
    const groove = new THREE.TubeGeometry(curve, 64, 0.003, 5, true);
    parts.push(painted(groove, SEAM));
  }
  const geometry = mergeGeometries(parts)!;
  geometry.computeBoundingSphere();
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62 });
  applyLampLight(material, 'object');
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'basketball';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.visible = false;
  return mesh;
}
