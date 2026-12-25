import { addSpan, MAINTENANCE_KINDS, type MaintenanceKind, type Span } from '../activities/maintenanceLogic';
import { POSITION_LIMIT } from '../geo/limits';
import type { RouteStep } from '../roads/RoadGraph';
import { KEEP } from '../world/ploughTrack';

export interface MaintenanceResult { stars: number; pay: number; fraction: number; seconds: number }
export interface MaintenanceShift {
  kind: MaintenanceKind; steps: RouteStep[]; fingerprint: number; spans: Span[][]; clock: number;
  truck: { x: number; z: number; h: number; y: number; tunnelId?: number };
}
/** odhrnuté pruhy (`PloughTrack.save`) a `time.abs`, ke kterému platí */
export interface PloughSave { at: number; swaths: number[] }
export interface MaintenanceSave { shift?: MaintenanceShift; last?: MaintenanceResult; plough?: PloughSave }

const obj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const between = (x: unknown, lo: number, hi: number): x is number => typeof x === 'number' && x >= lo && x <= hi;
const whole = (x: unknown, lo: number, hi: number): x is number => between(x, lo, hi) && Number.isInteger(x);

function shiftFrom(s: unknown): MaintenanceShift | undefined {
  if (!obj(s) || !MAINTENANCE_KINDS.includes(s.kind as MaintenanceKind) || !whole(s.fingerprint, -2147483648, 2147483647) ||
      !between(s.clock, 0, 900) || !Array.isArray(s.steps) || s.steps.length < 1 || s.steps.length > 32 ||
      !Array.isArray(s.spans) || s.spans.length !== s.steps.length || !obj(s.truck)) return;
  const { x, z, h, y } = s.truck;
  const tunnelId = whole(s.truck.tunnelId, 1, Number.MAX_SAFE_INTEGER) ? s.truck.tunnelId : undefined;
  if (!between(x, -POSITION_LIMIT, POSITION_LIMIT) || !between(z, -POSITION_LIMIT, POSITION_LIMIT) || !between(h, -Math.PI, Math.PI) || !between(y, -10, 500)) return;
  const steps: RouteStep[] = [], spans: Span[][] = [];
  for (let i = 0; i < s.steps.length; i++) {
    const r: unknown = s.steps[i], visits: unknown = s.spans[i];
    if (!obj(r) || !whole(r.edge, 0, 1_000_000) || typeof r.forward !== 'boolean' || !between(r.s0, 0, 2000) ||
        !between(r.s1, 0, 2000) || !Array.isArray(visits) || visits.length > 2048) return;
    steps.push({ edge: r.edge, forward: r.forward, s0: r.s0, s1: r.s1 });
    const merged: Span[] = [];
    for (const pair of visits) {
      if (!Array.isArray(pair) || pair.length !== 2 || !between(pair[0], 0, 850) || !between(pair[1], pair[0], 850)) return;
      addSpan(merged, pair[0], pair[1]);
    }
    spans.push(merged);
  }
  return { kind: s.kind as MaintenanceKind, steps, fingerprint: s.fingerprint, spans, clock: s.clock, truck: { x, z, h, y, tunnelId } };
}

function ploughFrom(p: unknown): PloughSave | undefined {
  if (!obj(p) || !between(p.at, 0, 1e11) || !Array.isArray(p.swaths) || !p.swaths.length || p.swaths.length % 5 || p.swaths.length > KEEP * 5) return;
  const swaths: unknown[] = p.swaths;
  return swaths.every((v, i): v is number => (i % 5 < 4 ? between(v, -POSITION_LIMIT, POSITION_LIMIT) : between(v, 0, 1))) ? { at: p.at, swaths: [...swaths] } : undefined;
}

export function sanitizeMaintenance(input: unknown): MaintenanceSave | undefined {
  if (!obj(input)) return;
  const shift = shiftFrom(input.shift);
  const a = input.last;
  const last = obj(a) && whole(a.stars, 1, 5) && whole(a.pay, 0, 1000) && between(a.fraction, 0, 1) && between(a.seconds, 0, 900)
    ? { stars: a.stars, pay: a.pay, fraction: a.fraction, seconds: a.seconds } : undefined;
  const plough = ploughFrom(input.plough);
  return shift || last || plough ? { shift, last, ...(plough ? { plough } : {}) } : undefined;
}
