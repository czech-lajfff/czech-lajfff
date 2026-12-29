// Pivní zahrádky a zimní program (#203): mobiliář ve stávající dávce, sedící ve společné dávce lidí.
import type { GameCtx } from '../core/ctx';
import { t } from '../i18n';
import type { Seg } from '../world/Collision';
import { coloredBox, mergeColored } from '../transit/models';
import { FURN, FURN_FOOT, furnitureMeshes } from './furnitureModels';
import { footSegs, FURN_DRAW_M, fullModelRadius, type MergeSource, type MergeMesh, type StreetFurniture } from './StreetFurniture';
import { beerGardenOccupancy, beerGardenState, beerTableSeats, type BeerGardenState } from './beerGardenLogic';
import { BEER_GARDENS, beerTerraceAt } from './beerGardenPlaces';
import { seatKey, type Seat, type SeatWeather } from './seatLogic';
import type { Weather } from './Weather';
import { winterEventsOn, winterEventAt, winterGardenOccupancy, type WinterGardenLayout } from './winterGardenCalendar';
import { winterGardenModel, WINTER_KIOSK_FOOT, WINTER_TENT_FOOT } from './winterGardenModels';

const PICNIC = FURN.indexOf('picnic_table');
const STALL = [1.65, 1.03, 2.58] as const;

const STALL_MODEL = (open: boolean): MergeMesh => {
  const g: Parameters<typeof mergeColored>[0] = [];
  const [hx, hz] = STALL, wood = '#756045', roof = '#3a4440';
  coloredBox(g, hx * 2, 1.02, hz * 2, 0, 0.46, 0, wood);
  coloredBox(g, hx * 2 + 0.55, 0.12, hz * 2 + 0.58, 0, 2.52, 0, roof);
  coloredBox(g, hx * 2, 1.55, 0.10, 0, 1.69, -hz, wood);
  for (const x of [-hx + 0.055, hx - 0.055]) coloredBox(g, 0.11, 1.55, hz * 2, x, 1.69, 0, wood);
  coloredBox(g, hx * 2 + 0.08, 0.10, 0.36, 0, 1.00, hz, '#be9d68');
  if (open) {
    // Kohouty za pultem, bez značky či ceníku.
    for (const x of [-0.40, 0, 0.40]) {
      coloredBox(g, 0.06, 0.34, 0.06, x, 1.17, 0.85, '#a3a6a4');
      coloredBox(g, 0.06, 0.06, 0.16, x, 1.34, 0.91, '#a3a6a4');
    }
  } else coloredBox(g, hx * 2 - 0.22, 1.40, 0.07, 0, 1.75, hz - 0.07, '#8a806a');
  const geo = mergeColored(g);
  const pos = geo.attributes.position.array as Float32Array, nrm = geo.attributes.normal.array as Float32Array, col = geo.attributes.color.array as Float32Array;
  geo.dispose();
  return { pos, nrm, col, verts: pos.length / 3 };
};

type Layout = 'summer' | WinterGardenLayout;

const gardenPlaces = (terrain: GameCtx['terrain']) => BEER_GARDENS.map(({ id, stall, tables }) => {
  const yAt = ({ x, z }: { x: number; z: number }) => terrain.heightAt(x, z);
  const tableAt = (p: typeof stall, covered = false) => ({
    ...p, y: yAt(p), covered,
    seats: beerTableSeats(p.x, p.z, p.h).map((seat, i) => ({ seat, key: seatKey(p.x, p.z, (covered ? 310 : 300) + i) })),
  });
  const summer = tables.map((p) => tableAt(p));
  // Znovu použijeme malý výřez rozestavení z #490, které ponechává volné pěšiny.
  const winter = [...summer].sort((a, b) => Math.hypot(a.x - stall.x, a.z - stall.z) - Math.hypot(b.x - stall.x, b.z - stall.z)).slice(0, 6);
  const covered = tableAt({ x: stall.x - 0.45 * Math.sin(stall.h), z: stall.z - 0.45 * Math.cos(stall.h), h: stall.h + Math.PI / 2 }, true);
  return {
    id, state: 'season' as BeerGardenState, layout: undefined as Layout | undefined, p: 0, coveredP: 0,
    stall: { ...stall, y: yAt(stall) }, tables: summer, winter, tent: [...winter, covered],
  };
});

export class BeerGardens implements MergeSource {
  dirty = true;
  private models?: { open: MergeMesh; closed: MergeMesh };
  private readonly winterModels = new Map<WinterGardenLayout, MergeMesh>();
  private readonly places: ReturnType<typeof gardenPlaces>;
  private events: ReturnType<typeof winterEventsOn> = [];

  constructor(private ctx: GameCtx, private weather: Weather, furniture: StreetFurniture) {
    this.places = gardenPlaces(ctx.terrain);
    furniture.addSource(this);
    const refresh = () => { this.events = winterEventsOn(ctx.time.date); };
    ctx.time.onDay.push(refresh);
    refresh();
  }

  private activeTables(p: (typeof this.places)[number]) {
    return p.layout === 'summer' ? p.tables : p.layout === 'tent' ? p.tent : p.winter;
  }

  private setLayout(p: (typeof this.places)[number], layout: Layout | undefined): void {
    if (p.layout === layout) return;
    p.layout = layout;
    this.dirty = true;
    const key = `garden:beer:${p.id}`;
    if (!layout) {
      this.ctx.collision.removeTile(key);
      return;
    }
    const s = p.stall, segs: Seg[] = [];
    if (layout === 'garland') {
      // Jen dva nosné sloupky, celý prostor pod řetězem je průchozí.
      for (const x of [-1.6, 1.6]) {
        segs.push(...footSegs(s.x + x * Math.cos(s.h), s.z - x * Math.sin(s.h), s.h, 0.05, 0.05, s.y - 0.35, s.y + 2.35));
      }
    } else {
      const [hx, hz, h] = layout === 'summer' ? STALL : layout === 'tent' ? WINTER_TENT_FOOT : WINTER_KIOSK_FOOT;
      const walls = footSegs(s.x, s.z, s.h, hx, hz, s.y - 0.35, s.y + h);
      if (layout === 'tent') walls.splice(2, 1);
      segs.push(...walls);
    }
    const [hx, hz, h] = FURN_FOOT.picnic_table;
    for (const q of this.activeTables(p)) segs.push(...footSegs(q.x, q.z, q.h, hx, hz, q.y - 0.35, q.y + h));
    for (const seg of segs) seg.temporary = true;
    this.ctx.collision.addSegs(key, segs);
  }

  update(): void {
    const { date, hours } = this.ctx.time;
    const w: SeatWeather = { temp: this.weather.temp, rain: this.weather.p.rain, snow: this.weather.p.snow };
    for (const p of this.places) {
      const event = winterEventAt(this.events, p.id, hours);
      const state = beerGardenState(p.id, date, hours, w);
      this.setLayout(p, event?.layout ?? (state === 'season' ? undefined : 'summer'));
      if ((state === 'open') !== (p.state === 'open')) this.dirty = true;
      p.state = state;
      p.p = event ? winterGardenOccupancy(w, false) : state === 'open' ? beerGardenOccupancy(p.id, date, hours, w) : 0;
      p.coveredP = p.layout === 'tent' ? winterGardenOccupancy(w, true) : 0;
      const pl = this.ctx.player.pos, at = p.stall;
      const dist = Math.hypot(pl.x - at.x, pl.z - at.z);
      if (state === 'season' || dist > 3.8 || Math.abs(pl.y - at.y) > 2 || !this.ctx.canTravel) continue;
      const name = t(p.id === 'letna' ? 'beer.letna' : 'beer.riegrovy');
      const info = t(`beer.${state}`, { name });
      this.ctx.offerInteraction({
        key: 'KeyE', dist, label: t('beer.sign', { name }),
        action: () => this.ctx.hud.notify(info),
      });
    }
  }

  collect(cx: number, cz: number, margin: number, add: (m: MergeMesh, x: number, y: number, z: number, h: number) => void): void {
    const r = FURN_DRAW_M + margin;
    for (const p of this.places) {
      if (!p.layout) continue;
      for (const table of this.activeTables(p)) {
        const d = Math.hypot(table.x - cx, table.z - cz);
        if (d <= r) add(furnitureMeshes(d < fullModelRadius('picnic_table') ? 0 : 1)[PICNIC], table.x, table.y, table.z, table.h);
      }
      const s = p.stall;
      if (Math.hypot(s.x - cx, s.z - cz) <= r) {
        let model: MergeMesh;
        if (p.layout === 'summer') {
          this.models ??= { open: STALL_MODEL(true), closed: STALL_MODEL(false) };
          model = p.state === 'open' ? this.models.open : this.models.closed;
        } else {
          model = this.winterModels.get(p.layout) ?? winterGardenModel(p.layout);
          this.winterModels.set(p.layout, model);
        }
        add(model, s.x, s.y, s.z, s.h);
      }
    }
  }

  /** Pravděpodobnost u původních stolků téže zahrádky (undefined = běžná kavárna). */
  terraceOccupancy(x: number, z: number): number | undefined {
    const id = beerTerraceAt(x, z);
    return id ? this.places.find((p) => p.id === id)?.p : undefined;
  }

  forEachSeat(x: number, z: number, r: number, cb: (seat: Seat, key: number, y: number, p: number) => void): void {
    for (const garden of this.places) {
      if (!garden.layout || (!garden.p && !garden.coveredP) || Math.hypot(x - garden.stall.x, z - garden.stall.z) > r + 42) continue;
      for (const table of this.activeTables(garden)) {
        const p = table.covered ? garden.coveredP : garden.p;
        if (!p || Math.hypot(x - table.x, z - table.z) > r + 1) continue;
        for (const { seat, key } of table.seats) cb(seat, key, table.y, p);
      }
    }
  }
}
