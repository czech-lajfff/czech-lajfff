// Polohy v uložených hrách (#1404): dnešní město se načte beze změny, okraj celé Prahy se nezahodí, nesmysl ano.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readStay } from '../../src/activities/lodgingLogic';
import { POSITION_LIMIT } from '../../src/geo/limits';
import { readTowSave, TOW_DEPOT } from '../../src/missions/towLogic';
import { sanitizeMaintenance } from '../../src/save/maintenanceSave';
import { SAVE_VERSION, sanitizeSave } from '../../src/save/Save';
import { readSportRecords } from '../../src/save/sportRecords';
import { decodeParkourCourse, encodeParkourCourse, type ParkourCourseCode } from '../../src/sports/parkourCode';
import { readBalloonFlightSave } from '../../src/vehicles/balloonFlight';
import { readOwnCar } from '../../src/vehicles/ownCar';
import { WorldStream } from '../../src/world/WorldStream';

const manifest = JSON.parse(readFileSync('public/data/world/index.json', 'utf8')) as {
  bbox: { minX: number; minZ: number; maxX: number; maxZ: number }; tileSize: number; list: [number, number][];
};
const { bbox } = manifest;
const TODAY: [number, number][] = [[0, 0], [-1234.5, 987.6], [bbox.minX + 200, bbox.minZ + 200], [bbox.maxX - 200, bbox.maxZ - 200],
  [bbox.minX + 200, bbox.maxZ - 200], [bbox.maxX - 200, bbox.minZ + 200]];
/** nejvzdálenější místa Prahy (Praha 21, letiště, Březiněves, Zbraslav) a kulatých 20 km */
const PRAGUE: [number, number][] = [[20000, 20000], [-20000, -20000], [20431, 1000], [-14089, -2000], [6000, -10003], [-3000, 16195]];
const NONSENSE: [number, number][] = [[POSITION_LIMIT + 1, 0], [0, -POSITION_LIMIT - 1], [NaN, 0], [0, Infinity]];

const car = (x: number, z: number) => ({ body: 'van', x, z, y: 12, h: 1, ticket: false });
const stay = (x: number, z: number) => ({ v: 2, id: 7, day: 3, nights: 2, paid: true, kind: 'hotel', entrance: { x, z }, hotelStars: 4, inside: false });
const shift = (x: number, z: number) => ({ shift: { kind: 'sweep', steps: [{ edge: 4, forward: true, s0: 0, s1: 90 }], fingerprint: 12, spans: [[]], clock: 5,
  truck: { x, z, h: 1, y: 10 } } });
const records = (x: number, z: number) => ({ routeTimes: { letna: 60 }, disciplineScores: {},
  routeGhosts: { letna: { seconds: 60, samples: [0, x, 5, z, 1, x, 5, z], splits: [] } } });
const flight = (x: number, z: number) => ({ state: { x, z, elapsed: 60, altitude: 200, burning: false, descentElapsed: null, descentDuration: 120,
  descentFromAltitude: 0, landingReason: null }, heading: 1, landingTarget: { x, z } });
const course = (x: number, z: number): ParkourCourseCode => ({ start: { x, y: 0, z }, gates: [4, 8].map(d => ({
  a: { x: x + d, z: z + 1 }, b: { x: x + d, z: z - 1 }, minY: -1, maxY: 1.5 })) });

const parkour = (x: number, z: number) => {
  try { const r = decodeParkourCourse(encodeParkourCourse(course(x, z))); return r.ok ? r.course.start : undefined; }
  catch (e) { if (e instanceof RangeError) return undefined; throw e; }
};
const towJob = (x: number, z: number) => ({ v: 1, completed: 2, job: { step: 1, clock: 60, roughEvents: 1, damage: 150, truck: { x, z, heading: 1 },
  target: { x: TOW_DEPOT.x - 9.5, z: TOW_DEPOT.z + 3.6, heading: Math.PI / 2, approach: { x: TOW_DEPOT.x, z: TOW_DEPOT.z } } } });

/** [název, načtení polohy z uloženého tvaru] */
const PLACES: [string, (x: number, z: number) => { x: number; z: number } | undefined][] = [
  ['ubytování', (x, z) => readStay(stay(x, z))?.entrance],
  ['údržba ulic', (x, z) => sanitizeMaintenance(shift(x, z))?.shift?.truck],
  ['kód parkouru', parkour],
  ['sportovní rekord', (x, z) => { const s = readSportRecords(records(x, z)).routeGhosts.letna?.samples; return s && { x: s[1], z: s[3] }; }],
  ['let balonem', (x, z) => readBalloonFlightSave(flight(x, z))?.state],
  ['přistání balonu', (x, z) => readBalloonFlightSave(flight(x, z))?.landingTarget ?? undefined],
  ['vlastní vůz', (x, z) => readOwnCar(car(x, z))],
  ['odtah', (x, z) => readTowSave(towJob(x, z)).job?.truck],
];

describe.each(PLACES)('%s', (_name, read) => {
  it.each([...TODAY, ...PRAGUE])('poloha %f, %f se načte beze změny', (x, z) => {
    const p = read(x, z);
    expect(p?.x).toBeCloseTo(x, 1);
    expect(p?.z).toBeCloseTo(z, 1);
  });
  it.each(NONSENSE)('poloha %f, %f se odmítne', (x, z) => expect(read(x, z)).toBeUndefined());
});

it('celé dnešní uložení zůstane po načtení i po druhém průchodu stejné', () => {
  const def = { pos: [0, 0] as [number, number], heading: 0, money: 1500 };
  for (const [x, z] of TODAY) {
    const raw = { v: SAVE_VERSION, pos: [x, z], heading: 1, money: 777, time: { day: 1, seconds: 3600 }, ownCar: car(x, z),
      lodging: stay(x, z), maintenance: shift(x, z), tow: towJob(x, z), sportRecords: records(x, z), balloon: flight(x, z) };
    const once = sanitizeSave(raw, def)!;
    expect(once.pos).toEqual([x, z]);
    expect(once.ownCar).toMatchObject(raw.ownCar);
    expect(once.lodging).toEqual(raw.lodging);
    expect(once.jobs.maintenance?.shift).toMatchObject(raw.maintenance.shift);
    expect(once.sportRecords).toEqual(raw.sportRecords);
    expect(once.balloon).toEqual(raw.balloon);
    expect(readTowSave(once.tow)).toMatchObject(raw.tow);
    expect(sanitizeSave(JSON.parse(JSON.stringify(once)), def)).toEqual(once);
  }
});

describe('WorldStream.has', () => {
  const stream = (list: [number, number][]) => ({ manifest, bbox, exists: new Set(list.map(([x, z]) => `${x},${z}`)) }) as unknown as WorldStream;
  const has = (s: WorldStream, x: number, z: number) => WorldStream.prototype.has.call(s, x, z);
  it('na dnešních datech odpovídá přesně dosavadnímu obdélníku', () => {
    const s = stream(manifest.list);
    for (let x = -7000; x <= 7000; x += 87.3) for (let z = -7000; z <= 7000; z += 91.7)
      expect(has(s, x, z)).toBe(x >= bbox.minX && x <= bbox.maxX && z >= bbox.minZ && z <= bbox.maxZ);
    expect(has(s, bbox.minX, bbox.minZ) && has(s, bbox.maxX, bbox.maxZ)).toBe(true);
    expect(has(s, NaN, 0)).toBe(false);
  });
  it('dlaždice chybějící uvnitř obálky do města nepatří', () => {
    const s = stream(manifest.list.filter(([x, z]) => x !== 2 || z !== 3));
    expect(has(s, 1250, 1750)).toBe(false);
    expect(has(s, 1550, 1750)).toBe(true);
  });
});
