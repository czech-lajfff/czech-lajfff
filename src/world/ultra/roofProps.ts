// Komíny, střešní okna a vikýře Ultra: tři sloučené geometrie místo kvádrů, polohy zůstávají (roofDetails.ts).
// Místní +Z míří dolů po spádu, počátek leží na krytině; střešní okno je celé natočené do její roviny.
import * as THREE from 'three';
import type { RoofDetail } from '../roofDetails';

/** druh povrchu ve vrcholu: hladký, cihla, taška, sklo */
const PLAIN = 0, BRICK = 1, TILE = 2, GLASS = 3;
type P3 = readonly [number, number, number];

class Shape {
  private pos: number[] = [];
  private col: number[] = [];
  private kind: number[] = [];
  private readonly c = new THREE.Color();

  /** konvexní mnohoúhelník, proti směru hodin při pohledu zvenku */
  face(points: P3[], color: number, kind = PLAIN): void {
    this.c.setHex(color);
    for (let i = 2; i < points.length; i++) for (const p of [points[0], points[i - 1], points[i]]) {
      this.pos.push(...p); this.col.push(this.c.r, this.c.g, this.c.b); this.kind.push(kind);
    }
  }

  /** kvádr; `taper` zúží horní podstavu */
  box(x: number, y: number, z: number, w: number, h: number, d: number, color: number, kind = PLAIN, taper = 1): void {
    const a = w / 2, b = d / 2, y0 = y - h / 2, y1 = y + h / 2, ta = a * taper, tb = b * taper;
    const lo: P3[] = [[x - a, y0, z + b], [x + a, y0, z + b], [x + a, y0, z - b], [x - a, y0, z - b]];
    const hi: P3[] = [[x - ta, y1, z + tb], [x + ta, y1, z + tb], [x + ta, y1, z - tb], [x - ta, y1, z - tb]];
    for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; this.face([lo[i], lo[j], hi[j], hi[i]], color, kind); }
    this.face(hi, color, kind);
    this.face([lo[3], lo[2], lo[1], lo[0]], color, kind);
  }

  /** svislá trubka s otvorem */
  pipe(x: number, y0: number, y1: number, z: number, r0: number, r1: number, color: number, sides = 10): void {
    const at = (i: number, r: number, y: number): P3 => { const t = i / sides * Math.PI * 2; return [x + Math.sin(t) * r, y, z + Math.cos(t) * r]; };
    for (let i = 0; i < sides; i++) {
      this.face([at(i, r0, y0), at(i + 1, r0, y0), at(i + 1, r1, y1), at(i, r1, y1)], color);
      const q = r1 * 0.76;
      this.face([at(i, r1, y1), at(i + 1, r1, y1), at(i + 1, q, y1), at(i, q, y1)], color);
      this.face([at(i + 1, q, y1 - 0.12), at(i, q, y1 - 0.12), at(i, q, y1), at(i + 1, q, y1)], 0x15110f);
      this.face([at(i, q, y1 - 0.12), at(i + 1, q, y1 - 0.12), [x, y1 - 0.12, z]], 0x0b0908);
    }
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('aKind', new THREE.Float32BufferAttribute(this.kind, 1));
    g.computeVertexNormals();
    return g;
  }
}

const ZINC = 0x7f8587, WOOD = 0xded8c9, POT = 0x9a5638;

export function chimneyGeometry(): THREE.BufferGeometry {
  const s = new Shape();
  s.box(0, 0.35, 0, 0.78, 2.1, 0.62, 0x9d5b43, BRICK);
  // oplechování u krytiny, vykrajovaná hlavice ze tří vrstev cihel a betonová deska
  s.box(0, -0.12, 0, 0.90, 0.66, 0.74, ZINC, PLAIN, 0.93);
  s.box(0, 1.36, 0, 0.86, 0.075, 0.70, 0x94543d, BRICK);
  s.box(0, 1.44, 0, 0.94, 0.085, 0.78, 0x9d5b43, BRICK);
  s.box(0, 1.52, 0, 0.88, 0.075, 0.72, 0x94543d, BRICK);
  s.box(0, 1.60, 0, 0.98, 0.09, 0.82, 0x8d877c, PLAIN, 0.92);
  s.pipe(-0.20, 1.63, 2.02, 0, 0.125, 0.105, POT);
  s.pipe(0.20, 1.63, 1.94, 0, 0.125, 0.105, POT);
  // lávka kominíka
  s.box(0, 0.62, 0.43, 0.92, 0.035, 0.24, 0x5b5148);
  return s.build();
}

export function skylightGeometry(): THREE.BufferGeometry {
  const s = new Shape(), W = 0.94, D = 1.40;
  s.box(0, 0.02, 0, W + 0.26, 0.05, D + 0.30, ZINC, PLAIN, 0.96);
  for (const x of [-1, 1]) s.box(x * (W / 2 - 0.045), 0.10, 0, 0.09, 0.13, D, 0x55595a);
  for (const z of [-1, 1]) s.box(0, 0.10, z * (D / 2 - 0.05), W, 0.13, 0.10, 0x55595a);
  s.box(0, 0.105, 0, W - 0.18, 0.02, D - 0.20, 0x141a1f, GLASS);
  s.box(0, 0.175, -D / 2 + 0.06, W + 0.04, 0.05, 0.16, 0x4a4e50);
  return s.build();
}

export function dormerGeometry(): THREE.BufferGeometry {
  const s = new Shape(), W = 0.76, y0 = -1.0, y1 = 0.92, top = 1.50, z0 = -1.5, z1 = 0.75, wall = 0xd6c4a6;
  // boky, čelo se štítem
  s.face([[W, y0, z1], [W, y0, z0], [W, y1, z0], [W, y1, z1]], 0x8f8a80);
  s.face([[-W, y0, z0], [-W, y0, z1], [-W, y1, z1], [-W, y1, z0]], 0x8f8a80);
  s.face([[-W, y0, z1], [W, y0, z1], [W, y1, z1], [0, top, z1], [-W, y1, z1]], wall);
  // okno: šambrána, zapuštěné sklo, křídla s příčlemi, parapet
  s.box(0, 0.33, z1 + 0.02, 1.12, 1.20, 0.05, 0xe6ddc9);
  s.box(0, 0.33, z1 + 0.032, 0.90, 0.98, 0.05, 0x10161b, GLASS);
  for (const x of [-0.425, 0, 0.425]) s.box(x, 0.33, z1 + 0.05, x ? 0.065 : 0.08, 0.98, 0.05, WOOD);
  for (const y of [-0.13, 0.50, 0.79]) s.box(0, y, z1 + 0.05, 0.90, 0.06, 0.045, WOOD);
  s.box(0, -0.31, z1 + 0.08, 1.22, 0.07, 0.17, ZINC, PLAIN, 0.97);
  // sedlová stříška s přesahem, krajní prkna a hřebenáč
  const e = 0.17, o = z1 + 0.16, slope = (top - y1) / W, ex = W + e, ey = y1 - slope * e, t = 0.07;
  for (const k of [-1, 1]) {
    const face = (p: P3[], color: number, kind = PLAIN): void => s.face(k > 0 ? p : p.reverse(), color, kind);
    face([[k * ex, ey + t, o], [k * ex, ey + t, z0], [0, top + t, z0], [0, top + t, o]], 0x9a4f38, TILE);
    face([[k * ex, ey, z0], [k * ex, ey, o], [0, top, o], [0, top, z0]], 0x6b5a49);
    face([[k * ex, ey - 0.05, o], [k * ex, ey + t, o], [0, top + t, o], [0, top - 0.05, o]], 0xcbbfa8);
    s.box(k * (ex + 0.03), ey + 0.01, (o + z0) / 2, 0.09, 0.08, o - z0, ZINC);
  }
  s.box(0, top + t + 0.02, (o + z0) / 2, 0.17, 0.075, o - z0 + 0.03, 0x8a4531, PLAIN, 0.6);
  return s.build();
}

export interface RoofProps { shapes: Record<RoofDetail['kind'], THREE.BufferGeometry>; material: THREE.MeshStandardMaterial }

let props: RoofProps | null = null;
/** sdílené pro všechna zapnutí Ultra */
export function roofProps(): RoofProps {
  return props ??= { shapes: { chimney: chimneyGeometry(), window: skylightGeometry(), dormer: dormerGeometry() }, material: roofPropMaterial() };
}

/** cihly, tašky a sklo v místních souřadnicích dílu; zrno a špína podle světa */
export function roofPropMaterial(): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82 });
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aKind; varying vec3 vProp; varying vec3 vPropN; flat varying float vKind; flat varying float vSeed;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vProp = position; vPropN = normal; vKind = aKind; vSeed = fract(sin(dot(instanceMatrix[3].xz, vec2(12.99, 78.23))) * 43758.5);`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vProp; varying vec3 vPropN; flat varying float vKind; flat varying float vSeed; float propRough = -1.0;
float rpH(vec2 p) { vec3 q = fract(p.xyx * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float rpN(vec2 p) { vec2 i = floor(p), f = p - i; f = f * f * (3.0 - 2.0 * f); return mix(mix(rpH(i), rpH(i + vec2(1.0, 0.0)), f.x), mix(rpH(i + vec2(0.0, 1.0)), rpH(i + 1.0), f.x), f.y); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
{
  vec2 p = abs(vPropN.x) > 0.7 ? vProp.zy : vProp.xy; float dirt = rpN(p * vec2(3.0, 1.3) + vSeed * 50.0) * 0.6 + rpN(p * 11.0 + vSeed * 9.0) * 0.4;
  if (vKind > 0.5 && vKind < 1.5 && abs(vPropN.y) < 0.5) {
    vec2 g = vec2(p.x / 0.26, p.y / 0.075), w = fwidth(g); g.x += 0.5 * mod(floor(g.y), 2.0) + 0.25; vec2 f = fract(g); vec2 d = min(f, 1.0 - f) * vec2(0.26, 0.075);
    float joint = 1.0 - smoothstep(0.004, 0.009 + max(w.x * 0.26, w.y * 0.075), min(d.x, d.y)); joint *= 1.0 - smoothstep(0.4, 1.2, w.y);
    diffuseColor.rgb *= 0.72 + 0.5 * rpH(floor(g) + vSeed * 31.0);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.40, 0.37, 0.32), joint * 0.8);
    // část komínů je omítnutá, omítka místy opadala
    float skin = step(0.45, vSeed) * smoothstep(0.30, 0.34, rpN(p * 2.3 + vSeed * 80.0));
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.52, 0.47, 0.38), skin);
    diffuseColor.rgb *= 1.0 - 0.45 * smoothstep(0.7, 1.7, vProp.y);
  } else if (vKind > 1.5 && vKind < 2.5) {
    vec2 g = vec2(vProp.z / 0.18, vProp.x / 0.13), w = fwidth(g); g.x += 0.5 * mod(floor(g.y), 2.0); vec2 f = fract(g); float fine = 1.0 - smoothstep(0.3, 0.8, max(w.x, w.y));
    diffuseColor.rgb *= 1.0 + fine * (0.35 * (rpH(floor(g)) - 0.5) - 0.35 * smoothstep(0.80, 0.98, max(f.y, abs(2.0 * f.x - 1.0))));
  } else if (vKind > 2.5) propRough = 0.07;
  if (vKind < 2.5) diffuseColor.rgb *= 0.74 + 0.42 * dirt;
}`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nif (propRough > 0.0) roughnessFactor = propRough;');
  };
  mat.customProgramCacheKey = () => 'ultra-strecha-doplnky';
  return mat;
}
