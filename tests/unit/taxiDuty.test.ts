import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { GameCtx } from '../../src/core/ctx';
import type { GameMode } from '../../src/core/gameMode';
import type { RoadMissions } from '../../src/missions/RoadMissions';
import type { Vehicle } from '../../src/vehicles/Vehicles';
import { TaxiDuty } from '../../src/activities/TaxiDuty';
import { CAR_FEE, PERMIT_FEE, firmBill, kmCost, newShift, officeHours, readTaxi } from '../../src/activities/taxiDutyLogic';
import { sanitizeJobs } from '../../src/save/jobs';
import { sanitizeSave } from '../../src/save/Save';
import { readOwnCar } from '../../src/vehicles/ownCar';
import { TaxiMeter, estimateFare, taxiRating } from '../../src/activities/taxiMeter';
import { pragueClock } from '../../src/core/GameTime';

/** pražský čas 2026-12-28 10:00 = pondělí */
const MONDAY = Date.UTC(2026, 11, 28, 9) / 1000;

function world(mode: GameMode = 'real-life') {
  const taxi = { kind: 'taxi', pos: new THREE.Vector3() } as unknown as Vehicle, mine = { kind: 'car', pos: new THREE.Vector3() } as unknown as Vehicle;
  const w = {
    abs: MONDAY, money: 5000, notices: [] as string[], saves: 0, taxi, mine, current: null as Vehicle | null, busy: false,
    missions: { ratings: {}, taxiStats: { completed: 0, earned: 0, lastStars: 0 }, current: null,
      busy: () => w.busy, refuseSecond: () => w.busy } as unknown as RoadMissions,
  };
  const ctx = {
    gameMode: mode,
    time: { get abs() { return w.abs; }, get hours() { return pragueClock(w.abs * 1000).seconds / 3600; },
      get today() { const d = new Date(pragueClock(w.abs * 1000).day * 86400000); return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), wd: d.getUTCDay() }; } },
    hud: { notify: (s: string) => w.notices.push(s) },
    economy: { earn: (n: number) => { w.money += n; }, spend: (n: number, _l: string, force = false) => { if (n > w.money && !force) return false; w.money -= n; return true; } },
  } as unknown as GameCtx;
  const make = () => { const d = new TaxiDuty(ctx, w.missions, () => w.current); d.own = { car: mine, taxi: false }; d.save = () => { w.saves++; }; d.loadJob(); return d; };
  /** odžije `seconds` po sekundách ve voze (nebo mimo něj) a ujede přitom `metres` */
  const run = (d: TaxiDuty, v: Vehicle | null, seconds: number, metres = 0, customer = false) => {
    w.current = v;
    for (let i = 0; i < seconds; i++) { w.abs++; if (v) v.pos.x += metres / seconds; d.update(v, customer); }
  };
  return { w, make, run };
}

describe('taxi v Real life', () => {
  it('průkaz vydá úřad jen v úředních hodinách, zaplatí se jednou a bez něj směna nezačne', () => {
    const { w, make, run } = world(), d = make();
    run(d, w.taxi, 5);
    expect(d.working(w.taxi)).toBe(false);
    w.abs = MONDAY + 9 * 3600; // 19:00
    d.act('permit'); d.act('pay');
    expect(d.permitted).toBe(false);
    expect(w.money).toBe(5000);
    expect(d.phoneSection()).toContain('zítra v 08:00');
    w.abs = MONDAY; d.act('pay'); d.act('pay'); d.act('permit'); d.act('pay');
    expect(d.permitted).toBe(true);
    expect(w.money).toBe(5000 - PERMIT_FEE);
    run(d, w.taxi, 1);
    expect(d.working(w.taxi)).toBe(true);
  });

  it('telefon má vždy jedno plné tlačítko, ostatní kroky jsou odkazy pod ním', () => {
    const { w, make, run } = world(), d = make();
    const find = '<button data-a="jobs:taxi">', more = '<button data-a="courier">';
    /** [plná tlačítka, odkazy] podle data-v, u cizích podle data-a */
    const buttons = (offers = false) => {
      const html = d.phoneSection(d.permitted && !d.working(w.current) ? find : '', more, offers), link = /<div class="phone-links">(.*?)<\/div>/s.exec(html)?.[1] ?? '';
      const names = (part: string) => [...part.matchAll(/<button data-a="([^"]+)"(?: data-v="([^"]+)")?/g)].map(m => m[2] ?? m[1]);
      return [names(html.replace(link, '')), names(link)];
    };
    expect(buttons()).toEqual([['permit'], ['courier']]);
    d.act('permit');
    expect(buttons()).toEqual([['pay'], ['back']]);
    d.act('pay');
    expect(buttons()).toEqual([['jobs:taxi'], ['car', 'courier']]);
    run(d, w.taxi, 5);
    expect(buttons()).toEqual([['end'], ['car', 'courier']]);
    expect(buttons(true)).toEqual([[], ['end', 'car', 'courier']]); // hlavní krok je převzít zakázku
    d.act('end');
    expect(buttons()[0]).toEqual(['start']);
    d.act('start');
    run(d, null, 60);
    expect(buttons()).toEqual([['jobs:taxi'], ['end', 'car', 'courier']]); // vrátit se do vozu
  });

  it('během placené služby nebo jiné práce směna taxi nezačne ani nástupem, ani tlačítkem', () => {
    const { w, make, run } = world(), d = make();
    d.permitUntil = w.abs + 1e6;
    w.busy = true;
    run(d, w.taxi, 60); d.act('start');
    expect(d.shift).toBeNull();
    w.busy = false;
    run(d, w.taxi, 1);
    expect(d.shift?.kind).toBe('firm');
  });

  it('s platným průkazem a už zahájenou jízdou taxi se firemní směna spustí', () => {
    const { w, make, run } = world(), d = make();
    d.permitUntil = w.abs + 1e6;
    w.busy = true;
    w.missions.current = { kind: 'taxi' } as RoadMissions['current'];
    run(d, w.taxi, 1);
    expect(d.shift?.kind).toBe('firm');
    expect(d.working(w.taxi)).toBe(true);
  });

  it('nástup do placené služby směnu taxi ukončí a vyúčtuje, návrat do vozu ji neobnoví', () => {
    const { w, make, run } = world(), d = make();
    d.permitUntil = w.abs + 1e6;
    run(d, w.taxi, 1801);
    // vlastní jízda se zákazníkem směnu neruší
    w.busy = true; w.missions.current = { kind: 'taxi' } as RoadMissions['current'];
    run(d, w.taxi, 1);
    expect(d.shift).not.toBeNull();
    w.busy = false; w.missions.current = null;
    run(d, null, 60);
    expect(d.shift).not.toBeNull();
    const before = w.money;
    w.busy = true;
    run(d, null, 1);
    expect(d.shift).toBeNull();
    const paid = w.money - before;
    expect(paid).toBeGreaterThan(0);
    run(d, w.taxi, 600);
    expect(d.shift).toBeNull();
    expect(w.money - before).toBe(paid);
    w.busy = false;
    run(d, w.taxi, 1);
    expect(d.shift?.worked).toBeLessThan(3);
  });

  it('bez průkazu nástup řekne, co chybí; prošlý průkaz směnu nepřeruší a nová vlastní směna neopakuje staré vyúčtování', () => {
    const { w, make, run } = world(), d = make();
    expect(d.entryNote).toContain('v aplikaci Práce');
    d.permitUntil = w.abs + 1800;
    expect(d.entryNote).toBeNull();
    run(d, w.taxi, 3600);
    expect(d.permitted).toBe(false);
    expect(d.phoneSection()).toContain('data-v="end"');
    expect(d.phoneSection()).toContain('data-v="permit"');
    d.act('end');
    expect(w.notices.at(-1)).toContain('194');
    expect(d.phoneSection()).not.toContain('data-v="end"');
    d.permitUntil = w.abs + 1e6; d.start('own'); d.end();
    expect(w.notices.at(-1)).toBe('Směna skončila.');
    const other = world('simulation').make();
    expect(other.entryNote).toBeNull();
  });

  it('úřední hodiny: pátek do 11, víkend a svátek zavřeno', () => {
    expect(officeHours({ y: 2026, m: 12, d: 28 })).toEqual({ open: 8, close: 18 });
    expect(officeHours({ y: 2026, m: 12, d: 29 })?.close).toBe(15);
    expect(officeHours({ y: 2027, m: 1, d: 8 })?.close).toBe(11);
    for (const day of [{ y: 2026, m: 12, d: 24 }, { y: 2026, m: 12, d: 25 }, { y: 2027, m: 1, d: 1 }, { y: 2026, m: 12, d: 27 }]) expect(officeHours(day)).toBeNull();
  });

  it('směna přes půlnoc a Nový rok platí skutečný čas ve voze a vyplatí se jednou', () => {
    const { w, make, run } = world(), d = make();
    w.abs = Date.UTC(2026, 11, 31, 22) / 1000; // 23:00
    d.permitUntil = w.abs + 1e6; run(d, null, 1);
    run(d, w.taxi, 7200);
    d.settle(154, 15);
    d.act('end');
    expect(w.money).toBe(5000 + 388);
    expect(d.bill).toMatchObject({ kind: 'firm', wage: 388, tips: 15, net: 403 });
    d.act('end'); run(d, w.taxi, 60); d.act('end');
    expect(w.money).toBe(5388);
    expect(w.missions.taxiStats.earned).toBe(388);
    // další směna až po novém nástupu
    run(d, null, 1); run(d, w.taxi, 1);
    expect(d.shift?.worked).toBeLessThan(2);
  });

  it('krátké vystoupení směnu nepřeruší ani neplatí, delší než 10 minut ji ukončí', () => {
    const { w, make, run } = world(), d = make();
    d.permitUntil = w.abs + 1e6;
    run(d, w.taxi, 1800); run(d, null, 590); run(d, w.taxi, 1800);
    expect(d.shift!.worked).toBeCloseTo(3600, -1);
    expect(w.money).toBe(5000);
    run(d, null, 605);
    expect(d.shift).toBeNull();
    expect(w.money).toBe(5000 + 194);
    run(d, null, 2000);
    expect(w.money).toBe(5194);
  });

  it('načtení uprostřed jízdy: směna pokračuje, nebo se po delší době vyúčtuje právě jednou', () => {
    const { w, make, run } = world(), d = make();
    d.permitUntil = w.abs + 1e6;
    run(d, w.taxi, 3600, 5000, true);
    const jobs = sanitizeJobs(JSON.parse(JSON.stringify({ stats: {}, ...d.saveJob() })));
    w.abs += 300;
    const soon = make(); soon.loadJob(jobs);
    expect(soon.shift?.worked).toBeCloseTo(3600, -1);
    run(soon, w.taxi, 10);
    expect(soon.working(w.taxi)).toBe(true);
    expect(w.money).toBe(5000);
    w.abs += 86400;
    const late = make(); late.loadJob(jobs);
    expect(late.shift).toBeNull();
    expect(w.money).toBe(5194);
    expect(w.saves).toBeLessThan(3); // načtení samo nic neukládá
    expect(late.saveJob().taxi?.shift).toBeUndefined();
  });

  it('kdo jezdil dřív, má průkaz a vysvětlení dostane jen jednou', () => {
    const { w, make } = world(), d = make();
    const old = sanitizeJobs({ stats: { taxi: { completed: 3, earned: 500, lastStars: 5 } }, interrupted: { kind: 'taxi', id: 'taxi:3', step: 1 } });
    d.loadJob(old);
    expect(d.permitted).toBe(true);
    expect(w.money).toBe(5000);
    expect(w.notices.filter((n) => n.includes('Ve služebním taxi teď dostáváš'))).toHaveLength(1);
    const again = make(); again.loadJob(sanitizeJobs(JSON.parse(JSON.stringify({ ...old, ...d.saveJob() }))));
    expect(again.permitted).toBe(true);
    expect(w.notices.filter((n) => n.includes('Ve služebním taxi teď dostáváš'))).toHaveLength(1);
    const fresh = make(); fresh.loadJob(sanitizeJobs({}));
    expect(fresh.permitted).toBe(false);
  });

  it('stará pozice uložená uprostřed první jízdy: jízda skončí bez platby a srážky, průkaz i vysvětlení přijdou jednou', () => {
    const taxi = { completed: 0, earned: 0, lastStars: 0 };
    const raw = { v: 5, pos: [10, 20], money: 4321, jobs: { version: 1, stats: { taxi }, interrupted: { kind: 'taxi', id: 'taxi:1', step: 1 } } };
    const old = sanitizeSave(JSON.parse(JSON.stringify(raw)), { pos: [0, 0], heading: 0, money: 1500 })!;
    expect(old.money).toBe(4321);
    expect(old.jobs.interrupted).toEqual({ kind: 'taxi', id: 'taxi:1', step: 1 }); // podle něj Game.start oznámí přerušení
    const { w, make, run } = world(), d = make();
    w.money = old.money;
    d.loadJob(old.jobs);
    expect(d.shift).toBeNull();
    expect(d.bill).toBeNull();
    expect(d.permitted).toBe(true);
    expect(w.notices.filter((n) => n.includes('Ve služebním taxi teď dostáváš'))).toHaveLength(1);
    run(d, null, 1200); // po starém uložení stojí hráč vedle vozu, nic se nedopočítá
    expect(w.money).toBe(4321);
    expect(w.missions.taxiStats).toEqual(taxi);
    // další uložení už stopu jízdy nemá a vysvětlení se neopakuje
    const again = make();
    again.loadJob(sanitizeJobs(JSON.parse(JSON.stringify({ stats: { taxi }, interrupted: null, ...d.saveJob() }))));
    expect(again.permitted).toBe(true);
    expect(w.notices.filter((n) => n.includes('Ve služebním taxi teď dostáváš'))).toHaveLength(1);
  });

  it('vlastní vůz: zápis, tržba celá, náklady za všechny kilometry včetně jízdy bez zákazníka', () => {
    const { w, make, run } = world(), d = make();
    d.act('car'); d.act('pay');
    expect(d.own!.taxi).toBe(false); // nejdřív průkaz
    d.permitUntil = w.abs + 1e6;
    d.act('car'); d.act('pay');
    expect(d.own!.taxi).toBe(true);
    expect(w.money).toBe(5000 - CAR_FEE);
    run(d, w.mine, 5, 1000);
    expect(d.working(w.mine)).toBe(false); // soukromá jízda
    d.act('start');
    run(d, w.mine, 200, 2000); run(d, w.mine, 400, 4000, true);
    const cost = Math.round(6 * kmCost({ y: 2026, m: 12, d: 28 }));
    expect(d.settle(238, 24)).toEqual({ kind: 'own', fare: 238, tip: 24, fareM: expect.closeTo(4000, 0), emptyM: expect.closeTo(2000, 0), cost, net: 262 - cost });
    run(d, w.mine, 100, 1000);
    const before = w.money;
    d.act('end');
    expect(before - w.money).toBe(Math.round(kmCost({ y: 2026, m: 12, d: 28 })));
    d.act('end');
    expect(before - w.money).toBe(Math.round(kmCost({ y: 2026, m: 12, d: 28 })));
  });

  it('jiné režimy beze změny: stačí sedět v taxi, nic se neúčtuje ani neukládá', () => {
    for (const mode of ['god', 'sports'] as const) {
      const { w, make, run } = world(mode), d = make();
      run(d, w.taxi, 5000, 1000);
      expect(d.working(w.taxi)).toBe(true);
      expect(d.working(w.mine)).toBe(false);
      expect(d.settle(100, 10)).toBeNull();
      expect(d.saveJob()).toEqual({});
      expect(w.money).toBe(5000);
    }
  });

  it('náklady podle vyhlášky platné v den jízdy', () => {
    expect(kmCost({ y: 2026, m: 9, d: 30 })).toBeCloseTo(5.9 + 34.7 * 0.066);
    expect(kmCost({ y: 2026, m: 12, d: 31 })).toBeCloseTo(5.9 + 41.8 * 0.066);
    expect(kmCost({ y: 2027, m: 1, d: 1 })).toBeCloseTo(6 + 39.7 * 0.066);
  });

  it('cenu sjednanou předem zajížďka nezmění', () => {
    const m = new TaxiMeter();
    for (let i = 0; i < 600; i++) m.sample(1, 15, 15);
    expect(taxiRating(m, 3000, false, estimateFare(3000)).pay).toBe(estimateFare(3000));
  });

  it('poškozené uložení směnu zahodí a zápis vozu přežije načtení', () => {
    expect(readTaxi({ permitUntil: 'x', shift: { kind: 'boat' } })).toEqual({});
    expect(readTaxi({ shift: { kind: 'firm', worked: -5, tips: NaN } })?.shift).toEqual(newShift('firm'));
    expect(firmBill(newShift('firm')).net).toBe(0);
    const car = { body: 'sedan', x: 0, z: 0, y: 0, h: 0, ticket: false };
    expect(readOwnCar({ ...car, taxi: true })?.taxi).toBe(true);
    expect(readOwnCar({ ...car, taxi: 1 })).not.toHaveProperty('taxi');
  });
});

it('rozvoz bez taxislužby ani konec načtené směny kratší než minutu nehlásí nulový čas', () => {
  for (const worked of [undefined, 0, 5, 59]) {
    const { w, make, run } = world(), duty = make();
    w.busy = true;
    duty.loadJob(sanitizeJobs(worked === undefined ? {} : { taxi: { shift: { ...newShift('firm'), worked, leftAt: w.abs } } }));
    run(duty, null, 1);
    expect(w.notices).toEqual([]);
    expect(w.money).toBe(5000 + Math.round((worked ?? 0) * 194 / 3600));
  }
});
