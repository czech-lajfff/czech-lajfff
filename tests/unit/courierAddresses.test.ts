import { afterEach, expect, it, vi } from 'vitest';
import { Courier } from '../../src/activities/Courier';
import type { Places } from '../../src/activities/Places';
import type { GameCtx } from '../../src/core/ctx';
import type { RoadMissions } from '../../src/missions/RoadMissions';
import type { RoadGraph } from '../../src/roads/RoadGraph';
import type { VehicleManager } from '../../src/vehicles/Vehicles';
import type { Phone } from '../../src/ui/Phone';
import type { PeopleRenderer } from '../../src/people/PeopleRenderer';
import { retryDelay } from '../../src/world/tileRetry';

const flush = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };

function fixture() {
  const doors = [
    ...Array.from({ length: 4 }, (_, i) => {
      const a = i * Math.PI / 2;
      return { x: Math.cos(a) * 100, z: Math.sin(a) * 100, type: 'restaurant', buildingId: 1000 + i, landmark: false };
    }),
    ...Array.from({ length: 12 }, (_, i) => {
      const a = i * Math.PI / 6;
      return { x: Math.cos(a) * 700, z: Math.sin(a) * 700, type: undefined, buildingId: 2000 + i, landmark: false, tile: '0,0', poi: 2000 + i };
    }),
  ];
  const addresses = doors.map(d => ({ id: `way/${d.buildingId}`, x: d.x, z: d.z, street: 'Hlavní', number: String(d.buildingId) }));
  const graph = {
    nearest: vi.fn((_x: number, _z: number, _mode: unknown, _max: number, filter?: (edge: number) => boolean) =>
      !filter || filter(0) ? { edge: 0, dist: 0 } : null),
    nameOf: vi.fn(() => 'Hlavní'),
    routeXZ: vi.fn(() => ({ length: 500 })),
  };
  const ctx = {
    scene: { add: vi.fn() },
    outdoors: true,
    player: { mode: 'foot', pos: { x: 0, y: 0, z: 0 }, heading: 0, godMode: false },
    weather: { enabled: false, p: { rain: 0, snow: 0 }, temp: 15, seed: 7 },
    time: { hours: 12, today: { wd: 3 }, abs: 43200, day: 1 },
    collision: { freeSpot: (x: number, z: number) => ({ x, z }) },
    hud: { notify: vi.fn() },
  } as unknown as GameCtx;
  const vehicles = { current: null, vehicles: [] } as unknown as VehicleManager;
  const phone = { extraApps: [] } as unknown as Phone;
  const session = {
    ratings: {},
    current: null as { id: string } | null,
    busy: () => false,
    start: vi.fn(() => { session.current = { id: 'courier:1' }; return true; }),
    cancel: vi.fn(),
    radio: { send: vi.fn() },
  };
  const missions = session as unknown as RoadMissions;
  const places = { doors, settled: vi.fn((_door: object) => true), verify: vi.fn(), unreachable: new Map<string, number[]>() };
  const courier = new Courier(ctx, vehicles, phone, vi.fn(), missions, () => graph as unknown as RoadGraph,
    {} as PeopleRenderer, places as unknown as Places);
  return { courier, addresses, graph, places, start: session.start };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('pozdní doplnění adres nezmění rozjetou zakázku, nové nabídky už mají čísla popisná', async () => {
  vi.useFakeTimers();
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const { courier, addresses, start } = fixture();
  const fetchMock = vi.fn()
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce({ ok: true, status: 200, json: async () => addresses });
  vi.stubGlobal('fetch', fetchMock);

  courier.makeOffers();
  expect(courier.offers.length).toBeGreaterThan(0);
  const offer = courier.offers[0];
  expect(offer.drop.label).toBe('Hlavní');
  courier.accept(offer);
  const order = courier.order!;
  expect(order).not.toBeNull();
  expect(order.drop.label).toBe('Hlavní');
  expect(start).toHaveBeenCalledTimes(1);
  await flush();
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(warn).toHaveBeenCalledTimes(1);

  // Další makeOffers během čekání nespustí druhé stahování ani nezmění běžící zakázku.
  courier.makeOffers();
  await flush();
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(courier.order).toBe(order);
  expect(order.drop.label).toBe('Hlavní');

  await vi.advanceTimersByTimeAsync(retryDelay(1) - 1);
  await flush();
  expect(fetchMock).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  await flush();
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(warn).toHaveBeenCalledTimes(1);

  // Pozdní katalog nesmí přepsat už rozjetou zakázku.
  expect(courier.order).toBe(order);
  expect(order.drop.label).toBe('Hlavní');
  // Nové nabídky už používají čísla popisná.
  courier.makeOffers();
  const drops = courier.offers.flatMap(o => [o.drop, ...o.extra]);
  expect(drops.some(d => /^Hlavní \d+$/.test(d.label))).toBe(true);
});

it('cíl přijaté zakázky se posune za dveřmi ověřenými až po přijetí, bez cesty k nim na ulici', () => {
  vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})));
  const { courier, graph, places } = fixture();
  places.settled.mockReturnValue(false);
  courier.makeOffers();
  courier.accept(courier.offers[0]);
  const stops = () => [courier.order!, ...courier['pending']];
  const doorAt = (p: { x: number; z: number }) => places.doors.findIndex((d) => d.x === p.x && d.z === p.z);
  const [first, second] = stops(), a = doorAt(first.drop), b = doorAt(second.drop);
  expect(places.verify).toHaveBeenCalledTimes(stops().length);

  places.settled.mockReturnValue(true);
  const moved = { ...places.doors[a], x: places.doors[a].x + 30 };
  const gone = places.doors[b] as (typeof places.doors)[number] & { tile?: string; poi?: number };
  places.doors[a] = moved;
  places.doors.splice(b, 1);
  places.unreachable.set(gone.tile!, [gone.poi!]);
  graph.nearest.mockReturnValue({ edge: 0, dist: 5, x: 11, z: 12 } as never);
  for (const s of stops()) courier['followDoor'](s);
  expect(first.drop).toMatchObject({ x: moved.x, z: moved.z, address: { street: 'Hlavní' } });
  expect(second.drop).toMatchObject({ x: 11, z: 12 });
});
