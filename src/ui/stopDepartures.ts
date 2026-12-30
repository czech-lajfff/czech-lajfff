import { getLanguage, t } from '../i18n';
import type { Line, Transit } from '../transit/Transit';
import { stopShut } from '../transit/openService';
import { isNightRoute, nextDepartures, nightTramDepartures, stopCall, waitFor } from '../transit/schedule';
import { arrivalSeconds } from '../transit/transitMotion';

type Stop = Transit['stops'][number];
type Traffic = Pick<Transit, 'date' | 'cars' | 'closure' | 'lineActive'>;

type Row = { wait: number; line: string; direction: string };

function* arrivals(line: Line, i: number, cars: Traffic['cars']): Iterable<number> {
  for (const car of cars) {
    if (car.line !== line || car.temp || car.next > i || car.s > line.stopS[i] + 1) continue;
    const wait = arrivalSeconds(car, i);
    if (Number.isFinite(wait)) yield wait;
  }
}

function scheduledNightWaits(line: Line, i: number, date: Date, seconds: number): number[] {
  if (line.route.mode !== 'tram' || !isNightRoute(line.route) || !line.variant.deps) return [];
  const deps = nightTramDepartures(line.variant.deps, date, seconds);
  return nextDepartures(deps, seconds, 2, line.variant.stops[i].t ?? 0)
    .map(dep => waitFor(dep % 86400, seconds)).filter(wait => wait < 2 * 3600);
}

export function stopDepartureWait(line: Line, i: number, traffic: Traffic, seconds: number): number {
  let wait = Infinity;
  for (const next of arrivals(line, i, traffic.cars)) wait = Math.min(wait, next);
  return Number.isFinite(wait) ? wait : scheduledNightWaits(line, i, traffic.date, seconds)[0] ?? Infinity;
}

/** Noční tabule sdružuje oba směry podle jména zastávky, nikoli podle označníku. */
export function nightConnections(stop: string, lines: readonly Line[], date: Date, seconds: number) {
  const connections: { line: Line; from: number; next: number[]; wait: number }[] = [];
  for (const line of lines) {
    const v = line.variant;
    if (line.route.mode !== 'tram' || !isNightRoute(line.route) || !v.deps) continue;
    const from = v.stops.findIndex(s => s.name === stop);
    if (from < 0 || from === v.stops.length - 1) continue;
    const next = nextDepartures(nightTramDepartures(v.deps, date, seconds), seconds, 2, v.stops[from].t ?? 0)
      .filter(dep => waitFor(dep % 86400, seconds) < 2 * 3600);
    if (next.length) connections.push({ line, from, next, wait: waitFor(next[0] % 86400, seconds) });
  }
  return connections;
}

/** Dva nejbližší spoje od označníku. Interval mezi spoji není čas příjezdu. */
export function stopDepartures(st: Stop, traffic: Traffic, seconds: number): string {
  const rows: Row[] = [];
  for (const { line, i } of st.calls) {
    const { route, variant } = line;
    if (i >= variant.stops.length - 1 || !traffic.lineActive(line)) continue;
    if (!stopCall(route, variant, i, traffic.date, seconds).running || stopShut({ line, i }, traffic.closure)) continue;
    const live = [...arrivals(line, i, traffic.cars)];
    const waits = live.length ? live : scheduledNightWaits(line, i, traffic.date, seconds);
    for (const next of waits) rows.push({ wait: next, line: route.short, direction: variant.headsign });
  }
  return formatRows(rows);
}

function formatRows(rows: Row[]): string {
  return rows.sort((a, b) => a.wait - b.wait).slice(0, 2).map(({ wait, line, direction }) => {
    const when = wait < 45 ? t('transit.stopNow') : t('transit.stopIn', { min: Math.round(wait / 60) });
    return `${line} → ${direction} · ${when}`;
  }).join('\n');
}

/** Přepočet jen u označníku, nejvýš jednou za sekundu, ihned při změně jazyka či místa. */
export class StopDepartures {
  private stop?: Stop;
  private language = '';
  private second = -1;
  private text = '';
  private night?: string;

  readNight(st: Stop, traffic: Transit, seconds: number): string {
    this.read(st, traffic, seconds);
    return this.night ??= formatRows(nightConnections(st.name, traffic.lines, traffic.date, seconds)
      .map(({ line, wait }) => ({ line: line.route.short, direction: line.variant.headsign, wait })));
  }

  read(st: Stop, traffic: Traffic, seconds: number): string {
    const second = Math.floor(seconds), language = getLanguage();
    if (this.stop !== st || this.second !== second || this.language !== language) {
      this.night = undefined;
      this.stop = st;
      this.second = second;
      this.language = language;
      this.text = stopDepartures(st, traffic, seconds);
    }
    return this.text;
  }
}
