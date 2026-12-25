// Co z MHD právě slouží: jediné místo, kterého se ptá plánovač cesty i odjezdy na označníku. Spojuje zavřené stanice metra
// (metroClosures) a linky zkrácené před uzavřenou tratí závodu (eventClosure).
import type { Polyline } from '../core/util';
import type { EventClosure } from './eventClosure';
import { metroClosures } from './metroClosures';

interface Call { line: { route: { short: string }; track: Polyline; stopS: readonly number[] }; i: number }
type Closure = Pick<EventClosure, 'active' | 'ranges'>;

/** Leží zastávka až za začátkem uzavírky? Vozy končí před ní. */
export function stopShut({ line, i }: Call, closure: Closure): boolean {
  const shut = closure.ranges(line.track);
  return shut.length > 0 && shut[0] <= line.stopS[i];
}

/** Linky, které na zastávku právě dojedou; bez uzavírky všechny. */
export function openLines(stop: { lines: ReadonlySet<string>; calls: readonly Call[] }, closure: Closure): ReadonlySet<string> {
  if (!closure.active) return stop.lines;
  return new Set(stop.calls.filter(c => !stopShut(c, closure)).map(c => c.line.route.short));
}

/** Stanice metra, ve kterých se dá nastoupit. */
export function openStations<T extends { name: string }>(stations: readonly T[], date: Date | undefined, seconds: number): T[] {
  const closed = metroClosures(date, seconds);
  return stations.filter(s => !closed.has(s.name));
}
