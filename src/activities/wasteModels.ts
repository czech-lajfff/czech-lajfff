import { ColorGeo, vcMesh } from '../vehicles/colorGeo';
import type { WasteKind } from './wasteLogic';
import { HOPPER, LIFT_Y, packerPose, type WasteLoad } from './wasteLoad';
import * as THREE from 'three';

export type CollectionBin = THREE.Group & { lid: THREE.Group };

/** Půdorys nádoby u hrdla a zaoblení rohů (m). */
const BIN = { x: 0.335, z: 0.295, corner: 0.065, arc: 4 } as const;
/** O kolik je plášť ve výšce `y` užší než u hrdla; dole se nádoba zužuje. */
export const binInset = (y: number): number => 0.035 * Math.max(0, Math.min(1, (0.86 - y) / 0.73));

/** Zaoblený plášť podle řezu [výška, přesah přes půdorys]; `ends` zavře první a poslední prstenec. */
function roundedShell(rows: readonly (readonly [number, number])[], ends: readonly [boolean, boolean]): THREE.BufferGeometry {
  const n = BIN.arc * 4, pos: number[] = [], nor: number[] = [], idx: number[] = [];
  const at = (i: number, [y, off]: readonly [number, number]) => {
    const quarter = Math.floor(i / BIN.arc), a = (quarter + (i % BIN.arc) / (BIN.arc - 1)) * Math.PI / 2, c = Math.cos(a), s = Math.sin(a);
    const r = Math.max(0.012, BIN.corner + off), sx = quarter === 0 || quarter === 3 ? 1 : -1, sz = quarter < 2 ? 1 : -1;
    return { c, s, p: [sx * (BIN.x + off - r) + r * c, y, sz * (BIN.z + off - r) + r * s] };
  };
  // Každý pás má vlastní body: rohy jsou hladké, lemy ostré.
  for (let k = 0; k + 1 < rows.length; k++) {
    const lo = rows[k], hi = rows[k + 1], dy = hi[0] - lo[0], out = hi[1] - lo[1], l = Math.hypot(dy, out), first = pos.length / 3;
    for (const row of [lo, hi]) for (let i = 0; i < n; i++) {
      const v = at(i, row);
      pos.push(...v.p); nor.push(v.c * dy / l, -out / l, v.s * dy / l);
    }
    for (let i = 0; i < n; i++) { const a = first + i, b = first + (i + 1) % n; idx.push(a, a + n, b, b, a + n, b + n); }
  }
  ends.forEach((closed, top) => {
    if (!closed) return;
    const first = pos.length / 3;
    for (let i = 0; i < n; i++) { pos.push(...at(i, rows[top ? rows.length - 1 : 0]).p); nor.push(0, top ? 1 : -1, 0); }
    for (let i = 1; i + 1 < n; i++) idx.push(first, first + (top ? i + 1 : i), first + (top ? i : i + 1));
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}

/** Dvoukolová nádoba 240 l: +z je hrana, za kterou ji bere vyklápěč, madlo a kola jsou vzadu. */
export function collectionBin(kind: WasteKind) {
  const color = { paper: '#366caa', plastic: '#e7b32f', glass: '#44805a' }[kind];
  // Dutá nádoba: pod otevřeným víkem je vidět obsah, po vysypání prázdný vnitřek.
  const g = new ColorGeo()
    .add(roundedShell([[0.11, -0.05], [0.13, -0.035], [0.86, 0], [0.86, 0.022], [0.93, 0.022], [0.93, -0.022], [0.16, -0.055]], [true, true]), color)
    .bar([-0.27, 0.9, -0.36], [0.27, 0.9, -0.36], 0.036, '#454a48')
    .cyl(0.016, 0.6, 6, 0, 0.11, -0.22, '#5b605e', 'x')
    // Zesílený hřeben pod lemem.
    .box(0.46, 0.05, 0.03, 0, 0.835, 0.303, color);
  const rib = (x: number, z: number, nx: number, nz: number, y0: number, y1: number) => {
    const low = binInset(y0), high = binInset(y1);
    g.bar([x - nx * low, y0, z - nz * low], [x - nx * high, y1, z - nz * high], 0.03, color);
  };
  for (const x of [-0.17, 0, 0.17]) rib(x, BIN.z - 0.004, 0, 1, 0.2, 0.78);
  for (const side of [-1, 1]) {
    for (const z of [-0.12, 0.12]) rib(side * (BIN.x - 0.004), z, side, 0, 0.2, 0.84);
    g.box(0.036, 0.04, 0.07, side * 0.25, 0.9, -0.33, '#454a48')
      .cyl(0.11, 0.055, 14, side * 0.3, 0.11, -0.22, '#202321', 'x')
      .cyl(0.055, 0.062, 8, side * 0.3, 0.11, -0.22, '#6b706d', 'x')
      .box(0.07, 0.12, 0.05, side * 0.2, 0.06, 0.2, '#30363a');
  }
  const body = vcMesh(g.build());

  // A separate hinge lets the lid open while the bin body is tipped upside down.
  const lidGeo = new ColorGeo()
    .add(roundedShell([[-0.05, 0.027], [0.012, 0.03], [0.042, 0.018], [0.056, -0.03]], [true, true]).translate(0, 0, 0.3), '#383d40')
    .box(0.2, 0.026, 0.035, 0, 0.004, 0.625, '#2c3134');
  for (const z of [0.13, 0.3, 0.47]) lidGeo.box(0.44, 0.02, 0.04, 0, 0.06, z, '#4b5151');
  for (const x of [-0.2, 0.2]) lidGeo.cyl(0.024, 0.09, 8, x, -0.03, -0.035, '#30363a', 'x');
  const lidMesh = vcMesh(lidGeo.build());
  const lid = new THREE.Group();
  lid.position.set(0, 0.99, -0.3);
  lid.add(lidMesh);

  const bin = new THREE.Group() as CollectionBin;
  bin.name = 'collection-bin';
  bin.add(body, lid);
  bin.lid = lid;
  return bin;
}

export function disposeCollectionBin(bin: CollectionBin): void {
  bin.traverse((object) => {
    if (object instanceof THREE.Mesh) object.geometry.dispose();
  });
}

/** Kruh na zemi u místa, kam nádoba patří; jeden pro celou směnu. */
export function binSpot(): THREE.Mesh {
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.57, 0.66, 32).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: '#f5bc63', transparent: true, opacity: 0.85, depthWrite: false }));
  ring.name = 'waste-spot';
  ring.visible = false;
  return ring;
}

/** Oba závěsy a příčka vyklápěče tvoří jeden pohyblivý díl. */
export function binLift(z: number) {
  const g = new ColorGeo().box(0.84, 0.095, 0.095, 0, -0.55, -0.33, '#444a4a')
    .cyl(0.045, 0.96, 8, 0, 0, 0, '#444a4a', 'x');
  for (const x of [-0.38, 0.38]) g.bar([x, 0, 0], [x, -0.55, -0.33], 0.09, '#737974');
  const lift = vcMesh(g.build());
  lift.position.set(0, LIFT_Y, z);
  return lift;
}

/** Ovládání vyklápěče na boku násypky, z vůči zádi karoserie. */
export const PANEL_Z = -0.3;
const ORANGE = '#dc842f', GREEN = '#2d6b42', STEEL = '#767c7b', INSIDE = '#3a4040';

/** Bočnice násypky z obrysu (z, y) o tloušťce 7 cm. */
function cheek(outline: readonly (readonly [number, number])[], x: number): THREE.BufferGeometry {
  const g = new THREE.ExtrudeGeometry(new THREE.Shape(outline.map(([z, y]) => new THREE.Vector2(z, y))), { depth: 0.07, bevelEnabled: false });
  g.deleteAttribute('uv');
  return g.rotateY(-Math.PI / 2).translate(x, 0, 0);
}

/** Pevná násypka za karoserií; `rear` = záď karoserie. */
function hopperShell(rear: number): THREE.Mesh {
  const g = new ColorGeo(), w = HOPPER.halfWidth, at = (z: number) => rear + z;
  const side = [[0.28, 1.02], [0.28, 3.14], [-0.3, 3.14], [-0.7, 2.62], [-0.8, 1.52], [-0.8, 1.24], [-0.52, 1.02]] as const;
  for (const x of [w + 0.07, -w]) g.add(cheek(side.map(([z, y]) => [at(z), y] as const), x), ORANGE);
  // Dno, šikmý kout, zadní hrana a střecha.
  g.box(2 * w, 0.04, 0.8, 0, HOPPER.floor - 0.02, at(-0.12), INSIDE)
    .box(2 * w, 0.03, 0.37, 0, 1.145, at(-0.655), INSIDE, 0.67)
    .box(2 * w, 0.28, 0.04, 0, HOPPER.sill - 0.14, at(-0.78), GREEN)
    .box(2 * w + 0.14, 0.05, 0.06, 0, HOPPER.sill, at(-0.78), STEEL)
    .box(2 * w, 0.06, 0.58, 0, 3.11, at(-0.01), ORANGE)
    // Vnitřní stěna k vozu a tmavý otvor do nástavby nad ní.
    .box(2 * w, 0.9, 0.03, 0, 1.5, at(HOPPER.back - 0.015), INSIDE)
    .box(2 * w, 0.04, 0.3, 0, 1.95, at(0.08), STEEL)
    .box(2 * w, 1.14, 0.03, 0, 2.52, at(0.22), '#15191a');
  for (const x of [-1, 1]) {
    // Vedení desky a držáky čepu.
    g.box(0.05, 1.9, 0.07, x * (w - 0.03), 2.12, at(HOPPER.hinge), STEEL)
      .box(0.05, 0.14, 0.12, x * 0.46, HOPPER.sill + 0.03, at(-0.8), STEEL)
      .box(0.09, 0.5, 0.02, x * (w + 0.035), 2.05, at(-0.765), GREEN, 0.09);
    // Výstražné pruhy vedle vyklápěče.
    for (let i = 0; i < 4; i++) g.box(0.12, 0.22, 0.012, x * (0.6 + i * 0.12), HOPPER.sill - 0.16, at(-0.806), i % 2 ? '#c74735' : '#f1eee0');
  }
  // Ovládací skříňka na pravém boku: nahoru, dolů a nouzové zastavení.
  const px = -(w + 0.13), pz = at(PANEL_Z);
  g.box(0.12, 0.34, 0.26, px, 1.3, pz, '#cfd1c9').cyl(0.03, 0.02, 8, px - 0.07, 1.22, pz, '#c4392d', 'x')
    .cyl(0.02, 0.02, 8, px - 0.07, 1.38, pz + 0.05, '#3f8a4c', 'x').cyl(0.02, 0.02, 8, px - 0.07, 1.38, pz - 0.05, '#25292a', 'x');
  const shell = vcMesh(g.build());
  shell.receiveShadow = true;
  return shell;
}

/** Vozík lisu s deskou; díl se otáčí v závěsu. */
function packerPlate(): { carriage: THREE.Mesh; plate: THREE.Mesh } {
  const w = 2 * HOPPER.halfWidth - 0.12;
  const carriage = vcMesh(new ColorGeo().box(w, 0.12, 0.12, 0, 0.03, 0, STEEL).build());
  const g = new ColorGeo().box(w, HOPPER.plate, 0.03, 0, -HOPPER.plate / 2, 0, '#8a908e')
    .box(w, 0.07, 0.05, 0, 0.035 - HOPPER.plate, -0.01, '#5a605f');
  for (const x of [-0.7, -0.24, 0.24, 0.7]) g.box(0.05, HOPPER.plate - 0.1, 0.05, x, -HOPPER.plate / 2, -0.03, STEEL);
  const plate = vcMesh(g.build());
  carriage.add(plate);
  return { carriage, plate };
}

/** Tvary kusů: jednotkový kvádr a láhev. */
function wasteShapes(): THREE.BufferGeometry[] {
  return [
    new ColorGeo().box(1, 1, 1, 0, 0, 0, '#ffffff').build(),
    new ColorGeo().cyl(0.042, 0.2, 6, 0, -0.04, 0, '#ffffff')
      .cyl(0.042, 0.07, 6, 0, 0.095, 0, '#ffffff', 'y', 0.016, true).cyl(0.017, 0.04, 5, 0, 0.15, 0, '#d9d9d9').build(),
  ];
}

const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), P = new THREE.Vector3(), S = new THREE.Vector3(), N = new THREE.Vector3(), C = new THREE.Color();

/** Násypka, lis a sypající se odpad: nejvýš čtyři draw cally, jen u vozu směny. */
export class HopperModel {
  readonly root = new THREE.Group();
  private readonly carriage: THREE.Mesh;
  private readonly plate: THREE.Mesh;
  private readonly shapes = wasteShapes();
  private waste: THREE.Mesh | null = null;
  private drawn: readonly unknown[] | null = null;

  constructor(private readonly rear: number) {
    this.root.name = 'waste-hopper';
    const { carriage, plate } = packerPlate();
    this.carriage = carriage; this.plate = plate;
    this.root.add(hopperShell(rear), carriage);
    this.show(0);
  }

  private show(elapsed: number): void {
    const pose = packerPose(elapsed);
    this.carriage.position.set(0, pose.y, this.rear + HOPPER.hinge);
    this.plate.rotation.x = pose.angle;
  }

  sync(load: WasteLoad): void {
    this.show(load.packing ?? 0);
    if (this.drawn !== load.pieces) this.rebuild(load);
    const mesh = this.waste;
    if (!mesh) return;
    const pos = mesh.geometry.attributes.position as THREE.BufferAttribute, nor = mesh.geometry.attributes.normal as THREE.BufferAttribute;
    let v = 0, seen = false;
    for (const p of load.pieces) {
      const src = this.shapes[p.shape].attributes.position, normal = this.shapes[p.shape].attributes.normal, at = load.pose(p);
      if (at) {
        seen = true;
        Q.setFromEuler(E.set(p.turn[0] + at.spin, p.turn[1], p.turn[2]));
        M.compose(P.set(0, 0, 0), Q, S.set(...p.size).multiplyScalar(at.fit));
      }
      for (let i = 0; i < src.count; i++, v++) {
        if (!at) { pos.setXYZ(v, 0, HOPPER.floor, this.rear); continue; }
        P.fromBufferAttribute(src, i).applyMatrix4(M);
        pos.setXYZ(v, at.x + P.x, at.y + P.y, at.z + P.z * at.squash);
        N.fromBufferAttribute(normal, i).divide(S).applyQuaternion(Q).normalize();
        nor.setXYZ(v, N.x, N.y, N.z);
      }
    }
    pos.needsUpdate = nor.needsUpdate = true;
    mesh.visible = seen;
  }

  /** Jedna geometrie pro celou náplň; barvy a trojúhelníky se nemění. */
  private rebuild(load: WasteLoad): void {
    this.drawn = load.pieces;
    this.waste?.geometry.dispose();
    this.waste?.removeFromParent();
    this.waste = null;
    if (!load.pieces.length) return;
    const g = new ColorGeo();
    for (const p of load.pieces) g.add(this.shapes[p.shape].clone(), `#${C.setHex(p.color).getHexString()}`);
    const geo = g.build();
    for (const name of ['position', 'normal']) (geo.attributes[name] as THREE.BufferAttribute).setUsage(THREE.DynamicDrawUsage);
    // Kusy se pohybují jen mezi nádobou na vyklápěči a nástavbou.
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1.9, this.rear - 0.7), 2);
    this.waste = vcMesh(geo);
    this.waste.name = 'waste-load';
    this.waste.receiveShadow = true;
    this.root.add(this.waste);
  }

  dispose(): void {
    this.root.removeFromParent();
    this.root.traverse(o => { if (o instanceof THREE.Mesh) o.geometry.dispose(); });
    for (const g of this.shapes) g.dispose();
  }
}
