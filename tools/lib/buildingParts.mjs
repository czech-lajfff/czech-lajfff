// OSM Simple 3D Buildings: obrys budovy s building:part se nahrazuje částmi. Mapovací chyby, které by jinak
// stavěly části od země nebo nechaly věže viset ve vzduchu, opravujeme tady (pipeline, deterministicky):
//
// 1. Část bez min_height ležící celá na nižší části, která také začíná u země (objemy se překrývají), stojí ve
//    skutečnosti na její střeše: věžička kostela sv. Mikuláše na Malé Straně (way 854167599, výška 40 m, bez
//    min_height) se jinak kreslila jako měděný válec od chodníku uvnitř lodi vysoké 27 m.
// 2. Obrys, jehož části všechny začínají nad zemí (min_height), by po nahrazení zmizel i se spodkem:
//    Svatomikulášská městská zvonice má v OSM jen horní část (38–66 m) a spodek 0–38 m je obrys, Staroměstská
//    radniční věž jen ochoz s věžičkami (40–60 m) nad obrysem 41 m. Takový obrys zůstane celý (vlastní výška a
//    střecha), části stojí na něm. Když části začínají nejvýš 5 m nad zemí (podloubí, sloupy), obrys se nahradí
//    jako dřív.
// 3. Brána: obrys s min_height aspoň BASE_MIN stojí nad průchodem a části od země jsou pilíře po stranách.
//    - Staroměstská mostecká věž (obrys od 9 m) má pilíře 0–9 m a tělo věže (way 93479848) bez min_height přes celý
//      obrys: tělo se zvedne na min_height obrysu, jinak by bylo plné od země a brána zazděná.
//    - Prašná brána (obrys 10–44 m, v OSM poznámka „keep the building outline outside of the 3D parts“) a oblouk
//      Malostranských mosteckých věží (8–12 m) mají jen pilíře: obrys zůstane jako těleso nad průchodem a pilíře
//      končí pod ním (jinak by z brány zbyly dvě desky s průhledem až do 45 m, resp. by oblouk zmizel).
// 4. Podpěra bez roof:shape, na jejíž horní hraně stojí jiná část (min_height kolem výšky podpěry), má plochou střechu
//    (výchozí tvar podle Simple 3D Buildings). Renderer by jí jinak dal valbu jako starému domu bez roof:shape a okap
//    by klesl až o 4,5 m pod spodek nástavby: dům U Kamenného zvonu na Staroměstském náměstí (#90) má tělo 0–20 m
//    (way 462411200) a střechu 20–32 m (way 462411201, zvednutá bodem 1), mezi nimi byla vidět mezera.
// 5. Obrys, který části pokrývají jen zčásti, se nenahradí celý: zůstane z něj zbytek (obrys minus půdorysy částí,
//    které zasahují pod jeho výšku) s vlastní výškou a střechou (#100). Jinak by z Klementina (12 455 m²) zbyla jen
//    Astronomická věž, z Hlavní pošty skleněná střecha dvora, z Valdštejnského paláce tři drobné části a z domu
//    U Kamenného zvonu jen přední dům (části 151 m² z 688 m², zadní křídlo by zmizelo). Obrys pokrytý aspoň z COVER
//    nebo s nepokrytým zbytkem pod UNCOVERED_MIN se nahradí jako dřív; úzké proužky (nepřesně zakreslené části podél
//    obrysu) a drobné kusy zbytku se zahodí.

import polygonClipping from 'polygon-clipping';
import { ringArea, pointInRing, simplifyRing } from './outline.mjs';

const MIN_H = 2.5; // nižší min_height bereme jako „od země“ (stejně jako Collision a LOD)
/** obrys zůstane jen pod částmi od této výšky: nižší (1–2 patra) bývají podloubí, průjezdy a sloupy */
const BASE_MIN = 5;
const GRID = 100;

function bboxOf(p) {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  for (let i = 0; i < p.length; i += 2) { a = Math.min(a, p[i]); b = Math.min(b, p[i + 1]); c = Math.max(c, p[i]); d = Math.max(d, p[i + 1]); }
  return [a, b, c, d];
}

export function centroid(p) {
  let cx = 0, cz = 0;
  for (let i = 0; i < p.length; i += 2) { cx += p[i]; cz += p[i + 1]; }
  return [cx / (p.length / 2), cz / (p.length / 2)];
}

const grounded = (b) => (b.minH ?? 0) <= MIN_H;

/** výška okapu části (střecha se odhaduje stejně jako v buildingGeometry: nejvýš 4,5 m) */
export function eaveOf(b) {
  return !b.roof || b.roof === 'flat' ? b.h : b.h - Math.min(4.5, b.h * 0.22);
}

/** část a leží na části b: těžiště a aspoň 3/4 vrcholů a uvnitř b */
function sitsOn(a, b) {
  const [cx, cz] = centroid(a.p);
  if (!pointInRing(cx, cz, b.p)) return false;
  let n = 0;
  for (let i = 0; i < a.p.length; i += 2) if (pointInRing(a.p[i], a.p[i + 1], b.p)) n++;
  return n >= 0.75 * (a.p.length / 2);
}

/** prostorová mřížka částí podle obalových obdélníků */
function gridOf(items) {
  const grid = new Map();
  items.forEach((it, i) => {
    const [a, b, c, d] = bboxOf(it.p);
    for (let gz = Math.floor(b / GRID); gz <= Math.floor(d / GRID); gz++)
      for (let gx = Math.floor(a / GRID); gx <= Math.floor(c / GRID); gx++) {
        const k = `${gx},${gz}`;
        (grid.get(k) ?? grid.set(k, []).get(k)).push(i);
      }
  });
  return grid;
}

/**
 * Části bez min_height, které leží celé na nižší části od země, zvedne na její okap (minH). Mění `parts` na místě,
 * vrací id zvednutých částí (LOD bloky je dál kreslí od země: jsou schované v podpírající části).
 */
export function raiseStackedParts(parts) {
  const grid = gridOf(parts);
  const areas = parts.map((p) => Math.abs(ringArea(p.p)));
  const raised = new Set();
  const lift = parts.map(() => 0);
  parts.forEach((a, i) => {
    if (!grounded(a)) return;
    const [cx, cz] = centroid(a.p);
    for (const j of grid.get(`${Math.floor(cx / GRID)},${Math.floor(cz / GRID)}`) ?? []) {
      const b = parts[j];
      if (j === i || !grounded(b) || b.h >= a.h || areas[j] <= areas[i] || !sitsOn(a, b)) continue;
      lift[i] = Math.max(lift[i], eaveOf(b));
    }
  });
  parts.forEach((a, i) => {
    // aspoň 2 m části musí zůstat nad podpírající částí, jinak jde spíš o překryv obrysů než o nástavbu
    if (lift[i] <= MIN_H || lift[i] > a.h - 2) return;
    a.minH = Math.round(lift[i] * 10) / 10;
    raised.add(a.id);
  });
  return raised;
}

/** bod 4: spodek nástavby nejvýš 1 m nad horní hranou podpěry a nejvýš o výchozí výšku valby (4,5 m) pod ní */
const SUPPORT_TOL = 1, ROOF_MAX = 4.5;

/**
 * Bod 4: podpěrám bez roof:shape, na jejichž horní hraně stojí budova nebo část s min_height (těžiště nad podpěrou,
 * spodek mezi výškou podpěry − ROOF_MAX a + SUPPORT_TOL, tedy nad okapem výchozí valby), nastaví plochou střechu.
 * Volá se na výsledné budovy (obrysy i části) po raiseStackedParts a replaceOutlines, mění je na místě a vrací id
 * podpěr se zploštělou střechou.
 */
export function flattenSupports(buildings) {
  const grid = gridOf(buildings);
  const flat = new Set();
  for (const a of buildings) {
    const m = a.minH ?? 0;
    if (m <= MIN_H) continue;
    const [cx, cz] = centroid(a.p);
    for (const j of grid.get(`${Math.floor(cx / GRID)},${Math.floor(cz / GRID)}`) ?? []) {
      const s = buildings[j];
      if (s === a || s.roof || (s.minH ?? 0) >= m || s.h < m - SUPPORT_TOL || s.h > m + ROOF_MAX || !pointInRing(cx, cz, s.p)) continue;
      s.roof = 'flat';
      flat.add(s.id);
    }
  }
  return flat;
}

/** plocha části nejvýš PIER × plocha obrysu = pilíř brány, aspoň BODY × = tělo věže přes celý obrys */
const PIER = 0.4, BODY = 0.6;

/**
 * Brána (bod 3): obrys `b` s min_height ≥ BASE_MIN a části `inside` (indexy do `parts`). Mění části na místě.
 * Vrací 'body' (tělo zvednuto, obrys se nahradí), 'keep' (obrys zůstane nad pilíři) nebo null.
 */
export function fixGate(b, parts, inside) {
  const m = b.minH ?? 0;
  if (m < BASE_MIN) return null;
  const A = Math.abs(ringArea(b.p));
  const ground = inside.filter((i) => grounded(parts[i]));
  if (!ground.length) return null;
  const area = (i) => Math.abs(ringArea(parts[i].p));
  const piers = ground.filter((i) => area(i) <= PIER * A && parts[i].h <= b.h + 2);
  const body = ground.filter((i) => area(i) >= BODY * A && parts[i].minH === undefined && parts[i].h > m + 2);
  if (body.length === 1 && piers.some((i) => parts[i].h <= m + 0.5)) {
    parts[body[0]].minH = m;
    return 'body';
  }
  if (piers.length !== ground.length) return null;
  for (const i of piers) if (parts[i].h > m) parts[i].h = m;
  return 'keep';
}

/** bod 5: obrys pokrytý částmi aspoň z COVER se nahradí; zbytek menší než UNCOVERED_MIN m² také */
export const COVER = 0.9, UNCOVERED_MIN = 20;
/** kus zbytku menší než PIECE_MIN m² nebo užší než PIECE_WIDTH m (2 × plocha / obvod) se zahodí */
const PIECE_MIN = 10, PIECE_WIDTH = 1.2;

const round1 = (v) => Math.round(v * 10) / 10;
/** ring [x0, z0, …] → uzavřený ring [[x, z], …] pro polygon-clipping */
const toPC = (p) => { const r = []; for (let i = 0; i < p.length; i += 2) r.push([p[i], p[i + 1]]); r.push([p[0], p[1]]); return r; };
/** uzavřený ring z polygon-clipping → zaokrouhlený a zjednodušený ring [x0, z0, …] ve stejné orientaci jako `sign` */
function fromPC(r, sign) {
  const p = [];
  for (let i = 0; i < r.length - 1; i++) {
    const x = round1(r[i][0]), z = round1(r[i][1]);
    if (p.length && p[p.length - 2] === x && p[p.length - 1] === z) continue;
    p.push(x, z);
  }
  if (p.length >= 4 && p[0] === p[p.length - 2] && p[1] === p[p.length - 1]) p.length -= 2;
  if (p.length < 6) return null;
  const s = simplifyRing(p);
  if (Math.sign(ringArea(s)) === sign) return s;
  const rev = [];
  for (let i = s.length - 2; i >= 0; i -= 2) rev.push(s[i], s[i + 1]);
  return rev;
}
function perimeter(p) {
  let L = 0;
  for (let i = 0, n = p.length; i < n; i += 2) { const j = (i + 2) % n; L += Math.hypot(p[j] - p[i], p[j + 1] - p[i + 1]); }
  return L;
}
const netArea = (b) => Math.abs(ringArea(b.p)) - (b.holes ?? []).reduce((s, h) => s + Math.abs(ringArea(h)), 0);

/**
 * Bod 5: zbytek obrysu `b` po odečtení půdorysů částí `ps` (jen části, které zasahují pod výšku obrysu). Vrací
 * budovy se stejnými vlastnostmi jako obrys (kusy zbytku i s dvory), nebo null, když části pokrývají obrys aspoň
 * z COVER nebo nepokrytá plocha je menší než UNCOVERED_MIN (obrys se pak nahradí celý).
 */
export function outlineRest(b, ps) {
  const A = netArea(b);
  const over = ps.filter((pt) => (pt.minH ?? 0) < b.h);
  const subject = [toPC(b.p), ...(b.holes ?? []).map(toPC)];
  let rest;
  try {
    rest = over.length ? polygonClipping.difference(subject, ...over.map((pt) => [toPC(pt.p), ...(pt.holes ?? []).map(toPC)])) : [subject];
  } catch {
    return null; // degenerovaná geometrie: obrys se nahradí jako dřív
  }
  let R = 0;
  for (const poly of rest) {
    R += Math.abs(ringArea(poly[0].flat().slice(0, -2)));
    for (const h of poly.slice(1)) R -= Math.abs(ringArea(h.flat().slice(0, -2)));
  }
  if (R < UNCOVERED_MIN || R <= (1 - COVER) * A) return null;
  const sign = Math.sign(ringArea(b.p)) || 1;
  const out = [];
  for (const poly of rest) {
    const p = fromPC(poly[0], sign);
    if (!p) continue;
    const holes = poly.slice(1).map((h) => fromPC(h, -sign)).filter((h) => h && Math.abs(ringArea(h)) > 1);
    // šířka kusu ~ 2 × plocha / obvod (u proužku podél části i u rámečku kolem části uvnitř obrysu)
    const a = netArea({ p, holes });
    if (a < PIECE_MIN || (2 * a) / holes.reduce((s, h) => s + perimeter(h), perimeter(p)) < PIECE_WIDTH) continue;
    const rec = { ...b, p };
    if (holes.length) rec.holes = holes; else delete rec.holes;
    out.push(rec);
  }
  return out.length ? out : null;
}

/**
 * Obrysy budov s částmi: obrys s aspoň jednou částí od země (nejvýš BASE_MIN) se nahradí částmi (jméno přejde
 * na části), z obrysu pokrytého částmi jen zčásti zůstane zbytek (bod 5), obrys, jehož části všechny začínají výš,
 * zůstane beze změny jako spodek. `partsIn(b)` vrací indexy částí uvnitř obrysu (podle těžiště), `partsNear(b)`
 * indexy částí, jejichž obalový obdélník obrys protíná (odečítají se od zbytku). Vrací budovy, které do světa jdou
 * místo obrysů, počty (`replaced`, `kept`, `partial`) a `gates`: id zvednutých těl a obrysů nad pilíři bran (LOD
 * bloky je kreslí od země, jinak by z brány zbyly z dálky jen pilíře).
 */
export function replaceOutlines(buildings, parts, partsIn, partsNear = partsIn) {
  const out = [];
  const gates = new Set();
  let replaced = 0, kept = 0, partial = 0;
  for (const b of buildings) {
    const inside = partsIn(b);
    if (!inside.length) { out.push(b); continue; }
    // zachováme jméno pro POI / interakce
    if (b.name) for (const i of inside) if (!parts[i].name) parts[i].name = b.name;
    const gate = fixGate(b, parts, inside);
    if (gate === 'body') gates.add(parts[inside.find((i) => parts[i].minH === b.minH && Math.abs(ringArea(parts[i].p)) >= BODY * Math.abs(ringArea(b.p)))].id);
    if (gate === 'keep') {
      gates.add(b.id);
      // části na obrysu (ochoz Prašné brány od 44 m) tvoří střechu, obrys pod nimi je plochý
      out.push(inside.some((i) => (parts[i].minH ?? 0) >= b.h - 1) ? { ...b, roof: 'flat' } : b);
      kept++;
    } else if (Math.min(...inside.map((i) => parts[i].minH ?? 0)) > BASE_MIN) {
      // roof:shape=many: střechu tvoří části, obrys pod nimi je plochý
      out.push(b.roof === 'many' ? { ...b, roof: 'flat' } : b);
      kept++;
    } else {
      // odečítají se i části, které do obrysu jen zasahují (těžiště mají venku)
      const rest = outlineRest(b, [...new Set([...inside, ...partsNear(b)])].sort((x, y) => x - y).map((i) => parts[i]));
      if (rest) { out.push(...rest); partial++; } else replaced++;
    }
  }
  return { buildings: out, replaced, kept, partial, gates };
}
