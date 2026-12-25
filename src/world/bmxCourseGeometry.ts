import * as T from 'three';
import { ColorGeo } from '../vehicles/colorGeo';
import { PUMP_TRACK, U_RAMP, pumpTrackHeight, uRampHeight } from './bmxCourse';

export interface BmxCourseGeometry {
  readonly pumpTrack: T.BufferGeometry;
  readonly uRamp: T.BufferGeometry;
  readonly structure: T.BufferGeometry;
}

function finish(positions: number[], colors: number[], indices: number[]): T.BufferGeometry {
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  g.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

function vertex(positions: number[], colors: number[], x: number, y: number, z: number, color: T.Color): number {
  const i = positions.length / 3;
  positions.push(x, y, z);
  colors.push(color.r, color.g, color.b);
  return i;
}

/** Uzavřený asfaltový okruh s vlnami, bermami a otevřenými, nízkými boky. */
function pumpTrackGeometry(terrainAt: (x: number, z: number) => number): T.BufferGeometry {
  const positions: number[] = [], colors: number[] = [], indices: number[] = [];
  const around = 100, across = 6, rows = across + 1;
  const surface = new T.Color(0x777875), shoulder = new T.Color(0x656761), side = new T.Color(0x4f514e);
  for (let i = 0; i <= around; i++) {
    const a = (i / around) * Math.PI * 2;
    const cos = Math.cos(a), sin = Math.sin(a);
    const cx = PUMP_TRACK.rx * cos, cz = PUMP_TRACK.rz * sin;
    const tx = -PUMP_TRACK.rx * sin, tz = PUMP_TRACK.rz * cos;
    const len = Math.hypot(tx, tz), nx = -tz / len, nz = tx / len;
    for (let j = 0; j <= across; j++) {
      const sidePos = j / across - 0.5;
      const lateral = sidePos * PUMP_TRACK.width;
      const lx = cx + nx * lateral, lz = cz + nz * lateral;
      const x = PUMP_TRACK.x + lx, z = PUMP_TRACK.z + lz;
      const h = pumpTrackHeight(lx, lz) ?? 0.055;
      const color = Math.abs(sidePos) > 0.43 ? shoulder : surface;
      vertex(positions, colors, x, terrainAt(x, z) + h, z, color);
    }
  }
  for (let i = 0; i < around; i++) for (let j = 0; j < across; j++) {
    const a = i * rows + j, b = (i + 1) * rows + j, c = b + 1, d = a + 1;
    // θ runs forward and the lateral axis points left: this order leaves the riding face upward.
    indices.push(a, d, b, d, c, b);
  }

  // Fascia below the two edges prevents the raised outside of a berm from looking like a floating strip.
  for (const edge of [0, across]) {
    const lower: number[] = [];
    for (let i = 0; i <= around; i++) {
      const topIndex = i * rows + edge;
      const x = positions[topIndex * 3], z = positions[topIndex * 3 + 2];
      lower.push(vertex(positions, colors, x, terrainAt(x, z) + 0.015, z, side));
    }
    for (let i = 0; i < around; i++) {
      const topA = i * rows + edge, topB = (i + 1) * rows + edge;
      const lowA = lower[i], lowB = lower[i + 1];
      indices.push(topA, lowA, topB, lowA, lowB, topB);
    }
  }
  return finish(positions, colors, indices);
}

/** Hladká U-rampa se zvýšenými boky; výška i podklad navazují na DMR v Pražačce. */
function uRampGeometry(terrainAt: (x: number, z: number) => number): T.BufferGeometry {
  const positions: number[] = [], colors: number[] = [], indices: number[] = [];
  const along = 64, across = 16, rows = across + 1;
  const end = U_RAMP.flatHalf + U_RAMP.transition + U_RAMP.deck;
  const surface = new T.Color(0x888a87), lip = new T.Color(0x9b9d98), wall = new T.Color(0x666965);
  for (let i = 0; i <= along; i++) {
    const x = U_RAMP.x - end + (2 * end * i) / along;
    for (let j = 0; j <= across; j++) {
      const z = U_RAMP.z - U_RAMP.halfWidth + (2 * U_RAMP.halfWidth * j) / across;
      const h = uRampHeight(x, z) ?? 0.06;
      const nearLip = Math.abs(Math.abs(x - U_RAMP.x) - (U_RAMP.flatHalf + U_RAMP.transition)) < 0.18;
      vertex(positions, colors, x, terrainAt(x, z) + h, z, nearLip ? lip : surface);
    }
  }
  for (let i = 0; i < along; i++) for (let j = 0; j < across; j++) {
    const a = i * rows + j, b = (i + 1) * rows + j, c = b + 1, d = a + 1;
    // x increases across the U; z increases across the riding width.
    indices.push(a, d, b, d, c, b);
  }

  // Two tall side panels, sampled to follow the curved transition rather than sticking into the ground.
  for (const side of [-1, 1]) {
    const top: number[] = [], bottom: number[] = [];
    for (let i = 0; i <= along; i++) {
      const x = U_RAMP.x - end + (2 * end * i) / along;
      const z = U_RAMP.z + side * U_RAMP.halfWidth;
      const y = terrainAt(x, z) + (uRampHeight(x, z) ?? 0.06);
      top.push(vertex(positions, colors, x, y + U_RAMP.wallHeight, z, wall));
      bottom.push(vertex(positions, colors, x, y, z, wall));
    }
    for (let i = 0; i < along; i++) {
      const a = bottom[i], b = bottom[i + 1], c = top[i + 1], d = top[i];
      indices.push(a, d, b, d, c, b);
    }
  }
  return finish(positions, colors, indices);
}

/** Dřevěné nosníky, coping a horní zábrany: jedna sloučená geometrie, nikoli dávka drobných objektů. */
function rampStructure(terrainAt: (x: number, z: number) => number): T.BufferGeometry {
  const g = new ColorGeo();
  const end = U_RAMP.flatHalf + U_RAMP.transition + U_RAMP.deck;
  for (const side of [-1, 1]) {
    const z = U_RAMP.z + side * U_RAMP.halfWidth;
    for (let i = 0; i <= 10; i++) {
      const x = U_RAMP.x - end + (2 * end * i) / 10;
      const y = terrainAt(x, z) + (uRampHeight(x, z) ?? 0.06);
      g.bar([x, y + 0.05, z], [x, y + U_RAMP.wallHeight, z], 0.09, '#665544');
    }
    const x0 = U_RAMP.x - end, x1 = U_RAMP.x + end;
    const y0 = terrainAt(x0, z) + (uRampHeight(x0, z) ?? 0.06) + U_RAMP.wallHeight;
    const y1 = terrainAt(x1, z) + (uRampHeight(x1, z) ?? 0.06) + U_RAMP.wallHeight;
    g.bar([x0, y0, z], [x1, y1, z], 0.075, '#927c61');
  }

  // Ocelové hrany na obou vrcholech U-rampy.
  const lipX = U_RAMP.flatHalf + U_RAMP.transition;
  for (const side of [-1, 1]) {
    const x = U_RAMP.x + side * lipX;
    const z0 = U_RAMP.z - U_RAMP.halfWidth, z1 = U_RAMP.z + U_RAMP.halfWidth;
    const y0 = terrainAt(x, z0) + U_RAMP.transition + 0.09;
    const y1 = terrainAt(x, z1) + U_RAMP.transition + 0.09;
    g.bar([x, y0, z0], [x, y1, z1], 0.07, '#b7b8b5');
  }

  // Nízké patky po 1,6 m kotví model k povrchu; jsou pouze vizuální, ne samostatné kolidery.
  for (let i = 0; i <= 6; i++) {
    const x = U_RAMP.x - end + (2 * end * i) / 6;
    for (const side of [-1, 1]) {
      const z = U_RAMP.z + side * (U_RAMP.halfWidth - 0.12);
      const base = terrainAt(x, z) + 0.05;
      const top = terrainAt(x, z) + (uRampHeight(x, z) ?? 0.06);
      g.bar([x, base, z], [x, top, z], 0.075, '#776956');
    }
  }
  return g.build();
}

export function createBmxCourseGeometry(terrainAt: (x: number, z: number) => number): BmxCourseGeometry {
  return {
    pumpTrack: pumpTrackGeometry(terrainAt),
    uRamp: uRampGeometry(terrainAt),
    structure: rampStructure(terrainAt),
  };
}
