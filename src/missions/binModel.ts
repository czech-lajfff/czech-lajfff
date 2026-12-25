// Pojízdný plastový kontejner 1 100 l při požáru: jedna geometrie, jejíž body se s poškozením plynule sesedají a černají.
// Čistá logika bez DOM. Souřadnice: +z podél ulice, +x do vozovky, y = 0 na zemi.
import * as THREE from 'three';

/** vnější rozměry nádoby podle EN 840-3 (m): délka podél ulice, hloubka, výška s víkem */
export const BIN_SIZE = { length: 1.37, width: 1.08, height: 1.42 };
/** středy koleček od osy nádoby (m) */
const WHEEL = { x: 0.36, z: 0.5 };
/** Výška středu a sklon (m/m), při kterých všechna čtyři kolečka stojí na povrchu; `ground` bere místo v souřadnicích nádoby. */
export function binStance(ground: (x: number, z: number) => number): { y: number; slopeX: number; slopeZ: number } {
  const { x, z } = WHEEL, a = ground(x, z), b = ground(x, -z), c = ground(-x, z), d = ground(-x, -z);
  return { y: (a + b + c + d) / 4, slopeX: (a + b - c - d) / (4 * x), slopeZ: (a + c - b - d) / (4 * z) };
}
const COLUMNS = 24, HEAP_RINGS = 2, CHUNKS = 24;
const [FLOOR, RIM] = [0.2, 1.17];

type Part = 'shell' | 'lid' | 'heap' | 'spill' | 'chunk' | 'puddle' | 'metal';
interface Vertex { p: THREE.Vector3; part: Part; color: THREE.Color; noise: number; angle: number }

const PLASTIC = new THREE.Color('#2d5fa6'), LID = new THREE.Color('#264f8c'), PAPER = new THREE.Color('#a89b83');
const SOOT = new THREE.Color('#15120f'), ASH = new THREE.Color('#6d6862'), MELTED = new THREE.Color('#1c1f26'), STEEL = new THREE.Color('#5b5e60');
const smooth = (a: number, b: number, v: number) => THREE.MathUtils.smoothstep(v, a, b);
/** opakovatelná nerovnost podle úhlu a výšky, −1 až 1 */
const wobble = (angle: number, k: number) => (Math.sin(angle * 3 + k) + Math.sin(angle * 5 - k * 1.7) * 0.6 + Math.sin(angle * 7 + k * 2.3) * 0.2) / 1.8;

/** bod zaobleného obdélníku; dlouhé stěny mají svislé prolisy */
function outline(i: number, halfX: number, halfZ: number, ribs: number, k = 0.32): [number, number, number] {
  const angle = i / COLUMNS * Math.PI * 2, c = Math.cos(angle), s = Math.sin(angle);
  const x = halfX * Math.sign(c) * Math.abs(c) ** k, z = halfZ * Math.sign(s) * Math.abs(s) ** k;
  const dent = ribs && i % 2 ? 1 - ribs : 1;
  return [x * dent, z * dent, angle];
}

/** Výška otvoru nad zemí podle roztavení (průměr okraje stěn). */
export const mouthHeight = (melt: number) => FLOOR * (1 - 0.6 * melt) + (RIM - FLOOR) * (1 - 0.74 * melt);

export class BinModel {
  readonly geometry = new THREE.BufferGeometry();
  private readonly vertices: Vertex[] = [];
  private readonly index: number[] = [];
  private shown = '';

  constructor() {
    this.rings('shell', [[FLOOR, 0.41, 0.57], [0.5, 0.45, 0.61], [0.85, 0.48, 0.645], [1.1, 0.505, 0.665]], PLASTIC, 0.03);
    // Lem má ostrou hranu, proto vlastní body; vnitřní stěna je vidět, jakmile se víko propadne.
    this.rings('shell', [[1.1, 0.505, 0.665], [1.1, 0.54, 0.685], [RIM, 0.54, 0.685], [RIM, 0.47, 0.62]], PLASTIC, 0);
    this.rings('shell', [[RIM, 0.47, 0.62], [0.6, 0.43, 0.58], [FLOOR + 0.03, 0.39, 0.55]], PLASTIC, 0);
    this.rings('lid', [[RIM + 0.01, 0.535, 0.68], [1.3, 0.47, 0.62], [1.39, 0.3, 0.44], [BIN_SIZE.height, 0.02, 0.03]], LID, 0);
    this.rings('heap', this.mound(0.44, 0.59, 0.72, 0.95), PAPER, 0);
    this.rings('spill', this.mound(0.5, 0.62, 0, 0.1), ASH, 0, 0.9);
    this.rings('puddle', [[0.008, 0.7, 0.86], [0.03, 0.5, 0.66], [0.034, 0.02, 0.02]], MELTED, 0, 0.8);
    this.chunks();
    for (const x of [-WHEEL.x, WHEEL.x]) for (const z of [-WHEEL.z, WHEEL.z]) this.metal(new THREE.CylinderGeometry(0.1, 0.1, 0.05, 10).rotateX(Math.PI / 2).translate(x, 0.1, z));
    for (const z of [-0.5, 0.5]) this.metal(new THREE.BoxGeometry(0.8, 0.04, 0.05).translate(0, 0.2, z));
    this.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.vertices.length * 3), 3));
    this.geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(this.vertices.length * 3), 3));
    this.geometry.setIndex(this.index);
    this.set(0, 0);
  }

  private mound(halfX: number, halfZ: number, edge: number, top: number): [number, number, number][] {
    return Array.from({ length: HEAP_RINGS + 1 }, (_, i) => {
      const k = i / HEAP_RINGS;
      return [edge + (top - edge) * Math.sin(k * Math.PI / 2), halfX * (1 - k) + 0.02, halfZ * (1 - k) + 0.02];
    });
  }

  private rings(part: Part, rows: readonly (readonly [number, number, number])[], color: THREE.Color, ribs: number, corner?: number): void {
    const first = this.vertices.length;
    rows.forEach(([y, hx, hz], row) => {
      for (let i = 0; i < COLUMNS; i++) {
        const [x, z, angle] = outline(i, hx, hz, ribs, corner);
        this.vertices.push({ p: new THREE.Vector3(x, y, z), part, color, angle, noise: wobble(angle, row * 1.3 + part.length) });
      }
    });
    for (let row = 0; row + 1 < rows.length; row++) for (let i = 0; i < COLUMNS; i++) {
      const a = first + row * COLUMNS + i, b = first + row * COLUMNS + (i + 1) % COLUMNS;
      this.index.push(a, a + COLUMNS, b, b, a + COLUMNS, b + COLUMNS);
    }
  }

  /** Zmačkané zbytky papíru na vyhrabané hromadě; každý kus drží tvar, roste jen s hromadou. */
  private chunks(): void {
    for (let k = 0; k < CHUNKS; k++) {
      const angle = k * 2.4, far = Math.sqrt((k + 0.5) / CHUNKS), size = 0.05 + 0.055 * ((k * 0.618) % 1), first = this.vertices.length;
      const x = Math.cos(angle) * far * 0.56, z = Math.sin(angle) * far * 0.7, y = 0.02 + 0.1 * (1 - far);
      const g = new THREE.OctahedronGeometry(1).applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(k * 1.3, k * 2.1, k * 0.7)).scale(new THREE.Vector3(size * 1.5, size * 0.5, size)));
      const at = g.attributes.position;
      for (let i = 0; i < at.count; i++) {
        this.vertices.push({ p: new THREE.Vector3(x + at.getX(i), Math.max(0.004, y + at.getY(i)), z + at.getZ(i)), part: 'chunk', color: k % 4 ? SOOT : PAPER, angle, noise: Math.sin(k * 5.1) });
        this.index.push(first + i);
      }
      g.dispose();
    }
  }

  private metal(source: THREE.BufferGeometry): void {
    const first = this.vertices.length, at = source.attributes.position;
    for (let i = 0; i < at.count; i++) this.vertices.push({ p: new THREE.Vector3().fromBufferAttribute(at, i), part: 'metal', color: STEEL, angle: 0, noise: 0 });
    for (const i of source.index!.array) this.index.push(first + i);
    source.dispose();
  }

  /** `melt` 0 = nepoškozený, 1 = roztavený; `raked` 0–1 = kolik obsahu je vyhrabáno před kontejner */
  set(melt: number, raked: number): void {
    const m = THREE.MathUtils.clamp(melt, 0, 1), r = THREE.MathUtils.clamp(raked, 0, 1), key = `${Math.round(m * 100)}|${Math.round(r * 50)}`;
    if (key === this.shown) return;
    this.shown = key;
    const position = this.geometry.attributes.position as THREE.BufferAttribute, colors = this.geometry.attributes.color as THREE.BufferAttribute;
    const p = new THREE.Vector3(), c = new THREE.Color();
    this.vertices.forEach((v, i) => {
      p.copy(v.p); c.copy(v.color);
      const n = v.noise;
      if (v.part === 'shell') {
        // Horní část stěn měkne první; roh u zadní stěny zůstává nejvyšší.
        const h = (p.y - FLOOR) / (RIM - FLOOR), sag = m * (0.74 + 0.24 * n - 0.16 * Math.sin(v.angle - 0.7));
        p.y = FLOOR * (1 - 0.6 * m) + (p.y - FLOOR) * (1 - THREE.MathUtils.clamp(sag, 0, 0.92));
        const belly = 1 + m * (0.2 * Math.sin(Math.PI * Math.min(1, h + 0.12)) - 0.16 * h * h + 0.07 * n);
        p.x *= belly; p.z *= belly;
        c.lerp(SOOT, smooth(0.95 - h * 0.85, 1.25 - h * 0.85, m * 1.35 + n * 0.12));
      } else if (v.part === 'lid') {
        // Víko se proboří dovnitř a splyne s obsahem.
        const middle = 1 - Math.hypot(v.p.x / 0.54, v.p.z / 0.69), fall = smooth(0.02, 0.45, m);
        p.y -= fall * (0.34 + 0.4 * Math.max(0, middle) + 0.1 * n) + m * 0.36;
        const shrink = 1 - 0.24 * fall; p.x *= shrink; p.z *= shrink;
        p.y = Math.max(0.12, p.y);
        c.lerp(SOOT, smooth(0.05, 0.35, m + n * 0.06));
      } else if (v.part === 'heap') {
        p.y = p.y * (1 - 0.5 * m) + 0.035 * n * m;
        p.y *= 1 - 0.55 * r;
        c.lerp(SOOT, smooth(0, 0.3, m)).lerp(ASH, 0.32 * smooth(0.5, 1, m) * (0.5 + 0.5 * n));
      } else if (v.part === 'spill') {
        // Vyhrabaný obsah leží na straně do vozovky; do té doby je schovaný pod nádobou.
        const k = smooth(0, 1, r);
        p.set(p.x * (0.2 + 0.8 * k) * (1 + 0.16 * n) + 0.95 * k, p.y * k * (1 + 0.5 * n) + 0.006, p.z * (0.2 + 0.8 * k) * (1 + 0.16 * n));
        c.lerp(SOOT, 0.72 - 0.25 * n);
      } else if (v.part === 'chunk') {
        const k = smooth(0, 1, r);
        p.multiplyScalar(k); p.x += 0.95 * k;
        c.lerp(ASH, 0.25 + 0.2 * n).lerp(SOOT, 0.35);
      } else if (v.part === 'puddle') {
        const k = 0.3 + 0.7 * smooth(0.25, 1, m);
        p.x *= k * (1 + 0.14 * n); p.z *= k * (1 + 0.14 * n);
      } else c.lerp(SOOT, 0.6 * m);
      position.setXYZ(i, p.x, p.y, p.z);
      colors.setXYZ(i, c.r, c.g, c.b);
    });
    position.needsUpdate = colors.needsUpdate = true;
    this.geometry.computeVertexNormals();
    this.geometry.computeBoundingSphere();
    this.geometry.computeBoundingBox();
  }
}

/** Trhací hák na rozhrabání: násada délky 1 podél +y (natáhne se podle rukou), na konci y = 0 tři zahnuté hroty. */
export function hookGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [new THREE.CylinderGeometry(0.016, 0.016, 1.75, 7).translate(0, 0.955, 0)];
  const colors = ['#b08a55'];
  parts.push(new THREE.CylinderGeometry(0.024, 0.02, 0.14, 7).translate(0, 0.07, 0)); colors.push('#4d5254');
  for (const x of [-0.07, 0, 0.07]) {
    parts.push(new THREE.CylinderGeometry(0.008, 0.008, 0.12, 5).rotateX(Math.PI / 2).translate(x, 0.03, 0.05)); colors.push('#4d5254');
    parts.push(new THREE.ConeGeometry(0.009, 0.12, 5).rotateX(Math.PI).translate(x, -0.03, 0.11)); colors.push('#4d5254');
  }
  parts.push(new THREE.CylinderGeometry(0.009, 0.009, 0.16, 5).rotateZ(Math.PI / 2).translate(0, 0.03, 0)); colors.push('#4d5254');
  const position: number[] = [], normal: number[] = [], color: number[] = [];
  parts.forEach((g, k) => {
    const flat = g.toNonIndexed(), c = new THREE.Color(colors[k]);
    position.push(...flat.attributes.position.array); normal.push(...flat.attributes.normal.array);
    for (let i = 0; i < flat.attributes.position.count; i++) color.push(c.r, c.g, c.b);
    flat.dispose(); g.dispose();
  });
  return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
    .setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3)).setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
}
