// Vlastní modely gotických věží (#45): Staroměstská a Malostranská mostecká věž s branou, Juditina věž, Prašná
// brána, Svatomikulášská městská zvonice, západní věže katedrály sv. Víta a ochoz se střechou Staroměstské radniční
// věže; Týnský chrám (F5 B1): obě věže se štítem průčelí; Velká jižní věž sv. Víta
// (F5 B3); kostel sv. Petra a Pavla na Vyšehradě (vysehradChurch.ts); Staroměstský orloj (F5 B2, model v orlojModel.ts). Všechny jsou historická volná díla. Modely stojí v rámci OSM věže (`TowerSite` v landmarkRules.ts: střed,
// natočení, rozměry) a výšky částí odpovídají OSM building:part (tělo, ochoz, nárožní věžičky, vrchol střechy),
// takže sedí na sousední budovy bez děr a přesahů. Detaily (strmé valbové střechy, fiály, ochozy s parapetem,
// lomené oblouky průjezdů, okna) jsou vlastní.
//
// Model je skupina meshů se sdílenými materiály podle barvy; Landmarks je přesune do dávek památek (ColorBatch:
// barvy vrcholů, žádný nový draw call). Lokální souřadnice: x podél osy rámce, z kolmo, y = 0 pata OSM věže.
// `walls` jsou půdorysy od země (lokální obrysy + výška) pro kolize; průchody bran mezi nimi zůstávají volné.
// Části od země sahají `under` metrů pod patu.
//
// Hrubší úrovně detailu (`TowerKit.lod`, prahy `LOD_DIST.landmarks` ve viewLod.ts): týž model se postaví znovu
// s vyšším `lod` a metody kitu vynechají nebo zjednoduší drobnosti. Siluety (tělo, ochoz, střecha, věžičky, fiály)
// zůstávají, aby přepnutí nebylo vidět:
// - lod 1 (od ~500 m): okna jako obdélníky (2 trojúhelníky místo 24), makovice bez koule (jen hrot se čtyřmi stěnami), parapet ochozu plný pás,
//   lomený oblouk průjezdu ze 4 úseků místo 8,
// - lod 2 (od ~1,4 km): navíc bez parapetů a oken pod 6 m² (okno 1,3 × 3,6 m má v 1,4 km 0,5 × 1,5 px), štíhlé hranoly a jehlany (r ≤ 1,5 m) se čtyřmi
//   stěnami, oblouk ze 2 úseků, bez fiál na opěrácích hlavní věže sv. Víta, prolamovaná helmice jako plný jehlan.
import { industrialPalace, hanauPavilion } from './exhibitionModels';
import * as THREE from 'three';
import { svJakub } from './svJakub';
import { mergeGeos } from './Bridges';
import { TOWERS, VITUS_STONE } from './landmarkRules';
import { WATER_TOWER_MODELS } from './waterTowers';
import { galleryOpenings, judithGable, judithWalls, lesserBridgeFront } from './lesserBridgeTower';
import { bridgeTowerFront } from './bridgeTowerFront';
import { loreta } from './loretaModel';
import { estatesTheatre } from './estatesTheatre';
import { fantaStation } from './fantaStation';
import { stationHall } from './stationHall';
import { agnesConvent } from './agnesConvent';
import { lesserBelfry, mikulas } from './mikulasModel';
import { krizovnici } from './krizovnici';
import { mikulasOldTown } from './mikulasOldTown';
import { belvedere, singingFountain } from './belvedere';
import { castleWell, courtyardGate, holyCrossSaints, kohlFountain } from './castle/courtyardModels';
import { stGeorge } from './stGeorge';
import { jindrisskaTower } from './jindrisskaTower';
import { nationalTheatre } from './nationalTheatre';
import { ludmila } from './ludmila';
import { svProkop } from './svProkop';
import { nationalMuseum } from './nationalMuseum';
import { vysehradChurch } from './vysehradChurch';
import { leopoldGate, taborGate } from './vysehradGates';
import { brickGate } from './brickGate';
import { newTownHall } from './newTownHall';
import { wallenstein } from './wallenstein';
import { schwarzenberg } from './schwarzenberg';
import { kinsky } from './kinsky';
import { stateOpera } from './stateOpera';
import { czernin } from './czernin';
import { tomas } from './tomas';
import { powderTower } from './powderTower';
import { rudolfinum } from './rudolfinum';
import { klementinum } from './klementinum';
import { clamGallas } from './clamGallas';
import { salvator } from './salvator';
import { jubileeSynagogue } from './jubileeSynagogue';
import { spanishSynagogue } from './spanishSynagogue';
import { zofin } from './zofinModel';
import { orlojModel } from './orlojModel';
import { municipalHouse } from './municipalHouse';
import { svIgnac } from './svIgnac';
import { staronovaSynagogue } from './staronovaSynagogue';
import { jewishTownHall, klausSynagogue, maiselSynagogue, pinkasSynagogue } from './josefovSynagogues';
import { strahovMonastery } from './strahovMonastery';
import { charles4Monument, husMonument, svJiriFountain, wenceslasMonument } from './monumentModels';
import { pannaMarieSnezna } from './pannaMarieSnezna';
import { brevnovMargaret } from './brevnovMargaret';
import { emauzy } from './emauzy';
import { stUrsula } from './stUrsula';
import { trinityColumn } from './trinityColumn';
import { marianColumn } from './marianColumn';
import { townHall } from './townHall';
import { stoneBell } from './stoneBell';
import { southTracery } from './castle/southTracery';
import { cathedralButtresses } from './castle/cathedralButtress';
import { grotto, vineyardPavilion } from './grebovka';

const mats = new Map<string, THREE.MeshStandardMaterial>();
/** sdílený materiál podle barvy: metal 0 = matný kámen, 0.3 = břidlice/měď, 0.9 = zlacení (dávky podle odrazivosti) */
function mat(color: string, metal = 0): THREE.MeshStandardMaterial {
  const k = color + metal;
  let m = mats.get(k);
  if (!m) { m = new THREE.MeshStandardMaterial({ color, roughness: metal >= 0.6 ? 0.3 : metal > 0 ? 0.6 : 0.92, metalness: metal }); mats.set(k, m); }
  return m;
}

const SLATE = '#383b3f';
const GOLD = '#d8b04a';
const WINDOW = '#211f1d';

/** plochá normála (každý trojúhelník vlastní vrcholy), bez uv */
function flat(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const n = g.index ? g.toNonIndexed() : g;
  if (n !== g) g.dispose();
  n.deleteAttribute('uv');
  n.computeVertexNormals();
  return n;
}

/** ořízne obrys polorovinou z ≥ z0 (sign 1) nebo z ≤ z0 (sign −1) (Sutherland–Hodgman) */
export function clipZ(p: number[], z0: number, sign: 1 | -1): number[] {
  const out: number[] = [];
  const n = p.length / 2;
  const inside = (z: number) => (z - z0) * sign >= 0;
  for (let i = 0; i < n; i++) {
    const ax = p[i * 2], az = p[i * 2 + 1], bx = p[((i + 1) % n) * 2], bz = p[((i + 1) % n) * 2 + 1];
    if (inside(az)) out.push(ax, az);
    if (inside(az) !== inside(bz)) { const t = (z0 - az) / (bz - az); out.push(ax + (bx - ax) * t, z0); }
  }
  return out;
}

/** obrys zvětšený kolem středu obalového obdélníku o `o` metrů (římsy, pásy) */
function grow(p: number[], o: number): number[] {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i < p.length; i += 2) { x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); z0 = Math.min(z0, p[i + 1]); z1 = Math.max(z1, p[i + 1]); }
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, sx = 1 + (2 * o) / (x1 - x0), sz = 1 + (2 * o) / (z1 - z0);
  return p.map((v, i) => (i % 2 ? cz + (v - cz) * sz : cx + (v - cx) * sx));
}

const rect = (cx: number, cz: number, w: number, d: number): number[] => [cx - w / 2, cz - d / 2, cx + w / 2, cz - d / 2, cx + w / 2, cz + d / 2, cx - w / 2, cz + d / 2];

const windowGeos = new Map<string, THREE.BufferGeometry>();
/** okno s lomeným záklenkem (obdélník + kosočtverec) ve stěně s normálou +z, střed spodní hrany v počátku */
function windowGeo(ww: number, wh: number): THREE.BufferGeometry {
  const k = `${ww}|${wh}`;
  let g = windowGeos.get(k);
  if (!g) {
    const r = new THREE.BoxGeometry(ww, wh, 0.14).translate(0, wh / 2, 0);
    const s = ww / Math.SQRT2;
    const head = new THREE.BoxGeometry(s, s, 0.14).rotateZ(Math.PI / 4).translate(0, wh, 0);
    g = mergeGeos([flat(r), flat(head)]);
    windowGeos.set(k, g);
  }
  return g;
}

/** okno z dálky: obdélník (2 trojúhelníky) v rovině líce okna, výška včetně záklenku */
function windowQuad(ww: number, wh: number): THREE.BufferGeometry {
  const k = `q${ww}|${wh}`;
  let g = windowGeos.get(k);
  if (!g) {
    const h = wh + ww * 0.45;
    g = new THREE.PlaneGeometry(ww, h).translate(0, h / 2, 0.07);
    g.deleteAttribute('uv');
    windowGeos.set(k, g);
  }
  return g;
}

export class TowerKit {
  readonly group = new THREE.Group();
  /** Všechny části do jedné matné dávky (zvětralý kámen, břidlice a patina). */
  matteOnly = false;
  /** jak hluboko pod patu sahají části od země (svah, propad terénu v DMR pod mostem) */
  under = 3;
  /** půdorysy od země pro kolize: lokální obrys a horní hrana (m nad patou) */
  readonly walls: { p: number[]; top: number }[] = [];
  /** pochozí podlahy nad terénem (haly, terasy, schody): lokální obrys a výška nad patou */
  readonly floors: { p: number[]; y: number }[] = [];
  /** půdorysy hran okapu; Josefovské geometrické testy párují každou hranu stěny s krytinou/štítem. */
  readonly roofEaves: { p: number[]; y: number }[] = [];
  /** úroveň detailu: 0 plný model, 1 bez oken a drobností, 2 silueta (viz komentář nahoře) */
  lod = 0;
  /** výška země v lokálním bodě (x, z) nad patou modelu (nastaví Landmarks u přesného modelu; díly, které sledují svah) */
  ground: (x: number, z: number) => number = () => 0;
  /** pochozí rampa nebo terasa modelu: výška nad patou v lokálním bodě, mimo ni nic (Landmarks ji předá kolizím) */
  floorAt?: (x: number, z: number) => number | undefined;
  /** pochozí plocha nad průchodem nebo nad sníženým terénem; `y` = výška nohou nad patou (Infinity: dotaz shora), `reach` její dosah od středu */
  reach = 0;
  crownAt?: (x: number, z: number, y: number) => number | undefined;

  /** počet stěn hranolu nebo jehlanu podle úrovně detailu (štíhlé díly z dálky se čtyřmi stěnami) */
  private sides(r: number, sides: number): number { return this.lod >= 2 && r <= 1.5 ? Math.min(sides, 4) : sides; }

  add(geo: THREE.BufferGeometry, color: string, metal = 0): THREE.Mesh {
    const m = new THREE.Mesh(geo, mat(color, this.matteOnly ? 0 : metal));
    this.group.add(m);
    return m;
  }

  box(cx: number, cz: number, w: number, d: number, y0: number, y1: number, color: string, metal = 0): THREE.Mesh {
    return this.add(new THREE.BoxGeometry(w, y1 - y0, d).translate(cx, (y0 + y1) / 2, cz), color, metal);
  }

  /** pravidelný hranol / komolý jehlan s poloměrem opsané kružnice r; stěny rovnoběžné s osami */
  prism(cx: number, cz: number, r: number, sides: number, y0: number, y1: number, color: string, rTop = r, metal = 0): THREE.Mesh {
    sides = this.sides(Math.max(r, rTop), sides);
    const g = new THREE.CylinderGeometry(rTop, r, y1 - y0, sides, 1, false).rotateY(Math.PI / sides).translate(cx, (y0 + y1) / 2, cz);
    return this.add(flat(g), color, metal);
  }

  /** jehlan (štíhlá střecha věžičky, fiála) */
  spire(cx: number, cz: number, r: number, sides: number, y0: number, y1: number, color: string, metal = 0): THREE.Mesh {
    return this.prism(cx, cz, r, sides, y0, y1, color, 0, metal);
  }

  /** svislé vytažení obrysu (lokální x, z) mezi y0 a y1 */
  poly(p: number[], y0: number, y1: number, color: string): THREE.Mesh {
    const shape = new THREE.Shape();
    for (let i = 0; i < p.length; i += 2) (i ? shape.lineTo(p[i], -p[i + 1]) : shape.moveTo(p[i], -p[i + 1]));
    const g = new THREE.ExtrudeGeometry(shape, { depth: y1 - y0, bevelEnabled: false }).rotateX(-Math.PI / 2).translate(0, y0, 0);
    return this.add(flat(g), color);
  }

  /** stěny tloušťky t podél hran obrysu (parapet ochozu, balustráda) */
  parapet(p: number[], y0: number, y1: number, t: number, color: string): void {
    // z dálky plný pás téhož obrysu (12 trojúhelníků místo 48), z velké dálky nic (1,3 m < 1 px)
    if (this.lod >= 2) return;
    if (this.lod === 1) { this.poly(grow(p, t / 2), y0, y1, color); return; }
    const geos: THREE.BufferGeometry[] = [];
    const n = p.length / 2;
    for (let i = 0; i < n; i++) {
      const ax = p[i * 2], az = p[i * 2 + 1], bx = p[((i + 1) % n) * 2], bz = p[((i + 1) % n) * 2 + 1];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 0.1) continue;
      geos.push(flat(new THREE.BoxGeometry(len + t, y1 - y0, t).rotateY(-Math.atan2(bz - az, bx - ax)).translate((ax + bx) / 2, (y0 + y1) / 2, (az + bz) / 2)));
    }
    this.add(mergeGeos(geos), color);
  }

  /**
   * Valbová střecha nad obdélníkem w × d (střed cx, cz) od okapu y0 po hřeben y1; hřeben délky `ridge` podél x
   * (alongZ: podél z). ridge = 0 je jehlan.
   */
  hipRoof(cx: number, cz: number, w: number, d: number, ridge: number, y0: number, y1: number, color: string, alongZ = false, metal = 0.3): THREE.Mesh {
    this.roofEaves.push({ p: rect(cx, cz, w, d), y: y0 });
    const [hw, hd] = alongZ ? [d / 2, w / 2] : [w / 2, d / 2];
    const r = ridge / 2;
    const pos: number[] = [];
    const P = (u: number, y: number, v: number) => (alongZ ? [cx + v, y, cz + u] : [cx + u, y, cz + v]);
    const tri = (a: number[], b: number[], c: number[]) => {
      // orientace ven: normála od středu střechy
      const n = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).cross(new THREE.Vector3(c[0] - a[0], c[1] - a[1], c[2] - a[2]));
      const out = new THREE.Vector3((a[0] + b[0] + c[0]) / 3 - cx, (a[1] + b[1] + c[1]) / 3 - y0, (a[2] + b[2] + c[2]) / 3 - cz);
      if (n.dot(out) < 0) pos.push(...a, ...c, ...b); else pos.push(...a, ...b, ...c);
    };
    const c00 = P(-hw, y0, -hd), c10 = P(hw, y0, -hd), c11 = P(hw, y0, hd), c01 = P(-hw, y0, hd);
    const r0 = P(-r, y1, 0), r1 = P(r, y1, 0);
    tri(c00, c10, r1); if (r > 0) tri(c00, r1, r0);
    tri(c01, c11, r1); if (r > 0) tri(c01, r1, r0);
    tri(c10, c11, r1); tri(c00, c01, r0);
    tri(c00, c10, c11); tri(c00, c11, c01); // podhled (zespodu u převislých okapů)
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    return this.add(g, color, metal);
  }

  /**
   * Lomený oblouk průjezdu podél osy x (délka len, střed cx): výplň mezi pilíři z0 < z < z1 nad obloukem od patky
   * hs po vrchol apex a horní hranu top (spodní líc tělesa nad průjezdem).
   */
  arch(cx: number, len: number, z0: number, z1: number, hs: number, apex: number, top: number, color: string): THREE.Mesh {
    const a = (z1 - z0) / 2, zc = (z0 + z1) / 2, k = apex - hs;
    const pts: [number, number][] = [[z0, top], [z1, top], [z1, hs]];
    const N = this.lod >= 2 ? 2 : this.lod === 1 ? 4 : 8;
    if (k >= a) {
      // dva kruhové oblouky se středy uvnitř rozpětí (gotický lomený oblouk)
      const c = (k * k - a * a) / (2 * a), R = a + c, phiMax = Math.acos(c / R);
      for (let i = 1; i <= N; i++) { const f = (phiMax * i) / N; pts.push([zc - c + R * Math.cos(f), hs + R * Math.sin(f)]); }
      for (let i = N - 1; i >= 1; i--) { const f = (phiMax * i) / N; pts.push([zc + c - R * Math.cos(f), hs + R * Math.sin(f)]); }
    } else for (let i = 1; i < 2 * N; i++) { const f = (Math.PI * i) / (2 * N); pts.push([zc + a * Math.cos(f), hs + k * Math.sin(f)]); }
    pts.push([z0, hs]);
    const shape = new THREE.Shape();
    pts.forEach(([z, y], i) => (i ? shape.lineTo(-z, y) : shape.moveTo(-z, y)));
    const g = new THREE.ExtrudeGeometry(shape, { depth: len, bevelEnabled: false }).rotateY(Math.PI / 2).translate(cx - len / 2, 0, 0);
    return this.add(flat(g), color);
  }

  /** okno s lomeným záklenkem ve stěně s vnější normálou (nx, nz), spodní hrana ve výšce y; `color` zlatá mříž apod. */
  window(x: number, z: number, nx: number, nz: number, y: number, ww: number, wh: number, color = WINDOW, metal = 0): THREE.Mesh | null {
    // z dálky okno jako obdélník ve stejné rovině, z velké dálky jen velká okna zvonicových pater (≥ 6 m²)
    if (this.lod >= 2 && ww * wh < 6) return null;
    const m = this.add(this.lod >= 1 ? windowQuad(ww, wh) : windowGeo(ww, wh), color, metal);
    m.position.set(x + nx * 0.03, y, z + nz * 0.03);
    m.rotation.y = Math.atan2(nx, nz);
    return m;
  }

  /** okna na čtyřech stěnách hranolu w × d (střed cx, cz) v řadách ys, `cols` oken na stěnu */
  windows4(cx: number, cz: number, w: number, d: number, ys: number[], cols: number, ww: number, wh: number, faces = [0, 1, 2, 3]): void {
    for (const f of faces) {
      const [nx, nz] = [[1, 0], [0, 1], [-1, 0], [0, -1]][f];
      const span = nx ? d : w;
      for (const y of ys) for (let i = 0; i < cols; i++) {
        const u = cols === 1 ? 0 : (i / (cols - 1) - 0.5) * span * 0.5;
        this.window(cx + nx * (w / 2) + (nx ? 0 : u), cz + nz * (d / 2) + (nz ? 0 : u), nx, nz, y, ww, wh);
      }
    }
  }

  /** pozlacená makovice s hrotem (vrchol fiály nebo hřebene) */
  finial(x: number, z: number, y: number, s = 1): void {
    if (this.lod >= 1) { this.add(new THREE.ConeGeometry(0.22 * s, 1.9 * s, 4).translate(x, y + 0.95 * s, z), GOLD, 0.9); return; }
    this.add(new THREE.SphereGeometry(0.28 * s, 8, 6).translate(x, y + 0.25 * s, z), GOLD, 0.9);
    this.add(new THREE.ConeGeometry(0.1 * s, 1.6 * s, 6).translate(x, y + 1.2 * s, z), GOLD, 0.9);
  }

  /** nárožní věžička: krakorec, hranol, jehlan a makovice */
  turret(x: number, z: number, r: number, y0: number, mid: number, y1: number, wall: string, roof: string): void {
    this.prism(x, z, 0.25, 8, y0 - 1.6, y0, wall, r);
    this.prism(x, z, r, 8, y0, mid, wall);
    this.spire(x, z, r * 1.12, 8, mid, y1, roof, 0.3);
    this.finial(x, z, y1 - 0.2, 0.7);
  }

  /**
   * Rotační těleso (báň, cibule, lucerna) z profilu [poloměr, výška] zdola nahoru; stěny rovnoběžné s osami rámce.
   * Z velké dálky se štíhlá tělesa (r ≤ 1,5 m) kreslí se čtyřmi stěnami jako hranoly.
   */
  lathe(profile: [number, number][], sides: number, color: string, metal = 0.3, cx = 0, cz = 0): THREE.Mesh {
    sides = this.sides(Math.max(...profile.map((p) => p[0])), sides);
    // LatheGeometry obíhá od osy +z; posun o π/sides dává stěny kolmo na osy x a z (jako prism)
    const pts = profile.map(([r, y]) => new THREE.Vector2(r, y));
    const g = new THREE.LatheGeometry(pts, sides, Math.PI / sides).translate(cx, 0, cz);
    return this.add(flat(g), color, metal);
  }

  /** trám obdélníkového průřezu t × t mezi body a a b (žebra helmice) */
  beam(a: THREE.Vector3, b: THREE.Vector3, t: number, color: string, metal = 0): THREE.Mesh {
    const d = b.clone().sub(a), len = d.length();
    const g = new THREE.BoxGeometry(t, len, t).translate(0, len / 2, 0);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
    return this.add(flat(g.translate(a.x, a.y, a.z)), color, metal);
  }

  /** ciferník hodin ve stěně s vnější normálou +z: zlatý prstenec a tmavá plocha, střed v (x, y, z) */
  clock(x: number, y: number, z: number, r: number): void {
    const seg = this.lod >= 1 ? 8 : 16;
    if (this.lod < 2) this.add(flat(new THREE.CylinderGeometry(r * 0.86, r * 0.86, 0.1, seg).rotateX(Math.PI / 2).translate(x, y, z + 0.1)), '#26292e');
    this.add(flat(new THREE.CylinderGeometry(r, r, 0.12, seg).rotateX(Math.PI / 2).translate(x, y, z + 0.04)), GOLD, 0.9);
  }

  /**
   * Prolamovaná osmiboká helmice (novogotika): osm žeber na hranách, na každé stěně jednostranná deska s řadami
   * lomených otvorů (skrz je vidět obloha, rubové strany protějších stěn se nekreslí), kraby na
   * žebrech a dva vodorovné pásy. lod 1: otvory jen ve dvou řadách a bez krabů, lod 2: plný jehlan a žebra.
   * `r` poloměr opsané kružnice paty, `rows` počet řad otvorů.
   */
  openSpire(r: number, y0: number, y1: number, color: string, rib: string, rows = 4): void {
    const ct = Math.cos(Math.PI / 8), hw = r * Math.sin(Math.PI / 8), ap = r * ct;
    const apex = new THREE.Vector3(0, y1, 0);
    if (this.lod >= 2) this.spire(0, 0, r * 0.98, 8, y0, y1, color, 0.3);
    const n = this.lod >= 1 ? Math.min(rows, 2) : rows;
    for (let i = 0; i < 8; i++) {
      const phi = (i * Math.PI) / 4;
      const out = new THREE.Vector3(Math.cos(phi), 0, Math.sin(phi));
      const bc = out.clone().multiplyScalar(ap).setY(y0);
      const sv = apex.clone().sub(bc), L = sv.length();
      sv.normalize();
      // báze stěny: u podél paty, s po spádnici, w = u × s ven
      let u = new THREE.Vector3(-out.z, 0, out.x);
      let w = u.clone().cross(sv);
      if (w.dot(out) < 0) { u = u.negate(); w = u.clone().cross(sv); }
      if (this.lod < 2) {
        const shape = new THREE.Shape([new THREE.Vector2(-hw, 0), new THREE.Vector2(hw, 0), new THREE.Vector2(0, L)]);
        // otvory: lomené oblouky v horních 85 % stěny, šířka podle šířky stěny v dané výšce
        for (let k = 0; k < n; k++) {
          const s0 = L * (0.08 + (0.78 * k) / n), sh = (L * 0.78) / n * 0.72;
          const half = hw * (1 - (s0 + sh) / L) * 0.55;
          if (half < 0.12) continue;
          const sr = sh - half * 1.3;
          shape.holes.push(new THREE.Path([new THREE.Vector2(-half, s0), new THREE.Vector2(half, s0), new THREE.Vector2(half, s0 + sr),
            new THREE.Vector2(0, s0 + sh), new THREE.Vector2(-half, s0 + sr)].reverse()));
        }
        // jednostranná deska: otvory i vnitřek helmice ukazují oblohu (rubové strany protějších stěn se nekreslí)
        const g = new THREE.ShapeGeometry(shape);
        g.applyMatrix4(new THREE.Matrix4().makeBasis(u, sv, w).setPosition(bc));
        this.add(flat(g), color, 0.3);
      }
      // žebro na hraně mezi stěnami i a i+1 (roh osmiúhelníku)
      const ca = phi + Math.PI / 8;
      const corner = new THREE.Vector3(Math.cos(ca) * r, y0, Math.sin(ca) * r);
      this.beam(corner, apex.clone().setY(y1 - 0.6), this.lod >= 2 ? 0.3 : 0.36, rib);
      // kraby: drobné výstupky po žebru
      if (this.lod === 0) for (let k = 1; k <= 5; k++) {
        const p = corner.clone().lerp(apex, k / 6.2);
        this.add(new THREE.ConeGeometry(0.2, 0.55, 3).translate(p.x * 1.04, p.y, p.z * 1.04), rib);
      }
    }
    // vodorovné pásy (třetiny výšky)
    for (const f of [0.34, 0.64]) {
      const y = y0 + (y1 - y0) * f, rr = r * (1 - f) + 0.12;
      this.prism(0, 0, rr, 8, y - 0.18, y + 0.18, rib, rr * 0.97);
    }
  }

  /** kolize: obrys od země do výšky top */
  wall(p: number[], top: number): void { this.walls.push({ p, top }); }
  /** pochozí podlaha (obrys se nepřekrývá s místem, kudy se chodí pod ní) */
  floor(p: number[], y: number): void { this.floors.push({ p, y }); }
}

interface BridgeTowerOpts {
  w: number; d: number;
  /** tělo do výšky body, ochoz body..gTop (rozměry gw × gd), atika uvnitř */
  body: number; gTop: number; gw: number; gd: number;
  roof: { w: number; d: number; top: number; ridge: number };
  turret: { r: number; y0: number; top: number };
  /** průjezd podél x: pilíře hloubky pier do výšky top, lomený oblouk od hs po apex */
  gate?: { pier: number; top: number; hs: number; apex: number };
  wall: string; dark: string;
  /** řady oken nad průjezdem */
  win: number[];
}

/** mostecká věž Karlova mostu (Petr Parléř, ~1380; Malostranská napodobuje Staroměstskou, 1464) */
function bridgeTower(k: TowerKit, o: BridgeTowerOpts, front?: typeof bridgeTowerFront): void {
  const { w, d } = o;
  if (o.gate) {
    const g = o.gate, zi = d / 2 - g.pier;
    k.box(0, -(zi + d / 2) / 2, w, g.pier, -k.under, g.top, o.wall);
    k.box(0, (zi + d / 2) / 2, w, g.pier, -k.under, g.top, o.wall);
    k.arch(0, w, -zi, zi, g.hs, g.apex, g.top, o.wall);
    k.box(0, 0, w, d, g.top, o.body, o.wall);
    k.wall(rect(0, -(zi + d / 2) / 2, w, g.pier), g.top);
    k.wall(rect(0, (zi + d / 2) / 2, w, g.pier), g.top);
    // římsa nad průjezdem
    k.box(0, 0, w + 0.24, d + 0.24, g.top - 0.15, g.top + 0.35, o.dark);
  } else {
    k.box(0, 0, w, d, -k.under, o.body, o.wall);
    k.wall(rect(0, 0, w, d), o.body);
    k.box(0, 0, w + 0.24, d + 0.24, 8.6, 9.1, o.dark);
  }
  if (front) front(k, w, d);
  else k.windows4(0, 0, w, d, o.win, 2, 1.1, 2.4);
  // krakorcový pás, podlaha ochozu, parapet s kružbou (tmavé otvory) a atika, ze které roste střecha
  k.box(0, 0, w + 0.3, d + 0.3, o.body - 1.1, o.body - 0.4, o.dark);
  k.box(0, 0, o.gw, o.gd, o.body - 0.4, o.body + 0.3, o.wall);
  k.parapet(rect(0, 0, o.gw - 0.25, o.gd - 0.25), o.body + 0.3, o.body + 1.6, 0.25, o.wall);
  k.box(0, 0, o.roof.w, o.roof.d, o.body, o.gTop, o.wall);
  k.hipRoof(0, 0, o.roof.w + 0.5, o.roof.d + 0.5, o.roof.ridge, o.gTop, o.roof.top, SLATE);
  for (const s of [-1, 1]) k.finial(s * o.roof.ridge / 2, 0, o.roof.top - 0.1, 1.2);
  // malé vikýřové fiály uprostřed stran střechy
  for (const [x, z] of [[o.roof.w / 2, 0], [-o.roof.w / 2, 0], [0, o.roof.d / 2], [0, -o.roof.d / 2]]) {
    k.prism(x * 0.9, z * 0.9, 0.45, 4, o.gTop, o.gTop + 1.4, o.wall);
    k.spire(x * 0.9, z * 0.9, 0.55, 4, o.gTop + 1.4, o.gTop + 3.6, SLATE, 0.3);
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.turret(sx * w / 2, sz * d / 2, o.turret.r, o.turret.y0, o.gTop + 0.6, o.turret.top, o.wall, SLATE);
}

/** po částech lineární převod výšek hotového modelu, půdorys ani počet trojúhelníků se nemění */
function remapHeights(k: TowerKit, steps: [number, number][]): void {
  k.group.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    o.updateMatrix();
    const g = o.geometry = (o.geometry as THREE.BufferGeometry).clone().applyMatrix4(o.matrix), p = g.getAttribute('position'), nr = g.getAttribute('normal'), v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i);
      let j = 1;
      while (j < steps.length - 1 && y > steps[j][0]) j++;
      const [a, b] = steps[j - 1], [c, d] = steps[j];
      const f = (d - b) / (c - a);
      p.setY(i, b + (y - a) * f);
      // šikmé plochy změnily sklon, normála se škáluje převrácenou hodnotou
      if (nr) { v.fromBufferAttribute(nr, i); v.y /= f; v.normalize(); nr.setXYZ(i, v.x, v.y, v.z); }
    }
    o.position.set(0, 0, 0); o.rotation.set(0, 0, 0); o.scale.set(1, 1, 1); o.updateMatrix();
  });
}

/** malostranské věže mají na fotografiích zčernalejší pískovec */
const LESSER_STONE = '#8c7d68', LESSER_DARK = '#6a5d4d';

/** jednotlivé věže: kolize v `walls`, model v `group` (lokální rámec věže) */
export const TOWER_MODELS: Record<string, (k: TowerKit) => void> = {
  industrialPalace,
  hanauPavilion,
  vitusButtress: cathedralButtresses,
  vineyardPavilion,
  grotto,
  ...WATER_TOWER_MODELS,
  fantaStation,
  stationHall,
  nationalTheatre,
  ludmila,
  stUrsula,
  nationalMuseum, rudolfinum,
  agnesConvent,
  krizovnici,
  // OSM: pilíře 0–9 m (hloubka 2,1 m), tělo 9–26, ochoz 26–31 (11,6 × 11,9), nárožní věžičky 24–38, valbová střecha
  // 31–50 (9,2 × 9,3), schodišťová věžička 0–42 m na severní straně
  oldTownBridge(k) {
    bridgeTower(k, { w: 10.99, d: 11.18, body: 26, gTop: 31, gw: 11.62, gd: 11.88, roof: { w: 9.24, d: 9.29, top: 50, ridge: 2.6 },
      turret: { r: 1.0, y0: 24, top: 38 }, gate: { pier: 2.1, top: 9, hs: 4.2, apex: 8.2 }, wall: '#6f6257', dark: '#4a413a', win: [13, 19.5] }, bridgeTowerFront);
    // OSM má ochoz o 5 m níž a hřeben o 4 m výš než 3D data IPR (ochoz 33 m, věžičky 38,4 m, hřeben 46,2 m nad dlažbou)
    remapHeights(k, [[-k.under - 9, -k.under - 9], [4.2, 4.2], [8.2, 10.2], [9, 12.6], [17.1, 21.4], [26, 30.7], [27.6, 33.4], [31, 34], [38, 38.4], [50, 46.2], [52, 50.6]]);
    k.box(-0.11, 6.89, 2.8, 2.6, -k.under, 33.8, '#7b6f61');
    k.hipRoof(-0.11, 6.89, 3.1, 2.9, 0, 33.8, 42, SLATE);
    k.finial(-0.11, 6.89, 41.9, 0.8);
    k.wall(rect(-0.11, 6.89, 2.8, 2.6), 36.5);
  },
  // OSM: věž 0–26 m, ochoz 26–29 (11,1 × 11,5), věžičky 25–36, střecha 29–46 (7,1 × 6,9); oblouk brány 8–12 m mezi
  // věží a Juditinou věží (průjezd z = 6,4–11,6 m v rámci věže) s pilíři 0–8 m
  lesserBridge(k) {
    bridgeTower(k, { w: 10, d: 10.41, body: 26, gTop: 29, gw: 11.11, gd: 11.51, roof: { w: 7.14, d: 6.93, top: 46, ridge: 1.8 },
      turret: { r: 1.0, y0: 25, top: 39 }, wall: LESSER_STONE, dark: LESSER_DARK, win: [12, 18.5] }, lesserBridgeFront);
    galleryOpenings(k, 11.11, 11.51, 26.6); // v parapetu ochozu (26,3–27,6 m)
    k.box(0, 5.8, 9.95, 1.2, -k.under, 8, LESSER_STONE);
    k.box(0, 12.25, 9.95, 1.3, -k.under, 8, LESSER_STONE);
    k.wall(rect(0, 5.8, 9.95, 1.2), 8);
    k.wall(rect(0, 12.25, 9.95, 1.3), 8);
    k.arch(0, 9.95, 6.4, 11.6, 5.3, 7.7, 8, LESSER_STONE);
    k.box(0, 8.8, 9.95, 8.4, 8, 12, LESSER_STONE);
    k.box(0, 8.8, 10.2, 8.6, 7.8, 8.2, LESSER_DARK);
    // cimbuří na obou průčelích brány
    for (const sx of [-1, 1]) for (let z = 5.4; z <= 12.3; z += 1.7) k.box(sx * 4.8, z, 0.35, 0.85, 12, 13, LESSER_STONE);
  },
  // Juditina věž (románská, 2. pol. 12. st.): OSM tělo 0–17 m a valbová střecha 15–29 m
  judith(k) {
    const body = [-3.7, -6.25, -3.8, -5.75, -0.2, -5.35, 3.1, -5.55, 3.1, -6.25, 4.5, -6.05, 4.8, 5.55, -4.7, 5.65, -5.3, -6.35];
    k.poly(body, -k.under, 17, '#9a8c70');
    k.wall(body, 17);
    k.poly(grow(body, 0.15), 16.4, 17, LESSER_DARK);
    k.box(0, 0, 9.9, 0.1, 6, 6.1, LESSER_DARK);
    judithWalls(k, grow(body, 0.04));
    // podbití: střecha přesahuje zeď a bez spodní plochy je zdola vidět obloha
    k.box(-0.25, -0.35, 10.4, 12.3, 16.94, 17, LESSER_DARK);
    k.hipRoof(-0.25, -0.35, 10.4, 12.3, 4.6, 17, 29, SLATE, true);
    k.finial(-0.25, -0.35 - 2.3, 32.2, 0.9);
    k.finial(-0.25, -0.35 + 2.3, 32.2, 0.9);
    judithGable(k);
  },
  // Prašná brána (Matěj Rejsek, 1475; novogotická úprava Josefa Mockera, 1878–1886), viz powderTower.ts
  powder: powderTower,
  // chrám svatého Mikuláše a Svatomikulášská městská zvonice, viz mikulasPlan.ts
  belfry: lesserBelfry,
  mikulas,
  vitusSouth(k) { vitusWestTower(k, 9.64, 9.4); },
  // Týnský chrám: severní věž Eva se štítem průčelí a jižní věž Adam (širší a o 1 m vyšší)
  tynNorth(k) { tynTower(k, 9.84, 8.85, 75.8, [0, 2, 3]); tynGable(k); },
  tynSouth(k) { tynTower(k, 9.77, 9.46, 76.8, [0, 1, 2]); },
  vitusMain(k) { vitusMainTower(k); },
  vysehradChurch, leopoldGate, taborGate, brickGate, newTownHall, wallenstein, schwarzenberg, kinsky, stateOpera, czernin, tomas,
  vitusNorth(k) { vitusWestTower(k, 9.84, 9.97); },
  // radniční věž (1364): tělo 0–41 m zůstává z OSM, y = 0 je jeho střecha. OSM: ochoz 41–44 m (12,2 × 11,7),
  // nárožní arkýřové věžičky 40–52, střecha 44–60 (10,0 × 9,5)
  // Staroměstský orloj (F5 B2): skříň s ciferníkem, kalendářem, okénky apoštolů a figurami (orlojModel.ts)
  orloj: orlojModel,
  // Pomníky (F5 B4): pomník mistra Jana Husa, socha sv. Václava a pomník Karla IV. (monumentModels.ts)
  hus: husMonument,
  wenceslas: wenceslasMonument,
  charles4: charles4Monument,
  staronovaSynagogue,
  pinkasSynagogue,
  klausSynagogue,
  maiselSynagogue,
  jewishTownHall,
  townHall,
  stoneBell,
  loreta,
  jubileeSynagogue,
  estatesTheatre,
  municipalHouse,
  klementinum,
  clamGallas,
  salvator,
  strahovMonastery,
  belvedere, singingFountain, svJiri: svJiriFountain, kohlFountain, castleWell, holyCrossSaints, courtyardGate,
  svProkop,
  svIgnac,
  pannaMarieSnezna,
  brevnovMargaret,
  emauzy,
  spanishSynagogue,
  mikulasOldTown,
  svJakub,
  zofin,
  stGeorge, jindrisskaTower,
  marianColumn,
  trinityColumn,
};

/**
 * Západní věž katedrály sv. Víta (novogotická dostavba Josefa Mockera a Kamila Hilberta, 1873–1929). OSM: hranol
 * 0–40 m, osmiboké zvonicové patro 40–60 (opsaná kružnice 5 m), ochoz 60–65, jehlan 65–85 m, čtyři nárožní
 * fiály 40–55 m.
 */
function vitusWestTower(k: TowerKit, w: number, d: number): void {
  const stone = VITUS_STONE, dark = '#6f6a61', spire = '#5d5a54';
  // nárožní opěráky v rozích obrysu, tělo mezi nimi o 0,4 m zapuštěné
  k.box(0, 0, w - 0.8, d - 0.8, -k.under, 40, stone);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    k.box(sx * (w / 2 - 0.8), sz * (d / 2 - 0.8), 1.6, 1.6, -k.under, 37.5, stone);
    k.hipRoof(sx * (w / 2 - 0.8), sz * (d / 2 - 0.8), 1.6, 1.6, 0, 37.5, 40.5, dark);
  }
  k.wall(rect(0, 0, w, d), 40);
  k.windows4(0, 0, w - 0.8, d - 0.8, [16, 27.5], 1, 1.8, 6.5);
  k.box(0, 0, w - 0.4, d - 0.4, 39.6, 40.3, dark);
  const ap = 4.66, r = ap / Math.cos(Math.PI / 8);
  k.prism(0, 0, r, 8, 40, 60, stone);
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4, nx = Math.cos(a), nz = Math.sin(a);
    k.window(nx * ap, nz * ap, nx, nz, 46, 1.5, 8);
    // fiály na rozích osmibokého patra
    const ca = a + Math.PI / 8;
    k.spire(Math.cos(ca) * r * 0.95, Math.sin(ca) * r * 0.95, 0.4, 4, 59.5, 63.5, dark);
  }
  k.prism(0, 0, r + 0.2, 8, 59.4, 60.2, dark);
  const ap2 = 3.56;
  k.prism(0, 0, ap2 / Math.cos(Math.PI / 8), 8, 60, 65, stone);
  k.spire(0, 0, 2.33 / Math.cos(Math.PI / 8) + 0.2, 8, 65, 85, spire);
  k.finial(0, 0, 84.6, 1.4);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    k.prism(sx * 3.95, sz * 3.95, 0.75, 8, 40, 49, stone);
    k.spire(sx * 3.95, sz * 3.95, 0.85, 8, 49, 55, dark);
  }
}

const TYN_STONE = '#b3a68f', TYN_DARK = '#4d4842', TYN_SLATE = '#33363a';

/**
 * Věž Týnského chrámu (severní 1. pol. 15. st., jižní dokončena 1511). OSM: těleso 0–55 m, nárožní věžičky 53–67 m,
 * osmiboký jehlan helmice 55–80 m, horní věžičky 64–72 m uprostřed stěn helmice. Podle fotografií: světlé pískovcové
 * těleso s tmavými nárožími, římsa s kružbovým zábradlím v ~40 m, zvonicové patro s velkým lomeným oknem, krakorcová
 * římsa a ochoz s kružbovým parapetem; z rohů ochozu vyrůstají tmavé osmiboké věžičky s okénky a štíhlými jehlany,
 * helmice z břidlice má rozšířenou patu a v horním patře čtyři menší věžičky; na všech vrcholech zlaté makovice
 * (hlavní na měděném hrotu). `apex` = vrchol jehlanu helmice, `faces` = stěny bez lodi a štítu (okna).
 */
function tynTower(k: TowerKit, w: number, d: number, apex: number, faces: number[]): void {
  const body = 53.4;
  k.box(0, 0, w, d, -k.under, body, TYN_STONE);
  k.wall(rect(0, 0, w, d), 55);
  // tmavá nároží
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box(sx * (w / 2 - 0.2), sz * (d / 2 - 0.2), 0.5, 0.5, 16, body, TYN_DARK);
  // kordonové římsy, ochoz s kružbovým zábradlím ve 40 m
  for (const y of [18, 29.5]) k.box(0, 0, w + 0.3, d + 0.3, y - 0.3, y + 0.2, TYN_DARK);
  k.box(0, 0, w + 0.9, d + 0.9, 39.4, 40.1, TYN_DARK);
  k.parapet(rect(0, 0, w + 0.7, d + 0.7), 40.1, 41.2, 0.22, TYN_DARK);
  k.windows4(0, 0, w, d, [22], 1, 0.9, 2.4, faces);
  k.windows4(0, 0, w, d, [32.5], 1, 1.2, 3.4, faces);
  k.windows4(0, 0, w, d, [43.5], 1, 1.7, 6.6, faces);
  // krakorcová římsa, podlaha ochozu a parapet
  k.box(0, 0, w + 0.5, d + 0.5, 52.4, body, TYN_DARK);
  k.box(0, 0, w + 0.9, d + 0.9, body, 54, TYN_DARK);
  k.parapet(rect(0, 0, w + 0.7, d + 0.7), 54, 55.3, 0.25, TYN_DARK);
  // nárožní věžičky na krakorcích (OSM 53–67 m), okénka na vnějších stěnách
  const ct = Math.cos(Math.PI / 8);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const x = sx * (w / 2 + 0.1), z = sz * (d / 2 + 0.1), r = 1.0;
    k.prism(x, z, 0.3, 8, 50.6, 52.6, TYN_DARK, r);
    k.prism(x, z, r, 8, 52.6, 58.4, TYN_DARK);
    k.window(x + sx * r * ct, z, sx, 0, 55, 0.35, 1.1);
    k.window(x, z + sz * r * ct, 0, sz, 55, 0.35, 1.1);
    k.prism(x, z, r + 0.12, 8, 58.3, 58.8, TYN_DARK);
    k.spire(x, z, r + 0.05, 8, 58.8, 66.3, TYN_SLATE, 0.3);
    k.finial(x, z, 66.2, 0.8);
  }
  // helmice: rozšířená pata a štíhlý osmiboký jehlan (stěny kolmo na osy rámce)
  const ap = Math.min(w, d) / 2 - 0.35, rb = ap / ct, r1 = rb * 0.79, y1 = 57.5;
  k.prism(0, 0, rb, 8, 54.6, y1, TYN_SLATE, r1, 0.3);
  k.spire(0, 0, r1, 8, y1, apex, TYN_SLATE, 0.3);
  k.wall(rect(0, 0, 4.4, 4.4), 63);
  k.wall(rect(0, 0, 1.6, 1.6), 71);
  // horní věžičky uprostřed stěn helmice (OSM 64–72 m, 2,1 m od osy), vysazené na krakorcích
  const off = r1 * (1 - (64 - y1) / (apex - y1)) * ct + 0.15;
  for (const [nx, nz] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
    const x = nx * off, z = nz * off, r = 0.7;
    k.prism(x, z, 0.25, 8, 62.6, 64.2, TYN_DARK, r);
    k.prism(x, z, r, 8, 64.2, 67.2, TYN_DARK);
    k.window(x + nx * r * ct, z + nz * r * ct, nx, nz, 65.2, 0.3, 0.9);
    k.prism(x, z, r + 0.1, 8, 67.1, 67.5, TYN_DARK);
    k.spire(x, z, r + 0.05, 8, 67.5, 72, TYN_SLATE, 0.3);
    k.finial(x, z, 71.9, 0.6);
  }
  // měděný hrot a hlavní makovice (severní věž do 80 m, jižní do 81 m)
  k.prism(0, 0, 0.14, 6, apex - 0.6, apex + 2, '#7d9a8a', 0.12, 0.3);
  k.finial(0, 0, apex + 2, 1.1);
}

/**
 * Západní průčelí a štít mezi věžemi (v modelu severní věže, lokální rámec severní věže): stěna průčelí, ochoz s kružbovým
 * zábradlím ve 40 m, trojúhelníkový štít se slepými kružbami, fiálami na obou svazích, zlatou mandorlou Panny Marie
 * a křížem na vrcholu. Štít stojí 0,35 m před západní stěnou lodi (OSM 455314032, okap 43,5 m, hřeben 48 m), stěna
 * průčelí ji kryje (loď je v dlaždicích naruby, obrys po směru hodinových ručiček).
 */
function tynGable(k: TowerKit): void {
  const n = TOWERS.find((t) => t.key === 'tynNorth')!, s = TOWERS.find((t) => t.key === 'tynSouth')!;
  // střed jižní věže v rámci severní (osa x podél a, z kolmo)
  const dx = s.c[0] - n.c[0], dz = s.c[1] - n.c[1], ca = Math.cos(n.a), sa = Math.sin(n.a);
  const sv = -dx * sa + dz * ca;
  const z0 = n.d / 2, z1 = sv - s.d / 2, zc = (z0 + z1) / 2, span = z1 - z0;
  const front = -n.w / 2 - 0.35, depth = 1.4, yb = 40.1, ye = 42, ya = 54;
  // průčelí lodi mezi věžemi od země po ochoz (západní stěnu lodi z OSM kryje): kordonové římsy jako na věžích,
  // velké lomené okno nad portálem (portál zakrývá Týnská škola)
  k.box(-n.w / 2 + 0.4, zc, 1.5, span, -k.under, yb, TYN_STONE);
  k.wall(rect(-n.w / 2 + 0.4, zc, 1.5, span), yb);
  for (const y of [18, 29.5]) k.box(-n.w / 2 + 0.25, zc, 1.5, span, y - 0.3, y + 0.2, TYN_DARK);
  // Vysoké západní okno je vidět nad střechou školy; vrchol záklenku končí pod ochozem.
  if (k.lod > 0) k.window(front, zc, -1, 0, 30, 4.4, 6.7, '#393534');
  else {
    // Místo dvou překrývajících se kvádrů okna jen jeho čelní líc. Tři lancety
    // nechávají mezi skly světlé pruty a v záklenku drobnou rozetu.
    const inset = (outline: number[][], color: string, offset: number) => {
      const shape = new THREE.Shape(outline.map(([u, h]) => new THREE.Vector2(u, h)));
      k.add(new THREE.ShapeGeometry(shape).rotateY(-Math.PI / 2).translate(front - offset, 30, zc), color);
    };
    inset([[-2.2, 0], [2.2, 0], [2.2, 6], [1.65, 7.2], [0, 8.7], [-1.65, 7.2], [-2.2, 6]], '#796f60', 0.06);
    for (const u of [-1.38, 0, 1.38]) {
      const h = u === 0 ? 6.2 : 5.65;
      inset([[u - .57, .2], [u + .57, .2], [u + .57, h], [u, h + .85], [u - .57, h]], '#403e3c', 0.09);
    }
    inset([[-.48, 7.55], [0, 8.1], [.48, 7.55], [0, 7.08]], '#403e3c', 0.09);
  }
  // ochoz a zábradlí před štítem
  k.box(front + 0.2, zc, 1.3, span, 39.4, yb, TYN_DARK);
  k.box(front - 0.3, zc, 0.22, span, yb, 41.2, TYN_DARK);
  // štít: pětiúhelník (z, y) vytažený podél x
  const pts: [number, number][] = [[z0, yb], [z1, yb], [z1, ye], [zc, ya], [z0, ye]];
  const shape = new THREE.Shape();
  pts.forEach(([z, y], i) => (i ? shape.lineTo(-z, y) : shape.moveTo(-z, y)));
  k.add(flat(new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false }).rotateY(Math.PI / 2).translate(front, 0, 0)), '#cbbda3');
  // slepé kružby (tři lomená okna) a zlatá mandorla
  for (const [z, y, ww, wh] of [[zc - 2.5, 42, 1.35, 3.8], [zc, 42, 1.3, 4.5], [zc + 2.5, 42, 1.35, 3.8]]) k.window(front, z, -1, 0, y, ww, wh);
  const mand = new THREE.SphereGeometry(1, k.lod >= 1 ? 6 : 12, k.lod >= 1 ? 4 : 8).scale(0.2, 1.5, 0.85).translate(front - 0.05, 49.6, zc);
  k.add(flat(mand), GOLD, 0.9);
  // fiály na svazích a dvě vysoké fiály u věží
  for (const t of [0.22, 0.48, 0.74]) for (const side of [-1, 1]) {
    const z = zc + side * (span / 2) * (1 - t), y = ye + (ya - ye) * t;
    k.prism(front + 0.4, z, 0.32, 4, y - 0.6, y + 1.4, TYN_DARK);
    k.spire(front + 0.4, z, 0.38, 4, y + 1.4, y + 3.4, TYN_DARK);
  }
  for (const z of [z0 + 0.6, z1 - 0.6]) {
    k.prism(front + 0.3, z, 0.45, 4, yb, 47, TYN_DARK);
    k.spire(front + 0.3, z, 0.5, 4, 47, 50.5, TYN_DARK);
  }
  // kříž na vrcholu štítu
  k.box(front + 0.7, zc, 0.25, 0.25, ya - 0.5, ya + 3.6, '#2e2c2a');
  k.box(front + 0.7, zc, 0.22, 1.9, ya + 2.1, ya + 2.4, '#2e2c2a');
}

const VITUS_DARK = '#6f675a', COPPER = '#6c9a86', COPPER_DARK = '#4f7466';

/** obrys OSM tělesa Velké jižní věže (1568419065, 0–45 m) v rámci věže: věž s opěráky a jižní předsazená část */
const VITUS_BASE = [9.15, 15.91, 8.05, 15.7, 7.26, 16.35, 6.58, 15.87, 7.08, 15.42, 7.19, 11.6, -2.08, 11.39, -2.33, 15.05, -1.91, 15.33,
  -2.57, 15.93, -4, 15.47, -4.8, 16.13, -5.86, 15.28, -5.1, 14.72, -4.99, 12.51, -6.13, 11.31, -10.4, 11.24, -10.97, 11.88, -11.81, 11.01,
  -11.11, 10.86, -11.27, 9.08, -11.64, 8.93, -10.86, 8.05, -10.6, 8.48, -10.68, 5.65, -11.68, 4.94, -11.13, 4.08, -10.43, 3.93, -10.51, -9,
  -10.99, -9.4, -10.99, -9.94, -9.9, -10.8, -9.53, -10.12, 7.78, -9.87, 7.8, -10.19, 8.55, -10.75, 9.06, -10.66, 10.33, -9.52, 10.37, -9.07,
  9.59, -8.19, 9.28, -8.21];

/**
 * Velká jižní věž katedrály sv. Víta, 96,5 m nad III. nádvořím (Pražský hrad, prague.eu; OSM `height=99` na části
 * helmice bez zdroje, model drží skutečnou výšku po vrchol zlatého lva). Gotický spodek Petra Parléře a jeho synů
 * (od 1396), renesanční patro s ochozem a nárožními věžičkami (Bonifác Wohlmut a Hans Tirol, 1560–1562), pozdně
 * barokní měděná helmice se dvěma lucernami (Nicolò Pacassi, 1769–1771). Podle fotografií: nízká předsazená část
 * do 22 m s kružbovou balustrádou, gotická věž s odstupňovanými opěráky a fiálami, na jižní stěně velké okno se
 * zlatou renesanční mříží, nad ním pás kružeb s menšími hodinami, dvojice mřížovaných oken a velký ciferník;
 * renesanční patro s arkádovými otvory ochozu, čtyři nárožní věžičky s měděnými cibulemi, helmice: zvonovitá báň,
 * ochoz, první lucerna s arkádami, menší báň, druhá lucerna, cibulka, hrot a zlatý lev.
 *
 * OSM (stav před změnou, výšky od terénu, rámec podle renesančního patra 462765679): těleso 1568419065 0–45 m
 * (22 × 27 m, obrys VITUS_BASE), renesanční patro 462765679 45–62 m (14,5 × 15,05 m), báň 462765680 62–65 m,
 * cibule 462765681 62–99 m (9 m), nárožní věžičky 462765675, 462765676, 462765678 (r 1,7 m) a 462765677
 * (trojúhelník na jihovýchodním rohu) 45–72 m. Model: předsazená část 0–22 m v obrysu OSM tělesa, gotická věž
 * 22–53 m (jádro šířky renesančního patra od lodi po z = 7,5 m a opěráky), renesanční patro 53–62 m, věžičky do 72 m,
 * helmice 62–96,5 m. Loď (565398669) a příčná loď (279536188) zůstávají z OSM.
 */
function vitusMainTower(k: TowerKit): void {
  const S = VITUS_STONE, D = VITUS_DARK;
  // předsazená část do 22 m v obrysu OSM tělesa, římsa a kružbová balustráda na jižním průčelí
  k.poly(VITUS_BASE, -k.under, 22, S);
  k.wall(VITUS_BASE, 22);
  // jižní líc: západní blok (kaple) do z = 15,3, střední pole pod věží zapuštěné do z = 11,5, nárožní opěrák na východě
  k.parapet([-11.2, 15.3, -2.2, 15.3, -2.2, 11.5, 7.2, 11.5, 7.2, 15.7, 9.1, 15.7, 9.1, 8, -11.2, 8], 22, 23.2, 0.22, D);
  k.box(-6.7, 15.3, 9.2, 0.5, 21.3, 22, D);
  k.box(2.5, 11.5, 9.6, 0.5, 21.3, 22, D);
  if (!k.lod) southTracery(k);
  else {
    k.window(2.5, 11.45, 0, 1, 4.5, 3.2, 10);
    k.window(-6.7, 15.25, 0, 1, 6, 1.8, 8);
  }
  // gotická věž 22–53 m: jádro od lodi (z = −10) po jižní stěnu (z = 7,5)
  const zs = 7.5, zn = -10, zc = (zs + zn) / 2, dd = zs - zn, hw = 7.25;
  k.box(0, zc, hw * 2, dd, 21, 53, S);
  k.wall(rect(0, -0.7, hw * 2 + 2.2, 18.6), 53);
  // odstupňované nárožní opěráky s fiálami
  for (const sx of [-1, 1]) for (const z of [zs, zn]) {
    const sz = z === zs ? 1 : -1;
    for (const [s, off, y0, y1] of [[2.6, 0.5, 22, 36], [2.0, 0.35, 36, 46], [1.5, 0.15, 46, 53]] as const) {
      k.box(sx * (hw + off - s / 2 + 0.6), z + sz * (off - s / 2 + 0.6), s, s, y0, y1, S);
      // fiály (1 m) z velké dálky vynechané
      if (k.lod >= 2) continue;
      k.prism(sx * (hw + off + 0.35), z + sz * (off + 0.35), 0.38, 4, y1, y1 + 1.6, D);
      k.spire(sx * (hw + off + 0.35), z + sz * (off + 0.35), 0.45, 4, y1 + 1.6, y1 + 4.2, D);
    }
  }
  // opěráky po stranách středního pole jižní stěny
  for (const x of [-3.9, 3.9]) {
    k.box(x, zs + 0.5, 1.0, 1.2, 22, 49, S);
    if (k.lod >= 2) continue;
    k.prism(x, zs + 0.6, 0.35, 4, 49, 50.6, D);
    k.spire(x, zs + 0.6, 0.42, 4, 50.6, 53.6, D);
  }
  // jižní stěna: okno se zlatou mříží, pás kružeb s menšími hodinami, dvě mřížovaná okna a velký ciferník
  if (k.lod) {
    k.window(0, zs, 0, 1, 24.4, 5.0, 9.8, D);
    k.window(0, zs + 0.06, 0, 1, 25, 4.2, 9.2, GOLD, 0.9);
  }
  k.box(0, zs + 0.05, 7.4, 0.12, 38.2, 41.8, D);
  k.clock(0, 40, zs + 0.11, 1.15);
  for (const x of [-1.05, 1.05]) k.window(x, zs, 0, 1, 42.4, 1.5, 3.4, '#7d6a3c', 0.9);
  k.window(0, zs, 0, 1, 41.6, 5.2, 8.6, D);
  // Od řeky je ciferník světlý bod na tmavém poli. Plochý osmiúhelník
  // místo dvou válců, ušetřené trojúhelníky využije otevřený ochoz.
  if (k.lod === 0) k.clock(0, 48.6, zs + 0.06, 1.65);
  else k.add(new THREE.CircleGeometry(1.65, 8).translate(0, 48.6, zs + 0.2), '#ebd59d');
  // boční stěny: lomená okna
  for (const sx of [-1, 1]) for (const y of [25, 40]) for (const z of [-4.5, 2.5]) k.window(sx * hw, z, sx, 0, y, 1.6, 6.4);
  k.box(0, zc, hw * 2 + 0.6, dd + 0.6, k.lod ? 51.95 : 52.4, 53.1, k.lod ? '#494039' : D);
  // renesanční patro 53–62 m s arkádovými otvory ochozu (vyhlídka v 56 m)
  const w2 = 14.5, d2 = 15.05;
  k.box(0, 0, w2, d2, 53, 61.6, S);
  k.wall(rect(0, 0, w2, d2), 62);
  // Otvory zvonice v nejnižším detailu dřív propadly pod mez 6 m².
  k.windows4(0, 0, w2, d2, [55], 3, k.lod ? 1.8 : 1.5, 3.6);
  k.box(0, 0, w2 + 0.7, d2 + 0.7, 61.4, 62.3, D);
  // nárožní věžičky s cibulemi, lucernou a praporkem (OSM 45–72 m)
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const x = sx * 6.4, z = sz * 6.6;
    k.prism(x, z, 0.5, 8, 49.5, 51, D, 1.75);
    k.prism(x, z, 1.75, 8, 51, 63.3, S);
    k.window(x + sx * 1.62, z, sx, 0, 57.2, 0.5, 1.1);
    k.window(x, z + sz * 1.62, 0, sz, 57.2, 0.5, 1.1);
    k.prism(x, z, 1.95, 8, 63.1, 63.7, D);
    k.lathe([[1.55, 63.7], [1.85, 64.6], [1.8, 65.4], [1.3, 66.3], [0.55, 67.1], [0.4, 67.4]], 8, COPPER, 0.3, x, z);
    k.prism(x, z, 0.42, 6, 67.4, 68.4, COPPER_DARK);
    k.lathe([[0.6, 68.4], [0.55, 68.9], [0.25, 69.6], [0.05, 70]], 6, COPPER, 0.3, x, z);
    k.finial(x, z, 70, 0.65);
  }
  // Pacassiho helmice: zvonovitá báň, ochoz, první lucerna, báň, druhá lucerna, cibulka, hrot a zlatý lev
  k.lathe([[6.6, 62.3], [6.5, 62.9], [6.0, 64.0], [5.0, 65.6], [4.0, 67.2], [3.35, 68.6], [3.2, 69.4]], 8, COPPER);
  k.prism(0, 0, 3.6, 8, 69.3, 69.8, COPPER_DARK);
  k.parapet(rect(0, 0, 6.6, 6.6), 69.8, 70.7, 0.16, COPPER_DARK);
  const ct = Math.cos(Math.PI / 8);
  k.prism(0, 0, 2.75, 8, 69.8, 74.8, COPPER);
  k.prism(0, 0, 3.1, 8, 74.7, 75.4, COPPER_DARK);
  k.lathe([[3.0, 75.4], [2.85, 76.1], [2.3, 77.2], [1.6, 78.2], [1.3, 78.8], [1.25, 79.1]], 8, COPPER);
  k.prism(0, 0, 1.5, 8, 79.1, 82.6, COPPER);
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4, nx = Math.cos(a), nz = Math.sin(a);
    k.window(nx * 2.75 * ct, nz * 2.75 * ct, nx, nz, 70.4, 0.95, 3.0);
    k.window(nx * 1.5 * ct, nz * 1.5 * ct, nx, nz, 79.6, 0.5, 1.9);
  }
  k.prism(0, 0, 1.75, 8, 82.5, 83, COPPER_DARK);
  k.lathe([[1.7, 83], [1.55, 83.7], [1.05, 84.7], [0.6, 85.6], [0.42, 86.4], [0.75, 87.3], [0.7, 88], [0.25, 88.8], [0.18, 89.2]], 8, COPPER);
  k.spire(0, 0, 0.2, 6, 89.2, 92.4, COPPER);
  if (k.lod === 0) k.add(new THREE.SphereGeometry(0.45, 8, 6).translate(0, 92.5, 0), GOLD, 0.9);
  else k.prism(0, 0, 0.45, 4, 92.1, 92.9, GOLD, 0.45, 0.9);
  // zlatý lev (3,5 m) s korunkou: plochá silueta nad koulí
  k.box(0, 0, 0.22, 0.75, 92.9, 95.2, GOLD, 0.9);
  k.box(0, 0.12, 0.26, 0.55, 95.2, 95.9, GOLD, 0.9);
  k.spire(0, 0.12, 0.28, 4, 95.9, 96.5, GOLD, 0.9);
  k.wall(rect(0, 0, 5.0, 5.0), 75);
  k.wall(rect(0, 0, 2.2, 2.2), 86);
}

/** Líc kamenného opěráku ve výšce chodce. Panely mají společnou dávku s věží. */
function buttressAshlar(k: TowerKit, cx: number, cz: number, size: number): void {
  if (k.lod > 0) return;
  const half = size / 2;
  for (let side = 0; side < 4; side++) {
    const angle = side * Math.PI / 2;
    const positions = [[], []] as [number[], number[]];
    for (let row = 0; row < 12; row++) {
      const bottom = row * 0.52 - 0.52;
      for (let col = -2; col < 2; col++) {
        const joint = col * 0.86 + (row % 2) * 0.43;
        const left = Math.max(-half, joint + 0.014), right = Math.min(half, joint + 0.846);
        if (right <= left) continue;
        const z = half + 0.012, top = bottom + 0.49;
        positions[Math.abs(side + row + col) % 2].push(
          left, bottom, z, right, bottom, z, right, top, z,
          left, bottom, z, right, top, z, left, top, z,
        );
      }
    }
    for (const [i, points] of positions.entries()) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
      g.computeVertexNormals();
      k.add(g.rotateY(angle).translate(cx, 0, cz), i === 0 ? '#817a70' : '#887f73');
    }
  }
}
