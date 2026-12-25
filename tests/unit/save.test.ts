import { describe, expect, it, vi } from 'vitest';
import { FANTA_DOOR, FANTA_SPAWN } from '../../src/interiors/fantaPlan';
import { loadSave, writeSave, sanitizeSave, SAVE_VERSION, type SaveDefaults } from '../../src/save/Save';
import { AIRPORT_ARRIVAL } from '../../src/airport/travel';
import { toLocal } from '../../src/geo/proj';
import { regionRect } from '../../src/geo/region';
import { emptyDriverPoints } from '../../src/roads/driverPoints';
import { emptyMilestones } from '../../src/activities/milestoneLogic';

const DEF: SaveDefaults = { pos: [-10, 5], heading: 1.5, money: 1500 };
const courier = { deliveries: 3, ratingSum: 12, earned: 120, last: { stars: 4, reward: 40 } };
const jobs = { version: 1, ratings: {}, stats: { courier, taxi: { completed: 0, earned: 0, lastStars: 0 } }, interrupted: null };
const noPurchases = { euroCents: 0, museumPass: null };
const good = () => ({
  energy: { level: 100, at: 0, rest: 'awake' },
  skills: { fitness: 0, strength: 0, boxing: 0 }, height: 7, lucky: true, jobs,
  skydive: { tandemDone: false, best: null },
  v: SAVE_VERSION, pos: [120, -340], heading: 0.4, money: 820, trafficFineWarningUsed: false, tickets: [{ kind: '90', until: 5000 }],
  driverPoints: emptyDriverPoints(),
  photos: ['tyn', 'orloj'], time: { day: 2, seconds: 3600 * 15 },
  weather: { seed: 7, segs: [10, 1, 3, 13, 0, 4], wet: 0.4, snowCover: 0 },
  purchases: noPurchases,
  milestones: emptyMilestones(),
  attractions: { raceBest: 61.2 }, look: { body: 'b' }, savedAt: '2026-12-01T10:00:00.000Z',
});

describe('sanitizeSave', () => {
  it('půjčené běžky: platný konec výpůjčky zůstane, neplatný i starý save bez pole výpůjčku nemá', () => {
    expect(sanitizeSave({ ...good(), skiRental: { until: 86400 } }, DEF)?.skiRental).toEqual({ until: 86400 });
    for (const skiRental of [undefined, null, 5, 'x', [], {}, { until: -1 }, { until: 0 }, { until: Number.NaN }, { until: Infinity }, { until: '86400' }]) {
      expect(sanitizeSave({ ...good(), skiRental }, DEF)?.skiRental).toBeUndefined();
    }
    expect(sanitizeSave(good(), DEF)?.skiRental).toBeUndefined();
  });
  it('preserves patrol handoff and accepts older saves', () => {
    const arrestPatrol = { phase: 'caught', contactSeconds: 1.5, handedOffIncident: 'incident-1' };
    expect(sanitizeSave({ ...good(), arrestPatrol }, DEF)?.arrestPatrol).toEqual(arrestPatrol);
    expect(sanitizeSave(good(), DEF)?.arrestPatrol).toBeUndefined();
  });
  it('platný save projde beze změny', () => {
    const s = good();
    expect(sanitizeSave(s, DEF)).toEqual(s);
  });

  it('zachová stav průvodce a do starého uložení ho nepřidá', () => {
    const onboarding = { v: 1, skipped: true, done: ['controls', 'phone'] };
    expect(sanitizeSave({ ...good(), onboarding }, DEF)?.onboarding).toEqual(onboarding);
    expect(sanitizeSave(good(), DEF)?.onboarding).toBeUndefined();
  });

  it('uloží platný policejní případ aditivně i bez změny formátu starších pozic', () => {
    const law = {
      v: 1 as const, revision: 3, recordUntil: null, communityServiceDue: false,
      active: {
        id: 'incident-1', stage: 'detained' as const, wantedLevel: 4, severity: 'serious' as const,
        repeated: false, disposition: 'hearing' as const, startedAt: 1000, releaseAt: 2000,
        legalDeadline: 1000 + 24 * 60 * 60 * 1000, stationId: 'node/1681021788',
      },
    };
    expect(sanitizeSave({ ...good(), law }, DEF)?.law).toEqual(law);
    expect(sanitizeSave(good(), DEF)?.law).toBeUndefined();
    expect(sanitizeSave({ ...good(), law: { v: 1, active: 'bad' } }, DEF)?.law).toBeUndefined();
  });

  it('v5 z main zachová stav misí a doplní výchozí stav padáku a nákupů', () => {
    const { skydive, purchases, ...s } = good();
    const mainJobs = {
      ...jobs, stats: { ...jobs.stats, taxi: { completed: 2, earned: 360 } },
      interrupted: { kind: 'taxi', id: 'taxi-2', step: 1 },
      guide: { completed: 3, best: 5 },
    };
    const stats = { ...mainJobs.stats, taxi: { ...mainJobs.stats.taxi, lastStars: 0 } };
    expect(sanitizeSave({ ...s, v: 5, jobs: mainJobs }, DEF))
      .toEqual({ ...s, v: SAVE_VERSION, jobs: { ...mainJobs, stats }, skydive, purchases });
  });

  it('původní v5 z Padáku zachová nejlepší seskok a převede statistiky kurýra', () => {
    const { jobs: _jobs, purchases, ...s } = good();
    const skydive = { tandemDone: true, best: 5.7 };
    expect(sanitizeSave({ ...s, v: 5, courier, skydive }, DEF))
      .toEqual({ ...s, v: SAVE_VERSION, jobs, skydive, purchases });
  });

  it('v6 z Padáku zachová stav seskoků i misí a doplní prázdné nákupy', () => {
    const { purchases, ...s } = good();
    const skydive = { tandemDone: true, best: 1.2 };
    expect(sanitizeSave({ ...s, v: 6, skydive }, DEF))
      .toEqual({ ...s, v: SAVE_VERSION, skydive, purchases });
  });

  it('původní v5 z Nákupů zachová eura i vstupenku a převede statistiky kurýra', () => {
    const { jobs: _jobs, skydive, ...s } = good();
    const from = 1_798_500_000;
    const purchases = { euroCents: 1000, museumPass: { from, until: from + 30 * 86400 } };
    expect(sanitizeSave({ ...s, v: 5, courier, purchases }, DEF))
      .toEqual({ ...s, v: SAVE_VERSION, jobs, skydive, purchases });
  });

  it('uložení v8 zachová současně mise, pokrok seskoku, eura i lístek', () => {
    const s = {
      ...good(), skydive: { tandemDone: true, best: 3.2 },
      purchases: { euroCents: 3200, museumPass: { from: 1_798_500_000, until: 1_798_500_000 + 30 * 86400 } },
    };
    expect(sanitizeSave(s, DEF)).toEqual(s);
  });

  it('migrace v8 přidá prázdné bodové konto bez ztráty ostatních dat', () => {
    const { driverPoints: _driverPoints, ...old } = good();
    expect(sanitizeSave({ ...old, v: 8 }, DEF)).toMatchObject({ v: SAVE_VERSION, driverPoints: emptyDriverPoints(), money: old.money, trafficFineWarningUsed: old.trafficFineWarningUsed });
  });

  it('migrace v7 a záporný zůstatek zachovají zaplacenou pokutu i stav úvodního upozornění', () => {
    const migrated = sanitizeSave({ ...good(), v: 7, money: -350, trafficFineWarningUsed: true }, DEF);
    expect(migrated).toMatchObject({ v: SAVE_VERSION, money: -350, trafficFineWarningUsed: true });
    const legacy = sanitizeSave({ ...good(), v: 7, money: -350 }, DEF);
    expect(legacy).toMatchObject({ v: SAVE_VERSION, money: -350, trafficFineWarningUsed: false });
  });

  it('pozornost po potyčce je aditivní a bezpečně se validuje bez vyřazení starších savů', () => {
    const wanted = { level: 2 as const, watched: true, lastObservedAt: 100, nextDecayAt: 220,
      lastUpdatedAt: 110, incidentIds: ['street-1'] };
    expect(sanitizeSave({ ...good(), wanted }, DEF)?.wanted).toEqual(wanted);
    expect(sanitizeSave(good(), DEF)?.wanted).toBeUndefined();
    expect(sanitizeSave({ ...good(), wanted: { level: 99, watched: true, incidentIds: [1] } }, DEF)?.wanted)
      .toMatchObject({ level: 4, watched: true, incidentIds: [] });
  });

  it('příjezd před terminálem letiště zachová polohu, výšku i směr', () => {
    const s = { ...good(), pos: toLocal(AIRPORT_ARRIVAL.lat, AIRPORT_ARRIVAL.lon), height: 190, heading: -Math.PI / 2 };
    expect(sanitizeSave(s, DEF)).toEqual(s);
  });

  it('přijme hranici okolí, ale polohu za ní nahradí výchozí', () => {
    const { minX, minZ, maxX, maxZ } = regionRect();
    for (const pos of [[minX, minZ], [maxX, maxZ]]) {
      expect(sanitizeSave({ ...good(), pos }, DEF)?.pos).toEqual(pos);
    }
    for (const pos of [[minX - 1, 0], [maxX + 1, 0], [0, minZ - 1], [0, maxZ + 1]]) {
      expect(sanitizeSave({ ...good(), pos }, DEF)).toMatchObject({ pos: DEF.pos, height: undefined, heading: DEF.heading });
    }
  });

  it('migrace v1 zachová původní pole a připojí staré statistiky bez poslední zakázky', () => {
    const { height, lucky, jobs: _jobs, tickets, ...v1 } = { ...good(), v: 1, trip: { done: ['photo'] }, money: -77 };
    const { last, ...legacy } = courier;
    expect(sanitizeSave({ ...v1, ticket: tickets[0] }, DEF, legacy)).toEqual({ ...v1, tickets, v: SAVE_VERSION, lucky: false, jobs: { ...jobs, stats: { ...jobs.stats, courier: { ...legacy, last: null } } } });
    expect(v1.v).toBe(1);
    expect(sanitizeSave(good(), DEF, legacy)).toEqual(good());
  });

  it('obnoví polohu v hale jen u správného venkovního vstupu', () => {
    const fantaHall = { ...FANTA_SPAWN, heading: .7 };
    const save = { ...good(), pos: [FANTA_DOOR.x, FANTA_DOOR.z], fantaHall };
    expect(sanitizeSave(save, DEF)?.fantaHall).toEqual(fantaHall);
    expect(sanitizeSave({ ...save, fantaHall: { x: 0, z: .4, heading: .7 } }, DEF))
      .toMatchObject({ pos: save.pos, money: save.money, photos: save.photos, fantaHall: undefined });
    expect(sanitizeSave({ ...save, pos: good().pos }, DEF)?.fantaHall).toBeUndefined();
  });

  it('při přechodu z v4 vezme původní jízdenku a zachová rozpracovanou směnu', () => {
    const shift = { job: 'stall', done: 2, elapsed: 60, until: 52000, work: null };
    const ticket = { kind: '24h', until: 51200 };
    const save = sanitizeSave({ ...good(), v: 4, ticket, jobs: shift, courier }, DEF);
    expect(save?.tickets).toEqual([ticket]);
    expect(save?.walkingShift).toEqual(shift);
    expect(save?.jobs.stats.courier).toEqual(courier);
  });

  it('načte vydaný save v5 s jednou jízdenkou i statistikami misí', () => {
    const { tickets, ...v5 } = good();
    expect(sanitizeSave({ ...v5, v: 5, ticket: tickets[0] }, DEF)).toEqual(good());
  });

  it('neplatná výška a poškozené statistiky neohrozí zbytek hry', () => {
    expect(sanitizeSave({ ...good(), height: Infinity, lucky: 1, jobs: { stats: { courier: { earned: -1, last: { stars: 99, reward: 5 } } } } }, DEF))
      .toMatchObject({ height: undefined, lucky: false, jobs: { stats: { courier: { earned: 0, deliveries: 0, ratingSum: 0, last: null } } } });
    expect(sanitizeSave({ ...good(), pos: null }, DEF)?.height).toBeUndefined();
  });

  it('jiná verze, nečitelný obsah nebo pole místo objektu = nová hra', () => {
    expect(sanitizeSave({ ...good(), v: SAVE_VERSION + 1 }, DEF)).toBeNull();
    expect(sanitizeSave(null, DEF)).toBeNull();
    expect(sanitizeSave('save', DEF)).toBeNull();
    expect(sanitizeSave([good()], DEF)).toBeNull();
  });

  it('poloha mimo svět, NaN nebo jiný tvar = místo startu i se směrem', () => {
    for (const pos of [[NaN, 0], [0, null], [50_000, 0], [0, -20_000], 'x', [1, 2, 3], undefined]) {
      const s = sanitizeSave({ ...good(), pos }, DEF)!;
      expect(s.pos).toEqual(DEF.pos);
      expect(s.heading).toBe(DEF.heading);
    }
    expect(sanitizeSave({ ...good(), heading: 'sever' }, DEF)!.heading).toBe(DEF.heading);
  });

  it('peníze, jízdenka a fotky: neplatné hodnoty nahradí výchozí', () => {
    const s = sanitizeSave({ ...good(), money: null, tickets: [{ kind: 'week', until: 1 }], photos: ['a', 3, null, 'b'] }, DEF)!;
    expect(s.money).toBe(DEF.money);
    expect(s.tickets).toEqual([]);
    expect(s.photos).toEqual(['a', 'b']);
    expect(sanitizeSave({ ...good(), money: '900', tickets: [{ kind: '30', until: NaN }], photos: {} }, DEF)).toMatchObject({ money: DEF.money, tickets: [], photos: [] });
  });

  it('dluh z pokut přežije uložení a načtení', () => {
    expect(sanitizeSave({ ...good(), money: -1300 }, DEF)!.money).toBe(-1300);
  });

  it('čas: neplatný den = 0, sekundy se převedou do dne, chybějící = poledne', () => {
    expect(sanitizeSave({ ...good(), time: { day: -3, seconds: 90_000 } }, DEF)!.time).toEqual({ day: 0, seconds: 3600 });
    expect(sanitizeSave({ ...good(), time: { day: 1.7, seconds: -60 } }, DEF)!.time).toEqual({ day: 1, seconds: 86_340 });
    expect(sanitizeSave({ ...good(), time: null }, DEF)!.time).toEqual({ day: 0, seconds: 43_200 });
  });

  it('starší save s kalendářním dnem hry se načte, den se zahodí (hra běží ve skutečném čase)', () => {
    expect(sanitizeSave({ ...good(), time: { day: 1, seconds: 60, date: '2026-12-05' } }, DEF)!.time).toEqual({ day: 1, seconds: 60 });
  });

  it('počasí a atrakce jiného tvaru se zahodí, čas uložení nečitelný = prázdný', () => {
    const s = sanitizeSave({ ...good(), weather: { seed: 1, segs: [1, 'x', 2] }, attractions: [1], savedAt: 'včera' }, DEF)!;
    expect(s.weather).toBeUndefined();
    expect(s.attractions).toBeUndefined();
    expect(s.savedAt).toBe('');
    expect(sanitizeSave({ ...good(), weather: { seed: 1, segs: [], wet: 5 } }, DEF)!.weather).toEqual({ seed: 1, segs: [], wet: 1, snowCover: 0 });
  });
});

it('staré statistiky zůstanou dostupné, dokud se nepodaří zapsat převedenou hru', () => {
  const values = new Map([
    ['prague-life-save', JSON.stringify({ ...good(), jobs: undefined, v: 1 })],
    ['prague-life-courier', JSON.stringify({ deliveries: 3, earned: 120, ratingSum: 12 })],
  ]);
  let full = true;
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    removeItem: (key: string) => values.delete(key),
    setItem: (key: string, value: string) => { if (full) throw Error('plno'); values.set(key, value); },
  });
  try {
    const s = loadSave(DEF)!;
    expect(s.jobs.stats.courier).toEqual({ deliveries: 3, earned: 120, ratingSum: 12, last: null });
    expect(writeSave(s)).toBe(false);
    expect(loadSave(DEF)).toEqual(s);
    full = false;
    expect(writeSave(s)).toBe(true);
    expect(values.has('prague-life-courier')).toBe(false);
    expect(loadSave(DEF)?.jobs.stats.courier).toEqual(s.jobs.stats.courier);
  } finally { vi.unstubAllGlobals(); }
});

it('uložení a načtení zachová oba druhy jízdenek i jejich nezávislé konce platnosti', () => {
  const values = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  });
  try {
    const tickets = [{ kind: '24h', until: 1800086400 }, { kind: '30', until: 1800087300 }];
    const save = sanitizeSave({ ...good(), tickets }, DEF)!;
    expect(writeSave(save)).toBe(true);
    expect(loadSave(DEF)?.tickets).toEqual(tickets);
  } finally { vi.unstubAllGlobals(); }
});

describe('ručně sestavené staré savy', () => {
  const legacyBase = { pos: [120, -340], heading: 0.4, money: 820, photos: ['tyn'], time: { day: 2, seconds: 54000 } };

  it('save v2 bez dovedností a energie se načte s výchozí energií, dovednostmi a převedenou jízdenkou', () => {
    const input = { v: 2, ...legacyBase, ticket: { kind: '90', until: 5000 } };
    const s = sanitizeSave(input, DEF)!;
    expect(s).toMatchObject({
      v: SAVE_VERSION, pos: [120, -340], heading: 0.4, money: 820,
      tickets: [{ kind: '90', until: 5000 }],
      skills: { fitness: 0, strength: 0, boxing: 0 },
      energy: { level: 100, at: 0, rest: 'awake' },
      lucky: false, purchases: { euroCents: 0, museumPass: null },
      skydive: { tandemDone: false, best: null },
      driverPoints: emptyDriverPoints(),
      jobs: { stats: { courier: { deliveries: 0, ratingSum: 0, earned: 0, last: null } } },
    });
    expect(s.height).toBeUndefined();
    // Migrace pracují na kopii, původní ručně sestavený objekt se nemění.
    expect(input.v).toBe(2);
    expect(input).not.toHaveProperty('tickets');
    expect(input).not.toHaveProperty('skills');
    expect(input).not.toHaveProperty('energy');
  });

  it('save v3 energii ještě nemá: migrace ji doplní výchozí a cizí pole přepíše', () => {
    const s = sanitizeSave({
      v: 3, ...legacyBase, ticket: { kind: '24h', until: 51200 },
      energy: { level: 40, at: 123, rest: 'sleep' },
    }, DEF)!;
    expect(s.tickets).toEqual([{ kind: '24h', until: 51200 }]);
    expect(s.energy).toEqual({ level: 100, at: 0, rest: 'awake' });
    expect(s.skills.fitness).toBe(0);
  });

  it('save v1 bez starých statistik kurýra dostane nulové statistiky a žádnou výšku', () => {
    const s = sanitizeSave({ v: 1, ...legacyBase, height: 42, ticket: { kind: '30', until: 5000 } }, DEF)!;
    expect(s.v).toBe(SAVE_VERSION);
    expect(s.lucky).toBe(false);
    expect(s.height).toBeUndefined();
    expect(s.tickets).toEqual([{ kind: '30', until: 5000 }]);
    expect(s.jobs.stats.courier).toEqual({ deliveries: 0, ratingSum: 0, earned: 0, last: null });
  });

  it('poškozený save v2 se načte s výchozími hodnotami místo pádu', () => {
    const s = sanitizeSave({
      v: 2, pos: 'x', heading: 'sever', money: 'lots',
      ticket: { kind: 'week', until: 'soon' }, photos: 'tyn', time: null,
    }, DEF)!;
    expect(s.pos).toEqual(DEF.pos);
    expect(s.heading).toBe(DEF.heading);
    expect(s.money).toBe(DEF.money);
    expect(s.tickets).toEqual([]);
    expect(s.photos).toEqual([]);
    expect(s.time).toEqual({ day: 0, seconds: 43200 });
  });

  it('verze bez migrační cesty vracejí null', () => {
    for (const v of [0, -1, 2.5, Number.NaN]) {
      expect(sanitizeSave({ v, ...legacyBase }, DEF)).toBeNull();
    }
    expect(sanitizeSave({ ...legacyBase, v: String(SAVE_VERSION) }, DEF)).toBeNull();
  });

  it('save v4 bez jízdenky, kurýra i směny dostane prázdné jízdenky a nulové statistiky', () => {
    const s = sanitizeSave({ v: 4, ...legacyBase }, DEF)!;
    expect(s.tickets).toEqual([]);
    expect(s.jobs.stats.courier).toEqual({ deliveries: 0, ratingSum: 0, earned: 0, last: null });
    expect(s.jobs.stats.taxi).toEqual({ completed: 0, earned: 0, lastStars: 0 });
    expect(s.walkingShift).toBeUndefined();
  });
});
