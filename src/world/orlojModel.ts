// Model Staroměstského orloje (F5 B2) z primitiv: kamenná skříň se stříškou před jižní stěnou radniční věže (místo
// OSM části 481986568, 0–16 m) a fiála nad ní (místo 482235438, 14–25 m), astronomický ciferník, kalendářní deska
// podle Mánesova originálu (1866), dvě okénka s průvodem apoštolů a čtyři pohyblivé figury.
//
// Autorská práva: dnešní apoštolové jsou dílo Vojtěcha Suchardy (1948, † 1968, chránění do konce roku 2038),
// Marnivec a Lakomec vznikli po požáru v květnu 1945 znovu (prague.eu, Alegorické postavy na průčelí) a podobu
// filozofa, hvězdáře a kronikáře u kalendáře upravil po válce také Sucharda. Všechny figury jsou proto jen obecné
// stylizované postavičky z primitiv (roucho, hlava, paže, obecný atribut: zrcátko, měšec, přesýpací hodiny,
// turban, křídla), bez podoby skutečných řezeb. Kalendářní deska je volné dílo Josefa Mánesa († 1871), ciferník
// je astronomická konstrukce (stereografická projekce), obojí jen zjednodušené (barevné plochy, medailony bez
// maleb).
//
// Lokální souřadnice (rámec `orloj` v landmarkRules.TOWERS, stejné natočení jako rámec `townHall`): x podél jižní
// stěny věže (při pohledu na orloj doprava, k východu), z kolmo ven ze stěny (k jihu), y = 0 pata. Pohyblivé díly
// jsou podskupiny s `userData.part` (LandmarkBatches.setPart); jejich počátek je osa otáčení.
import * as THREE from 'three';
import type { TowerKit } from './towerModels';
import { almucantar, eclipticToEquatorial, OBLIQUITY, projR, rayToCircle, LAT } from './orlojLogic';

const GOLD = '#d8b04a';
/** skříň mimo pole orloje (barva těla věže z OSM), pole orloje mezi sloupky, sloupky a konzoly */
const STONE = '#c4b493';
const ZONE = '#75695a';
const FRAME = '#4f463c';
/** zčernalý kámen pole kolem obou desek */
const FIELD = '#5a5146';
const SLATE = '#383b3f';
const DARK = '#1f1c19';
const SKIN = '#c9a07a';
const BONE = '#ddd6c2';

/** rozměry orloje v jeho rámci (m) */
export const ORLOJ = {
  /** líc skříně (z) */
  face: 1.0,
  /** střed astronomického ciferníku a poloměr obratníku Kozoroha (barevné pole o průměru 2,6 m) */
  dialY: 8.6, rCap: 1.3,
  /** kalendářní deska: střed a poloměr; poměr k ciferníku (průměr 0,91, vzdálenost středů 1,26 průměru) je změřený ze dvou fotografií */
  calY: 4.7, rCal: 1.41,
  /** okénka apoštolů: spodní hrana, výška, šířka, vzdálenost středů od osy, střed karuselu (z) */
  winY: 10.6, winH: 1.0, winW: 0.55, winX: 0.675, carouselZ: 0.15,
  /** skříň: rozsah podél stěny (OSM), zadní stěna = jižní stěna věže, okap u líce a hřeben u věže */
  x0: -5.62, x1: 5.68, back: -1.55, eave: 13.1, top: 16,
  /** pole orloje mezi bočními sloupky (tmavší kámen) a hloubka dutin okének (z) */
  zone: 2.45, zIn: -0.65,
  /** fiála nad orlojem (OSM 482235438: kruh r ≈ 1,1 m, 14–25 m) */
  spire: { x: 0.18, z: -0.25, y0: 14, y1: 25 },
};

/** vyložení stříšky nad okénky před líc skříně (m), v obrysu části z OSM */
const HOOD = 0.55;

/** poloměr rovníku na ciferníku (m) */
export const DIAL_RE = ORLOJ.rCap / projR(-OBLIQUITY);

/** pohyblivé díly (jména `userData.part`) */
export const ORLOJ_PARTS = ['sunHand', 'sun', 'moonHand', 'moon', 'zodiac', 'calendar', 'shutterL', 'shutterR', 'carouselL', 'carouselR',
  'deathArm', 'hourglass', 'turkHead', 'miserHead', 'vanityHead'] as const;

const rect = (cx: number, cz: number, w: number, d: number): number[] => [cx - w / 2, cz - d / 2, cx + w / 2, cz - d / 2, cx + w / 2, cz + d / 2, cx - w / 2, cz + d / 2];

/** plochá geometrie z trojúhelníků v rovině z (normála +z, trojúhelníky se otočí proti směru hodinových ručiček) */
function flatTris(pts: number[], z: number): THREE.BufferGeometry {
  const pos: number[] = [];
  for (let i = 0; i < pts.length; i += 6) {
    const [ax, ay, bx, by, cx, cy] = pts.slice(i, i + 6);
    const cr = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    if (Math.abs(cr) < 1e-9) continue;
    if (cr > 0) pos.push(ax, ay, z, bx, by, z, cx, cy, z); else pos.push(ax, ay, z, cx, cy, z, bx, by, z);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const n = new Float32Array(pos.length);
  for (let i = 2; i < n.length; i += 3) n[i] = 1;
  g.setAttribute('normal', new THREE.BufferAttribute(n, 3));
  return g;
}

/** pás šířky w podél lomené čáry [x, y, …] v rovině z */
function ribbon(p: number[], w: number, z: number): THREE.BufferGeometry {
  const t: number[] = [];
  for (let i = 0; i + 3 < p.length; i += 2) {
    const ax = p[i], ay = p[i + 1], bx = p[i + 2], by = p[i + 3];
    const len = Math.hypot(bx - ax, by - ay);
    if (len < 1e-6) continue;
    const nx = (-(by - ay) / len) * (w / 2), ny = ((bx - ax) / len) * (w / 2);
    t.push(ax - nx, ay - ny, bx - nx, by - ny, bx + nx, by + ny, ax - nx, ay - ny, bx + nx, by + ny, ax + nx, ay + ny);
  }
  return flatTris(t, z);
}

const box = (w: number, h: number, d: number, x: number, y: number, z: number) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
/** válec s osou z (kotouč ciferníku) mezi z0 a z1 */
const cylZ = (r: number, z0: number, z1: number, seg: number, x = 0, y = 0, open = false) => new THREE.CylinderGeometry(r, r, z1 - z0, seg, 1, open).rotateX(Math.PI / 2).translate(x, y, (z0 + z1) / 2);
/** svislý (komolý) kužel od y0 do y1 */
const cylY = (rb: number, rt: number, y0: number, y1: number, seg: number, x = 0, z = 0, open = false) => new THREE.CylinderGeometry(rt, rb, y1 - y0, seg, 1, open).translate(x, (y0 + y1) / 2, z);
const ball = (r: number, x: number, y: number, z: number, w = 8, h = 6) => new THREE.SphereGeometry(r, w, h).translate(x, y, z);
/** zploštělá koule (turban, loutna) */
const ellipsoid = (r: number, sx: number, sy: number, sz: number, x: number, y: number, z: number) => new THREE.SphereGeometry(r, 8, 5).scale(sx, sy, sz).translate(x, y, z);
/** končetina délky len z kloubu (ax, ay, az): visí dolů, natočená kolem osy x (záporný úhel = dopředu) */
const limb = (len: number, t: number, rx: number, ax: number, ay: number, az: number) => new THREE.BoxGeometry(t, len, t).translate(0, -len / 2, 0).rotateX(rx).translate(ax, ay, az);
const disc = (r: number, seg: number, x: number, y: number, z: number) => new THREE.CircleGeometry(r, seg).translate(x, y, z);
const ring = (r0: number, r1: number, seg: number, x: number, y: number, z: number) => new THREE.RingGeometry(r0, r1, seg).translate(x, y, z);
/** bod na ciferníku: úhel po směru hodinových ručiček od svislice, vzdálenost od středu */
const polar = (theta: number, r: number): [number, number] => [r * Math.sin(theta), r * Math.cos(theta)];

/** stavitel: meshe do skupiny kitu (sdílené materiály podle barvy) nebo do podskupiny pohyblivého dílu */
class Build {
  constructor(readonly k: TowerKit) {}
  add(geo: THREE.BufferGeometry, color: string, metal = 0, parent: THREE.Object3D | null = null): THREE.Mesh {
    const m = this.k.add(geo, color, metal);
    if (parent) parent.add(m);
    return m;
  }
  /**
   * pohyblivý díl s osou v (x, y, z); `moving` = hýbe se stále (ciferník a kalendář po herních minutách), ostatní
   * díly jsou mimo průvod v klidu (LandmarkBatches je řadí za statickou část, aby se s ní kreslily jedním rozsahem)
   */
  part(name: string, x: number, y: number, z: number, parent: THREE.Object3D = this.k.group, moving = false): THREE.Group {
    const g = new THREE.Group();
    g.userData.part = name;
    if (moving) g.userData.moving = true;
    g.position.set(x, y, z);
    parent.add(g);
    return g;
  }
  /** podskupina (poloha a natočení figury) */
  group(x: number, y: number, z: number, rotY = 0, parent: THREE.Object3D = this.k.group): THREE.Group {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.rotation.y = rotY;
    parent.add(g);
    return g;
  }
}

/**
 * Obecná stylizovaná postavička (výška h, chodidla v počátku, čelem k +z): roucho, ramena, hlava, paže podél těla.
 * Vrací výšku krku (pro hlavu jako pohyblivý díl). `head` = false: hlavu dodá volající.
 */
function figure(b: Build, parent: THREE.Object3D, h: number, robe: string, opts: { head?: boolean; arms?: boolean; skin?: string } = {}): number {
  // pláště bez podstav (spodek stojí na konzole, vršky zakrývá trup a hlava)
  b.add(cylY(0.17 * h, 0.1 * h, 0, 0.62 * h, 8, 0, 0, true), robe, 0, parent);
  b.add(cylY(0.1 * h, 0.075 * h, 0.62 * h, 0.82 * h, 6, 0, 0, true), robe, 0, parent);
  if (opts.arms !== false) for (const s of [-1, 1]) b.add(box(0.05 * h, 0.32 * h, 0.06 * h, s * 0.12 * h, 0.64 * h, 0.01 * h), robe, 0, parent);
  const neck = 0.82 * h;
  if (opts.head !== false) b.add(ball(0.07 * h, 0, neck + 0.06 * h, 0, 6, 4), opts.skin ?? SKIN, 0, parent);
  return neck;
}

/** konzola a stříška nad figurou na průčelí */
function niche(b: Build, x: number, y: number, z: number, h: number, hood = true): void {
  b.add(box(0.5, 0.14, 0.42, x, y - 0.07, z), FRAME);
  if (!hood) return;
  b.add(box(0.52, 0.12, 0.44, x, y + h + 0.25, z), FRAME);
  b.add(new THREE.ConeGeometry(0.34, 0.34, 4).rotateY(Math.PI / 4).translate(x, y + h + 0.48, z - 0.02), FRAME);
}

/** astronomický ciferník: pevné pozadí (den, soumrak, noc, kružnice, hodinové čáry, číselníky) a pohyblivé díly */
function dial(b: Build): void {
  const { face, dialY: Y, rCap } = ORLOJ;
  const lod = b.k.lod, RE = DIAL_RE;
  const zBack = face + 0.05, zField = face + 0.08, zLine = face + 0.11;
  const rOld = rCap + 0.25, rRim = rCap + 0.38;
  // obvod kotouče (čelo zakrývají pole a obruč) a kamenná obruč; z dálky splývají pole do šedomodré
  b.add(cylZ(rRim, face - 0.05, zBack, lod >= 2 ? 16 : 40, 0, Y, true), DARK);
  b.add(ring(rOld, rRim, lod >= 2 ? 16 : 48, 0, Y, zField), FRAME);
  if (lod >= 2) { b.add(disc(rOld, 16, 0, Y, zField), '#5f6f75'); return; }
  // pole dne (nad obzorem), soumraku (do 18° pod obzorem) a noci: pro každý paprsek ze středu (severní pól leží
  // uvnitř obzoru i hranice soumraku) pás [0, obzor], [obzor, soumrak], [soumrak, Kozoroh]
  const hor = almucantar(0), tw = almucantar(-18 * Math.PI / 180);
  const N = lod >= 1 ? 48 : 96;
  const fields: number[][] = [[], [], []];
  const bounds = (th: number) => {
    const rh = Math.min(rCap, RE * rayToCircle(th, hor.cy, hor.r)), rt = Math.min(rCap, RE * rayToCircle(th, tw.cy, tw.r));
    return [0, rh, rt, rCap];
  };
  for (let i = 0; i < N; i++) {
    const t0 = (i / N) * Math.PI * 2, t1 = ((i + 1) / N) * Math.PI * 2;
    const r0 = bounds(t0), r1 = bounds(t1);
    for (let f = 0; f < 3; f++) {
      const [ax, ay] = polar(t0, r0[f]), [bx, by] = polar(t0, r0[f + 1]), [cx, cy] = polar(t1, r1[f + 1]), [dx, dy] = polar(t1, r1[f]);
      fields[f].push(ax, ay, bx, by, cx, cy, ax, ay, cx, cy, dx, dy);
    }
  }
  ['#4d8199', '#a86c40', '#1f2326'].forEach((c, f) => b.add(flatTris(fields[f], zField).translate(0, Y, 0), c));
  // staročeský číselník (šedomodrý prstenec)
  b.add(ring(rCap, rOld, lod >= 1 ? 32 : 64, 0, Y, zField), '#4b5a69');
  if (lod >= 1) return;
  // obratníky a rovník, obzor a hranice soumraku, nestejné (planetní) hodiny 1–11 v poli dne
  const lines: THREE.BufferGeometry[] = [];
  for (const r of [RE * projR(OBLIQUITY), RE, rCap - 0.012]) lines.push(ring(r - 0.012, r + 0.012, 48, 0, 0, zLine));
  for (const c of [hor, tw]) {
    const p: number[] = [];
    for (let i = 0; i <= 96; i++) {
      const th = (i / 96) * Math.PI * 2, r = RE * rayToCircle(th, c.cy, c.r);
      if (r < rCap) p.push(...polar(th, r)); else if (p.length) { lines.push(ribbon(p.splice(0), 0.022, zLine)); }
    }
    if (p.length > 2) lines.push(ribbon(p, 0.022, zLine));
  }
  for (let k = 1; k < 12; k++) {
    const p: number[] = [];
    for (let i = 0; i <= 8; i++) {
      const dec = -OBLIQUITY + (2 * OBLIQUITY * i) / 8;
      const h0 = Math.acos(-Math.tan(LAT) * Math.tan(dec));
      p.push(...polar(-h0 + (k * 2 * h0) / 12, RE * projR(dec)));
    }
    lines.push(ribbon(p, 0.016, zLine));
  }
  // římské číslice (2 × XII, ryska po hodině) a staročeské hodiny 1–24 na šedomodrém prstenci
  for (let i = 0; i < 24; i++) {
    const th = (i / 24) * Math.PI * 2;
    const [ax, ay] = polar(th, rCap - 0.12), [bx, by] = polar(th, rCap - 0.02);
    lines.push(ribbon([ax, ay, bx, by], i % 6 === 0 ? 0.05 : 0.03, zLine));
    const [cx, cy] = polar(th + Math.PI / 24, rCap + 0.06), [dx, dy] = polar(th + Math.PI / 24, rCap + 0.19);
    lines.push(ribbon([cx, cy, dx, dy], 0.07, zLine));
  }
  const merged = lines.map((g) => g.translate(0, Y, 0));
  for (const g of merged) b.add(g, GOLD, 0.9);

  // prstenec zvěrokruhu: průmět ekliptiky (kružnice dotýkající se obratníků), bod s délkou λ leží pod úhlem −α(λ);
  // ručička s hvězdičkou ukazuje jarní bod (λ = 0) = hvězdný čas
  const zod = b.part('zodiac', 0, Y, face, undefined, true);
  const rCan = RE * projR(OBLIQUITY), rho = (rCap + rCan) / 2, zc = (rCap - rCan) / 2;
  b.add(ring(rho - 0.075, rho + 0.075, 64, zc, 0, 0.16), GOLD, 0.9, zod);
  const ticks: number[] = [];
  for (let s = 0; s < 12; s++) {
    for (const [lam, w] of [[s * 30, 0.012], [s * 30 + 15, 0.05]] as const) {
      const eq = eclipticToEquatorial((lam * Math.PI) / 180);
      const [px, py] = polar(-eq.ra, RE * projR(eq.dec));
      const ux = (px - zc) / rho, uy = py / rho;
      ticks.push(...ribbon([px - ux * 0.07, py - uy * 0.07, px + ux * 0.07, py + uy * 0.07], w, 0.17).attributes.position.array);
    }
  }
  const tg = new THREE.BufferGeometry();
  tg.setAttribute('position', new THREE.Float32BufferAttribute(ticks, 3));
  tg.setAttribute('normal', new THREE.Float32BufferAttribute(ticks.map((_, i) => (i % 3 === 2 ? 1 : 0)), 3));
  b.add(tg, '#2b3a63', 0, zod);
  b.add(box(0.025, rCap + 0.12, 0.012, 0, (rCap + 0.12) / 2, 0.19), GOLD, 0.9, zod);
  b.add(new THREE.OctahedronGeometry(0.06).translate(0, rCap + 0.16, 0.19), GOLD, 0.9, zod);
  // ručička Měsíce a Měsíc (polokoule stříbrná a černá; natočení kolem ručičky ukazuje fázi)
  const mh = b.part('moonHand', 0, Y, face, undefined, true);
  b.add(box(0.035, rCap + 0.25, 0.012, 0, (rCap - 0.25) / 2, 0.22), GOLD, 0.9, mh);
  const moon = b.part('moon', 0, Y, face + 0.3, undefined, true);
  b.add(new THREE.SphereGeometry(0.1, 6, 5, Math.PI, Math.PI), '#c9ccd1', 0.9, moon);
  b.add(new THREE.SphereGeometry(0.1, 6, 5, 0, Math.PI), DARK, 0, moon);
  // zlatá ručička se Sluncem a ukazovací rukou na římských číslicích
  const sh = b.part('sunHand', 0, Y, face, undefined, true);
  b.add(box(0.05, rCap + 0.45, 0.014, 0, (rCap - 0.45) / 2, 0.25), GOLD, 0.9, sh);
  b.add(box(0.11, 0.2, 0.03, 0, rCap - 0.05, 0.25), GOLD, 0.9, sh);
  b.add(new THREE.ConeGeometry(0.05, 0.16, 4).translate(0, rCap + 0.13, 0.25), GOLD, 0.9, sh);
  const sun = b.part('sun', 0, Y, face + 0.3, undefined, true);
  b.add(cylZ(0.13, -0.015, 0.015, 16), GOLD, 0.9, sun);
  const rays: number[] = [];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2, da = Math.PI / 12;
    rays.push(...polar(a - da * 0.45, 0.12), ...polar(a + da * 0.45, 0.12), ...polar(a, 0.22));
  }
  b.add(flatTris(rays, 0.01), GOLD, 0.9, sun);
  b.add(cylZ(0.06, 0.05, 0.36, 8, 0, Y), GOLD, 0.9);
}

/** kalendářní deska (Josef Mánes, 1866): rám, ukazatel dne a otočná deska (dny, měsíce, znamení, znak Starého Města) */
function calendar(b: Build): void {
  const { face, calY: Y, rCal } = ORLOJ;
  const lod = b.k.lod;
  // kresba desky je v míře poloměru 1,15 m; K ji zvětší na skutečný
  const r = 1.15, K = rCal / r;
  const n = [28, 22, 12][lod];
  if (lod < 2) { b.add(cylZ(rCal + 0.1, face - 0.05, face + 0.05, n - 6, 0, Y, true), DARK); b.add(ring(rCal, rCal + 0.12, n, 0, Y, face + 0.12), DARK); }
  b.add(ring(rCal + (lod < 2 ? 0.12 : 0), rCal + 0.28, n, 0, Y, face + 0.15), FRAME);
  if (lod >= 1) { b.add(disc(rCal, lod >= 2 ? 12 : 32, 0, Y, face + 0.08), '#a88d52'); return; }
  b.add(flatTris([-0.07, Y + rCal + 0.32, 0.07, Y + rCal + 0.32, 0, Y + rCal + 0.04], face + 0.14), GOLD, 0.9);
  const p = b.part('calendar', 0, Y, face, undefined, true);
  const on = (g: THREE.BufferGeometry, color: string, metal = 0): void => { b.add(g.scale(K, K, 1), color, metal, p); };
  on(disc(r, 48, 0, 0, 0.08), '#b18d3f');
  // dny (pás s rozdělením po měsících a týdnech)
  on(ring(r - 0.13, r - 0.005, 48, 0, 0, 0.1), '#b7c2c4');
  const t: number[] = [];
  for (let d = 0; d < 365; d += 7) {
    const th = (d / 365) * Math.PI * 2;
    t.push(...ribbon([...polar(th, r - 0.13), ...polar(th, r - 0.06)], 0.012, 0.12).attributes.position.array);
  }
  // medailony: malby jsou z dálky tmavé, fialovohnědé, s nádechem ročního období
  const months = ['#5d5468', '#5a4c60', '#584a55', '#55504a', '#525444', '#5a5540', '#685638', '#6a4c3a', '#62433e', '#5c4048', '#523f4e', '#544a60'];
  for (let m = 0; m < 12; m++) {
    const th = (m / 12) * Math.PI * 2;
    t.push(...ribbon([...polar(th, r - 0.13), ...polar(th, r - 0.005)], 0.02, 0.12).attributes.position.array);
    // medailon měsíce (venkovská práce) a menší medailon znamení
    const [mx, my] = polar(th + Math.PI / 12, 0.76);
    on(ring(0.17, 0.2, 12, mx, my, 0.11), GOLD, 0.9);
    on(disc(0.17, 12, mx, my, 0.11), '#8d9188');
    // krajina ve spodní části a postava při práci, natočené hlavou od středu
    const an = th + Math.PI / 12, put = (q: number[]): number[] => q.flatMap((_, i) => i % 2 ? [] : [mx + q[i] * Math.cos(an) + q[i + 1] * Math.sin(an), my - q[i] * Math.sin(an) + q[i + 1] * Math.cos(an)]);
    on(flatTris(put([-0.165, -0.03, -0.12, -0.12, 0.165, 0.01, -0.12, -0.12, 0.12, -0.12, 0.165, 0.01, -0.12, -0.12, 0, -0.168, 0.12, -0.12]), 0.114), months[m]);
    on(flatTris(put([-0.045, -0.09, 0.045, -0.09, 0.005, 0.07, -0.02, 0.055, 0.025, 0.055, 0.025, 0.1, -0.02, 0.055, 0.025, 0.1, -0.02, 0.1]), 0.118), m % 3 ? '#7a3f34' : '#c8b694');
    const [zx, zy] = polar(th + Math.PI / 12, 0.45);
    on(disc(0.09, 8, zx, zy, 0.11), '#7a6030');
    on(disc(0.035, 6, zx, zy, 0.125), GOLD, 0.9);
  }
  const tg = new THREE.BufferGeometry();
  tg.setAttribute('position', new THREE.Float32BufferAttribute(t, 3));
  tg.setAttribute('normal', new THREE.Float32BufferAttribute(t.map((_, i) => (i % 3 === 2 ? 1 : 0)), 3));
  on(tg, '#5a4630');
  // střed se s deskou neotáčí, znak stojí na všech fotografiích svisle
  const mid = (g: THREE.BufferGeometry, color: string, metal = 0): void => { b.add(g.scale(K, K, 1).translate(0, Y, face), color, metal); };
  // znak Starého Města: zlatá hradba se třemi věžemi v červeném poli
  // tmavý střed se zlatým lemem, v něm malý červený štít; hradba je matná, zlatý kov ve stínu výklenku černá
  mid(disc(0.27, 18, 0, 0, 0.11), '#38332f');
  mid(ring(0.25, 0.275, 18, 0, 0, 0.113), GOLD, 0.9);
  mid(flatTris([-0.17, 0.17, -0.17, -0.09, 0.17, 0.17, 0.17, 0.17, -0.17, -0.09, 0.17, -0.09, -0.17, -0.09, 0, -0.2, 0.17, -0.09], 0.116), '#8a3428');
  mid(box(0.27, 0.09, 0.02, 0, -0.055, 0.125), '#dcb965');
  for (const x of [-0.1, 0, 0.1]) mid(box(0.06, x ? 0.12 : 0.17, 0.02, x, x ? 0.045 : 0.07, 0.125), '#dcb965');
}

/** okénka apoštolů: dutiny ve skříni, okenice (pohyblivé díly) a karusely s šesti apoštoly za každým okénkem */
function windows(b: Build): void {
  const { face, winY, winH, winW, winX, carouselZ, eave, zone, zIn } = ORLOJ;
  // přední vrstva pole orloje kolem dutin okének (zadní blok a boky staví body())
  const xs = [-zone, -winX - winW / 2, -winX + winW / 2, winX - winW / 2, winX + winW / 2, zone];
  const fd = face - zIn, fz = (face + zIn) / 2;
  b.add(box(2 * zone, winY + b.k.under, fd, 0, (winY - b.k.under) / 2, fz), FIELD);
  b.add(box(2 * zone, eave - winY - winH, fd, 0, (winY + winH + eave) / 2, fz), FIELD);
  for (let i = 0; i < 6; i += 2) b.add(box(xs[i + 1] - xs[i], winH, fd, (xs[i] + xs[i + 1]) / 2, winY + winH / 2, fz), FIELD);
  const apostleRobes = ['#7b2d26', '#2f4a7a', '#5d6b3a', '#8a6a2f', '#4f3a62', '#2f5f5a', '#8a3f2f', '#3a4f7a', '#6b5a3a', '#5a2f4a', '#3a6a4a', '#7a5a2a'];
  for (const s of [-1, 1]) {
    const cx = s * winX;
    // tmavá zadní stěna dutiny a pozlacený rám okénka
    b.add(box(winW + 0.9, winH + 0.1, 0.04, cx, winY + winH / 2, zIn + 0.03), DARK);
    for (const [w, h, x, y] of [[winW + 0.12, 0.06, cx, winY + winH + 0.03], [winW + 0.12, 0.06, cx, winY - 0.03], [0.06, winH, cx - winW / 2 - 0.03, winY + winH / 2], [0.06, winH, cx + winW / 2 + 0.03, winY + winH / 2]])
      b.add(box(w, h, 0.05, x, y, face + 0.025), GOLD, 0.9);
    // okenice: závěs na vnější straně okénka, otevírá se ven
    const hinge = cx + s * (winW / 2);
    const sh = b.part(s < 0 ? 'shutterL' : 'shutterR', hinge, winY, face + 0.02);
    b.add(box(winW, winH, 0.035, -s * winW / 2, winH / 2, 0), '#2d4f86', 0, sh);
    b.add(box(winW * 0.7, 0.03, 0.04, -s * winW / 2, winH * 0.7, 0.005), GOLD, 0.9, sh);
    // karusel: šest apoštolů čelem ven po obvodu
    const car = b.part(s < 0 ? 'carouselL' : 'carouselR', cx, winY, carouselZ);
    b.add(cylY(0.62, 0.62, -0.04, 0, 8), '#5a4630', 0, car);
    for (let i = 0; i < 6; i++) {
      const phi = (i / 6) * Math.PI * 2;
      const g = b.group(Math.sin(phi) * 0.45, 0, Math.cos(phi) * 0.45, phi, car);
      const neck = figure(b, g, 0.82, apostleRobes[i + (s < 0 ? 0 : 6)]);
      b.add(disc(0.09, 6, 0, neck + 0.06, -0.07), GOLD, 0.9, g);
    }
  }
  // kohout ve výklenku nad okénky
  const ry = winY + winH + 0.32;
  b.add(box(0.36, 0.08, 0.3, 0, ry - 0.04, face + 0.15), FRAME);
  b.add(ball(0.09, 0, ry + 0.1, face + 0.17, 8, 6), GOLD, 0.9);
  b.add(ball(0.05, 0.08, ry + 0.2, face + 0.17, 6, 4), GOLD, 0.9);
  b.add(new THREE.ConeGeometry(0.06, 0.16, 4).rotateZ(0.9).translate(-0.12, ry + 0.17, face + 0.17), GOLD, 0.9);
  b.add(box(0.02, 0.1, 0.02, 0, ry + 0.02, face + 0.17), GOLD, 0.9);
}

/** čtyři pohyblivé alegorické figury vedle ciferníku: vlevo Marnivec a Lakomec, vpravo Smrtka a Turek */
function sideFigures(b: Build): void {
  const { face, dialY } = ORLOJ;
  const y = dialY - 0.85, z = face + 0.2, h = 1.2;
  for (const x of [-2.7, -1.95, 1.95, 2.7]) niche(b, x, y, z - 0.03, h, x !== 1.95);
  const head = (name: string, x: number, neck: number) => b.part(name, x, y + neck, z);
  // Marnivec: zrcátko ve zdvižené ruce, otáčí hlavou
  {
    const g = b.group(-2.7, y, z);
    const neck = figure(b, g, h, '#5f7fa6', { head: false });
    b.add(limb(0.32, 0.055, 0.9 - Math.PI, 0.15, 0.78, 0.02), '#5f7fa6', 0, g);
    b.add(cylZ(0.07, 0.26, 0.29, 10, 0.15, 1.02), '#c9ccd1', 0.9, g);
    const hd = head('vanityHead', -2.7, neck);
    b.add(ball(0.085, 0, 0.07, 0, 6, 5), SKIN, 0, hd);
    b.add(ball(0.09, 0, 0.1, -0.02, 6, 5), '#6b4a2a', 0, hd);
  }
  // Lakomec: měšec v ruce, kývá hlavou
  {
    const g = b.group(-1.95, y, z);
    const neck = figure(b, g, h, '#4d5a3a', { head: false });
    b.add(ball(0.07, 0.15, 0.62, 0.1, 6, 5), GOLD, 0.9, g);
    b.add(box(0.02, 0.9, 0.02, -0.18, 0.45, 0.08), '#4a3826', 0, g);
    const hd = head('miserHead', -1.95, neck);
    b.add(ball(0.085, 0, 0.07, 0, 6, 5), SKIN, 0, hd);
    b.add(cylY(0.09, 0.07, 0.12, 0.2, 8), '#3a2e22', 0, hd);
  }
  // Smrtka: kostra, pravou rukou (blíž k ciferníku) tahá za provaz zvonku nad sebou, v levé přesýpací hodiny
  {
    const g = b.group(1.95, y, z);
    b.add(box(0.05, 0.5, 0.05, -0.06, 0.25, 0), BONE, 0, g);
    b.add(box(0.05, 0.5, 0.05, 0.06, 0.25, 0), BONE, 0, g);
    b.add(box(0.2, 0.08, 0.1, 0, 0.52, 0), BONE, 0, g);
    b.add(box(0.04, 0.3, 0.04, 0, 0.7, -0.02), BONE, 0, g);
    b.add(box(0.24, 0.26, 0.14, 0, 0.8, 0), BONE, 0, g);
    b.add(limb(0.32, 0.04, -1.2, 0.14, 0.92, 0), BONE, 0, g);
    b.add(ball(0.085, 0, 1.03, 0, 6, 5), BONE, 0, g);
    b.add(box(0.1, 0.04, 0.02, 0, 1.02, 0.08), DARK, 0, g);
    const hand = 0.32;
    const hg = b.part('hourglass', 1.95 + 0.14, y + 0.92 - hand * Math.cos(1.2), z + hand * Math.sin(1.2));
    b.add(new THREE.ConeGeometry(0.05, 0.08, 6).translate(0, -0.04, 0), '#d8d2c0', 0, hg);
    b.add(new THREE.ConeGeometry(0.05, 0.08, 6).rotateX(Math.PI).translate(0, 0.04, 0), '#d8d2c0', 0, hg);
    b.add(box(0.12, 0.015, 0.12, 0, -0.085, 0), '#6b4a2a', 0, hg);
    b.add(box(0.12, 0.015, 0.12, 0, 0.085, 0), '#6b4a2a', 0, hg);
    const arm = b.part('deathArm', 1.95 - 0.14, y + 0.92, z);
    b.add(box(0.04, 0.3, 0.04, 0, 0.15, 0.02), BONE, 0, arm);
    b.add(box(0.012, 0.3, 0.012, 0, 0.45, 0.02), '#8a7a5a', 0, arm);
    // zvonek na rameni nad figurou
    b.add(box(0.03, 0.03, 0.34, 1.95 - 0.14, y + h + 0.42, z - 0.12), FRAME);
    b.add(cylY(0.09, 0.04, y + h + 0.24, y + h + 0.4, 8, 1.95 - 0.14, z + 0.02), '#8a6a3a', 0.3);
  }
  // Turek: turban, roucho, loutna v rukou, vrtí hlavou
  {
    const g = b.group(2.7, y, z);
    const neck = figure(b, g, h, '#8a2f2f', { head: false });
    b.add(box(0.26, 0.05, 0.22, 0, 0.6, 0), GOLD, 0.9, g);
    b.add(ellipsoid(0.12, 1, 1, 0.4, 0.02, 0.62, 0.17), '#7a5230', 0, g);
    const hd = head('turkHead', 2.7, neck);
    b.add(ball(0.085, 0, 0.07, 0, 6, 5), SKIN, 0, hd);
    b.add(ellipsoid(0.11, 1, 0.6, 1, 0, 0.15, 0), '#ece6d8', 0, hd);
    b.add(new THREE.ConeGeometry(0.04, 0.08, 6).translate(0, 0.23, 0), '#8a2f2f', 0, hd);
  }
}

/** čtyři obecné sochy vedle kalendáře (filozof, anděl, hvězdář, kronikář) */
function calendarStatues(b: Build): void {
  const { face, calY } = ORLOJ;
  const y = calY - 0.5, z = face + 0.34, h = 1.15;
  ([[-2.18, '#5d2a28'], [-1.72, '#86502f'], [1.74, '#3f6a60'], [2.18, '#5f3a36']] as const).forEach(([x, robe], i) => {
    // sloupek s hlavicí pod sochou, baldachýn s fiálou nad ní
    b.add(cylY(0.075, 0.075, 0, y - 0.1, 3, x, z - 0.06, true), FRAME); b.add(new THREE.CylinderGeometry(0.21, 0.08, 0.42, 6, 1, true).translate(x, y - 0.21, z), FRAME); b.add(new THREE.ConeGeometry(0.24, 0.6, 4, 1, true).translate(x, y + h + 0.42, z - 0.08), FRAME);
    const g = b.group(x, y, z);
    figure(b, g, h, robe);
    if (i === 1) { // archanděl: zlatá křídla, zdvižený meč a světlý štít
      for (const s of [-1, 1]) b.add(new THREE.BoxGeometry(0.2, 0.5, 0.03).rotateZ(-s * 0.4).translate(s * 0.22, 0.95, -0.1), GOLD, 0.9, g);
      b.add(box(0.035, 0.34, 0.02, 0.24, 1.06, 0.12), '#d3d6d2', 0, g); b.add(box(0.15, 0.24, 0.03, 0.1, 0.55, 0.16), '#cfd2cd', 0, g);
    }
    else b.add(box(0.16, 0.2, 0.05, 0, 0.62, 0.14), i === 2 ? '#2b3a63' : '#7a5230', 0, g);
  });
}

/** prohnutá stříška nad okénky (týž obrys jako v Ultra): čelo, měděný hřbet a tmavý podhled s klenbičkou */
function hood(b: Build): void {
  const half: [number, number][] = b.k.lod >= 2 ? [[2.48, 11.74], [1.33, 12.74], [0, 13.58]] : [[2.48, 11.74], [1.94, 12.1], [1.33, 12.74], [0.88, 13.18], [0, 13.58]];
  const top = [...half, ...half.slice(0, -1).reverse().map(([x, y]): [number, number] => [-x, y])];
  const low = 11.62, R = 1.42, n = top.length - 1, z0 = ORLOJ.face, z1 = z0 + HOOD;
  const arc = top.map((_, i): [number, number] => (i === 0 || i === n ? [i ? -2.48 : 2.48, low] : [R * Math.cos(Math.PI * (i - 1) / (n - 2)), low + 1.3 * Math.sin(Math.PI * (i - 1) / (n - 2))]));
  // pás mezi dvěma hranami: a → b podél obrysu, c, d protější hrana; lícem proti směru hodinových ručiček
  const strip = (at: (i: number) => [number[], number[]], from: number, to: number) => {
    const t: number[] = [];
    for (let i = from; i < to; i++) { const [a, d] = at(i), [e, c] = at(i + 1); t.push(...a, ...e, ...c, ...a, ...c, ...d); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(t, 3));
    g.computeVertexNormals();
    return g;
  };
  b.add(strip((i) => [[...top[i], z1], [...arc[i], z1]], 0, n), '#a3926f');
  b.add(strip((i) => [[...top[i], z0], [...top[i], z1]], 0, n), '#5f8374', 0.3);
  b.add(strip((i) => [[...arc[i], z1], [...arc[i], z0]], 0, n), '#4a4a50');
  if (b.k.lod < 2) for (const e of [-1, 1]) b.add(box(0.04, 0.12, HOOD, e * 2.46, 11.68, (z0 + z1) / 2), '#a3926f');
}

/** skříň orloje: zadní blok u stěny věže, sokl, boční sloupky s fiálami, římsa, stříška a fiála nad ní */
function body(b: Build): void {
  const { face, x0, x1, back, eave, top, spire, zone, zIn } = ORLOJ;
  const lod = b.k.lod, u = b.k.under, ym = (eave - u) / 2, h = eave + u;
  // boky skříně v barvě věže, pole orloje: v plném detailu jen zadní blok (přední vrstvu s dutinami staví windows())
  b.add(box(-zone - x0, h, face - back, (x0 - zone) / 2, ym, (back + face) / 2), STONE);
  b.add(box(x1 - zone, h, face - back, (x1 + zone) / 2, ym, (back + face) / 2), STONE);
  if (lod === 0) b.add(box(2 * zone, h, zIn - back, 0, ym, (back + zIn) / 2), STONE);
  else b.add(box(2 * zone, h, face - back, 0, ym, (back + face) / 2), FIELD);
  // stříška: pultová střecha od okapu před lícem k hřebeni u stěny věže
  const shape = new THREE.Shape([new THREE.Vector2(face + 0.3, eave - 0.12), new THREE.Vector2(back, top), new THREE.Vector2(back, eave - 0.12)]);
  // tvar v rovině (z, y), vytažený podél x: otočení o −90° kolem y převede (x, y, z) tvaru na (−z, y, x)
  const roof = new THREE.ExtrudeGeometry(shape, { depth: x1 - x0 + 0.1, bevelEnabled: false }).rotateY(-Math.PI / 2).translate(x1 + 0.05, 0, 0);
  b.add(roof, SLATE, 0.3);
  // sokl a římsa pod stříškou
  b.add(box(2 * zone, 3 + u, 0.06, 0, (3 - u) / 2, face + 0.03), STONE);
  for (const s of [-1, 1]) b.add(box(2.4, 0.2, 0.28, s * 2.5, eave - 0.45, face + 0.14), FRAME);
  // lávka mezi ciferníkem a deskou, podnož desky
  b.add(box(5, 0.22, 0.46, 0, 6.72, face + 0.23), FRAME);
  if (lod < 2) b.add(box(4.5, 0.2, 0.34, 0, 3, face + 0.17), FRAME);
  // dveře pod deskou
  if (lod === 0) b.add(box(0.9, 1.95, 0.05, -0.2, 0.975, face + 0.08), '#4a4038');
  hood(b);
  if (lod < 2) for (const s of [-1, 1]) {
    b.add(box(0.3, 4.6, 0.3, s * zone, 9, face + 0.15), FRAME); b.add(box(0.26, 6.5, 0.26, s * 1.94, 3.25, face + 0.13), FRAME);
    b.add(new THREE.ConeGeometry(0.22, 0.6, 4).rotateY(Math.PI / 4).translate(s * zone, 11.6, face + 0.15), FRAME);
  }
  // fiála nad orlojem: hranolový dřík s římsami, čtyři štítky (vimperky), jehlan s kraby, zlatá makovice
  const sx = spire.x, sz = spire.z, sq = (r: number, y0: number, y1: number, rt = r) => new THREE.CylinderGeometry(rt, r, y1 - y0, 4).rotateY(Math.PI / 4).translate(sx, (y0 + y1) / 2, sz);
  b.add(sq(0.62, spire.y0, 20), ZONE);
  for (const y of [16.6, 18.4, 20]) b.add(sq(0.75, y - 0.12, y + 0.12), FRAME);
  if (lod < 2) for (let i = 0; i < 4; i++) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0, 1.1, 0], 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
    b.add(g.translate(0, 20.1, 0.5).rotateY((i * Math.PI) / 2).translate(sx, 0, sz), FRAME);
  }
  b.add(sq(0.48, 20, spire.y1 - 0.5, 0), ZONE);
  if (lod === 0) for (let i = 0; i < 4; i++) for (const f of [0.25, 0.5, 0.75]) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4, r = 0.48 * (1 - f) * Math.SQRT1_2 + 0.06, yy = 20 + (spire.y1 - 20.5) * f;
    b.add(new THREE.ConeGeometry(0.08, 0.25, 3).translate(sx + Math.cos(a) * r, yy, sz + Math.sin(a) * r), FRAME);
  }
  b.add(new THREE.ConeGeometry(0.1, 0.6, 4).translate(sx, spire.y1 - 0.3, sz), GOLD, 0.9);
  b.k.wall(rect((x0 + x1) / 2, (back + face) / 2, x1 - x0, face - back), top);
}

/** celý orloj do kitu (úroveň detailu `k.lod`: 0 plný, 1 bez figur, rysek a dutin okének, 2 silueta) */
export function orlojModel(k: TowerKit): void {
  const b = new Build(k);
  body(b);
  dial(b);
  calendar(b);
  if (k.lod === 0) { windows(b); sideFigures(b); calendarStatues(b); }
}
