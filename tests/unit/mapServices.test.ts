import { expect, it, vi } from 'vitest';
import { GROCERY_ZOOM, MapServices } from '../../src/ui/mapServices';
import { loadGroceries } from '../../src/data/groceries';
import { loadServices, type ServiceSite } from '../../src/data/services';

vi.mock('../../src/data/services', () => ({ loadServices: vi.fn() }));
const known = vi.hoisted(() => new Map<number, { hours: string | null; holidayBan: boolean }>());
vi.mock('../../src/data/groceries', () => ({ groceries: () => known, loadGroceries: vi.fn(async () => { throw new Error('bez sítě'); }) }));
vi.stubGlobal('Path2D', class {});
const here = { x: 0, z: 0 };

it('kliká na dveře nejbližší z viditelných služeb, naviguje na vjezd', async () => {
  const site = (kind: ServiceSite['kind'], x: number): ServiceSite => ({
    kind, id: String(x), door: [x, 0], doorSource: 'osm',
    drive: { edge: 1, s: 0, x: x + 20, z: 2 },
  });
  vi.mocked(loadServices).mockResolvedValue({ version: 1, sites: [
    site('hospital', 10), site('police', 12), site('ambulance', 13),
  ] });
  const map = new MapServices();
  await map.open(() => {}, here);
  expect(map.target(13, 0, 4)).toMatchObject({ x: 32, z: 2 });
  expect(map.target(13, 0, 0.1)).toBeNull();
  expect(map.target(500, 0, 4)).toBeNull();
});

it('nabídne doložený pěší cíl i bez samostatného snímku IZS', async () => {
  vi.mocked(loadServices).mockResolvedValue(null);
  const map = new MapServices();
  await map.open(() => {}, here);
  expect(map.target(-4202.75, -172.3, 0.1)).toMatchObject({
    x: -4202.75, z: -172.3, walk: true,
  });
  expect(map.target(-4244.9, -170.1, 0.1)).toBeNull();
});

it('z dálky ukáže jen nejbližší potraviny, po přiblížení všechny, které nic nezakryjí a dá se do nich vejít', async () => {
  vi.mocked(loadServices).mockResolvedValue(null);
  vi.mocked(loadGroceries).mockResolvedValue({ version: 2, snapshot: '', hours: [], shops: [
    [1, 100, 0, 0, -1], [2, 50, 0, 1, -1], [3, 200, 0, 0, -1], [4, 300, 0, 0, -1], [5, 20, 0, 0, -1],
  ] });
  const map = new MapServices(), redraw = vi.fn();
  // 5 = zrušené dveře, 2 = skutečné dveře o kus vedle, ostatní nenačtené
  map.shopDoors = ids => ids.map(id => id === 5 ? null : id === 2 ? [52, 1] as const : undefined);
  await map.open(redraw, here);
  expect(redraw).toHaveBeenCalled();
  const g = new Proxy({}, { get: () => () => ({ width: 10 }), set: () => true }) as CanvasRenderingContext2D;
  const draw = (zoom: number) => map.drawShops(g, (x, z) => [x, z], zoom, () => true, [{ x0: 295, y0: -5, x1: 305, y1: 5 }]);
  draw(GROCERY_ZOOM - 1);
  expect(map.target(52, 1, 1)).toMatchObject({ x: 52, z: 1, walk: true });
  expect(map.target(100, 0, 1)).toBeNull();
  draw(GROCERY_ZOOM);
  expect(map.target(100, 0, 1)).toMatchObject({ x: 100, z: 0 });
  expect(map.target(200, 0, 1)).not.toBeNull();
  expect(map.target(300, 0, 1), 'místo zabírá jiná značka').toBeNull();
  expect(map.target(20, 0, 1), 'nedosažitelné dveře').toBeNull();
});

it('po druhém otevření během stahování bere nejbližší potraviny od poslední polohy', async () => {
  vi.mocked(loadServices).mockResolvedValue(null);
  let finish!: (data: Awaited<ReturnType<typeof loadGroceries>>) => void;
  vi.mocked(loadGroceries).mockReturnValue(new Promise(resolve => { finish = resolve; }));
  const map = new MapServices();
  const first = map.open(() => {}, here), second = map.open(() => {}, { x: 500, z: 0 });
  finish({ version: 2, snapshot: '', hours: [], shops: [[1, 10, 0, 0, -1], [2, 490, 0, 0, -1]] });
  await Promise.all([first, second]);
  expect(map.target(490, 0, 1)).toMatchObject({ x: 490, z: 0 });
  expect(map.target(10, 0, 1)).toBeNull();
});

it('cíl u potravin říká totéž co dveře a s časem se mění', async () => {
  vi.mocked(loadServices).mockResolvedValue(null);
  vi.mocked(loadGroceries).mockResolvedValue({ version: 2, snapshot: '', hours: [], shops: [[1, 10, 0, 0, 0]] });
  known.set(1, { hours: 'Mo-Su 08:00-21:00', holidayBan: false });
  const map = new MapServices();
  let seconds = 12 * 3600;
  map.clock = () => ({ day: { y: 2026, m: 6, d: 15, wd: 1 }, seconds });
  await map.open(() => {}, here);
  const target = map.target(10, 0, 1)!;
  expect(target.label).toBe('Potraviny · otevřeno do 21:00');
  expect(target.mapLabel).toBe('Potraviny · otevřeno do 21:00 · přístupnost neověřená');
  seconds = 22 * 3600;
  expect(target.label).toContain('zavřeno, otevírá zítra v 8:00');
  known.set(1, { hours: null, holidayBan: false });
  seconds = 21 * 3600;
  expect(target.label).toContain('obvykle otevřeno do 22:00');
});
