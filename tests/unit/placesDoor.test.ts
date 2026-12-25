import { describe, expect, it } from 'vitest';
import {
  canReachPlaceDoor, canReachTower, CellSet, doorCandidates, exteriorSideCandidates, nearestPoiFacingSide, outlineCandidates, selectDoorPlacement, thresholdAt, walksOut,
} from '../../src/activities/placesDoor';

const square = [0, 0, 10, 0, 10, 10, 0, 10];

describe('výběr dveří podle vnější strany půdorysu', () => {
  it('POI uvnitř budovy používá venkovní normálu, nikoli normálu mířící dovnitř', () => {
    const legacy = nearestPoiFacingSide(square, 5, 5)!;
    expect(legacy).toMatchObject({ x: 5, z: .9, edge: 0 });

    const sides = exteriorSideCandidates(square, 5, 5);
    expect(sides[0]).toMatchObject({ x: 5, z: -.9, edge: 0, nz: -1 });
    const selected = selectDoorPlacement(square, 5, 5, (_x, z) => z < 0)!;
    expect(selected).toMatchObject({ source: 'side', x: 5, z: -.9, edge: 0 });
  });

  it('POI venku vybírá venkovní stranu i bez odhadu podle bodu POI', () => {
    const selected = selectDoorPlacement(square, 5, -3, (x, z) => z < 0)!;
    expect(selected).toMatchObject({ source: 'side', x: 5, z: -.9, edge: 0, nz: -1 });
  });

  it('v rohu zkouší sousední stranu deterministicky, když první roh blokuje překážka', () => {
    const sides = exteriorSideCandidates(square, 0, 0);
    expect(sides.slice(0, 2).map(side => side.edge)).toEqual([0, 3]);
    const selected = selectDoorPlacement(square, 0, 0, x => x < 0)!;
    expect(selected).toMatchObject({ source: 'side', edge: 3, x: -.9, z: 0 });
  });

  it('v úzké uličce přesune dveře podél obrysu k volnému konci', () => {
    const footprint = [0, 0, 8, 0, 8, 4, 0, 4];
    const sideCandidates = exteriorSideCandidates(footprint, 4, 2);
    expect(sideCandidates.every(candidate => !(candidate.x < 1 && candidate.z < 0))).toBe(true);

    const selected = selectDoorPlacement(footprint, 4, 2, (x, z) => x < 1 && z < 0)!;
    expect(selected.source).toBe('outline');
    expect(selected.edge).toBe(0);
    expect(selected.x).toBeLessThan(1);
    expect(selected.z).toBeLessThan(0);
  });

  it('zachová dříve dosažitelné původní dveře beze změny', () => {
    const legacy = nearestPoiFacingSide(square, 5, 5)!;
    const selected = selectDoorPlacement(square, 5, 5, () => true, {
      legacy,
      canKeepLegacy: candidate => candidate.x === legacy.x && candidate.z === legacy.z,
    });
    expect(selected).toMatchObject({ source: 'preserved', x: legacy.x, z: legacy.z });
  });

  it('vrátí null, když není volná žádná vnější strana ani místo po obvodu', () => {
    expect(outlineCandidates(square, 5, 5).length).toBeGreaterThan(0);
    expect(selectDoorPlacement(square, 5, 5, () => false)).toBeNull();
  });
});

it('nabídne dveře ze schodu a odmítne je ze střechy nebo z podzemí', () => {
  expect(canReachPlaceDoor(1.6, 8.2, 7)).toBe(true);
  expect(canReachPlaceDoor(2.2, 7, 7)).toBe(false);
  expect(canReachPlaceDoor(0.5, 16, 7)).toBe(false);
  expect(canReachPlaceDoor(0.5, 3, 7)).toBe(false);
});

it('práh pod mostem bere z terénu a na mostě z mostovky', () => {
  const bridge = { groundAt: (_x: number, _z: number, hint = Infinity) => hint > 6.8 ? { y: 8, bridge: true } : { y: 1, bridge: false } };
  expect(thresholdAt(bridge, 0, 0, 1)).toBe(1);
  expect(thresholdAt(bridge, 0, 0, 8)).toBe(8);
  expect(canReachPlaceDoor(1, 1, thresholdAt(bridge, 0, 0, 1))).toBe(true);
});

it('věž se nabízí i ze svahu pod ní, ale ne ze střechy vedlejšího domu', () => {
  expect(canReachTower(10, 4, 0)).toBe(true);
  expect(canReachTower(10, 14, 0)).toBe(false);
  expect(canReachTower(2, 3, 0)).toBe(false);
  expect(canReachTower(12, 0, 0)).toBe(false);
});

describe('odchod od dveří na ulici', () => {
  /** dvůr 12 × 12 m se zdí; `gap` = šířka průchodu v jeho východní stěně */
  const yard = (gap: number) => (x: number, z: number, y: number) => {
    const wall = Math.abs(Math.max(Math.abs(x), Math.abs(z)) - 6) < 0.6;
    return wall && !(x > 0 && Math.abs(z - 0.27) < gap / 2) ? null : y;
  };
  const run = (stand: (x: number, z: number, y: number) => number | null, x = 0, z = 0, court = new CellSet(), street = new CellSet()) => {
    const job = walksOut(stand, x, z, 0, court, street);
    let step = job.next(), steps = 1;
    while (!step.done) { step = job.next(); steps++; }
    return { out: step.value, steps, court, street };
  };
  it('volné prostranství pozná po pár krocích, uzavřený dvůr po prohledání celého', () => {
    expect(run(() => 0)).toMatchObject({ out: true });
    expect(run(() => 0).steps).toBeLessThan(120);
    expect(run(yard(0)).out).toBe(false);
  });
  it('pozná i velký uzavřený dvůr: vnitroblok, ve kterém se dá odejít přes 25 i 60 m, není ulice', () => {
    // největší uzavřené dvory s podnikem v datech Prahy měří napříč přes 130 m
    for (const length of [30, 46, 70, 136]) {
      const block = (gap: number) => (x: number, z: number, y: number) =>
        Math.abs(x) < 4 && z > -2 && z < length || z >= length && Math.abs(x) < gap / 2 || z > length + 1 ? y : null;
      expect(run(block(0)).out, `dvůr ${length} m`).toBe(false);
      expect(run(block(3)).out, `dvůr ${length} m s průjezdem`).toBe(true);
    }
  });
  it('projde i mezerou užší než hrubá mřížka', () => {
    expect(run(yard(0.3)).out).toBe(true);
  });
  it('další místo téhož dvora už neprohledává, místo za zdí ano', () => {
    const { court } = run(yard(0));
    expect(run(yard(0), 3, 3, court)).toMatchObject({ out: false, steps: 1 });
    expect(run(yard(0), 8, 0, court).out).toBe(true);
  });
  it('kudy se už odešlo, tam další hledání skončí, a nedokončené hledání nikomu nic netvrdí', () => {
    const { street } = run(() => 0);
    expect(run(() => 0, 0.5, 3, new CellSet(), street).steps).toBeLessThan(5);
    const court = new CellSet(), job = walksOut(yard(0), 0, 0, 0, court);
    for (let i = 0; i < 100; i++) expect(job.next().done).toBe(false);
    expect(court.size).toBe(0);
  });
  it('ulice na mostě neotevře dvůr pod ním', () => {
    const { street } = run(() => 0);
    const job = walksOut((x, z, y) => yard(0)(x, z, y), 0, 0, -6, new CellSet(), street);
    let step = job.next(); while (!step.done) step = job.next();
    expect(step.value).toBe(false);
  });
  it('nepřekročí výškový schod', () => {
    const cliff = (x: number, z: number, y: number) => { const h = Math.hypot(x, z) > 5 ? 3 : 0; return Math.abs(h - y) > 0.6 ? null : h; };
    expect(run(cliff).out).toBe(false);
  });
  it('kandidáti jsou ve stejném pořadí, v jakém je zkouší výběr', () => {
    const square = [0, 0, 10, 0, 10, 10, 0, 10], all = doorCandidates(square, 5, 3);
    const third = selectDoorPlacement(square, 5, 3, (x, z) => x === all[2].x && z === all[2].z)!;
    expect(all.length).toBeGreaterThan(4);
    expect([third.x, third.z]).toEqual([all[2].x, all[2].z]);
  });
});
