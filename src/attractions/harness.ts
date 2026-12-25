// Celotělový postroj na bungee přiléhající ke skutečnému povrchu postavy: popruhy vedou po konvexním obalu trupu a stehen,
// takže sedí jednoduché i podrobné postavě v jakémkoli oblečení. Změří se jednou při oblečení ve stoji.
import * as THREE from 'three';
import { BONE } from '../player/avatarPose';
import type { Avatar } from '../player/Avatar';
import { mergeParts, part } from './common';

type Pt = [number, number];
interface BodyVertex { p: THREE.Vector3; bone: number }
type Triangle = [BodyVertex, BodyVertex, BodyVertex];
const WEB = '#f3a029', WEB_BACK = '#d8871a';
/** mezera popruhu od látky, jeho tloušťka a šířka (m) */
const GAP = 0.006, THICK = 0.007, WIDTH = 0.045;
/** kroužek pro lano pod kostí hrudníku (m) */
export const RING_Y = -0.03;

/** Povrch trupu a stehen v souřadnicích stojící postavy; vlasy, hlava a paže se nepočítají. */
function bodySurface(avatar: Avatar): Triangle[] {
  const { root } = avatar, out: Triangle[] = [], toRoot = new THREE.Matrix4().copy(root.matrixWorld).invert(), m = new THREE.Matrix4();
  root.traverseVisible((o) => {
    const mesh = o as THREE.SkinnedMesh;
    // jednoduchá síť pod podrobnou postavou je skrytá jen vrstvami
    if (!mesh.isSkinnedMesh || mesh.layers.mask === 0) return;
    const { skinIndex, skinWeight, position } = mesh.geometry.attributes, order = mesh.geometry.getIndex();
    if (!skinIndex || !skinWeight) return;
    m.multiplyMatrices(toRoot, mesh.matrixWorld);
    const vertices: (BodyVertex | null)[] = [];
    for (let i = 0; i < position.count; i++) {
      let best = 0;
      for (let k = 1; k < 4; k++) if (skinWeight.getComponent(i, k) > skinWeight.getComponent(i, best)) best = k;
      const bone = skinIndex.getComponent(i, best);
      vertices.push(bone > BONE.CHEST && bone !== BONE.L_THIGH && bone !== BONE.R_THIGH ? null : { p: mesh.getVertexPosition(i, new THREE.Vector3()).applyMatrix4(m), bone });
    }
    for (let i = 0, n = order ? order.count : position.count; i + 2 < n; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => vertices[order ? order.getX(i + k) : i + k]);
      if (a && b && c) out.push([a, b, c]);
    }
  });
  return out;
}

/** Body řezu povrchu rovinou kolmou k ose `axis`. */
function slice(body: Triangle[], axis: 'x' | 'y', at: number, use: (v: BodyVertex) => boolean): THREE.Vector3[] {
  const out: THREE.Vector3[] = [];
  for (const t of body) {
    if (!use(t[0]) || !use(t[1]) || !use(t[2])) continue;
    for (let i = 0; i < 3; i++) {
      const a = t[i].p, b = t[(i + 1) % 3].p, da = a[axis] - at, db = b[axis] - at;
      if (da * db < 0) out.push(new THREE.Vector3().lerpVectors(a, b, da / (da - db)));
    }
  }
  return out;
}

/** konvexní obal proti směru hodin */
export function hull(points: Pt[]): Pt[] {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list: Pt[]): Pt[] => {
    const h: Pt[] = [];
    for (const c of list) {
      while (h.length > 1) {
        const a = h[h.length - 2], b = h[h.length - 1];
        if ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) > 1e-9) break;
        h.pop();
      }
      h.push(c);
    }
    h.pop();
    return h;
  };
  return [...half(p), ...half(p.reverse())];
}

/** Obal zaoblený po 1,5 cm a posunutý od těla o `offset`. */
function path(points: Pt[], offset: number): Pt[] {
  const h = hull(points), out: Pt[] = [];
  let cx = 0, cy = 0;
  for (const [x, y] of h) { cx += x / h.length; cy += y / h.length; }
  for (const [x, y] of h) {
    const l = Math.hypot(x - cx, y - cy) || 1, p: Pt = [x + (x - cx) / l * offset, y + (y - cy) / l * offset], last = out[out.length - 1];
    if (!last || Math.hypot(p[0] - last[0], p[1] - last[1]) > 0.015) out.push(p);
  }
  return out;
}

/** Plochý popruh podél dráhy v rovině; `place(p, w)` vrátí bod v prostoru pro místo na dráze a posun napříč. */
function webbing(inner: Pt[], outer: Pt[], closed: boolean, place: (p: Pt, w: number) => THREE.Vector3, color: string): THREE.BufferGeometry {
  const pos: number[] = [], quad = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3) => { for (const p of [a, b, c, a, c, d]) pos.push(p.x, p.y, p.z); };
  const n = inner.length, h = WIDTH / 2;
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const j = (i + 1) % n, a = outer[i], b = outer[j], c = inner[i], d = inner[j];
    quad(place(a, -h), place(b, -h), place(b, h), place(a, h));
    quad(place(a, h), place(b, h), place(d, h), place(c, h));
    quad(place(c, -h), place(d, -h), place(b, -h), place(a, -h));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return part(g, { color });
}

export interface Harness {
  parts: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>[];
  /** kroužek, na kterém končí lano */
  ring: THREE.Object3D;
  /** bod pod paží, kudy lano vede při letu hlavou napřed */
  side: THREE.Object3D;
}

/** Oblékne postroj stojící postavě a připojí ho ke kostem. */
export function wearHarness(avatar: Avatar): Harness {
  const { root, bones, dims: d } = avatar;
  // jen updateMatrixWorld obnoví i matici kůže, podle které se počítá povrch
  root.updateMatrixWorld(true);
  const body = bodySurface(avatar), pieces = new Map<number, THREE.BufferGeometry[]>();
  const add = (bone: number, g: THREE.BufferGeometry) => { const list = pieces.get(bone); if (list) list.push(g); else pieces.set(bone, [g]); };
  const around = (y: number, use: (v: BodyVertex) => boolean): Pt[] => {
    // tři řezy na šířku popruhu, ať se látka pod jeho okraji neprořízne
    const band = [-WIDTH / 2, 0, WIDTH / 2].flatMap((h) => slice(body, 'y', y + h, use)).map((p): Pt => [p.x, p.z]);
    if (band.length < 8) for (let i = 0; i < 16; i++) band.push([0.15 * Math.cos(i * Math.PI / 8), 0.12 * Math.sin(i * Math.PI / 8)]);
    return band;
  };
  const loop = (bone: number, y: number, use: (v: BodyVertex) => boolean): Pt[] => {
    const band = around(y, use), inner = path(band, GAP), outer = inner.map((p) => p);
    let cx = 0, cy = 0;
    for (const [x, z] of inner) { cx += x / inner.length; cy += z / inner.length; }
    outer.forEach(([x, z], i) => { const l = Math.hypot(x - cx, z - cy) || 1; outer[i] = [x + (x - cx) / l * THICK, z + (z - cy) / l * THICK]; });
    // dráha je v rovině xz: pořadí obrátit, aby lícová strana mířila ven
    add(bone, webbing(inner.reverse(), outer.reverse(), true, ([x, z], w) => new THREE.Vector3(x, y + w, z), WEB));
    return outer;
  };
  const torso = (p: BodyVertex) => p.bone <= BONE.CHEST, ringY = d.chestY + RING_Y, beltY = d.beltY + 0.02;
  const chest = loop(BONE.CHEST, ringY, torso);
  loop(BONE.PELVIS, beltY, torso);
  loop(BONE.L_THIGH, d.hipY - 0.13, (p) => p.bone === BONE.L_THIGH);
  loop(BONE.R_THIGH, d.hipY - 0.13, (p) => p.bone === BONE.R_THIGH);
  // popruhy přes ramena: obal svislého řezu trupem od opasku nahoru
  for (const side of [-1, 1]) {
    const x0 = side * d.shoulderX * 0.52;
    const cut = [-WIDTH / 2, 0, WIDTH / 2].flatMap((h) => slice(body, 'x', x0 + h, torso)).filter((p) => p.y > beltY - 0.03).map((p): Pt => [p.z, p.y]);
    if (cut.length < 8) continue;
    // dolní konce končí u opasku
    const open = path(cut, GAP + 0.002).map(([z, y]): Pt => [z, Math.max(y, beltY)]);
    // začít vpředu dole, přes rameno a dozadu dolů
    let cut0 = 0, far = 0;
    open.forEach((p, i) => { const q = open[(i + 1) % open.length], l = p[1] < beltY + 0.1 && q[1] < beltY + 0.1 ? Math.abs(p[0] - q[0]) : 0; if (l > far) { far = l; cut0 = (i + 1) % open.length; } });
    const line = [...open.slice(cut0), ...open.slice(0, cut0)], cz = 0, cy = (beltY + d.shoulderY) / 2;
    const outer = line.map(([z, y]): Pt => { const l = Math.hypot(z - cz, y - cy) || 1; return [z + (z - cz) / l * THICK, y + (y - cy) / l * THICK]; });
    add(BONE.CHEST, webbing(line, outer, false, ([z, y], w) => new THREE.Vector3(x0 - w, y, z), WEB_BACK));
  }
  // přezka a kovový kroužek vpředu uprostřed hrudního pásu
  const front = Math.max(...chest.filter(([x]) => Math.abs(x) < 0.09).map(([, z]) => z), 0.1), ringZ = front + 0.03;
  add(BONE.CHEST, part(new THREE.BoxGeometry(0.085, 0.06, 0.014), { color: '#3b4348', pos: [0, ringY, front + 0.004] }));
  add(BONE.CHEST, part(new THREE.TorusGeometry(0.026, 0.006, 6, 18), { color: '#d5dadd', pos: [0, ringY, ringZ], rot: [0, Math.PI / 2, 0] }));

  const material = new THREE.MeshStandardMaterial({ roughness: 0.62, metalness: 0.02, vertexColors: true, side: THREE.DoubleSide });
  const toBone = (bone: number) => new THREE.Matrix4().copy(bones[bone].matrixWorld).invert().multiply(root.matrixWorld);
  const parts = [...pieces].map(([bone, list]) => {
    const mesh = new THREE.Mesh(mergeParts(list).applyMatrix4(toBone(bone)), material);
    mesh.name = bone === BONE.CHEST ? 'bungee-harness' : `bungee-harness-${bone}`;
    mesh.castShadow = true;
    bones[bone].add(mesh);
    return mesh;
  });
  const ring = new THREE.Object3D(), side = new THREE.Object3D(), chestMatrix = toBone(BONE.CHEST);
  ring.name = 'bungee-harness-ring';
  ring.position.set(0, ringY, ringZ).applyMatrix4(chestMatrix);
  side.position.set(Math.max(...chest.map(([x]) => x)) + 0.05, ringY - 0.08, 0).applyMatrix4(chestMatrix);
  bones[BONE.CHEST].add(ring, side);
  return { parts, ring, side };
}
