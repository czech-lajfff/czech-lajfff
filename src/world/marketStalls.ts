// Stánky vánočního trhu mimo úroveň Ultra: všechny v jedné dávce ve světových souřadnicích (jedno kreslení i bez
// WEBGL_multi_draw). Rozměry, místa a barvy střech drží stánky Ultra (city/ultra/ultraHut.ts, marketLayout.ts).
import * as THREE from 'three';
import type { CameraBox } from '../player/cameraObstruction';
import { HUT_ROOFS, hutVariant } from '../city/ultra/marketLayout';
import { hash01 } from '../core/util';
import { shadowDepth } from './colorBatch';
import { applyFloodlight } from './floodlight';
import { applyLampLight, lampUniforms } from './lampLight';
import { applySnow } from './surfaceWeather';

/** strop trojúhelníků jednoho stánku zblízka a z dálky */
export const STALL_NEAR_TRIS = 350, STALL_FAR_TRIS = 60;
/** do této vzdálenosti od kamery má stánek pult se zbožím, police a jednotlivé žárovky (m, střední kvalita) */
const NEAR = 26;
const W = 3.2, D = 2.2, H = 2.3, RIDGE = 3.3, SILL = 1.04, LINTEL = 2.1;
const hw = W / 2, hd = D / 2;
/** spodek stěn pod dlažbou: náměstí se svažuje a stánek stojí vodorovně (m) */
const FOOT = -0.12;
const DARK = '#3a271b', WALL = '#6b4a31', FRONT = '#7d5838', PALE = '#9a724a', INSIDE = '#8a5a34', GREEN = '#28472c', BULB = '#ffd08a';
/** zboží na pultu a na policích podle druhu stánku: svařák, pečivo, ozdoby, uzeniny */
type Shape = 'box' | 'pot' | 'cone';
/** tvary na pultu podle druhu stánku: kotlíky a krabice, ošatky a bochníky, stromky a dózy, soudky a prkénka */
const SHAPES: readonly (readonly Shape[])[] = [
  ['pot', 'box', 'pot', 'box', 'cone', 'pot'],
  ['box', 'pot', 'cone', 'box', 'pot', 'cone'],
  ['cone', 'box', 'cone', 'pot', 'cone', 'box'],
  ['pot', 'box', 'box', 'pot', 'box', 'pot'],
];
const GOODS: readonly (readonly string[])[] = [
  ['#b06a45', '#7c1b1f', '#e6dfd0', '#234434', '#b06a45'],
  ['#c98f4b', '#8a4f22', '#e0b878', '#a4652d', '#d9a35a'],
  ['#a81e24', '#c9943a', '#2f5a3c', '#d8d2c4', '#8a1f2d'],
  ['#7d2f22', '#c7b299', '#a4483a', '#5a2a1e', '#d9b45a'],
];

/** svit vnitřku v noci, stejný zblízka i z dálky; ve dne z něj zbude `DAY_GLOW` */
const INSIDE_GLOW = 0.7, DAY_GLOW = 0.23;

type V = readonly [number, number, number];
interface Look { /** směr napříč prkny: podle něj se kreslí spáry */ across?: V; glow?: number; /** pod střechou: nesněží na ni */ dry?: boolean }

/** plochy s barvou, prkny a svitem; pořadí bodů srovná podle směru, kam má plocha koukat */
class Faces {
  readonly position: number[] = [];
  readonly normal: number[] = [];
  readonly color: number[] = [];
  readonly hut: number[] = [];
  readonly index: number[] = [];
  private readonly c = new THREE.Color();
  constructor(private readonly seed: number) {}

  face(points: readonly V[], out: V, color: string, { across, glow = 0, dry = false }: Look = {}): void {
    const [a, b, c] = points, u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(n[0], n[1], n[2]);
    const flip = n[0] * out[0] + n[1] * out[1] + n[2] * out[2] < 0, k = (flip ? -1 : 1) / l, base = this.position.length / 3;
    const along = points.map((p) => (across ? p[0] * across[0] + p[1] * across[1] + p[2] * across[2] : 0)), min = Math.min(...along);
    // odstín prken se liší plochu od plochy
    const plank = across ? 0.5 + 0.5 * hash01(this.seed * 131 + base) : 0;
    this.c.set(color);
    points.forEach((p, i) => {
      this.position.push(...p); this.normal.push(n[0] * k, n[1] * k, n[2] * k); this.color.push(this.c.r, this.c.g, this.c.b, 1);
      this.hut.push((along[i] - min) / 4, plank, glow, dry ? 1 : 0);
    });
    for (let i = 1; i + 1 < points.length; i++) this.index.push(base, base + (flip ? i + 1 : i), base + (flip ? i : i + 1));
  }

  /** kvádr od `min` do `max`, jen stěny ze `sides` (x X y Y z Z, velké písmeno = kladný směr) */
  box(min: V, max: V, sides: string, color: string, look: Look = {}): void {
    const [x, y, z] = min, [X, Y, Z] = max;
    const all: Record<string, [V[], V]> = {
      x: [[[x, y, z], [x, y, Z], [x, Y, Z], [x, Y, z]], [-1, 0, 0]], X: [[[X, y, z], [X, y, Z], [X, Y, Z], [X, Y, z]], [1, 0, 0]],
      y: [[[x, y, z], [X, y, z], [X, y, Z], [x, y, Z]], [0, -1, 0]], Y: [[[x, Y, z], [X, Y, z], [X, Y, Z], [x, Y, Z]], [0, 1, 0]],
      z: [[[x, y, z], [X, y, z], [X, Y, z], [x, Y, z]], [0, 0, -1]], Z: [[[x, y, Z], [X, y, Z], [X, Y, Z], [x, Y, Z]], [0, 0, 1]],
    };
    for (const s of sides) this.face(all[s][0], all[s][1], color, look);
  }

  /** šestiboký hranol (`top` > 0) nebo jehlan (`top` = 0) bez dna */
  round(x: number, y: number, z: number, r: number, h: number, top: number, sides: number, color: string, look: Look = {}): void {
    const at = (i: number, k: number, up: number): V => [x + Math.sin(i / sides * Math.PI * 2) * r * k, y + up, z + Math.cos(i / sides * Math.PI * 2) * r * k];
    for (let i = 0; i < sides; i++) {
      const a = (i + 0.5) / sides * Math.PI * 2, out: V = [Math.sin(a), 0.2, Math.cos(a)];
      this.face(top > 0 ? [at(i, 1, 0), at(i + 1, 1, 0), at(i + 1, top, h), at(i, top, h)] : [at(i, 1, 0), at(i + 1, 1, 0), [x, y + h, z]], out, color, look);
    }
    if (top > 0) this.face(Array.from({ length: sides }, (_, i) => at(i, top, h)), Y, color, look);
  }

  geometry(m: THREE.Matrix4): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry(), bytes = (a: number[]) => Uint8Array.from(a, (v) => Math.round(Math.min(1, Math.max(0, v)) * 255));
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3));
    g.applyMatrix4(m);
    // normála v bajtech; čtvrtá složka jen zarovnává
    const n = g.getAttribute('normal'), small = new Int8Array(n.count * 4);
    for (let i = 0; i < n.count; i++) { small[i * 4] = Math.round(n.getX(i) * 127); small[i * 4 + 1] = Math.round(n.getY(i) * 127); small[i * 4 + 2] = Math.round(n.getZ(i) * 127); }
    g.setAttribute('normal', new THREE.BufferAttribute(small, 4, true));
    g.setAttribute('color', new THREE.BufferAttribute(bytes(this.color), 4, true));
    g.setAttribute('aHut', new THREE.BufferAttribute(bytes(this.hut), 4, true));
    g.setIndex(this.index);
    return g;
  }
}

const X: V = [1, 0, 0], Y: V = [0, 1, 0], Z: V = [0, 0, 1];
/** přesah střechy: půlka délky, spodní hrana před stěnou */
const RX = hw + 0.2, RZ = hd + 0.17;
/** bod na střeše: `t` 0 = hřeben, 1 = okap; `s` = přední (1) nebo zadní (−1) polovina, `up` nad krovem */
const roofAt = (x: number, t: number, s: number, up = 0): V => [x, RIDGE - (RIDGE - H) * t + up, s * RZ * t];

/** svisle otevřená okenice nad pultem: zadní horní a přední dolní hrana */
const SHUTTER: readonly [readonly [number, number], readonly [number, number]] = [[2.24, hd + 0.02], [2.08, hd + 0.52]];

function shell(f: Faces, roof: string, open: boolean): void {
  for (const s of [-1, 1]) {
    f.box([-hw, FOOT, -hd], [hw, H, hd], s < 0 ? 'x' : 'X', WALL, { across: Y });
    f.face([[s * hw, H, hd], [s * hw, H, -hd], [s * hw, RIDGE - 0.04, 0]], [s, 0, 0], WALL, { across: Y });
    f.face([roofAt(-RX, 0, s, 0.05), roofAt(RX, 0, s, 0.05), roofAt(RX, 1, s, 0.05), roofAt(-RX, 1, s, 0.05)], [0, 1, s], roof, { across: X });
    f.face([roofAt(-RX, 0, s, -0.02), roofAt(RX, 0, s, -0.02), roofAt(RX, 1, s, -0.02), roofAt(-RX, 1, s, -0.02)], [0, -1, 0], DARK, { dry: true });
    // okap a štítové hrany
    f.face([roofAt(-RX, 1, s, -0.05), roofAt(RX, 1, s, -0.05), roofAt(RX, 1, s, 0.05), roofAt(-RX, 1, s, 0.05)], [0, 0, s], DARK);
    for (const e of [-1, 1]) f.face([roofAt(e * RX, 0, s, -0.05), roofAt(e * RX, 1, s, -0.05), roofAt(e * RX, 1, s, 0.05), roofAt(e * RX, 0, s, 0.05)], [e, 0, 0], PALE);
  }
  f.box([-hw, FOOT, -hd], [hw, H, hd], 'z', WALL, { across: Y });
  f.box([-hw, FOOT, -hd], [hw, SILL, hd], 'Z', FRONT, { across: X });
  if (!open) { f.box([-hw + 0.03, SILL, -hd], [hw - 0.03, LINTEL, hd + 0.03], 'Z', FRONT, { across: X }); return; }
  const [[y0, z0], [y1, z1]] = SHUTTER;
  for (const up of [1, -1]) f.face([[-hw + 0.1, y0, z0], [hw - 0.1, y0, z0], [hw - 0.1, y1, z1], [-hw + 0.1, y1, z1]], [0, up, up * 0.3], up > 0 ? FRONT : INSIDE, { across: Z, dry: up < 0 });
}

function farStall(f: Faces, kind: number, roof: string, open: boolean): void {
  shell(f, roof, open);
  if (open) f.box([-hw, SILL, -hd], [hw, LINTEL, hd - 0.01], 'Z', INSIDE, { glow: INSIDE_GLOW });
  f.box([-hw, LINTEL, -hd], [hw, H, hd], 'Z', DARK);
  f.box([-hw + 0.03, SILL, hd], [hw - 0.03, SILL + 0.05, hd + 0.38], 'YZ', PALE);
  if (open) f.box([-hw + 0.2, SILL + 0.05, hd], [hw - 0.2, SILL + 0.2, hd + 0.2], 'Z', GOODS[kind][1], { glow: 0.3 });
  // řetěz po hranách střechy, z dálky jako světlý pásek
  f.face([roofAt(-RX, 1, 1, -0.08), roofAt(RX, 1, 1, -0.08), roofAt(RX, 1, 1, -0.02), roofAt(-RX, 1, 1, -0.02)].map(([x, y, z]) => [x, y, z + 0.02] as const), Z, BULB, { glow: 0.8 });
  for (const e of [-1, 1]) for (const s of [-1, 1])
    f.face([roofAt(e * (RX + 0.02), 0, s, -0.07), roofAt(e * (RX + 0.02), 1, s, -0.07), roofAt(e * (RX + 0.02), 1, s, -0.02), roofAt(e * (RX + 0.02), 0, s, -0.02)], [e, 0, 0], BULB, { glow: 0.8 });
}

/** prosvětlený vnitřek se zbožím a otevřená okenice; za zavřenou okenicí nic z toho není */
function counter(f: Faces, kind: number): void {
  const goods = GOODS[kind], inside: Look = { glow: INSIDE_GLOW, dry: true };
  // vnitřek prosvětlený lampou: stěny, strop a police se zbožím
  f.face([[-hw + 0.04, SILL - 0.2, -hd + 0.04], [hw - 0.04, SILL - 0.2, -hd + 0.04], [hw - 0.04, H, -hd + 0.04], [-hw + 0.04, H, -hd + 0.04]], Z, INSIDE, { ...inside, across: Y });
  for (const s of [-1, 1]) f.face([[s * (hw - 0.04), 0.6, -hd], [s * (hw - 0.04), 0.6, hd], [s * (hw - 0.04), H, hd], [s * (hw - 0.04), H, -hd]], [-s, 0, 0], INSIDE, { ...inside, across: Y });
  f.face([[-hw, H - 0.02, -hd], [hw, H - 0.02, -hd], [hw, H - 0.02, hd], [-hw, H - 0.02, hd]], [0, -1, 0], INSIDE, { ...inside, across: Z });
  for (const [row, y] of [1.32, 1.74].entries()) {
    f.box([-hw + 0.15, y - 0.03, -hd + 0.05], [hw - 0.15, y, -hd + 0.36], 'YZ', PALE, inside);
    for (let i = 0; i < 5; i++) {
      const x = -hw + 0.25 + i * 0.55, h = 0.16 + 0.12 * hash01(kind * 37 + row * 11 + i);
      f.box([x, y, -hd + 0.1], [x + 0.46, y + h, -hd + 0.3], 'Z', goods[(i * 2 + row) % 5], { glow: 0.35, dry: true });
    }
  }
  const [, [y1, z1]] = SHUTTER;
  for (const s of [-1, 1]) f.face([[s * 1.38 - 0.02, 1.7, hd + 0.02], [s * 1.38 + 0.02, 1.7, hd + 0.02], [s * 1.38 + 0.02, y1, z1 - 0.03], [s * 1.38 - 0.02, y1, z1 - 0.03]], [0, -1, 1], DARK, { dry: true });
  f.face([[-hw + 0.1, y1 - 0.05, z1], [hw - 0.1, y1 - 0.05, z1], [hw - 0.1, y1 + 0.03, z1], [-hw + 0.1, y1 + 0.03, z1]], Z, DARK);
  SHAPES[kind].forEach((shape, i) => {
    const x = -hw + 0.45 + i * 0.46, r = 0.17 + 0.03 * hash01(kind * 71 + i), c = goods[i % 4], look: Look = { glow: 0.3, dry: true };
    const h = shape === 'cone' ? 0.3 + 0.1 * hash01(kind * 53 + i) : 0.12 + 0.1 * hash01(kind * 53 + i);
    if (shape === 'box') f.box([x - r, SILL + 0.05, hd - 0.02], [x + r, SILL + 0.05 + h, hd + 0.26], 'xXYZ', c, look);
    else f.round(x, SILL + 0.05, hd + 0.12, r * 0.9, h, shape === 'pot' ? 0.86 : 0, shape === 'pot' ? 6 : 4, c, look);
  });
}

function nearStall(f: Faces, kind: number, roof: string, open: boolean): void {
  shell(f, roof, open);
  if (open) counter(f, kind);
  // lišty a závora zavřené okenice
  else for (const [y, h] of [[1.24, 0.04], [1.9, 0.04], [1.57, 0.025]]) f.face([[-hw + 0.12, y - h, hd + 0.045], [hw - 0.12, y - h, hd + 0.045], [hw - 0.12, y + h, hd + 0.045], [-hw + 0.12, y + h, hd + 0.045]], Z, DARK);
  // rám okna, překlad, rohové sloupky a ondřejské kříže pod pultem
  f.box([-hw + 0.05, LINTEL, hd - 0.1], [hw - 0.05, H, hd + 0.01], 'yZ', DARK, { dry: true });
  for (const s of [-1, 1]) {
    f.box([s * (hw - 0.12) - 0.06, SILL, hd - 0.1], [s * (hw - 0.12) + 0.06, LINTEL, hd + 0.01], s < 0 ? 'XZ' : 'xZ', DARK, { dry: true });
    for (const e of [-1, 1]) f.box([s * hw - 0.07, FOOT, e * hd - 0.07], [s * hw + 0.07, H, e * hd + 0.07], (s < 0 ? 'x' : 'X') + (e < 0 ? 'z' : 'Z'), DARK, { dry: true });
  }
  for (const x of [-0.98, 0, 0.98]) for (const s of [-1, 1]) {
    const z = hd + 0.012 + (s + 1) * 0.004;
    f.face([[x - 0.44, 0.55 - s * 0.4 - 0.045, z], [x + 0.44, 0.55 + s * 0.4 - 0.045, z], [x + 0.44, 0.55 + s * 0.4 + 0.045, z], [x - 0.44, 0.55 - s * 0.4 + 0.045, z]], Z, DARK);
  }
  f.box([-hw + 0.03, SILL, hd - 0.42], [hw - 0.03, SILL + 0.05, hd + 0.38], 'xXyYZ', PALE, { across: Z, dry: true });
  // girlanda pod okapem; žárovky kreslí `stallBulbs`
  f.box([-RX + 0.05, H - 0.14, RZ - 0.03], [RX - 0.05, H - 0.03, RZ + 0.05], 'yZ', GREEN);
}

/** stánek `i` ve světě, zavřený má spuštěnou okenici a prázdný pult; výsledek závisí jen na pořadí a místě */
export function stallGeometry(s: CameraBox, i: number, near: boolean, open = true): THREE.BufferGeometry {
  const f = new Faces(i + 1), [kind, look] = hutVariant(i);
  (near ? nearStall : farStall)(f, kind, HUT_ROOFS[kind][look], open);
  return f.geometry(new THREE.Matrix4().makeRotationY(s.heading).setPosition(s.x, s.y, s.z));
}

/** Obrys stánku pro stín: stěny, štíty a střecha, 14 trojúhelníků. O pár centimetrů menší než stánek, ať nestíní sám sebe. */
function shadowShape(f: Faces): void {
  const x = hw - 0.05, z = hd - 0.05, top = H - 0.06, under = (px: number, t: number, s: number) => roofAt(px, t, s, -0.05);
  f.box([-x, 0, -z], [x, top, z], 'xXzZ', DARK);
  for (const s of [-1, 1]) {
    f.face([[s * x, top, z], [s * x, top, -z], [s * x, RIDGE - 0.08, 0]], [s, 0, 0], DARK);
    f.face([under(-RX, 0, s), under(RX, 0, s), under(RX, 1, s), under(-RX, 1, s)], [0, 1, s], DARK);
  }
}

const point = new THREE.Vector3();
/**
 * Stíny všech stánků jednou hrubou sítí. Podrobné stánky by samy přidaly tisíce trojúhelníků do stínové mapy. V hlavním
 * průchodu se nekreslí: pozná se podle perspektivy, stín slunce i měsíce má záběr s rovnoběžnými stěnami.
 */
export function stallShadows(stalls: readonly CameraBox[]): THREE.Mesh {
  const position: number[] = [], index: number[] = [], m = new THREE.Matrix4();
  for (const s of stalls) {
    const f = new Faces(0), base = position.length / 3;
    shadowShape(f);
    m.makeRotationY(s.heading).setPosition(s.x, s.y, s.z);
    for (let i = 0; i < f.position.length; i += 3) position.push(...point.fromArray(f.position, i).applyMatrix4(m).toArray());
    for (const i of f.index) index.push(base + i);
  }
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(position, 3)).setIndex(index);
  const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ shadowSide: THREE.DoubleSide }));
  mesh.name = 'market-stalls-shadow';
  mesh.castShadow = true;
  mesh.customDepthMaterial = shadowDepth.mesh;
  const own = mesh.intersectsFrustum;
  mesh.intersectsFrustum = function (this: THREE.Mesh, frustum: THREE.Frustum) {
    return frustum.planes[0].normal.dot(frustum.planes[1].normal) < -0.9999 && own.call(this, frustum);
  };
  return mesh;
}

/** prkna se spárami a rozdílným odstínem, svítící díly a místa pod střechou, kam nesněží; `flood` = slabá teplá záře v noci */
function stallMaterial(flood: number): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uStallNight = lampUniforms.uLampK;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aHut;\nvarying vec4 vHut;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvHut = aHut;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec4 vHut;\nuniform vec3 uStallNight;')
      .replace('#include <color_fragment>', `#include <color_fragment>
if (vHut.y > 0.0) {
  // prkna široká 20 cm; jakmile je spára užší než bod obrazu, zůstane jen její průměr
  float board = vHut.x * 20.0, px = fwidth(board), edge = abs(fract(board) - 0.5);
  float tone = fract(sin(floor(board) * 12.9898 + floor(vHut.y * 255.0 + 0.5) * 0.731) * 43758.5453), fine = 1.0 - smoothstep(0.25, 0.9, px);
  diffuseColor.rgb *= mix(0.95, (0.82 + 0.34 * tone) * (1.0 - 0.6 * smoothstep(0.5 - max(0.05, px), 0.5, edge)), fine);
}
vec3 hutDry = diffuseColor.rgb;`)
      // applySnow vloží sníh hned za tento blok, tedy před řádek, který ho pod střechou zase odebere
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\ndiffuseColor.rgb = mix(diffuseColor.rgb, hutDry, vHut.w);')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
// vnitřek září až v noci, světelný řetěz (nad 0,75) i ve dne
totalEmissiveRadiance += vColor.rgb * vHut.z * 2.2 * mix(${DAY_GLOW}, 1.0, max(step(0.75, vHut.z), min(1.0, uStallNight.x)));`);
  };
  m.customProgramCacheKey = () => 'market-stall-2';
  applyFloodlight(m, 'landmarks', flood);
  applySnow(m, 0.9, true);
  applyLampLight(m, 'object');
  return m;
}

/** poloměr žárovky (m) a kolikrát širší je čtverec s její září, stejné jako na stromě (world/adventTree.ts); s dálkou rostou jen 1,6× */
const BULB_R = 0.05, HALO = 4.5;

/** místa žárovek jednoho stánku v jeho souřadnicích: pod okapem nad pultem a po štítových hranách */
export function bulbPlaces(): V[] {
  const out: V[] = [];
  for (let i = 0; i < 12; i++) { const [x, y, z] = roofAt(-RX + 0.1 + i * (2 * RX - 0.2) / 11, 1, 1, -0.05 - 0.05 * (i % 2)); out.push([x, y, z + 0.09]); }
  for (const e of [-1, 1]) for (const s of [-1, 1]) for (let i = 0; i < 4; i++) out.push(roofAt(e * (RX + 0.05), (i + 0.4) / 4, s, -0.06));
  return out;
}

/** Kulaté body natočené ke kameře s malou září, která přibývá se setměním. Střed kryje, záře jen přisvítí. */
function bulbMaterial(): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial({ color: '#ffc979', transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uStallNight = lampUniforms.uLampK;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aCorner;\nvarying vec2 vBulb;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vBulb = aCorner * ${HALO.toFixed(1)};
vec3 eye = cameraPosition - position;
float away = length(eye);
transformed += (vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]) * vBulb.x + vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]) * vBulb.y) * (${BULB_R} * clamp(away / 9.0, 1.0, 1.6)) + eye / away * 0.06;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uStallNight;\nvarying vec2 vBulb;')
      .replace('#include <dithering_fragment>', `#include <dithering_fragment>
float bulbR = length(vBulb), edge = max(fwidth(bulbR), 0.08), core = 1.0 - smoothstep(1.0 - edge, 1.0 + edge, bulbR), rim = max(0.0, 1.0 - bulbR / ${HALO.toFixed(1)});
vec3 glass = mix(gl_FragColor.rgb, vec3(1.0, 0.96, 0.84), 0.55 * (1.0 - smoothstep(0.0, 0.9, bulbR)));
gl_FragColor = vec4(glass * core + vec3(1.0, 0.62, 0.24) * (rim * rim * rim * (1.0 - core) * mix(0.02, 0.62, min(1.0, uStallNight.x))), core);`);
  };
  m.customProgramCacheKey = () => 'market-bulb';
  return m;
}

/** Žárovky stánků, dva trojúhelníky na kus. `show` vypíše do indexu jen ty z blízkých stánků; v dálce je nahrazuje světlý pásek. */
export function stallBulbs(stalls: readonly CameraBox[]): { mesh: THREE.Mesh; show(near: readonly boolean[]): void } {
  const places = bulbPlaces(), n = places.length, position = new Float32Array(stalls.length * n * 12), corner = new Float32Array(stalls.length * n * 8), m = new THREE.Matrix4();
  stalls.forEach((s, i) => {
    m.makeRotationY(s.heading).setPosition(s.x, s.y, s.z);
    places.forEach((p, k) => {
      point.set(...p).applyMatrix4(m);
      [-1, -1, 1, -1, 1, 1, -1, 1].forEach((v, q) => { corner[(i * n + k) * 8 + q] = v; });
      for (let q = 0; q < 4; q++) point.toArray(position, ((i * n + k) * 4 + q) * 3);
    });
  });
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(position, 3)).setAttribute('aCorner', new THREE.BufferAttribute(corner, 2));
  const index = new THREE.BufferAttribute(new Uint16Array(stalls.length * n * 6), 1).setUsage(THREE.DynamicDrawUsage);
  g.setIndex(index).setDrawRange(0, 0);
  const mesh = new THREE.Mesh(g, bulbMaterial());
  mesh.name = 'market-stalls-bulbs';
  mesh.visible = false;
  mesh.userData.noShadow = true;
  return {
    mesh,
    show(near) {
      let at = 0;
      near.forEach((on, i) => { if (on) for (let k = 0; k < n; k++) { const b = (i * n + k) * 4; for (const q of [0, 1, 2, 0, 2, 3]) index.setX(at++, b + q); } });
      index.needsUpdate = true;
      g.setDrawRange(0, at);
      mesh.visible = at > 0;
    },
  };
}

/** Všechny stánky v jedné dávce; podrobnější jsou jen ty v okolí kamery. */
export class MarketStalls {
  readonly mesh: THREE.BatchedMesh;
  readonly shadow: THREE.Mesh;
  readonly bulbs: THREE.Mesh;
  private readonly showBulbs: (near: readonly boolean[]) => void;
  private readonly at: THREE.Vector3[];
  /** podoby stánku: [otevřený, zavřený] */
  private readonly ids: (readonly [near: number, far: number])[][];
  private readonly near: boolean[];
  private open = true;

  constructor(stalls: readonly CameraBox[], flood: number) {
    const looks = stalls.map((s, i) => [true, false].map((open) => [stallGeometry(s, i, true, open), stallGeometry(s, i, false, open)] as const)), all = looks.flat(2);
    const sum = (n: (g: THREE.BufferGeometry) => number) => all.reduce((a, g) => a + n(g), 0);
    const mesh = this.mesh = new THREE.BatchedMesh(stalls.length, sum((g) => g.getAttribute('position').count), sum((g) => g.index!.count), stallMaterial(flood));
    mesh.name = 'market-stalls';
    mesh.sortObjects = false;
    mesh.frustumCulled = false; // vybírá se po stáncích
    mesh.receiveShadow = true;
    mesh.userData.noShadow = true; // stín vrhá `shadow`
    this.shadow = stallShadows(stalls);
    ({ mesh: this.bulbs, show: this.showBulbs } = stallBulbs(stalls));
    // stejná matice všech stánků: bez multi_draw se seznam složí do jednoho kreslení (core/multiDrawFallback.ts)
    mesh.userData.fallbackCompact = true;
    this.ids = looks.map((pair) => pair.map(([near, far]) => [mesh.addGeometry(near), mesh.addGeometry(far)] as const));
    for (const [[, far]] of this.ids) mesh.addInstance(far);
    this.at = stalls.map((s) => new THREE.Vector3(s.x, s.y + 1.5, s.z));
    this.near = stalls.map(() => false);
    for (const g of all) g.dispose();
  }

  /** `scale` = násobek vzdáleností podle kvality a výšky kamery */
  update(eye: THREE.Vector3, scale: number): void {
    let changed = false;
    this.at.forEach((p, i) => {
      const near = p.distanceTo(eye) < NEAR * Math.min(1, scale) + (this.near[i] ? 1.5 : 0);
      if (near === this.near[i]) return;
      this.near[i] = near;
      changed = true;
      this.pick(i);
    });
    if (changed) this.showBulbs(this.near);
  }

  /** otevírací doba: okenice a zboží se vymění v téže dávce, řetězy na střechách svítí dál */
  setOpen(open: boolean): void {
    if (open === this.open) return;
    this.open = open;
    this.ids.forEach((_, i) => this.pick(i));
  }

  private pick(i: number): void { this.mesh.setGeometryIdAt(i, this.ids[i][this.open ? 0 : 1][this.near[i] ? 0 : 1]); }
}
