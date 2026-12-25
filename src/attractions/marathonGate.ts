// Závodní brána maratonu: příhradové sloupy se závažím, napnutá plachta, hodiny závodu, koberec s časomírou a kovové
// zábrany. Obecný tvar bez log. Osa X leží napříč tratí, start míří na +Z, výška 0 = úroveň středu brány.
import * as THREE from 'three';
import { mergeParts, part, vcMaterial } from './common';
import { marathonRunnerMinute } from './marathonLogic';
import { FOOT_ROADS, pedestrianSurfaceLift } from '../city/pedLogic';
import { carriageLift, SIDEWALK_LIFT } from '../roads/surfaceLevels';
import { SIDEWALK_MIN_W, SIDEWALK_W } from '../roads/walkGauge';

type V3 = [number, number, number];
/** výška povrchu v místních souřadnicích brány (m) */
export type LocalGround = (x: number, z: number) => number;

/** osa sloupů, půlka příhradového profilu a volná šířka mezi závažími */
export const GATE_POST_X = 6;
const CORE = 0.145;
export const GATE_FOOT = 0.7;
const TOP = 5.05;
/** spodní a horní hrana plachty, půlka její šířky */
export const CLOTH = { bottom: 3.45, top: 4.72, half: 5.62 } as const;
const CLOCK = { w: 2.3, h: 0.62, y: 5.62 } as const;
/** koberec: půlka šířky mezi závažími a rozsah podél trati */
export const MAT = { half: GATE_POST_X - GATE_FOOT - 0.06, from: -2.1, to: 2.1 } as const;

/** souvislá řada zábran u brány: rozteč panelů, počet na každou stranu od středu a vzdálenost od osy trati */
export const FENCE = { step: 2.55, each: 10, side: 7.5 } as const;

/** Zdvih povrchu napříč bránou z řídkých vzorků; bere vyšší ze sousedů, aby koberec nezajel pod hranu pěšího pásu. */
export function crossLift(sample: (x: number) => number): (x: number) => number {
  const step = 0.4, n = 36, v = Array.from({ length: n + 1 }, (_, i) => sample((i - n / 2) * step));
  return (x) => {
    const i = Math.round(x / step) + n / 2;
    return Math.max(...[i - 2, i - 1, i, i + 1, i + 2].map((k) => v[Math.max(0, Math.min(n, k))]));
  };
}

const ZINC = '#aab0b3', ZINC_DARK = '#868d91', BLACK = '#1b1d20', CONCRETE = '#8f8d87', STRAP = '#c8862a';
const NAVY = '#17406b', RED = '#b8292f', CREAM = '#f5f2ea';

/** Čas na hodinách závodu: od výstřelu prvního běžce, před startem stojí na nule. */
export function raceClock(hour: number): string {
  // hodina je desetinné číslo, bez rezervy by se celá sekunda občas zaokrouhlila dolů
  const s = Math.max(0, Math.floor(hour * 3600 - marathonRunnerMinute(0, 0) * 60 + 1e-3));
  const two = (n: number) => String(n).padStart(2, '0');
  return `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`;
}

const UP = new THREE.Vector3(0, 1, 0);
function rod(a: V3, b: V3, r: number, color: string, sides: number, closed = false): THREE.BufferGeometry {
  const from = new THREE.Vector3(...a), d = new THREE.Vector3(...b).sub(from), len = d.length();
  const g = new THREE.CylinderGeometry(r, r, len, sides, 1, !closed);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, d.normalize()));
  return part(g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), { color });
}
const box = (w: number, h: number, d: number, pos: V3, color: string, rot?: V3): THREE.BufferGeometry => part(new THREE.BoxGeometry(w, h, d), { color, pos, rot });

/** Příhradový nosník čtvercového průřezu mezi dvěma body; osa je svislá, nebo podél X. */
function truss(a: V3, b: V3, fine: boolean): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [], upright = a[0] === b[0], len = upright ? b[1] - a[1] : b[0] - a[0];
  const at = (t: number, u: number, v: number): V3 => (upright ? [a[0] + u, a[1] + t, a[2] + v] : [a[0] + t, a[1] + u, a[2] + v]);
  const corners: [number, number][] = [[-CORE, -CORE], [CORE, -CORE], [CORE, CORE], [-CORE, CORE]];
  const bays = Math.max(1, Math.round(len / (fine ? 0.42 : 1.2))), step = len / bays, lace = fine ? 0.009 : 0.012;
  for (const [u, v] of corners) out.push(rod(at(0, u, v), at(len, u, v), 0.025, ZINC, fine ? 8 : 3));
  for (let i = 0; i < bays; i++) for (let k = 0; k < 4; k++) {
    const p = corners[k], q = corners[(k + 1) % 4], [s, e] = (i + k) % 2 ? [p, q] : [q, p];
    out.push(rod(at(i * step, s[0], s[1]), at((i + 1) * step, e[0], e[1]), lace, ZINC, fine ? 5 : 3));
    if (fine && i) out.push(rod(at(i * step, p[0], p[1]), at(i * step, q[0], q[1]), lace, ZINC, 5));
  }
  return out;
}

export interface GateParts { metal: THREE.BufferGeometry; matte: THREE.BufferGeometry }

/** Nosná konstrukce, závaží, skříň hodin a koberec. `fine` = podrobný tvar Ultra. */
export function gateParts(ground: LocalGround, fine: boolean): GateParts {
  const metal: THREE.BufferGeometry[] = [], matte: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    const x = side * GATE_POST_X;
    // deska leží na nejvyšším rohu, nerovnost pod ní skryjí podkladky
    const feet = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => ground(x + u * GATE_FOOT, v * GATE_FOOT));
    const y = Math.max(ground(x, 0), ...feet) + 0.01, low = Math.min(...feet) - 0.03;
    matte.push(box(GATE_FOOT * 1.8, y - low, GATE_FOOT * 1.8, [x, (y + low) / 2, 0], BLACK));
    metal.push(box(GATE_FOOT * 2, 0.02, GATE_FOOT * 2, [x, y + 0.01, 0], ZINC_DARK));
    metal.push(...truss([x, y + 0.02, 0], [x, TOP - CORE, 0], fine));
    // betonová závaží po stranách sloupu, stažená popruhem
    if (!fine) for (const z of [-0.43, 0.43]) matte.push(box(1.24, 0.64, 0.42, [x, y + 0.34, z], CONCRETE));
    else for (const z of [-0.43, 0.43]) for (let i = 0; i < 2; i++) {
      const by = y + 0.02 + 0.16 + i * 0.325;
      matte.push(box(1.24, 0.31, 0.42, [x, by, z], CONCRETE));
      matte.push(box(1.16, 0.012, 0.34, [x, by + 0.158, z], '#7d7b75'));
      for (const u of [-0.34, 0.34]) metal.push(box(0.2, 0.03, 0.03, [x + u, by + 0.03, z + Math.sign(z) * 0.222], ZINC_DARK));
    }
    const h = y + 0.68;
    if (fine) for (const u of [-0.42, 0.42]) {
      matte.push(box(0.05, 0.008, 1.3, [x + u, h, 0], STRAP));
      for (const z of [-0.646, 0.646]) matte.push(box(0.05, 0.66, 0.008, [x + u, y + 0.35, z], STRAP));
      metal.push(box(0.09, 0.05, 0.02, [x + u, y + 0.5, 0.655], ZINC_DARK));
    }
    // roh, ve kterém se sloup potkává s vodorovným nosníkem
    metal.push(box(CORE * 2 + 0.06, CORE * 2 + 0.06, CORE * 2 + 0.06, [x, TOP, 0], ZINC_DARK));
    if (fine) for (const z of [-1, 1]) metal.push(rod([x + side * -0.55, y + 0.03, z * 0.12], [x - side * CORE, y + 1.5, z * 0.12], 0.018, ZINC, 6));
  }
  metal.push(...truss([-GATE_POST_X + CORE, TOP, 0], [GATE_POST_X - CORE, TOP, 0], fine));
  // tyče, mezi kterými je plachta vypnutá
  for (const y of [CLOTH.bottom - 0.03, CLOTH.top + 0.03]) for (const z of fine ? [-CORE - 0.03, CORE + 0.03] : [0]) {
    metal.push(rod([-GATE_POST_X, y, z], [GATE_POST_X, y, z], 0.02, ZINC, fine ? 8 : 3));
  }
  if (fine) for (const z of [-CORE - 0.035, CORE + 0.035]) {
    for (let i = 0; i <= 22; i++) {
      const x = -CLOTH.half + 0.06 + (i / 22) * (CLOTH.half * 2 - 0.12);
      for (const [y, d] of [[CLOTH.bottom, 1], [CLOTH.top, -1]]) metal.push(rod([x, y + d * 0.05, z * 1.06], [x, y - d * 0.055, z * 1.06], 0.007, '#e9e6de', 4));
    }
    for (const side of [-1, 1]) for (let i = 0; i <= 4; i++) {
      const y = CLOTH.bottom + 0.1 + i * ((CLOTH.top - CLOTH.bottom - 0.2) / 4);
      metal.push(rod([side * (CLOTH.half - 0.03), y, z * 1.06], [side * (GATE_POST_X - CORE), y, z], 0.007, '#e9e6de', 4));
    }
  }
  // skříň hodin na nosníku, čitelná z obou stran
  matte.push(box(CLOCK.w, CLOCK.h, 0.2, [0, CLOCK.y, 0], BLACK));
  for (const x of [-0.8, 0.8]) metal.push(box(0.05, 0.4, 0.06, [x, TOP + CORE + 0.1, 0], ZINC_DARK));
  if (fine) for (const z of [-1, 1]) {
    matte.push(box(CLOCK.w + 0.06, 0.025, 0.1, [0, CLOCK.y + CLOCK.h / 2 + 0.01, z * 0.13], BLACK));
    for (const x of [-1, 1]) matte.push(box(0.03, CLOCK.h, 0.05, [x * (CLOCK.w / 2), CLOCK.y, z * 0.11], BLACK));
  }
  // časomíra: kabel od koberce ke skříňce u levé paty
  if (fine) {
    const x = -GATE_POST_X + GATE_FOOT + 0.02, y = ground(-GATE_POST_X, 0.95);
    matte.push(box(0.5, 0.36, 0.3, [-GATE_POST_X + 0.2, y + 0.19, 0.88], '#e0a526'), box(0.44, 0.03, 0.24, [-GATE_POST_X + 0.2, y + 0.385, 0.88], BLACK));
    metal.push(rod([-GATE_POST_X + 0.2, y + 0.38, 0.88], [-GATE_POST_X + 0.2, y + 1.25, 0.88], 0.012, BLACK, 5));
    matte.push(box(0.4, 0.03, 0.06, [x, ground(x, 0.62) + 0.02, 0.62], BLACK));
  }
  matte.push(raceMat(ground, fine));
  return { metal: mergeParts(metal), matte: mergeParts(matte) };
}

/** podélné pásy koberce: [od, do, barva, výška nad povrchem]; dva černé pásy uprostřed jsou antény časomíry */
const MAT_BANDS: [number, number, string, number][] = [
  [MAT.from, -0.75, NAVY, 0.02], [-0.75, -0.7, CREAM, 0.02], [-0.7, -0.2, BLACK, 0.032],
  [-0.2, 0.2, CREAM, 0.02], [0.2, 0.7, BLACK, 0.032], [0.7, 0.75, CREAM, 0.02], [0.75, MAT.to, RED, 0.02],
];

/** Koberec přes celou šířku mezi závažími; kopíruje povrch, takže na nerovné dlažbě nevisí ani se neutopí. */
export function raceMat(ground: LocalGround, fine: boolean): THREE.BufferGeometry {
  const pos: number[] = [], col: number[] = [], c = new THREE.Color(), cols = fine ? 40 : 14;
  const quad = (a: V3, b: V3, d: V3, e: V3, color: string) => {
    pos.push(...a, ...b, ...d, ...a, ...d, ...e);
    c.set(color);
    for (let i = 0; i < 6; i++) col.push(c.r, c.g, c.b);
  };
  const gx = (i: number) => -MAT.half + (i / cols) * MAT.half * 2;
  for (const [z0, z1, color, lift] of MAT_BANDS) {
    const rows = fine && z1 - z0 > 0.6 ? 3 : 1;
    for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
      const x0 = gx(i), x1 = gx(i + 1), a = z0 + ((z1 - z0) * j) / rows, b = z0 + ((z1 - z0) * (j + 1)) / rows;
      const p = (x: number, z: number): V3 => [x, ground(x, z) + lift, z];
      // antény jsou z dílců po metru, střídají se dva odstíny
      const tone = color === BLACK && Math.floor(i / (cols / 10)) % 2 ? '#26292d' : color;
      quad(p(x0, a), p(x0, b), p(x1, b), p(x1, a), tone);
      const skirt = (q: V3): V3 => [q[0], q[1] - 0.06, q[2]];
      // hrubý tvar má svislý okraj jen vpředu a vzadu, stupně mezi pásy jsou stejně jen centimetrové
      if (j === 0 && (fine || z0 === MAT.from)) quad(skirt(p(x0, a)), p(x0, a), p(x1, a), skirt(p(x1, a)), tone);
      if (j === rows - 1 && (fine || z1 === MAT.to)) quad(p(x0, b), skirt(p(x0, b)), skirt(p(x1, b)), p(x1, b), tone);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

/** Plachta z obou stran: v Ultra je mezi oky mírně zvlněná a prohnutá, jinde rovná. */
export function clothGeometry(fine: boolean): THREE.BufferGeometry {
  const nx = fine ? 88 : 1, ny = fine ? 8 : 1, w = CLOTH.half * 2, h = CLOTH.top - CLOTH.bottom;
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (const side of [1, -1]) {
    const base = pos.length / 3;
    for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
      const u = i / nx, v = j / ny, edge = Math.abs(2 * v - 1), eyelet = Math.sin(u * 22 * Math.PI) ** 2;
      // okraj mezi oky ustoupí o 1,5 cm, plocha se vzdouvá nejvíc uprostřed
      const pull = fine ? 0.015 * eyelet * edge ** 6 * Math.sign(1 - 2 * v) : 0;
      const wave = fine ? 0.025 * (1 - edge * edge) * Math.sin(u * Math.PI) + 0.006 * Math.sin(u * 61 + v * 5) * (0.4 + 0.6 * edge) : 0;
      pos.push(side * (u - 0.5) * w, CLOTH.bottom + v * h + pull, side * ((fine ? CORE + 0.05 : 0.04) + wave));
      uv.push(u, v);
    }
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const a = base + j * (nx + 1) + i, b = a + nx + 1;
      idx.push(a, a + 1, b + 1, a, b + 1, b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function clockGeometry(): THREE.BufferGeometry {
  const faces = [1, -1].map((side) => {
    const g = new THREE.PlaneGeometry(CLOCK.w - 0.12, CLOCK.h - 0.12);
    if (side < 0) g.rotateY(Math.PI);
    return g.translate(0, CLOCK.y, side * 0.115).toNonIndexed();
  });
  return mergeParts(faces);
}

/** Podrobnost zábrany: Ultra zblízka, ostatní úrovně zblízka a všechny z dálky. */
export type BarrierDetail = 'fine' | 'plain' | 'far';
/** místo trati dál než takhle od kamery (m) má zábrany v hrubém tvaru; panely sahají 30 m od jeho středu */
export const FENCE_FAR = 75;

/** Plochý proužek v rovině zábrany (x = 0), viditelný z obou stran jen s `fenceMaterial`. */
function strip(y0: number, z0: number, y1: number, z1: number, half: number, color: string): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(half * 2, Math.hypot(y1 - y0, z1 - z0)).rotateY(Math.PI / 2);
  return part(g.rotateX(Math.atan2(z1 - z0, y1 - y0)).translate(0, (y0 + y1) / 2, (z0 + z1) / 2), { color });
}

/** Jedna kovová zábrana 2,5 × 1,1 m; dlouhá osa podél Z (směr trati), počátek na zemi uprostřed. */
export function barrierGeometry(detail: BarrierDetail): THREE.BufferGeometry {
  const L = 1.25, H = 1.1, low = 0.2, c = 0.1, parts: THREE.BufferGeometry[] = [];
  if (detail !== 'fine') {
    // vodorovné madlo má objem, aby řada nezmizela při pohledu podél trati; tyče jsou ploché
    const near = detail === 'plain', bars = near ? 9 : 3;
    parts.push(near ? rod([0, H, -L], [0, H, L], 0.02, ZINC, 3) : strip(H, -L, H, L, 0.025, ZINC), strip(low, -L, low, L, 0.02, ZINC));
    for (const z of [-L, L]) parts.push(strip(low, z, H, z, 0.02, ZINC));
    for (let i = 1; i <= bars; i++) { const z = -L + (i / (bars + 1)) * 2 * L; parts.push(strip(low, z, H, z, near ? 0.008 : 0.016, ZINC)); }
    if (near) for (const z of [-0.85, 0.85]) {
      parts.push(strip(0.012, z, low, z, 0.014, ZINC_DARK), part(new THREE.PlaneGeometry(0.6, 0.06).rotateX(-Math.PI / 2), { color: ZINC_DARK, pos: [0, 0.014, z] }));
    }
    return mergeParts(parts);
  }
  const frame: V3[] = [[0, low, -L], [0, H - c, -L], [0, H, -L + c], [0, H, L - c], [0, H - c, L], [0, low, L], [0, low, -L]];
  for (let i = 1; i < frame.length; i++) parts.push(rod(frame[i - 1], frame[i], 0.019, ZINC, 8));
  const bars = 19;
  for (let i = 1; i <= bars; i++) {
    const z = -L + (i / (bars + 1)) * 2 * L;
    parts.push(rod([0, low, z], [0, H, z], 0.007, ZINC, 5));
  }
  for (const z of [-0.85, 0.85]) {
    // patka: plochý pásek s náběhem k rámu
    parts.push(box(0.6, 0.012, 0.06, [0, 0.008, z], ZINC_DARK));
    for (const x of [-1, 1]) parts.push(rod([x * 0.24, 0.012, z], [0, low, z], 0.014, ZINC_DARK, 6));
  }
  // háky, kterými se zábrany spojují
  for (const y of [0.45, 0.85]) parts.push(rod([0, y, L], [0, y, L + 0.05], 0.008, ZINC, 5), rod([0, y, L + 0.05], [0, y - 0.07, L + 0.05], 0.008, ZINC, 5));
  return mergeParts(parts);
}

/** V Ultra kov zrcadlí okolí, jinde by bez mapy odlesků zčernal. */
export const metalMaterial = (fine: boolean): THREE.MeshStandardMaterial => (fine ? vcMaterial(0.45, { metalness: 0.35 }) : vcMaterial(0.55));
const FLAT_BARS = vcMaterial(0.55, { side: THREE.DoubleSide });
export const fenceMaterial = (detail: BarrierDetail): THREE.MeshStandardMaterial => (detail === 'fine' ? metalMaterial(true) : FLAT_BARS);
/** Posun hloubky větší než u silnic (RoadMeshes): koberec leží jen 2 cm nad dlažbou a pás silnice smí být výš než terén. Číselník ho má
 * stejný jako skříň hodin, jinak by ho skříň překryla. */
const OVER_ROAD = { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -6 } as const;

/** Povrch v místě zábrany nebo diváka: třída nejbližší ulice, vzdálenost od její osy, půlka šířky a zda je na té straně chodník. */
export interface Footing { cls: string; dist: number; half: number; walk: boolean; bridge: boolean }

/** O kolik je vykreslený povrch nad kolizním terénem (pásy ulic a obrubníky, roadGeometry.ts). */
export function footingLift({ cls, dist, half, walk, bridge }: Footing): number {
  if (bridge) return 0;
  if (dist <= half) return pedestrianSurfaceLift(cls) || (FOOT_ROADS.has(cls) ? 0 : carriageLift(cls));
  const base = cls.replace('_link', '');
  return walk && dist <= half + (SIDEWALK_W[base] ?? SIDEWALK_MIN_W) ? carriageLift(cls) + SIDEWALK_LIFT : 0;
}

function canvas(w: number, h: number): { c: CanvasRenderingContext2D; texture: THREE.CanvasTexture } {
  const el = document.createElement('canvas');
  el.width = w; el.height = h;
  const texture = new THREE.CanvasTexture(el);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return { c: el.getContext('2d')!, texture };
}

function drawCloth(c: CanvasRenderingContext2D, label: string): void {
  const { width: w, height: h } = c.canvas, s = h / 256, mid = w / 2, slant = 60 * s;
  const [start, finish] = label.split('•').map((v) => v.trim());
  c.fillStyle = NAVY; c.fillRect(0, 0, w, h);
  c.fillStyle = RED;
  c.beginPath(); c.moveTo(mid + slant, 0); c.lineTo(w, 0); c.lineTo(w, h); c.lineTo(mid - slant, h); c.fill();
  // šachovnice cíle na šikmém předělu
  const cell = h / 6;
  for (let r = 0; r < 6; r++) for (let k = -2; k < 2; k++) {
    const x = (y: number) => mid + slant * (1 - (2 * y) / h) + k * cell, y = r * cell;
    c.fillStyle = (r + k) & 1 ? '#15181c' : CREAM;
    c.beginPath(); c.moveTo(x(y), y); c.lineTo(x(y) + cell, y); c.lineTo(x(y + cell) + cell, y + cell); c.lineTo(x(y + cell), y + cell); c.fill();
  }
  c.fillStyle = CREAM;
  c.fillRect(0, 14 * s, mid - slant * 1.2 - 2 * cell, 6 * s); c.fillRect(0, h - 20 * s, mid - slant * 1.2 - 2 * cell, 6 * s);
  c.fillRect(mid + slant * 1.2 + 2 * cell, 14 * s, w, 6 * s); c.fillRect(mid + slant * 1.2 + 2 * cell, h - 20 * s, w, 6 * s);
  c.font = `bold ${150 * s}px sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillText(start, mid * 0.45, h * 0.53, mid * 0.7);
  c.fillText(finish ?? '', mid * 1.55, h * 0.53, mid * 0.7);
}

/** segmenty číslic: a nahoře, b a c vpravo, d dole, e a f vlevo, g uprostřed */
const SEGMENTS = ['abcdef', 'bc', 'abged', 'abgcd', 'fgbc', 'afgcd', 'afgedc', 'abc', 'abcdefg', 'abcdfg'];
function drawClock(c: CanvasRenderingContext2D, text: string): void {
  const { width: w, height: h } = c.canvas, dw = h * 0.46, dh = h * 0.74, t = h * 0.1, gap = h * 0.17, colon = h * 0.16;
  c.fillStyle = '#0b0c0d'; c.fillRect(0, 0, w, h);
  const total = [...text].reduce((n, ch) => n + (ch === ':' ? colon : dw) + gap, -gap);
  let x = (w - total) / 2;
  const y = (h - dh) / 2;
  for (const ch of text) {
    if (ch === ':') {
      c.fillStyle = '#ffb226';
      for (const k of [0.3, 0.7]) c.fillRect(x + (colon - t) / 2, y + dh * k - t / 2, t, t);
      x += colon + gap;
      continue;
    }
    const lit = SEGMENTS[+ch], half = dh / 2, bars: Record<string, [number, number, number, number]> = {
      a: [t * 0.6, 0, dw - t * 1.2, t], g: [t * 0.6, half - t / 2, dw - t * 1.2, t], d: [t * 0.6, dh - t, dw - t * 1.2, t],
      f: [0, t * 0.6, t, half - t * 0.9], b: [dw - t, t * 0.6, t, half - t * 0.9], e: [0, half + t * 0.3, t, half - t * 0.9], c: [dw - t, half + t * 0.3, t, half - t * 0.9],
    };
    for (const [name, r] of Object.entries(bars)) {
      c.fillStyle = lit.includes(name) ? '#ffb226' : '#1d1810';
      c.fillRect(x + r[0], y + r[1], r[2], r[3]);
    }
    x += dw + gap;
  }
}

/** Postavená brána; `update` přepíše hodiny jen při změně sekundy, `relabel` plachtu při změně jazyka. */
export class MarathonGate {
  readonly group = new THREE.Group();
  private readonly cloth: ReturnType<typeof canvas>;
  private readonly clock: ReturnType<typeof canvas>;
  private shown = '';

  constructor(ground: LocalGround, fine: boolean, label: string) {
    const { metal, matte } = gateParts(ground, fine);
    this.cloth = canvas(fine ? 2048 : 1024, fine ? 256 : 128);
    this.clock = canvas(512, 128);
    const cloth = new THREE.MeshStandardMaterial({ map: this.cloth.texture, roughness: 0.75 });
    const add = (name: string, g: THREE.BufferGeometry, m: THREE.Material, shadow: boolean) => {
      const mesh = new THREE.Mesh(g, m);
      mesh.name = `marathon-gate-${name}`;
      mesh.castShadow = shadow;
      mesh.receiveShadow = true;
      this.group.add(mesh);
    };
    if (fine) {
      add('metal', metal, metalMaterial(true), true);
      add('matte', matte, vcMaterial(0.9, OVER_ROAD), true);
    } else add('metal', mergeParts([metal, matte]), vcMaterial(0.55, OVER_ROAD), true);
    add('cloth', clothGeometry(fine), cloth, true);
    add('clock', clockGeometry(), new THREE.MeshBasicMaterial({ map: this.clock.texture, toneMapped: false, ...OVER_ROAD }), false);
    this.relabel(label);
  }

  relabel(label: string): void {
    drawCloth(this.cloth.c, label);
    this.cloth.texture.needsUpdate = true;
  }

  update(hour: number): void {
    const text = raceClock(hour);
    if (text === this.shown) return;
    this.shown = text;
    drawClock(this.clock.c, text);
    this.clock.texture.needsUpdate = true;
  }
}
