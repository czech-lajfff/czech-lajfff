// Krátké pěší okruhy na Královské cestě; osy ulic a mostu podle roads.bin (OSM).
// První bod je zastávka s výkladem. Délka se počítá jednou, v metrech.
import { angleDiff, wrap } from '../core/util';
import { arcOrder, guidedSlot } from './guidedGroup';

type Point = readonly [number, number];
const SPEED = 1.1, TALK = 75;
/** `up` = výška nad zemí, kam se při ukazování dívají (m) */
function route(points: Point[], lookAt: Point, up: number, bridge = false) {
  let length = 0;
  const legs = points.map(([x, z], i) => {
    const [nx, nz] = points[(i + 1) % points.length];
    const len = Math.hypot(nx - x, nz - z), start = length;
    length += len;
    return { x, z, dx: (nx - x) / len, dz: (nz - z) / len, start, len };
  });
  const xs = points.map(p => p[0]), zs = points.map(p => p[1]);
  return { legs, length, lookAt, up, bridge, minX: Math.min(...xs), maxX: Math.max(...xs),
    minZ: Math.min(...zs), maxZ: Math.max(...zs) };
}

export const TOUR_ROUTES = [
  // Pohled k Týnu, pak podél jižní strany náměstí a pěší Celetnou.
  route([[-13, 30], [32, 29], [62, 25], [111, 27], [146, 35], [230, 38], [231, 40],
    [146, 38], [111, 25.5], [61, 23], [30, 34], [-32, 37]], [104, -31], 30),
  // Sv. Jan Nepomucký na severním parapetu; dvě stopy po mostovce.
  route([[-791, 98], [-822, 92], [-865, 82], [-927, 63], [-928, 66],
    [-866, 85], [-824, 95], [-640, 128], [-639, 125]], [-791, 91], 3, true),
  // Hradčanské náměstí – k průčelí Hradu.
  route([[-1750, -252], [-1742, -251], [-1719, -245], [-1714, -241], [-1712, -234],
    [-1714, -227], [-1721, -220], [-1820, -196], [-1844, -191], [-1847, -240],
    [-1856, -261], [-1798, -256]], [-1640, -280], 12),
];

export function tourCount(hour: number, month: number, rain: number): number {
  if (hour < 9 || hour >= 18) return 0;
  const peak = month >= 4 && month <= 10 ? 3 : 2;
  return Math.max(0, peak - Number(hour < 10 || hour >= 16) - Number(rain > 0.15));
}

export function partySize(index: number, day: number): number {
  return 8 + ((index * 7 + day * 5) % 18);
}

/** Nezávislé na FPS i na tom, kdy se hráč přiblížil. `talk` = jak dlouho už průvodce na zastávce stojí (s). */
export function tourPhase(r: typeof TOUR_ROUTES[number], seconds: number) {
  const t = wrap(seconds - 12 * 3600, TALK + r.length / SPEED);
  return { distance: Math.max(t - TALK, 0) * SPEED, stopped: t < TALK, talk: Math.min(t, TALK) };
}

/** Průvodce mluví čelem ke skupině a párkrát na pár sekund ukáže na památku; lidé se za rukou podívají o chvilku později. */
export function tourShows(phase: ReturnType<typeof tourPhase>, delay = 0): boolean {
  const s = phase.talk - delay;
  return phase.stopped && [22, 41, 60].some((from) => s >= from && s < from + 5);
}

/** na tak dlouhém kusu trasy se dvojstup rozestoupí do půlkruhu a zase složí (m) */
const SPREAD = 6;
const RING = 1.9, RING_GAP = 0.95, ABREAST_STANDING = 0.85;
/** na mostě stojí v řadách podél parapetu, aby nechali místo ostatním */
const BRIDGE_ROW = 9;

/** za jak dlouho (s) po ukázání se kdo ohlédne */
export const tourDelay = (i: number) => 0.3 + (i * 7 % 10) * 0.12;

/** Místo u výkladu: průvodce mezi skupinou a památkou, lidé v půlkruzích kolem něj. */
function listening(r: typeof TOUR_ROUTES[number], i: number, n: number) {
  const { x, z } = r.legs[0], dx = r.lookAt[0] - x, dz = r.lookAt[1] - z, len = Math.hypot(dx, dz), fx = dx / len, fz = dz / len;
  let k = i - 1, rest = n - 1, ring = 0, side: number, back: number;
  const room = () => (r.bridge ? BRIDGE_ROW : 1 + Math.floor((RING + ring * RING_GAP) * Math.PI * 0.8 / ABREAST_STANDING));
  while (k >= room()) { k -= room(); rest -= room(); ring++; }
  const count = Math.min(rest, room()), place = arcOrder(count)[k], off = place - (count - 1) / 2;
  if (r.bridge) { side = off * 0.8 + (ring % 2) * 0.3; back = 1.1 + ring * 0.85 - Math.abs(off) * 0.08; }
  else {
    const radius = RING + ring * RING_GAP, a = off * ABREAST_STANDING / radius;
    side = Math.sin(a) * radius; back = Math.cos(a) * radius;
  }
  return { x: x - fx * back - fz * side, z: z - fz * back + fx * side };
}

function onRoute(r: typeof TOUR_ROUTES[number], at: number, lane: number) {
  const s = wrap(at, r.length);
  const j = Math.max(0, r.legs.findIndex(l => s < l.start + l.len));
  const l = r.legs[j], d = s - l.start;
  const next = r.legs[(j + 1) % r.legs.length];
  const turn = Math.max(0, 1 - (l.len - d) / Math.min(1, l.len));
  return {
    x: l.x + l.dx * d - lane * (l.dz + turn * (next.dz - l.dz)),
    z: l.z + l.dz * d + lane * (l.dx + turn * (next.dx - l.dx)),
    h: Math.atan2(l.dx, l.dz),
  };
}

/**
 * Členové sledují tutéž lomenou čáru ve dvojicích až trojici, nezkracují si rohy přes domy a na zastávce se rozestoupí.
 * `i` = 0 je průvodce, `n` počet lidí i s ním.
 */
export function tourPose(r: typeof TOUR_ROUTES[number], phase: ReturnType<typeof tourPhase>, i: number, n: number) {
  if (!i) {
    const p = onRoute(r, phase.distance, 0);
    const h = Math.atan2(r.lookAt[0] - p.x, r.lookAt[1] - p.z);
    return { x: p.x, z: p.z, h: !phase.stopped ? p.h : tourShows(phase) ? h : angleDiff(0, h + Math.PI), walking: !phase.stopped };
  }
  const slot = guidedSlot(i - 1, n - 1);
  // dráha vůči zastávce: záporná = ještě dochází (i když už průvodce mluví), 0 = stojí u výkladu, kladná = odešel
  const at = phase.stopped ? Math.min(0, phase.talk * SPEED - slot.back)
    : phase.distance > r.length / 2 ? phase.distance - r.length - slot.back : Math.max(0, phase.distance - slot.back);
  const blend = (q: number) => { const u = Math.max(0, 1 - Math.abs(q) / SPREAD); return u * u * (3 - 2 * u); };
  const w = blend(at);
  const walking = at !== 0;
  if (!w) return { ...onRoute(r, at, slot.lat), walking };
  const place = (q: number, k: number) => {
    const a = onRoute(r, q, slot.lat), b = listening(r, i, n);
    return { x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k };
  };
  const p = place(at, w);
  if (!walking) {
    // poslouchají čelem k průvodci; když ukáže, natočí se k památce jen napůl a dohlédnou hlavou
    const h = Math.atan2(r.legs[0].x - p.x, r.legs[0].z - p.z);
    const turn = tourShows(phase, tourDelay(i)) ? angleDiff(h, Math.atan2(r.lookAt[0] - p.x, r.lookAt[1] - p.z)) / 2 : 0;
    return { ...p, h: angleDiff(0, h + turn), walking };
  }
  const q = place(at + 0.05, blend(at + 0.05));
  return { ...p, h: Math.atan2(q.x - p.x, q.z - p.z), walking };
}
