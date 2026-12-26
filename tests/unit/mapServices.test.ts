import { expect, it, vi } from 'vitest';
import { GROCERY_ZOOM, MapServices } from '../../src/ui/mapServices';
import { fitLabel, placeTargetLabel } from '../../src/ui/mapGrid';
import { loadGroceries } from '../../src/data/groceries';
import { loadServices, type ServiceSite } from '../../src/data/services';
import { setLanguage } from '../../src/i18n';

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

function mockCanvas() {
  const boxes: { x: number; y: number; w: number; h: number }[] = [];
  const texts: { text: string; x: number; y: number }[] = [];
  const g = {
    save() {}, restore() {}, translate() {}, scale() {}, stroke() {},
    measureText: (text: string) => ({ width: text.length * 7 }),
    fillRect(x: number, y: number, w: number, h: number) { boxes.push({ x, y, w, h }); },
    fillText(text: string, x: number, y: number) { texts.push({ text, x, y }); },
    set fillStyle(_v: string) {}, set font(_v: string) {}, set textAlign(_v: string) {}, set textBaseline(_v: string) {},
    set strokeStyle(_v: string) {}, set lineWidth(_v: number) {}, set lineCap(_v: string) {}, set lineJoin(_v: string) {},
  } as unknown as CanvasRenderingContext2D;
  return { g, boxes, texts };
}

it('popisek služby u pravého kraje zůstane celý ve výřezu 360 × 740 i 1280 × 720, česky i anglicky', async () => {
  vi.mocked(loadServices).mockResolvedValue(null);
  vi.mocked(loadGroceries).mockResolvedValue({ version: 2, snapshot: '', hours: [], shops: [[1, 10, 0, 0, 0]] });
  known.set(1, { hours: 'Mo-Su 00:00-24:00', holidayBan: false });
  const map = new MapServices();
  map.clock = () => ({ day: { y: 2026, m: 12, d: 25, wd: 5 }, seconds: 12 * 3600 });
  await map.open(() => {}, { x: 10, z: 0 });
  for (const lang of ['cs', 'en'] as const) {
    setLanguage(lang);
    for (const view of [{ w: 360, h: 740 }, { w: 1280, h: 720 }]) {
      const { g, boxes, texts } = mockCanvas();
      map.draw(g, (x, z) => [x - 10 + view.w - 30, z + 40], true, view);
      const label = texts.find(t => t.text.includes(lang === 'cs' ? 'Potraviny' : 'Groceries'));
      expect(label, lang).toBeTruthy();
      const box = boxes.find(b => b.w > 20 && Math.abs(b.y + b.h / 2 - label!.y) < 1 && label!.x >= b.x && label!.x <= b.x + b.w);
      expect(box, lang).toBeTruthy();
      expect(box!.x, lang).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.w, lang).toBeLessThanOrEqual(view.w);
      expect(box!.y, lang).toBeGreaterThanOrEqual(0);
      expect(box!.y + box!.h, lang).toBeLessThanOrEqual(view.h);
      expect(label!.x, lang).toBeGreaterThanOrEqual(0);
      expect(label!.x + label!.text.length * 7, lang).toBeLessThanOrEqual(view.w);
    }
  }
  setLanguage('cs');
});

it('po zvolení služby mapa pozná její cíl, aby se nekreslil druhý popisek', async () => {
  vi.mocked(loadServices).mockResolvedValue(null);
  vi.mocked(loadGroceries).mockResolvedValue({ version: 2, snapshot: '', hours: [], shops: [[1, 10, 0, 0, 0]] });
  known.set(1, { hours: 'Mo-Su 08:00-21:00', holidayBan: false });
  const map = new MapServices();
  map.clock = () => ({ day: { y: 2026, m: 6, d: 15, wd: 1 }, seconds: 12 * 3600 });
  await map.open(() => {}, here);
  const target = map.target(10, 0, 1)!;
  const chosen = { ...target, origin: 'player' as const, pick: target.pick, get label() { return target.label; }, get mapLabel() { return target.mapLabel; } };
  map.chosen = chosen;
  const { g, texts } = mockCanvas();
  map.draw(g, (x, z) => [x + 40, z + 40], true, { w: 360, h: 740 });
  expect(texts.some(t => t.text.includes('přístupnost') || t.text.includes('Potraviny'))).toBe(true);
  expect(map.covers(chosen)).toBe(true);
  const mission = { x: 11, z: 0, label: 'Rozvoz' };
  expect(map.covers(mission)).toBe(false);
  map.chosen = mission;
  const beside = mockCanvas();
  map.draw(beside.g, (x, z) => [x + 40, z + 40], true, { w: 360, h: 740 });
  expect(beside.texts.some(t => t.text.includes('přístupnost'))).toBe(false);
  expect(map.covers(mission)).toBe(false);
  expect(map.covers(chosen)).toBe(false);
});

it('po zavření a znovuotevření mapy služba pozná stejné id i u kopie cíle', async () => {
  vi.mocked(loadServices).mockResolvedValue(null);
  vi.mocked(loadGroceries).mockResolvedValue({ version: 2, snapshot: '', hours: [], shops: [[1, 10, 0, 0, 0]] });
  known.set(1, { hours: 'Mo-Su 08:00-21:00', holidayBan: false });
  const map = new MapServices();
  map.clock = () => ({ day: { y: 2026, m: 6, d: 15, wd: 1 }, seconds: 12 * 3600 });
  await map.open(() => {}, here);
  const first = map.target(10, 0, 1)!;
  const chosen = { x: first.x, z: first.z, origin: 'player' as const, pick: first.pick, walk: true as const,
    get label() { return first.label; }, get mapLabel() { return first.mapLabel; } };
  map.chosen = chosen;
  await map.open(() => {}, here);
  const again = map.target(10, 0, 1)!;
  expect(again).not.toBe(first);
  const drawn = mockCanvas();
  map.draw(drawn.g, (x, z) => [x + 40, z + 40], true, { w: 360, h: 740 });
  expect(map.covers(chosen)).toBe(true);
  expect(drawn.texts.filter(t => t.text.includes('Potraviny')).length).toBeGreaterThan(0);
  expect(drawn.texts.some(t => t.text.includes('přístupnost'))).toBe(true);
});

it('mise metr vedle služby nepíše přes její popisek', async () => {
  vi.mocked(loadServices).mockResolvedValue(null);
  vi.mocked(loadGroceries).mockResolvedValue({ version: 2, snapshot: '', hours: [], shops: [[1, 10, 0, 0, 0]] });
  known.set(1, { hours: 'Mo-Su 00:00-24:00', holidayBan: false });
  const map = new MapServices();
  map.clock = () => ({ day: { y: 2026, m: 12, d: 25, wd: 5 }, seconds: 12 * 3600 });
  await map.open(() => {}, { x: 10, z: 0 });
  const view = { w: 360, h: 740 };
  const toS = (x: number, z: number): [number, number] => [(x - 10) * 8 + 80, z * 8 + 80];
  const drawn = mockCanvas();
  map.draw(drawn.g, toS, true, view);
  const service = drawn.boxes.find(b => b.w > 20)!;
  const taken = map.boxes(drawn.g, toS, true, view);
  const [mx, my] = toS(11, 0);
  const textW = 'Rozvoz'.length * 7;
  const reserved = fitLabel(mx, my, textW, view.w, view.h, 8, 3, 20)?.box;
  const own = reserved
    ? { x0: Math.min(mx - 11, reserved.x0), y0: Math.min(my - 11, reserved.y0), x1: Math.max(mx + 11, reserved.x1), y1: Math.max(my + 11, reserved.y1) }
    : { x0: mx - 11, y0: my - 11, x1: mx + 11, y1: my + 11 };
  taken.push(own);
  const at = placeTargetLabel(mx, my, textW, view.w, view.h, 20, taken, [], own);
  expect(at).toBeTruthy();
  const overlap = !(at!.box.x1 <= service.x || at!.box.x0 >= service.x + service.w || at!.box.y1 <= service.y || at!.box.y0 >= service.y + service.h);
  expect(overlap).toBe(false);
});

it('popisek cíle u horního kraje zůstane ve výřezu 360 × 740 i s vlastní rezervací', () => {
  const view = { w: 360, h: 740 };
  const x = 120, y = 14, textW = 90, boxH = 20;
  const reserved = fitLabel(x, y, textW, view.w, view.h, 8, 3, boxH)?.box;
  const own = reserved
    ? { x0: Math.min(x - 11, reserved.x0), y0: Math.min(y - 11, reserved.y0), x1: Math.max(x + 11, reserved.x1), y1: Math.max(y + 11, reserved.y1) }
    : { x0: x - 11, y0: y - 11, x1: x + 11, y1: y + 11 };
  const at = placeTargetLabel(x, y, textW, view.w, view.h, boxH, [own], [], own)!;
  expect(at.box.x0).toBeGreaterThanOrEqual(0);
  expect(at.box.y0).toBeGreaterThanOrEqual(0);
  expect(at.box.x1).toBeLessThanOrEqual(view.w);
  expect(at.box.y1).toBeLessThanOrEqual(view.h);
});

it('po rozbalení legendy zakrytá značka popisek nedostane', async () => {
  vi.mocked(loadServices).mockResolvedValue(null);
  vi.mocked(loadGroceries).mockResolvedValue({ version: 2, snapshot: '', hours: [], shops: [[1, 10, 0, 0, 0]] });
  known.set(1, { hours: 'Mo-Su 00:00-24:00', holidayBan: false });
  const map = new MapServices();
  map.clock = () => ({ day: { y: 2026, m: 12, d: 25, wd: 5 }, seconds: 12 * 3600 });
  await map.open(() => {}, { x: 10, z: 0 });
  const view = { w: 360, h: 740 };
  const toS = (x: number, z: number): [number, number] => [x - 10 + 40, z + 40];
  const open = mockCanvas();
  map.draw(open.g, toS, true, view);
  expect(open.texts.some(t => t.text.includes('Potraviny'))).toBe(true);
  const covered = mockCanvas();
  map.draw(covered.g, toS, true, view, [{ x0: 0, y0: 0, x1: 200, y1: 200 }]);
  expect(covered.texts.filter(t => t.text.includes('Potraviny'))).toEqual([]);
});

it('služba mimo výřez nedá popisek ani zabrané místo, služba u kraje dá celý popisek uvnitř', async () => {
  vi.mocked(loadServices).mockResolvedValue(null);
  vi.mocked(loadGroceries).mockResolvedValue({ version: 2, snapshot: '', hours: [], shops: [[1, 10, 0, 0, 0]] });
  known.set(1, { hours: 'Mo-Su 00:00-24:00', holidayBan: false });
  const map = new MapServices();
  map.clock = () => ({ day: { y: 2026, m: 12, d: 25, wd: 5 }, seconds: 12 * 3600 });
  await map.open(() => {}, { x: 10, z: 0 });
  const view = { w: 360, h: 740 };
  const outside = mockCanvas();
  map.draw(outside.g, (x, z) => [x - 10 + 420, z + 40], true, view);
  expect(outside.texts.filter(t => t.text.includes('Potraviny'))).toEqual([]);
  expect(map.boxes(outside.g, (x, z) => [x - 10 + 420, z + 40], true, view)).toEqual([]);
  const edge = mockCanvas();
  map.draw(edge.g, (x, z) => [x - 10 + view.w - 30, z + 40], true, view);
  const label = edge.texts.find(t => t.text.includes('Potraviny'));
  expect(label).toBeTruthy();
  expect(label!.x).toBeGreaterThanOrEqual(0);
  expect(label!.x + label!.text.length * 7).toBeLessThanOrEqual(view.w);
  const reserved = map.boxes(edge.g, (x, z) => [x - 10 + view.w - 30, z + 40], true, view);
  expect(reserved.length).toBeGreaterThan(0);
  for (const box of reserved) {
    expect(box.x0).toBeGreaterThanOrEqual(0);
    expect(box.x1).toBeLessThanOrEqual(view.w);
  }
});
