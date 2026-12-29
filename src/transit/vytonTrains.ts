// Železniční most pod Vyšehradem: nejvýš 20 km/h a jeden vlak (Správa železnic, docs/visuals/most-vyton.md).
// Jízdní řády se nemění, vlak jen zpomalí a druhý počká před mostem.
import type { Polyline } from '../core/util';
import { vytonSection } from '../world/vytonProfile';
import { DECEL } from './transitMotion';

export const VYTON_V = 20 / 3.6;
/** tři říční pole (X, m) */
const WEST = -665, EAST = -452;
/** odsud si vlak most zamlouvá; z plné rychlosti do stopčáry potřebuje asi 220 m */
const CLAIM = 300;
/** stopčára před mostem */
const STOP = 2;

export type Zone = readonly [number, number];

/** Úsek trasy [od, do] na mostě; null = trasa přes něj nevede. */
export function vytonZone(track: Polyline, step = 2): Zone | null {
  const { pts, length } = track;
  if (!pts.some((v, i) => !(i & 1) && v < EAST) || !pts.some((v, i) => !(i & 1) && v > WEST)) return null;
  let from = Infinity, to = -Infinity;
  for (let s = 0; s <= length; s += step) {
    const [x, z] = track.sample(s);
    if (x >= WEST && x <= EAST && Math.abs(z - vytonSection(x).z) < 8) { from = Math.min(from, s); to = Math.max(to, s); }
  }
  return from < to ? [from, to] : null;
}

/** vlak: `s` = čelo na trase (m) */
export interface BridgeTrain { s: number; length: number; speed: number }

export class VytonBridge<T extends BridgeTrain> {
  private owner: { train: T; zone: Zone } | null = null;

  /** `running` = vlak je pořád v provozu na trati (jinak most uvolní) */
  constructor(private readonly running: (train: T) => boolean) {}

  /** Nejvyšší rychlost a místo, před kterým musí vlak zastavit. */
  limit(train: T, zone: Zone): { speed: number; hold: number } {
    const [from, to] = zone, tail = train.s - train.length;
    const o = this.owner;
    if (o && (!this.running(o.train) || o.train.s < o.zone[0] - CLAIM || o.train.s - o.train.length > o.zone[1])) this.owner = null;
    if (tail > to || train.s < from - CLAIM) return { speed: Infinity, hold: Infinity };
    const gap = from - train.s;
    // stojící před mostem (za vozem před sebou) most nedrží, jinak by ten před ním čekal navždy
    const h = this.owner, idle = h && h.train !== train && h.train.speed < 0.1 && h.zone[0] - h.train.s >= STOP;
    if (!h || idle) this.owner = { train, zone };
    // kdo už na mostě je (naplnění okolí, skok času), ten ho dojede
    const hold = this.owner!.train !== train && gap >= STOP ? from - STOP : Infinity;
    return { speed: gap > 0 ? Math.sqrt(VYTON_V * VYTON_V + 2 * DECEL.train * gap) : VYTON_V, hold };
  }
}
