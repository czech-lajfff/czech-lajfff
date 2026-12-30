import { Color } from 'three';
import { portalParts, type P, type PortalMesh } from './portalParts';
import { MODEL_PANE } from './shopRooms';
import { COVER } from './roofDetails';
import { triangulateBuildingShape } from './buildingTriangulation';

export const KOUNICKY = 60019;
export const kounickyFrontEdge = (edge: number) => edge >= 7 && edge < 17;
export const KOUNICKY_COLOUR = '#ded6c9';
export const kounickyPlaster = new Color(KOUNICKY_COLOUR);
const trim = new Color('#e5dfd1'), shade = new Color('#b6ab98');
const frame = new Color('#f4f2e9');
const sculpture = new Color('#e7ddcd'), belt = new Color('#cbbfae');
const wood = new Color('#876044'), glass = new Color('#596871'), iron = new Color('#342f2c');
const tileRed = new Color('#933f31'), gutter = new Color('#607065');
type Pair = [number, number];

/** Průčelí čp. 277 do Mostecké. Líc sleduje zaměřené odsazení kolem
 * portálu. Kóty oken vycházejí ze dvou pater mezi chodníkem a okapem. */
export function kounickyFacade(mesh: PortalMesh, p: ArrayLike<number>, eave: number, ground: number, tile?: Pair): void {
  const approximate = !!tile && p.length === 14;
  const a: Pair = approximate ? [p[12], p[13]] : [p[34], p[35]];
  const b: Pair = approximate ? [p[10], p[11]] : [p[14], p[15]];
  const width = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const rise = eave - ground;
  if (!(width > 20 && width < 23 && rise > 9)) return;
  const [ux, uz] = [(b[0] - a[0]) / width, (b[1] - a[1]) / width];
  const half = width / 2;
  const front: Pair[] = approximate ? [[-half, 0], [-3.28, 1.07], [1.43, 1.14], [half, 0]] : [];
  for (let i = approximate ? 6 : 17; i >= 7; i--) {
    const dx = p[2 * i] - a[0], dz = p[2 * i + 1] - a[1];
    front.push([ux * dx + uz * dz - half, -uz * dx + ux * dz]);
  }
  let roofSpring: number | undefined;
  let headCorner: number | undefined;
  const gb: PortalMesh = {
    setColor: (c: Color) => mesh.setColor(c),
    vert: (x, y, z, nx, ny, nz, u, v, mark, code) => {
      if (tile) return mesh.vert(x, y, z, nx, ny, nz, tile[0], tile[1], Number(roofSpring === undefined));
      if (roofSpring !== undefined) {
        const roofY = -1 - Math.max(0, y - roofSpring);
        return mesh.vert(x, y, z, nx, ny, nz, x * ux + z * uz, roofY, COVER.tile, roofY);
      }
      if (headCorner !== undefined) mesh.setColor(headCorner++ < 2 ? belt : trim);
      return mesh.vert(x, y, z, nx, ny, nz, u, v, mark, code);
    },
    tri: (x: number, y: number, z: number) => mesh.tri(x, y, z),
  };
  const bay = portalParts(gb, eave, a, b);
  const frontDepth = (s: number, radius = 0): number => {
    let d = 0;
    for (let i = 1; i < front.length; i++) {
      const [x0, d0] = front[i - 1], [x1, d1] = front[i];
      if (s + radius < Math.min(x0, x1) || s - radius > Math.max(x0, x1)) continue;
      if (x0 === x1) { d = Math.max(d, d0, d1); continue; }
      const at = (x: number) => d0 + (d1 - d0) * Math.max(0, Math.min(1, (x - x0) / (x1 - x0)));
      d = Math.max(d, at(s - radius), at(s + radius));
    }
    return d;
  };
  const middle = approximate ? 1 : 4;
  const center = (front[middle][0] + front[middle + 1][0]) / 2;

  // Římsa překlenuje malé odskoky líce širokými náběhy. Do oblouku
  // stoupá esovitě, takže jeho ramena výškou i sklonem navazují na kladí.
  const leftShoulder = front[1][0] - 0.92, rightShoulder = front[front.length - 2][0] + 0.92;
  const cornice: Pair[] = approximate ? front : [
    front[0], [leftShoulder, frontDepth(leftShoulder)], front[middle], front[middle + 1],
    [rightShoulder, frontDepth(rightShoulder)], front[front.length - 1],
  ];
  const arcHalf = width * 0.175, riseArc = rise * 0.125;
  const archAt = (s: number) => {
    const t = Math.max(0, 1 - Math.abs(s - center) / arcHalf);
    return riseArc * t * t * (3 - 2 * t);
  };
  const steps = tile ? 6 : 12;
  const arcStations = Array.from({ length: steps + 1 }, (_, i) => center - arcHalf + 2 * arcHalf * i / steps);
  const profile: Pair[] = [cornice[0]];
  for (let i = 1; i < cornice.length; i++) {
    const [s0, d0] = cornice[i - 1], [s1, d1] = cornice[i];
    if (s0 < s1) for (const s of arcStations) if (s > s0 && s < s1) profile.push([s, d0 + (d1 - d0) * (s - s0) / (s1 - s0)]);
    profile.push(cornice[i]);
  }
  for (let i = 1; i < profile.length; i++) {
    const [s0, d0] = profile[i - 1], [s1, d1] = profile[i];
    const y0 = archAt(s0), y1 = archAt(s1);
    const left = (y: number, d: number): P => [s0, y, d0 + d];
    const right = (y: number, d: number): P => [s1, y, d1 + d];
    const band = (low: number, high: number, dLow: number, dHigh: number, out: P) =>
      bay.quad(left(y0 + low, dLow), right(y1 + low, dLow), right(y1 + high, dHigh), left(y0 + high, dHigh), out);
    gb.setColor(kounickyPlaster);
    bay.quad(left(-0.46, 0.035), right(-0.46, 0.035), right(y1 - 0.39, 0.035), left(y0 - 0.39, 0.035), [0, 0, 1]);
    gb.setColor(shade);
    band(-0.46, -0.28, 0.05, 0.27, [0, -1, 1]);
    gb.setColor(trim);
    band(-0.28, -0.12, 0.27, 0.50, [0, -1, 1]);
    band(-0.12, 0.08, 0.50, 0.59, [0, 0, 1]);
    gb.setColor(gutter);
    band(0.08, 0.24, 0.59, 0.48, [0, 1, 1]);
    band(0.24, 0.24, 0.48, -0.16, [0, 1, 0]);
    // Atika má vlastní tloušťku a nižší vodorovná ramena pod vikýři.
    const attic0 = Math.max(1.09, y0 + 0.25), attic1 = Math.max(1.09, y1 + 0.25);
    gb.setColor(kounickyPlaster);
    bay.quad(left(0.01, -0.02), right(0.01, -0.02), right(attic1, -0.02), left(attic0, -0.02), [0, 0, 1]);
    bay.quad(left(attic0, -0.02), right(attic1, -0.02), right(attic1, -0.52), left(attic0, -0.52), [0, 1, 0]);
    bay.quad(left(attic0, -0.52), right(attic1, -0.52), right(0.04, -0.52), left(0.04, -0.52), [0, 0, -1]);
    gb.setColor(trim);
    bay.quad(left(attic0 - 0.10, 0.01), right(attic1 - 0.10, 0.01), right(attic1, 0.01), left(attic0, 0.01), [0, 0, 1]);
  }
  const corniceEnd: Pair[] = [[0.035, -0.46], [0.05, -0.46], [0.27, -0.28], [0.50, -0.12],
    [0.59, 0.08], [0.48, 0.24], [-0.16, 0.24], [-0.17, 0.01]];
  const endTriangles = triangulateBuildingShape(corniceEnd.map(([x, y]) => ({ x, y })), []);
  for (const [s, d] of [front[0], front[front.length - 1]]) {
    const side: P = [Math.sign(s), 0, 0];
    gb.setColor(trim);
    for (const [a, b, c] of endTriangles) {
      const end = (i: number): P => [s, corniceEnd[i][1], d + corniceEnd[i][0]];
      bay.quad(end(a), end(b), end(c), end(c), side);
    }
    gb.setColor(kounickyPlaster);
    // Dolní díl atiky končí přesně na zadní hraně čela římsy.
    // Nad oplechováním už je čelo atiky v celé své tloušťce.
    bay.quad([s, 0.01, d - 0.17], [s, 0.01, d - 0.52], [s, 0.24, d - 0.52], [s, 0.24, d - 0.16], side);
    bay.quad([s, 0.24, d - 0.02], [s, 0.24, d - 0.52], [s, 1.09, d - 0.52], [s, 1.09, d - 0.02], side);
  }

  const curve = (x: number, y: number, halfWidth: number, lift: number, steps: number): Pair[] =>
    Array.from({ length: steps + 1 }, (_, i) => {
      const angle = Math.PI * i / steps;
      return [x - halfWidth * Math.cos(angle), y + lift * Math.sin(angle)];
    });
  const archedFace = (x: number, low: number, spring: number, width: number, height: number, d: number, steps: number, turn = 1) => {
    const normal: P = [0, 0, turn];
    bay.quad([x - width, low, d], [x + width, low, d], [x + width, spring, d], [x - width, spring, d], normal);
    const top = curve(x, spring, width, height, steps);
    for (let i = 1; i < top.length; i++) {
      const [s0, y0] = top[i - 1], [s1, y1] = top[i];
      bay.quad([x, spring, d], [s0, y0, d], [s1, y1, d], [s1, y1, d], normal);
    }
  };
  for (const sign of [-1, 1]) {
    const s = center + sign * 5.85, d = frontDepth(s, 0.85) - 0.31;
    const dormerTop = rise * 0.22, spring = dormerTop - 0.70;
    const steps = tile ? 4 : 6;
    const hood = curve(s, spring, 1.02, 0.70, steps);
    gb.setColor(kounickyPlaster);
    archedFace(s, 0.91, spring - 0.02, 0.93, 0.62, d, steps);
    archedFace(s, 0.91, spring + 0.25, 0.93, 0.63, d - 1.83, steps, -1);
    for (const side of [-1, 1]) {
      const edge = s + side * 0.92;
      bay.quad([edge, 0.91, d], [edge, 0.91, d - 1.83], [edge, spring + 0.26, d - 1.83], [edge, spring, d], [side, 0, 0]);
    }
    gb.setColor(tileRed);
    roofSpring = eave + spring;
    const fascia = curve(s, spring - 0.02, 0.93, 0.62, steps);
    for (let i = 1; i < hood.length; i++) {
      const [s0, y0] = hood[i - 1], [s1, y1] = hood[i];
      bay.quad([s0, y0, d + 0.15], [s1, y1, d + 0.15], [s1, y1 + 0.26, d - 1.83], [s0, y0 + 0.26, d - 1.83], [0, 1, 0]);
      bay.quad([s0, y0 - 0.10, d + 0.15], [s1, y1 - 0.10, d + 0.15], [s1, y1, d + 0.15], [s0, y0, d + 0.15], [0, 0, 1]);
      const [a, ya] = fascia[i - 1], [b, yb] = fascia[i];
      bay.quad([s0, y0 - 0.10, d + 0.15], [s1, y1 - 0.10, d + 0.15], [b, yb, d], [a, ya, d], [0, -1, 0]);
    }
    roofSpring = undefined;
    gb.setColor(frame);
    const sill = 1.03, crown = spring + 0.27;
    archedFace(s, sill, crown - 0.28, 0.50, 0.28, d + 0.025, steps);
    gb.setColor(glass);
    archedFace(s, sill + 0.08, crown - 0.28, 0.41, 0.20, d + 0.034, steps);
    gb.setColor(frame);
    bay.flat(s - 0.025, s + 0.025, sill + 0.08, crown - 0.10, d + 0.04);
    const bar = (sill + crown) / 2;
    bay.flat(s - 0.41, s + 0.41, bar, bar + 0.045, d + 0.04);
  }
  if (tile) return;

  const floor = -rise, first = floor + rise * 0.35, second = floor + rise * 0.67;
  for (let i = 1; i < cornice.length; i++) {
    const [s0, d0] = cornice[i - 1], [s1, d1] = cornice[i];
    gb.setColor(belt);
    bay.quad([s0, first - 0.33, d0 + 0.21], [s1, first - 0.33, d1 + 0.21],
      [s1, first - 0.02, d1 + 0.27], [s0, first - 0.02, d0 + 0.27], [0, 0, 1]);
    gb.setColor(trim);
    bay.quad([s0, first - 0.02, d0 + 0.27], [s1, first - 0.02, d1 + 0.27],
      [s1, first + 0.02, d1 - 0.01], [s0, first + 0.02, d0 - 0.01], [0, 1, 0]);
    bay.quad([s0, first - 0.33, d0 - 0.06], [s1, first - 0.33, d1 - 0.06],
      [s1, first - 0.33, d1 + 0.21], [s0, first - 0.33, d0 + 0.21], [0, -1, 0]);
  }
  for (const [s, d] of [front[0], front[front.length - 1]]) {
    bay.quad([s, first - 0.33, d - 0.06], [s, first - 0.33, d + 0.21],
      [s, first - 0.02, d + 0.27], [s, first + 0.02, d - 0.01], [Math.sign(s), 0, 0]);
  }
  const pane = (x: number, low: number, high: number, halfWidth: number, round: number, d: number, col: number, row: number) => {
    const face = (width: number, inset: number, depth: number) => {
      if (round) archedFace(x, low + inset, high - round, width, round - inset, depth, 4);
      else bay.flat(x - width, x + width, low + inset, high - inset, depth);
    };
    const back = frontDepth(x) - 0.03;
    gb.setColor(shade);
    bay.box(x - halfWidth, x + halfWidth, low, high - round, back, d + 0.02);
    gb.setColor(frame);
    face(halfWidth, 0, d + 0.035);
    gb.setColor(glass);
    bay.pane(col, row, width, () => face(halfWidth - 0.085, 0.085, d + 0.05), MODEL_PANE);
    gb.setColor(frame);
    bay.flat(x - 0.024, x + 0.024, low + 0.085, high - 0.14, d + 0.054);
    const bar = low + (high - low) * 0.51;
    bay.flat(x - halfWidth + 0.085, x + halfWidth - 0.085, bar, bar + 0.048, d + 0.055);
  };
  const head = (s: number, y: number, d: number) => {
    const shape: Pair[] = [[-0.96, 0], [-0.66, 0.06], [0, 0.235], [0.66, 0.06], [0.96, 0]];
    for (let i = 1; i < shape.length; i++) {
      const [x0, y0] = shape[i - 1], [x1, y1] = shape[i];
      const at = (x: number, h: number, offset: number): P => [s + x, y + h, d + offset];
      headCorner = 0;
      bay.quad(at(x0, y0, 0.19), at(x1, y1, 0.19), at(x1, y1 + 0.16, 0.19), at(x0, y0 + 0.16, 0.19), [0, 0, 1]);
      headCorner = undefined;
      gb.setColor(trim);
      bay.quad(at(x0, y0 + 0.16, 0.19), at(x1, y1 + 0.16, 0.19), at(x1, y1 + 0.16, -0.04), at(x0, y0 + 0.16, -0.04), [0, 1, 0]);
    }
  };
  const halfWindow = width * 0.033;
  const groundSill = floor + rise * 0.092, firstSill = first + rise * 0.043, secondSill = second + rise * 0.058;
  const firstHead = firstSill + rise * 0.185;
  for (const sign of [-1, 1]) {
    const inner = sign < 0 ? front[1][0] : front[front.length - 2][0];
    const outer = sign * half;
    for (let column = 1; column <= 3; column++) {
      // Každé okno leží celé na přímém křídle. Na krátkých odskocích
      // paty pilastrů se ostění ani čelo okna neláme.
      const clearPilaster = sign < 0 && column < 3 ? (3 - column) * -0.22 : 0;
      const s = inner + (outer - inner) * (column - 0.5) / 3 + clearPilaster;
      const d = frontDepth(s, halfWindow + 0.01), col = 4 + sign * column;
      pane(s, groundSill, groundSill + rise * 0.16, halfWindow, 0.36, d, col, 1);
      pane(s, firstSill, firstHead, halfWindow, 0.43, d, col, 2);
      head(s, firstHead + 0.04, d);
      pane(s, secondSill, secondSill + rise * 0.15, halfWindow, 0, d, col, 3);
    }
  }
  const d = frontDepth(center, 1.65), portalSpring = first - 1.39;
  gb.setColor(trim);
  archedFace(center, floor - 0.20, portalSpring, 1.7, 1.02, d + 0.07, 8);
  gb.setColor(wood);
  archedFace(center, floor - 0.15, portalSpring, 1.42, 0.83, d + 0.085, 8);
  gb.setColor(shade);
  bay.flat(center - 0.026, center + 0.026, floor - 0.15, portalSpring + 0.8, d + 0.09);
  gb.setColor(trim);
  const pilasters = width * 0.15;
  for (const sign of [-1, 1]) {
    const s = center + sign * 1.91;
    bay.box(s - 0.34, s + 0.34, floor - 0.12, floor + 0.43, d - 0.2, d + 0.66);
    bay.shaft(s, d + 0.30, floor + 0.38, first - 0.41, 0.29, 0.25);
    bay.box(s - 0.33, s + 0.33, first - 0.45, first - 0.15, d - 0.12, d + 0.63);
    const pilaster = center + sign * pilasters, pilasterD = frontDepth(pilaster, 0.43);
    bay.box(pilaster - 0.43, pilaster + 0.43, first, -0.68, pilasterD - 0.20, pilasterD + 0.08);
    bay.box(pilaster - 0.49, pilaster + 0.49, -0.68, -0.34, pilasterD - 0.24, pilasterD + 0.18);
    bay.box(pilaster - 0.46, pilaster + 0.46, first, first + 0.21, pilasterD - 0.22, pilasterD + 0.14);
  }
  bay.box(center - pilasters + 0.37, center + pilasters - 0.37, -0.64, -0.43, d - 0.62, d + 0.20);
  const plan: Pair[] = [[center - 2.28, d - 0.62], [center - 2.26, d + 0.49],
    [center - 1.62, d + 1.0], [center, d + 1.19], [center + 1.62, d + 1.0],
    [center + 2.26, d + 0.49], [center + 2.28, d - 0.62]];
  for (let i = 1; i < plan.length; i++) {
    const point = ([s, depth]: Pair, y: number): P => [s, y, depth];
    const a = plan[i - 1], b = plan[i];
    gb.setColor(trim);
    bay.quad(point(a, first - 0.23), point(b, first - 0.23), point(b, first), point(a, first), [0, 0, 1]);
    bay.quad([center, first, d - 0.50], point(a, first), point(b, first), point(b, first), [0, 1, 0]);
    bay.quad([center, first - 0.23, d - 0.50], point(a, first - 0.23), point(b, first - 0.23), point(b, first - 0.23), [0, -1, 0]);
    gb.setColor(iron);
    bay.quad(point(a, first + 0.79), point(b, first + 0.79), point(b, first + 0.845), point(a, first + 0.845), [0, 0, 1]);
    for (const t of [0.2, 0.5, 0.8]) {
      const x = a[0] + (b[0] - a[0]) * t, z = a[1] + (b[1] - a[1]) * t;
      bay.block(x - 0.018, x + 0.018, first, first + 0.8, z - 0.021, z + 0.021, false);
    }
  }
  gb.setColor(trim);
  for (const sign of [-1, 1]) {
    const s = center + sign * 2.23;
    bay.box(s - 0.14, s + 0.14, first, first + 0.88, d + 0.35, d + 0.62);
    bay.box(s - 0.17, s + 0.17, first + 0.82, first + 0.94, d + 0.32, d + 0.65);
  }
  pane(center, first + 0.04, second - 0.43, 0.64, 0.51, d, 4, 2);
  for (const sign of [-1, 1]) pane(center + sign * 1.22, first + 0.16, second - 0.92, 0.53, 0, d, 4, 2);
  pane(center, secondSill, secondSill + rise * 0.15, halfWindow, 0, d, 4, 3);

  // Sochy v siluetě a reliéfy na líci. Rozměry jsou zjednodušené
  // podle fotografie, aby se ulice vešla do jedné dávky fasády.
  const relief = (outline: Pair[], depth: (s: number) => number, thickness: number, back: boolean) => {
    const at = (i: number, front: boolean): P => {
      const [s, y] = outline[i];
      return [s, y, depth(s) + (front ? thickness : 0)];
    };
    for (const [a, b, c] of triangulateBuildingShape(outline.map(([x, y]) => ({ x, y })), [])) {
      bay.quad(at(a, true), at(b, true), at(c, true), at(c, true), [0, 0, 1]);
      if (back) bay.quad(at(a, false), at(b, false), at(c, false), at(c, false), [0, 0, -1]);
    }
    const order = Math.sign(outline.reduce((sum, [x, y], i) => {
      const [a, b] = outline[(i + 1) % outline.length];
      return sum + x * b - a * y;
    }, 0));
    for (let a = 0; a < outline.length; a++) {
      const b = (a + 1) % outline.length;
      bay.quad(at(a, false), at(b, false), at(b, true), at(a, true),
        [order * (outline[b][1] - outline[a][1]), order * (outline[a][0] - outline[b][0]), 0]);
    }
  };
  const atticTop = (s: number) => Math.max(1.09, archAt(s) + 0.25);
  const atticDepth = (s: number) => {
    const i = cornice.findIndex(([x]) => x >= s);
    const [a, b] = [cornice[i - 1], cornice[i]];
    return a[1] + (b[1] - a[1]) * (s - a[0]) / (b[0] - a[0]) - 0.43;
  };
  const onAttic = (profile: Pair[], s: number, sign: number) =>
    profile.map(([x, y]): Pair => [s + sign * x, atticTop(s + sign * x) + y - 0.015]);
  gb.setColor(sculpture);
  const vase = atticTop(center);
  bay.lathe(center, atticDepth(center) + 0.48, [[0.21, vase - 0.04], [0.20, vase + 0.19],
    [0.29, vase + 0.49], [0.15, vase + 0.76], [0.20, vase + 0.92], [0, vase + 0.99]], 6);
  const reclining: Pair[] = [[0, 0], [1.32, 0], [1.31, 0.15], [0.91, 0.20], [0.53, 0.43],
    [0.34, 0.60], [0.13, 0.58], [0.09, 0.39], [0, 0.23]];
  const putto: Pair[] = [[-0.21, 0], [0.22, 0], [0.20, 0.32], [0.09, 0.61], [-0.08, 0.58], [-0.17, 0.35]];
  const sculptureFoot = (s: number) => atticDepth(s) + 0.10;
  for (const sign of [-1, 1]) {
    relief(onAttic(reclining, center + sign * 2.03, sign), sculptureFoot, 0.25, true);
    for (const distance of [4.67, 7.72]) relief(onAttic(putto, center + sign * distance, sign), sculptureFoot, 0.23, true);
  }
  gb.setColor(trim);
  const emblem: Pair[] = [[-0.44, 0.40], [-0.27, 0.57], [0.27, 0.57], [0.44, 0.40], [0.34, 0.12],
    [0, 0], [-0.34, 0.12]];
  relief(emblem.map(([s, y]) => [center + s, second - 0.29 + y]), s => frontDepth(s) + 0.035, 0.075, false);
  const athena: Pair[] = [[-0.50, -0.46], [0.59, -0.46], [0.37, -0.09], [0.20, 0.13], [0.32, 0.48],
    [0.12, 0.85], [-0.12, 0.78], [-0.22, 0.35], [-0.46, 0.15]];
  relief(athena.map(([s, y]) => [center + s, y]), s => frontDepth(s) + 0.052, 0.09, false);
}
