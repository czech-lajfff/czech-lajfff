// Pokrytí je sjednocení skutečně projetých intervalů na přidělených orientovaných hranách.
export type MaintenanceKind = 'sweep' | 'water' | 'salt' | 'plough';
export const MAINTENANCE_KINDS: readonly MaintenanceKind[] = ['sweep', 'water', 'salt', 'plough'];
export const WORK_SPEED = 30 / 3.6;
export const MIN_COVERAGE = 0.75;

export function rateCoverage(fraction: number, clock: number, limit: number, base: number) {
  const stars = (fraction >= 0.95 ? 4 : fraction >= 0.85 ? 3 : 2) + Number(clock <= limit * 0.8);
  return { stars, pay: base * fraction, tip: 0 };
}
export type Span = [lo: number, hi: number];
interface Point { x: number; z: number }
export interface WorkSegment {
  step: number; x: number; z: number; dx: number; dz: number; length: number; offset: number; radius: number;
}

export function maintenanceKind(month: number, snow: number, cover: number, temp: number, wet: number): MaintenanceKind {
  const winter = month >= 11 || month <= 3;
  if (winter && (snow >= 0.1 || cover >= 0.15)) return 'plough';
  if (winter && temp <= 0 && wet >= 0.15) return 'salt';
  return month >= 5 && month <= 9 && temp >= 20 && wet < 0.25 ? 'water' : 'sweep';
}

export function addSpan(spans: Span[], lo: number, hi: number): number {
  if (!(hi > lo)) return 0;
  const epsilon = 1e-8; // zaokrouhlení téže projekce ve dvou vzorcích
  let i = 0;
  while (i < spans.length && spans[i][1] + epsilon < lo) i++;
  if (spans[i] && spans[i][0] <= lo && spans[i][1] >= hi) return 0;
  let j = i, replaced = 0;
  while (j < spans.length && spans[j][0] <= hi + epsilon) {
    const [a, b] = spans[j++];
    lo = Math.min(lo, a); hi = Math.max(hi, b); replaced += b - a;
  }
  spans.splice(i, j - i, [lo, hi]);
  return Math.max(0, hi - lo - replaced);
}

export const spanLength = (spans: Span[]): number => spans.reduce((m, [a, b]) => m + b - a, 0);

/** Promítne krátký skutečný pohyb do směru ulice. Interval ořízne na šířku vozovky a konce dílu.
 * Křížení napříč, couvání a skoky v poloze nic nepřidají. Mezi vzorky se nepřemosťují chybějící metry. */
export function coverMovement(segments: readonly WorkSegment[], spans: Span[][], a: Point, b: Point, dt: number): number {
  const vx = b.x - a.x, vz = b.z - a.z, travel = Math.hypot(vx, vz);
  if (!(dt > 0 && travel > 0.0001 && travel <= WORK_SPEED * dt + 0.03)) return 0;
  let added = 0;
  for (const s of segments) {
    const u = vx * s.dx + vz * s.dz;
    if (u < travel * 0.7) continue;
    const ax = a.x - s.x, az = a.z - s.z;
    const along = ax * s.dx + az * s.dz;
    if (along >= s.length || along + u <= 0) continue;
    const cross = ax * s.dz - az * s.dx, v = vx * s.dz - vz * s.dx;
    let lo = 0, hi = 1;
    if (Math.abs(v) < 1e-8) { if (Math.abs(cross) > s.radius) continue; }
    else {
      const t0 = (-s.radius - cross) / v, t1 = (s.radius - cross) / v;
      lo = Math.max(lo, Math.min(t0, t1)); hi = Math.min(hi, Math.max(t0, t1));
    }
    if (hi <= lo) continue;
    added += addSpan(spans[s.step], s.offset + Math.max(0, along + u * lo),
      s.offset + Math.min(s.length, along + u * hi));
  }
  return added;
}

/** Čeká na voze v poloze `p` ve směru `dx`, `dz` do `reach` metrů neodhrnutý kus trasy? Vrátí jeho krok, jinak −1. */
export function workAhead(segments: readonly WorkSegment[], spans: readonly Span[][], p: Point, dx: number, dz: number, reach: number): number {
  for (const s of segments) {
    const u = dx * s.dx + dz * s.dz, ax = p.x - s.x, az = p.z - s.z, along = ax * s.dx + az * s.dz;
    if (u < 0.7 || along >= s.length || along + reach <= 0 || Math.abs(ax * s.dz - az * s.dx) > s.radius) continue;
    const lo = s.offset + Math.max(0, along), hi = s.offset + Math.min(s.length, along + reach);
    if (!spans[s.step].some(([a, b]) => a <= lo + 0.05 && b >= hi - 0.05)) return s.step;
  }
  return -1;
}

/** radlice se spustí nebo zvedne za tolik sekund */
export const BLADE_TIME = 2;
/** zdvih radlice nad vozovkou (m) a mezera pod ní při práci */
export const BLADE_UP = 0.24, BLADE_GAP = 0.005;
/** plynulý pohyb: `t` 0 = na vozovce, 1 = nahoře */
export const bladeHeight = (t: number): number => BLADE_GAP + (BLADE_UP - BLADE_GAP) * t * t * (3 - 2 * t);
export const moveBlade = (t: number, down: boolean, dt: number): number => Math.max(0, Math.min(1, t + (down ? -dt : dt) / BLADE_TIME));

export const shiftLimit = (meters: number, roadTime: number): number => Math.ceil(60 + meters / 4 + roadTime);
export function shiftBase(kind: MaintenanceKind, seconds: number): number {
  // Praha, říjen 2026: středy nabízených měsíčních mezd / modelových 174 h. Zdroje v docs/visuals/udrzba-silnic.md.
  const monthPay = kind === 'salt' || kind === 'plough' ? 49_000 : 47_500;
  return monthPay / 174 * seconds / 3600;
}
