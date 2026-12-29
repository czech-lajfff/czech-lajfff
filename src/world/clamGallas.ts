/** Clam-Gallasův palác (J. B. Fischer z Erlachu, od roku 1713): jen uliční křídlo do Husovy, tělo a dvory zůstávají
 *  z OSM. Skladba průčelí (dva rizality s portály, střední rizalit se štítem, 11 os) podle Fischerovy rytiny,
 *  šedý nátěr po obnově 2017–2022. Výšky jsou z rytiny, ne ze zaměření; dům z OSM má okap níž (13,4 m),
 *  proto křídlo dostává vlastní střechu. Sochy jsou zjednodušené siluety.
 *  Šedá omítka, světlejší kámen a hnědé rámy oken podle fotografie po obnově:
 *  https://commons.wikimedia.org/wiki/File:Husova_Clam-Gallas_1.jpg
 *  Rozměry a rám jsou v clamGallasPlan.ts; skla zblízka kreslí síť budov (v noci svítí). */
import * as THREE from 'three';
import type { TowerKit } from './towerModels';
import { quads } from './nationalTheatre';
import { APEX, ATTIC, CENTRE, CLAM_WINDOWS, DEPTH, EAVES, FRONT, HALF, PAVILION, PAVILION_W, PORTALS, RISALIT, clamPoint, type ClamWindow } from './clamGallasPlan';

const wall = '#a5a1a1', trim = '#c2beb9', plinth = '#8f8b8c', joint = '#878384', glass = '#453a39', wood = '#6f4a39', door = '#4b2f26', statue = '#cbc6bd', iron = '#8d8a88', tiles = '#a1503a';

/** obdélník v rovině okna před lícem o `out` */
function pane(list: number[][], w: ClamWindow, du: number, y0: number, y1: number, width: number, out: number): void {
  const [x0, z0] = clamPoint(w, du - width / 2, out), [x1, z1] = clamPoint(w, du + width / 2, out);
  list.push([x0, y0, z0, x1, y0, z1, x1, y1, z1, x0, y1, z0]);
}

/** ostění, parapet, nadokenní římsa a příčle; sklo v obou vzdálenostech dodává síť budov */
function windows(k: TowerKit): void {
  const frames: number[][] = [], bars: number[][] = [];
  for (const w of CLAM_WINDOWS) {
    if (!w.side && w.y0 === 11.4) {
      // Nad portály a krajními osami segment, mezi nimi lomený fronton.
      const curved = w.w > 2 || Math.abs(w.u) === 16.2 || Math.abs(w.u) === 8.6;
      const n = curved ? 4 : 2, span = w.w + 1.15;
      const rise = (t: number) => w.y1 + .6 + .6 * (1 - (curved ? t*t : Math.abs(t)));
      for (let j = 0; j < n; j++) {
        const a = 2*j/n-1, b = 2*(j+1)/n-1, l = w.u+a*span/2, r = w.u+b*span/2, z = w.face+.24;
        frames.push([l,rise(a),z, r,rise(b),z, r,rise(b)+.19,z, l,rise(a)+.19,z]);
      }
    }
    pane(frames, w, 0, w.y0 - 0.25, w.y1 + 0.25, w.w + 0.55, 0.07);
    pane(frames, w, 0, w.y1 + 0.42, w.y1 + 0.62, w.w + 0.9, 0.12);
    pane(frames, w, 0, w.y0 - 0.38, w.y0 - 0.2, w.w + 0.8, 0.12);
    pane(bars, w, 0, w.y0, w.y1, 0.09, 0.19);
    pane(bars, w, 0, w.y0 + (w.y1 - w.y0) * 0.66, w.y0 + (w.y1 - w.y0) * 0.66 + 0.09, w.w, 0.19);
    pane(bars, w, 0, w.y0 - 0.08, w.y1 + 0.08, w.w + 0.16, 0.11); // dřevěný rám za sklem
  }

  if (frames.length) quads(k, frames, trim);
  if (bars.length) quads(k, bars, wood);
}

/** kvádr přiléhající zadní stěnou ke zdi: tu nikdo nevidí, neukládá se */
function slab(k: TowerKit, ...box: Parameters<TowerKit['box']>): void {
  const g = k.box(...box).geometry;
  g.setIndex(Array.from(g.index!.array).slice(0, 30)); // pořadí stěn BoxGeometry: +x −x +y −y +z −z
}

const SIDE_D = DEPTH + RISALIT - FRONT, SIDE_Z = RISALIT - SIDE_D / 2;

/** ložné spáry bosáže přízemí: celé průčelí i severní bok */
function rustication(k: TowerKit): void {
  const list: number[][] = [];
  const spans: [number, number, number, boolean?][] = [[-22.2, PAVILION_W, RISALIT], [22.2, PAVILION_W, RISALIT], [0, 2 * CENTRE, RISALIT],
    [-12.6, PAVILION - CENTRE, FRONT], [12.6, PAVILION - CENTRE, FRONT], [SIDE_Z, SIDE_D, -HALF, true]];
  for (let y = 0.9; y < 5.3; y += 0.62) for (const [u, len, face, side] of spans) {
    pane(list, { u, y0: y, y1: y, w: len, face, ...(side ? { side } : {}) }, 0, y, y + 0.07, len, 0.03);
  }
  quads(k, list, joint);
}

const UP = new THREE.Vector3(0, 1, 0);

/** paže: trojboká trubka mezi dvěma body, konce přesahují, ať v kloubech nezeje mezera */
function limb(k: TowerKit, a: THREE.Vector3, b: THREE.Vector3, r: number): void {
  const d = b.clone().sub(a), g = new THREE.CylinderGeometry(r * 0.85, r, d.length() + r, 3, 1, true);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, d.normalize()));
  k.add(g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2), statue);
}

/** oblé tělo z profilu [poloměr, výška]: jen přední polovina k ulici, za ní je zeď */
function torso(k: TowerKit, x: number, z: number, y: number, profile: [number, number][], segments: number): void {
  const g = new THREE.LatheGeometry(profile.map(([r, h]) => new THREE.Vector2(r, h)), segments, -Math.PI / 2, Math.PI);
  k.add(g.scale(1, 1, 0.8).translate(x, y, z), statue);
}

/** atlas: nohy, úzký pas, široká oblá ramena, hlava a paže s lokty zdvižené k hlavici */
function atlas(k: TowerKit, x: number): void {
  const z = RISALIT + 0.36, v = (dx: number, y: number): THREE.Vector3 => new THREE.Vector3(x + dx, y, z + 0.05);
  torso(k, x, z, 0, [[0.2, 1.6], [0.3, 2.65], [0.22, 3], [0.44, 3.55], [0.4, 3.8], [0.1, 3.95]], 4);
  k.add(new THREE.SphereGeometry(0.22, 5, 3).scale(1, 1.15, 1).translate(x, 4.08, z + 0.14), statue);
  for (const e of [-1, 1]) {
    limb(k, v(e * 0.3, 3.7), v(e * 0.5, 4.12), 0.14);
    limb(k, v(e * 0.5, 4.12), v(e * 0.26, 4.64), 0.12);
  }
}

/** vrata z tmavého dřeva s výplněmi, překlad, nadsvětlík s mříží a kamenný oblouk */
function doorway(k: TowerKit, x: number): void {
  const half = 1.45, spring = 3.8, z = RISALIT;
  if (k.lod) {
    const s = new THREE.Shape();
    s.moveTo(x - half, -k.under); s.lineTo(x + half, -k.under); s.lineTo(x + half, spring); s.absarc(x, spring, half, 0, Math.PI, false);
    k.add(new THREE.ShapeGeometry(s, 3).translate(0, 0, z + 0.23), door);
    return;
  }
  const rect = (list: number[][], x0: number, x1: number, y0: number, y1: number, out: number): void => {
    list.push([x0, y0, z + out, x1, y0, z + out, x1, y1, z + out, x0, y1, z + out]);
  };
  const leaves: number[][] = [], panels: number[][] = [], beam: number[][] = [], jambs: number[][] = [];
  rect(leaves, x - half, x + half, -k.under, 3.5, 0.1);
  for (const e of [-1, 1]) for (const [y0, y1] of [[0.35, 1.55], [1.8, 3.25]]) rect(panels, x + e * 0.75 - 0.52, x + e * 0.75 + 0.52, y0, y1, 0.15);
  rect(beam, x - half, x + half, 3.5, spring, 0.19);
  for (const e of [-1, 1]) rect(jambs, x + e * 1.57 - 0.12, x + e * 1.57 + 0.12, -k.under, spring, 0.19);
  quads(k, leaves, door);
  quads(k, panels, wood);
  quads(k, beam, wood);
  quads(k, jambs, trim);
  k.add(new THREE.CircleGeometry(half, 8, 0, Math.PI).translate(x, spring, z + 0.1), glass);
  for (let i = 1; i < 6; i++) { // paprsky mříže
    const a = (i * Math.PI) / 6;
    k.add(new THREE.PlaneGeometry(half - 0.1, 0.06).translate((half - 0.1) / 2, 0, 0).rotateZ(a).translate(x, spring, z + 0.15), iron);
  }
  k.add(new THREE.RingGeometry(0.62, 0.69, 6, 1, 0, Math.PI).translate(x, spring, z + 0.19), iron);
  k.add(new THREE.RingGeometry(half, half + 0.25, 8, 1, 0, Math.PI).translate(x, spring, z + 0.19), trim);
}

/** Reliéf nad vraty. Vnější zkosení vybíhá z římsy, za lemem je zapuštěné pole. */
function cartouche(k: TowerKit, x: number): void {
  const edge = [[0,-.69],[.54,-.27],[.65,.27],[.35,.61],[-.35,.61],[-.65,.27],[-.54,-.27]];
  const ring = (scale: number, depth: number) => edge.map(([u,v]) => [x+u*scale,6.08+v*scale,RISALIT+depth]);
  const back = ring(1,.74), rim = ring(.88,.885), field = ring(.66,.83);
  const bevel = (a: number[][], b: number[][]) => a.map((p,i) => {
    const j = (i+1)%a.length;
    return [...p,...a[j],...b[j],...b[i]];
  });
  quads(k,bevel(back,rim),trim);
  quads(k,bevel(rim,field),statue);
  const face = field.flatMap((p,i) => [...p,...field[(i+1)%field.length],x,6.08,RISALIT+.86]);
  const g = new THREE.BufferGeometry().setAttribute('position',new THREE.Float32BufferAttribute(face,3));
  g.computeVertexNormals();
  k.add(g,plinth);
}

/** portál s polokruhovými vraty a dvojicemi atlantů po stranách */
function portal(k: TowerKit, x: number): void {
  doorway(k, x);
  slab(k, x, RISALIT + 0.35, 7, 0.9, 5.6, 6.1, trim);
  if (!k.lod) {
    // Šestiboké tělo s hladkými normálami, zúžením nad patkou a vytaženým hrdlem.
    const profile = [[.38,0],[.19,.25],[.48,.67],[.29,1.02],[.41,1.17]];
    for (const side of [-1,1]) {
      const vase = new THREE.LatheGeometry(profile.map(([r,h]) => new THREE.Vector2(r,h)),6);
      k.add(vase.scale(1,1,.8).translate(x+side*2.6,6.1,RISALIT+.38),trim);
    }
    cartouche(k,x);
  }
  for (const e of [-1, 1]) { // dvojice atlantů na společném soklu s hlavicí
    const mid = x + e * 2.6;
    slab(k, mid, RISALIT + 0.3, 1.65, 0.7, -k.under, 1.6, plinth);
    slab(k, mid, RISALIT + 0.35, 1.8, 0.8, 4.65, 5.05, trim);
    if (k.lod) { slab(k, mid, RISALIT + 0.3, 1.45, 0.45, 1.6, 4.65, statue); continue; }
    for (const o of [-0.43, 0.43]) atlas(k, mid + o);
  }
}

/** socha na atice: zblízka roucho, ramena, hlava a zdvižená paže, v LOD1 silueta s hlavou */
function figure(k: TowerKit, x: number, z: number, y: number): void {
  if (k.lod === 2) { k.spire(x, z, 0.42, 4, y, y + 1.9, statue); return; }
  if (k.lod === 1) {
    // Objem i při pohledu ze dvora: trojboké roucho a čtyřstěn hlavy.
    k.add(new THREE.CylinderGeometry(.24,.43,1.56,3,1,true).translate(x,y+.78,z),statue);
    k.add(new THREE.TetrahedronGeometry(.32).translate(x,y+1.71,z),statue);
    return;
  }
  const outer = Math.abs(x) > 24 || Math.abs(x) === 15;
  const e = (x > 0 ? 1 : -1) * (outer ? -1 : 1);
  torso(k, x, z, y, [[0.36, 0], [0.2, 0.8], [0.32, 1.33], [0.07, 1.55]], 3);
  k.add(new THREE.OctahedronGeometry(0.2).scale(1, 1.15, 1).translate(x, y + 1.68, z + 0.05), statue);
  limb(k, new THREE.Vector3(x + e * 0.15, y + 1.22, z + 0.08), new THREE.Vector3(x + e * 0.62, y + (outer ? 1.04 : x === 0 ? 1.82 : 1.57), z + (outer ? 0.31 : 0.08)), 0.11);
}

export function clamGallas(k: TowerKit): void {
  const low = -k.under, mid = FRONT - DEPTH / 2;
  // křídlo se střechou a tři rizality
  k.box(0, mid, 2 * HALF, DEPTH, low, EAVES, wall);
  k.hipRoof(0, mid - 0.3, 2 * HALF, DEPTH - 0.6, 2 * HALF - DEPTH, EAVES, EAVES + 4, tiles);
  for (const x of PORTALS) {
    const w = PAVILION_W;
    k.box(x, RISALIT - 3, w, 6, low, ATTIC, wall);
    k.box(x, RISALIT - 3, w + 0.6, 6.6, ATTIC - 0.6, ATTIC, trim);
    if (k.lod < 2) k.box(x, RISALIT - 0.15, w, 0.3, ATTIC, ATTIC + 1.1, trim);
  }
  k.box(0, RISALIT - 1, 2 * CENTRE, 2, low, ATTIC - 1.6, wall);
  k.box(0, RISALIT - 1, 2 * CENTRE + 0.5, 2.5, ATTIC - 1.6, ATTIC - 1, trim);
  quads(k, [[-CENTRE, ATTIC - 1, RISALIT, 0, ATTIC - 1, RISALIT, 0, APEX, RISALIT, -CENTRE, ATTIC - 1, RISALIT],
    [0, ATTIC - 1, RISALIT, CENTRE, ATTIC - 1, RISALIT, CENTRE, ATTIC - 1, RISALIT, 0, APEX, RISALIT]], wall);
  // kolize: líc křídel, před něj vystupující rizality a sokly atlantů u portálů
  const solid = (x0: number, x1: number, z1: number, top: number): void => { k.wall([x0, FRONT - 0.4, x1, FRONT - 0.4, x1, z1, x0, z1], top); };
  solid(-HALF, HALF, FRONT, EAVES);
  for (const c of [0, ...PORTALS]) { const h = c ? PAVILION_W / 2 : CENTRE; solid(c - h, c + h, RISALIT, EAVES); }
  for (const c of PORTALS) for (const e of [-1, 1]) solid(c + e * 1.75, c + e * 3.45, RISALIT + 0.65, 4.7);
  figure(k, 0, RISALIT - 0.3, APEX - 0.1); // vrchol siluety i z dálky
  if (k.lod === 2) return;

  if (!k.lod) { windows(k); rustication(k); }
  for (const x of PORTALS) portal(k, x);
  // římsy nad přízemím a pod hlavním patrem, hlavní římsa a balustráda křídel
  for (const e of [-1, 1]) {
    const x = e * (PAVILION + CENTRE) / 2, w = PAVILION - CENTRE;
    slab(k, x, FRONT + 0.15, w, 0.3, EAVES - 0.6, EAVES, trim);
    k.box(x, FRONT, w, 0.25, EAVES, EAVES + 1.2, trim);
    slab(k, x, FRONT + 0.08, w, 0.2, 5.4, 5.9, trim);
  }
  slab(k, 0, RISALIT + 0.08, 2 * CENTRE, 0.2, 5.4, 5.9, trim);
  for (const [y0, y1] of [[5.4, 5.9], [10.2, 10.55], [EAVES - 0.6, EAVES]]) {
    k.box(-HALF - 0.1, SIDE_Z, 0.2, SIDE_D, y0, y1, trim);
    for (const x of PORTALS) slab(k, x, RISALIT + 0.08, PAVILION_W, 0.2, y0, y1, trim);
  }
  if (!k.lod) {
    const field: number[][] = [];
    pane(field, { u: -1.5, y0: 11.4, y1: 16, w: 0, face: -HALF, side: true }, 0, 11.4, 16, 3.6, 0.05);
    quads(k, field, trim);
  }
  // vysoké pilastry rizalitů od hlavního patra k římse
  for (const x of [-6.3, -2.05, 2.05, 6.3]) slab(k, x, RISALIT + 0.12, 0.7, 0.25, 10.2, ATTIC - 1.6, trim);
  for (const c of PORTALS) for (const o of [-3.4, -2.2, 2.2, 3.4]) slab(k, c + o, RISALIT + 0.12, 0.6, 0.25, 10.6, ATTIC - 0.6, trim);
  for (const x of [-CENTRE + 0.4, CENTRE - 0.4]) figure(k, x, RISALIT - 0.3, ATTIC - 1);
  for (const c of PORTALS) for (const o of [-3.3, 0, 3.3]) figure(k, c + o, RISALIT - 0.2, ATTIC + 1.1);
  for (const e of [-1, 1]) for (const x of [9.6, 15]) figure(k, e * x, FRONT, EAVES + 1.2);
}
