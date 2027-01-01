// Low-poly modely vozidel MHD: sloučená geometrie s barvami vrcholů, vozy se kreslí v jedné dávce (ColorBatch)
// ve dvou úrovních detailu (LOD0 zblízka, LOD1 z dálky). Nátěry bez log a nápisů dopravců.
import { CONTACT_HEIGHT, collectorGLSL } from './tramWireHeight';
import { applyLampLight } from '../world/lampLight';
import * as THREE from 'three';
import { dryBox } from '../city/dryRoom';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ColorGeo, type XZ } from '../vehicles/colorGeo';

const RED = '#da332e', CREAM = '#efe4cc', GLASS = '#354851', ROOF = '#8e9398', DARK = '#26292c', BOGIE = '#303336';
const FLOOR = '#4b4f52', LINER = '#b9bcb8', DOOR = '#22303a', SEAM = '#9aa0a4', HEAD = '#fff3c4', TAIL = '#c4161c', WHITE = '#eef0f0', BELLOWS = '#2b2b2b';

export const vcMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.15 });

/** vnitřní osvětlení vozů MHD 0–1 (nastavuje Game podle tmy); svítí plochy oken */
export const cabinLight = { value: 0 };

/** materiál vozů MHD: světlo lamp a v noci rozsvícený vnitřek za okny (plochy v barvě skla GLASS) */
export function applyCabinLight(m: THREE.MeshStandardMaterial, twoDecks = false): THREE.MeshStandardMaterial {
  const glass = { value: new THREE.Color(GLASS) };
  // Stejná maska sedadla jako v MHD, ale vztažená ke spodnímu či hornímu patru.
  const cabinY = twoDecks ? 'position.y - (position.y > 3.1 ? 1.53 : 0.53)' : 'position.y';
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uCabin = cabinLight;
    sh.uniforms.uGlass = glass;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uGlass; varying vec4 vCabin; varying float vRide; varying float vRideUp;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
${twoDecks ? '' : collectorGLSL}
float side = abs(normal.x);
vRide = floor(color.r * 0.5);
vRideUp = normal.y + 0.3 * abs(normal.z);
vColor.rgb -= 2. * vRide;
vCabin = vec4(distance(color.rgb, uGlass) < 0.006 ? 1.0 : 0.0, position.z, ${cabinY},
  side * (abs(position.x) < 0.49 ? 2.0 : 1.0));`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uCabin; varying vec4 vCabin; varying float vRide; varying float vRideUp;')
      // Maska cestujících bez průhlednosti a bez další geometrie.
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
if (vCabin.x > 0.99) {
  // Profil hlavy a ramen jen na bočních sklech; prázdná místa a výška podle sedadla.
  float seat = floor(vCabin.y * 0.94);
  float variant = fract(seat * 0.618 + 0.21);
  vec2 p = vec2(fract(vCabin.y * 0.94) - 0.48, vCabin.z - 1.87 - 0.36 * variant);
  float head = length(p * vec2(1.0, 0.82)) - 0.105;
  float coat = length((p + vec2(0., 0.39)) * vec2(1., 0.62)) - 0.22;
  float person = step(0.9, vCabin.w) * (1. - step(1.5, vCabin.w)) * step(0.30, variant) * (1. - smoothstep(-0.02, 0.025, min(head, coat)));
  totalEmissiveRadiance += mix(vec3(0.09,0.12,0.14), vec3(0.72,0.56,0.36), uCabin) * (0.25 + 0.75 * min(1., vCabin.w)) * (1. - 0.87 * person);
}
// Vnitřek vozu, kterým hráč jede (rideCabin.ts): stín střechy a stropní světla.
if (vRide > 1.5) totalEmissiveRadiance += vec3(0.55, 0.54, 0.5) + vec3(0.6, 0.52, 0.4) * uCabin;
else if (vRide > 0.5) {
  // světlo padá od stropu: vodorovné plochy jsou nejjasnější, spodní hrany a strop nejtmavší
  totalEmissiveRadiance += diffuseColor.rgb * (vec3(0.1, 0.11, 0.12) + vec3(0.42, 0.36, 0.27) * uCabin) * (0.62 + 0.38 * vRideUp);
  diffuseColor.rgb *= 0.6;
}`);
  };
  m.customProgramCacheKey = () => twoDecks ? 'cabin-rail' : 'cabin';
  applyLampLight(m, 'object');
  return m;
}

function paint(g: THREE.BufferGeometry, color: string): THREE.BufferGeometry {
  const c = new THREE.Color(color);
  const cols = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < cols.length; i += 3) { cols[i] = c.r; cols[i + 1] = c.g; cols[i + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  return g;
}

export function coloredBox(geos: THREE.BufferGeometry[], w: number, h: number, d: number, x: number, y: number, z: number, color: string): void {
  const g = new THREE.BoxGeometry(w, h, d).toNonIndexed();
  g.translate(x, y, z);
  geos.push(paint(g, color));
}

/** kvádr natočený kolem svislé osy (heading = atan2(dx, dz), délka d podél směru) */
export function orientedBox(geos: THREE.BufferGeometry[], x: number, y: number, z: number, heading: number, w: number, h: number, d: number, color: string, pitch = 0): void {
  const g = new THREE.BoxGeometry(w, h, d).toNonIndexed();
  if (pitch) g.rotateX(pitch);
  g.rotateY(heading);
  g.translate(x, y, z);
  geos.push(paint(g, color));
}

export function mergeColored(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let n = 0;
  for (const g of geos) n += g.attributes.position.count;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3);
  let o = 0;
  for (const g of geos) {
    pos.set(g.attributes.position.array as Float32Array, o * 3);
    nor.set(g.attributes.normal.array as Float32Array, o * 3);
    col.set(g.attributes.color.array as Float32Array, o * 3);
    o += g.attributes.position.count;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.computeBoundingSphere();
  return out;
}

applyCabinLight(vcMat);

// ---------- společné díly ----------

/** úroveň detailu modelu MHD: 0 zblízka, 1 z dálky */
export type Lod = 0 | 1;

/** stropy trojúhelníků na vůz (docs/PLAN-F5.md, C4a); hlídá tests/unit/vehicleModels.test.ts */
export const MODEL_CAPS = {
  tram: [1200, 250],
  bus: [800, 200],
  trolleybus: [1000, 250],
  funicular: [800, 200],
  ferry: [800, 200],
} as const;

/** podlaha nízkopodlažních vozů a krátké tramvaje (stojí na ní i cestující, CabinPeople.ts), délka kabiny řidiče */
export const LOW_FLOOR = 0.42, HIGH_FLOOR = 0.84;
const CAB = 1.5;

interface NoseOpts {
  /** šířka karoserie a zkosení rohů čela */
  w: number; c: number;
  /** spodek, pas (spodní hrana čelního okna), horní hrana okna, střecha */
  yB: number; yW: number; yT: number; yR: number;
  /** z napojení na skříň, délka čela, ustoupení horní hrany okna (sklon) */
  z0: number; len: number; sb: number;
  /** +1 čelo vpředu, −1 záď */
  dir: 1 | -1;
  body: string; cap: string;
  lights: 'head' | 'tail' | null;
  mirrors?: boolean;
  rounded?: boolean;
  /** zjednodušené čelo (obdélníkový obrys) pro LOD1 */
  simple?: boolean;
  /** výška podlahy kabiny: spodek je vana s pultem, na nohy a ruce řidiče zbývá místo */
  floor?: number;
  /** dvě kulatá světla vedle sebe v každém rohu */
  twin?: boolean;
}

/** obrys čela v rovině xz: skříň w, délka l od z0 ve směru dir, zkosené rohy c */
function noseOutline(w: number, c: number, z0: number, l: number, dir: number, simple: boolean, rounded = false): XZ[] {
  const h = w / 2;
  if (simple) return [[-h, z0], [h, z0], [h, z0 + dir * l], [-h, z0 + dir * l]];
  const cl = Math.min(c, l * 0.8);
  if (rounded) {
    // Mezipoloha oblouku po 45° zachová vypouklé líce krátkého vozu i v siluetě.
    const inset = c * 0.293, fore = z0 + dir * (l - cl * 0.293);
    return [[-h,z0],[h,z0],[h,z0+dir*(l-cl)],[h-inset,fore],[h-c,z0+dir*l],
      [-h+c,z0+dir*l],[-h+inset,fore],[-h,z0+dir*(l-cl)]];
  }
  return [[-h, z0], [h, z0], [h, z0 + dir * (l - cl)], [h - c, z0 + dir * l], [-h + c, z0 + dir * l], [-h, z0 + dir * (l - cl)]];
}

/** spodek čela jako vana: podlaha, boky zvenku i zevnitř, směrem do vozu otevřená */
function tub(g: ColorGeo, w: number, c: number, z0: number, l: number, dir: 1 | -1, y0: number, floor: number, y1: number, color: string, rounded: boolean): void {
  const out = noseOutline(w, c, z0, l, dir, false, rounded), inn = noseOutline(w - 0.08, c, z0, l - 0.04, dir, false, rounded);
  g.prism(inn, floor - 0.04, floor, FLOOR);
  const pos: number[] = [], add = (a: XZ, b: XZ, y: number) => pos.push(a[0], y, a[1], b[0], y, b[1], b[0], y1, b[1], a[0], y, a[1], b[0], y1, b[1], a[0], y1, a[1]);
  // první hrana obrysu leží na napojení skříně
  for (let i = 1; i < out.length; i++) {
    const j = (i + 1) % out.length, flip = dir > 0;
    add(flip ? out[j] : out[i], flip ? out[i] : out[j], y0);
    add(flip ? inn[i] : inn[j], flip ? inn[j] : inn[i], floor);
  }
  const geo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  g.add(geo, color);
  g.box(w - 0.5, 0.05, 0.34, 0, floor + 0.42, z0 + dir * (l - 0.27), DARK); // pult
}

/** stěny kabiny mezi pasem a střechou: přední stěna je tmavý rám se sklem, ostatní v laku */
function cabFront(g: ColorGeo, bottom: readonly XZ[], top: readonly XZ[], y0: number, y1: number, dir: number, body: string): void {
  const front = Math.max(...bottom.map(([, z]) => dir * z));
  const paint: number[] = [];
  let face: { a: XZ; b: XZ; c: XZ; d: XZ } | undefined;
  for (let i = 0; i < bottom.length; i++) {
    const j = (i + 1) % bottom.length, a = bottom[i], b = bottom[j];
    // první hrana obrysu leží na napojení skříně
    if (i === 0) continue;
    if (dir * a[1] > front - 1e-6 && dir * b[1] > front - 1e-6) { face = { a, b, c: top[j], d: top[i] }; continue; }
    paint.push(a[0], y0, a[1], b[0], y0, b[1], top[j][0], y1, top[j][1], a[0], y0, a[1], top[j][0], y1, top[j][1], top[i][0], y1, top[i][1]);
  }
  const add = (pos: number[], color: string) => {
    // obrys čela vzadu běží opačně, stěny musí mířit ven
    if (dir > 0) for (let t = 0; t < pos.length; t += 9) for (let k = 0; k < 3; k++) [pos[t + 3 + k], pos[t + 6 + k]] = [pos[t + 6 + k], pos[t + 3 + k]];
    const geo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.computeVertexNormals();
    g.add(geo, color);
  };
  add(paint, body);
  const { a, b, c, d } = face!;
  /** bod přední stěny: u napříč, v od pasu ke střeše, ven o `out` */
  const at = (u: number, v: number, out: number) => {
    const x0 = a[0] + (b[0] - a[0]) * u, x1 = d[0] + (c[0] - d[0]) * u, z0 = a[1] + (b[1] - a[1]) * u, z1 = d[1] + (c[1] - d[1]) * u;
    return [x0 + (x1 - x0) * v, y0 + (y1 - y0) * v, z0 + (z1 - z0) * v + dir * out];
  };
  const quad = (u0: number, u1: number, v0: number, v1: number, out: number, color: string) => {
    const p = at(u0, v0, out), q = at(u1, v0, out), r = at(u1, v1, out), s = at(u0, v1, out);
    add([...p, ...q, ...r, ...p, ...r, ...s], color);
  };
  quad(0, 1, 0, 1, 0, DARK);
  // nahoře širší pruh: tmavá linka nad sklem
  quad(0.045, 0.955, 0.06, 0.88, 0.012, GLASS);
}

/** zkosené čelo: spodek v barvě skříně, šikmé čelní okno, horní pás s cedulí; světla, nárazník, zrcátka */
function nose(g: ColorGeo, o: NoseOpts): void {
  const simple = !!o.simple;
  const full = noseOutline(o.w, o.c, o.z0, o.len, o.dir, simple, o.rounded);
  const back = noseOutline(o.w, o.c, o.z0, o.len - o.sb, o.dir, simple, o.rounded);
  if (o.floor === undefined || simple) g.prism(full, o.yB, o.yW, o.body);
  else tub(g, o.w, o.c, o.z0, o.len, o.dir, o.yB, o.floor, o.yW, o.body, !!o.rounded);
  // kabina moderního vozu: čelní sklo v tmavém rámu, rohy a boky v laku (víčka by nikdo neviděl)
  if (o.twin && !simple) cabFront(g, full, back, o.yW, o.yT, o.dir, o.body);
  else g.loft(full, o.yW, back, o.yT, GLASS);
  g.prism(back, o.yT, o.yR, o.cap);
  if (simple) return;
  const zf = o.z0 + o.dir * o.len;
  if (o.lights) {
    const col = o.lights === 'head' ? HEAD : TAIL;
    for (const side of [-1, 1]) {
      const x = side * (o.w / 2 - o.c - 0.17);
      // červené světlo by na červeném laku zaniklo, proto pod dvojicí tmavá ploška
      if (o.twin && o.lights === 'tail') g.add(new THREE.PlaneGeometry(0.5, 0.25).rotateY(o.dir > 0 ? 0 : Math.PI).translate(x - side * 0.13, o.yB + 0.36, zf + o.dir * 0.012), DARK);
      // ploché kotouče místo válečků: čtyři světla na čele nesmějí přidat trojúhelníky
      if (o.twin) for (const dx of [0, 0.26]) g.add(new THREE.CircleGeometry(0.09, 6).rotateY(o.dir > 0 ? 0 : Math.PI).translate(x - side * dx, o.yB + 0.36, zf + o.dir * 0.02), col);
      else if (o.rounded) g.cyl(0.12, 0.07, 8, x, o.yB + 0.32, zf, col, 'z');
      else g.box(0.32, 0.16, 0.06, x, o.yB + 0.32, zf + o.dir * 0.02, col);
    }
    if (o.rounded && !o.twin) g.bar([0,o.yW,zf+o.dir*0.02],[0,o.yT,zf+o.dir*(0.02-o.sb)],0.05,CREAM);
  }
  g.box(o.w - 2 * o.c, 0.2, 0.1, 0, o.yB + 0.08, zf + o.dir * 0.03, DARK); // nárazník
  if (o.mirrors) {
    for (const x of [-1, 1]) {
      const zm = o.z0 + o.dir * (o.len - o.c);
      g.bar([x * o.w / 2, o.yW + 0.75, zm], [x * (o.w / 2 + 0.28), o.yW + 0.85, zm + o.dir * 0.12], 0.04, DARK);
      g.box(0.08, 0.36, 0.18, x * (o.w / 2 + 0.3), o.yW + 0.72, zm + o.dir * 0.14, DARK);
    }
  }
}

/** podélné pásy skříně (spodek, okna, horní pás, střecha) mezi z0 a z1 */
function shell(g: ColorGeo, w: number, z0: number, z1: number, y: { B: number; W: number; T: number; R: number; top: number }, body: string, upper: string, roofInset = 0.14, floor?: number, cab = 0): void {
  const h = w / 2;
  if (floor === undefined) {
    g.span(-h, h, y.B, y.W, z0, z1, body);
    g.span(-h + 0.02, h - 0.02, y.W, y.T, z0, z1, GLASS);
  } else {
    // Zblízka je skříň dutá až k podlaze: nohy cestujících ani ruce řidiče nemizí v plném spodku.
    g.span(-h + 0.01, h - 0.01, y.B, floor, z0, z1, FLOOR);
    for (const side of [-1, 1]) {
      tramPanel(g, side * h, (z0 + z1) / 2, y.B, y.W, z1 - z0, body);
      const inner = new THREE.PlaneGeometry(z1 - z0, y.W - floor).rotateY(-side * Math.PI / 2).translate(side * (h - 0.05), (y.W + floor) / 2, (z0 + z1) / 2);
      g.add(inner, LINER);
    }
    // Pás oken tvoří prosvětlené pozadí za skutečnými postavami, u čela končí před kabinou řidiče.
    g.span(-0.48, 0.48, floor, y.T, z0, z1 - cab, GLASS);
  }
  g.span(-h, h, y.T, y.R, z0, z1, upper);
  g.span(-h + roofInset, h - roofInset, y.R, y.top, z0 + 0.1, z1 - 0.1, ROOF);
}

/** Vnější líce sloupků: příčky neprocházejí kabinou napříč mezi cestujícími. */
function pillars(g: ColorGeo, w: number, z0: number, z1: number, n: number, yW: number, yT: number, color: string): void {
  for (let i = 0; i < n; i++) {
    const z = n === 1 ? (z0 + z1) / 2 : z0 + 0.07 + ((z1 - z0 - 0.14) * i) / (n - 1);
    for (const side of [-1, 1]) {
      const face = new THREE.PlaneGeometry(0.14, yT - yW);
      face.rotateY(side * Math.PI / 2).translate(side * (w / 2 + 0.01), (yT + yW) / 2, z);
      g.add(face, color);
    }
  }
}

/** Plech a sklo na boku: jen vnější líc, žádné neviditelné stěny uvnitř vozu. */
function tramPanel(g: ColorGeo, x: number, z: number, y0: number, y1: number, width: number, color: string): void {
  const panel = new THREE.PlaneGeometry(width, y1 - y0);
  panel.rotateY(Math.sign(x) * Math.PI / 2);
  panel.translate(x, (y0 + y1) / 2, z);
  g.add(panel, color);
}

/** barevný pruh na obou bocích; uvnitř vozu nic nepřekáží */
function stripe(g: ColorGeo, w: number, y0: number, y1: number, z0: number, z1: number, color: string): void {
  for (const side of [-1, 1]) tramPanel(g, side * w / 2, (z0 + z1) / 2, y0, y1, z1 - z0, color);
}

function tramPillars(g: ColorGeo, w: number, z0: number, z1: number, n: number, yW: number, yT: number, color: string): void {
  for (let i = 0; i < n; i++) {
    const z = z0 + 0.07 + (z1 - z0 - 0.14) * i / (n - 1);
    for (const side of [-1, 1]) tramPanel(g, side * (w / 2 + 0.01), z, yW, yT, 0.14, color);
  }
}

/** dveře na pravém boku (−x): prosklené křídlo a spára */
function door(g: ColorGeo, w: number, z: number, y0: number, y1: number, width = 1.3): void {
  const x = -w / 2;
  g.span(x - 0.025, x + 0.005, y0, y1, z - width / 2, z + width / 2, DOOR);
  g.span(x - 0.035, x - 0.02, y0 + 0.05, y1 - 0.05, z - 0.025, z + 0.025, SEAM);
}

/** Dvě prosklená křídla ve světlém či barevném rámu, nástupní hrana dole. */
function tramDoor(g: ColorGeo, w: number, z: number, y0: number, y1: number, width = 1.3, frame = DARK, side = -1): void {
  const x = side * (w / 2 + 0.025);
  tramPanel(g, x, z, y0, y1, width, frame);
  for (const leaf of [-1, 1]) {
    tramPanel(g, x + side * 0.006, z + leaf * width / 4, y0 + 0.38, y1 - 0.055, width / 2 - 0.07, DOOR);
  }
  tramPanel(g, x + side * 0.008, z, y0, y0 + 0.06, width - 0.05, SEAM);
}

/** podvozek kolejového vozu: rám a dvě dvojkolí (vidět pod skříní) */
function bogie(g: ColorGeo, z: number, wheelbase: number, y1: number): void {
  g.span(-1.0, 1.0, 0.14, y1, z - wheelbase / 2 - 0.3, z + wheelbase / 2 + 0.3, BOGIE);
  for (const s of [-1, 1]) g.cyl(0.30, 2.2, 8, 0, 0.30, z + s * wheelbase / 2, '#4b4d50', 'x');
}

/** jednoramenný sběrač na střeše (y0) se středem v z */
function pantograph(g: ColorGeo, kind: TramKind, lod: Lod, z0 = 0): void {
  const { roof, elbow } = TRAM_TYPES[kind].collector, y = CONTACT_HEIGHT;
  // Patka a koleno mají podle typu vozu opačnou orientaci. Smýkadlo je v ose
  // středu skříně (i ve dvojici krátkých vozů), takže drží stopu i v oblouku.
  if (!lod) g.span(-0.55, 0.55, roof, roof + 0.13, z0 - elbow - 0.52, z0 - elbow + 0.52, '#555b60');
  const knee = roof + (y - roof) * 0.48;
  g.bar([0, roof + 0.08, z0 - elbow], [0, knee, z0 + elbow], 0.10, '#414549');
  g.bar([0, knee, z0 + elbow], [0, y - 0.09, z0], 0.078, '#414549');
  if (lod) g.cyl(0.06, 1.66, 4, 0, y - 0.06, z0, '#303235', 'x', 0.06, true);
  else g.span(-0.83, 0.83, y - 0.095, y, z0 - 0.10, z0 + 0.10, '#303235');
}

// ---------- tramvaje ----------
/** `modern` je jediná obecná moderní tramvaj (#1805), `short` dvojice starších dvounápravových vozů, `kt8` obousměrná. */
export type TramKind = 'modern' | 'short' | 'kt8';
/** Modelové vypravení, ne živá poloha vozu. GTFS určuje linku a cíl, ne evidenční číslo. */
export function tramForLine(short: string, draw: number): TramKind {
  if (short === '23') return 'short';
  if (short === '9') return 'modern';
  if (draw >= 0.60) return 'short';
  if (short === '25') return 'kt8';
  return 'modern';
}

/** GTFS výřez neobsahuje trip_id: stabilní klíč tvoří linka, směr a pořadí spoje.
 * Rozložení po třetinách zabrání třem stejným losům na modelové dvanáctce. */
export function tramForTrip(short: string, dir: number, slot: number, consistDraw: number): TramKind {
  const phase = ((Number(short) || 0) * 0.61803398875 + dir * 0.5 + slot * 2 / 3) % 1;
  // Na dvanáctce a trojce nahradí moderní vůz i část spojů starší dvojice; druhý vůz tím nepřibude.
  if ((short === '12' && phase < 1 / 3) || (short === '3' && phase < 0.12)) return 'modern';
  // Tradiční soupravy ponechají původní nasazení z pevného semínka MHD.
  return tramForLine(short, consistDraw);
}

export interface TramType {
  kind: TramKind;
  collector: { roof: number; elbow: number };
  /** počet vozů soupravy, délka jednoho vozu a mezera mezi vozy (m) */
  cars: number;
  carLength: number;
  gap: number;
  /** celková délka soupravy (m) */
  length: number;
  /** poloha cedule s číslem linky na čele prvního vozu [y, z] */
  sign: readonly [number, number];
}

const ART = { L: 31, w: 2.44, nose: 1.0, sb: 0.28, c: 0.42, y: { B: 0.3, W: 1.08, T: 2.22, R: 2.64, top: 2.8 } };
const SHORT = { L: 14.2, w: 2.48, nose: 1.1, sb: 0.3, c: 0.52, y: { B: 0.62, W: 1.55, T: 2.45, R: 2.8, top: 3.0 } };

// Skříně článků od čela k zádi (bez čel), mezi nimi měchy. `outer` = krajní články od čela ke středu, prostřední
// akorát vyplní zbytek; `lens` = všechny články vyjmenované.
export const ART_PROFILE = {
  modern: { w: ART.w, sb: 0.06, c: 0.45, upper: RED, cap: RED, gap: 0.4, lens: [6.7, 7.1, 7.1, 6.7] },
  kt8: { w: ART.w, sb: 0.12, c: 0.17, upper: CREAM, cap: CREAM, gap: 0.52, outer: [9.2] },
};

/** délky skříní článků od čela */
export function tramSectionLengths(kind: Exclude<TramKind, 'short'>): number[] {
  if (kind === 'modern') return ART_PROFILE.modern.lens;
  const { outer, gap } = ART_PROFILE[kind], half = TRAM_TYPES[kind].carLength / 2;
  return [...outer, 2 * (half - 1) - 2 * outer.reduce((n, l) => n + l + gap, 0), ...outer.slice().reverse()];
}

export const TRAM_TYPES: Readonly<Record<TramKind, TramType>> = {
  modern: { kind: 'modern', collector: { roof: ART.y.top, elbow: 1.10 }, cars: 1, carLength: 30.8, gap: 0, length: 30.8, sign: [2.47, 30.8 / 2 - ART_PROFILE.modern.sb + 0.03] },
  kt8: { kind: 'kt8', collector: { roof: ART.y.top, elbow: -1.1 }, cars: 1, carLength: 30.3, gap: 0, length: 30.3, sign: [2.43, 30.3 / 2 - ART_PROFILE.kt8.sb + 0.03] },
  short: { kind: 'short', collector: { roof: SHORT.y.top, elbow: -0.94 }, cars: 2, carLength: SHORT.L, gap: 0.9, length: 2 * SHORT.L + 0.9, sign: [SHORT.y.T + 0.2, SHORT.L / 2 - SHORT.sb + 0.03] },
};

/** vůz tramvaje daného typu (u krátké jeden vůz dvojice) */
export function tramGeometry(kind: TramKind = 'modern', lod: Lod = 0): THREE.BufferGeometry {
  return kind === 'short' ? shortTram(lod) : articulatedTram(kind, lod);
}

/** Úrovně článkového vozu. I zdálky má každý druh vlastní siluetu, aby se tvar ani nátěr se vzdáleností neměnily. */
export function articulatedTramLods(kind: Exclude<TramKind, 'short'>): { lod0: THREE.BufferGeometry; lod1: THREE.BufferGeometry; far: THREE.BufferGeometry } {
  const lod1 = tramGeometry(kind, 1);
  return { lod0: tramGeometry(kind, 0), lod1, far: lod1 };
}

/** o kolik měch moderní tramvaje zasahuje do skříně článku (m) */
const BELLOWS_IN = 0.1;

/** Moderní čtyřčlánkový vůz (každý článek na vlastním podvozku) a tříčlánkový KT8. */
function articulatedTram(kind: Exclude<TramKind, 'short'>, lod: Lod): THREE.BufferGeometry {
  const g = new ColorGeo();
  const modern = kind === 'modern';
  const { w, sb, c, upper, cap, gap: J } = ART_PROFILE[kind];
  // moderní vůz má vyšší pás oken než KT8; pod 1,04 m by stěna pod sklem čela zasáhla do rukou řidiče
  const y = modern ? { ...ART.y, W: 1.04, T: 2.30 } : ART.y, L = TRAM_TYPES[kind].carLength;
  const zF = L / 2 - ART.nose, zR = -L / 2 + ART.nose;
  const noseBase = { w, c, yB: y.B, yW: y.W, yT: y.T, yR: y.R, len: ART.nose, sb, body: RED, cap, rounded: modern, twin: modern };
  const lens = tramSectionLengths(kind), last = lens.length - 1;
  const starts: number[] = [];
  lens.reduce((z1, sl) => { starts.push(z1 - sl); return z1 - sl - J; }, zF);
  const centers = starts.map((z0, i) => z0 + lens[i] / 2);
  // sběrač moderního vozu stojí na druhém článku, KT8 uprostřed
  const collector = modern ? centers[1] : 0;
  if (lod === 1) {
    shell(g, w, zR, zF, y, RED, upper);
    const doors = modern ? [zF - 1.1, centers[1] - 2, centers[2] + 2, zR + 1.1] : [zF - 1.1, 5.29, 0, -5.29, zR + 1.1];
    for (const z of doors) g.span(-w / 2 - 0.02, -w / 2 + 0.01, y.B + 0.02, y.T - 0.02, z - 0.65, z + 0.65, DOOR);
    for (const z of modern ? centers : [zF - 3.9, 0, zR + 3.9]) g.span(-1.0, 1.0, 0.02, y.B, z - 1.3, z + 1.3, DARK);
    pantograph(g, kind, lod, collector);
    nose(g, { ...noseBase, z0: zF, dir: 1, lights: null, simple: true });
    nose(g, { ...noseBase, z0: zR, dir: -1, lights: null, simple: true });
    return g.build();
  }
  lens.forEach((sl, i) => {
    const z0 = starts[i], z1 = z0 + sl, zc = centers[i];
    shell(g, w, z0, z1, y, RED, upper, 0.14, LOW_FLOOR, i ? 0 : CAB);
    tramPillars(g, w, z0, z1, Math.round(sl / (modern ? 2 : 1.6)) + 1, y.W, y.T, modern ? DARK : CREAM);
    const entry = i === 0 ? z1 - 1.1 : i === last ? z0 + 1.1 : modern ? zc + (i === 1 ? -2 : 2) : zc;
    tramDoor(g, w, entry, y.B + 0.02, y.T - 0.02, 1.3, DARK);
    if (!modern) {
      // Světlé pole nad červenou sukní; u obousměrného vozu dveře i vlevo.
      stripe(g, w + 0.004, y.W - 0.28, y.W, z0, z1, upper);
      tramDoor(g, w, entry, y.B + 0.02, y.T - 0.02, 1.3, CREAM, 1);
    }
    if (modern || i % 2 === 0) bogie(g, i === 0 ? zc + 0.6 : i === last ? zc - 0.6 : zc, 1.8, y.B + 0.1);
    if (modern) {
      // souvislý kryt výzbroje po celé střeše
      g.span(-0.95, 0.95, y.top, y.top + 0.14, z0 + 0.12, z1 - 0.12, '#55595d');
      if (i === 1) pantograph(g, kind, lod, collector);
    } else if (i === last / 2) pantograph(g, kind, lod);
    else if (i === 0 || i === last) g.span(-0.75, 0.75, y.top, y.top + 0.32, zc - 1.4, zc + 1.0, '#a9adb1'); // klimatizace
    if (i < last) {
      const inside = modern ? BELLOWS_IN : 0;
      // Měch sahá kousek dovnitř obou článků: skříň je na konci dutá a užší měch by šikmým pohledem nechal průhled.
      g.span(-1.12, 1.12, y.B + 0.05, y.R + 0.06, z0 - J - inside, z0 + inside, BELLOWS);
      if (!modern) {
        for (const f of [0.24, 0.72]) g.box(2.30, y.R-y.B, 0.055, 0, (y.R+y.B)/2, z0-J*f, '#66696b');
        bogie(g, z0-J/2, 1.5, y.B);
      }
    }
  });
  nose(g, { ...noseBase, z0: zF, dir: 1, lights: 'head', mirrors: true, floor: LOW_FLOOR });
  nose(g, { ...noseBase, z0: zR, dir: -1, lights: 'tail' });
  return g.build();
}

/** obecná krátká vysokopodlažní tramvaj 14,2 m na dvou podvozcích (jezdí ve dvojici) */
function shortTram(lod: Lod): THREE.BufferGeometry {
  const g = new ColorGeo();
  const { L, w, y } = SHORT;
  const zF = L / 2 - SHORT.nose, zR = -L / 2 + SHORT.nose;
  const noseBase = { w, rounded: true, c: SHORT.c, yB: y.B, yW: y.W, yT: y.T, yR: y.R, len: SHORT.nose, sb: SHORT.sb, body: RED, cap: CREAM };
  const doors = [zF - 0.9, 0.2, zR + 0.9];
  if (lod === 1) {
    shell(g, w, zR, zF, y, RED, CREAM, 0.2);
    for (const z of doors) g.span(-w / 2 - 0.02, -w / 2 + 0.01, 0.35, y.T - 0.02, z - 0.6, z + 0.6, DOOR);
    for (const z of [3.6, -3.6]) g.span(-1.0, 1.0, 0.02, y.B, z - 1.2, z + 1.2, DARK);
    pantograph(g, 'short', lod);
    nose(g, { ...noseBase, z0: zF, dir: 1, lights: null, simple: true });
    nose(g, { ...noseBase, z0: zR, dir: -1, lights: null, simple: true });
    return g.build();
  }
  shell(g, w, zR, zF, y, RED, CREAM, 0.3, HIGH_FLOOR, CAB);
  // zaoblené hrany střechy a krémová linka pod okny
  for (const s of [-1, 1]) g.box(0.36, 0.12, zF - zR - 0.2, s * 1.04, y.R + 0.07, (zF + zR) / 2, CREAM, 0, 0, s * -0.55);
  stripe(g, w + 0.01, y.W - 0.3, y.W, zR, zF, CREAM);
  tramPillars(g, w, zR, zF, 9, y.W, y.T, CREAM);
  for (const z of doors) tramDoor(g, w, z, 0.35, y.T - 0.02, 1.2, CREAM);
  for (const z of [3.6, -3.6]) bogie(g, z, 1.9, y.B);
  g.span(-0.9, 0.9, 0.36, y.B, -2.2, 2.2, DARK); // přístroje pod skříní
  pantograph(g, 'short', lod);
  g.span(-0.6, 0.6, y.top, y.top + 0.28, -3.6, -1.6, '#a9adb1'); // odporník
  for (const s of [-1, 1]) g.span(-0.12, 0.12, 0.5, 0.72, s * (L / 2 - 0.1), s * (L / 2 + 0.35), DARK); // spřáhla
  nose(g, { ...noseBase, z0: zF, dir: 1, lights: 'head', mirrors: true, floor: HIGH_FLOOR });
  nose(g, { ...noseBase, z0: zR, dir: -1, lights: 'tail' });
  return g.build();
}

// The historical route uses an original generic pre-war motor car and trailer, not a marked museum vehicle.
export type HistoricTramPart = 'motor' | 'trailer';
export const HISTORIC_TRAM = {
  width: 2.18,
  motorLength: 8.2,
  trailerLength: 7.3,
  gap: 0.52,
  sign: [2.56, 3.96] as const,
} as const;

/**
 * Own low-poly interpretation of a two-axle Prague tram of the 1910s: varnished body, cream window frames,
 * clerestory-like curved roof, exposed axles and a trolley pole. No vehicle numbers, logos or operator marks.
 */
export function historicTramGeometry(part: HistoricTramPart, lod: Lod = 0): THREE.BufferGeometry {
  const g = new ColorGeo();
  const length = part === 'motor' ? HISTORIC_TRAM.motorLength : HISTORIC_TRAM.trailerLength;
  const width = HISTORIC_TRAM.width;
  const front = length / 2, rear = -front;
  const body = '#79242b', cream = '#e6d2ad', wood = '#59453a', under = '#282829';
  const yBase = 0.58, yWindow = 1.72, yGlassTop = 2.42, yRoof = 2.74;
  const lod1 = lod === 1;

  g.box(width - 0.12, 0.28, length - 0.52, 0, 0.46, 0, under);
  g.span(-width / 2, width / 2, yBase, yWindow, rear + 0.16, front - 0.16, body);
  g.span(-width / 2, width / 2, yWindow, yWindow + 0.14, rear + 0.12, front - 0.12, cream);
  g.span(-width / 2, width / 2, yGlassTop, yRoof, rear + 0.18, front - 0.18, cream);

  const windowCount = lod1 ? 2 : 4;
  const windowSpan = (length - 2.15) / windowCount;
  for (const side of [-1, 1]) {
    const x = side * (width / 2 + 0.012);
    for (let i = 0; i < windowCount; i++) {
      const z = rear + 1.08 + windowSpan * (i + 0.5);
      const w = lod1 ? windowSpan * 0.68 : windowSpan * 0.72;
      tramPanel(g, x, z, yWindow + 0.07, yGlassTop - 0.05, w, GLASS);
      if (!lod1) {
        for (const dz of [-w / 2, w / 2])
          tramPanel(g, x + side * 0.009, z + dz, yWindow + 0.04, yGlassTop, 0.065, wood);
        tramPanel(g, x + side * 0.009, z, yWindow + 0.42, yWindow + 0.48, w, wood);
      }
    }
    if (!lod1) {
      // Wide vestibule doors at both ends; the steps and grab rails are visible from the pavement.
      for (const end of [-1, 1]) {
        const z = end * (front - 0.61);
        tramPanel(g, x, z, yBase + 0.08, yGlassTop - 0.02, 0.68, wood);
        tramPanel(g, x + side * 0.012, z, yBase + 0.48, yGlassTop - 0.08, 0.52, GLASS);
        g.box(0.26, 0.11, 0.74, side * 1.12, 0.39, z, under);
        g.bar([side * 1.1, 0.9, z - 0.43], [side * 1.1, 1.58, z - 0.43], 0.035, cream);
        g.bar([side * 1.1, 0.9, z + 0.43], [side * 1.1, 1.58, z + 0.43], 0.035, cream);
      }
    }
  }

  // Front and rear end panels, deep bumpers and paired lamps.
  for (const end of [-1, 1]) {
    const z = end * (front + 0.035);
    if (lod1) {
      g.box(width - 0.08, 1.8, 0.09, 0, 1.48, z, cream);
      g.box(width - 0.18, 0.14, 0.18, 0, yBase - 0.03, z + end * 0.08, under);
    } else {
      g.span(-width / 2 + 0.05, width / 2 - 0.05, yBase + 0.02, yGlassTop, z - 0.035, z + 0.035, cream);
      g.span(-0.52, 0.52, 1.82, 2.38, z + end * 0.04, z + end * 0.08, GLASS);
      g.box(width - 0.2, 0.14, 0.2, 0, yBase - 0.03, z + end * 0.08, under);
      for (const side of [-1, 1])
        g.box(0.2, 0.15, 0.07, side * 0.72, 0.88, z + end * 0.07, end > 0 ? '#f2d28d' : '#9d342f');
    }
  }

  // Two simple axles and four visible wheels; no modern bogie skirt.
  const axle = Math.max(0.55, length / 2 - 1.45);
  for (const z of [-axle, axle]) {
    if (!lod1) g.span(-width / 2 + 0.08, width / 2 - 0.08, 0.57, 0.79, z - 0.16, z + 0.16, under);
    for (const side of [-1, 1]) {
      g.cyl(0.32, 0.18, lod1 ? 4 : 12, side * 1.04, 0.38, z, '#3c3b3a', 'x');
      if (!lod1) g.cyl(0.13, 0.19, 8, side * 1.045, 0.38, z, '#82786c', 'x');
    }
  }

  // Curved transverse roof section extruded along the carriage, with subtle wooden ribs.
  if (lod1) {
    g.box(width - 0.14, 0.22, length - 0.3, 0, yRoof + 0.19, 0, '#514842');
  } else {
    const roof = new THREE.Shape();
    roof.moveTo(-width / 2, 0);
    roof.lineTo(-width / 2 + 0.1, 0.16);
    roof.lineTo(-0.65, 0.34);
    roof.lineTo(0.65, 0.34);
    roof.lineTo(width / 2 - 0.1, 0.16);
    roof.lineTo(width / 2, 0);
    roof.closePath();
    const roofGeo = new THREE.ExtrudeGeometry(roof, { depth: length - 0.15, bevelEnabled: false });
    roofGeo.deleteAttribute('uv');
    roofGeo.translate(0, yRoof, rear + 0.075);
    g.add(roofGeo, '#514842');
    for (let i = 0; i < 5; i++) {
      const z = rear + 0.8 + i * ((length - 1.6) / 4);
      g.bar([-0.9, yRoof + 0.18, z], [0.9, yRoof + 0.18, z], 0.035, wood);
    }
    // A simple roof ventilator distinguishes the trailer from the motor car.
    if (part === 'trailer') g.box(0.48, 0.22, 0.82, 0, 3.18, -0.15, '#696159');
  }

  if (part === 'motor') {
    const baseY = yRoof + 0.36;
    g.box(0.72, 0.11, 0.9, 0, baseY, -0.62, under);
    g.bar([0, baseY, -0.62], [0, 3.95, -0.02], 0.075, '#383535');
    g.bar([0, 3.95, -0.02], [0, CONTACT_HEIGHT - 0.11, 0.72], 0.06, '#383535');
    g.cyl(0.105, 0.27, lod1 ? 6 : 8, 0, CONTACT_HEIGHT - 0.06, 0.72, '#303235', 'x');
  }

  return g.build();
}

// ---------- autobus a trolejbus ----------
const BUS = { w: 2.5, y: { B: 0.32, W: 1.05, T: 2.4, R: 2.95, top: 3.05 }, nose: 0.6, sb: 0.22, c: 0.18, rear: 0.35 };

/** Lak nebo výplň na boku: jen vnější plocha, nikoli celý kvádr. */
function sidePanel(g: ColorGeo, x: number, y: number, z: number, width: number, height: number, color: string) {
  g.add(new THREE.PlaneGeometry(width, height).rotateY(Math.sign(x) * Math.PI / 2).translate(x, y, z), color);
}

/** kolo silničního vozidla na pravém i levém boku (válec osy x) a tmavý podběh za ním */
function roadAxle(g: ColorGeo, z: number, seg: number): void {
  for (const s of [-1, 1]) {
    sidePanel(g, s * 1.262, 0.65, z, 1.24, 0.7, '#151515');
    g.cyl(0.48, 0.3, seg, s * 1.12, 0.48, z, '#1b1b1b', 'x');
  }
}

/** Městský červenobílý nátěr a šedočervený standard PID pro příměstské vozy.
 * GTFS neobsahuje skutečný oběh vozu; vybíráme reprezentativní provedení, ne dopravce. */
export const BUS_COLORS = ['#da302b', '#c4c6c7'] as const;
export function busColorFor(short: string): string {
  return Number(short) >= 300 && Number(short) < 900 ? BUS_COLORS[1] : BUS_COLORS[0];
}

/** Kapacitní městské linky v herním výřezu. */
export function articulatedBus(short: string): boolean {
  return ['107', '112', '135', '136', '177', '200'].includes(short);
}

/** polohy cedule s číslem linky [y, z] u ostatních vozů MHD */
export const SIGN_POS = {
  bus: [(BUS.y.T + BUS.y.R) / 2, 6 - BUS.sb + 0.03],
  trolleybus: [(BUS.y.T + BUS.y.R) / 2, 8.9 - BUS.sb + 0.03],
  funicular: [2.45, 6.055], // před stěnou nad čelním oknem
  ferry: [2.55, 2.72],
} as const;

/** obecný nízkopodlažní autobus 12 m: troje dveře, kola v podbězích, klimatizace na střeše */
export function busGeometry(color: string, lod: Lod = 0): THREE.BufferGeometry {
  const g = new ColorGeo();
  const { w, y } = BUS;
  const zF = 6 - BUS.nose, zR = -6 + BUS.rear;
  const front = { w, c: BUS.c, yB: y.B, yW: y.W, yT: y.T, yR: y.R, len: BUS.nose, sb: BUS.sb, body: color, cap: WHITE, z0: zF, dir: 1 as const };
  const rear = { ...front, len: BUS.rear, sb: 0.05, z0: zR, dir: -1 as const };
  const axles = [3.3, -2.6];
  if (lod === 1) {
    shell(g, w, zR, zF, y, color, WHITE, 0.1);
    for (const z of axles) g.span(-1.27, 1.27, 0.0, 0.9, z - 0.45, z + 0.45, '#1b1b1b');
    nose(g, { ...front, lights: null, simple: true });
    nose(g, { ...rear, lights: null, simple: true });
    return g.build();
  }
  shell(g, w, zR, zF, y, color, WHITE, 0.1, LOW_FLOOR, CAB);
  if (color === BUS_COLORS[1]) {
    // Svislé červené segmenty PID na světlém boku mezi dveřmi.
    for (const z of [-3.1, 2.8]) {
      stripe(g, w + 0.008, y.B, y.W, z - 0.575, z + 0.575, RED);
      g.box(w + 0.008, y.R - y.T, 1.15, 0, (y.R + y.T) / 2, z, RED);
    }
  } else stripe(g, w + 0.008, y.W - 0.22, y.W, zR, zF, WHITE);
  pillars(g, w, zR, zF, 6, y.W, y.T, '#20262b');
  for (const z of color === BUS_COLORS[1] ? [4.65, 0.4] : [4.65, 0.4, -4.55]) door(g, w, z, y.B + 0.02, y.T - 0.02, 1.2);
  for (const z of axles) roadAxle(g, z, 10);
  g.span(-0.8, 0.8, y.top, y.top + 0.25, -1.5, 1.0, '#c9cdd0'); // klimatizace
  nose(g, { ...front, lights: 'head', mirrors: true, floor: LOW_FLOOR });
  nose(g, { ...rear, lights: 'tail' });
  return g.build();
}

/** obecný kloubový trolejbus 18 m: dva články s měchem, měnič na střeše, dva sběrače k trolejím (5,6 m), na baterii stažené na střeše */
export function trolleybusGeometry(lod: Lod = 0, up: boolean | null = true): THREE.BufferGeometry {
  return articulatedRoadGeometry(lod, true, up);
}

/** Pata sběračů na střeše (místní y a z vozu), vodorovný dosah ke konci a zdvih nahoře a na střeše (rad). */
export const TROLLEY_BOOM = {
  y: BUS.y.top + 0.12, z: -3.6, reach: 5.35,
  rise: Math.atan2(5.6 - BUS.y.top - 0.12, 5.35), rest: Math.atan2(0.2, 5.25),
} as const;

const boomBars = (g: ColorGeo, up: boolean) => {
  const { y, z, reach } = TROLLEY_BOOM;
  for (const x of [-0.3, 0.3]) {
    const [ey, ez] = up ? [5.6, z - reach] : [BUS.y.top + 0.32, -8.85];
    g.bar([x, y, z], [x, ey, ez], 0.06, '#222');
  }
};

/**
 * Sběrače zvlášť: vůz je u paty natáčí k troleji. Stažené mají vlastní geometrii, protože snížení drátu
 * pod mosty (`collectorGLSL`) posouvá vrcholy zvednutých; ve všech úrovních grafiky se kreslí tytéž.
 */
export function trolleyBoomGeometry(up = true): THREE.BufferGeometry {
  const g = new ColorGeo();
  boomBars(g, up);
  return g.build();
}

const boomStep = new THREE.Matrix4();
/** Délka stažené tyče vůči zvednuté. */
const BOOM_STOWED = Math.hypot(5.25, 0.2) / Math.hypot(5.35, 5.6 - BUS.y.top - 0.12);

/**
 * Pohyb zvednutých sběračů kolem paty v souřadnicích vozu. `lift` 1 je u troleje (natočené o `yaw`,
 * prodloužené o `stretch`), 0 přesně stažené sběrače vozu na baterii.
 */
export function trolleyBoomMatrix(out: THREE.Matrix4, lift: number, yaw: number, stretch: number): THREE.Matrix4 {
  const { y, z, rise, rest } = TROLLEY_BOOM, k = BOOM_STOWED + (1 - BOOM_STOWED) * lift;
  return out.makeTranslation(0, y, z)
    .multiply(boomStep.makeRotationY(yaw * lift))
    .multiply(boomStep.makeScale(1, 1, 1 + (stretch - 1) * lift))
    .multiply(boomStep.makeRotationX(-(rise - rest) * (1 - lift)))
    .multiply(boomStep.makeScale(1, k, k))
    .multiply(boomStep.makeTranslation(0, -y, -z));
}

/** `up` null = trolejbus bez sběračů (kreslí se zvlášť). */
export function articulatedRoadGeometry(lod: Lod, trolley = false, up: boolean | null = true): THREE.BufferGeometry {
  const g = new ColorGeo();
  const { w, y } = BUS;
  const body = trolley ? '#b01c2e' : BUS_COLORS[0], upper = '#e4e7e8';
  const zF = 8.9 - BUS.nose, zR = -8.9 + BUS.rear, jF = -1.7, jR = -2.3;
  const front = { w, c: BUS.c, yB: y.B, yW: y.W, yT: y.T, yR: y.R, len: BUS.nose, sb: BUS.sb, body, cap: upper, z0: zF, dir: 1 as const };
  const rear = { ...front, len: BUS.rear, sb: 0.05, z0: zR, dir: -1 as const };
  const axles = [6.2, 0.4, -6.2];
  const booms = () => { if (up !== null) boomBars(g, up); };
  if (lod === 1) {
    shell(g, w, zR, zF, y, body, upper, 0.1);
    for (const z of axles) g.span(-1.27, 1.27, 0.0, 0.9, z - 0.45, z + 0.45, '#1b1b1b');
    if (trolley) booms();
    nose(g, { ...front, lights: null, simple: true });
    nose(g, { ...rear, lights: null, simple: true });
    return g.build();
  }
  shell(g, w, jF, zF, y, body, upper, 0.1, LOW_FLOOR, CAB);
  shell(g, w, zR, jR, y, body, upper, 0.1, LOW_FLOOR);
  pillars(g, w, jF, zF, 5, y.W, y.T, '#20262b');
  pillars(g, w, zR, jR, 4, y.W, y.T, '#20262b');
  for (const z of trolley ? [7.55, 2.2, -3.4, -7.6] : [7.55, 4.65, 2.2, -3.4, -7.6]) {
    const yc = (y.B + y.T) / 2, h = y.T - y.B - 0.04;
    sidePanel(g, -w / 2 - 0.025, yc, z, 1.2, h, DOOR);
    sidePanel(g, -w / 2 - 0.035, yc, z, 0.05, h - 0.1, SEAM);
  }
  for (const z of axles) roadAxle(g, z, 8);
  g.span(-1.15, 1.15, y.B + 0.1, y.T + 0.3, jR, jF, BELLOWS); // měch
  g.span(-0.8, 0.8, y.top, y.top + 0.4, 2.2, 6.4, '#9aa3a8'); // měnič a klimatizace
  if (trolley) g.span(-0.5, 0.5, y.top, y.top + 0.18, -4.2, -3, '#5d666b'); // základna sběračů
  if (trolley) booms();
  else {
    for (const [a, b] of [[jF, zF], [zR, jR]]) stripe(g, w + 0.008, y.W - 0.22, y.W, a, b, WHITE);
    for (const z of [jR + 0.12, jF - 0.12]) g.box(2.34, y.T - y.B + 0.2, 0.075, 0, (y.B + y.T) / 2 + 0.2, z, '#606469');
  }
  nose(g, { ...front, lights: 'head', mirrors: true, floor: LOW_FLOOR });
  nose(g, { ...rear, lights: 'tail' });
  return g.build();
}

// ---------- lanovka a přívoz ----------
const FUNICULAR_WIDTH = 2.5;
const FUNICULAR_DOOR_HALF = 0.46;
const FUNICULAR_CEILING = 2.1;
const FUNICULAR_STEP = 0.78;
const FUNICULAR_ROOF_SLOPE = FUNICULAR_STEP / 3;
const FUNICULAR_ROOF_ANGLE = Math.atan(FUNICULAR_ROOF_SLOPE);
export const funicularRoof = (z: number) => 2.98 + (4.5 - z) * FUNICULAR_ROOF_SLOPE;

/** rozměry skříně, které sdílí podrobný vůz Ultra */
export const FUNICULAR = { width: FUNICULAR_WIDTH, doorHalf: FUNICULAR_DOOR_HALF, ceiling: FUNICULAR_CEILING, step: FUNICULAR_STEP, angle: FUNICULAR_ROOF_ANGLE } as const;

/** vlastní nátěr vozu: světle šedá skříň, grafitové sloupky a petrolejový pruh pod okny; čelo má nad parapetem jedno prosté okno */
export const FUNICULAR_LOOK = {
  body: '#b9c0c4', frame: '#3a4248', band: '#2f6c78',
  /** dolní hrana bočních oken a dolní a horní hrana čelního okna nad podlahou (m) */
  sill: 0.72, endLow: 1.05, endHigh: 1.9, endHalf: 0.92,
  /** boční okno: střed od středu oddílu a šířka (m) */
  pane: 0.99, paneWidth: 0.76,
} as const;

export function funicularBay(index: number): { z: number; floor: number } {
  return { z: 4.5 - index * 3, floor: 0.46 + index * FUNICULAR_STEP };
}

/** uzavřené oddíly lanovky pro déšť a sníh */
export const DRY_BAYS: readonly THREE.Matrix4[] = [0, 1, 2, 3].map((i) => {
  const { z, floor } = funicularBay(i);
  return dryBox(FUNICULAR_WIDTH / 2, floor - 0.1, floor + FUNICULAR_CEILING + 0.2, z - 1.5, z + 1.5);
});

/** Podlahy oddílů odstupňované podle průměrného sklonu trati; skříň se s podvozkem naklání jako celek. */
export function funicularGeometry(lod: Lod = 0): THREE.BufferGeometry {
  const g = new ColorGeo(), sideX = FUNICULAR_WIDTH / 2;
  const { body, frame: trim, band, sill, endLow, endHigh, endHalf } = FUNICULAR_LOOK;
  const carLength = 12 / Math.cos(FUNICULAR_ROOF_ANGLE);
  g.box(FUNICULAR_WIDTH, 0.16, carLength, 0, funicularRoof(0), 0, body, FUNICULAR_ROOF_ANGLE);
  g.box(FUNICULAR_WIDTH - 0.1, 0.42, carLength, 0, 1.12, 0, body, FUNICULAR_ROOF_ANGLE);
  if (lod === 1) {
    g.box(2.0, 0.28, 12, 0, 1.34, 0, BOGIE, FUNICULAR_ROOF_ANGLE);
    // skříň se svislými čely; okna jsou samostatné plošky na stejných místech jako u podrobnějšího vozu
    for (const [from, to, color] of [[1.83, 0.08, body], [2.83, 1.83, band]] as const) {
      const part = new THREE.BoxGeometry(FUNICULAR_WIDTH - 0.04, from - to, 12).translate(0, funicularRoof(0) - (from + to) / 2, 0), p = part.attributes.position;
      for (let k = 0; k < p.count; k++) p.setY(k, p.getY(k) - p.getZ(k) * FUNICULAR_ROOF_SLOPE);
      part.computeVertexNormals();
      g.add(part.deleteAttribute('uv'), color);
    }
    const { pane, paneWidth } = FUNICULAR_LOOK;
    for (let i = 0; i < 4; i++) {
      const { z, floor } = funicularBay(i);
      for (const side of [-1, 1]) for (const dz of [-pane, pane]) {
        const glass = new THREE.PlaneGeometry(paneWidth, FUNICULAR_CEILING - sill).rotateY(side * Math.PI / 2)
          .translate(side * (sideX - 0.005), floor + (sill + FUNICULAR_CEILING) / 2, z + dz);
        g.add(glass.deleteAttribute('uv'), GLASS);
      }
    }
    for (const end of [1, -1]) {
      const { floor } = funicularBay(end > 0 ? 0 : 3);
      const glass = new THREE.PlaneGeometry(endHalf * 2, endHigh - endLow).rotateY(end > 0 ? 0 : Math.PI)
        .translate(0, floor + (endLow + endHigh) / 2, end * 6.01);
      g.add(glass.deleteAttribute('uv'), GLASS);
    }
    return g.build();
  }
  /** kus boční stěny, vidět zvenku i zevnitř; `top` = horní hrana podle střechy */
  const wall = (side: number, from: number, to: number, y0: number, y1: number | null, color: string) => {
    for (const [x, turn] of [[side * sideX, side], [side * (sideX - 0.07), -side]]) {
      const plane = new THREE.PlaneGeometry(to - from, 1).rotateY(turn * Math.PI / 2), p = plane.attributes.position;
      for (let k = 0; k < p.count; k++) {
        const top = p.getY(k) > 0, z = p.getZ(k) + (from + to) / 2;
        p.setXYZ(k, x, top ? y1 ?? funicularRoof(z) - 0.06 : y0, z);
      }
      g.add(plane.deleteAttribute('uv'), color);
    }
  };
  for (let i = 0; i < 4; i++) {
    const { z, floor } = funicularBay(i);
    const z0 = z - 1.5, z1 = z + 1.5, ceiling = floor + FUNICULAR_CEILING;
    const deck = new THREE.PlaneGeometry(FUNICULAR_WIDTH, z1 - z0).rotateX(-Math.PI / 2).translate(0, floor, z);
    g.add(deck.deleteAttribute('uv'), trim);
    for (const edge of [z0, z1]) {
      const lip = new THREE.PlaneGeometry(FUNICULAR_WIDTH, 0.12).translate(0, floor - 0.06, edge);
      g.add(lip.deleteAttribute('uv'), trim);
    }
    for (const side of [-1, 1]) {
      const wallX = side * (sideX - 0.035);
      const skirt = new THREE.PlaneGeometry(z1 - z0, 1).rotateY(side * Math.PI / 2).translate(side * sideX, floor - 0.5, z);
      const vertices = skirt.attributes.position;
      for (let k = 0; k < vertices.count; k++) {
        if (vertices.getY(k) < floor - 0.5) {
          const sillY = 1.12 - vertices.getZ(k) * FUNICULAR_ROOF_SLOPE;
          vertices.setY(k, Math.min(floor, sillY + 0.14));
        }
      }
      g.add(skirt.deleteAttribute('uv'), body);
      // plná stěna nad okny a dveřmi až ke střeše
      wall(side, z0, z1, ceiling, null, body);
      for (const dir of [-1, 1]) {
        const door = z + dir * FUNICULAR_DOOR_HALF, edge = z + dir * 1.5, post = z + dir * (FUNICULAR_LOOK.pane + FUNICULAR_LOOK.paneWidth / 2);
        wall(side, Math.min(door, edge), Math.max(door, edge), floor, floor + sill, band);
        wall(side, Math.min(post, edge), Math.max(post, edge), floor + sill, ceiling, trim);
        g.box(0.07, ceiling - floor - sill, 0.16, wallX, (floor + sill + ceiling) / 2, door + dir * 0.08, trim);
      }
    }
    if (i < 3) {
      for (let step = 1; step <= 3; step++) {
        const height = floor + step * FUNICULAR_STEP / 4;
        const edge = z0 + (4 - step) * 0.2;
        const tread = new THREE.PlaneGeometry(FUNICULAR_WIDTH - 0.16, 0.2).rotateX(-Math.PI / 2)
          .translate(0, height, edge - 0.1);
        const riser = new THREE.PlaneGeometry(FUNICULAR_WIDTH - 0.16, FUNICULAR_STEP / 4)
          .translate(0, height - FUNICULAR_STEP / 8, edge);
        g.add(tread.deleteAttribute('uv'), trim);
        g.add(riser.deleteAttribute('uv'), trim);
      }
    }
    if (i === 0 || i === 3) {
      const end = i === 0 ? z1 : z0;
      g.box(FUNICULAR_WIDTH, endLow, 0.08, 0, floor + endLow / 2, end, band);
      for (const side of [-1, 1]) {
        g.box(sideX - endHalf, endHigh - endLow, 0.08, side * (sideX + endHalf) / 2, floor + (endLow + endHigh) / 2, end, body);
      }
      const top = funicularRoof(end) - 0.04;
      g.box(FUNICULAR_WIDTH, top - floor - endHigh, 0.08, 0, (floor + endHigh + top) / 2, end, body);
    }
  }
  return g.build();
}

export function funicularChassisGeometry(): THREE.BufferGeometry {
  const g = new ColorGeo();
  // nosník zůstává pod nejnižší hranou stupňů, nápravy jsou tam, kde je pod podlahou nejvíc místa
  g.box(1.1, 0.12, 11.6, 0, 0.05, 0, DARK);
  for (const z of [-3.3, 2.7]) g.box(2.0, 0.36, 0.9, 0, 0.3, z, BOGIE);
  return g.build();
}

export function funicularWindowGeometry(): THREE.BufferGeometry {
  const geos: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 4; i++) {
    const { z, floor } = funicularBay(i);
    const { sill, endLow, endHigh, endHalf, pane: off, paneWidth } = FUNICULAR_LOOK;
    const lower = floor + sill, header = floor + FUNICULAR_CEILING;
    for (const side of [-1, 1]) {
      const x = side * (FUNICULAR_WIDTH / 2 - 0.032);
      for (const dz of [-off, off]) {
        const pane = new THREE.PlaneGeometry(paneWidth, header - lower);
        pane.rotateY(side * Math.PI / 2).translate(x, (lower + header) / 2, z + dz);
        geos.push(pane);
      }
    }
    if (i === 0 || i === 3) {
      const end = z + (i === 0 ? 1.5 : -1.5);
      geos.push(new THREE.PlaneGeometry(endHalf * 2, endHigh - endLow).translate(0, floor + (endLow + endHigh) / 2, end));
    }
  }
  return mergeGeometries(geos, false)!;
}

/** Křídla na obou stranách mají stejný posun, obě tedy sdílejí jeden mesh. */
export function funicularDoorGeometry(leaf: -1 | 1): THREE.BufferGeometry {
  const g = new ColorGeo();
  for (const side of [-1, 1]) {
    const x = side * (FUNICULAR_WIDTH / 2 + 0.017);
    for (let i = 0; i < 4; i++) {
      const { z, floor } = funicularBay(i);
      const centre = z + leaf * FUNICULAR_DOOR_HALF / 2;
      const { sill } = FUNICULAR_LOOK;
      for (const [height, y, color] of [
        [sill, floor + sill / 2, FUNICULAR_LOOK.band],
        [FUNICULAR_CEILING - sill, floor + (FUNICULAR_CEILING + sill) / 2, '#4b626e'],
        [FUNICULAR_CEILING, floor + FUNICULAR_CEILING / 2, FUNICULAR_LOOK.frame],
      ] as const) {
        const seam = height === FUNICULAR_CEILING;
        const panel = new THREE.PlaneGeometry(seam ? 0.04 : FUNICULAR_DOOR_HALF, height)
          .rotateY(side * Math.PI / 2).translate(x + (seam ? side * 0.001 : 0), y, seam ? z + leaf * 0.02 : centre);
        g.add(panel.deleteAttribute('uv'), color);
      }
    }
  }
  return g.build();
}

/** malá osobní loď přívozu ~8,5 m: trup s ostrou přídí, paluba se stříškou, kormidelna, lavice, zábradlí */
export function ferryGeometry(lod: Lod = 0): THREE.BufferGeometry {
  const g = new ColorGeo();
  const hull = (s: number): XZ[] => [[-1.5 * s, -4], [1.5 * s, -4], [1.5 * s, 2.2], [0.95 * s, 3.6], [0, 4.2 * (0.9 + 0.1 * s)], [-0.95 * s, 3.6], [-1.5 * s, 2.2]];
  g.loft(hull(0.86), -0.45, hull(0.95), -0.15, '#1b5e7a'); // čára ponoru
  g.loft(hull(0.95), -0.15, hull(1.0), 0.5, '#f2f2ee');
  g.box(3.0, 0.1, 5.6, 0, 2.28, -0.1, '#00a1b8'); // stříška
  g.span(-0.7, 0.7, 0.5, 1.95, 2.25, 3.55, '#e4e8ea'); // kormidelna
  if (lod === 1) return g.build();
  g.prism(hull(0.93), 0.5, 0.56, '#8a6a4a'); // paluba
  g.span(-0.72, 0.72, 1.25, 1.75, 2.24, 3.56, GLASS);
  g.span(-0.78, 0.78, 1.95, 2.02, 2.2, 3.6, '#c9ccce');
  for (const s of [-1, 1]) g.span(s * 1.38, s * 1.44, 1.08, 1.12, -3.9, 2.2, '#c9ccce'); // zábradlí
  g.span(-1.44, 1.44, 1.08, 1.12, -3.95, -3.9, '#c9ccce');
  for (const [x, z] of [[-1.3, 2.4], [1.3, 2.4], [-1.3, -2.6], [1.3, -2.6]]) g.span(x - 0.04, x + 0.04, 0.56, 2.24, z - 0.04, z + 0.04, '#c9ccce');
  for (const [x, z] of [[-1.41, -0.1], [1.41, -0.1], [-1.41, -3.9], [1.41, -3.9], [0, -3.92]]) g.span(x - 0.03, x + 0.03, 0.56, 1.1, z - 0.03, z + 0.03, '#c9ccce');
  for (const z of [-2.8, -1.6, -0.4, 0.8]) g.span(-1.1, 1.1, 0.75, 0.82, z - 0.2, z + 0.2, '#6b4b2e'); // lavice
  g.span(-1.3, 1.3, 2.33, 2.4, -2.9, 2.7, '#00a1b8');
  g.cyl(0.03, 1.1, 4, 0, 2.6, -3.7, '#c9ccce'); // stožár s vlajkou
  g.span(-0.01, 0.01, 2.75, 3.1, -3.7, -3.25, '#e8e8e8');
  g.span(-0.3, 0.3, 1.0, 1.4, 2.2, 2.25, '#ff6a00'); // záchranný kruh na zádi kormidelny (zjednodušeně)
  return g.build();
}

/** patrová elektrická jednotka (obecný low-poly tvar): 3 vozy po 26,5 m */
export const TRAIN_CAR = 26.5;
export const TRAIN_GAP = 0.8;
export const TRAIN_CARS = 3;
export function trainCarGeometry(kind: 'head' | 'mid' | 'tail', lod: Lod = 0): THREE.BufferGeometry {
  const geos: THREE.BufferGeometry[] = [];
  const L = TRAIN_CAR, body = '#e9ecee', stripe = '#4996cc', glass = GLASS;
  coloredBox(geos, 2.82, 0.7, L - 0.4, 0, 0.95, 0, '#5c6268'); // spodek
  coloredBox(geos, 2.84, 0.9, L - 0.4, 0, 1.75, 0, body);
  coloredBox(geos, 2.86, 0.75, L - 1.4, 0, 2.55, 0, glass); // dolní okna
  coloredBox(geos, 2.84, 0.3, L - 0.4, 0, 3.07, 0, stripe);
  coloredBox(geos, 2.86, 0.7, L - 1.4, 0, 3.55, 0, glass); // horní okna
  coloredBox(geos, 2.7, 0.45, L - 0.4, 0, 4.12, 0, '#244e7b'); // střecha
  // Sloupky obou pater: na boku jen dvě vnější plochy, nepřekrývají modrý pás mezi patry.
  if (!lod) for (const z of [-11.9, -8.1, -5.4, -2.7, 0, 2.7, 5.4, 8.1, 11.9]) {
    for (const side of [-1, 1]) for (const [yc, height] of [[2.55, 0.75], [3.55, 0.7]]) {
      const panel = new THREE.PlaneGeometry(0.13, height).toNonIndexed();
      panel.rotateY(side * Math.PI / 2).translate(side * 1.432, yc, z);
      geos.push(paint(panel, '#314e67'));
    }
  }
  // dveře (svislé tmavší pásy)
  for (const z of [-L / 2 + 3.2, L / 2 - 3.2]) for (const x of [-1.44, 1.44]) coloredBox(geos, 0.04, 2.0, 1.4, x, 1.9, z, '#4b5358');
  for (const z of [-L / 2 + 3.5, L / 2 - 3.5]) coloredBox(geos, 2.2, 0.55, 2.6, 0, 0.45, z, '#2a2d30'); // podvozky
  const cab = (zSign: number) => {
    coloredBox(geos, 2.6, 1.4, 1.2, 0, 1.6, zSign * (L / 2 + 0.4), stripe);
    coloredBox(geos, 2.5, 0.9, 0.9, 0, 2.75, zSign * (L / 2 + 0.25), glass);
    coloredBox(geos, 2.4, 0.18, 0.1, 0, 1.15, zSign * (L / 2 + 1.0), '#ffd27a'); // světla
    coloredBox(geos, 0.08, 1.2, 1.8, 0, 4.9, zSign * (L / 2 - 6), '#333'); // sběrač
  };
  if (kind === 'head') cab(1);
  if (kind === 'tail') cab(-1);
  return mergeColored(geos);
}
