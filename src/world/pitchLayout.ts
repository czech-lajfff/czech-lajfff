import type { PitchRec } from '../data/types';

export type PitchLine = readonly [x0: number, z0: number, x1: number, z1: number];
/** Elipsa po přizpůsobení pravidel menšímu hřišti, úhly jako v Canvas2D. */
export type PitchArc = readonly [x: number, z: number, rx: number, rz: number, start: number, end: number];

const TAU = Math.PI * 2;
const ATTACK_LINE = 3;

const fullSoccer = (p: PitchRec) => p.length >= 89 && p.width >= 44;
const goalWidth = (p: PitchRec) => fullSoccer(p) ? 7.32 : 3;

export function pitchLines(p: PitchRec) {
  const x = p.width / 2, z = p.length / 2;
  const lines: PitchLine[] = [], arcs: PitchArc[] = [];
  const line = (x0: number, z0: number, x1: number, z1: number) => lines.push([x0, z0, x1, z1]);
  const box = (u: number, v: number) => {
    line(-u, -v, u, -v); line(-u, v, u, v); line(-u, -v, -u, v); line(u, -v, u, v);
  };
  const circle = (rx: number, rz: number) => arcs.push([0, 0, rx, rz, 0, TAU]);
  const endBox = (sign: number, w: number, depth: number) => {
    const end = sign * z, inside = sign * (z - depth);
    line(-w, end, -w, inside); line(w, end, w, inside); line(-w, inside, w, inside);
  };
  box(x, z);
  if (p.sport === 'soccer') {
    line(-x, 0, x, 0);
    const goalHalf = goalWidth(p) / 2;
    if (fullSoccer(p)) {
      circle(9.15, 9.15);
      for (const sign of [-1, 1]) {
        endBox(sign, 16.5 + goalHalf, 16.5);
        endBox(sign, 5.5 + goalHalf, 5.5);
        const angle = Math.asin(5.5 / 9.15), mark = sign * (z - 11);
        arcs.push([0, mark, 9.15, 9.15, sign > 0 ? Math.PI + angle : angle, sign > 0 ? TAU - angle : Math.PI - angle]);
        for (const side of [-1, 1]) {
          const start = sign > 0 ? (side > 0 ? Math.PI : 1.5 * Math.PI) : (side > 0 ? Math.PI / 2 : 0);
          arcs.push([side * x, sign * z, 1, 1, start, start + Math.PI / 2]);
        }
      }
    } else {
      // Pražský malý fotbal 5+1: jediné pokutové území 9 × 6 m, zmenšené jen na plácku.
      for (const sign of [-1, 1]) endBox(sign, goalHalf + Math.min(3, x * 0.6), Math.min(6, z * 0.4));
    }
  } else if (p.sport === 'basketball') {
    const sx = p.width / 15, sz = p.length / 28;
    const cornerX = 6.6, r = 6.75, arcAngle = Math.acos(cornerX / r);
    line(-x, 0, x, 0);
    circle(1.8 * sx, 1.8 * sz);
    for (const sign of [-1, 1]) {
      const rim = sign * (z - 1.575 * sz);
      const q = rim - sign * Math.sqrt(r * r - cornerX * cornerX) * sz;
      for (const side of [-1, 1]) line(side * cornerX * sx, sign * z, side * cornerX * sx, q);
      const start = sign > 0 ? Math.PI + arcAngle : arcAngle;
      const end = sign > 0 ? TAU - arcAngle : Math.PI - arcAngle;
      arcs.push([0, rim, r * sx, r * sz, start, end]);
      endBox(sign, 2.45 * sx, 5.8 * sz);
      const freeThrow = sign * (z - 5.8 * sz);
      arcs.push([0, freeThrow, 1.8 * sx, 1.8 * sz, sign > 0 ? Math.PI : 0, sign > 0 ? TAU : Math.PI]);
    }
  } else if (p.sport === 'tennis') {
    const singles = x * 8.23 / 10.97, service = z * 6.4 / (23.77 / 2);
    for (const side of [-1, 1]) {
      line(side * singles, -z, side * singles, z);
      line(-singles, side * service, singles, side * service);
      line(0, side * z, 0, side * (z - 0.1));
    }
    line(0, -service, 0, service);
  } else if (p.sport === 'volleyball') {
    line(-x, 0, x, 0);
    const d = p.length * ATTACK_LINE / 18;
    for (const sign of [-1, 1]) line(-x, sign * d, x, sign * d);
  } else if (p.sport === 'futnet') {
    if (p.length <= 13) line(0, -z, 0, z);
    else for (const sign of [-1, 1]) line(-x, sign * (z - 2.55), x, sign * (z - 2.55));
  }
  return { lines, arcs };
}

export const pitchPoint = (p: PitchRec, x: number, z: number) => {
  const c = Math.cos(p.h), s = Math.sin(p.h);
  return { x: p.x + c * x + s * z, z: p.z - s * x + c * z };
};

type PitchEquipment =
  | { kind: 'goal'; x: number; z: number; h: number; width: number; height: number }
  | { kind: 'hoop'; x: number; z: number; h: number; reach: number }
  | { kind: 'net'; x: number; z: number; h: number; width: number; height: number; depth: number; sag: number };

export function pitchEquipment(p: PitchRec): PitchEquipment[] {
  const z = p.length / 2;
  if (p.sport === 'soccer' || p.sport === 'basketball') {
    return [-1, 1].map((side) => {
      const h = p.h + (side > 0 ? Math.PI : 0);
      if (p.sport === 'soccer') {
        const width = goalWidth(p);
        return { kind: 'goal', ...pitchPoint(p, 0, side * z), h, width, height: width === 7.32 ? 2.44 : 2 };
      }
      // Sloup za koncovou čárou, střed obroučky přímo nad počátkem trojkového oblouku.
      const offset = 0.65;
      return { kind: 'hoop', ...pitchPoint(p, 0, side * (z + offset)), h, reach: offset + 1.575 * p.length / 28 };
    });
  }
  const tennis = p.sport === 'tennis', futnet = p.sport === 'futnet';
  return [{ kind: 'net', x: p.x, z: p.z, h: p.h, width: p.width + (tennis ? 1.828 : 1.2),
    height: tennis ? 1.07 : futnet ? 1.1 : 2.43, depth: tennis ? 1.07 : futnet ? 1.0 : 1, sag: tennis ? 0.156 : 0 }];
}
