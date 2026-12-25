import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import data from '../../public/data/transit.json';
import type { TransitData, TransitRoute } from '../../src/data/types';
import { canDock, dockScore, ferryDeparture, ferryDepartures, ferryHullBlocked, ferryPay, ferryScore, ferryTimes, helm, navigable } from '../../src/transit/ferryDuty';
import { mergeTransitData } from '../../src/transit/transitData';
import { Transit } from '../../src/transit/Transit';
import { fmtTime, routeStatus } from '../../src/transit/schedule';
import { setLanguage } from '../../src/i18n';
import { sanitizeSave, SAVE_VERSION } from '../../src/save/Save';
import { readFerryStats } from '../../src/save/ferryStats';

const route = (short: string) => (data as unknown as TransitData).routes.find(r => r.mode === 'ferry' && r.short === short)!;
const read = (file: string) => JSON.parse(readFileSync(`public/data/${file}`, 'utf8'));
const merged = mergeTransitData(data as unknown as TransitData, read('transit-osm.json'), read('transit-ferries.json'));
const date = (y: number, m: number, d: number) => new Date(y, m - 1, d, 12);
const secs = (h: number, m: number) => (h * 60 + m) * 60;

const timed = (extra: Partial<TransitRoute> = {}): TransitRoute => ({
  id: 'F-T1', short: 'T1', long: 'Testovací přívoz', mode: 'ferry', color: '#00B3CB', textColor: '#000000',
  season: { from: '12-10', to: '12-10' },
  variants: [{
    dir: 0, headsign: 'C', shape: [0, 0, 100, 0], length: 100, headwaySec: 1200, runSec: 600,
    deps: [84600, 85800], // odjezdy z A v 23:30 a 23:50; z mezilehlého B (+900 s) 23:45 a 24:05
    stops: [
      { id: 'A', name: 'A', s: 0, x: 0, z: 0, t: 0 },
      { id: 'B', name: 'B', s: 50, x: 50, z: 0, t: 900 },
      { id: 'C', name: 'C', s: 100, x: 100, z: 0, t: 1800 },
    ],
  }],
  ...extra,
});

const viaInfo = (route: TransitRoute, pier: string, d: Date, now: number) => {
  const notes: { text: string; kind?: string }[] = [];
  const fake = Object.create(Transit.prototype) as {
    ctx: { time: { seconds: number; date: Date }; hud: { notify(text: string, kind?: string): void } };
    ferryInfo(route: TransitRoute, pier: string): string;
  };
  fake.ctx = { time: { seconds: now, date: d }, hud: { notify: (text, kind) => { notes.push({ text, kind }); } } };
  const msg = fake.ferryInfo(route, pier);
  expect(notes).toHaveLength(1);
  expect(notes[0].text).toBe(msg);
  return notes[0];
};

describe('jízdní řád kapitána', () => {
  it('použije pracovní odjezdy a jízdní dobu z GTFS, ne intervalový odhad', () => {
    const p = route('P2'), v = p.variants[0];
    const times = ferryTimes(p, v, date(2026, 12, 10))!;
    expect(times.deps).toBe(v.deps);
    expect(times.offsets).toEqual([0, 120]);
    expect(ferryDeparture(times, 0, times.deps[0] + 30)).toBe(times.deps[0]);
    expect(ferryDeparture(times, 0, times.deps[0] + 31)).toBe(times.deps[1]);
    expect(ferryDeparture(times, 1, 0)).toBeUndefined();
    expect(ferryDeparture(times, 0, 23 * 3600)).toBeUndefined();
  });

  it('v sobotu, neděli a ve svátek použije druhý rozpis', () => {
    const p = route('P1');
    for (const d of [date(2026, 12, 12), date(2026, 12, 13), date(2026, 11, 17), date(2027, 3, 26), date(2027, 3, 29)]) {
      const t = ferryTimes(p, p.variants[0], d)!;
      expect(t.deps.slice(0, 3)).toEqual([secs(6, 50), secs(7, 0), secs(7, 30)]);
    }
    const p2 = route('P2');
    expect(ferryTimes(p2, p2.variants[0], date(2026, 12, 12))!.deps[0]).toBe(secs(6, 28));
    expect(ferryTimes(p2, p2.variants[1], date(2026, 12, 12))!.deps[0]).toBe(secs(6, 30));
    expect(ferryTimes(p, p.variants[0], date(2026, 12, 24))!.deps.at(-1)).toBe(secs(18, 0));
  });

  it('P5 obsluhuje Kotevní, respektuje zimní přestávku a doložené okraje sezóny', () => {
    // Jednotkový rozpis ověřujeme na normalizované lince, ne přímo v transit.json:
    // po rozdělení zdrojů P5 přidává loader až při sloučení příloh.
    const variant = (dir: 0 | 1) => ({
      ...route('P1').variants[dir],
      stops: ['Císařská louka', 'Kotevní', 'Výtoň'].map(name => ({ id: name, x: 0, z: 0, s: 0, name })),
    });
    const [out, back] = [variant(0), variant(1)];
    const p: TransitRoute = {
      ...route('P1'), id: 'F-P5', short: 'P5', mode: 'ferry', synthetic: true,
      season: { from: '03-21', to: '11-01' }, hours: { weekday: [28800, 68400], weekend: [28800, 68400] },
      variants: [out, back],
    };
    expect(ferryTimes(p, out, date(2026, 12, 10))).toBeNull();
    expect(ferryTimes(p, out, date(2027, 3, 19))).toBeNull();
    expect(ferryTimes(p, out, date(2027, 3, 20))).not.toBeNull();
    expect(ferryTimes(p, out, date(2027, 11, 1))).toBeNull();
    const t = ferryTimes(p, out, date(2026, 10, 5))!;
    expect(t.offsets).toEqual([0, 60, 180]);
    expect(ferryDeparture(t, 1, secs(8, 1))).toBe(secs(8, 0));
    expect(t.deps.at(-1)).toBe(secs(19, 0));
    for (const [m, d, h] of [[3, 21, 20], [4, 29, 20], [4, 30, 21], [8, 29, 21], [8, 30, 20], [9, 27, 20], [9, 28, 19]]) {
      expect(ferryTimes(p, out, date(2026, m, d))!.deps.at(-1)).toBe(secs(h, 0));
      expect(ferryTimes(p, back, date(2026, m, d))!.deps.at(-1)).toBe(secs(h, 3));
    }
    const r = ferryTimes(p, back, date(2026, 10, 5))!;
    expect(r.offsets).toEqual([0, 60, 120]);
    expect(r.deps[0]).toBe(secs(8, 3));
  });

  it('tabule na přístavišti použije rozpis daného dne: víkend, svátek i letní P5', () => {
    const p1 = route('P1');
    for (const d of [date(2026, 12, 5), date(2026, 11, 17)]) {
      expect(ferryDepartures(p1, 'Sedlec', d, secs(7, 0), 3)).toEqual([secs(7, 0), secs(7, 30), secs(8, 0)]);
    }
    expect(ferryDepartures(p1, 'Sedlec', date(2026, 12, 10), secs(7, 0), 3)).toEqual([secs(7, 0), secs(7, 15), secs(7, 30)]);
    const p2 = route('P2');
    expect(ferryDepartures(p2, 'V Podbabě', date(2026, 12, 5), secs(6, 28), 2)).toEqual([secs(6, 28), secs(6, 43)]);
    expect(ferryDepartures(p2, 'Podhoří', date(2026, 12, 5), secs(6, 30), 1)).toEqual([secs(6, 30)]);

    const names = (dir: 0 | 1) => dir === 0
      ? ['Císařská louka', 'Kotevní', 'Výtoň']
      : ['Výtoň', 'Kotevní', 'Císařská louka'];
    const p5: TransitRoute = {
      ...route('P1'), id: 'F-P5', short: 'P5', mode: 'ferry', synthetic: true,
      season: { from: '03-21', to: '11-01' }, hours: { weekday: [28800, 68400], weekend: [28800, 68400] },
      variants: ([0, 1] as const).map(dir => ({
        ...route('P1').variants[dir],
        stops: names(dir).map(name => ({ ...route('P1').variants[dir].stops[0], id: name, name })),
      })),
    };
    expect(ferryDepartures(p5, 'Výtoň', date(2026, 7, 15), secs(20, 30), 2)).toEqual([secs(20, 43), secs(21, 3)]);
    expect(ferryDepartures(p5, 'Výtoň', date(2026, 3, 21), secs(19, 50), 1)).toEqual([secs(20, 3)]);
    expect(ferryDepartures(p5, 'Výtoň', date(2026, 12, 10), secs(12, 0), 1)).toEqual([]);
  });

  it('po posledním spoji načte zítřejší rozpis: pracovní den → svátek i svátek → pracovní den', () => {
    const p1 = route('P1'), DAY = 86400;
    // pondělí 16. 11. 2026 → úterý 17. 11. 2026 (státní svátek): zítra víkendový rozpis
    expect(ferryDepartures(p1, 'Zámky', date(2026, 11, 16), secs(20, 0), 3))
      .toEqual([DAY + secs(6, 46), DAY + secs(6, 56), DAY + secs(7, 26)]);
    expect(ferryDepartures(p1, 'Sedlec', date(2026, 11, 16), secs(20, 0), 3))
      .toEqual([secs(20, 0), DAY + secs(6, 50), DAY + secs(7, 0)]);
    // úterý 17. 11. 2026 (svátek) → středa 18. 11. 2026: zítra pracovní rozpis
    expect(ferryDepartures(p1, 'Zámky', date(2026, 11, 17), secs(20, 0), 3))
      .toEqual([DAY + secs(5, 26), DAY + secs(5, 56), DAY + secs(6, 11)]);
  });

  it('zachová odjezd 24:05 a po půlnoci dohledá doznívající spoj předchozího dne', () => {
    // Vlastní data: z mezilehlého přístaviště B odjíždí spoj v 23:45 a po půlnoci v 0:05.
    const timed: TransitRoute = {
      id: 'F-T1', short: 'T1', long: 'Testovací přívoz', mode: 'ferry', color: '#00B3CB', textColor: '#000000',
      season: { from: '12-10', to: '12-10' },
      variants: [{
        dir: 0, headsign: 'C', shape: [0, 0, 100, 0], length: 100, headwaySec: 1200, runSec: 600,
        deps: [84600, 85800], // odjezdy z A v 23:30 a 23:50; v B (+900 s) 23:45 a 24:05
        stops: [
          { id: 'A', name: 'A', s: 0, x: 0, z: 0, t: 0 },
          { id: 'B', name: 'B', s: 50, x: 50, z: 0, t: 900 },
          { id: 'C', name: 'C', s: 100, x: 100, z: 0, t: 1800 },
        ],
      }],
    };
    expect(ferryDepartures(timed, 'B', date(2026, 12, 10), secs(23, 0), 2))
      .toEqual([secs(23, 45), 24 * 3600 + secs(0, 5)]);
    // 11. 12. 00:01: rozpis 10. 12. už skončil, ale jeho spoj z B v 24:05 ještě jede jako 0:05.
    expect(ferryDepartures(timed, 'B', date(2026, 12, 11), secs(0, 1), 2)).toEqual([secs(0, 5)]);
  });

  it('ferryInfo ukáže doznívající odjezd předchozího dne mimo sezónu, pak hlášku o uzavření', () => {
    const day = date(2026, 12, 11);
    // Nový den mimo sezónu: v 0:01 ještě doznívá spoj z mezilehlého B (24:05) a tabule ho ukáže.
    const offSeason = timed();
    const lingering = viaInfo(offSeason, 'B', day, secs(0, 1));
    expect(lingering.text).toContain('0:05');
    expect(lingering.text).toContain('Testovací přívoz');
    expect(lingering.kind).toBe('info');
    // Po posledním doznívajícím spoji už není v rozpise nic dalšího, tabule vrátí hlášku o uzavření.
    const closed = viaInfo(offSeason, 'B', day, secs(0, 6));
    expect(closed.text).not.toContain('0:05');
    expect(closed.text).toContain('mimo sezónu');
    expect(closed.kind).toBe('bad');
  });

  it('ferryInfo před otevřením mimo provozní dobu nabídne doznívající i další odjezdy', () => {
    const day = date(2026, 12, 11);
    const offHours = timed({
      short: 'P1', season: { from: '12-10', to: '12-11' },
      hours: { weekday: [8 * 3600, 20 * 3600], weekend: [8 * 3600, 20 * 3600] },
    });
    const beforeOpen = viaInfo(offHours, 'B', day, secs(0, 1));
    expect(beforeOpen.text).toContain('0:05');
    expect(beforeOpen.kind).toBe('info');
    const later = viaInfo(offHours, 'B', day, secs(0, 6));
    expect(later.text).toContain('23:45');
    expect(later.text).toContain('zítra 0:05');
    expect(later.kind).toBe('info');
  });

  it('P2 na Štědrý den skončí z Podhoří poslední plavbou v 18:00 (vydaný transit.json)', () => {
    const p2 = route('P2'), dec24 = date(2026, 12, 24);
    expect(ferryTimes(p2, p2.variants[1], dec24)!.deps.at(-1)).toBe(secs(18, 0));
    expect(ferryTimes(p2, p2.variants[0], dec24)!.deps.at(-1)).toBe(secs(17, 58));
    expect(ferryDepartures(p2, 'Podhoří', dec24, secs(18, 0) + 1, 3))
      .toEqual([86400 + secs(6, 30), 86400 + secs(6, 45), 86400 + secs(7, 0)]);
    const board = viaInfo(p2, 'Podhoří', dec24, secs(18, 0) + 1);
    expect(board.text).not.toMatch(/18:(15|30|45)/);
    expect(board.text).toContain('zítra 6:30');
    expect(board.kind).toBe('info');
  });

  it('ve 23:59 tabule P1 i P2 ukáže zítřejší odjezdy na všech pěti ověřených datech (vydaný transit.json)', () => {
    const days = [date(2026, 11, 17), date(2026, 12, 10), date(2026, 12, 12), date(2026, 12, 24), date(2026, 12, 31)];
    const now = secs(23, 59);
    for (const day of days) {
      for (const short of ['P1', 'P2']) {
        const r = route(short);
        for (const pier of [r.variants[0].stops[0].name, r.variants[1].stops[0].name]) {
          const deps = ferryDepartures(r, pier, day, now, 3);
          expect(deps, `${short} ${pier} ${day.toDateString()}`).toHaveLength(3);
          expect(deps.every((d) => d >= 86400), `${short} ${pier} ${day.toDateString()}`).toBe(true);
          const board = viaInfo(r, pier, day, now);
          expect(board.kind, `${short} ${pier} ${day.toDateString()}`).toBe('info');
          expect(board.text, `${short} ${pier} ${day.toDateString()}`).not.toContain('nejezdí');
          for (const dep of deps) expect(board.text).toContain(`zítra ${fmtTime(dep)}`);
        }
      }
    }
  });

  it('ferryInfo označí zítřejší odjezdy na Silvestra česky i anglicky', () => {
    const msg = viaInfo(route('P1'), 'Sedlec', date(2026, 12, 31), secs(20, 0));
    expect(msg.text).toContain('20:00');
    expect(msg.text).toContain('zítra 6:50');
    expect(msg.text).toContain('zítra 7:00');
    expect(msg.text).not.toMatch(/20:00,\s*6:50/);
    setLanguage('en');
    try {
      const en = viaInfo(route('P1'), 'Sedlec', date(2026, 12, 31), secs(20, 0));
      expect(en.text).toContain('20:00');
      expect(en.text).toContain('tomorrow 6:50');
      expect(en.text).toContain('tomorrow 7:00');
    } finally {
      setLanguage('cs');
    }
  });

  it('P5 1. 11. 2027 mimo sezónu odmítne jízdní řád a ukáže důvod (vydaný transit.json)', () => {
    const p5 = merged.routes.find((r) => r.id === 'F-P5')!;
    const day = date(2027, 11, 1);
    const st = routeStatus(p5, day, secs(12, 0));
    expect(st.running).toBe(false);
    expect(st.reason).toContain('mimo sezónu');
    expect(st.reason).toContain('31. 10.');
    expect(ferryDepartures(p5, 'Výtoň', day, secs(12, 0), 3)).toEqual([]);
    const board = viaInfo(p5, 'Výtoň', day, secs(12, 0));
    expect(board.kind).toBe('bad');
    expect(board.text).toContain('mimo sezónu');
    expect(board.text).not.toContain('jezdí podle jízdního řádu');
  });

  it('ferryInfo před půlnocí označí odjezd 24:05 jako zítřejší 0:05', () => {
    const before = viaInfo(timed(), 'B', date(2026, 12, 10), secs(23, 0));
    expect(before.text).toContain('23:45');
    expect(before.text).toContain('zítra 0:05');
    expect(before.text).not.toContain('23:45, 0:05');
  });

  it('ferryInfo vypíše stejný kalendářní odjezd při překryvu rozpisů jen jednou', () => {
    const overlap = timed({
      season: { from: '12-10', to: '12-11' },
      variants: [{
        dir: 0, headsign: 'C', shape: [0, 0, 100, 0], length: 100, headwaySec: 1200, runSec: 600,
        deps: [0, 86400],
        stops: [
          { id: 'A', name: 'A', s: 0, x: 0, z: 0, t: 0 },
          { id: 'B', name: 'B', s: 100, x: 100, z: 0, t: 60 },
        ],
      }],
    });
    expect(ferryDepartures(overlap, 'A', date(2026, 12, 10), secs(23, 0), 3)).toEqual([86400]);
    const msg = viaInfo(overlap, 'A', date(2026, 12, 10), secs(23, 0));
    expect(msg.text).toContain('zítra 0:00');
    expect(msg.text.match(/zítra/g)).toHaveLength(1);
    const midnight = viaInfo(overlap, 'A', date(2026, 12, 11), 0);
    expect(midnight.text).toContain('0:00');
    expect(midnight.text).toContain('zítra 0:00');
    expect(ferryDepartures(overlap, 'A', date(2026, 12, 11), 0, 3)).toEqual([0, 86400]);
  });
});

describe('plavba a výplata', () => {
  it('hlídá břeh, výšku jezu, vzdálenost od mola a rychlost vůči břehu', () => {
    expect(navigable(false, 0, 0)).toBe(false);
    expect(navigable(true, -9.45, -9.45)).toBe(true);
    expect(navigable(true, -9.45, 0)).toBe(false);
    expect(canDock(6, 0.65)).toBe(true);
    expect(canDock(6.01, 0.1)).toBe(false);
    expect(canDock(1, -0.66)).toBe(false);
    expect(helm(0, 0, 0, 0, false, { x: 1, z: 0, speed: 10 }, 0.1).dx).toBeCloseTo(0.035);
    expect(helm(3, 0, 0, 1, true, { x: 0, z: 0, speed: 0 }, 0.1).speed).toBeCloseTo(3 * Math.exp(-0.3));
  });

  it('zachytí pilíř na přídi i na zádi, ne jen uprostřed lodi', () => {
    const pillar = (px: number, pz: number) => (x: number, z: number, r: number) => Math.hypot(x - px, z - pz) < r;
    expect(ferryHullBlocked(0, 0, Math.PI / 2, pillar(3.9, 0))).toBe(true);
    expect(ferryHullBlocked(0, 0, 0, pillar(0, -4.1))).toBe(true);
    expect(ferryHullBlocked(0, 0, 0, pillar(3.9, 0))).toBe(false);
  });

  it('sdílí přesnost s tramvají a omezuje mzdu délkou odjetého, dokončeného spoje', () => {
    expect(dockScore(0, 1)).toBe(100);
    expect(dockScore(-25, 1)).toBeLessThan(dockScore(25, 1));
    expect(ferryScore([100, 80], 2)).toBe(70);
    expect(ferryPay(false, 120, 120)).toBe(0);
    expect(ferryPay(true, 120, 0)).toBe(0);
    expect(ferryPay(true, 120, 120)).toBe(7);
    expect(ferryPay(true, 120, 240)).toBe(7);
  });

  it('staré uložení doplní prázdné statistiky, poškozené hodnoty opraví, severní molo je uvnitř přesahu terénu', () => {
    const def = { pos: [0, 0] as [number, number], heading: 0, money: 1500 };
    const prior = sanitizeSave({ v: 4, money: 350, pos: [-1983.2, -5358.7] }, def);
    expect(prior?.pos).toEqual([-1983.2, -5358.7]);
    expect(prior?.money).toBe(350);
    expect(readFerryStats(prior?.ferry)).toEqual({ trips: 0, passengers: 0, best: 0, earned: 0 });
    const good = { trips: 1, passengers: 3, best: 85, earned: 7 };
    expect(sanitizeSave({ v: SAVE_VERSION, ferry: good }, def)?.ferry).toEqual(good);
    expect(readFerryStats({ trips: 2.4, passengers: '3', best: 900, earned: -7 })).toEqual({ trips: 0, passengers: 0, best: 100, earned: 0 });
  });
});
