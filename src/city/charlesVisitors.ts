import { CHARLES_STATUES } from '../data/charlesBridge';
import { toLocal } from '../geo/proj';

const statues = CHARLES_STATUES.filter(s => s.kind !== 'bruncvik').map(s => toLocal(s.lat, s.lon));

/** Z kraje mostu hledí na sousední sochu, mezi sochami přes zábradlí k řece. */
export function bridgeView(x: number, z: number, heading: number): number {
  const statue = statues.find(([sx, sz]) => (x - sx) ** 2 + (z - sz) ** 2 < 5 ** 2);
  return statue ? Math.atan2(statue[0] - x, statue[1] - z) : heading - Math.PI / 2;
}

export function peakSeason(month: number): boolean {
  return month >= 6 && month <= 9;
}

// Středy průchodů obou věží. Navazující ulice na obou březích pokračují zhruba po ose mostu.
const westGate = { x: -1013, z: 36 };
const eastGate = { x: -555, z: 146 };
const axisX = 0.972, axisZ = 0.233;
export type BridgeDirection = -1 | 1;
type Point = { x: number; z: number };

export function bridgeDistance(from: Point, to: Point, direction: BridgeDirection): number {
  return ((to.x - from.x) * axisX + (to.z - from.z) * axisZ) * direction;
}

/** Před výstupní branou přesměrujeme postupně volná místa na její druhou stranu.
 * Při nástupu od města doplňujeme stejným způsobem chodce na přilehlé části mostu. */
export function bridgeApproach(p: Point, direction: BridgeDirection) {
  if (Math.abs(p.z - (83 + (p.x + 866) * (p.x < -866 ? 0.29 : 0.204))) > 32) return null;
  for (const [gate, exit] of [[westGate, -1], [eastGate, 1]] as const) {
    const distance = bridgeDistance(p, gate, direction);
    const outgoing = direction === exit;
    if (distance > 80 || distance < (outgoing ? -200 : -80)) continue;
    return {
      outgoing,
      progress: Math.max(0, Math.min(1, 1 - distance / 80)),
      band(q: Point): number {
        const ahead = bridgeDistance(p, q, direction);
        const beyondGate = bridgeDistance(gate, q, direction);
        const lateral = (q.z - p.z) * axisX - (q.x - p.x) * axisZ;
        if (ahead < 40 || ahead >= 200 || (!outgoing && beyondGate < 0) || Math.abs(lateral) > 30) return -1;
        return Math.floor((ahead - 40) / 20);
      },
    };
  }
  return null;
}

// Kolem obou věží ponecháme běžný provoz i při pohledu ze středu mostu.
export function visitorSection(x: number, z: number): boolean {
  if (x < -933 || x > -636) return false;
  const axis = 83 + (x + 866) * (x < -866 ? 0.32 : 0.204);
  return Math.abs(z - axis) <= 10;
}

// Počty do 100 m, nikoliv nový limit celého města. Podklady v docs/KARLUV-MOST-CHODCI.md.
export function visitorTarget(x: number, z: number, month: number, hour: number, density: number, rain: number): number {
  return visitorSection(x, z) ? visitorDemand(month, hour, density, rain) : 0;
}

export function visitorDemand(month: number, hour: number, density: number, rain: number): number {
  if (density < 0.5 || month < 3 || month > 11 || hour <= 8 || hour >= 21) return 0;
  const season = peakSeason(month) ? 1 : 0.52;
  const peak = Math.min(100, 110 * density);
  const light = Math.min(1, (hour - 8) / 3, (21 - hour) / 4);
  return Math.round(peak * season * light * Math.max(0, 1 - 2 * rain));
}
