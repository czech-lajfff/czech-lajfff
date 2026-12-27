// Celý noční závod bez prohlížeče: sraz, domluva, start, jízda, vyplacení a zásah policie (skutečný RaceNight,
// skutečný silniční graf, náhradní scéna, provoz a peněženka).
import { preparedTest } from '../lib/preparedTest';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { readRoads } from '../../tools/lib/road-files.mjs';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { Vehicle } from '../../src/vehicles/Vehicles';
import { emptyRaceBook, type RaceBook } from '../../src/racing/raceBook';
import { noLaw, type RaceLawEvent } from '../../src/racing/raceLaw';
import { MEET_SITES, type Meet } from '../../src/racing/raceMeet';
import { RaceNight } from '../../src/racing/raceNight';
import type { RaceHost } from '../../src/racing/NightRaces';
import type { PeopleGroup } from '../../src/people/PlacePeople';
import { STATE } from '../../src/people/rig';

const g = new RoadGraph(readRoads('public/data/roads.bin')), DT = 1 / 30;
const meet: Meet = { site: MEET_SITES[4], from: 0, to: 4, cars: 8, seed: 12345 };

function setup(money = 5000) {
  const fleet: Vehicle[] = [], dialogs: { title: string; options: { label: string; action: () => void }[] }[] = [], notes: string[] = [], reports: RaceLawEvent[] = [];
  const player = { pos: new THREE.Vector3(meet.site.x, 0, meet.site.z), mode: 'foot' }, law = { ...noLaw(), report: (e: RaceLawEvent) => { reports.push(e); } };
  let id = 1, status: 'clear' | 'pursued' | 'stopped' = 'clear', point: { x: number; z: number } | null = null;
  law.status = () => status;
  const people = { add: () => id++, remove: vi.fn(), setState: vi.fn(), setLook: vi.fn(), move: vi.fn(), set: vi.fn(), place: vi.fn(), update: vi.fn(), setPose: vi.fn(), view: null };
  const economy = { money, canSpend: (n: number) => economy.money >= n, spend: (n: number) => { if (economy.money < n) return false; economy.money -= n; return true; }, earn: (n: number) => { economy.money += n; } };
  const host = {
    ctx: {
      scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(), player, canTravel: true, economy, save: vi.fn(() => true), peds: { list: [] },
      collision: { streetAt: () => ({ y: 0, water: false }), groundAt: () => ({ y: 0, water: false }), feetAt: () => 0, segmentsNear: () => [] },
      hud: { notify: (s: string) => { notes.push(s); }, dialog: (title: string, _html: string, options: never[]) => { dialogs.push({ title, options }); } },
    },
    vehicles: {
      vehicles: fleet, current: null as Vehicle | null, addVehicle: (v: Vehicle) => { fleet.push(v); }, removeVehicle: (v: Vehicle) => { fleet.splice(fleet.indexOf(v), 1); },
      damageTrafficCar: vi.fn(), impact: vi.fn((_v: Vehicle, _speed: number) => {}),
    },
    maps: { setMissionPoint: (_o: string, p: { x: number; z: number } | null) => { point = p; } },
    people: new Proxy(people, { get: (o, k) => (k in o ? o[k as never] : vi.fn()) }),
    traffic: { cars: [], signalStops: [], colorOf: () => 'green', dispatch: vi.fn((_o: { from: { x: number; z: number }; lights?: string }) => null as null | { state: string; left: number }), dismissCar: vi.fn(), releaseOwner: vi.fn() },
    graph: () => g, trams: () => [], dress: () => ({ temp: 10 }), surface: () => ({ wet: 0, snow: 0 }), law: () => law, banned: () => false, busy: () => false as boolean, limit: () => 50,
    book: emptyRaceBook() as RaceBook, known: () => { host.book = { ...host.book, known: true }; },
  };
  const night = new RaceNight(host as unknown as RaceHost), car = new Vehicle('car', meet.site.x + 12, meet.site.z + 25, 0, '#fff', true, 'coupe');
  car.wasDriven = true; fleet.push(car);
  const tick = (n: number) => { for (let i = 0; i < n; i++) night.update(DT, meet, true); };
  return { host, night, car, player, fleet, dialogs, notes, reports, economy, tick, setStatus: (s: typeof status) => { status = s; }, point: () => point };
}
type World = ReturnType<typeof setup>;

function agree(w: World): void {
  w.tick(900);
  w.player.pos.set(w.night.debug.layout!.organiser.x, 0, w.night.debug.layout!.organiser.z);
  w.night.offer()!.action();
  w.dialogs.at(-1)!.options[0].action();
}
/** hráč nasedne a stojí na svém místě */
function toGrid(w: World): void {
  const p = w.point()!, tr = w.night.debug.deal!.track, at = tr.project(p.x, p.z, 5, 30);
  w.car.pos.set(p.x, 0, p.z); w.car.heading = tr.at(at.s).h; w.car.speed = 0;
  w.player.pos.copy(w.car.pos); w.player.mode = 'vehicle'; w.host.vehicles.current = w.car;
  w.tick(2);
}

describe('noční sraz a závod', () => {
  it('sraz se postaví, telefon ho pozná a za hráčem se uklidí', () => {
    const w = setup();
    w.tick(1);
    expect(w.night.debug).toMatchObject({ meet: meet.site.id, cars: 8 });
    expect(w.night.debug.people).toBeGreaterThan(5);
    expect(w.night.debug.people).toBeLessThanOrEqual(17);
    expect(w.host.book.known).toBe(true);
    expect(w.host.ctx.scene.getObjectByName('race-hoods')).toBeTruthy();
    w.player.pos.x += 400;
    w.tick(1);
    expect(w.fleet).toEqual([w.car]);
    expect(w.night.debug.people).toBe(0);
    expect(w.host.ctx.scene.getObjectByName('race-hoods')).toBeUndefined();
    expect(w.night.idle).toBe(true);
  });

  it('celý závod: vklad až na startu, odpočet drží auto, vítěz bere všechno', () => {
    const w = setup();
    agree(w);
    expect(w.night.debug.deal).toBeTruthy();
    expect(w.economy.money).toBe(5000);
    toGrid(w);
    expect(w.economy.money).toBe(4500);
    expect(w.host.book.open).toEqual({ stake: 500 });
    expect(w.car.controlsLocked).toBe(true);
    w.tick(100);
    expect(w.car.controlsLocked).toBe(false);
    // hráč jede přesně po trase rychleji než soupeř
    const run = w.night.debug.run!, tr = run.deal.track;
    let s = 5;
    for (let i = 0; i < 9000 && w.night.racing; i++) {
      s += 38 * DT;
      const at = tr.at(s);
      w.car.pos.set(at.x, 0, at.z); w.car.heading = at.h; w.car.speed = 38; w.player.pos.copy(w.car.pos);
      if (i === 60) expect(w.night.panel()).toMatch(/1\/2/);
      w.tick(1);
    }
    expect(w.night.racing).toBe(false);
    expect(w.economy.money).toBe(5500);
    expect(w.host.book).toMatchObject({ starts: 1, wins: 1, open: null, last: { place: 1, end: 'finished', prize: 1000 } });
    expect(w.reports[0].kind).toBe('start');
    expect(w.reports.at(-1)!.kind).toBe('finish');
    expect(w.reports.filter((r) => r.kind === 'drive').length).toBeLessThan(run.st.t + 2);
    expect(w.point()).toBeNull();
    // soupeř dojede, zastaví a z dohledu zmizí
    w.player.pos.set(meet.site.x, 0, meet.site.z);
    for (let i = 0; i < 9000 && w.fleet.some((v) => v.queueOnly && v.wasDriven); i++) { w.player.pos.x = 9e4; w.tick(1); }
    expect(w.fleet.filter((v) => v.wasDriven)).toEqual([w.car]);
  });

  it('kdo z auta vystoupí nebo ho zastaví policie, přijde o vklad a řízení se odemkne', () => {
    for (const how of ['leave', 'police'] as const) {
      const w = setup();
      agree(w); toGrid(w); w.tick(100);
      if (how === 'leave') w.host.vehicles.current = null; else w.setStatus('stopped');
      w.tick(2);
      expect(w.night.racing, how).toBe(false);
      expect(w.economy.money).toBe(4500);
      expect(w.host.book.last!.end).toBe(how === 'leave' ? 'out' : 'police');
      expect(w.car.controlsLocked).toBe(false);
      // soupeř odjede z dohledu, uklidí se a domluva je zase volná
      expect(w.night.debug.run, how).not.toBeNull();
      w.host.ctx.player.pos.x += 2000;
      w.tick(2);
      expect(w.night.debug.run, how).toBeNull();
      expect(w.night.busy, how).toBe(false);
      expect(w.night.lit.length, how).toBe(0);
    }
  });

  it('nový závod nenechá na silnici soupeře z předchozího', () => {
    const w = setup();
    agree(w);
    const deal = w.night.debug.deal!, start = w.point()!;
    toGrid(w); w.tick(100);
    const old = w.night.debug.run!.rolling.map((q) => q.v);
    w.host.vehicles.current = null;
    w.tick(1); // hráč vystoupil, soupeř ještě jede
    expect(w.night.busy).toBe(false);
    expect(w.night.debug.run).not.toBeNull();
    // cesta na sraz a rozhovor zkrácené: stejná domluva znovu, dokud je soupeř na dohled
    (w.night as unknown as { deal: typeof deal }).deal = deal;
    w.host.maps.setMissionPoint('nightRace', start);
    toGrid(w);
    expect(w.night.racing).toBe(true);
    expect(old.every((v) => w.fleet.includes(v))).toBe(true);
    expect(w.night.debug.run!.rolling.some((q) => old.includes(q.v))).toBe(false);
    w.tick(100); // po odpočtu, dřív se z auta vystoupit nedá
    w.host.vehicles.current = null; w.player.mode = 'foot';
    w.player.pos.x += 5000;
    w.tick(3);
    expect(w.fleet).toEqual([w.car]);
    expect(w.night.idle).toBe(true);
  });

  it('s rozdělanou prací se na startu čeká a neplatí', () => {
    const w = setup();
    agree(w);
    w.host.busy = () => true;
    toGrid(w); w.tick(30);
    expect(w.night.racing).toBe(false);
    expect(w.economy.money).toBe(5000);
    expect(w.night.panel()).toBe('Nejdřív dokonči rozdělanou práci, pak se startuje');
    w.host.busy = () => false;
    w.tick(1);
    expect(w.night.racing).toBe(true);
    expect(w.economy.money).toBe(4500);
  });

  it('náraz soupeře do hráče se zákonu nehlásí jako hráčova nehoda, zásah při odpočtu jako start', () => {
    const w = setup();
    agree(w); toGrid(w); w.tick(100);
    w.host.vehicles.impact.mockImplementation((v, speed) => { w.night.playerCrash(v, speed); });
    const night = w.night as unknown as { bodies: unknown[]; owners: unknown[]; damage(q: unknown, h: number): void }, q = w.night.debug.run!.rolling[0];
    night.owners.length = 0; night.owners.push({ v: w.car });
    q.r.struck = { who: 0, speed: 12, along: 1, lat: 0 } as never;
    night.damage(q, 0);
    expect(w.host.vehicles.impact).toHaveBeenCalled();
    expect(w.reports.some((e) => e.kind === 'crash')).toBe(false);
    w.night.playerCrash(w.car, 12);
    expect(w.reports.filter((e) => e.kind === 'crash')).toHaveLength(1);
    const c = setup();
    agree(c); toGrid(c); c.setStatus('stopped'); c.tick(1);
    const before = c.notes.length;
    c.tick(150);
    expect(c.notes.length).toBe(before);
    expect(c.car.controlsLocked).toBe(false);
  });

  it('bez peněz nebo auta se nedomluví, razie domluvu zruší', () => {
    const poor = setup(100);
    poor.tick(900);
    poor.night.talk();
    expect(poor.dialogs.at(-1)!.options).toEqual([]);
    const walker = setup();
    walker.fleet.splice(0);
    walker.tick(900);
    walker.night.talk();
    expect(walker.dialogs.at(-1)!.options).toEqual([]);
    const w = setup();
    agree(w);
    w.night.raid(meet.site.id);
    expect(w.night.busy).toBe(false);
    expect(w.economy.money).toBe(5000);
    expect(w.night.offer()).toBeNull();
  });

  it.each([1 / 60, 0.05])('při razii lidé utíkají během, drží rozestupy a za koncem útěku zmizí, krok %s', dt => {
    const w = setup();
    w.tick(900);
    const size = w.night.debug.people, { setState, remove } = w.host.people, list = (w.night as unknown as { group: PeopleGroup }).group.list;
    expect(size).toBeGreaterThan(5);
    setState.mockClear();
    w.night.raid(meet.site.id);
    const ran = new Set<number>(), room: number[] = [];
    for (let t = 0; t < 30; t += dt) {
      w.night.update(dt, meet, true);
      list.forEach((a, i) => {
        if (a.state === STATE.RUN) ran.add(a.id);
        for (const b of list.slice(i + 1)) if (a.state === STATE.RUN || b.state === STATE.RUN) room.push(Math.hypot(a.x - b.x, a.z - b.z));
      });
    }
    expect(ran.size).toBe(size);
    expect(Math.min(...room.slice(0, 50000))).toBeGreaterThan(0.8);
    expect(room.every((d) => d > 0.8)).toBe(true);
    expect(setState.mock.calls.some((c) => c[1] === STATE.WALK)).toBe(false);
    expect(w.night.debug.people).toBe(0);
    expect(remove).toHaveBeenCalledTimes(size);
  });

  for (const dt of [1 / 60, 0.05]) for (const [how, speed, r, side] of [['stojí', 0, 14, 0], ['jde', 1.5, 14, 0], ['do cesty', 1.5, 14, 0], ['do cesty', 4, 14, 0], ['do cesty', 4, 3, 2]] as const) {
    preparedTest(`běžící se hráči vyhnou aspoň o 0,8 m, i když jde mezi nimi nebo jim běží do cesty, ${how} ${speed} m/s od ${r} m, krok ${dt}`, 3, function* () {
      const w = setup(), a = meet.site.h + side * (Math.PI / 2), me = w.player.pos;
      w.tick(1);
      const list = (w.night as unknown as { group: PeopleGroup }).group.list, size = list.length, ran = new Set<number>();
      me.set(meet.site.x + Math.sin(a) * r, 0, meet.site.z + Math.cos(a) * r);
      // s kým hráč zrovna stojí blíž, ten se smí jen vzdalovat
      const start = new Map(list.map((p) => [p.id, Math.hypot(p.x - me.x, p.z - me.z)]));
      w.night.raid(meet.site.id);
      let near = Infinity, who = `${how} ${speed} m/s od ${r} m strana ${side} dt ${dt.toFixed(3)}`, apart = Infinity;
      let part = 0;
      for (let t = 0; t < 12; t += dt) {
        if (t >= part * 4) { part++; yield; }
        let h = a + Math.PI + (Math.floor((t * speed) / 20) % 2) * Math.PI;
        if (how === 'do cesty') {
          const q = list.filter((p) => p.state === STATE.RUN).sort((p, n) => Math.hypot(p.x - me.x, p.z - me.z) - Math.hypot(n.x - me.x, n.z - me.z))[0];
          if (q) h = Math.atan2(q.x + Math.sin(q.heading) * 3 - me.x, q.z + Math.cos(q.heading) * 3 - me.z);
        }
        me.x += Math.sin(h) * speed * dt; me.z += Math.cos(h) * speed * dt;
        w.night.update(dt, meet, true);
        for (const p of list) {
          if (p.state !== STATE.RUN) continue;
          ran.add(p.id);
          const d = Math.hypot(p.x - me.x, p.z - me.z);
          if (d < near && d < start.get(p.id)! - 0.05) { near = d; who = `${how} ${speed} m/s od ${r} m strana ${side} dt ${dt.toFixed(3)} v ${t.toFixed(2)} s`; }
          for (const q of list) if (q !== p) apart = Math.min(apart, Math.hypot(p.x - q.x, p.z - q.z));
        }
      }
      expect(near, who).toBeGreaterThan(0.8);
      expect(apart, `${who} mezi sebou`).toBeGreaterThan(0.8);
      expect(ran.size, who).toBe(size);
    });
  }

  it('když provoz policejní vůz nevyšle, zkusí to nejvýš čtyřikrát', () => {
    const w = setup();
    w.tick(1);
    w.night.raid(meet.site.id);
    w.tick(80);
    expect(w.host.traffic.dispatch).toHaveBeenCalledTimes(4);
  });

  it('auta srazu svítí a při razii přijede policejní vůz s majákem, po srazu ho provoz dostane zpět', () => {
    const w = setup(), { traffic } = w.host, car = { state: 'driving', left: 300 };
    w.tick(1);
    expect(w.night.lit.length).toBe(w.night.debug.cars);
    expect(w.night.lit.every((v) => v.engineOn)).toBe(true);
    traffic.dispatch.mockReturnValueOnce(null).mockReturnValueOnce({ state: 'driving', left: 2000 }).mockReturnValueOnce(car);
    w.night.raid(meet.site.id);
    w.tick(50); // hledá se po jednom místě za snímek
    expect(traffic.dispatch).toHaveBeenCalledTimes(3);
    expect(traffic.dispatch.mock.calls[2][0]).toMatchObject({ body: 'police', lights: 'siren' });
    expect(traffic.dismissCar).toHaveBeenCalledTimes(1);
    car.state = 'arrived';
    w.tick(5);
    expect(traffic.dispatch).toHaveBeenCalledTimes(3);
    expect(traffic.releaseOwner).not.toHaveBeenCalled();
    w.player.pos.x += 400;
    w.tick(1);
    expect(traffic.releaseOwner).toHaveBeenCalledTimes(1);
  });

  it('po zásahu nejde dokončit rozhovor a rozehnaný sraz se tu noc nesejde znovu', () => {
    const w = setup();
    w.tick(900);
    w.night.talk();
    w.night.raid(meet.site.id);
    w.dialogs.at(-1)!.options[0].action();
    expect(w.night.busy).toBe(false);
    w.player.pos.x += 5000; w.tick(2);
    expect(w.night.debug.meet).toBeNull();
    w.player.pos.x -= 5000; w.tick(2);
    expect(w.night.debug.meet).toBeNull();
  });

  it('za únik se počítá jen honička, která začala až při závodě', () => {
    const chased = (before: 'clear' | 'pursued') => {
      const w = setup();
      w.setStatus(before); agree(w); toGrid(w); w.tick(100);
      w.setStatus('pursued'); w.tick(5);
      return w.night.debug.run!.pursued;
    };
    expect(chased('clear')).toBe(true);
    expect(chased('pursued')).toBe(false);
  });
});
