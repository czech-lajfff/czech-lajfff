import type { TransitMode } from '../data/types';
import { routeColors } from '../transit/routePalette';
import { escapeHtml } from './phoneHome';
import { getLanguage, t } from '../i18n';
import type { Line, Transit } from '../transit/Transit';
import { stopShut } from '../transit/openService';
import { holidayNightEvery } from '../transit/holidayService';
import { isNightRoute, nextDepartures, nightTramDepartures, stopCall, waitFor, type StopCall } from '../transit/schedule';
import { arrivalSeconds } from '../transit/transitMotion';

type Stop = Transit['stops'][number];
type Traffic = Pick<Transit, 'date' | 'cars' | 'closure' | 'lineActive'>;

type Row = { wait: number; line: string; direction: string };

/** Linka je čitelná i bez znalosti barvy, v tabulce zabírá šířku samotného označení. */
export function departureBadge(mode: TransitMode, line: string): string {
  const { color, text } = routeColors(mode, line);
  return `<b class="departure-line" style="--line-color:${color};--line-text:${text}">${escapeHtml(line)}</b>`;
}

function* arrivals(line: Line, i: number, cars: Traffic['cars']): Iterable<number> {
  for (const car of cars) {
    if (car.line !== line || car.temp) continue;
    // stojící vůz má `next` už za zastávkou, ale dá se do něj nastoupit
    if (car.stoppedAt === i && car.dwell > 0.5) { yield 0; continue; }
    if (car.next > i || car.s > line.stopS[i] + 1) continue;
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

/**
 * Stav linky na zastávce pro tabuli: jízdní řád, ale vozy, které stojí nebo teprve přijedou, mají přednost
 * (zpožděný poslední spoj, vozy rozmístěné po trase před prvním odjezdem). Mimo provoz (`lineActive`) se nenastupuje.
 */
export function stopStatus(line: Line, i: number, traffic: Traffic, seconds: number): { call: StopCall; waits: number[] } {
  const call = stopCall(line.route, line.variant, i, traffic.date, seconds), active = traffic.lineActive(line);
  const waits = active ? [...arrivals(line, i, traffic.cars)] : [];
  call.running = active && (call.running || waits.length > 0);
  return { call, waits };
}

export function stopDepartureWait(line: Line, i: number, traffic: Traffic, seconds: number): number {
  let wait = Infinity;
  for (const next of arrivals(line, i, traffic.cars)) wait = Math.min(wait, next);
  return Number.isFinite(wait) ? wait : scheduledNightWaits(line, i, traffic.date, seconds)[0] ?? Infinity;
}

/** Jméno noční zastávky, na jejíž tabuli lze z běžných odjezdů označníku `st` přejít; jinak null. */
export function linkedNight(st: Stop, traffic: Traffic, seconds: number, nightStops: readonly { name: string }[]): string | null {
  if (seconds < 23 * 3600 && seconds >= 5 * 3600 || holidayNightEvery(traffic.date, seconds) !== null) return null;
  if (!nightStops.some(n => n.name === st.name)) return null;
  return st.calls.some(({ line, i }) =>
    !isNightRoute(line.route) && i < line.variant.stops.length - 1 &&
    stopStatus(line, i, traffic, seconds).call.running &&
    !stopShut({ line, i }, traffic.closure)) ? st.name : null;
}

/** `linkedNight` se ptá každý snímek a prochází vozy: přepočítá se jen po sekundě, při změně označníku, data či uzavírky. */
export class LinkedNight {
  private stop?: Stop;
  private key = '';
  private value: string | null = null;

  read(st: Stop | null, traffic: Traffic, seconds: number, nightStops: readonly { name: string }[]): string | null {
    if (!st) return null;
    const key = `${traffic.date.toDateString()} ${Math.floor(seconds)} ${traffic.closure.revision}`;
    if (st !== this.stop || key !== this.key) {
      this.stop = st;
      this.key = key;
      this.value = linkedNight(st, traffic, seconds, nightStops);
    }
    return this.value;
  }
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
    if (i >= variant.stops.length - 1) continue;
    const { call, waits: live } = stopStatus(line, i, traffic, seconds);
    if (!call.running || stopShut({ line, i }, traffic.closure)) continue;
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
