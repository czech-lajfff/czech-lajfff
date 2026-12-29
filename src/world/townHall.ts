// Věž Staroměstské radnice s kaplí a arkýřem (věž zvýšená 1364, kaple Parléřovy huti 1381, ochoz a hodiny 1805–1807).
//
// Rozměry: výška 69,5 m (cs.wikipedia.org, Staroměstská radnice, parametry věže), půdorysy podle OSM (těleso 391354925,
// ochoz 481986574, nárožní věžičky 481986570–573, kaple 321115101, arkýř 482235437). Ostatní výšky jsou odměřené
// z fotografií poměrem k šířce věže a celkové výšce: kordonová římsa 41,5 m, střed hodin 45,2 m, ochoz 48,2–51,2 m,
// hřeben 64,5 m. OSM má ochoz ve 41 m a vrchol v 60 m a těleso věže dostávalo fasádu činžovního domu s řadami oken.
//
// Rámec `townHall` (landmarkRules.TOWERS): +x k náměstí (východ-severovýchod, kaple), +z k orloji, y = 0 dlažba.
import * as THREE from 'three';
import type { TowerKit } from './towerModels';

/** výšky (m) a půdorysy v rámci věže; sdílí je i podrobný model Ultra */
export const TOWNHALL = {
  /** líce tělesa věže */
  x0: -5.65, x1: 5.55, z0: -5.38, z1: 5.4,
  course: 41.5, clock: 45.2, clockR: 1.95, gallery: 48.2, rail: 49.3, eave: 51.2, ridge: 64.5, top: 69.5,
  /** ochoz: poloviční rozměry líce; věžičky v rozích */
  gx: 6.0, gz: 5.8, turretX: 5.65, turretZ: 5.4, turretR: 1.0, turretTop: 60.6,
  /** kaple: východní líc, šířka, parapet a hřeben střechy opřené o věž */
  cx: 9.95, cz0: -5.39, cz1: 5.55, plinth: 6.4, sill: 9.6, chapel: 18.9, chapelRidge: 25.2,
  /** arkýř: střed osmiúhelníku, poloměr, spodek krakorce, okap a vrchol jehlanu */
  ox: 10.05, oz: -0.35, oR: 1.95, corbel: 6.2, oFloor: 8.4, oEave: 19.8, oTop: 30.2,
} as const;
/** obrys kaple od věže k náměstí (nárožní opěráky, bez arkýře) */
export const CHAPEL_PLAN: readonly (readonly [number, number])[] = [[5.47, -5.39], [10.08, -5.39], [10.03, -3.35], [9.75, -3.35], [9.8, 3.4], [10.6, 3.41], [10.59, 5.6], [5.62, 5.5]];

/**
 * Torzo novogotického křídla (OSM 462411198, 18 m a obecná fasáda domu): výšky střechy podle 3D dat IPR (pult 22,8 m
 * u věže, 21 m na severu), římsa průčelí asi 24 m a osy podle fotografií (Wikimedia Commons, kategorie
 * Torso of the Gothic Revival wing of the Old Town Hall in Prague). Obrys kolizí zůstává z OSM.
 */
export const TORSO = {
  x1: 8.8, z0: -5.39, zn: -11.5, top: 24, south: 22.8, north: 21, red: '#74493f', plaster: '#cdc0a3',
  /** okna severní stěny: střed x, spodek, šířka, výška */
  windows: [[4.5, 18.2, 1.0, 1.9], [4.5, 13.2, 1.0, 1.9], [4.2, 7.6, 0.55, 1.1]] as const,
  plan: [-3.8, -12.6, -5.6, -5.4, 9.2, -5.4, 9.2, -6.3, 8.7, -6.2, 8.8, -10.4, 9.3, -10.4, 9.3, -11.4, 8.8, -11.6, 8.8, -13, 7.7, -13, 7.8, -12.5, 7.3, -12.1, 7.4, -11.3, -0.4, -11.5, -1.4, -12, -1.4, -12.5],
} as const;

const STONE = '#a49679', DARK = '#6b6152', SLATE = '#43484a', PANEL = '#b5a67f', DIAL = '#26282c', GLASS = '#211f1d', GOLD = '#d8b04a', TORSO_STONE = '#665e50';

export function townHall(k: TowerKit): void {
  const T = TOWNHALL, near = k.lod === 0, detail = k.lod < 2;
  const w = T.x1 - T.x0, d = T.z1 - T.z0, mx = (T.x0 + T.x1) / 2, mz = (T.z0 + T.z1) / 2;
  const body = [T.x0, T.z0, T.x1, T.z0, T.x1, T.z1, T.x0, T.z1];
  k.box(mx, mz, w, d, -k.under, T.gallery - 0.9, STONE);
  k.wall(body, T.gallery);
  if (detail) {
    // tmavá nároží a jediná kordonová římsa pod hodinami
    for (const x of [T.x0, T.x1]) for (const z of [T.z0, T.z1]) k.box(x - Math.sign(x) * 0.35, z - Math.sign(z) * 0.35, 0.8, 0.8, 19, T.gallery - 0.9, DARK);
    k.box(mx, mz, w + 0.4, d + 0.4, T.course - 0.2, T.course + 0.15, DARK);
  }
  // okna věže v kamenném ostění: k orloji dvě nad sebou, k západu a severu po jednom úzkém (radnice-vez.jpg)
  if (detail) for (const [x, z, nx, nz, y, ww, wh] of [[-0.2, T.z1, 0, 1, 31, 1.15, 3.4], [0.1, T.z1, 0, 1, 18.2, 1, 3], [T.x0, 0.4, -1, 0, 30, 0.7, 2.2], [0.3, T.z0, 0, -1, 30.5, 0.9, 2.6]]) {
    const yaw = Math.atan2(nx, nz);
    const face = (u: number, w: number, y0: number, y1: number, out: number, color: string) =>
      k.add(new THREE.PlaneGeometry(w, y1 - y0).translate(u, (y0 + y1) / 2, out).rotateY(yaw).translate(x, 0, z), color);
    face(0, ww + 0.36, y - 0.18, y + wh + 0.18, 0.08, DARK);
    face(0, ww, y, y + wh, 0.12, GLASS);
    if (near) {
      face(0, 0.08, y, y + wh, 0.15, DARK);
      face(0, ww, y + wh * 0.48, y + wh * 0.48 + 0.08, 0.14, DARK);
    }
  }
  // hodiny na všech čtyřech stranách: světlé pole, tmavý ciferník se zlatým okrajem
  for (const [x, z, a] of [[T.x1, mz, Math.PI / 2], [mx, T.z1, 0], [T.x0, mz, -Math.PI / 2], [mx, T.z0, Math.PI]]) {
    const put = (g: THREE.BufferGeometry, color: string, metal = 0) => k.add(g.rotateY(a).translate(x, 0, z), color, metal);
    if (detail) put(new THREE.BoxGeometry(4.7, T.gallery - T.course - 1.3, 0.16).translate(0, (T.gallery + T.course - 0.9) / 2, 0.08), PANEL);
    const seg = near ? 20 : k.lod === 1 ? 12 : 8;
    put(new THREE.CircleGeometry(T.clockR + 0.12, seg).translate(0, T.clock, 0.18), detail ? GOLD : DIAL, detail ? 0.9 : 0);
    if (!detail) continue;
    put(new THREE.CircleGeometry(T.clockR, seg).translate(0, T.clock, 0.21), DIAL);
    if (near) for (let i = 0; i < 12; i++) put(new THREE.PlaneGeometry(i % 3 ? 0.1 : 0.17, 0.5).translate(0, T.clockR - 0.38, 0.23).rotateZ(i * Math.PI / 6).translate(0, T.clock, 0), PANEL);
  }
  // ochoz: krakorcová římsa, plný parapet, sloupky a střecha; za nimi zdivo o krok zapuštěné
  k.box(0, 0, w + 0.5, d + 0.5, T.gallery - 0.9, T.gallery - 0.4, DARK);
  k.box(0, 0, T.gx * 2, T.gz * 2, T.gallery - 0.4, T.gallery, DARK);
  k.box(0, 0, 9.9, 9.5, T.gallery - 0.2, T.eave + 0.1, detail ? GLASS : DARK);
  k.parapet([-T.gx, -T.gz, T.gx, -T.gz, T.gx, T.gz, -T.gx, T.gz], T.gallery, T.rail, 0.22, STONE);
  if (near) for (let s = 0; s < 4; s++) for (let i = -2.5; i <= 2.5; i++) {
    const u = i * 1.62, x = s % 2 ? (s - 2) * (T.gx - 0.1) : u, z = s % 2 ? u : (s - 1) * (T.gz - 0.1);
    k.add(new THREE.CylinderGeometry(0.17, 0.17, T.eave - T.rail, 4, 1, true).rotateY(Math.PI / 4).translate(x, (T.eave + T.rail) / 2, z), STONE);
  }
  k.box(0, 0, T.gx * 2 + 0.2, T.gz * 2 + 0.2, T.eave - 0.3, T.eave, DARK);
  k.hipRoof(0, 0, T.gx * 2 + 0.3, T.gz * 2 + 0.3, 2.9, T.eave, T.ridge, SLATE, true);
  for (const s of [-1, 1]) {
    k.spire(0, s * 1.35, 0.14, 4, T.ridge - 0.4, T.top - 1.2, '#5f8c7a', 0.3);
    if (detail) k.add(new THREE.OctahedronGeometry(0.42).translate(0, T.top - 2.2, s * 1.35), GOLD, 0.9);
    k.spire(0, s * 1.35, 0.12, 4, T.top - 1.6, T.top, GOLD, 0.9);
  }
  // velké vikýře v horní části střechy
  if (near) for (const [x, z] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) k.box(x * 2.3, z * 3, x ? 1.5 : 2, x ? 2 : 1.5, 58.4, 60.4, SLATE);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.turret(sx * T.turretX, sz * T.turretZ, T.turretR, T.gallery - 1, T.eave + 0.2, T.turretTop, STONE, SLATE);

  // kaple: sokl, zdivo s vysokými lomenými okny, slepá arkatura parapetu, stanová střecha opřená o věž
  const plan = CHAPEL_PLAN.flat();
  k.poly(plan, -k.under, T.chapel, STONE);
  k.wall(plan, T.chapel);
  k.wall([T.ox - 0.6, T.oz - 0.9, T.ox + 1.3, T.oz - 0.9, T.ox + 1.3, T.oz + 0.9, T.ox - 0.6, T.oz + 0.9], T.chapel);
  const roofW = T.cx - T.x1 + 0.9;
  roof(k, T.x1 - 0.1, T.x1 + roofW, T.cz0 - 0.15, T.cz1 + 0.2, T.chapel, T.chapelRidge);
  if (detail) {
    k.box((T.x1 + T.cx) / 2 + 0.1, 0.08, T.cx - T.x1 + 0.35, T.cz1 - T.cz0 + 0.3, T.chapel - 0.25, T.chapel + 0.05, DARK);
    k.box((T.x1 + T.cx) / 2 + 0.1, 0.08, T.cx - T.x1 + 0.35, T.cz1 - T.cz0 + 0.3, T.chapel - 2.1, T.chapel - 1.9, DARK);
    k.box((T.x1 + T.cx) / 2 + 0.1, 0.08, T.cx - T.x1 + 0.4, T.cz1 - T.cz0 + 0.35, T.plinth - 0.2, T.plinth, DARK);
    const chapelWindow = (x: number, z: number, nx: number, nz: number, ww: number) => {
      const wh = 5.2, yaw = Math.atan2(nx, nz);
      k.window(x, z, nx, nz, T.sill, ww, wh, '#333a40');
      const put = (u: number, w: number, y0: number, y1: number, out: number, color: string) =>
        k.add(new THREE.PlaneGeometry(w, y1 - y0).translate(u, (y0 + y1) / 2, out).rotateY(yaw).translate(x, 0, z), color);
      put(0, ww + 0.36, T.sill - 0.18, T.sill, 0.12, DARK);
      for (const e of [-1, 1]) put(e * (ww / 2 + 0.09), 0.18, T.sill, T.sill + wh, 0.08, DARK);
      if (near) {
        put(0, 0.09, T.sill, T.sill + wh + ww * 0.42, 0.15, DARK);
        put(0, ww, T.sill + wh * 0.5, T.sill + wh * 0.5 + 0.08, 0.14, DARK);
      }
    };
    for (const z of [-3.4 + 0.75, 2.45]) chapelWindow(T.cx - 0.12, z, 1, 0, 1.15);
    chapelWindow(8, T.cz1, 0, 1, 1.2);
  }
  // arkýř: pilíř, krakorec, osmiboké těleso s okny a břidlicový jehlan
  k.box(T.ox + 0.1, T.oz, 1.7, 1.9, -k.under, T.corbel, STONE);
  k.prism(T.ox, T.oz, 1.05, 8, T.corbel, T.oFloor, DARK, T.oR);
  k.prism(T.ox, T.oz, T.oR, 8, T.oFloor, T.oEave, STONE);
  if (detail) {
    k.prism(T.ox, T.oz, T.oR + 0.12, 8, T.oFloor - 0.15, T.oFloor + 0.15, DARK);
    k.prism(T.ox, T.oz, T.oR + 0.18, 8, T.oEave - 0.3, T.oEave, DARK);
    const ap = T.oR * Math.cos(Math.PI / 8);
    for (let i = -2; i <= 2; i++) { const a = i * Math.PI / 4, nx = Math.cos(a), nz = Math.sin(a); k.window(T.ox + nx * ap, T.oz + nz * ap, nx, nz, 10.4, 0.95, 5.6); }
  }
  k.spire(T.ox, T.oz, T.oR + 0.35, 8, T.oEave, T.oTop - 1.2, SLATE, 0.3);
  if (detail) k.finial(T.ox, T.oz, T.oTop - 1.5, 0.9);
  torso(k);
}

/** torzo novogotického křídla severně od kaple: červené průčelí o jedné ose, hladký sever a pultová střecha */
function torso(k: TowerKit): void {
  const R = TORSO, xe = R.x1 - 1.4;
  k.poly([-5.6, R.z0, xe, R.z0, xe, R.zn, -0.6, R.zn, -1.4, -12.5, -3.8, -12.6, -4.6, -9.5], -k.under, R.north, R.plaster);
  k.wall([...R.plan], R.top);
  // pochozí střecha po stupních (pult klesá k severu) a koruna průčelí: bez ní by dron propadl do dutého obrysu
  const at = (z: number) => R.south + (R.north - R.south) * (R.z0 - z) / (R.z0 - R.zn), left = (z: number) => -5.5 + (R.z0 - z) * 0.25;
  for (let i = 0, d = (R.z0 - R.zn) / 4; i < 4; i++) {
    const a = R.z0 - i * d, b = i === 3 ? R.zn + 0.02 : a - d;
    k.floor([left(a), a, xe, a, xe, b, left(b), b], at(a));
  }
  k.floor([xe, R.z0, R.x1, R.z0, R.x1, -12.9, 7.75, -12.9, 7.75, -12.4, xe, -12], R.top);
  // pult střechy s trojúhelníkovým bokem a stěnou nad kaplí
  const g = new THREE.BufferGeometry(), a = [-5.6, R.south, R.z0], b = [xe, R.south, R.z0], c = [xe, R.north + 0.03, R.zn], d = [-4.6, R.north + 0.03, R.zn];
  g.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...b, ...c, ...a, ...c, ...d, ...a, ...d, -5.6, R.north, R.z0], 3));
  g.computeVertexNormals();
  k.add(g, SLATE, 0.3);
  // průčelí: celá výška po utržený okraj, dole zbytek další osy
  k.box(R.x1 - 0.7, R.z0 - 3.1, 1.4, 6.2, -k.under, R.top, R.red);
  k.box(R.x1 - 0.7, R.z0 - 6.75, 1.4, 1.1, -k.under, 7.1, R.red);
  if (k.lod >= 2) return;
  const east = (u: number, w: number, y0: number, y1: number, out: number, color: string) => k.add(new THREE.PlaneGeometry(w, y1 - y0).rotateY(Math.PI / 2).translate(R.x1 + out, (y0 + y1) / 2, R.z0 - u), color);
  for (const [u, y0, y1] of [[6.2, 7.1, R.top], [7.3, 0, 7.1]]) k.add(new THREE.PlaneGeometry(1.4, y1 - y0).rotateY(Math.PI).translate(R.x1 - 0.72, (y0 + y1) / 2, R.z0 - u - 0.03), R.plaster);
  k.box(R.x1 - 0.5, R.z0 - 3.1, 1.8, 6.3, R.top - 0.5, R.top + 0.1, TORSO_STONE);
  for (const u of [0.55, 4.95]) east(u, 0.72, 0, 20.5, 0.1, TORSO_STONE);
  for (const [y, w] of [[7.15, 7.3], [12.3, 6.2], [18.1, 6.2]]) east(w / 2, w, y - 0.15, y + 0.15, 0.14, TORSO_STONE);
  for (const [y0, y1, f0, f1] of [[13.45, 16.4, 12.5, 17.8], [18.95, 22.15, 18.25, 23.1]]) { east(2.75, 2.9, f0, f1, 0.05, TORSO_STONE); east(2.75, 1.9, y0, y1, 0.09, GLASS); east(2.75, 0.13, y0, y1, 0.12, STONE); east(2.75, 1.9, y0 + 2, y0 + 2.13, 0.12, STONE); }
  east(2.75, 3, 1.3, 6.5, 0.05, TORSO_STONE);
  k.window(R.x1 + 0.06, R.z0 - 2.75, 1, 0, 1.5, 1.95, 4.1);
  east(2.75, 2.75, 7.5, 10.6, 0.05, TORSO_STONE);
  for (const e of [-0.73, 0.73]) k.window(R.x1 + 0.06, R.z0 - 2.75 + e, 1, 0, 7.75, 0.92, 2.6);
  for (const [x, y, w, h] of R.windows) k.add(new THREE.PlaneGeometry(w, h).rotateY(Math.PI).translate(x, y + h / 2, R.zn - 0.04), GLASS);
}

/** stanová střecha opřená o stěnu věže (x0): valby ke třem stranám, hřeben u stěny */
function roof(k: TowerKit, x0: number, x1: number, z0: number, z1: number, y0: number, y1: number): void {
  const zc = (z0 + z1) / 2, a = [x0, y0, z0], b = [x1, y0, z0], c = [x1, y0, z1], d = [x0, y0, z1], p = [x0, y1, zc - 1.6], q = [x0, y1, zc + 1.6];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...p, ...b, ...b, ...p, ...q, ...b, ...q, ...c, ...c, ...q, ...d], 3));
  g.computeVertexNormals();
  k.add(g, SLATE, 0.3);
}
