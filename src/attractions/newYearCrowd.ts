// Jak na Silvestra stojí lidé na mostech a na náměstí: samotní, ve dvojicích a ve skupinkách. Čistá logika (testy v
// tests/unit/newYearCrowd.test.ts); pózy a předměty kreslí crowd.ts.
import { CROWD_POSE, type CrowdSpot } from '../people/crowdLayout';
import { STATE } from '../people/rig';
import { CHARLES_LAMPS, CHARLES_STATUES } from '../data/charlesBridge';
import { toLocal } from '../geo/proj';

/** kolik lidí stojí spolu a jak často (součet od nuly); podíly jsou náš odhad */
const SIZES = [[1, 0.1], [2, 0.55], [3, 0.77], [4, 0.92], [5, 1]] as const;
/** podíl dvojic, které se drží za ruce */
const HANDS = 0.45;
/** co dělají ruce ostatních (součet od nuly): většina je má volně podél těla */
const POSES = [[STATE.STAND, 0.38], [STATE.LISTEN, 0.72], [STATE.FOLDED, 0.78], [CROWD_POSE.GLASS, 0.87], [CROWD_POSE.PHONE, 0.94], [CROWD_POSE.SPARKLER, 1]] as const;
/** rozestup ramen dvojice (m) a nejmenší vzdálenost dvou lidí z různých skupinek */
const PAIR = 0.62, APART = 0.7;

export interface Member { /** vpravo podél zábradlí a dopředu od středu skupinky (m) */ x: number; z: number; /** natočení proti směru, kam skupinka hledí */ turn: number; pose: number }
const from = <T>(table: readonly (readonly [T, number])[], r: number): T => table.find(([, w]) => r < w)![0];

/** Skupinka hledící do +z: dvojice vedle sebe, větší v oblouku čelem k sobě s jedním, kdo právě mluví. `reach` = její poloměr. */
export function company(rnd: () => number, n: number = from(SIZES, rnd())): { members: Member[]; reach: number } {
  const pose = () => from(POSES, rnd());
  if (n === 1) return { members: [{ x: 0, z: 0, turn: (rnd() - 0.5) * 0.9, pose: pose() }], reach: 0.3 };
  if (n === 2) {
    // za ruce drží levý z pohledu dvojice svou pravou; druhého přesně postaví `Crowd.joinHands`
    const hands = rnd() < HANDS, turn = hands ? 0 : 0.2 + 0.5 * rnd(), slip = hands ? 0 : (rnd() - 0.5) * 0.24;
    return { members: [{ x: -PAIR / 2, z: slip, turn, pose: hands ? CROWD_POSE.HAND_L : pose() }, { x: PAIR / 2, z: -slip, turn: -turn, pose: hands ? CROWD_POSE.HAND_R : pose() }], reach: PAIR / 2 + 0.3 };
  }
  // oblouk je otevřený dopředu, aby všichni viděli i na řeku; rozestup sousedů nejméně `APART`
  const arc = n === 6 ? 4.8 : n === 5 ? 4.4 : n === 4 ? 3.8 : 3, r = Math.max(0.5, APART / (2 * Math.sin(arc / (n - 1) / 2))), talks = Math.floor(rnd() * n);
  const members = Array.from({ length: n }, (_, k) => {
    const a = Math.PI + (k / (n - 1) - 0.5) * arc + (rnd() - 0.5) * 0.08;
    return { x: r * Math.sin(a), z: r * Math.cos(a), turn: Math.atan2(-Math.sin(a), -Math.cos(a)) + (rnd() - 0.5) * 0.3, pose: k === talks ? STATE.TALK : pose() };
  });
  return { members, reach: r + 0.3 };
}

/** místa skupinky se středem (x, z), která hledí směrem `heading`; `ground` = výška země */
export function placeCompany(members: readonly Member[], x: number, z: number, heading: number, ground: (x: number, z: number) => number): CrowdSpot[] {
  const c = Math.cos(heading), s = Math.sin(heading);
  return members.map((m) => { const px = x + c * m.x + s * m.z, pz = z - s * m.x + c * m.z; return [px, ground(px, pz), pz, heading + m.turn, m.pose]; });
}

/** mřížka obsazených míst: `free` = nikdo není blíž než `APART` */
export class Occupancy {
  private readonly cells = new Map<number, [number, number][]>();
  private key(x: number, z: number): number { return (Math.floor(x) + 32768) * 65536 + Math.floor(z) + 32768; }
  free(x: number, z: number): boolean {
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const [px, pz] of this.cells.get(this.key(x + i, z + j)) ?? []) if (Math.hypot(px - x, pz - z) < APART) return false;
    return true;
  }
  add(x: number, z: number): void { const k = this.key(x, z), list = this.cells.get(k); if (list) list.push([x, z]); else this.cells.set(k, [[x, z]]); }
}

/** skupinky na mostě: po dvou až šesti (součet od nuly) */
const BRIDGE_SIZES = [[2, 0.4], [3, 0.65], [4, 0.82], [5, 0.93], [6, 1]] as const;
/** lidí na metr mostu jako dřívější dvě řady, ať se dav nepřelévá na náměstí */
const BRIDGE_DENSITY = 2.05;
/** polovina volného průchodu (m), o kolik se vine od osy, rezerva od zábradlí a mezera mezi skupinkami */
const PASSAGE = 1, MEANDER = 1.7, PARAPET = 0.25, BETWEEN = 0.3;
/** kolik skupinek stojí přímo u zábradlí; ostatní v ploše mostu mimo průchod */
const AT_PARAPET = 0.35;
/** tři sousední skupinky téže strany v jedné linii a se stejným rozestupem (vypadají jako seřazené) */
function makesRow(side: readonly { s: number; off: number }[]): boolean {
  const g = [...side].sort((a, b) => a.s - b.s);
  return g.some((c, i) => {
    if (i < 2) return false;
    const a = g[i - 2], b = g[i - 1];
    return Math.abs(b.s - a.s - (c.s - b.s)) < 0.2 && Math.max(a.off, b.off, c.off) - Math.min(a.off, b.off, c.off) < 0.3;
  });
}

/** sochy a lucerny Karlova mostu jako kruhy [x, z, poloměr]; jinde nic nezabírají */
const OBSTACLES: readonly (readonly [number, number, number])[] = [
  ...CHARLES_STATUES.map((s) => [...toLocal(s.lat, s.lon), 1.3] as const),
  ...CHARLES_LAMPS.map(([lat, lon]) => [...toLocal(lat, lon), 0.6] as const),
];

export interface BridgeGroup { /** podél osy od začátku mostu a stranou od ní (m, znaménko = strana) */ s: number; off: number; reach: number; spots: CrowdSpot[] }

/** nejbližší bod lomené osy `p` [x, z, …]: úsek, poloha na něm, vzdálenost */
function onAxis(p: ArrayLike<number>, x: number, z: number): { i: number; t: number; d: number } {
  let best = { i: 0, t: 0, d: Infinity };
  for (let i = 0; i < p.length / 2 - 1; i++) {
    const ax = p[i * 2], az = p[i * 2 + 1], dx = p[i * 2 + 2] - ax, dz = p[i * 2 + 3] - az;
    const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1))), d = Math.hypot(x - ax - dx * t, z - az - dz * t);
    if (d < best.d) best = { i, t, d };
  }
  return best;
}

/** Střed volného průchodu (m od osy, se znaménkem): vine se mezi skupinkami a na koncích úseku se vrací na osu. */
function passage(total: number, rnd: () => number): (s: number) => number {
  const a = rnd() * Math.PI * 2, b = rnd() * Math.PI * 2;
  return (s) => {
    const wave = 1.6 * Math.sin((s / 29) * Math.PI * 2 + a) + 0.8 * Math.sin((s / 13) * Math.PI * 2 + b);
    return Math.max(-MEANDER, Math.min(MEANDER, wave * MEANDER)) * Math.max(0, Math.min(1, s / 8, (total - s) / 8));
  };
}

/**
 * Vzdálenost podél úseku, kde skupinka stojí: hloučky u některých soch a na místech s výhledem, jinde volněji.
 * Vrací losování s hustotou podle vah po metrech.
 */
function gathering(pts: ArrayLike<number>, total: number, rnd: () => number): () => number {
  const spots: [at: number, strength: number, spread: number][] = [];
  for (const [ox, oz, r] of OBSTACLES) {
    if (r < 1) continue; // jen sochy
    const q = onAxis(pts, ox, oz);
    if (q.d < 8) spots.push([along(pts, q), 6 * rnd() ** 3, 3]);
  }
  for (let at = rnd() * 30; at < total; at += 30 + rnd() * 50) spots.push([at, 2 + rnd() * 4, 7]);
  const sum: number[] = [];
  for (let m = 0, acc = 0; m < Math.ceil(total); m++) {
    acc += spots.reduce((w, [at, strength, spread]) => w + strength * Math.exp(-(((m + 0.5 - at) / spread) ** 2)), 0.3);
    sum.push(acc);
  }
  return () => {
    const v = rnd() * sum[sum.length - 1];
    let lo = 0, hi = sum.length - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (sum[mid] < v) lo = mid + 1; else hi = mid; }
    return Math.min(total, lo + rnd());
  };
}

/** vzdálenost od začátku lomené osy k bodu z `onAxis` */
function along(p: ArrayLike<number>, q: { i: number; t: number }): number {
  let s = 0;
  for (let i = 0; i <= q.i; i++) s += Math.hypot(p[i * 2 + 2] - p[i * 2], p[i * 2 + 3] - p[i * 2 + 1]) * (i === q.i ? q.t : 1);
  return s;
}

/**
 * Skupinky na mostech: nerovnoměrně po délce, část u zábradlí a ostatní v ploše, mezi nimi zůstává klikatý průchod.
 * `pts` je osa úseku [x, z, …], `heights` výška mostovky v jejích bodech. Obsazená místa jsou společná všem úsekům.
 */
export function bridgeCrowd(bridges: readonly { name: string; pts: ArrayLike<number>; heights: ArrayLike<number> }[], rnd: () => number): BridgeGroup[] {
  const out: BridgeGroup[] = [], taken = new Occupancy();
  // polovina šířky pro stání: Karlův most je užší
  for (const b of bridges) fill(b.pts, b.heights, b.name === 'Karlův most' ? 3.7 : 5.6, rnd, taken, out);
  return out;
}

function fill(pts: ArrayLike<number>, heights: ArrayLike<number>, edge: number, rnd: () => number, taken: Occupancy, out: BridgeGroup[]): void {
  const lengths = Array.from({ length: pts.length / 2 - 1 }, (_, i) => Math.hypot(pts[i * 2 + 2] - pts[i * 2], pts[i * 2 + 3] - pts[i * 2 + 1]));
  const total = lengths.reduce((a, b) => a + b, 0), quota = Math.floor(total * BRIDGE_DENSITY);
  const centre = passage(total, rnd), place = gathering(pts, total, rnd);
  const first = out.length;
  let atRail = 0;
  for (let tries = 0, count = 0; count < quota && tries < quota * 40; tries++) {
    const n = Math.min(from(BRIDGE_SIZES, rnd()), Math.max(2, quota - count)), { members, reach } = company(rnd, n);
    const at = place();
    let s = at, i = 0;
    while (i < lengths.length - 1 && s > lengths[i]) s -= lengths[i++];
    const ax = pts[i * 2], az = pts[i * 2 + 1], ux = (pts[i * 2 + 2] - ax) / (lengths[i] || 1), uz = (pts[i * 2 + 3] - az) / (lengths[i] || 1);
    const far = edge - reach;
    // podíl u zábradlí se počítá z postavených skupinek, ne z pokusů (uprostřed jich víc neprojde)
    const rail = atRail < AT_PARAPET * (out.length - first + 1);
    const off = rail ? (rnd() < 0.5 ? -1 : 1) * (far - rnd() * 0.5) : (rnd() * 2 - 1) * Math.max(0, far - 0.6);
    const side = off < 0 ? -1 : 1, nx = -uz * side, nz = ux * side;
    // většina hledí na řeku, někdo podél mostu nebo přes něj
    const look = rnd(), turn = look < 0.6 ? (rnd() - 0.5) * 1.4 : look < 0.85 ? (rnd() < 0.5 ? -1 : 1) * (Math.PI / 2 + (rnd() - 0.5)) : Math.PI + (rnd() - 0.5) * 1.4;
    const own = out.slice(first).filter((g) => Math.sign(g.off) === side);
    if (makesRow([...own, { s: at, off }])) continue;
    const cx = ax + ux * s - uz * off, cz = az + uz * s + ux * off;
    if (out.slice(first).some((g) => Math.abs(g.s - at) < g.reach + reach + BETWEEN && Math.abs(g.off - off) < g.reach + reach + BETWEEN)) continue;
    const spots = placeCompany(members, cx, cz, Math.atan2(nx, nz) + turn, (x, z) => {
      const q = onAxis(pts, x, z);
      return heights[q.i] + (heights[q.i + 1] - heights[q.i]) * q.t;
    });
    if (!spots.every(([x, , z]) => {
      const q = onAxis(pts, x, z), j = q.i * 2, dx = pts[j + 2] - pts[j], dz = pts[j + 3] - pts[j + 1];
      // za čelem úseku projekce skončí na krajním bodě: tam mostovka není
      if ((q.i === 0 && q.t === 0) || (q.i === lengths.length - 1 && q.t === 1)) return false;
      // strana od osy: kladná ve směru (-uz, ux)
      const v = q.d * Math.sign((z - pts[j + 1]) * dx - (x - pts[j]) * dz);
      return q.d <= edge - PARAPET && Math.abs(v - centre(along(pts, q))) >= PASSAGE && taken.free(x, z) && !OBSTACLES.some(([ox, oz, r]) => Math.hypot(x - ox, z - oz) < r);
    })) continue;
    for (const [x, , z] of spots) taken.add(x, z);
    out.push({ s: at, off, reach, spots });
    count += spots.length;
    if (rail) atRail++;
  }
}

/** Jak silně se `s` sekund po půlnoci tleská (0–1): prvních 12 s všichni vybraní, do 35 s potlesk doznívá. */
export const midnightCheer = (s: number): number => (s < 0 || s >= 35 ? 0 : s < 12 ? 1 : 1 - (s - 12) / 23);

/** Má běžet fronta tleskajících variant (31. 12. od 23:45 až do konce oslavy 1. 1. ve 2:00)? */
export const shouldPrepareCheer = (day: { m: number; d: number }, hour: number): boolean =>
  (day.m === 12 && day.d === 31 && hour >= 23.75) || (day.m === 1 && day.d === 1 && hour < 2);
