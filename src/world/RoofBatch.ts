import * as THREE from 'three';
import { applyLampLight } from './lampLight';
import { applySnow } from './surfaceWeather';
import { withNightVariant } from './nightVariant';
import type { RoofDetail } from './roofDetails';
import type { RoofProps } from './ultra/roofProps';

/** Všechny blízké komíny, vikýře i rámy oken sdílejí jedinou krychli a materiál. */
export class RoofBatch {
  private geo = new THREE.BoxGeometry();
  private mat = new THREE.MeshStandardMaterial({ roughness: 0.85 });
  private mesh: THREE.InstancedMesh;
  private local = new THREE.Object3D();
  private anchor = new THREE.Object3D();
  private matrix = new THREE.Matrix4();
  private diamond = new THREE.Matrix4().makeRotationZ(Math.PI / 4);
  private color = new THREE.Color();
  private visible: RoofDetail[] = [];
  /** Ultra: podrobné díly, jeden instancovaný mesh na druh */
  private props: RoofProps | null = null;
  private readonly dressed = new WeakSet<THREE.Material>();
  private readonly parts = new Map<RoofDetail['kind'], THREE.InstancedMesh>();
  constructor(private group: THREE.Group) {
    this.dress(this.mat);
    this.mesh = this.allocate(128);
  }

  private dress(mat: THREE.MeshStandardMaterial): void {
    if (this.dressed.has(mat)) return;
    this.dressed.add(mat);
    applySnow(mat);
    applyLampLight(mat, 'object');
    withNightVariant(mat);
  }

  /** podrobné díly úrovně Ultra, null = kvádry */
  setProps(props: RoofProps | null): void {
    if (props === this.props) return;
    if (props) this.dress(props.material);
    this.props = props;
    for (const m of this.parts.values()) { this.group.remove(m); m.dispose(); }
    this.parts.clear();
    this.mesh.visible = !props;
    const items = this.visible;
    this.visible = [];
    this.mesh.count = 0;
    this.update(items);
  }

  private updateProps(items: RoofDetail[], props: RoofProps): void {
    for (const kind of Object.keys(props.shapes) as RoofDetail['kind'][]) {
      const list = items.filter((r) => r.kind === kind);
      let m = this.parts.get(kind);
      if (list.length > (m?.instanceMatrix.count ?? 0)) {
        if (m) { this.group.remove(m); m.dispose(); }
        m = new THREE.InstancedMesh(props.shapes[kind], props.material, 2 ** Math.ceil(Math.log2(Math.max(16, list.length))));
        m.name = `stresni-detaily-${kind}`;
        m.frustumCulled = false;
        m.receiveShadow = true;
        this.group.add(m);
        this.parts.set(kind, m);
      }
      if (!m) continue;
      m.count = list.length;
      m.visible = list.length > 0;
      list.forEach((r, i) => {
        this.anchor.position.set(r.x, r.y, r.z);
        this.anchor.rotation.set(r.kind === 'window' ? r.pitch : 0, r.yaw, 0, 'YXZ');
        this.anchor.updateMatrix();
        m.setMatrixAt(i, this.anchor.matrix);
      });
      m.instanceMatrix.needsUpdate = true;
    }
  }

  private allocate(capacity: number) {
    const m = new THREE.InstancedMesh(this.geo, this.mat, capacity);
    m.name = 'stresni-detaily';
    m.count = 0;
    m.frustumCulled = false; // výběr podle skutečné vzdálenosti jednotlivých kusů
    this.group.add(m);
    return m;
  }

  update(items: RoofDetail[]) {
    if (items.length === this.visible.length && items.every((r, i) => r === this.visible[i])) return;
    this.visible = items;
    if (this.props) { this.updateProps(items, this.props); return; }
    const capacity = items.length * 5;
    if (capacity > this.mesh.instanceMatrix.count) {
      this.group.remove(this.mesh);
      this.mesh.dispose();
      this.mesh = this.allocate(2 ** Math.ceil(Math.log2(capacity)));
    }
    const m = this.mesh, a = this.anchor, l = this.local;
    m.count = 0;
    const box = (x: number, y: number, z: number, w: number, h: number, d: number, color: number, roll = 0) => {
      l.position.set(x, y, z); l.scale.set(w, h, d); l.rotation.z = roll; l.updateMatrix();
      m.setMatrixAt(m.count, this.matrix.multiplyMatrices(a.matrix, l.matrix));
      m.setColorAt(m.count++, this.color.setHex(color));
    };
    for (const r of items) {
      a.position.set(r.x, r.y, r.z);
      a.rotation.set(r.kind === 'window' ? r.pitch : 0, r.yaw, 0, 'YXZ');
      a.updateMatrix();
      if (r.kind === 'chimney') {
        box(0, 0.4, 0, 0.75, 2.2, 0.64, 0xc8afa0);
        box(0, 1.53, 0, 0.90, 0.18, 0.79, 0x897566);
        box(0, 1.63, 0, 0.49, 0.025, 0.40, 0x453d38);
      } else if (r.kind === 'window') {
        box(0, 0.08, 0, 1.05, 0.16, 1.5, 0x70685d);
        box(0, 0.17, 0, 0.86, 0.04, 1.28, 0x506775);
      } else {
        box(0, -0.07, 0, 1.50, 1.90, 1.50, 0xd0b8a0);
        box(0, 0.39, 0.76, 0.88, 0.77, 0.05, 0x4b585d);
        // Výplň štítu: čtverec na koso stlačený ve svislé ose, spodní půlka je uvnitř vikýře.
        l.position.set(0, 0.88, 0); l.scale.set(1.06, 0.47, 1.50); l.rotation.z = 0; l.updateMatrix();
        this.matrix.multiplyMatrices(a.matrix, l.matrix).multiply(this.diamond);
        m.setMatrixAt(m.count, this.matrix);
        m.setColorAt(m.count++, this.color.setHex(0xd0b8a0));
        box(-0.43, 1.08, 0, 1.02, 0.16, 1.68, 0x754836, 0.42);
        box(0.43, 1.08, 0, 1.02, 0.16, 1.68, 0x754836, -0.42);
      }
    }
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }
}
