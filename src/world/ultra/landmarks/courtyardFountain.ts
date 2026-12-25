// II. nádvoří Pražského hradu v Ultra (#1411): Kohlova kašna, studna s kovanou klecí a sv. Petr a Pavel na kapli sv. Kříže.
// Rozměry a kolize drží běžný model (castle/courtyardModels.ts), sochy jsou ze sady `nadvori2`. Zdroje v docs/ultra-hrad.md.
// Císařská iniciála a znak na nádrži chybějí, kartuše je prázdná.
import * as THREE from 'three';
import { KOHL, SAINTS, WELL, basinRing } from '../../castle/courtyardModels';
import { CHAPEL_NICHE } from '../../castle/castlePlan';
import { GOLD } from './gothic';
import { KIND, LAYER, at, ngon, roundArch, square, type Mason, type P2, type Profile, type Stone } from './mason';
import { leaf, lettering, star, turned, volute } from './ornament';
import { place, type Statues } from './statues';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const STONE: Stone = { color: '#877b68', soot: 0.34, rough: 0.9 }, CAP: Stone = { color: '#786d5c', soot: 0.42, rough: 0.9 }, STEP: Stone = { color: '#857b6b', kind: KIND.ashlar, soot: 0.26, rough: 0.86 };
const FIGURE: Stone = { color: '#8d816d', soot: 0.3, rough: 0.88 }, WATER: Stone = { color: '#2d3a35', kind: KIND.paint, rough: 0.06 };
const JET: Stone = { color: '#c6d3d8', kind: KIND.jet, rough: 0.12 };
const IRON: Stone = { color: '#26282a', kind: KIND.paint, metal: 0.45, rough: 0.55 }, SAINT: Stone = { color: '#5d4f40', kind: KIND.paint, metal: 0.2, rough: 0.55 };

const PLASTER: Stone = { color: '#ddd8ca', layer: LAYER.stucco, rough: 0.92, soot: 0.06, shade: 0.8, ao: 0.82 }, NICHE: Stone = { ...PLASTER, color: '#c9c4b5' };
/** osa soch před lícem zdi: patka stojí z větší části ve výklenku */
const STAND = 0.16;

const ring = (r: number, n = 96): P2[] => { const f = basinRing(r, n); return Array.from({ length: n }, (_, i) => [f[i * 2], f[i * 2 + 1]] as P2); };
/** socha zblízka plná, dál zjednodušená */
const figure = (m: Mason, st: Statues, id: string, f: THREE.Matrix4, s: Stone): void => { m.fine(() => place(m, st, id, f, s)); m.far(() => place(m, st, `${id}~`, f, s)); };
const size = (f: THREE.Matrix4, k: number, x = k): THREE.Matrix4 => f.multiply(new THREE.Matrix4().makeScale(x, k, k));

/** kamenná mísa: zespodu vypouklá žebra (kanelury), lem s oblounem, uvnitř hladina */
function bowl(m: Mason, r: number, y: number, h: number, ribs: number, scallop: number): void {
  // [poloměr, výška, síla žeber, zvlnění lemu]; obrys běží zespodu ven přes lem dovnitř
  const P: [number, number, number, number][] = [[0.24, 0, 0, 0], [0.34, 0.03, 0.2, 0], [0.5, 0.11, 0.8, 0], [0.64, 0.23, 1, 0], [0.77, 0.38, 1, 0], [0.87, 0.54, 1, 0], [0.925, 0.67, 0.7, 0], [0.935, 0.72, 0, 0.3], [0.98, 0.76, 0, 0.7], [1.03, 0.82, 0, 1], [1.045, 0.89, 0, 1], [1.02, 0.96, 0, 1], [0.97, 1, 0, 1], [0.92, 0.98, 0, 0.7], [0.89, 0.88, 0, 0.2], [0.8, 0.8, 0, 0], [0.5, 0.74, 0, 0]];
  const seg = ribs * 8, n = P.length, pos: number[] = [], idx: number[] = [];
  for (let i = 0; i <= seg; i++) {
    const a = (i / seg) * Math.PI * 2, rib = Math.abs(Math.cos((a * ribs) / 2)), lip = Math.cos(a * ribs);
    for (const [x, t, k, w] of P) { const q = r * (x + k * 0.055 * (rib - 0.7) + w * scallop * lip); pos.push(q * Math.sin(a), y + t * h - w * scallop * 0.5 * h * lip, q * Math.cos(a)); }
  }
  for (let i = 0; i < seg; i++) for (let j = 0; j + 1 < n; j++) { const a = i * n + j, b = a + n; idx.push(a, b, a + 1, b, b + 1, a + 1); }
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  // šev kruhu má společnou normálu
  const N = g.getAttribute('normal'); for (let j = 0; j < n; j++) { const v = V(N.getX(j) + N.getX(seg * n + j), N.getY(j) + N.getY(seg * n + j), N.getZ(j) + N.getZ(seg * n + j)).normalize(); for (const i of [j, seg * n + j]) N.setXYZ(i, v.x, v.y, v.z); }
  m.mesh(g, null, STONE, true, (i, p) => [Math.atan2(p.x, p.z) * r, (i % n) * 0.06], (p) => { const t = (p.y - y) / h, q = Math.hypot(p.x, p.z) / r; return t < 0.7 ? 0.62 + 0.38 * Math.min(1, Math.max(0, (q - 0.055 * 0.1 - 0.2) / 0.7)) : 1; });
  m.prism(ngon(0, 0, r * 0.9, 32), y + 0.8 * h, y + 0.84 * h, CAP); // dno, vidět je jen v zimě
}

/** proud z chrliče ve směru `a`: vodorovná rychlost `v` (m/s), dopad na hladinu `y1`; tlustší u ústí */
function jet(m: Mason, a: number, r: number, y0: number, y1: number, v: number, w: number): void {
  const T = Math.sqrt((2 * (y0 - y1)) / 9.81), n = 12, k = 5, pos: number[] = [], idx: number[] = [], run: number[] = [0];
  const p = (t: number): [number, number] => [r + v * t, y0 - 4.905 * t * t];
  for (let i = 1; i <= n; i++) { const [b, c] = [p(((i - 1) / n) * T), p((i / n) * T)]; run.push(run[i - 1] + Math.hypot(c[0] - b[0], c[1] - b[1])); }
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * T, [q, y] = p(t), l = Math.hypot(v, 9.81 * t), nx = (9.81 * t) / l, ny = v / l, g = w * (1 + 0.5 * i / n);
    for (let j = 0; j <= k; j++) { const b = (j / k) * Math.PI * 2, out = q + g * Math.cos(b) * nx, side = g * Math.sin(b); pos.push(out * Math.sin(a) + side * Math.cos(a), y + g * Math.cos(b) * ny, out * Math.cos(a) - side * Math.sin(a)); }
  }
  for (let i = 0; i < n; i++) for (let j = 0; j < k; j++) { const b = i * (k + 1) + j, c = b + k + 1; idx.push(b, b + 1, c, c, b + 1, c + 1); }
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  m.mesh(g, null, JET, true, (i) => [a * 5 + (i % (k + 1)) / k, run[Math.floor(i / (k + 1))]]);
}

export function kohlFountain(m: Mason, st: Statues): void {
  const F = KOHL;
  // tři stupně s oblou hranou kopírují obrys nádrže
  [F.steps, F.steps - 0.42, F.steps - 0.84].forEach((r, i) => { const y0 = i * 0.17, y1 = y0 + 0.17; m.prism(ring(r), i ? y0 : -m.under, y1 - 0.05, STEP, false); m.course(ring(r), [[0, 0], [0.035, 0.012], [0.04, 0.03], [0.02, 0.05], [-0.95, 0.05]], y1 - 0.05, STEP); });
  // nádrž: patka, vyduté zdivo s rámem, obruba
  const foot: Profile = [[0.2, 0], [0.2, 0.1], [0.17, 0.14], [0.09, 0.17], [0.07, 0.22], [0, 0.26]], rim: Profile = [[0, 0], [0.03, 0.02], [0.05, 0.06], [0.14, 0.1], [0.17, 0.14], [0.17, 0.22], [0.12, 0.27], [-0.3, 0.27], [-0.34, 0.24], [-0.34, -0.1]];
  m.prism(ring(F.basin - 0.05), 0.4, F.rim - 0.2, STONE, false); m.course(ring(F.basin - 0.05), foot, 0.5, CAP); m.course(ring(F.basin - 0.05), rim, F.rim - 0.27, CAP);
  m.prism(ring(F.basin - 0.33), F.water - 0.15, F.water - 0.1, CAP); // dno, vidět je jen v zimě
  // čtyři pilířky v koutech nádrže s koulí na kuželce
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2, r = (F.basin - 0.05) * 0.965 + 0.02, x = r * Math.sin(a), z = r * Math.cos(a), f = at(x, 0, z, a);
    m.box(x, z, 0.72, 0.6, 0.46, 0.74, CAP, a); m.box(x, z, 0.6, 0.5, 0.74, F.rim - 0.2, STONE, a);
    m.course(square(x, z, 0.62, a), [[0, 0], [0.05, 0.03], [0.09, 0.09], [0.09, 0.17], [0.05, 0.2], [-0.31, 0.2]], F.rim - 0.14, CAP);
    turned(m, x, z, F.rim + 0.05, [[0.23, 0], [0.23, 0.05], [0.17, 0.08], [0.1, 0.17], [0.1, 0.22], [0.17, 0.28], [0.1, 0.33]], CAP, 20); m.ball(x, F.rim + 0.62, z, 0.3, STONE, 28);
    m.fine(() => { for (const e of [-1, 1]) volute(m, f.clone().multiply(at(e * 0.2, 0.92, 0.27)), 0.13, 0.06, CAP, 1.6, e); });
  }
  // kartuše na čtyřech bocích a festony mezi nimi a pilířky
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2, on = (t: number, y: number, out: number): THREE.Matrix4 => { const b = a + t, r = (F.basin - 0.05) * (1 + 0.07 * Math.abs(Math.cos(2 * b)) - 0.035) + out, d = 0.14 * Math.sin(2 * t); return at(r * Math.sin(b), y, r * Math.cos(b), b + d); };
    m.fine(() => {
      place(m, st, 'kartuse', size(on(0, 1.12, 0), 0.92), FIGURE);
      for (const e of [-1, 1]) place(m, st, 'feston', size(on(e * 0.4, 1.2, -0.02), 0.8, 0.95), FIGURE);
    });
  }
  // střední pilíř: odstupněný sokl s nosnými nárožími, dřík s lizénami
  m.prism(square(0, 0, 2.0), F.water - 0.3, 1.86, CAP); m.course(square(0, 0, 2.0), [[0.12, 0], [0.12, 0.2], [0.06, 0.26], [0, 0.3]], F.water - 0.05, CAP); m.course(square(0, 0, 2.0), [[0, 0], [0.04, 0.03], [0.1, 0.07], [0.1, 0.15], [-0.4, 0.17]], 1.84, CAP);
  m.prism(ngon(0, 0, 0.62, 4, Math.PI / 4), 1.98, F.bowl + 0.12, STONE, false);
  for (let i = 0; i < 4; i++) { const a = (i * Math.PI) / 2, x = 0.46 * Math.sin(a), z = 0.46 * Math.cos(a); m.box(x, z, 0.46, 0.2, 1.98, F.bowl - 0.1, STONE, a); m.box(x, z, 0.56, 0.32, 2.0, 2.16, CAP, a); m.box(x, z, 0.56, 0.32, F.bowl - 0.3, F.bowl - 0.1, CAP, a); }
  (['nosic-a', 'nosic-b', 'herkules', 'nosic-b'] as const).forEach((id, i) => { const a = Math.PI / 4 + (i * Math.PI) / 2; figure(m, st, id, size(at(0.76 * Math.sin(a), 2.0, 0.76 * Math.cos(a), a), 1.34, i === 3 ? -1.34 : 1.34), FIGURE); });
  bowl(m, 1.75, F.bowl, 0.78, 32, 0);
  // osm maskaronů pod lemem velké mísy
  for (let i = 0; i < 8; i++) { const a = (i * Math.PI) / 4; m.fine(() => place(m, st, 'maskaron', size(at(1.58 * Math.sin(a), F.bowl + 0.5, 1.58 * Math.cos(a), a).multiply(new THREE.Matrix4().makeRotationX(0.32)), 0.72), FIGURE)); }
  // tritoni nesou horní mísu, na ní čtyři lvi s koulí
  turned(m, 0, 0, F.bowl + 0.5, [[0.52, 0], [0.5, 0.18], [0.3, 0.26], [0.22, 0.6], [0.2, 1.3], [0.27, 1.62]], STONE, 20);
  (['triton-a', 'triton-b', 'triton-a'] as const).forEach((id, i) => { const a = (i * Math.PI * 2) / 3 + 0.4; figure(m, st, id, size(at(0.32 * Math.sin(a), F.bowl + 0.62, 0.32 * Math.cos(a), a), 1.12), FIGURE); });
  bowl(m, 0.98, F.upper, 0.46, 24, 0.022);
  figure(m, st, 'lvi', size(at(0, F.upper + 0.34, 0, 0.3), 0.75), FIGURE);
  // hladiny a proudy: z maskaronů do nádrže, ze lvích tlam do horní mísy; mimo sezónu je LandmarkField nekreslí
  m.part('water', new THREE.Matrix4(), () => {
    m.prism(ring(F.basin - 0.33), F.water - 0.05, F.water, WATER);
    for (const [r, y, h] of [[1.75, F.bowl, 0.78], [0.98, F.upper, 0.46]]) m.prism(ngon(0, 0, r * 0.9, 32), y + 0.86 * h, y + 0.9 * h, WATER);
    for (let i = 0; i < 8; i++) jet(m, (i * Math.PI) / 4, 1.72, F.bowl + 0.42, F.water, 0.85, 0.017);
    for (let i = 0; i < 4; i++) jet(m, (i * Math.PI) / 2 + 0.3, 0.43, F.upper + 0.94, F.upper + 0.41, 0.8, 0.01);
  });
}

export function castleWell(m: Mason): void {
  const W = WELL, oct = (r: number): P2[] => ngon(0, 0, r, 8), P = (r: number, a: number, y: number) => V(r * Math.sin(a), y, r * Math.cos(a)), A = (i: number) => (i + 0.5) * Math.PI / 4;
  // stupeň, roubení s poli a obrubou
  m.prism(oct(W.r + 0.42), -m.under, 0.1, STEP, false); m.course(oct(W.r + 0.42), [[0, 0], [0.03, 0.02], [0, 0.05], [-0.6, 0.05]], 0.1, STEP);
  m.prism(oct(W.r - 0.08), 0.12, W.curb - 0.1, STONE, false); m.course(oct(W.r - 0.08), [[0.12, 0], [0.12, 0.1], [0.08, 0.15], [0, 0.19]], 0.14, CAP); m.course(oct(W.r - 0.08), [[0, 0], [0.04, 0.03], [0.1, 0.07], [0.12, 0.17], [0.07, 0.21], [-0.35, 0.21]], W.curb - 0.21, CAP);
  m.prism(oct(W.r - 0.35), W.curb - 0.06, W.curb - 0.01, { color: '#17181a', kind: KIND.paint, rough: 0.7 });
  const half = (W.r - 0.08) * Math.sin(Math.PI / 8), ap = (W.r - 0.08) * Math.cos(Math.PI / 8);
  m.fine(() => { for (let i = 0; i < 8; i++) m.trim(at(0, 0, 0, i * Math.PI / 4).multiply(at(0, 0.38, ap)), [[half - 0.1, 0], [half - 0.1, 0.3], [0.1 - half, 0.3], [0.1 - half, 0]], [[0, 0], [0.008, 0.02], [0.03, 0.025], [0.05, 0]], CAP, true); });
  // klec: osm prutů, obruče, mříž do poloviny výšky, nad ní prázdné pole
  const R = 1.12;
  for (let i = 0; i < 8; i++) {
    const a = A(i), b = A(i + 1);
    m.rod(P(R, a, W.curb), P(R, a, W.cage), 0.032, IRON, 8); m.fine(() => { m.ball(R * Math.sin(a), W.cage + 0.06, R * Math.cos(a), 0.06, IRON, 10); m.ball(R * Math.sin(a), 2.0, R * Math.cos(a), 0.05, IRON, 8); });
    for (const y of [W.curb + 0.06, 2.0, W.cage - 0.24, W.cage]) m.rod(P(R, a, y), P(R, b, y), 0.022, IRON, 6);
    // žebra cibulové stříšky
    const D: P2[] = [[R, W.cage], [1.13, 3.28], [1.03, 3.52], [0.8, 3.74], [0.52, 3.9], [0.3, 4.06], [0.19, 4.24], [0.16, 4.42]];
    for (let j = 0; j + 1 < D.length; j++) m.rod(P(D[j][0], a, D[j][1]), P(D[j + 1][0], a, D[j + 1][1]), 0.028, IRON, 6);
    m.fine(() => {
      const L = (t: number, y: number) => P(R, a, 0).lerp(P(R, b, 0), t).setY(y), n = 5, y0 = W.curb + 0.08, y1 = 1.98;
      for (let j = -n; j < n; j++) for (const e of [0, 1]) { // křížem kladené pruty oříznuté polem
        const t0 = j / n, t1 = t0 + 1, c0 = Math.max(0, t0), c1 = Math.min(1, t1); if (c1 - c0 < 0.02) continue;
        const y = (t: number) => y0 + (y1 - y0) * (t - t0), q = (t: number) => L(e ? 1 - t : t, y(t)); m.rod(q(c0), q(c1), 0.008, IRON, 4);
      }
      // rozviliny pod obručí a na žebrech
      const f = at(0, 0, 0, (a + b) / 2), g = R * Math.cos(Math.PI / 8);
      for (const e of [-1, 1]) { volute(m, f.clone().multiply(at(e * 0.17, W.cage - 0.12, g)), 0.1, 0.022, IRON, 1.6, e); volute(m, f.clone().multiply(at(e * 0.14, W.cage + 0.15, g)), 0.13, 0.022, IRON, 1.6, -e); }
      volute(m, at(0, 0, 0, a).multiply(at(0, 4.02, 0.51, Math.PI / 2)), 0.17, 0.022, IRON, 1.7, 1); volute(m, at(0, 0, 0, a).multiply(at(0, 3.66, 1.04, Math.PI / 2)), 0.16, 0.022, IRON, 1.6, -1);
    });
  }
  // kovaná kytice na vrcholu
  m.rod(V(0, 4.2, 0), V(0, W.top - 0.12, 0), 0.034, IRON, 8, 0.02); m.ball(0, 4.46, 0, 0.15, IRON, 16, 0.8);
  m.far(() => turned(m, 0, 0, 4.5, [[0.12, 0], [0.4, 0.2], [0.3, 0.55], [0.05, 0.95]], IRON, 8));
  m.fine(() => {
    for (let k = 0; k < 4; k++) for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3 + k * 0.52, y = 4.55 + k * 0.23, f = at(0, y, 0, a); volute(m, f.clone().multiply(at(0, 0.09, 0.21 - k * 0.035, Math.PI / 2)), 0.15 - k * 0.022, 0.02, IRON, 1.7, 1); leaf(m, f.clone().multiply(at(0, 0, 0.05)), 0.1, 0.24, 0.12, IRON); }
    for (let i = 0; i < 8; i++) star(m, at(0, W.top - 0.12, 0, i * Math.PI / 4).multiply(at(0, 0, 0.03)), 0.12, IRON, 8, 0.5);
  });
}

/** nápisy nad výklenky (Mt 16,18 a 1 Kor 15,10), jména na soklech */
const WORDS = [['TU ES PETRUS', 'ET SUPER HANC', 'PETRAM', 'AEDIFICABO', 'ECCLESIAM MEAM'], ['GRATIA DEI', 'SUM ID QUOD SUM', 'ET GRATIA EIUS', 'IN ME VACUA', 'NON FUIT']];
/** úseky závěru kaple s výklenky v rámci Hradu (castlePlan.ts, `apse`): Petr blíž západní straně, Pavel k severu */
const NICHES: [P2, P2][] = [[[-90.31, 27.87], [-92.25, 28.21]], [[-86.21, 29.2], [-88.17, 28.15]]];
/** Vnitřek výklenku: poloviční válec s konchou a dnem; do hloubky a k vrcholu na něj dopadá méně oblohy. */
function shell(m: Mason, f: THREE.Matrix4, hw: number, spring: number, depth: number): void {
  const N = 24, M = 9, pos: number[] = [], idx: number[] = [];
  const rows: P2[] = [[1, 0], [1, spring * 0.5], ...Array.from({ length: M }, (_, j): P2 => [Math.cos((j / (M - 1)) * Math.PI / 2), spring + hw * Math.sin((j / (M - 1)) * Math.PI / 2)])];
  for (const [k, y] of rows) for (let i = 0; i <= N; i++) { const a = Math.PI * (1 - i / N); pos.push(hw * k * Math.cos(a), y, -depth * k * Math.sin(a)); }
  for (let j = 0; j + 1 < rows.length; j++) for (let i = 0; i < N; i++) { const a = j * (N + 1) + i, b = a + N + 1; idx.push(a, a + 1, b + 1); if (j + 2 < rows.length) idx.push(a, b + 1, b); }
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  m.mesh(g, f, NICHE, true, undefined, (v) => 1 - 0.38 * Math.min(1, -v.z / depth) - 0.3 * Math.max(0, (v.y - spring * 0.55) / (spring * 0.45 + hw)));
  const floor = Array.from({ length: N + 1 }, (_, i) => new THREE.Vector2(hw * Math.cos((Math.PI * i) / N), depth * Math.sin((Math.PI * i) / N)));
  m.mesh(new THREE.ShapeGeometry(new THREE.Shape(floor)).rotateX(-Math.PI / 2), f.clone().multiply(at(0, 0.005, 0)), NICHE, false, undefined, () => 0.7);
}

export function holyCrossSaints(m: Mason, st: Statues): void {
  NICHES.forEach(([p, q], i) => {
    const mx = (p[0] + q[0]) / 2 - SAINTS.c[0], mz = (p[1] + q[1]) / 2 - SAINTS.c[1], yaw = Math.atan2(-(q[1] - p[1]), q[0] - p[0]), f = at(mx, 0, mz, yaw), y = SAINTS.foot, g = f.clone().multiply(at(0, y, STAND));
    const o = V(0, 0, 0).applyMatrix4(g);
    // výklenek s konchou a ostěním, vysoký rámec se svorníkem
    const open = roundArch(1.24, 3, 16), tall = roundArch(1.76, 5.1, 16), up = (z: number) => f.clone().multiply(at(0, y, z));
    shell(m, up(0), 0.62, CHAPEL_NICHE.spring - y, CHAPEL_NICHE.depth - 0.1);
    m.trim(up(0.02), [[0.62, 0], ...open.slice(2), [-0.62, 0]], [[0, 0], [0, 0.07], [0.03, 0.09], [0.08, 0.09], [0.1, 0.05], [0.1, 0]], PLASTER);
    m.trim(up(0), [[0.88, -0.1], ...tall.slice(2), [-0.88, -0.1]], [[0, 0], [0, 0.05], [0.04, 0.08], [0.1, 0.08], [0.12, 0.04], [0.12, 0]], PLASTER);
    const key = V(0, 0, 0.1).applyMatrix4(f); m.box(key.x, key.z, 0.24, 0.16, y + 5.92, y + 6.26, PLASTER, yaw);
    // sokl s volutami a jménem
    m.box(o.x, o.z, 0.86, 0.52, y - 0.01, y + 0.1, SAINT, yaw); m.box(o.x, o.z, 0.66, 0.42, y + 0.1, y + 0.4, SAINT, yaw); m.box(o.x, o.z, 0.8, 0.5, y + 0.4, y + 0.48, SAINT, yaw);
    m.fine(() => { for (const e of [-1, 1]) volute(m, g.clone().multiply(at(e * 0.36, 0.17, 0.2)), 0.09, 0.06, SAINT, 1.6, e); lettering(m, g.clone().multiply(at(0, 0.18, 0.212)), i ? 'S PAULUS' : 'S PETRUS', 0.08, GOLD, 0.16); });
    const id = i ? 'pavel' : 'petr', b = size(g.clone().multiply(at(0, 0.47, 0)), 1.17), s = st.get(id)!;
    figure(m, st, id, b, SAINT);
    m.fine(() => {
      const w = (x: number, yy: number, z: number) => V(x, yy, z).applyMatrix4(b), h = s.marks.head;
      for (let k = 0; k < 24; k++) { const a = (k / 24) * Math.PI * 2, c = ((k + 1) / 24) * Math.PI * 2, t = (v: number) => w(h[0] + 0.15 * Math.sin(v), h[1] + 0.1 - 0.035 * Math.cos(v), h[2] - 0.02 + 0.15 * Math.cos(v)); m.rod(t(a), t(c), 0.009, GOLD, 5); }
      if (!i) { // klíč: dřík, prolamované oko a zub
        const r = s.marks.r, k = b.clone().multiply(at(r[0] - 0.015, r[1] + 0.02, r[2] + 0.045)), P = (x: number, yy: number) => V(x, yy, 0).applyMatrix4(k);
        m.rod(P(0.03, -0.1), P(-0.03, 0.1), 0.009, GOLD, 6); for (const [x, yy] of [[-0.057, 0.12], [-0.017, 0.133], [-0.045, 0.157]]) star(m, k.clone().multiply(at(x, yy, 0)), 0.026, GOLD, 8, 0.75);
        m.rod(P(0.029, -0.095), P(0.077, -0.081), 0.012, GOLD, 4); m.rod(P(0.02, -0.064), P(0.062, -0.052), 0.009, GOLD, 4);
      }
      WORDS[i].forEach((t, k) => lettering(m, f.clone().multiply(at(0, 11.6 - k * 0.26, 0.02)), t, 0.122, GOLD, 0.17));
    });
  });
}
