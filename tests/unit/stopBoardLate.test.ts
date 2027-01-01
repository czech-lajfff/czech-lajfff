import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import type { Interaction } from '../../src/core/ctx';
import { Polyline } from '../../src/core/util';
import type { TransitData } from '../../src/data/types';
import { setLanguage, t } from '../../src/i18n';
import { Metro } from '../../src/transit/Metro';
import { Transit } from '../../src/transit/Transit';
import { drive } from '../../src/transit/transitMotion';
import { metroMenu } from '../../src/ui/metroMenu';
import { LinkedNight, StopDepartures } from '../../src/ui/stopDepartures';

vi.mock('../../src/ui/metroMenu', () => ({ metroMenu: vi.fn() }));
afterEach(() => setLanguage('cs'));

function fixture(mode: 'tram' | 'bus', seconds: number, weekend: boolean) {
  const name = 'Zkušební nástupiště';
  const date = new Date(2026, 0, (weekend ? 17 : 14) + Number(seconds < 5 * 3600));
  const makeLine = (night: boolean) => ({
    route: { mode, short: night ? mode === 'tram' ? '97' : '907' : mode === 'tram' ? '22' : '194', night },
    variant: {
      stops: [{ name, t: 0 }, { name: 'Konečná', t: 120 }],
      headsign: night ? 'Noční směr' : 'Denní směr', runSec: 120, headwaySec: 60,
      span: night ? [23 * 3600, 86400 + 4.5 * 3600] : [4.75 * 3600, 86400 + 30 * 60],
      deps: night ? [23 * 3600, 23.5 * 3600, 86400, 86400 + 30 * 60, 86400 + 3600] : undefined,
    },
    track: new Polyline([0, 0, 250, 0]), stopS: [100, 200],
  });
  const lines = [makeLine(false), makeLine(true)];
  const calls = lines.map(line => ({ line, i: 0 }));
  const cars = lines.map((line, i) => ({
    line, kind: mode, s: i === 0 ? 20 : 98, speed: 0, next: 0, dwell: i === 0 ? 60 : 0, stoppedAt: -1, length: 10,
  }));
  const stop = { x: 0, z: 0, h: 0, mode, name, calls };
  const offers: Interaction[] = [];
  const dialog = vi.fn((_title: string, _html: string, _options: { label: string; action: () => void }[]) => {});
  const player = { pos: { x: 0, z: 0 } };
  const time = { date, seconds };
  const traffic = Object.assign(Object.create(Transit.prototype), {
    enabled: true, lineOn: new Map(), lines, cars, stops: [stop], poles: new Map(),
    ferryStops: [], railPoints: [], nightStops: mode === 'tram' ? [stop] : [],
    historicLine: { stopS: [] }, closure: { ranges: () => [] }, departures: new StopDepartures(), linkedNight: new LinkedNight(),
    ctx: { time, player, offerInteraction: (offer: Interaction) => offers.push(offer),
      hud: { dialog }, economy: { hasValidTicket: () => true } },
  });
  const read = () => {
    offers.length = 0;
    traffic.offerInfo();
    return offers.sort((a, b) => a.dist - b.dist)[0];
  };
  return { traffic, lines, cars, calls, name, stop, offers, dialog, player, time, read };
}

const times = [
  [22, 55, true, false], [23, 5, true, true], [23, 45, true, true],
  [0, 15, true, true], [0, 45, false, true], [4, 45, true, false],
] as const;
const cases = (['tram', 'bus'] as const).flatMap(mode => [false, true].flatMap(weekend =>
  times.map(([hour, minute, day, night]) => ({
    mode, weekend, hour, minute, day, night,
  }))));

it.each(cases)('$mode víkend=$weekend v $hour:$minute souhlasí nabídka, tabule a příjezd', ({ mode, weekend, hour, minute, day, night }) => {
  setLanguage(weekend ? 'en' : 'cs');
  const { traffic, lines, cars, name, dialog, read } = fixture(mode, hour * 3600 + minute * 60, weekend);
  const offer = read();
  expect(offer.label).toContain(name);
  if (!day && mode === 'tram') {
    expect(offer.label).toContain(t('transit.nightBoard', { stop: name }));
  } else {
    const expected = [...(night ? [lines[1].route.short] : []), ...(day ? [lines[0].route.short] : [])];
    expect(offer.label.split('\n').slice(1).map(row => row.split(' →')[0])).toEqual(expected);
  }
  offer.action();
  const [title, body, options] = dialog.mock.calls[0];
  expect(title).toBe(t(!day && mode === 'tram' ? 'transit.nightTitle' : 'transit.departuresTitle',
    !day && mode === 'tram' ? { stop: name } : { station: name }));
  if (day && night) {
    const rows = [...body.matchAll(/<tr><td><b class="departure-line"[^>]*>([^<]+)<\/b><\/td><td>([^<]+)<\/td>/g)]
      .map(([, line, direction]) => [line, direction]);
    expect(rows).toEqual([lines[1], lines[0]].map(line => [line.route.short, line.variant.headsign]));
    if (mode === 'tram') {
      const shortcut = options.find(option => option.label === t('transit.nightBoard', { stop: name }));
      expect(shortcut).toBeDefined();
      shortcut!.action();
      expect(dialog.mock.calls[1][0]).toBe(t('transit.nightTitle', { stop: name }));
    }
  }
  for (const [i, active] of [day, night].entries()) {
    expect(traffic.lineActive(lines[i])).toBe(active);
    if (!active) continue;
    const car = cars[i];
    for (let step = 0; step < 1000 && car.stoppedAt < 0; step++) {
      if (car.dwell > 0) car.dwell -= 0.1;
      else drive(car, 0.1);
    }
    expect(car.stoppedAt).toBe(0);
  }
});

it('ve 23:27 dává přednost dennímu spoji jen v dosahu označníku a mimo štědrovečerní režim', () => {
  const { read, name, player, time, calls } = fixture('tram', 23 * 3600 + 27 * 60, false);
  const nightLabel = t('transit.nightBoard', { stop: name });
  expect(read().label).not.toContain(nightLabel);
  player.pos.x = 6;
  expect(read().label).toContain(nightLabel);
  player.pos.x = 0;
  time.date = new Date(2026, 11, 24);
  expect(read().label).toContain(nightLabel);
  time.date = new Date(2026, 0, 14);
  calls.shift();
  expect(read().label).toContain(nightLabel);
});

const nearbyCases = (['tram', 'bus'] as const).flatMap(mode => [
  { mode, sameName: false, dayDistance: 3, nightDistance: 0.5 },
  { mode, sameName: false, dayDistance: 0.5, nightDistance: 4 },
  { mode, sameName: true, dayDistance: 3, nightDistance: 0.5 },
]);

it.each(nearbyCases)('$mode v 23:27, stejné jméno=$sameName, vzdálenost denní=$dayDistance a noční=$nightDistance',
  ({ mode, sameName, dayDistance, nightDistance }) => {
    const { traffic, name, stop, calls, lines, offers, dialog, read } = fixture(mode, 23 * 3600 + 27 * 60, false);
    calls.pop();
    stop.x = dayDistance;
    const nightName = sameName ? name : 'Sousední noční zastávka';
    const night = { ...stop, name: nightName, mode: 'tram', x: nightDistance, calls: [] };
    const line = lines[1];
    line.route.mode = 'tram';
    line.variant.stops[0].name = nightName;
    traffic.nightStops = [night];

    const nightLabel = t('transit.nightBoard', { stop: nightName });
    const chosen = read();
    const nightOffer = offers.find(offer => offer.label.startsWith(nightLabel));
    if (sameName) expect(nightOffer).toBeUndefined();
    else expect(nightOffer?.dist).toBe(nightDistance + 1);
    const normalOffer = offers.find(offer => offer !== nightOffer)!;
    expect(normalOffer.dist).toBe(dayDistance + 2);
    expect(chosen).toBe(!sameName && nightDistance < dayDistance ? nightOffer : normalOffer);

    normalOffer.action();
    const link = dialog.mock.calls[0][2].find(option => option.label === nightLabel);
    if (sameName) {
      expect(link).toBeDefined();
      link!.action();
      expect(dialog.mock.calls[1][0]).toBe(t('transit.nightTitle', { stop: nightName }));
    } else {
      expect(link).toBeUndefined();
      nightOffer!.action();
      expect(dialog.mock.calls[1][0]).toBe(t('transit.nightTitle', { stop: nightName }));
    }
  });

const metroData = JSON.parse(readFileSync('public/data/transit.json', 'utf8')) as TransitData;
const station = (name: string) => metroData.metroStations.find(st => st.name === name)!;
const metroCases = [false, true].flatMap(weekend => times.map(([hour, minute]) =>
  ({ weekend, hour, minute, open: hour !== 0 || minute === 15 })));

it.each(metroCases)('metro víkend=$weekend v $hour:$minute souhlasí u vchodu, v nabídce a při nástupu', ({ weekend, hour, minute, open }) => {
  const date = new Date(2026, 0, (weekend ? 17 : 14) + Number(hour < 5));
  // Ve čtvrt na jednu ještě dojíždí vlak k Hůrce, středem města už v tomto směru neprojede.
  const [from, to] = (hour === 0 && minute === 15 ? ['Nové Butovice', 'Hůrka'] : ['Národní třída', 'Můstek']).map(station);
  const offers: Interaction[] = [], start = vi.fn(), dialog = vi.fn();
  vi.mocked(metroMenu).mockClear();
  const metro = Object.assign(Object.create(Metro.prototype), {
    placeNext: () => {}, signTimer: 1, start,
    entrances: [{ x: 0, z: 0, sign: { x: 0, z: 0 }, st: from }],
    ctx: {
      time: { date, seconds: hour * 3600 + minute * 60 }, transit: metroData,
      player: { mode: 'foot', pos: { x: 0, z: 0 } }, economy: { ticketMinutes: 0 },
      offerInteraction: (offer: Interaction) => offers.push(offer), hud: { dialog }, audio: { announce: vi.fn() },
    },
  }) as Metro;
  metro.update(0.1);
  expect(offers[0].label).toBe(open ? t('metro.enter', { station: from.name, lines: from.lines.join(', ') })
    : t('metro.closedLabel', { station: from.name }));
  offers[0].action();
  if (!open) {
    expect(dialog.mock.calls[0][0]).toBe(t('metro.closedTitle', { station: from.name }));
    expect(metroMenu).not.toHaveBeenCalled();
    expect(start).not.toHaveBeenCalled();
    return;
  }
  const [, , , , , , plan, choose] = vi.mocked(metroMenu).mock.calls[0];
  const trip = plan(to);
  expect(trip).toMatchObject({ stops: [to.name], lines: ['B', 'B'] });
  if (hour === 0) expect(plan(station('Můstek'))).toBeNull();
  choose(to);
  expect(start).toHaveBeenCalledWith(from, to, trip);
});
