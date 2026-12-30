import { Color } from 'three';
import { triangulateBuildingShape } from './buildingTriangulation';
import { BAY_W } from './facade';
import { portalParts, type P, type PortalMesh } from './portalParts';
import { MODEL_PANE } from './shopRooms';

const stone = new Color('#655a4d');
const iron = new Color('#363738'), glass = new Color('#647987');
const stucco = new Color('#e5e0d4'), moulding = new Color('#bdb29a');
const mortar = new Color('#f0eadc'), wood = new Color('#604b37');
export const LAMB_GABLE_FACE = 0.66;

function lambBay(mesh: PortalMesh, bay: ReturnType<typeof portalParts>, pitch: number, doorOffset: number): void {
  const outer = 1.94, front = 1.26, back = -0.5, nose = 1.1;
  const start = pitch * 0.06, sill = pitch * 0.24, head = pitch * 0.77, deck = pitch * 0.92;
  type Point = [number, number];
  type Plan = [Point, Point, Point, Point];
  const wrap = (plan: Plan, low: number, high: number, top = true): void => {
    const at = ([s, d]: Point, y: number): P => [s, y, d];
    for (let i = 0; i < plan.length - 1; i++) {
      const a = plan[i], b = plan[i + 1];
      bay.quad(at(a, low), at(b, low), at(b, high), at(a, high), [a[1] - b[1], 0, b[0] - a[0]]);
    }
    const [a, b, c, d] = plan;
    if (top) bay.quad(at(a, high), at(b, high), at(c, high), at(d, high), [0, 1, 0]);
    bay.quad(at(a, low), at(b, low), at(c, low), at(d, low), [0, -1, 0]);
  };
  const footprint = (extra = 0): Plan =>
    [[-outer - extra, back], [-front - extra, nose + extra], [front + extra, nose + extra], [outer + extra, back]];
  mesh.setColor(moulding);
  wrap(footprint(0.13), start, start + 0.17);
  mesh.setColor(mortar);
  wrap(footprint(), start + 0.17, sill - 0.09);
  mesh.setColor(moulding);
  wrap(footprint(0.045), sill - 0.09, sill);
  wrap(footprint(0.105), head, deck - 0.08, false);
  mesh.setColor(mortar);
  wrap(footprint(0.13), deck - 0.08, deck);

  const outline = (half: number, low: number, high: number, d: number, door = false) => {
    const center = door ? doorOffset : 0;
    const left = center - half, right = center + half;
    mesh.setColor(stone);
    for (const x of [left, right - 0.12]) bay.box(x, x + 0.12, low, high, d - 0.10, d + 0.09);
    bay.box(left, right, high - 0.10, high, d - 0.10, d + 0.13);
    mesh.setColor(glass);
    bay.pane(2, door ? 3 : 2, 4 * BAY_W, () => bay.flat(left + 0.12, right - 0.12, low, high - 0.08, d), MODEL_PANE);
    mesh.setColor(wood);
    const centre = low + (high - low) * 0.58;
    bay.box(center - 0.027, center + 0.027, low, high - 0.08, d - 0.01, d + 0.038);
    bay.box(left + 0.10, right - 0.10, centre, centre + 0.046, d - 0.01, d + 0.042);
    if (door) bay.box(left + 0.11, right - 0.11, low, low + 0.23, d - 0.01, d + 0.04);
  };
  mesh.setColor(mortar);
  for (const side of [-1, 1]) {
    const s = side * (front - 0.08);
    bay.box(s - 0.155, s + 0.155, sill - 0.02, head, nose - 0.13, nose + 0.025);
  }
  outline(1.05, sill, head, nose + 0.012);

  const cheek = (side: number, a: number, b: number, low: number, high: number, lip = 0) => {
    const at = (u: number, y: number): P => [side * (front + u * (outer - front) + lip), y, nose + u * (back - nose)];
    bay.quad(at(a, low), at(b, low), at(b, high), at(a, high), [side, 0, 0.4]);
  };
  for (const side of [-1, 1]) {
    mesh.setColor(mortar);
    cheek(side, 0, 0.12, sill, head);
    cheek(side, 0.57, 1, sill, head);
    mesh.setColor(stone);
    cheek(side, 0.08, 0.61, sill, sill + 0.09, 0.025);
    cheek(side, 0.08, 0.61, head - 0.10, head, 0.025);
    mesh.setColor(glass);
    bay.pane(2, 2, 4 * BAY_W, () => cheek(side, 0.12, 0.57, sill + 0.08, head - 0.08), MODEL_PANE);
    mesh.setColor(wood);
    cheek(side, 0.32, 0.35, sill + 0.08, head - 0.08, 0.025);
    const rail = sill + (head - sill) * 0.58;
    cheek(side, 0.12, 0.57, rail, rail + 0.045, 0.025);
    mesh.setColor(moulding);
    for (let j = 0; j < 5; j++) {
      const s = side * 1.15, y = sill + (j + 0.2) * (head - sill) / 5;
      bay.block(s - 0.15, s + 0.15, y, y + 0.14, nose - 0.015, nose + 0.065, false);
    }
  }
  outline(0.68, deck + 0.025, pitch * 1.74, 0.15, true);

  mesh.setColor(iron);
  const railFront = nose + 0.036, railTop = deck + 0.74;
  bay.box(-front, front, railTop, railTop + 0.048, railFront - 0.032, railFront + 0.032);
  for (const side of [-1, 1]) {
    const from = (p: number, y: number): P => [side * (front + p * (outer - front)), y, railFront - p * 1.36];
    bay.quad(from(0, railTop), from(0.70, railTop), from(0.70, railTop + 0.045), from(0, railTop + 0.045), [side, 0, 0]);
    for (const p of [0.19, 0.38, 0.57, 0.70]) {
      const [s, , d] = from(p, 0);
      bay.block(s - 0.018, s + 0.018, deck, railTop + 0.02, d - 0.02, d + 0.02, false);
    }
  }
  for (let s = -front + 0.03; s < front; s += 0.21) {
    bay.block(s - 0.019, s + 0.019, deck, railTop + 0.02, railFront - 0.023, railFront + 0.023, false);
  }
}

/** Arkýř s balkonem, dvě patra volutového štítu a rozeklaný fronton.
 * Podle popisu NPÚ v Atlasu české architektury (objekt 684) a snímků
 * průčelí a arkýře uvedených v LICENSE-DATA.md.
 * Rozměry jsou odvozené od os průčelí a okapu vydané sítě IPR. */
export function stoneLambFacade(mesh: PortalMesh, p: ArrayLike<number>, first: number, eave: number, tile?: [number, number]): void {
  const gb = tile ? {
    setColor: (c: Color) => mesh.setColor(c),
    vert: (x: number, y: number, z: number, nx: number, ny: number, nz: number) =>
      mesh.vert(x, y, z, nx, ny, nz, tile[0], tile[1], 0),
    tri: (a: number, b: number, c: number) => mesh.tri(a, b, c),
  } : mesh;
  const pitch = (eave - first) / 3;
  const dx = p[4] - p[2], dz = p[5] - p[3];
  // Posun zvětší odstup arkýře od sousedního okna v prvním patře.
  // Dveře na balkon zůstanou v původní okenní ose.
  const shift = tile ? 0 : 0.72;
  const axis = 0.77 + shift / Math.hypot(dx, dz);
  const x = p[2] + axis * dx, z = p[3] + axis * dz;
  const bay = portalParts(gb, first, [x + dx / 2, z + dz / 2], [x - dx / 2, z - dz / 2]);
  const low = 0.22 * pitch, deck = 0.79 * pitch;
  bay.surface('plain');
  if (tile) {
    const half = 0.88, face = 0.80, back = -0.02;
    gb.setColor(stone);
    bay.quad([-half, deck, back], [half, deck, back], [half, deck, face], [-half, deck, face], [0, 1, 0]);
    bay.quad([-half, deck, back], [half, deck, back], [half, low, face], [-half, low, face], [0, -1, 0]);
    for (const side of [-1, 1]) {
      const s = side * half, upper: P = [s, deck, back];
      bay.quad([s, low, face], [s, deck, face], upper, upper, [side, 0, 0]);
    }
    gb.setColor(glass);
    bay.flat(-half, half, low, deck, face);
  } else lambBay(gb, bay, pitch, shift);

  const gable = portalParts(gb, eave, [p[12], p[13]], [p[36], p[37]]);
  gable.surface('plain');
  const slab = (profile: readonly (readonly [number, number])[], d0: number, d1: number): void => {
    const point = (i: number, d: number): P => [profile[i][0], profile[i][1], d];
    for (const [a, b, c] of triangulateBuildingShape(profile.map(([x, y]) => ({ x, y })), [])) {
      gable.quad(point(a, d1), point(b, d1), point(c, d1), point(c, d1), [0, 0, 1]);
    }
    for (let a = 0; a < profile.length; a++) {
      const b = (a + 1) % profile.length;
      gable.quad(point(a, d0), point(b, d0), point(b, d1), point(a, d1),
        [profile[b][1] - profile[a][1], profile[a][0] - profile[b][0], 0]);
    }
  };
  gb.setColor(stucco);
  if (tile) {
    slab([[-4.5, 1.53], [4.5, 1.53], [3.13, 4.54], [0, 6.03], [-3.13, 4.54]], -0.03, LAMB_GABLE_FACE);
    gb.setColor(moulding);
    // Pás má v přehledu šikmý podhled, vodorovný vršek a oba boky.
    // Zadní hrana je zapuštěná do štítu.
    const ledge = (half: number, low: number, top: number, front: number): void => {
      const back = 0.655;
      const a: P = [-half, top, back], b: P = [half, top, back];
      const c: P = [half, top, front], d: P = [-half, top, front];
      const e: P = [-half, low, back], f: P = [half, low, back];
      gable.quad(a, b, c, d, [0, 1, 0]);
      gable.quad(e, f, c, d, [0, -1, 1]);
      gable.quad(a, d, e, e, [-1, 0, 0]);
      gable.quad(b, c, f, f, [1, 0, 0]);
    };
    ledge(3.68, 2.46, 2.68, 0.80);
    ledge(2.83, 4.49, 4.66, 0.82);
    return;
  }
  // Obě půdní okna jsou v líci souvislé plochy štítu.
  const shoulder: [number, number][] = [[5.48, 0.03], [5.48, 0.26], [5.42, 0.43],
    [5.23, 0.60], [5.03, 0.80], [4.85, 1.08], [4.74, 1.38], [4.70, 1.76],
    [4.70, 2.34], [4.17, 2.51], [4.15, 2.76], [4.08, 3.03], [3.93, 3.23],
    [3.69, 3.37], [3.46, 3.47], [3.29, 3.66], [3.20, 3.92], [3.18, 4.54]];
  slab([...shoulder, ...shoulder.slice().reverse().map(([s,y]): [number, number] => [-s,y])], -0.35, LAMB_GABLE_FACE);

  gb.setColor(moulding);
  gable.box(-gable.half, gable.half, -pitch - 0.11, -pitch + 0.03, -0.28, 0.91);
  gable.box(-gable.half, gable.half, -0.37, -0.14, -0.28, 0.88);
  gb.setColor(stucco);
  gable.box(-gable.half - 0.04, gable.half + 0.04, -0.14, 0.03, -0.30, 0.97);
  gable.box(-gable.half - 0.08, gable.half + 0.08, 0.03, 0.12, -0.31, 1.03);
  gb.setColor(moulding);
  gable.box(-4.72, 4.72, 2.35, 2.51, 0.62, 0.82);
  gable.box(-4.79, 4.79, 2.49, 2.61, 0.61, 0.91);
  gable.box(-3.30, 3.30, 4.49, 4.66, 0.61, 0.86);
  for (const side of [-1, 1]) {
    for (const s of [side * 2.42, side * 4.39]) {
      gable.box(s - 0.13, s + 0.13, 0.15, 2.36, 0.65, 0.79);
      gable.box(s - 0.17, s + 0.17, 0.14, 0.28, 0.64, 0.85);
    }
    const scroll = side * 3.46;
    for (let i = 0; i < 10; i++) {
      const point = (k: number, r: number, d: number): P =>
        [scroll + r * Math.cos(k * Math.PI / 5), 3.16 + r * Math.sin(k * Math.PI / 5), d];
      gable.quad(point(i, 0.43, 0.65), point(i + 1, 0.43, 0.65),
        point(i + 1, 0.33, 0.82), point(i, 0.33, 0.82), [0, 0, 1]);
      const center: P = [scroll, 3.16, 0.78];
      gable.quad(point(i, 0.33, 0.82), point(i + 1, 0.33, 0.82), center, center, [0, 0, 1]);
    }
    for (const [s, y] of [[side * 5.57, 0.12], [side * 4.58, 2.62]]) {
      gable.box(s - 0.17, s + 0.17, y, y + 0.25, 0.25, 0.72);
      gable.lathe(s, 0.50, [[0.12, y + 0.25], [0.20, y + 0.39], [0.14, y + 0.54],
        [0, y + 0.60]], 6, true);
    }
    const a = side * 3.33, b = side * 0.25;
    const profile: [number, number][] = [[a, 4.59], [b, 4.59], [b, 6.03]];
    slab(side > 0 ? profile.reverse() : profile, -0.03, 0.73);
    const shoulder: [number, number][] = [[a, 4.59], [b, 6.03], [b, 6.19], [a, 4.77]];
    slab(side > 0 ? shoulder.reverse() : shoulder, -0.03, 0.93);
  }
  gable.lathe(0, 0.48, [[0.18, 4.65], [0.18, 5.38], [0.12, 5.53], [0.23, 5.68], [0.16, 5.87], [0, 6.03]], 8);
}
