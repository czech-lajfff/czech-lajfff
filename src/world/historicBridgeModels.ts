import * as THREE from 'three';
import { CECH, type BridgePoint } from './historicBridgeLayout';
import { BRIDGE_COURSE, PALACKEHO_STONE } from './palackehoModel';
import { WOMAN, figureGeometry, handOf, statuePose, type Fig } from './monumentModels';

export type BridgePiece = { geo: THREE.BufferGeometry; color: string; far: boolean };
const STONE = '#6e655a', TRIM = '#8a8074', IRON = '#547465', BRONZE = '#354b38', HYDRA = '#5c7a6b', GOLD = '#c9a655', SHIELD = '#5e4a39', SHAFT = '#cdbb68';
/** Pískovec mýtných domků na mostě Legií. */
const HOUSE = '#b59f7d', HOUSE_TRIM = '#a48e6e';

function box(w: number, d: number, lo: number, hi: number, x = 0, z = 0) {
  return new THREE.BoxGeometry(w, hi - lo, d).translate(x, (lo + hi) / 2, z);
}
function turned(profile: [number, number][], sides: number) {
  return new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), sides).rotateY(Math.PI / sides);
}
function rod(a: THREE.Vector3, b: THREE.Vector3, r: number, end = r, sides = 4) {
  const d = b.clone().sub(a);
  const g = new THREE.CylinderGeometry(end, r, d.length(), sides, 1, true);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
  return g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
}
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

export function bridgeTower(name: string, p: BridgePoint, y: number, bottom: number, out: BridgePiece[]) {
  const add = (geo: THREE.BufferGeometry, color: string, far = true) => out.push({ geo: geo.rotateY(p.yaw).translate(p.x, y, p.z), color, far });
  if (name === CECH) {
    // Mýtný sokl, žlutě natřený litinový dřík a zasklený vrchol. Rozměr počítán od koruny soklu u chodníku.
    add(box(2.6, 2.65, bottom - y, 2.5), STONE);
    add(box(2.85, 2.9, 2.35, 2.62), TRIM);
    add(turned([[0.64, 2.62], [0.64, 2.88], [0.43, 3.32], [0.31, 14.85], [0.47, 15.18], [0.52, 15.45]], 8), SHAFT);
    add(turned([[0.55, 15.45], [0.55, 16.8]], 6), '#666456');
    add(turned([[0.63, 16.8], [0.67, 17.04], [0.44, 17.5], [0, 17.5]], 6), IRON);
    const f: Fig = { arch: WOMAN, s: 1.83, x: 0, y: 17.5, z: 0, main: true,
      pose: statuePose({ la: [-1.22, -0.3], ra: [-0.95, -0.45], ll: [-0.24, 0.3] }) };
    // Otevřená křídla ze dvou vrstvených vějířů: čitelná silueta i z nábřeží.
    add(figureGeometry(f, 2), BRONZE);
    add(turned([[0.47, 17.53], [0.35, 18.5], [0.24, 19.29]], 7), BRONZE);
    for (const side of [-1, 1]) {
      const wing = new THREE.Shape();
      wing.moveTo(0.13, 18.8); wing.lineTo(0.43, 19.62); wing.lineTo(1.63, 20.25);
      wing.lineTo(1.38, 19.35); wing.lineTo(0.86, 18.38); wing.lineTo(0.49, 18.21); wing.closePath();
      add(new THREE.ExtrudeGeometry(wing, { depth: 0.10, bevelEnabled: false })
        .scale(side, 1, 1).rotateY(-side * 0.38).translate(0, 0, -0.34), BRONZE);
      const hand = handOf(f, side === -1 ? -1 : 1);
      add(rod(hand, hand.clone().add(v(side * 0.50, 0.47, 0.20)), 0.045, 0.012), GOLD, false);
    }
    return { half: 1.33, top: y + 2.62 };
  }
  // Kamenné mýtné domky, profil měděné helmy s žebry, římsou a hrotem.
  // Pilíř pod domkem: dole tmavá žula, nad ní pískovec. Barvy jsou klíče zdiva v bridgeMaterial, rozhraní leží ve spáře.
  const joint = Math.round((bottom + (y - bottom) * 0.55) / BRIDGE_COURSE) * BRIDGE_COURSE;
  if (y - bottom > 3) {
    add(box(2.75, 2.65, bottom - y, joint - y), PALACKEHO_STONE.granite);
    add(box(2.75, 2.65, joint - y, 0), PALACKEHO_STONE.sandstone);
  } else add(box(2.75, 2.65, bottom - y, 0), PALACKEHO_STONE.sandstone);
  add(box(2.75, 2.65, 0, 3.90), HOUSE);
  add(box(2.91, 2.8, 0, 0.34), STONE);
  add(box(2.88, 2.8, 3.55, 3.77), HOUSE_TRIM);
  add(box(3.0, 2.91, 3.91, 4.16), HOUSE_TRIM);
  add(turned([[1.50, 4.16], [1.50, 4.39], [1.38, 4.57], [1.21, 5.05],
    [0.89, 5.48], [0.53, 5.71], [0.23, 5.77], [0, 5.77]], 8), '#5d493c');
  add(domeRibs(), '#5f8a76');
  add(turned([[0.15, 5.72], [0.17, 5.89], [0.12, 6.04], [0.035, 6.07], [0, 6.56]], 6), GOLD);
  for (const side of [-1, 1]) {
    const portal = box(1.03, 0.14, 0.36, 2.82).translate(0, 0, side * 1.33);
    add(portal, HOUSE_TRIM, false);
    add(box(0.77, 0.08, 0.37, 2.59, 0, side * 1.42), '#372e27', false);
    // Legií toll booths: generic shallow cartouche and shield instead of copying Amort's mascarons
    // or specific city arms. The stone detailing remains in the shared bridge batch.
    add(box(0.72, 0.12, 3.12, 3.68, 0, side * 1.39), HOUSE_TRIM, false);
    add(new THREE.CylinderGeometry(0.23, 0.23, 0.09, 6).rotateX(Math.PI / 2).translate(0, 3.40, side * 1.47), HOUSE, false);
    add(new THREE.SphereGeometry(0.11, 6, 4).scale(1.15, 1.0, 0.28).translate(0, 3.41, side * 1.53), HOUSE_TRIM, false);
    add(new THREE.CylinderGeometry(0.19, 0.24, 0.08, 5).rotateX(Math.PI / 2).translate(0, 2.86, side * 1.48), HOUSE, false);
  }
  return { half: 1.38, top: y + 4.12 };
}

/** Měděná žebra na hranách osmiboké kupole domku, po dvou trojúhelnících na díl. */
function domeRibs() {
  const line = [[1.42, 4.57], [1.25, 5.07], [0.92, 5.52], [0.54, 5.75]], pos: number[] = [], idx: number[] = [];
  for (let k = 0; k < 8; k++) {
    const a = (k + 0.5) * Math.PI / 4, c = Math.cos(a), s = Math.sin(a), start = pos.length / 3;
    for (const [r, y] of line) for (const side of [-0.07, 0.07]) pos.push(r * s + side * c, y, r * c - side * s);
    for (let i = 0; i + 1 < line.length; i++) { const p = start + i * 2; idx.push(p, p + 1, p + 2, p + 1, p + 3, p + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export function pierCrown(p: BridgePoint, y: number, hydra: boolean, out: BridgePiece[]) {
  const add = (geo: THREE.BufferGeometry, color: string, far = true) => out.push({ geo: geo.rotateY(p.yaw).translate(p.x, y, p.z), color, far });
  add(box(hydra ? 3.28 : 1.4, 1.75, -1.6, 0.4), STONE);
  add(box(hydra ? 3.45 : 1.65, 1.9, 0.28, 0.49), TRIM);
  // Světlonošky: Opatrný † 1961, podstavce zůstávají bez soch.
  if (!hydra) { add(turned([[0.54, 0.49], [0.4, 1.16], [0.57, 1.38], [0, 1.38]], 8), STONE); return; }
  add(new THREE.SphereGeometry(0.63, 7, 5).scale(0.86, 1.17, 0.26).translate(0, 1.15, 0.39), SHIELD);
  for (const side of [-1, 1]) {
    const x = side * 1.04;
    add(new THREE.SphereGeometry(0.5, 6, 4).scale(0.95, 0.62, 1.18).translate(x, 0.73, 0), HYDRA);
    for (const k of [-1, 0, 1]) {
      const a = v(x + k * 0.14, 0.78, 0.01), b = v(x + k * 0.28, 1.10 + 0.19 * (1 - Math.abs(k)), 0.29);
      const c = v(x + k * 0.38, b.y + 0.37, 0.53);
      add(rod(a, b, 0.15, 0.105), HYDRA);
      add(rod(b, c, 0.108, 0.085), HYDRA);
      add(box(0.22, 0.33, c.y - 0.08, c.y + 0.15, c.x, c.z + 0.08), HYDRA);
    }
  }
}

/** Zdobená výplň mezi souvislými madly. Nízkopolygonová páska místo trubic po celé délce. */
export function artNouveauPanel(length: number): THREE.BufferGeometry {
  const pos: number[] = [], idx: number[] = [];
  const ribbon = (points: [number, number][], width: number) => {
    const start = pos.length / 3;
    points.forEach(([x, y], i) => {
      const a = points[Math.max(0, i - 1)], b = points[Math.min(i + 1, points.length - 1)];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const dx = (b[1] - a[1]) / l * width / 2, dy = (b[0] - a[0]) / l * width / 2;
      pos.push(x - dx, y + dy, 0, x + dx, y - dy, 0);
      if (i) {
        const j = start + i * 2;
        idx.push(j - 2, j - 1, j, j - 1, j + 1, j, j, j - 1, j - 2, j, j + 1, j - 1);
      }
    });
  };
  for (const side of [-1, 1]) {
    const p: [number, number][] = [[side * length / 2, 0.16]];
    for (let i = 0; i <= 8; i++) {
      const a = i * Math.PI / 5, r = 0.255 - i * 0.024;
      p.push([side * (length * 0.24 + r * Math.cos(a)), 0.57 + r * Math.sin(a)]);
    }
    ribbon(p, 0.046);
  }
  ribbon(Array.from({ length: 9 }, (_, i) => [0.20 * Math.cos(i * Math.PI / 4), 0.57 + 0.20 * Math.sin(i * Math.PI / 4)]), 0.06);
  const g = new THREE.BufferGeometry();
  // Samostatné normály protilehlých líců (protikladné indexy by se vyrušily při computeVertexNormals).
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  const raw = g.toNonIndexed();
  raw.computeVertexNormals();
  g.dispose();
  return raw;
}
