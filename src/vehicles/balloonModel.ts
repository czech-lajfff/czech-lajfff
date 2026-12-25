import * as THREE from 'three';

const TAU = Math.PI * 2;
const PANEL_COLOURS = ['#d84a3a', '#f4bd38', '#32749a', '#ece7d9', '#ec8234', '#74528f'];
const BASKET_COLOURS = ['#9a6437', '#aa7140', '#8d5b32', '#b57a46'];

type ColouredGeometry = { geometry: THREE.BufferGeometry; colour: THREE.Color };

/** Sloučí malé vlastní díly do jedné síťové dávky s barvou vrcholů. */
function mergeColoured(parts: ColouredGeometry[]): THREE.BufferGeometry {
  const positions: number[] = [], normals: number[] = [], colours: number[] = [];
  for (const { geometry, colour } of parts) {
    const position = geometry.getAttribute('position'), normal = geometry.getAttribute('normal');
    const index = geometry.getIndex();
    const count = index?.count ?? position.count;
    for (let k = 0; k < count; k++) {
      // Lathe, box and cylinder primitives are indexed. Expanding their index is
      // essential when combining them into this non-indexed coloured batch.
      const i = index ? index.getX(k) : k;
      positions.push(position.getX(i), position.getY(i), position.getZ(i));
      normals.push(normal.getX(i), normal.getY(i), normal.getZ(i));
      colours.push(colour.r, colour.g, colour.b);
    }
    geometry.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  out.computeBoundingSphere();
  return out;
}

function transformed(geometry: THREE.BufferGeometry, position: THREE.Vector3, quaternion = new THREE.Quaternion(), scale = new THREE.Vector3(1, 1, 1)): THREE.BufferGeometry {
  return geometry.applyMatrix4(new THREE.Matrix4().compose(position, quaternion, scale));
}

function rod(a: THREE.Vector3, b: THREE.Vector3, radius: number, colour: THREE.Color): ColouredGeometry {
  const delta = b.clone().sub(a), quaternion = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), delta.clone().normalize());
  const geometry = new THREE.CylinderGeometry(radius, radius, delta.length(), 5, 1);
  transformed(geometry, a.clone().add(b).multiplyScalar(0.5), quaternion);
  return { geometry, colour };
}

function box(width: number, height: number, depth: number, x: number, y: number, z: number, colour: THREE.Color): ColouredGeometry {
  const geometry = new THREE.BoxGeometry(width, height, depth);
  transformed(geometry, new THREE.Vector3(x, y, z));
  return { geometry, colour };
}

/**
 * Nový procedurální model balónu: barevné látkové díly, hořák, lana a proutěný koš.
 * Žádné fotografie, textury ani cizí modely; vzdálená silueta má samostatnou lehkou geometrii.
 */
export function hotAirBalloonModel(): {
  group: THREE.Group;
  near: THREE.Group;
  far: THREE.Group;
  flame: THREE.Mesh;
  flameLight: THREE.PointLight;
} {
  const group = new THREE.Group();
  group.name = 'hot-air-balloon';
  const near = new THREE.Group(); near.name = 'balloon-lod-near';
  const far = new THREE.Group(); far.name = 'balloon-lod-far'; far.visible = false;
  group.add(near, far);

  const profile = [
    [0, 4.7], [2.7, 4.7], [4.5, 5.7], [6.8, 8.4], [8, 12.2], [7.6, 15.8], [5.8, 19.1], [3.4, 21.1], [0, 22],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  const envelope = (panelCount: number, segmentsPerPanel: number) => {
    const panels: ColouredGeometry[] = [], arc = TAU / panelCount;
    for (let i = 0; i < panelCount; i++) {
      const geometry = new THREE.LatheGeometry(profile, segmentsPerPanel, i * arc, arc);
      panels.push({ geometry, colour: new THREE.Color(PANEL_COLOURS[i % PANEL_COLOURS.length]) });
    }
    return new THREE.Mesh(mergeColoured(panels), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, side: THREE.DoubleSide }));
  };
  const envelopeNear = envelope(18, 5);
  envelopeNear.name = 'balloon-envelope';
  envelopeNear.castShadow = envelopeNear.receiveShadow = true;
  near.add(envelopeNear);

  const basket: ColouredGeometry[] = [];
  const wood = BASKET_COLOURS.map((colour) => new THREE.Color(colour));
  const addBox = (w: number, h: number, d: number, x: number, y: number, z: number, n: number) => basket.push(box(w, h, d, x, y, z, wood[n % wood.length]));
  // Nízký koš s pravidelnými vodorovnými výplety a zesílenými sloupky.
  addBox(1.7, 0.16, 1.35, 0, 0.09, 0, 0);
  for (let level = 0; level < 6; level++) {
    const y = 0.24 + level * 0.18;
    addBox(1.68, 0.055, 0.055, 0, y, -0.63, level);
    addBox(1.68, 0.055, 0.055, 0, y, 0.63, level + 1);
    addBox(0.055, 0.055, 1.22, -0.81, y, 0, level + 2);
    addBox(0.055, 0.055, 1.22, 0.81, y, 0, level + 3);
  }
  for (const x of [-0.78, 0.78]) for (const z of [-0.59, 0.59]) addBox(0.09, 1.3, 0.09, x, 0.74, z, 2);
  addBox(1.82, 0.11, 0.085, 0, 1.36, -0.64, 0);
  addBox(1.82, 0.11, 0.085, 0, 1.36, 0.64, 1);
  addBox(0.085, 0.11, 1.2, -0.86, 1.36, 0, 2);
  addBox(0.085, 0.11, 1.2, 0.86, 1.36, 0, 3);

  // Závěsy ke koši, závěsné body široké základny obálky a jednoduchá konstrukce hořáku.
  const rope = new THREE.Color('#554b3c'), metal = new THREE.Color('#77736b');
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    basket.push(rod(new THREE.Vector3(sx * 0.72, 1.26, sz * 0.55), new THREE.Vector3(sx * 3.4, 4.9, sz * 2.85), 0.035, rope));
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1])
    basket.push(rod(new THREE.Vector3(sx * 0.42, 1.38, sz * 0.34), new THREE.Vector3(sx * 0.34, 3.95, sz * 0.28), 0.045, metal));
  basket.push(rod(new THREE.Vector3(-0.4, 3.95, 0), new THREE.Vector3(0.4, 3.95, 0), 0.06, metal));
  const wicker = new THREE.Mesh(mergeColoured(basket), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, side: THREE.DoubleSide }));
  wicker.name = 'balloon-basket-and-lines';
  wicker.castShadow = wicker.receiveShadow = true;
  near.add(wicker);

  const flameMat = new THREE.MeshStandardMaterial({ color: '#ffb52e', emissive: '#ff5b12', emissiveIntensity: 1.8, transparent: true, opacity: 0.94, side: THREE.DoubleSide });
  const flame = new THREE.Mesh(new THREE.ConeGeometry(0.27, 0.95, 7), flameMat);
  flame.name = 'balloon-burner-flame';
  flame.position.set(0, 4.48, 0);
  flame.visible = false;
  near.add(flame);
  const flameLight = new THREE.PointLight('#ff9b3d', 0, 10, 2);
  flameLight.name = 'balloon-burner-light';
  flameLight.position.copy(flame.position);
  near.add(flameLight);

  // Hrubší barevný plášť a jednoduchý koš: při pohledu z dálky nekreslí lana ani výplet.
  const envelopeFar = envelope(8, 2);
  envelopeFar.name = 'balloon-envelope-lod';
  envelopeFar.castShadow = envelopeFar.receiveShadow = true;
  far.add(envelopeFar);
  const farBasketParts: ColouredGeometry[] = [box(1.7, 1.25, 1.35, 0, 0.73, 0, wood[1])];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    farBasketParts.push(rod(new THREE.Vector3(sx * 0.62, 1.24, sz * 0.5), new THREE.Vector3(sx * 3.3, 4.9, sz * 2.7), 0.045, rope));
  }
  const basketFar = new THREE.Mesh(mergeColoured(farBasketParts), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide }));
  basketFar.name = 'balloon-basket-lod';
  basketFar.castShadow = basketFar.receiveShadow = true;
  far.add(basketFar);
  return { group, near, far, flame, flameLight };
}
