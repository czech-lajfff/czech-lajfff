// Článkový vůz v nízké až vysoké kvalitě: v oblouku se tuhá karoserie rozdělí v kloubech na články (stejná dávka, žádné
// volání kreslení navíc), na přímé koleji zůstává celá. Usazení článků počítá tramSeat.ts.
import * as THREE from 'three';
import { ColorGeo } from '../vehicles/colorGeo';
import type { SeatPlan, SectionPose } from './tramSeat';

const BELLOWS = '#2b2b2b';
/** měch přesahuje kloub o tolik, aby na vnější straně oblouku nevznikla mezera (m) */
const LAP = 0.22;
/** měch: polovina šířky, podlaha a střecha; vůz s vnitřkem, kterým hráč jede, má nižší strop */
export const JOINT = [1.09, 0.37, 2.66] as const, RIDE_JOINT = [1.09, 0.37, 2.57] as const;

/** polorovina z ≥ cut (side 1) nebo z ≤ cut (side −1); vrcholy na řezu se dopočítají */
function clip(src: THREE.BufferGeometry, cut: number, side: 1 | -1): THREE.BufferGeometry {
  const names = ['position', 'normal', 'color'], attrs = names.map((n) => src.getAttribute(n)), out: number[][] = names.map(() => []), index: number[] = [];
  const pos = attrs[0], idx = src.index!, kept = new Map<number, number>();
  let count = 0;
  const copy = (v: number): number => {
    let k = kept.get(v);
    if (k === undefined) { kept.set(v, k = count++); attrs.forEach((a, i) => out[i].push(a.getX(v), a.getY(v), a.getZ(v))); }
    return k;
  };
  const inside = (v: number) => (pos.getZ(v) - cut) * side >= 0;
  const between = (a: number, b: number): number => {
    const t = (cut - pos.getZ(a)) / (pos.getZ(b) - pos.getZ(a));
    attrs.forEach((at, i) => { for (let c = 0; c < 3; c++) { const p = at.getComponent(a, c); out[i].push(p + (at.getComponent(b, c) - p) * t); } });
    return count++;
  };
  for (let i = 0; i < idx.count; i += 3) {
    const poly: number[] = [];
    for (let k = 0; k < 3; k++) {
      const a = idx.getX(i + k), b = idx.getX(i + (k + 1) % 3);
      if (inside(a)) poly.push(copy(a));
      if (inside(a) !== inside(b)) poly.push(between(a, b));
    }
    for (let k = 2; k < poly.length; k++) index.push(poly[0], poly[k - 1], poly[k]);
  }
  const g = new THREE.BufferGeometry();
  names.forEach((n, i) => g.setAttribute(n, new THREE.Float32BufferAttribute(out[i], 3)));
  g.setIndex(index);
  return g;
}

/** články karoserie, každý kolem svého středu; `joint` = polovina šířky měchu, výška podlahy a střechy */
export function splitBody(body: THREE.BufferGeometry, plan: SeatPlan, joint: readonly [number, number, number]): THREE.BufferGeometry[] {
  const [w, y0, y1] = joint, last = plan.sections.length - 1;
  return plan.sections.map((s, i) => {
    let part = body;
    if (i) part = clip(part, s.z1, -1);
    if (i < last) part = clip(part, s.z0, 1);
    const g = new ColorGeo();
    const lap = (a: number, b: number) => {
      for (const x of [-w, w]) g.span(x - 0.02, x + 0.02, y0, y1, a, b, BELLOWS);
      for (const y of [y0, y1]) g.span(-w, w, y - 0.02, y + 0.02, a, b, BELLOWS);
    };
    if (i) lap(s.z1 - 0.02, s.z1 + LAP);
    if (i < last) lap(s.z0 - LAP, s.z0 + 0.02);
    const extra = g.build(), n = part.getAttribute('position').count, out = new THREE.BufferGeometry();
    for (const name of ['position', 'normal', 'color']) {
      const a = part.getAttribute(name).array, b = extra.getAttribute(name).array, all = new Float32Array(a.length + b.length);
      all.set(a); all.set(b, a.length);
      out.setAttribute(name, new THREE.BufferAttribute(all, 3));
    }
    out.setIndex([...part.index!.array, ...Array.from(extra.index!.array, (v) => v + n)]);
    out.translate(0, 0, -(s.z0 + s.z1) / 2);
    out.computeBoundingBox(); out.computeBoundingSphere();
    return out;
  });
}

/** od tohoto vybočení článku proti tuhému vozu (m) se kreslí články */
const BENT = 0.05;

/** usazený vůz: polohy článků a převod míst ve voze (x napříč, z od středu dopředu) do světa */
export class TramSeat {
  poses: SectionPose[] = [];
  bent = false;
  /** poslední poloha celého vozu na koleji; stojící vůz ji převezme bez výpočtu */
  rest: { x: number; y: number; z: number; h: number } | null = null;
  constructor(readonly plan: SeatPlan) {}

  /** převezme články a vrátí polohu celého vozu: střed prostředního článku a směr od prvního k poslednímu */
  set(poses: SectionPose[]): SectionPose {
    this.poses = poses;
    const { sections } = this.plan, n = poses.length, mid = poses[n >> 1];
    if (n === 1) { this.bent = false; return mid; }
    const a = poses[0], b = poses[n - 1], h = Math.atan2(a.x - b.x, a.z - b.z);
    this.bent = poses.some((p, i) => {
      const z = (sections[i].z0 + sections[i].z1) / 2, half = (sections[i].z1 - sections[i].z0) / 2;
      return Math.hypot(mid.x + Math.sin(h) * z - p.x, mid.z + Math.cos(h) * z - p.z) + Math.abs(Math.sin(p.h - h)) * half > BENT;
    });
    return { x: mid.x, z: mid.z, h };
  }

  /** tuhý vůz srovná podle předního článku (pohled z kabiny řidiče) */
  alignFront(node: THREE.Object3D): void {
    const p = this.poses[0], s = this.plan.sections[0], z = (s.z0 + s.z1) / 2;
    node.position.x = p.x - Math.sin(p.h) * z; node.position.z = p.z - Math.cos(p.h) * z;
    node.rotation.set(0, p.h, 0);
  }

  /** ze souřadnic vozu do světa pro místa v článku `i` */
  sectionMatrix(i: number, y: number, out: THREE.Matrix4): THREE.Matrix4 {
    const p = this.poses[i], s = this.plan.sections[i], z = (s.z0 + s.z1) / 2;
    return out.makeRotationY(p.h).setPosition(p.x - Math.sin(p.h) * z, y, p.z - Math.cos(p.h) * z);
  }

  section(z: number): number {
    const { sections } = this.plan;
    let i = 0;
    while (i < sections.length - 1 && z < sections[i].z0) i++;
    return i;
  }

  /** místo ve voze do světa (x a z v `out`, výška se nemění); vrací směr článku */
  place(x: number, z: number, out: { x: number; z: number }): number {
    const i = this.section(z), p = this.poses[i], s = this.plan.sections[i], dz = z - (s.z0 + s.z1) / 2, c = Math.cos(p.h), n = Math.sin(p.h);
    out.x = p.x + n * dz + c * x; out.z = p.z + c * dz - n * x;
    return p.h;
  }

  /** světové místo zpět do souřadnic vozu, v článku, ve kterém leží */
  local(x: number, z: number): { x: number; z: number } {
    let best = Infinity, out = { x: 0, z: 0 };
    this.poses.forEach((p, i) => {
      const s = this.plan.sections[i], dx = x - p.x, dz = z - p.z, c = Math.cos(p.h), n = Math.sin(p.h), along = n * dx + c * dz;
      const over = Math.abs(along) - (s.z1 - s.z0) / 2;
      if (over < best) { best = over; out = { x: c * dx - n * dz, z: along + (s.z0 + s.z1) / 2 }; }
    });
    return out;
  }

  /** přední (1) nebo zadní (−1) konec vozu na ose */
  end(side: 1 | -1): { x: number; z: number } {
    const out = { x: 0, z: 0 };
    this.place(0, side * this.plan.half, out);
    return out;
  }
}

/** usazení vozu u kamery; dál od ní, u vlaku a autobusu chybí */
export const seatOf = (node: THREE.Object3D): TramSeat | undefined => node.userData.seat as TramSeat | undefined;

const carried = new THREE.Matrix4();
/**
 * Cedule linky je dítětem celého vozu, ale obě tabule (čelní i boční) má vpečené na prvním článku: v oblouku se proto
 * celá hýbe s ním. Bez oblouku nebo bez usazení (`bent` = false) sedí na svém místě ve voze.
 */
export function carrySign(sign: THREE.Object3D, node: THREE.Object3D, bent: boolean): void {
  const seat = seatOf(node);
  if (!bent || !seat) { sign.position.set(0, 0, 0); sign.rotation.y = 0; return; }
  const e = seat.sectionMatrix(0, 0, carried).elements, a = node.rotation.y, dx = e[12] - node.position.x, dz = e[14] - node.position.z;
  sign.position.set(Math.cos(a) * dx - Math.sin(a) * dz, 0, Math.sin(a) * dx + Math.cos(a) * dz);
  sign.rotation.y = seat.poses[0].h - a;
}

/**
 * Matice, ve které sedí světla jednoho konce vozu (souřadnice vozu od středu): v oblouku krajní článek, jinak celý vůz.
 */
export function endMatrix(node: THREE.Object3D, end: 'head' | 'tail', out: THREE.Matrix4): THREE.Matrix4 {
  const seat = seatOf(node);
  if (seat?.bent) return seat.sectionMatrix(end === 'head' ? 0 : seat.poses.length - 1, node.position.y, out);
  node.updateMatrix();
  return out.copy(node.matrix);
}
