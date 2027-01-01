// Geometrie postavy z primitiv (C1a #62): archetyp (tělo × střih) na úrovni LOD0–2 nebo statické úrovni pro diváky.
// Atributy position, normal a aRig = (tělo × JOINT_STRIDE + kloub, díl palety, 0). Třetí složka aRig je rezervovaná
// (0; díly navíc z `carried.ts` v ní mají ztmavení, okraje oděvu zápornou polohu, viz `edges.ts`). Vše procedurální, žádné cizí assety.
//
//  LOD0 ≤ 800 trojúhelníků (do 12 m): tvarovaná hlava s obličejem, účes, ruce a švy oděvu,
//       nohy s koleny a botami, díly oblečení.
//  LOD1 ≤ 250 (do 60 m, zároveň geometrie stínu): hrubší hlava a trup, končetiny z kvádrů, oblečení zjednodušené.
//  LOD2 ≤ 60: kvádry, jednoúrovňové končetiny (z dálky není koleno vidět; kloub celé končetiny, `JOINT.L_ARM` …).
//  STATIC ≤ 48: diváci (C2b), kvádry bez skrytých stěn, póza se peče na CPU (`posedFigure`).
import * as THREE from 'three';
import { JOINT, JOINT_STRIDE, FOOT, SKIRT_LEG, PALETTE_SIZE, PART, LIPS, LIP_TINT, poseParams, poseVertexAngles, type Pose } from './rig';
import { ARCHETYPES, BODIES, PIVOTS, cutParts, proportions, type Archetype, type HairStyle, type Proportions } from './archetypes';
import { edgeCode, hemCode, handCode } from './edges';
import { HEAD_RINGS, HEAD_SEG, headFront } from './headShape';
export { headFront };

export const LEVEL = { LOD0: 0, LOD1: 1, LOD2: 2, STATIC: 3 } as const;
export type Level = 0 | 1 | 2 | 3;
export type Lod = 0 | 1 | 2;
/** strop trojúhelníků podle úrovně */
export const TRI_CAP: Record<Level, number> = { 0: 800, 1: 250, 2: 60, 3: 48 };
/** zvětšení obalové koule: nohy a paže v kroku vyčnívají z koule klidové pózy (C0: ~3 cm) */
export const BOUNDS_PAD = 0.1;

interface PartSpec { joint: number; part: number; /** lem sukně, vsedě přiléhá ke stehnům */ hem?: boolean }
interface AddOpts { drop?: number[]; groupParts?: Record<number, number>; /** okraj oděvu: hodnota `aRig.z` podle výšky vrcholu před `m` (`edgeCode`, `hemCode` z `edges.ts`) */ edge?: (y: number) => number; /** ztmavení barvy dílu 0–1 */ shade?: number }

const SHINS: ReadonlySet<number> = new Set([JOINT.L_SHIN, JOINT.R_SHIN]), FEET: ReadonlySet<number> = new Set([PART.SHOES, PART.SOLE]);
const LEGS: ReadonlySet<number> = new Set([JOINT.L_THIGH, JOINT.L_SHIN, JOINT.R_THIGH, JOINT.R_SHIN, JOINT.L_LEG, JOINT.R_LEG]);

/** sloučí indexované díly; každý díl dostane konstantní aRig (nebo díl podle skupiny stěn) */
class Builder {
  private pos: number[] = [];
  private nor: number[] = [];
  private rig: number[] = [];
  private idx: number[] = [];
  constructor(private body: number, /** nohy pod sukní; statická úroveň má obě v jednom kvádru, ten zůstává */ private skirt = false) {}

  add(g: THREE.BufferGeometry, s: PartSpec, m?: THREE.Matrix4, o: AddOpts = {}): void {
    const edge = o.edge && Array.from({ length: g.attributes.position.count }, (_, i) => o.edge!(g.attributes.position.getY(i)));
    if (m) g.applyMatrix4(m);
    const p = g.attributes.position, n = g.attributes.normal, index = g.index!;
    const base = this.pos.length / 3;
    const part = new Array<number>(p.count).fill(s.part);
    if (o.groupParts) g.groups.forEach((gr, gi) => {
      const gp = o.groupParts![gi];
      if (gp !== undefined) for (let k = gr.start; k < gr.start + gr.count; k++) part[index.getX(k)] = gp;
    });
    for (let i = 0; i < p.count; i++) {
      this.pos.push(p.getX(i), p.getY(i), p.getZ(i));
      this.nor.push(n.getX(i), n.getY(i), n.getZ(i));
      this.rig.push(this.body * JOINT_STRIDE + s.joint + (s.hem || this.skirt && LEGS.has(s.joint) ? SKIRT_LEG : 0) + (FEET.has(part[i]) && SHINS.has(s.joint) ? FOOT : 0), part[i], edge ? edge[i] : o.shade ?? 0);
    }
    if (o.drop && g.groups.length) {
      g.groups.forEach((gr, gi) => {
        if (o.drop!.includes(gi)) return;
        for (let k = gr.start; k < gr.start + gr.count; k++) this.idx.push(base + index.getX(k));
      });
    } else for (let k = 0; k < index.count; k++) this.idx.push(base + index.getX(k));
    g.dispose();
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('aRig', new THREE.Float32BufferAttribute(this.rig, 3));
    g.setIndex(this.idx);
    g.computeBoundingBox();
    g.computeBoundingSphere();
    g.boundingSphere!.radius += BOUNDS_PAD;
    return g;
  }
}

/** prstenec trubice: výška, poloviční šířka (x), poloviční hloubka (z), posun středu v z */
export type Ring = [y: number, rx: number, rz: number, z?: number];

/**
 * Trubice z eliptických prstenců (trup, sukně, kabát) s hladkými normálami; volitelně víčko dole (vějíř do středu
 * s plochou normálou). Trojúhelníky: 2 × seg × (prstence − 1) + seg za víčko.
 */
export function tube(input: Ring[], seg: number, bottomCap = false): THREE.BufferGeometry {
  // prstence zdola nahoru (jinak by se otočilo vinutí a normály mířily dovnitř)
  const rings = [...input].sort((a, b) => a[0] - b[0]);
  // prstenec s nulovým poloměrem je jediný vrchol: hrot brady, temene nebo ramene bez zdvojených trojúhelníků
  const pos: number[] = [], idx: number[] = [], start: number[] = [], size: number[] = [];
  for (const [y, rx, rz, z = 0] of rings) {
    start.push(pos.length / 3);
    size.push(rx === 0 && rz === 0 ? 1 : seg);
    for (let k = 0; k < size[size.length - 1]; k++) {
      const a = (k / seg) * Math.PI * 2;
      pos.push(rx * Math.sin(a), y, z + rz * Math.cos(a));
    }
  }
  for (let r = 0; r + 1 < rings.length; r++) {
    for (let k = 0; k < seg; k++) {
      const a = start[r] + k % size[r], b = start[r] + (k + 1) % size[r], c = start[r + 1] + k % size[r + 1], d = start[r + 1] + (k + 1) % size[r + 1];
      if (a !== b) idx.push(a, b, c);
      if (c !== d) idx.push(b, d, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  if (bottomCap) {
    // víčko: vlastní vrcholy s normálou dolů
    const [y, rx, rz, z = 0] = rings[0];
    const p = [...pos], n = [...(g.attributes.normal.array as Float32Array)];
    const c0 = p.length / 3;
    p.push(0, y, z); n.push(0, -1, 0);
    for (let k = 0; k < seg; k++) {
      const a = (k / seg) * Math.PI * 2;
      p.push(rx * Math.sin(a), y, z + rz * Math.cos(a)); n.push(0, -1, 0);
    }
    for (let k = 0; k < seg; k++) idx.push(c0, c0 + 1 + ((k + 1) % seg), c0 + 1 + k);
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
    g.setIndex(idx);
  }
  return g;
}

/** ruka od zápěstí (počátek) dolů: plochá dlaň, klouby a ke špičkám zúžené, lehce pokrčené prsty (jen Ultra) */
const softHand = (len: number, r: number, seg: number): THREE.BufferGeometry => tube([
  [-len, r * 0.2, r * 0.46, r * 0.3], [-len * 0.72, r * 0.36, r * 0.78, r * 0.16], [-len * 0.42, r * 0.46, r * 0.88, r * 0.04], [r * 0.12, r * 0.52, r * 0.64],
], seg, true);

type Slab = [y: number, rx: number, rz: number, z?: number, /** o kolik je zadní hrana níž */ back?: number];
/** kvádr s jinou dolní a horní podstavou (hlava a ramena v dálce); skupiny stěn má jako BoxGeometry */
function slab(low: Slab, high: Slab): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(2, 2, 2).toNonIndexed(), pos = g.attributes.position, groups = new THREE.BoxGeometry(2, 2, 2).groups;
  for (let i = 0; i < pos.count; i++) {
    const [y, rx, rz, z = 0, back = 0] = pos.getY(i) < 0 ? low : high;
    pos.setXYZ(i, pos.getX(i) * rx, pos.getZ(i) < 0 ? y - back : y, pos.getZ(i) * rz + z);
  }
  g.computeVertexNormals();
  g.clearGroups();
  for (const o of groups) g.addGroup(o.start, o.count);
  g.setIndex(Array.from({ length: pos.count }, (_, i) => i));
  return g;
}

/** paže v dálce: tři stěny dokola, hranou ven od těla; při chůzi je tak vidět i z vnitřní strany (6 trojúhelníků jako kvádr bez ní) */
function wedge(r: number, len: number, side: number): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(r * 4 / 3, r * 4 / 3, len, 3, 1, true, side * Math.PI / 2).translate(-side * r / 3, -len / 2, 0).toNonIndexed();
  g.computeVertexNormals();
  g.setIndex(Array.from({ length: g.attributes.position.count }, (_, i) => i));
  return g;
}

const _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _s = new THREE.Vector3();
/** matice: posun, otočení (Euler XYZ) a měřítko */
function at(x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1): THREE.Matrix4 {
  return new THREE.Matrix4().compose(_v.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), _s.set(sx, sy, sz));
}
/** skupiny BoxGeometry: +x, −x, +y, −y, +z, −z */
const G = { PX: 0, NX: 1, PY: 2, NY: 3, PZ: 4, NZ: 5 } as const;
/** sníží přední horní hranu kvádru o `drop` a nakloní normálu horní stěny */
function slopeTop(g: THREE.BoxGeometry, drop: number): void {
  const p = g.attributes.position, n = g.attributes.normal, depth = g.parameters.depth, l = Math.hypot(drop, depth);
  for (let i = 0; i < p.count; i++) {
    if (n.getY(i) > 0.5) n.setXYZ(i, 0, depth / l, drop / l);
    if (p.getY(i) > 0 && p.getZ(i) > 0) p.setY(i, p.getY(i) - drop);
  }
}
/** válec s osou y, jehož horní podstava je v počátku (končetina visí dolů) */
function limbCyl(r0: number, r1: number, len: number, seg: number): THREE.BufferGeometry {
  return new THREE.CylinderGeometry(r0, r1, len, seg, 1, true).translate(0, -len / 2, 0);
}
/**
 * válec končetiny s víčky (skupiny CylinderGeometry: 0 plášť, 1 horní, 2 dolní víčko; nepotřebné se zahodí přes
 * `drop`): víčko u kloubu zakryje otevřený konec článku, když se koleno nebo loket ohne (sezení, tleskání)
 */
function limbCylCapped(r0: number, r1: number, len: number, seg: number): THREE.BufferGeometry {
  return new THREE.CylinderGeometry(r0, r1, len, seg, 1, false).translate(0, -len / 2, 0);
}
/** skupiny CylinderGeometry */
const CYL = { TOP: 1, BOTTOM: 2 } as const;
/** kvádr, jehož horní stěna je v počátku */
function limbBox(w: number, len: number, d: number): THREE.BufferGeometry {
  return new THREE.BoxGeometry(w, len, d).translate(0, -len / 2, 0);
}

/** Plochý čtyřúhelníkový díl s normálami ven (+z); body tvoří obvod proti směru hodinových ručiček. */
function patch(points: readonly [number, number, number][]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(points.flat(), 3));
  const indices: number[] = [];
  for (let i = 1; i + 1 < points.length; i++) indices.push(0, i, i + 1);
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

/** plocha přiložená na obličej; posun v metrech brání z-fightingu */
function facePatch(points: readonly (readonly [number, number])[], p: Proportions, offset = 0.0025): THREE.BufferGeometry {
  return patch(points.map(([x, y]) => [x, y, headFront(p, x, y) + offset] as [number, number, number]));
}

/** nos: klín od kořene mezi očima ke špičce, se dvěma boky a spodkem (3 trojúhelníky s ostrými hranami) */
function addNose(b: Builder, p: Proportions, s: PartSpec): void {
  const hr = p.headR, at3 = (x: number, y: number, out = 0): [number, number, number] => [x * hr, p.headY + y * hr, headFront(p, x * hr, p.headY + y * hr) + out * hr];
  const root = at3(0, 0.1, 0.02), tip = at3(0, -0.2, 0.11), left = at3(-0.12, -0.27), right = at3(0.12, -0.27);
  for (const face of [[root, left, tip], [root, tip, right], [left, right, tip]]) {
    const g = patch(face), n = g.attributes.normal, v = new THREE.Vector3();
    // bok nosu míří do strany a z profilu by svítil jako ploška: stínuje se napůl jako tvář pod ním
    if (face[0] === root) for (let i = 0; i < n.count; i++) { v.fromBufferAttribute(n, i); v.z += 1.2; v.normalize(); n.setXYZ(i, v.x, v.y, v.z); }
    b.add(g, s);
  }
}

/** prstenec trupu ve výšce `y` mezi boky a rameny */
export function torsoRing(p: Proportions, y: number): Required<Ring> {
  const r: Ring[] = [
    [p.hipY, p.hipW, p.hipD, -p.hipD * 0.06],
    [p.beltY, p.waistW, p.waistD, p.bellyZ * 0.6],
    [p.waistY, p.waistW, p.waistD, p.bellyZ],
    [p.chestY, p.chestW, p.chestD, p.chestZ],
    [p.shoulderY - p.height * 0.022, p.shoulderX, p.chestD * 0.82, 0],
  ];
  let a = r[0], b = r[r.length - 1];
  for (let i = 0; i + 1 < r.length; i++) if (y <= r[i + 1][0]) { a = r[i]; b = r[i + 1]; break; }
  const t = Math.max(0, Math.min(1, (y - a[0]) / (b[0] - a[0] || 1)));
  return [y, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, (a[3] ?? 0) + ((b[3] ?? 0) - (a[3] ?? 0)) * t];
}

/** Povrch hrudníku a pasu, dopočítaný ze stejných eliptických prstenců jako tělo. */
function torsoFrontZ(p: Proportions, x: number, y: number): number {
  const [, rx, rz, cz] = torsoRing(p, y);
  return cz + rz * Math.sqrt(Math.max(0.12, 1 - (x / rx) ** 2)) + 0.003;
}

/** Plochý panel oděvu, jehož vrcholy leží na povrchu trupu, nikoli ve vzduchu. */
function torsoPatch(p: Proportions, x0: number, x1: number, y0: number, y1: number, offset = 0.0015): THREE.BufferGeometry {
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([
    x0, y0, torsoFrontZ(p, x0, y0) + offset, x1, y0, torsoFrontZ(p, x1, y0) + offset,
    x1, y1, torsoFrontZ(p, x1, y1) + offset, x0, y1, torsoFrontZ(p, x0, y1) + offset,
    cx, cy, torsoFrontZ(p, cx, cy) + offset,
  ], 3));
  g.setIndex([0, 1, 4, 1, 2, 4, 2, 3, 4, 3, 0, 4]);
  g.computeVertexNormals();
  return g;
}

/** pruh kožichu kolem trupu s rozcuchaným spodním okrajem */
function shag(p: Proportions, top: number, low: number, wide: number, seg: number): THREE.BufferGeometry {
  const ring = (y: number, k: number): Ring => { const [, rx, rz, z] = torsoRing(p, Math.max(p.hipY, y)); return [y, rx * k, rz * k, z]; };
  const g = tube([ring(top, 1.03), ring(low, wide)], seg), pos = g.getAttribute('position');
  for (let i = 0; i < seg; i++) pos.setY(i, low + (i % 2 ? 0.035 : -0.02) * p.height);
  return g;
}

/** zaoblená čepice s ohrnutým lemem, u seniorů klobouk s úzkou krempou; spodní okraj je nad obočím */
function addRoundCap(b: Builder, hr: number, headY: number, hz: number, hat: boolean, seg: number, part: PartSpec): void {
  const dome = new THREE.SphereGeometry(hr * 1.08, seg, 3, 0, Math.PI * 2, 0, Math.PI / 2);
  b.add(dome, part, at(0, headY + hr * 0.46, hz - hr * 0.04, -0.08, 0, 0, 0.94, hat ? 0.72 : 0.84, 1.04));
  if (hat) b.add(new THREE.CylinderGeometry(hr * 1.2, hr * 1.4, hr * 0.12, seg, 1), part, at(0, headY + hr * 0.47, hz, -0.08));
  else b.add(new THREE.CylinderGeometry(hr * 1.06, hr * 1.12, hr * 0.3, seg, 1, true), part, at(0, headY + hr * 0.5, hz - hr * 0.03, -0.08, 0, 0, 0.95, 1, 1.04));
}

/** ztmavení klopy kapsy proti látce (lineárně) */
export const POCKET_SHADE = 0.18;

/** dlaně: barva kůže, v mrazu rukavic (zlomek dílu jako u `LIPS`, shader je pozná podle celé části) */
export const HANDS = PART.SKIN + 0.25;

/**
 * Geometrie archetypu na úrovni `level`. Počátek na zemi, obličej +z, levá strana +x. Výška = výchozí výška těla.
 * `hair` přepíše účes těla (vzhled hráče, C3b); výchozí je účes z `BODIES`.
 * `round` = jen Ultra: tvarovaná ruka místo kvádru a zaoblená čepice nad očima v tlumené barvě (PART.SPARE), vedle podrobných postav by hranatá rušila.
 * `shaped` = tvar pro nízkou až vysokou (#1778): dlaň s palcem, boty se zaoblenou špičkou, užší pas a silnější stehna.
 * Trojúhelníků má stejně jako bez něj (uši tu mají jen vnější polovinu); s `round` se nepoužije, Ultra zůstává.
 * `trimmed` = s `shaped` okraje oděvu barvou a klopa kapsy jako stín látky; hráč je nemá, jeho síť `aRig` zahazuje.
 */
export function buildFigure(archIndex: number, level: Level, hairStyle?: HairStyle, round = false, shaped = false, trimmed = true): THREE.BufferGeometry {
  const arch: Archetype = ARCHETYPES[archIndex];
  const body = BODIES[arch.body], c = cutParts(arch.cut), brim = !!body.hat && !c.noHat;
  const hairOf = hairStyle ?? body.hair;
  const p = proportions(body);
  const b = new Builder(arch.body, !!c.skirt && level < 3);
  const rigid = (part: number): PartSpec => ({ joint: JOINT.NONE, part });
  const H = p.height;
  const thighPart = c.skirt ? PART.SHIN : PART.BOTTOM;
  const saint = c.tall === 'mitre', devil = c.tall === 'horns', trim = round ? PART.ACCENT : PART.SPARE;
  // kožich čerta: trup v jeho barvě, zblízka navíc rozcuchané pruhy
  const fur = devil ? PART.DETAIL : PART.TOP;
  const lowerLen = p.kneeY - p.ankleY;
  const thighLen = p.hipY - p.kneeY;
  const soft = shaped && !round;
  // samotné kalhoty a svršek: užší pas a širší hrudník místo sudu, pánev navazuje na stehna
  const slim = soft && !c.jacket && !c.coat && !c.skirt;
  const waistW = slim ? Math.min(p.waistW * 0.92, p.chestW * 0.94) : p.waistW, chestW = p.chestW * (slim ? 1.03 : 1);
  const trousers = soft && !c.skirt && !c.coat && !saint;
  // okraje oděvu barvou (#1778): sítě nízké až vysoké; `from` je spodní hrana dílu, `width` šířka pruhu. Poloha v pruhu je
  // na výšce lineární, takže lemy drží i na LOD1 bez dalších prstenců a výměna LOD (i podle pořadí zblízka) s nimi nehne.
  // Límec, manžety a klopy kapes LOD1 nemá jak nést: límec a kapsy nejsou v síti a ruka splývá s rukávem v jeden kvádr,
  // takže místo manžety má jeho konec barvu dlaně (`handCode`).
  const edged = soft && level <= 1 && trimmed;
  const band = (code: (inside: number) => number, from: number, width: number): AddOpts['edge'] => (edged ? (y) => code(width - (y - from)) : undefined);

  // končetiny ------------------------------------------------------------------------------------------------
  for (const side of [1, -1] as const) {
    const L = side === 1;
    const UA = L ? JOINT.L_UPPER_ARM : JOINT.R_UPPER_ARM, FA = L ? JOINT.L_FOREARM : JOINT.R_FOREARM;
    const TH = L ? JOINT.L_THIGH : JOINT.R_THIGH, SH = L ? JOINT.L_SHIN : JOINT.R_SHIN;
    const ARM = L ? JOINT.L_ARM : JOINT.R_ARM, LEG = L ? JOINT.L_LEG : JOINT.R_LEG;
    const tilt = side * p.armTilt;
    const inner = L ? G.NX : G.PX;
    // paže v místní soustavě visí z ramene dolů, pak odtažení (rotace kolem z) a posun do ramene
    const arm = (m: THREE.Matrix4) => at(side * p.shoulderX, p.shoulderY, 0, 0, 0, tilt).multiply(m);
    const ua = p.upperArm, fa = p.forearm, r = p.armR;
    const legAt = (m: THREE.Matrix4) => at(side * p.hipX, p.hipY, 0).multiply(m);
    const kneeLocal = -thighLen;
    if (saint && level === 0) {
      // roucho ke kotníkům: dvě široké půlky na holeních, vestoje splynou v jednu, při chůzi se vlní a vsedě visí od kolen
      const low = p.ankleY * 0.75, high = p.kneeY + p.legR, x = p.hipW * 0.3, cloth = (y: number): Ring => { const t = (high - y) / (high - low); return [y, p.hipW * (0.74 + 0.3 * t), p.hipD * (1.05 + 0.5 * t)]; };
      const hem = low + H * 0.03;
      b.add(tube([cloth(high), cloth(hem)], 7), { joint: SH, part: PART.BOTTOM }, at(side * x, 0, 0));
      b.add(tube([cloth(hem), cloth(low)], 7), { joint: SH, part: trim }, at(side * x, 0, 0));
    }
    if (level === 0) {
      // oblé rameno přechází v paži jedním pláštěm, bez nasazené koule
      b.add(shoulder(r, ua * 0.5, side, round, soft), { joint: UA, part: PART.TOP }, arm(at(0, 0, 0)));
      b.add(limbCyl(r, r * 0.9, ua * 0.5 + r * 0.5, 6), { joint: UA, part: PART.SLEEVE }, arm(at(0, -ua * 0.5, 0)));
      b.add(limbCylCapped(r * 0.9, r * 0.6, fa + r * 0.4, 6), { joint: FA, part: PART.SLEEVE }, arm(at(0, -ua + r * 0.4, 0)), { drop: [CYL.BOTTOM], edge: band(edgeCode, -(fa + r * 0.4), 0.035) });
      const hand = { joint: FA, part: HANDS }, len = p.handLen;
      if (round) {
        b.add(softHand(len, r, 7), hand, arm(at(0, -ua - fa, 0)));
        b.add(tube([[-len * 0.44, r * 0.14, r * 0.16, r * 0.3], [-len * 0.2, r * 0.24, r * 0.26, r * 0.18], [len * 0.06, r * 0.26, r * 0.3]], 5, true), hand, arm(at(-side * r * 0.2, -ua - fa - len * 0.1, r * 0.62, -0.3)));
      } else if (soft) {
        // Plochá dlaň (obdélníkový průřez) se špičkou stočenou dovnitř a odstávající palec: 12 + 6 trojúhelníků.
        const palm = tube([[-len, 0, 0], [-len * 0.84, 0.9, 0.9], [0, 0.72, 0.72]], 4).rotateY(Math.PI / 4).scale(r * 0.58, 1, r * 1.2);
        const vertices = palm.attributes.position;
        vertices.setXYZ(0, -side * r * 0.4, vertices.getY(0), r * 0.1);
        for (let i = 1; i <= 4; i++) vertices.setX(i, vertices.getX(i) - side * r * 0.12);
        palm.computeVertexNormals();
        b.add(palm, hand, arm(at(0, -ua - fa, 0)));
        b.add(tube([[-len * 0.52, 0, 0, r * 1.2], [-len * 0.34, r * 0.36, r * 0.38, r * 0.98], [0, 0, 0, r * 0.35]], 3),
          hand, arm(at(-side * r * 0.2, -ua - fa, 0)));
      } else {
        // Zápěstí, širší klouby a pokrčené konečky. Palec vyrůstá zevnitř dlaně.
        // 12 + 6 trojúhelníků místo dvou kvádrů po deseti, dva zbývají na víčko oka.
        const palm = tube([[-len, 0, 0, r * 0.27], [-len * 0.88, r * 0.43, r * 0.8, r * 0.14], [0, r * 0.64, r * 0.68]], 4);
        // Konečky se stáčejí dovnitř o polovinu tloušťky dlaně jako v clapYaw.
        const vertices = palm.attributes.position;
        vertices.setX(0, -side * r * 0.45);
        for (let i = 1; i <= 4; i++) vertices.setX(i, vertices.getX(i) - side * r * 0.19);
        palm.computeVertexNormals();
        b.add(palm, hand, arm(at(0, -ua - fa, 0)));
        b.add(tube([[-len * 0.59, 0, 0, r * 0.97], [-len * 0.34, r * 0.38, r * 0.4, r * 0.88], [0, 0, 0, r * 0.38]], 3),
          hand, arm(at(-side * r * 0.16, -ua - fa, 0)));
      }
      b.add(limbCylCapped(p.legR, p.legR * 0.74, thighLen + p.legR * 0.5, 6), { joint: TH, part: thighPart }, legAt(at(0, p.legR * 0.2, 0)), { drop: [CYL.TOP] });
      // holeň s lýtkem
      b.add(limbCylCapped(p.legR * 0.76, p.legR * 0.5, lowerLen + p.legR * 0.3, 6), { joint: SH, part: PART.SHIN }, legAt(at(0, kneeLocal + p.legR * 0.3, 0)), { drop: [CYL.BOTTOM], edge: c.skirt ? undefined : band(hemCode, -(lowerLen + p.legR * 0.3), p.ankleY * 0.25 + 0.035) });
      if (soft) {
        const boot = roundShoe(p.footW, p.ankleY * 1.25, p.footLen, H * 0.012);
        b.add(boot.upper, { joint: SH, part: PART.SHOES }, at(side * p.hipX, 0, 0));
        b.add(boot.sole, { joint: SH, part: PART.SOLE }, at(side * p.hipX, 0, 0));
      } else {
        b.add(shoe(p.footW, p.ankleY * 1.25, p.footLen), { joint: SH, part: PART.SHOES }, at(side * p.hipX, 0, 0), { drop: [G.NY] });
        b.add(new THREE.BoxGeometry(p.footW * 1.08, H * 0.012, p.footLen * 1.04).translate(0, H * 0.006, p.footLen * 0.27),
          { joint: SH, part: PART.SOLE }, at(side * p.hipX, 0, 0));
      }
    } else if (level === 1) {
      b.add(limbBox(r * 2.1, ua, r * 2.1), { joint: UA, part: PART.TOP }, arm(at(0, r * 0.4, 0)), { drop: [G.PY] });
      if (round) {
        b.add(limbCylCapped(r * 0.95, r * 0.72, fa + r * 0.3, 5), { joint: FA, part: PART.SLEEVE }, arm(at(0, -ua + r * 0.3, 0)));
        b.add(softHand(p.handLen, r, 5), { joint: FA, part: HANDS }, arm(at(0, -ua - fa, 0)));
      } else {
        // ruka splývá s rukávem v jeden kvádr; konec předloktí má barvu dlaně nebo rukavic jako LOD0 (#1778)
        const reach = fa + p.handLen * 0.9 + r * 0.3;
        b.add(limbBox(r * 1.7, reach, r * 1.7), { joint: FA, part: PART.SLEEVE }, arm(at(0, -ua + r * 0.3, 0)), { drop: [G.PY], edge: band(handCode, -reach, p.handLen * 0.9) });
      }
      const thigh = limbBox(p.legR * 1.9, thighLen + p.legR * 0.3, p.legR * 1.9);
      if (soft) {
        // stehno se ke koleni zužuje na šířku holeně, bez ostrého schodu
        const pos = thigh.attributes.position;
        for (let i = 0; i < pos.count; i++) if (pos.getY(i) < -thighLen * 0.5) pos.setXYZ(i, pos.getX(i) * 1.35 / 1.9, pos.getY(i), pos.getZ(i) * 1.4 / 1.9);
        thigh.computeVertexNormals();
      }
      b.add(thigh, { joint: TH, part: thighPart }, legAt(at(0, p.legR * 0.2, 0)), { drop: [G.PY] });
      // horní stěna holeně zůstává: při sezení by jinak bylo do holeně vidět shora
      // Mikuláš má místo holeně půlku roucha ke kotníkům
      if (saint) b.add(limbCylCapped(p.hipW * 1.05, p.hipW * 1.42, lowerLen + p.legR + p.ankleY * 0.25, 4).rotateY(Math.PI / 4), { joint: SH, part: PART.BOTTOM }, at(side * p.hipW * 0.3, p.kneeY + p.legR, 0), { drop: [CYL.BOTTOM] });
      else b.add(limbBox(p.legR * 1.35, lowerLen + p.legR * 0.2, p.legR * 1.4), { joint: SH, part: PART.SHIN }, legAt(at(0, kneeLocal + p.legR * 0.2, 0)), { drop: [G.NY], edge: c.skirt ? undefined : band(hemCode, -(lowerLen + p.legR * 0.2), p.ankleY * 0.25 + 0.035) });
      b.add(shoe(p.footW, p.ankleY * 1.25, p.footLen), { joint: SH, part: PART.SHOES }, at(side * p.hipX, 0, 0));
    } else if (level === 2) {
      // jednoúrovňové končetiny bez víček
      const armLen = ua + fa + p.handLen * 0.6;
      b.add(wedge(r, armLen, side), { joint: ARM, part: PART.SLEEVE }, arm(at(0, r * 0.3, 0)));
      b.add(limbBox(p.legR * (saint ? 2.8 : 1.8), p.hipY, p.legR * (saint ? 3 : 1.8)), { joint: LEG, part: thighPart }, legAt(at(0, 0, p.footLen * 0.05)), { drop: [G.PY, G.NY] });
    } else {
      // statická úroveň: paže bez víček i vnitřní stěny
      const armLen = ua + fa + p.handLen * 0.6;
      b.add(limbBox(r * 2, armLen, r * 2), { joint: ARM, part: PART.SLEEVE }, arm(at(0, r * 0.3, 0)), { drop: [G.PY, G.NY, inner] });
    }
  }
  if (level === 3) {
    // statická úroveň: obě nohy jedním kvádrem (celá levá noha, pro sezení se ohne celý)
    b.add(limbBox(p.hipX * 2 + p.legR * 1.9, p.hipY, p.legR * 1.9), { joint: JOINT.L_LEG, part: thighPart }, at(0, p.hipY, p.footLen * 0.05), { drop: [G.PY, G.NY] });
  }

  // trup ---------------------------------------------------------------------------------------------------------
  const neckBase = p.shoulderY + H * 0.022;
  if (level === 0) {
    b.add(tube([
      [p.crotchY, p.hipW * (trousers ? 0.7 : 0.5), p.hipD * (trousers ? 0.85 : 0.55), -p.hipD * 0.05],
      [p.hipY, p.hipW, p.hipD, -p.hipD * 0.06],
      [p.beltY, waistW, p.waistD, p.bellyZ * 0.6],
    ], 8, true), rigid(PART.BOTTOM));
    b.add(tube([
      [p.beltY, waistW, p.waistD, p.bellyZ * 0.6],
      [p.waistY, waistW, p.waistD * 1.02, p.bellyZ],
      [p.chestY, chestW, p.chestD, p.chestZ],
      [p.shoulderY - H * 0.022, p.shoulderX, p.chestD * 0.82, 0],
      // sklon ramen nesmí být mělčí než krk, jinak by jeho spodní okraj prosvítal (u dětí a seniorů)
      [p.shoulderY + H * 0.008, p.shoulderX * 0.64, Math.max(p.chestD * 0.56, p.neckR * 1.3), p.headZ * 0.5],
      [neckBase + H * 0.004, p.neckR * 1.3, p.neckR * 1.25, p.headZ * 0.5], // kolem krku, který je o kus vpředu
    ], 8), rigid(fur));
    b.add(new THREE.CylinderGeometry(p.neckR, p.neckR * 1.1, p.chinY + p.headR * 0.35 - neckBase + H * 0.01, 8, 1, true), rigid(PART.SKIN), at(0, (p.chinY + p.headR * 0.35 + neckBase - H * 0.01) / 2, p.headZ * 0.5));
  } else if (level === 1) {
    b.add(tube([
      [p.crotchY, p.hipW * (trousers ? 0.7 : 0.55), p.hipD * (trousers ? 0.85 : 0.6)],
      [p.hipY, p.hipW, p.hipD, -p.hipD * 0.06],
      [p.beltY, waistW, p.waistD, p.bellyZ * 0.6],
    ], 6, true), rigid(PART.BOTTOM));
    b.add(tube([
      [p.beltY, waistW, p.waistD, p.bellyZ * 0.6],
      [p.chestY, Math.max(chestW, waistW), p.chestD, p.chestZ + p.bellyZ * 0.5],
      [p.shoulderY - H * 0.012, p.shoulderX + p.armR * 0.4, p.chestD * 0.8, 0],
      [neckBase, p.neckR * 1.5, p.neckR * 1.3, 0],
    ], 6), rigid(fur));
    b.add(new THREE.CylinderGeometry(p.neckR, p.neckR * 1.1, p.chinY + p.headR * 0.3 - neckBase + H * 0.01, 5, 1, true), rigid(PART.SKIN), at(0, (p.chinY + p.headR * 0.3 + neckBase - H * 0.01) / 2, p.headZ * 0.5));
  } else {
    const top = neckBase, w = p.shoulderX * 1.9, d = Math.max(p.chestD, p.waistD) * 2;
    // sukně a kabát: spodní kvádr až ke kolenům; jinak pánev v barvě kalhot (LOD2) nebo vše v barvě trupu (statická)
    const long = c.skirt || c.coat;
    const lowY = long ? p.kneeY + H * 0.03 : p.crotchY;
    const lowPart = c.coat ? PART.TOP : PART.BOTTOM;
    const midY = p.beltY;
    b.add(new THREE.BoxGeometry(w * 0.92, midY - lowY, d * 0.95), rigid(lowPart), at(0, (midY + lowY) / 2, 0), { drop: [G.PY, G.NY] });
    if (level === 2) b.add(slab([midY, w / 2, d / 2], [top, w * 0.43, d * 0.42]), rigid(fur), undefined, { drop: [G.NY] });
    else b.add(new THREE.BoxGeometry(w, top - midY, d), rigid(fur), at(0, (top + midY) / 2, 0), { drop: [G.NY] });
  }

  // hlava a účes ---------------------------------------------------------------------------------------------------
  const hz = p.headZ, hr = p.headR;
  // čepice a šála mají každá svou barvu; v Ultra jsou díly prohozené, aby ACCENT zůstal volný pro tlumenou šálu
  const knit = round ? PART.SPARE : PART.ACCENT, wrap = round ? PART.ACCENT : PART.SPARE, hairOrCap = c.cap ? knit : PART.HAIR;
  // Jednoduchá čepice schová drdol stejně jako klobouk. Ultra má vlastní nízké usazení.
  const knitCap = c.cap && !round && !brim && !c.tall;
  const underHat = c.cap && (brim || !round && !c.tall);
  const high = c.tall === 'witch' || c.tall === 'mitre', roundCap = round && c.cap && !high && level <= 1;
  if (c.tall === 'horns' && level <= 1) {
    for (const s of [1, -1]) b.add(new THREE.ConeGeometry(hr * 0.2, hr * 1.1, level === 0 ? 6 : 3, 1, true), rigid(wrap), at(s * hr * 0.55, p.headY + hr * 1.35, hz + hr * 0.25, 0.1, 0, -s * 0.28));
  } else if (c.tall === 'halo' && level <= 1) {
    // zblízka prstenec, dál jen dva proužky zepředu a zezadu
    const y = p.headY + hr * 1.65;
    if (level === 0) b.add(new THREE.TorusGeometry(hr * 0.85, hr * 0.07, 3, 9).rotateX(Math.PI / 2), rigid(knit), at(0, y, hz, -0.14));
    else for (const turn of [0, Math.PI]) b.add(new THREE.PlaneGeometry(hr * 1.8, hr * 0.16), rigid(knit), at(0, y, hz, 0, turn, 0));
  } else if (c.tall && level <= 1) {
    // špičatý klobouk s krempou nebo zploštělá mitra
    const near = level === 0, seg = near ? 12 : 6, y = p.headY + hr * 0.5, witch = c.tall === 'witch', tilt = -0.1;
    if (witch) b.add(near ? new THREE.CylinderGeometry(hr * 1.9, hr * 2, hr * 0.08, seg, 1) : new THREE.ConeGeometry(hr * 2, hr * 0.3, seg, 1, true), rigid(knit), at(0, y, hz, tilt));
    const rise = hr * (witch ? 2.2 : 1.9), r = hr * 1.06;
    b.add(near ? new THREE.CylinderGeometry(hr * (witch ? 0.08 : 0.5), r, rise, seg, 1) : new THREE.ConeGeometry(r, rise, seg, 1, true), rigid(knit), at(0, y + rise / 2, hz - hr * 0.05, tilt, 0, 0, 1, 1, witch ? 1 : 0.8));
    if (!witch) {
      // zlatý kříž na přední stěně mitry
      const front = (h: number) => (near ? r + (hr * 0.5 - r) * h : r * (1 - h)) * 0.8 * (near ? 1 : 0.87) + 0.006;
      const bar = (w: number, h0: number, h1: number) => b.add(patch([[-w, (h0 - 0.5) * rise, front(h0)], [w, (h0 - 0.5) * rise, front(h0)], [w, (h1 - 0.5) * rise, front(h1)], [-w, (h1 - 0.5) * rise, front(h1)]]), rigid(wrap), at(0, y + rise / 2, hz - hr * 0.05, tilt));
      bar(hr * 0.11, 0.08, near ? 0.9 : 0.75); bar(hr * 0.38, 0.42, 0.55);
      // bílý plnovous s knírem
      b.add(tube([[p.headY - hr * 0.2, hr * 0.8, hr * 0.62], [p.headY - hr * 0.95, hr * 0.72, hr * 0.62, hr * 0.12], [p.headY - hr * 2.1, hr * 0.12, hr * 0.12, hr * 0.42]], near ? 8 : 4, true), rigid(PART.HAIR), at(0, 0, hz + hr * 0.42));
      if (near) for (const s of [1, -1]) b.add(new THREE.ConeGeometry(hr * 0.13, hr * 0.5, 4, 1, true), rigid(PART.HAIR), at(s * hr * 0.24, p.headY - hr * 0.3, hz + hr * 1.02, 0, 0, -s * 1.25));
    }
  }
  if (roundCap) addRoundCap(b, hr, p.headY, hz, brim, level === 0 ? 12 : 8, rigid(knit));
  if (level === 0) {
    // Pod úpletem stáhneme jen horní prstence, aby čelo neprošlo šikmou stěnou čepice.
    const skull = HEAD_RINGS.map(([y, rx, rz, z]): Ring => {
      const inset = knitCap && y > 0.5 ? 0.88 : 1;
      return [(knitCap ? Math.min(y, 0.95) : y) * hr, rx * hr * inset, rz * hr * inset, z * hr];
    });
    addSkull(b, tube(skull, HEAD_SEG), at(0, p.headY, hz), c.cap, hr, !round);
    addNose(b, p, rigid(PART.SKIN));
    // vnitřní polovina ucha je v hlavě: s novým tvarem se kreslí jen vnější (4 trojúhelníky místo 8, ušetřené jdou na boty)
    for (const s of [1, -1]) b.add(soft ? outerEar(hr * 0.22, s) : new THREE.SphereGeometry(hr * 0.22, 4, 2), rigid(PART.SKIN), at(s * hr * 0.86, p.headY - hr * 0.08, hz - hr * 0.06, 0, 0, s * -0.08, 0.5, 1, 0.66));
    hair(b, hairOf, 0, p, !c.cap, underHat, round, knitCap);
    if (c.cap && !roundCap && !high) {
      if (brim) {
        b.add(new THREE.CylinderGeometry(hr * 1.55, hr * 1.55, hr * 0.07, 10, 1), rigid(PART.ACCENT), at(0, p.headY + hr * 0.42, hz));
        b.add(new THREE.CylinderGeometry(hr * 0.92, hr * 1.0, hr * 0.62, 10, 1), rigid(PART.ACCENT), at(0, p.headY + hr * 0.72, hz), { drop: [2] });
      } else {
        b.add(new THREE.SphereGeometry(hr * 1.1, 10, 3, 0, Math.PI * 2, 0, Math.PI * 0.46), rigid(PART.ACCENT), at(0, p.headY + hr * 0.04, hz - hr * 0.03, -0.12, 0, 0, 0.92, 1.12, 1));
      }
    }
    // saze čerta jen na tvářích a na čele, zbytek obličeje je v barvě pleti
    if (devil) {
      const soot = (x: number, y: number, w: number, h: number) => {
        // střed drží plochu nad zaoblenou tváří
        const ring = [[-1, 0], [-0.5, -1], [0.45, -0.8], [1, 0.1], [0.4, 1], [-0.55, 0.7], [-1, 0]];
        b.add(facePatch([[0, 0], ...ring].map(([a, c]) => [x + a * w, p.headY + y + c * h] as const), p, 0.0015), rigid(PART.DETAIL));
      };
      for (const s of [1, -1]) {
        soot(s * hr * 0.46, -hr * 0.18, hr * 0.12, hr * 0.085);
        soot(s * hr * 0.6, -hr * 0.04, hr * 0.05, hr * 0.045);
      }
      soot(0, hr * 0.24, hr * 0.08, hr * 0.055);
    }
    // Oči, skloněné obočí a ústa se rty leží na povrchu hlavy.
    for (const s of [1, -1]) {
      const cx = s * hr * 0.31, cy = p.headY + hr * 0.08, ew = hr * 0.14, eh = hr * 0.062;
      if (round) b.add(facePatch([[cx - ew, cy], [cx, cy - eh], [cx + ew, cy], [cx, cy + eh]], p), rigid(PART.FACE));
      else {
        // Užší duhovka pod horním víčkem, které se ke koutkům ztenčuje.
        const iris = hr * 0.067;
        b.add(facePatch([[cx - iris, cy + eh * 0.6], [cx - iris * 0.7, cy - eh], [cx + iris * 0.7, cy - eh], [cx + iris, cy + eh * 0.6]], p), rigid(PART.FACE));
        b.add(facePatch([[cx, cy + eh * 0.3], [cx + ew, cy], [cx, cy + eh], [cx - ew, cy]], p, 0.003), rigid(PART.FACE));
      }
      const inner = cx - s * hr * 0.17, outer = cx + s * hr * 0.18, browY = cy + hr * 0.2, bh = hr * 0.032;
      const brow: [number, number][] = [[inner, browY - bh], [outer, browY - bh * 0.5], [outer, browY + bh * 0.9], [inner, browY + bh]];
      b.add(facePatch(s > 0 ? brow : brow.reverse(), p), rigid(PART.HAIR));
    }
    const my = p.headY - hr * 0.47, mw = hr * 0.2, mh = hr * 0.04;
    b.add(facePatch([[0, my + mh], [-mw, my + mh * 0.4], [0, my - mh], [mw, my + mh * 0.4]], p), rigid(LIPS));
  } else if (level === 1) {
    const skull = new THREE.SphereGeometry(hr, 6, 3);
    if (knitCap) {
      const pos = skull.attributes.position;
      for (let i = 0; i < pos.count; i++) pos.setY(i, Math.min(pos.getY(i), hr * 0.82));
    }
    if (soft) {
      // Horní část hlavy (#1778) držíme pod vlasy a kvádrem čepice, jinak kůže prochází jejich plochými stěnami světlými čárkami.
      const pos = skull.attributes.position;
      for (let i = 0; i < pos.count; i++) if (pos.getY(i) > 0) pos.setXYZ(i, pos.getX(i) * 0.94, Math.min(pos.getY(i) * 0.94, c.cap ? hr * 0.82 : hr), pos.getZ(i) * 0.94);
    }
    addSkull(b, skull, at(0, p.headY, hz, 0, 0, 0, 0.92, 1.12, 1.02), c.cap, hr, !round);
    hair(b, hairOf, 1, p, !c.cap, underHat, round, knitCap);
    if (round) {
      // zdálky jen náznak: oči, obočí a ústa na rovné přední stěně hlavy
      const z = hz + hr * 1.02 * 0.75 + 0.004;
      const quad = (x: number, y: number, w: number, h: number, part: number) => b.add(patch([[x - w, y - h, z], [x + w, y - h, z], [x + w, y + h, z], [x - w, y + h, z]]), rigid(part));
      for (const s of [1, -1]) { quad(s * hr * 0.27, p.headY + hr * 0.12, hr * 0.12, hr * 0.05, PART.FACE); quad(s * hr * 0.27, p.headY + hr * 0.32, hr * 0.15, hr * 0.035, PART.HAIR); }
      quad(0, p.headY - hr * 0.3, hr * 0.14, hr * 0.025, PART.FACE);
    }
    if (c.cap && !roundCap && !high) b.add(new THREE.BoxGeometry(hr * (brim ? 2.6 : 2.05), hr * 0.7, hr * (brim ? 2.6 : 2.15)), rigid(PART.ACCENT), at(0, p.headY + hr * 0.62, hz), { drop: [G.NY] });
  } else {
    // hlava až ke krku: temeno a týl v barvě vlasů (temeno pod čepicí v její barvě)
    const top = p.headY + hr * 1.06;
    if (level === 2) {
      // předek a boky kůže; vlasy jdou od čela přes temeno do týla, na bocích klesají dozadu
      const brow = p.headY + hr * 0.5, nape = brow - hr * (c.cap ? 0.24 : 0.72), x = hr * 0.88, front = hz + hr * 0.98, rear = hz - hr * 0.98, cx = hr * 0.64, cz = hz - hr * 0.22;
      b.add(slab([neckBase, hr * 0.5, hr * 0.62, hz - hr * 0.04], [brow, x, hr * 0.98, hz, brow - nape]), rigid(PART.SKIN), undefined, { drop: [G.PY, G.NY], groupParts: { [G.NZ]: PART.HAIR } });
      const [fl, fr, bl, br, tl, tr] = [[-x, brow, front], [x, brow, front], [-x, nape, rear], [x, nape, rear], [-cx, top, cz], [cx, top, cz]] as [number, number, number][];
      for (const face of [[fl, fr, tr, tl], [br, bl, tl, tr], [fr, br, tr], [bl, fl, tl]]) {
        const g = patch(face), n = g.attributes.normal;
        // temeno se stíní oble: ostrý zlom by na slunci zbělel a pleš by vypadala jako bílé vlasy
        face.forEach(([vx, vy, vz], i) => n.setXYZ(i, ..._v.set(vx * 0.5, Math.max(0, vy - brow) * 1.2, vz - hz).normalize().toArray()));
        b.add(g, rigid(hairOrCap));
      }
    } else {
      const head = new THREE.BoxGeometry(hr * 1.75, top - neckBase, hr * 1.95), still = level === 3, side = still ? PART.HAIR : PART.SKIN;
      // diváci: vlasy se svažují k čelu a kryjí i boky, zepředu tak nejsou holohlaví (trojúhelníků je stejně)
      if (still) slopeTop(head, hr * 0.62);
      b.add(head, rigid(PART.SKIN), at(0, (top + neckBase) / 2, hz), { drop: [G.NY], groupParts: { [G.PY]: hairOrCap, [G.NZ]: PART.HAIR, [G.PZ]: PART.SKIN, [G.PX]: side, [G.NX]: side } });
    }
  }

  // oblečení (jen LOD0 a LOD1; na LOD2 a statické úrovni je v kvádru trupu) -------------------------------------------
  if (level <= 1) {
    const seg = level === 0 ? 10 : 6;
    // bunda a kabát mají hran jako trup (8 a 6): s jiným počtem se s ním v pase protínají zubatou čárou
    const outer = level === 0 ? 8 : 6;
    if (c.skirt) {
      const hem = p.kneeY + H * 0.05;
      // sukně začíná přesně na předělu trupu; výš by halenkou s jiným počtem hran prosvítala zubatou čarou
      const belt: Ring = [p.beltY, p.waistW, p.waistD, p.bellyZ * 0.6];
      b.add(tube(level === 0
        ? [belt, [p.hipY, p.hipW * 1.12, p.hipD * 1.12, -p.hipD * 0.05], [hem, p.hipW * 1.38, p.hipD * 1.55]]
        // zdálky má jen dva prstence: od pasu rovnou k lemu by boky a stehna vyčnívaly, nad boky je sukně nakreslená na pánvi
        : [[p.hipY + H * 0.03, p.hipW * 1.16, p.hipD * 1.16, -p.hipD * 0.05], [hem, p.hipW * 1.38, p.hipD * 1.55]], level === 0 ? 12 : 6), { joint: JOINT.NONE, part: PART.BOTTOM, hem: level === 0 }, undefined, { edge: band(hemCode, hem, 0.035) });
    }
    if (c.jacket) {
      // nohy mají jiný počet hran než lem: s menší rezervou by jím prosvítaly kalhoty
      const hem: Ring = [p.hipY - H * 0.015, p.hipW * 1.2, p.hipD * 1.34, -p.hipD * 0.04];
      b.add(tube(level === 0
        ? [[p.beltY + H * 0.04, p.waistW * 0.97, p.waistD * 0.97, p.bellyZ * 0.75], [p.beltY - H * 0.005, p.waistW * 1.12, p.waistD * 1.18, p.bellyZ * 0.6], hem]
        : [[p.beltY + H * 0.04, p.waistW * 0.97, p.waistD * 0.97, p.bellyZ * 0.75], hem], outer), rigid(PART.TOP), undefined, { edge: band(hemCode, hem[0], 0.035) });
    }
    if (c.coat) {
      const hem = p.kneeY + H * 0.02;
      // zimní kabát padá od pasu k lemu jednou přímkou; horní okraj sedí na obvodu trupu
      const face = Math.cos(Math.PI / outer);
      let topRx: number, topRz: number, topZ: number;
      if (level === 0) {
        topRx = p.waistW; topRz = p.waistD * 1.02; topZ = p.bellyZ;
      } else {
        const t = (p.waistY - p.beltY) / (p.chestY - p.beltY);
        topRx = p.waistW + t * (Math.max(p.chestW, p.waistW) - p.waistW);
        topRz = p.waistD + t * (p.chestD - p.waistD);
        topZ = p.bellyZ * 0.6 + t * (p.chestZ + p.bellyZ * 0.5 - p.bellyZ * 0.6);
      }
      const hemRx = p.hipW * 1.34, hemRz = p.hipD * 1.55;
      const along = (y: number) => {
        const t = (p.waistY - y) / (p.waistY - hem);
        return { rx: topRx + (hemRx - topRx) * t, rz: topRz + (hemRz - topRz) * t, z: topZ * (1 - t) };
      };
      const hipLine = along(p.hipY);
      // stěna n-úhelníku je blíž ose než vrchol; vůle 1 cm musí platit i na stěně vpředu i vzadu
      const hipRx = Math.max(hipLine.rx, (p.hipW + 0.01) / face);
      let hipRz = hipLine.rz, hipZ = hipLine.z;
      const hipFront = p.hipD * 0.94 + 0.01, hipBack = p.hipD * 1.06 + 0.01;
      if (hipZ + hipRz * face < hipFront) hipRz = (hipFront - hipZ) / face;
      if (hipZ - hipRz * face > -hipBack) hipZ = -hipBack + hipRz * face;
      if (hipZ + hipRz * face < hipFront) hipRz = (hipFront - hipZ) / face;
      const beltY = p.beltY - H * 0.005, belt = along(beltY);
      const rings: Ring[] = [[p.waistY, topRx, topRz, topZ]];
      if (level === 0) {
        rings.push([beltY, belt.rx, belt.rz, belt.z]);
        // prstenec v bocích drží krytí při chůzi; když přímka stačí, leží na ní a siluetu neláme
        rings.push([p.hipY, hipRx, hipRz, hipZ]);
      }
      // LOD1 má strop 250: další prstenec se tam nevejde, přímka proto musí boky krýt sama
      rings.push([hem, hemRx, hemRz]);
      b.add(tube(rings, outer), rigid(PART.TOP), undefined, { edge: band(hemCode, hem, 0.04) });
    }
    if (level === 0) {
      // Límec kabátu je vyšší; košile a tričko mají jen nízký okraj výstřihu.
      if (c.jacket || c.coat) {
        b.add(tube([[p.shoulderY + H * 0.005, p.neckR * 1.65, p.neckR * 1.5], [neckBase + H * 0.018, p.neckR * 1.38, p.neckR * 1.25, -p.neckR * 0.08]], 5), rigid(PART.TOP), undefined, { edge: edged ? () => edgeCode(0.1) : undefined });
      } else {
        b.add(tube([[p.shoulderY + H * 0.006, p.neckR * 1.28, p.neckR * 1.18], [p.shoulderY + H * 0.024, p.neckR * 1.16, p.neckR * 1.05]], 5), rigid(PART.TOP), undefined, { edge: edged ? () => edgeCode(0.1) : undefined });
      }
    }
    if (devil && level === 0) {
      // 10 hran místo 12: kabát s rohy jinak přeleze 800 trojúhelníků, silueta kabátu se nemění
      b.add(shag(p, p.beltY + H * 0.05, p.hipY - H * 0.02, 1.32, 10), rigid(fur));
      b.add(shag(p, p.shoulderY - H * 0.035, p.beltY + H * 0.02, 1.22, 10), rigid(fur));
    }
    if (c.scarf) {
      b.add(new THREE.CylinderGeometry(p.neckR * 1.55, p.neckR * 1.75, H * 0.04, level === 0 ? 8 : 6, 1, true), rigid(wrap), at(0, neckBase + H * 0.012, 0));
      if (level === 0) {
        // Konec šály kopíruje přední stěnu osmiúhelníku od límce přes ramena k hrudi.
        const tail = new THREE.BoxGeometry(p.neckR, 1, p.neckR * 0.32, 1, 2, 1), v = tail.attributes.position;
        for (let i = 0; i < v.count; i++) {
          const x = v.getX(i) + p.neckR * 0.55, row = v.getY(i);
          const y = row > 0 ? neckBase : row < 0 ? p.chestY : p.shoulderY - H * 0.022;
          const w = row > 0 ? p.neckR * 1.65 : row < 0 ? p.chestW : p.shoulderX;
          // U seniorů je krk víc vpředu, příliš zasunutou šálu by zakryl kabát.
          const d = row > 0 ? p.neckR * (body.kind === 'senior' ? 1.55 : 1.35) : row < 0 ? p.chestD : p.chestD * 0.82;
          const z = d * (1 - (Math.SQRT2 - 1) * x / w) + (row < 0 ? p.chestZ : 0);
          // Zadní hrana je uvnitř trupu. Celý bok tak zakryjí dva trojúhelníky
          // z dolního zadního rohu k oběma úsekům přední hrany.
          v.setXYZ(i, x, y, v.getZ(i) < 0 ? 0 : z + p.neckR * 0.12); // líc šály jen půl centimetru před hrudí, víc z boku trčí jako hrot
        }
        tail.computeVertexNormals();
        // Každý bok BoxGeometry má tři dvojice vrcholů, na levém je pořadí opačné.
        const indices = [0, 2, 5, 2, 4, 5, 7, 10, 9, 10, 11, 9];
        for (const face of [G.PZ, G.NY]) {
          const { start, count } = tail.groups[face];
          for (let k = start; k < start + count; k++) indices.push(tail.index!.getX(k));
        }
        tail.clearGroups();
        tail.setIndex(indices);
        b.add(tail, rigid(wrap));
      }
    }
    if (level === 0) {
      // Kapsy jen na vrchní vrstvě. Stejná základní barva, tenká klopa a malý knoflík místo tmavých bloků.
      if ((c.jacket || c.coat) && !devil) {
        // dvě oddělené kapsy: těsně vedle sebe vypadaly jako jeden pruh přes břicho
        const pocketY = p.chestY - H * 0.07, pocketW = H * 0.021, pocketH = H * 0.026;
        for (const side of [-1, 1]) {
          const cx = side * p.chestW * 0.5;
          b.add(torsoPatch(p, cx - pocketW, cx + pocketW, pocketY - pocketH, pocketY + pocketH, 0.005), rigid(PART.TOP));
          // na nízké až vysoké je klopa jen mírný stín látky: tmavá barva drobností vypadala ze 3 m jako šrám
          b.add(torsoPatch(p, cx - pocketW, cx + pocketW, pocketY + pocketH * 0.72, pocketY + pocketH, 0.007), rigid(edged ? PART.TOP : PART.DETAIL), undefined, { shade: edged ? POCKET_SHADE : 0 });
        }
      }
      // Úzký pásek nízko u pasu; pod bundou a kabátem není vidět.
      if (!c.coat && !c.jacket) {
        const beltW = p.waistW * 0.58;
        b.add(torsoPatch(p, -beltW, beltW, p.beltY - H * 0.008, p.beltY + H * 0.008, 0.006), rigid(PART.DETAIL));
      }
    }
  }
  return b.build();
}

/**
 * Rameno a horní půlka paže od počátku v ramenním kloubu dolů. Spodní prstenec leží přesně na rukávu (jinak by zůstal
 * otevřený okraj), oblý vršek se k trupu posouvá dovnitř.
 */
function shoulder(r: number, low: number, side: number, round: boolean, soft = false): THREE.BufferGeometry {
  const g = tube([
    [-low, r, r], [-r * 1.3, r * (soft ? 1.02 : 1.1), r * (soft ? 1.02 : 1.1)], [-r * 0.4, r * (soft ? 0.98 : 1.08), r * 1.08], [r * 0.22, r * 0.7, r * 0.78], [r * 0.45, 0, 0],
  ], 6), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    if (y <= -low + 1e-6) continue; // šev rukávu zůstává na místě
    const shift = y > -r ? 0.4 : 0.2;
    if (round) p.setX(i, p.getX(i) - side * r * shift);
    else {
      // Sklon od krku ven pokračuje přes ramenní kloub, bez zářezu mezi trupem a paží.
      const rise = Math.max(0, y / r + 0.55);
      p.setXY(i, p.getX(i) - side * r * (shift + rise * 0.83), y - rise * (r * 0.23 + side * p.getX(i) * 0.36));
    }
  }
  g.computeVertexNormals();
  return g;
}

/** bota: kvádr se sníženou špičkou, pata pod kotníkem (12 trojúhelníků) */
function shoe(w: number, h: number, len: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, len).translate(0, h / 2, len * 0.27);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    if (p.getZ(i) > len * 0.3 && p.getY(i) > h * 0.5) p.setY(i, h * 0.45);
    if (p.getZ(i) > len * 0.3) p.setX(i, p.getX(i) * 0.85);
  }
  g.computeVertexNormals();
  return g;
}

/**
 * Bota se zaoblenou špičkou a podrážka se stejným pětiúhelníkovým půdorysem (13 + 13 trojúhelníků). Svršek nemá dno
 * a podrážka víko: leží na sobě.
 */
function roundShoe(w: number, h: number, len: number, sole: number): { upper: THREE.BufferGeometry; sole: THREE.BufferGeometry } {
  const x = w * 0.54, ring = (y: (z: number) => number, k = 1): number[] => ([[-x, -0.25], [x, -0.25], [x, 0.56], [0, 0.82], [-x, 0.56]] as const)
    .flatMap(([px, z]) => [px * (z > 0.6 ? 1 : k), y(z), z * len * (z > 0.6 && k < 1 ? 0.94 : 1)]);
  const part = (low: number[], high: number[], cap: 'top' | 'bottom'): THREE.BufferGeometry => {
    const pos = [...low, ...high, ...(cap === 'top' ? high : low)], idx: number[] = [];
    for (let i = 0; i < 5; i++) { const j = (i + 1) % 5; idx.push(j, i, 5 + j, i, 5 + i, 5 + j); }
    for (let i = 1; i <= 3; i++) idx.push(10, 10 + (cap === 'top' ? i + 1 : i), 10 + (cap === 'top' ? i : i + 1));
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  };
  return {
    upper: part(ring(() => sole), ring((z) => (z < 0 ? h : z > 0.7 ? h * 0.3 : h * 0.55), 0.86), 'top'),
    sole: part(ring(() => 0), ring(() => sole), 'bottom'),
  };
}

/** vnější polovina ucha: čtyři stěny osmistěnu na straně `side` */
function outerEar(r: number, side: number): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([0, r, 0, 0, -r, 0, 0, 0, r, side * r, 0, 0, 0, 0, -r], 3));
  g.setIndex(side > 0 ? [0, 2, 3, 0, 3, 4, 1, 3, 2, 1, 4, 3] : [0, 3, 2, 0, 4, 3, 1, 2, 3, 1, 3, 4]);
  g.computeVertexNormals();
  return g;
}

/** hranice vlasů po obvodu hlavy (výška v poloměrech): čelo, spánek, ucho, za uchem, zátylek */
const HAIRLINE: Record<HairStyle, readonly number[]> = {
  short: [0.5, 0.42, 0.12, -0.34, -0.62], crop: [0.58, 0.5, 0.18, -0.2, -0.46], long: [0.5, 0.3, -0.5, -0.74, -0.8],
  bob: [0.46, 0.26, -0.56, -0.74, -0.78], ponytail: [0.56, 0.44, 0.14, -0.28, -0.56], bun: [0.56, 0.44, 0.14, -0.28, -0.56],
};
/**
 * Vlasy s hranicí kolem obličeje, uší a zátylku místo rovně uříznuté úseče (jen Ultra). Počet trojúhelníků má stejný jako
 * úseč: zblízka 70, dál 18. Objem je na temeni, u kraje se vlasy k hlavě přimknou.
 */
function hairShell(style: HairStyle, level: 0 | 1, hr: number): THREE.BufferGeometry {
  const seg = level === 0 ? 10 : 6, rows = level === 0 ? 4 : 2, line = HAIRLINE[style], tight = style === 'crop', full = style === 'bob' || style === 'long';
  const pos: number[] = [0, hr * (tight ? 1.08 : 1.15), -hr * 0.06], idx: number[] = [];
  for (let j = 1; j <= rows; j++) for (let k = 0; k < seg; k++) {
    const a = (k + 0.5) / seg * Math.PI * 2, away = Math.abs(a > Math.PI ? a - Math.PI * 2 : a) / Math.PI * (line.length - 1), i = Math.min(line.length - 2, Math.floor(away));
    const edge = Math.max(level ? -0.54 : -2, Math.asin(line[i] + (line[i + 1] - line[i]) * (away - i))), t = j / rows;
    // zdálky vede střední řada přes rohy hranaté hlavy, jinak by jimi vlasy prosvítaly
    const e = level === 1 && j === 1 ? Math.max(Math.PI / 6, (edge + Math.PI / 2) / 2) : Math.PI / 2 + (edge - Math.PI / 2) * t;
    // pramínky: zblízka se objem po obvodu lehce střídá, na jedné straně je pěšinka
    const lock = tight ? 0 : level === 0 && j < rows ? 0.025 * Math.sin(k * 2.4 + j * 1.7) : 0;
    const r = hr * ((tight ? level ? 1.1 : 1.07 : 1.13) + lock + (j < rows ? 0 : full && away > 1 ? 0.02 : tight ? -0.02 : -0.08));
    pos.push(Math.sin(a) * Math.cos(e) * r, Math.sin(e) * r, Math.cos(a) * Math.cos(e) * r);
  }
  for (let k = 0; k < seg; k++) {
    const n = (k + 1) % seg;
    idx.push(0, 1 + k, 1 + n);
    for (let j = 0; j + 1 < rows; j++) { const a = 1 + j * seg + k, b = 1 + j * seg + n; 
      // úhlopříčka klesá od čela dozadu na obou stranách stejně
      if (k < seg / 2) idx.push(a, a + seg, b, b, a + seg, b + seg); else idx.push(a, a + seg, b + seg, a, b + seg, b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** hlava; pod čepicí má týl v barvě vlasů, aby zezadu nebyl holý (`nape`) */
function addSkull(b: Builder, g: THREE.BufferGeometry, m: THREE.Matrix4, nape: boolean, hr: number, temples = false): void {
  const skin = { joint: JOINT.NONE, part: PART.SKIN };
  if (!nape) { b.add(g, skin, m); return; }
  const pos = g.attributes.position, index = g.index!, face: number[] = [], back: number[] = [];
  for (let i = 0; i < index.count; i += 3) {
    const v = [index.getX(i), index.getX(i + 1), index.getX(i + 2)], ys = v.map((k) => pos.getY(k)), zs = v.map((k) => pos.getZ(k));
    // střed celého čtyřúhelníku, aby oba jeho trojúhelníky měly stejnou barvu
    const y = (Math.min(...ys) + Math.max(...ys)) / 2, z = (Math.min(...zs) + Math.max(...zs)) / 2;
    const hair = z < -hr * 0.2 && y > -hr * 0.62 || temples && z < hr * 0.18 && y > -hr * 0.22;
    (hair ? back : face).push(...v);
  }
  const hairy = g.clone();
  g.setIndex(face); hairy.setIndex(back);
  b.add(g, skin, m);
  b.add(hairy, { joint: JOINT.NONE, part: PART.HAIR }, m);
}

/** Rozpuštěné vlasy k lopatkám: od hlavy se zužují a leží na zádech; zblízka 34 trojúhelníků, dál 12. */
function fallenHair(p: Proportions, level: 0 | 1): THREE.BufferGeometry {
  const hr = p.headR, y = p.headY, z = p.headZ, lie = -p.chestD - hr * 0.16;
  // výška, poloviční šířka, záda a přední okraj
  const rows = [[y + hr * 0.1, hr * 0.92, z - hr * 1.06, z - hr * 0.3], [y - hr * 0.95, hr * 0.86, z - hr * 1.02, z - hr * 0.42], [y - hr * 1.95, hr * 0.76, lie, lie + hr * 0.42], [y - hr * 3.1, hr * 0.5, lie, lie + hr * 0.16]];
  if (level) rows.splice(1, 1);
  const ring = level ? [[1, 0.8], [-1, 0.8], [0, 0]] : [[1, 1], [-1, 1], [-0.96, 0.45], [-0.5, 0], [0.5, 0], [0.96, 0.45]], n = ring.length, pos: number[] = [], idx: number[] = [];
  for (const [h, w, back, front] of rows) for (const [x, t] of ring) pos.push(x * w, h, back + (front - back) * t);
  for (let r = 0; r + 1 < rows.length; r++) for (let k = 0; k < n; k++) {
    if (r === 2 && !k && !level) continue; // vnitřní stěna je dole celá v zádech; nahoře je pod čelistí vidět, bez ní by vlasy zepředu zely
    const a = r * n + k, b = r * n + (k + 1) % n;
    idx.push(a, b, a + n, b, b + n, a + n);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/**
 * účes: čepička vlasů (vynechá se pod čepicí) a díly navíc podle stylu; drdol pod kloboukem (`underHat`) se
 * vynechá (není vidět a vešel by se nad strop LOD0, jen u vzhledu hráče: tělo s kloboukem drdol nenosí)
 */
function hair(b: Builder, style: HairStyle, level: 0 | 1, p: Proportions, cap: boolean, underHat = false, round = false, knitCap = false): void {
  const hr = p.headR, hy = p.headY, hz = p.headZ;
  const rigid = { joint: JOINT.NONE, part: PART.HAIR };
  // čepička: kulová úseč natočená dozadu (čelo volné, týl krytý)
  // poloměr nad hlavou i po zploštění stěn nízkého počtu segmentů (jinak kůže prosvítá čepičkou)
  const theta = style === 'crop' ? 0.46 : style === 'bob' ? 0.58 : 0.52;
  const tilt = style === 'bob' ? -0.48 : -0.4;
  const r = style === 'crop' ? 1.1 : 1.14;
  if (round) {
    if (cap) b.add(hairShell(style, level, hr), rigid, level === 0 ? at(0, hy, hz, 0, 0, 0, 0.9, 1.08, 1) : at(0, hy, hz, 0, 0, 0, 0.92, 1.12, 1.02));
    if (style === 'ponytail') {
      b.add(slab([hy - hr * 1.15, hr * 0.1, hr * 0.1, hz - hr * 1.3], [hy + hr * 0.32, hr * 0.24, hr * 0.26, hz - hr * 1.02]), rigid, undefined, { drop: [G.PY] });
      return;
    }
  } else if (cap) {
    b.add(level === 0
      ? new THREE.SphereGeometry(hr * r, 10, 4, 0, Math.PI * 2, 0, Math.PI * theta)
      : new THREE.SphereGeometry(hr * r * 1.04, 6, 2, 0, Math.PI * 2, 0, Math.PI * theta), rigid, at(0, p.headY, hz, tilt, 0, 0, 0.9, 1.08, 1));
  }
  if (style === 'long') {
    const strands = fallenHair(p, level);
    if (knitCap) {
      const pos = strands.attributes.position;
      for (let i = 0; i < pos.count; i++) if (pos.getY(i) > hy) {
        pos.setXYZ(i, pos.getX(i) * 0.88, pos.getY(i), hz + (pos.getZ(i) - hz) * 0.82);
      }
      strands.computeVertexNormals();
    }
    b.add(strands, rigid);
  } else if (style === 'ponytail') {
    const tail = new THREE.BoxGeometry(hr * 0.42, hr * 1.4, hr * 0.42);
    if (knitCap) {
      const pos = tail.attributes.position;
      for (let i = 0; i < pos.count; i++) if (pos.getY(i) > 0) pos.setZ(i, pos.getZ(i) + hr * 0.14);
      tail.computeVertexNormals();
    }
    b.add(tail, rigid, at(0, hy - hr * 0.42, hz - hr * 0.96, 0.22), { drop: [G.PY] });
  } else if (style === 'bun' && !underHat) {
    // pod čepicí by drdol na temeni prošel látkou, v Ultra je proto stažený do týla
    const low = round && !cap, bunAt = at(0, hy + hr * (low ? -0.3 : 0.45), hz - hr * (low ? 1 : 0.85));
    if (level === 0) b.add(new THREE.SphereGeometry(hr * 0.42, 6, 4), rigid, bunAt);
    else b.add(new THREE.BoxGeometry(hr * 0.7, hr * 0.7, hr * 0.6), rigid, bunAt, { drop: [G.PZ] });
  }
}

/** Kopie postavy s přidanými plochami ve stejných atributech (`carried.ts`). */
export function mergeRigged(body: THREE.BufferGeometry, add: { pos: number[]; nor: number[]; rig: number[]; idx: number[] }): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry(), base = body.attributes.position.count;
  for (const [name, more] of [['position', add.pos], ['normal', add.nor], ['aRig', add.rig]] as const) g.setAttribute(name, new THREE.Float32BufferAttribute([...body.attributes[name].array, ...more], 3));
  g.setIndex([...body.index!.array, ...add.idx.map((i) => i + base)]);
  g.computeBoundingBox(); g.computeBoundingSphere(); g.boundingSphere!.radius += BOUNDS_PAD;
  return g;
}

/** počet trojúhelníků geometrie */
export function triangles(g: THREE.BufferGeometry): number {
  return (g.index ? g.index.count : g.attributes.position.count) / 3;
}

export interface PosedOpts {
  /** sRGB 0xRRGGBB podle PART (12 barev): přidá atribut `color` (lineární RGB) */
  palette?: readonly number[];
  /** ponechat atribut aRig (výchozí: odebrat, statická geometrie ho nepotřebuje) */
  keepRig?: boolean;
  /** tvar pro nízkou až vysokou (`buildFigure`) */
  shaped?: boolean;
  /** zaoblená podoba pro Ultra (`buildFigure`) */
  round?: boolean;
  /** úprava sítě před nastavením pózy (taška a klobouk davu, `carried.ts`) */
  dress?: (g: THREE.BufferGeometry) => THREE.BufferGeometry;
  /** výsledná matice (měřítko instance, otočení, poloha) */
  matrix?: THREE.Matrix4;
}

/**
 * Statická póza na CPU (shodná se shaderem, viz `poseVertexAngles`): geometrie archetypu v póze (chůze, stav
 * s prolnutím nebo pevné úhly), volitelně s barvami z palety. Pro sochy (B4), statické diváky (C2b) a testy.
 */
export function posedFigure(archIndex: number, level: Level, pose: Pose, opts: PosedOpts = {}): THREE.BufferGeometry {
  const plain = buildFigure(archIndex, level, undefined, opts.round, opts.shaped), g = opts.dress?.(plain) ?? plain;
  const pos = g.attributes.position, nor = g.attributes.normal, rig = g.attributes.aRig;
  const ang = poseParams(PIVOTS, ARCHETYPES[archIndex].body, pose);
  const v = [0, 0, 0], n = [0, 0, 0];
  for (let i = 0; i < pos.count; i++) {
    v[0] = pos.getX(i); v[1] = pos.getY(i); v[2] = pos.getZ(i);
    n[0] = nor.getX(i); n[1] = nor.getY(i); n[2] = nor.getZ(i);
    poseVertexAngles(PIVOTS, rig.getX(i), ang, v, n);
    pos.setXYZ(i, v[0], v[1], v[2]); nor.setXYZ(i, n[0], n[1], n[2]);
  }
  if (opts.palette) {
    if (opts.palette.length < PALETTE_SIZE) throw new Error(`paleta postavy má ${PALETTE_SIZE} barev`);
    const cols = opts.palette.map((h) => new THREE.Color().setHex(h));
    const col = new Float32Array(pos.count * 3), lips = cols[PART.SKIN].clone().multiply(new THREE.Color(...LIP_TINT));
    for (let i = 0; i < pos.count; i++) (rig.getY(i) === LIPS ? lips : cols[Math.round(rig.getY(i))]).toArray(col, i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  }
  if (!opts.keepRig) g.deleteAttribute('aRig');
  if (opts.matrix) g.applyMatrix4(opts.matrix);
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}
