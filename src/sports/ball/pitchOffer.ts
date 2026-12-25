// Nabídka míčových her u hřiště: jen evidence hřišť z načtených dlaždic a podmínky. Samotný zápas se stahuje až po volbě.
import data from '../../data/ballPitches.json';
import type { PitchRec } from '../../data/types';
import type { LoadedTile } from '../../world/WorldStream';
import { tileOf } from '../../data/worldCodec.mjs';
import { toLocal } from './matchTypes';

export type BallSport = 'football' | 'futnet';
export interface BallPitch { id: number; tile: string; sport: BallSport; rec: PitchRec }
export interface PlayConditions { hour: number; temp: number; rain: number; snow: number; snowCover: number; wind: number; thunder: boolean; lit: boolean }
export type Closed = 'hours' | 'weather' | 'dark';

const IDS: Record<BallSport, ReadonlySet<number>> = { football: new Set(data.football), futnet: new Set(data.futnet) };

export function playableSport(id: number, p: PitchRec): BallSport | null {
  if (p.sport === 'soccer') return IDS.football.has(id) && p.length >= 18 && p.length <= 55 && p.width >= 11 ? 'football' : null;
  return p.sport === 'futnet' && IDS.futnet.has(id) && p.length > 13 ? 'futnet' : null;
}

/** Proč se teď nehraje, nebo null. Kluzký, zasněžený nebo rozmoklý povrch, silný vítr a tma bez lamp hru ukončí. */
export function closedReason(sport: BallSport, c: PlayConditions): Closed | null {
  if (c.hour < 7 || c.hour >= 22) return 'hours';
  const wind = sport === 'futnet' ? 10 : 16, rain = sport === 'futnet' ? 0.25 : 0.95;
  if (c.temp < -8 || c.rain >= rain || c.snow >= 0.25 || c.snowCover >= 0.08 || c.wind >= wind || c.thunder) return 'weather';
  return c.lit ? null : 'dark';
}

/** Kolik hráčů na stranu se na hřiště vejde; 5 + 1 vyžaduje aspoň 38 × 18 m. */
export function footballSizes(p: PitchRec): (3 | 6)[] { return p.length >= 38 && p.width >= 18 ? [3, 6] : [3]; }

export class BallPitches {
  private tiles = new Map<string, BallPitch[]>();

  add(t: LoadedTile): void {
    const found: BallPitch[] = [];
    for (const a of t.data.areas) {
      const rec = a.pitch, sport = rec && playableSport(a.id, rec);
      if (!rec || !sport) continue;
      const [tx, tz] = tileOf(rec.x, rec.z);
      if (tx === t.data.tx && tz === t.data.tz) found.push({ id: a.id, tile: t.key, sport, rec });
    }
    if (found.length) this.tiles.set(t.key, found); else this.tiles.delete(t.key);
  }
  remove(key: string): void { this.tiles.delete(key); }
  has(p: BallPitch): boolean { return this.tiles.get(p.tile)?.includes(p) ?? false; }
  all(): BallPitch[] { return [...this.tiles.values()].flat(); }

  nearest(x: number, z: number, margin = 3.5): BallPitch | null {
    let best: BallPitch | null = null, bd = Infinity;
    for (const list of this.tiles.values()) for (const p of list) {
      const q = toLocal(p.rec, x, z), d = Math.hypot(q.x, q.z);
      if (Math.abs(q.x) <= p.rec.width / 2 + margin && Math.abs(q.z) <= p.rec.length / 2 + margin && d < bd) { best = p; bd = d; }
    }
    return best;
  }
}
