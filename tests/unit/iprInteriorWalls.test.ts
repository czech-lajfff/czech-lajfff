import { expect, it } from 'vitest';
import type { GeoArrays } from '../../src/world/buildingGeometry';
import { PartyWalls } from '../../src/world/iprPartyWalls';

function pair() {
  const mesh: GeoArrays = {
    position: Float32Array.of(
      0, 0, 0, 3, 0, 0, 3, 4, 0, 0, 4, 0,
      3, 0, 0, 0, 0, 0, 0, 6, 0, 3, 6, 0,
    ),
    index: Uint16Array.of(0, 2, 1, 0, 3, 2, 4, 6, 5, 4, 7, 6, 0, 1, 2, 2, 3, 0),
    normal: new Float32Array(24), color: new Uint8Array(24), extra: new Float32Array(32),
    sphere: [0, 0, 0, 7], detail: { start: 12, box: [] },
    near: [{ start: 15, count: 3, x: 0, y: 1, z: 0 }],
  };
  const lower = { owner: 1, outward: true, eligible: true, low: 0, high: 4, start: 0, end: 4 };
  const upper = { ...lower, owner: 2, high: 6, start: 4, end: 8 };
  return { mesh, lower, upper, walls: new PartyWalls() };
}

it.each([true, false])('D127 zachová vyšší zeď i pevné a pohyblivé detaily, opačné pořadí %s', reverse => {
  const { mesh, lower, upper, walls } = pair();
  const first = () => walls.add(0, 0, 3, 0, lower);
  const second = () => walls.add(3, 0, 0, 0, upper);
  for (const add of reverse ? [second, first] : [first, second]) add();
  const before = structuredClone(mesh);
  walls.reduce(mesh);
  expect(mesh.index).toEqual(before.index.slice(6));
  expect(mesh.detail?.start).toBe(6);
  expect(mesh.near?.[0].start).toBe(9);
  for (const field of ['position', 'color', 'normal', 'extra', 'sphere'] as const) {
    expect(mesh[field]).toEqual(before[field]);
  }
});

it.each(['otvor', 'jiný směr', 'sokl', 'stejný dům', 'třetí hrana', 'bez souseda', 'zlom', 'odsazení'])(
  'D127 ponechá neprokázanou stěnu – %s', reason => {
    const { mesh, lower, upper, walls } = pair();
    if (reason === 'otvor') upper.eligible = false;
    if (reason === 'jiný směr') upper.outward = false;
    if (reason === 'sokl') upper.low = 1;
    if (reason === 'stejný dům') upper.owner = lower.owner;
    if (reason === 'třetí hrana') walls.add(0, 0, 3, 0, { ...lower, owner: 3, eligible: false });
    if (reason === 'zlom') mesh.position[7] = 4.001;
    if (reason === 'odsazení') mesh.position[11] = .00001;
    walls.add(0, 0, 3, 0, lower);
    if (reason !== 'bez souseda') walls.add(3, 0, 0, 0, upper);
    const before = structuredClone(mesh);
    walls.reduce(mesh);
    expect(mesh).toEqual(before);
  });

it.each(['zakryto', 'odkrytý sokl', 'hrubší síť', 'chybí měření', 'změněná zeď'])(
  'D130 nestejné základy – %s', reason => {
    const { mesh, lower, upper } = pair();
    const heights = new Float32Array(33 * 33).fill(2);
    const walls = new PartyWalls({ heights, nx: 33, nz: 33, cell: 10, x0: -160, z0: -160, waterLevelAsl: 185 });
    upper.low = 1;
    mesh.position[13] = mesh.position[16] = 1;
    if (reason === 'odkrytý sokl') heights[16 * 33 + 16] = 1;
    if (reason === 'hrubší síť') heights[16 * 33 + 24] = -30;
    if (reason === 'chybí měření') heights[16 * 33 + 16] = NaN;
    if (reason === 'změněná zeď') mesh.position[16] = 2;
    walls.add(0, 0, 3, 0, lower);
    walls.add(3, 0, 0, 0, upper);
    const before = structuredClone(mesh);
    walls.reduce(mesh);
    if (reason === 'zakryto') expect(mesh.index).toEqual(before.index.slice(6));
    else expect(mesh).toEqual(before);
  });

it.each(['uvnitř', 'šev s hrubší sítí'])('D130 neodstraní sokl nad propadem terénu – %s', reason => {
  const { mesh, lower, upper } = pair();
  const heights = new Float32Array(33 * 33).fill(2);
  const walls = new PartyWalls({ heights, nx: 33, nz: 33, cell: 10, x0: -160, z0: -160, waterLevelAsl: 185 });
  const a = reason === 'uvnitř' ? 0 : 9, b = reason === 'uvnitř' ? 20 : 11;
  // Uprostřed prvního úseku klesne celý terén. Ve druhém případě
  // zůstane vrchol x=10 nahoře, dokud ho na švu nenahradí průměr.
  if (a === 0) heights[16 * 33 + 17] = 0;
  else {
    heights[16 * 33 + 16] = 0;
    heights[16 * 33 + 18] = 0;
  }
  upper.low = 1;
  mesh.position[13] = mesh.position[16] = 1;
  for (const x of [0, 9, 15, 18]) mesh.position[x] = a;
  for (const x of [3, 6, 12, 21]) mesh.position[x] = b;
  walls.add(a, 0, b, 0, lower);
  walls.add(b, 0, a, 0, upper);
  const before = structuredClone(mesh);
  walls.reduce(mesh);
  expect(mesh).toEqual(before);
});

it.each(['krytá', 'okraj', 'střecha', 'mimo', 'odsazení', 'opačná', 'stupeň', 'jiný dům', 'průchod'])(
  'D132 vyřadí jen celou výplň na jediné vnitřní stěně – %s', reason => {
    const { mesh, lower, upper } = pair();
    const walls = new PartyWalls(undefined, true);
    const y = reason === 'okraj' ? 6 : reason === 'střecha' ? 7 : 5;
    const x = reason === 'mimo' ? 3.01 : 2;
    const z = reason === 'odsazení' ? .001 : 0;
    mesh.position = Float32Array.of(...mesh.position, 0, 4, 0, 1, 5, 0, x, y, z);
    mesh.normal = Float32Array.of(...mesh.normal, 0, 0, -1, 0, 0, -1, 0, 0, reason === 'opačná' ? 1 : -1);
    mesh.index = Uint16Array.of(8, 9, 10, ...mesh.index);
    mesh.detail!.start += 3;
    mesh.near![0].start += 3;
    if (reason === 'průchod') upper.eligible = false;
    walls.add(0, 0, 3, 0, lower);
    walls.add(3, 0, 0, 0, upper);
    walls.fills(reason === 'jiný dům' ? 3 : 1, 8, reason === 'stupeň' ? 10 : 11);
    walls.reduce(mesh);
    expect(mesh.index.includes(8)).toBe(reason !== 'krytá');
    expect(mesh.near![0].start).toBe(mesh.detail!.start + 3);
  },
);

it('D135 posoudí zakrytí podle celé řady výplní a obou výšek schodu', () => {
  const part = (x: number, u: number, y = 7, h = y) => ({
    a: [x, y, 0] as [number, number, number],
    b: [u, h, 0] as [number, number, number],
    nx: 0, nz: -1,
  });
  const result = (joins: ReturnType<typeof part>[], eligible = true) => {
    const { mesh, lower, upper } = pair();
    const walls = new PartyWalls(undefined, true, true);
    walls.add(3, 0, 0, 0, upper);
    walls.add(0, 0, 3, 0, { ...lower, eligible }, joins);
    walls.reduce(mesh);
    // Detail za tělem si zachová přesnou trojici i po přesunu.
    expect([...mesh.index.slice(mesh.detail!.start)]).toEqual([0, 1, 2, 2, 3, 0]);
    return mesh.detail!.start;
  };
  const chain = [part(3, 2), part(0, 1), part(1, 2, 8, 6.5)];
  expect(result(chain)).toBe(0);
  expect(result([...chain].reverse())).toBe(0);
  expect(result(chain, false)).toBe(12);
  expect(result(chain.slice(0, 2))).toBe(6);
  expect(result([...chain, part(1, 2)])).toBe(6);
  expect(result([part(0, 2, 7, 5), part(2, 3)])).toBe(6);
  expect(result([part(0, 2), part(2, 3, 5, 7)])).toBe(6);
  expect(result([part(0, 1.999), part(2, 3)])).toBe(6);
  expect(result([{ ...part(0, 3), nz: 1 }])).toBe(6);
  const displaced = part(0, 3);
  displaced.a[2] = .01;
  expect(result([displaced])).toBe(6);
});

it('D165 vyžaduje souvislé krytí obou stran zlomu i uvnitř výplně', () => {
  const part = (x: number, u: number, y: number, h: number) => ({
    a: [x, y, 0] as [number, number, number], b: [u, h, 0] as [number, number, number], nx: 0, nz: 1,
  });
  const retained = (joins: ReturnType<typeof part>[], active = true) => {
    const { mesh, lower, upper } = pair();
    const walls = new PartyWalls(undefined, true, true, active);
    mesh.position = Float32Array.of(...mesh.position, 0, 4, 0, 1, 8, 0, 2, 8, 0);
    mesh.normal = Float32Array.of(...mesh.normal, 0, 0, -1, 0, 0, -1, 0, 0, -1);
    mesh.index = Uint16Array.of(8, 9, 10, ...mesh.index);
    mesh.detail!.start += 3;
    walls.add(0, 0, 3, 0, lower);
    walls.add(3, 0, 0, 0, upper, joins);
    walls.fills(1, 8, 11);
    walls.reduce(mesh);
    return mesh.index.includes(8);
  };
  const chain = [part(0, 1.5, 9, 8.5), part(1.5, 2, 9, 9), part(2, 3, 9, 6)];
  expect(retained(chain)).toBe(false);
  expect(retained(chain.slice().reverse())).toBe(false);
  expect(retained(chain, false)).toBe(true);
  for (const unsafe of [part(0, 1.5, 10, 7.9), part(0, 1.499, 9, 9), part(0, 1.51, 9, 9)])
    expect(retained([unsafe, ...chain.slice(1)])).toBe(true);
  expect(retained([])).toBe(true);
});
