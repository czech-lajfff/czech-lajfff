// Místo mezi domy podél osy silnice (sdílí stavba dat a kontrola tools/road-clearance.mjs). Čistá logika.
export const CARRIAGE = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'living_street', 'service',
  'busway', 'motorway_link', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link']);
/** šířka dopočítaného chodníku (stejná jako SIDEWALK_W v src/roads/walkGauge.ts) */
export const WALK_W = { primary: 2.6, secondary: 2.4, tertiary: 2.2 }, WALK_MIN_W = 1.9;
/**
 * Cesty s ručně ověřeným tvarem v kódu (předmostí v src/world/historicBridgeLayout.ts a stefanikRoadSurface.ts, roh
 * v src/roads/curbJoin.ts): jejich šířka ani chodník se nemění.
 */
export const VERIFIED_WAYS = new Set([
  22897804, 28159126, 106516486, 141493831, 904148530, 905486581, 998180850, 998180856, 1187434913,
  1187434914, 1215035747, 1328077847, 1330732417, 1389392170,
  // předmostí Štefánikova mostu, jeho tvar hlídá otisk v stefanikRoadSurface.ts
  4086162, 22897803, 135704733, 905486594, 905525695, 1118724581,
  // předmostí Čechova mostu (cechApproaches v historicBridgeLayout.ts)
  115721672, 141514472, 172382122, 904148535, 904197385, 904266287, 904266288, 1330732415,
  // Veletržní: ověřená hrana chodníku se odvozuje od vozovky (VELETRZNI_FRONTAGE v roadGeometry.ts)
  546308308, 1318138089,
  // ulice u mostku na Kampu navazuje na jeho předpolí v plné šířce (kampaApproach.ts)
  27302455, 28702004, 28702005, 1150751895,
  // Parléřova a Na Malovance na ploše nad okruhem: osy i chodníky plochy počítají s vozovkou 6,5 m (malovankaPlates.ts)
  8069390, 868041059, 913425027,
]);
const CELL = 16, REACH = 14;

/** hrany obrysů domů, které stojí na zemi, v mřížce */
export class BuildingEdges {
  constructor(buildings) {
    this.cells = new Map();
    for (const b of buildings) {
      if ((b.minH ?? 0) > 2.5 || b.t === 'city_wall' || b.t === 'roof') continue;
      const p = b.p, n = p.length;
      for (let i = 0; i < n; i += 2) this.add(p[i], p[i + 1], p[(i + 2) % n], p[(i + 3) % n]);
    }
  }
  addLine(p) { for (let i = 2; i < p.length; i += 2) this.add(p[i - 2], p[i - 1], p[i], p[i + 1]); }
  add(ax, az, bx, bz) {
    for (let ix = Math.floor(Math.min(ax, bx) / CELL); ix <= Math.floor(Math.max(ax, bx) / CELL); ix++)
      for (let iz = Math.floor(Math.min(az, bz) / CELL); iz <= Math.floor(Math.max(az, bz) / CELL); iz++) {
        const k = ix * 65536 + iz, c = this.cells.get(k);
        if (c) c.push(ax, az, bx, bz); else this.cells.set(k, [ax, az, bx, bz]);
      }
  }
  /** vzdálenost od bodu ve směru (jednotkový vektor) k první zdi, nejvýš REACH */
  ray(x, z, dx, dz) {
    let best = REACH;
    const x1 = x + dx * REACH, z1 = z + dz * REACH;
    for (let ix = Math.floor(Math.min(x, x1) / CELL); ix <= Math.floor(Math.max(x, x1) / CELL); ix++)
      for (let iz = Math.floor(Math.min(z, z1) / CELL); iz <= Math.floor(Math.max(z, z1) / CELL); iz++) {
        const c = this.cells.get(ix * 65536 + iz);
        if (!c) continue;
        for (let k = 0; k < c.length; k += 4) {
          const ex = c[k + 2] - c[k], ez = c[k + 3] - c[k + 1], den = dx * ez - dz * ex;
          if (Math.abs(den) < 1e-9) continue;
          const qx = c[k] - x, qz = c[k + 1] - z, t = (qx * ez - qz * ex) / den, u = (qx * dz - qz * dx) / den;
          if (t >= 0 && t < best && u >= 0 && u <= 1) best = t;
        }
      }
    return best;
  }
}

/** vzorky po nejvýš `step` m: volné místo od osy vlevo a vpravo ve směru cesty */
export function clearanceAlong(p, edges, step = 2) {
  const out = [];
  for (let i = 2; i < p.length; i += 2) {
    const dx = p[i] - p[i - 2], dz = p[i + 1] - p[i - 1], l = Math.hypot(dx, dz);
    if (l < 0.05) continue;
    const n = Math.max(1, Math.ceil(l / step)), ux = dx / l, uz = dz / l;
    for (let k = 0; k < n; k++) {
      const s = (k + 0.5) * l / n, x = p[i - 2] + ux * s, z = p[i - 1] + uz * s;
      out.push({ x, z, len: l / n, left: edges.ray(x, z, uz, -ux), right: edges.ray(x, z, -uz, ux) });
    }
  }
  return out;
}

/** užší dopočítaný chodník se kvůli vozovce nedělá; bez chodníku stačí mezera u zdi (m) */
export const WALK_KEEP = 1.5, WALL_GAP = 0.3;
/** jízdní pruh a krajnice jednosměrky, nejmenší obousměrná vozovka na pruh (m) */
const LANE = 3.2, SHOULDER = 1, LANE_MIN = 2.6;
/** ostrůvek mezi vozovkou a kolejí: aspoň tak široký, hrana je 1,32 m od osy koleje */
const TRACK_GAP = 1.32, ISLAND = 1.2;
/** kolejnice a konec pražce od osy koleje (m) */
const RAIL = 0.8, SLEEPER = 1.4;

/** nejmenší šířka vozovky podle pruhů: ortofoto Jana Želivského u zastávky Biskupcova má na jeden pruh 4,3 m */
export function leastWidth(lanes, oneway, cls) {
  const n = Math.max(1, lanes);
  if (cls === 'service' || cls === 'living_street') return 3;
  if (oneway) return n === 1 && !(cls in WALK_W) ? 3.2 : n * LANE + (n === 1 ? SHOULDER : 0.4);
  return Math.max(2, n) * (cls in WALK_W ? LANE_MIN : 2.25);
}
const low = (list, q) => [...list].sort((a, b) => a - b)[Math.floor(list.length * q)];

/** značený chodník (footway=sidewalk) do této vzdálenosti za krajem vozovky, pěšina bez značky jen v místě dopočítaného chodníku (m) */
const MAPPED_FAR = 7, PATH_FAR = 2.6, MAPPED_SHARE = 0.75, FOOTWAY_HALF = 1.25;

/** osy pěších cest, které mohou být chodníkem podél ulice: [značené, ostatní] */
export function footways(ways) {
  const tagged = new BuildingEdges([]), other = new BuildingEdges([]);
  for (const { p, t } of ways) {
    if ((t.highway !== 'footway' && t.highway !== 'path') || t.footway === 'crossing' || t.area === 'yes') continue;
    if ((t.tunnel && t.tunnel !== 'no') || (t.bridge && t.bridge !== 'no') || t.indoor === 'yes') continue;
    (t.footway === 'sidewalk' ? tagged : other).addLine(p);
  }
  return [tagged, other];
}

/**
 * Chodník zakreslený v OSM samostatně podél aspoň tří čtvrtin cesty `p`: vzdálenost jeho osy od osy silnice vlevo
 * a vpravo, jinak undefined. Dopočítaný chodník se na té straně vynechá.
 */
export function mappedWalks(p, w, [tagged, other]) {
  const a = clearanceAlong(p, tagged, 4), b = clearanceAlong(p, other, 4), out = {};
  for (const side of ['left', 'right']) for (const [list, far] of [[a, MAPPED_FAR], [b, PATH_FAR]]) {
    const near = list.map((s) => s[side]).filter((d) => d < Math.min(REACH - 0.1, w / 2 + far));
    if (out[side] === undefined && list.length && near.length >= list.length * MAPPED_SHARE) out[side] = low(near, 0.25);
  }
  return out;
}

/**
 * Šířka vozovky, která se vejde mezi domy (a u jednosměrky vedle tramvajového pásu nechá místo na ostrůvek).
 * `clear` a `tracks` = vzorky clearanceAlong k domům a k osám kolejí; jen zužuje, nikdy pod leastWidth.
 */
export function fitWidth({ w, cls, lanes, oneway, walkL, walkR, clear, tracks, mapped = {} }) {
  if (!clear.length) return w;
  const keep = (walk) => walk ? WALK_KEEP : WALL_GAP, least = Math.min(w, leastWidth(lanes, oneway, cls));
  // desetina nejužších vzorků se ulici nepočítá: tam se zúží jen chodník
  let half = low(clear.map((s) => Math.min(s.left - keep(walkL), s.right - keep(walkR))), 0.1);
  // u samostatně zakresleného chodníku končí vozovka na jeho hraně
  for (const d of [mapped.left, mapped.right]) if (d !== undefined) half = Math.min(half, d - FOOTWAY_HALF);
  if (oneway && tracks) {
    const beside = tracks.map((s) => Math.min(s.left, s.right)).filter((d) => d > least / 2 + TRACK_GAP + ISLAND && d < w / 2 + TRACK_GAP + ISLAND);
    if (beside.length > tracks.length * 0.6) half = Math.min(half, least / 2);
    // trať na vlastním tělese vedle pásu: vozovka končí před pražci, ne na kolejnici (Patočkova)
    const next = tracks.map((s) => Math.min(s.left, s.right)).filter((d) => d > least / 2 + RAIL && d < w / 2 + SLEEPER);
    if (next.length > tracks.length * 0.4) half = Math.min(half, low(next, 0.1) - SLEEPER);
  }
  return Math.round(Math.max(least, Math.min(w, half * 2)) * 10) / 10;
}

/** vozovka u ústí křižovatky je širší, přechod šikmo přes ulici její šířku zkresluje */
const CROSS_MIN = Math.sin(Math.PI / 3), CROSS_ASYM = 1.5;

/**
 * Šířka vozovky změřená přechodem, který vede od obrubníku k obrubníku (oba konce mají v OSM `kerb`): kolmá vzdálenost
 * konců od osy silnice `road`. Šikmý přechod nebo konce na jedné straně vrátí null. Leží-li osa mimo střed, platí
 * dvojnásobek bližší strany, aby vozovka nepřesáhla obrubník.
 */
export function crossingWidth(crossing, road) {
  const n = crossing.length, ax = crossing[0], az = crossing[1], bx = crossing[n - 2], bz = crossing[n - 1];
  for (let k = 2; k < road.length; k += 2) {
    const px = road[k - 2], pz = road[k - 1], dx = road[k] - px, dz = road[k + 1] - pz, l = Math.hypot(dx, dz);
    if (l < 0.05) continue;
    const a = ((ax - px) * dz - (az - pz) * dx) / l, b = ((bx - px) * dz - (bz - pz) * dx) / l;
    if (a * b >= 0) continue;
    const u = a / (a - b), s = ((ax + (bx - ax) * u - px) * dx + (az + (bz - az) * u - pz) * dz) / l;
    if (s < -0.1 || s > l + 0.1) continue;
    const across = Math.abs(a - b);
    if (across < CROSS_MIN * Math.hypot(bx - ax, bz - az)) return null;
    const near = Math.min(Math.abs(a), Math.abs(b)), far = across - near;
    return Math.round((far - near <= CROSS_ASYM ? across : near * 2) * 10) / 10;
  }
  return null;
}
