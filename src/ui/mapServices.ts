import { loadServices, type ServiceSite } from '../data/services';
import { getLanguage, t } from '../i18n';
import { currentWalkingServices } from '../data/walkingServices';
import { groceries, loadGroceries } from '../data/groceries';
import { groceryStatus } from '../activities/groceryHours';
import { openingText } from '../activities/openingText';
import type { OpeningDay } from '../activities/openingHours';
import { iconPath } from './icons';
import type { Waypoint } from '../activities/Activities';
import { placeLabel, type LabelBox } from './mapGrid';
import type { LegendKey } from './mapLegend';

const symbols = {
  hospital: { mark: '✚', color: '#08624f', key: 'map.hospital' },
  groceries: { mark: null, color: '#76501e', key: 'map.groceries' },
  library: { mark: '▤', color: '#5d3d86', key: 'map.library' },
  fire: { mark: '♦', color: '#9e361b', key: 'map.fire' },
  police: { mark: '★', color: '#214f94', key: 'map.police' },
} as const;
type Site = { kind: keyof typeof symbols; door: readonly [number, number]; target: Waypoint; /** otevírací doba potravin */ hours?: () => string | null };
/** Skutečné dveře podle ID OSM: poloha, null = nedá se k nim dojít, undefined = okolí není načtené. */
export type ShopDoors = (ids: readonly number[]) => (readonly [number, number] | null | undefined)[];
type MapServiceKind = Exclude<ServiceSite['kind'], 'ambulance'>;

let basket: Path2D | undefined;
function serviceMark(g: CanvasRenderingContext2D, x: number, y: number, kind: keyof typeof symbols): void {
  const { mark, color } = symbols[kind];
  g.fillStyle = '#fff'; g.fillRect(x - 8, y - 8, 16, 16);
  g.fillStyle = color; g.fillRect(x - 7, y - 7, 14, 14);
  if (!mark) {
    basket ??= new Path2D(iconPath('basket'));
    g.save(); g.translate(x - 7, y - 7); g.scale(14 / 24, 14 / 24);
    g.strokeStyle = '#fff'; g.lineWidth = 2.4; g.lineCap = g.lineJoin = 'round'; g.stroke(basket);
    g.restore();
    return;
  }
  g.fillStyle = '#fff'; g.font = 'bold 12px system-ui'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(mark, x, y);
}

const siteName = ({ kind, hours }: Pick<Site, 'kind' | 'hours'>): string => {
  const name = t(symbols[kind].key), open = hours?.();
  return open ? `${name} · ${open}` : name;
};

function driveMarker(site: ServiceSite & { kind: MapServiceKind }): Site {
  const { x, z } = site.drive;
  return { kind: site.kind, door: site.door, target: { x, z, get label() { return t(symbols[site.kind].key); } } };
}

function walkMarker(kind: keyof typeof symbols, door: readonly [number, number], access: 'stepFree' | 'unverified', hours?: () => string | null): Site {
  const [x, z] = door;
  return {
    kind, door, hours,
    target: {
      x, z, keep: true, walk: true,
      // otevírací doba je u cíle důležitější, přístupnost pak zůstane jen na mapě
      get label() { return hours?.() ? siteName({ kind, hours }) : this.mapLabel!; },
      get arrival() { return t(symbols[kind].key); },
      get mapLabel() { return t('entrance.label', { name: siteName({ kind, hours }), state: t(`entrance.state.${access}`) }); },
    },
  };
}

const walking = currentWalkingServices().map(site => walkMarker(site.kind, site.entry, site.access));
const walkingMarkers = walking.filter(site => site.kind !== 'groceries');
/** ručně ověřené potraviny; tatáž prodejna z OSM je do této vzdálenosti (m) */
const verifiedShops = currentWalkingServices().filter(site => site.kind === 'groceries').map(site => ({ ...walkMarker('groceries', site.entry, site.access), access: site.access })), SAME_SHOP = 40;
/** od tohoto přiblížení se ukážou všechny potraviny, dřív jen ty nejblíž hráči */
export const GROCERY_ZOOM = 8;

export class MapServices {
  private sites: Site[] = walkingMarkers;
  private requested = false;
  /** potraviny od nejbližší k hráči; `nearest` je vidět vždy, `shown` jsou ostatní právě nakreslené */
  private shops: Site[] = verifiedShops;
  private rows: [id: number, x: number, z: number][] | null = null;
  private loadingShops = false;
  /** poloha postavy při posledním otevření mapy */
  private me = { x: 0, z: 0 };
  private shown: Site[] = [];
  shopDoors: ShopDoors = ids => ids.map(() => undefined);
  /** pražský čas simulace; bez něj mapa otevírací dobu neukáže */
  clock: (() => { day: OpeningDay; seconds: number }) | null = null;

  /** Text stejný jako u dveří; cíl v HUD se čte každý snímek, proto se počítá jednou za minutu. */
  private hoursOf(id: number): () => string | null {
    let key = '', text: string | null = null;
    return () => {
      const at = this.clock?.(), known = groceries();
      if (!at || !known) return null;
      const { y, m, d } = at.day, minute = Math.floor(at.seconds / 60), next = [getLanguage(), y, m, d, minute].join();
      if (next !== key) {
        key = next;
        text = openingText(groceryStatus(known.get(id), at.day, at.seconds), Date.UTC(y, m - 1, d) / 1000 + minute * 60);
      }
      return text;
    };
  }

  private get nearest(): Site[] { return this.shops.slice(0, 1); }

  /** Při každém otevření mapy: dveře načteného okolí mají přesnou polohu, nedosažitelné prodejny se neukazují. */
  private placeShops(): void {
    const { me } = this;
    const doors = this.shopDoors(this.rows?.map(row => row[0]) ?? []);
    const verified: Site[] = [...verifiedShops];
    const found = (this.rows ?? []).flatMap(([id, x, z], i) => {
      const door = doors[i], same = verifiedShops.findIndex(v => Math.hypot(v.door[0] - x, v.door[1] - z) < SAME_SHOP);
      if (same >= 0) verified[same] = walkMarker('groceries', verifiedShops[same].door, verifiedShops[same].access, this.hoursOf(id));
      if (door === null || same >= 0) return [];
      return [walkMarker('groceries', door ?? [x, z], 'unverified', this.hoursOf(id))];
    });
    const far = ({ door }: Site) => Math.hypot(door[0] - me.x, door[1] - me.z);
    this.shops = [...verified, ...found].sort((a, b) => far(a) - far(b));
    this.shown = [];
  }

  async open(redraw: () => void, me: { x: number; z: number }): Promise<void> {
    this.me = me;
    this.placeShops();
    await Promise.all([this.openServices(redraw), this.openShops(redraw)]);
  }

  private async openShops(redraw: () => void): Promise<void> {
    if (this.rows || this.loadingShops) return;
    this.loadingShops = true;
    try {
      this.rows = (await loadGroceries()).shops.map(([id, x, z]) => [id, x, z]);
      this.placeShops();
      redraw();
    } catch { /* další otevření načtení zopakuje */ } finally { this.loadingShops = false; }
  }

  private async openServices(redraw: () => void): Promise<void> {
    if (this.requested) return;
    this.requested = true;
    try {
      const data = await loadServices();
      this.sites = [...(data?.sites ?? [])
        .filter((site): site is ServiceSite & { kind: MapServiceKind } =>
          site.kind === 'hospital' || site.kind === 'fire' || site.kind === 'police')
        .map(driveMarker), ...walkingMarkers];
      redraw();
    } catch { this.requested = false; } // další otevření může načtení zopakovat
  }

  legend(): LegendKey[] {
    const kinds = new Set([...this.sites, ...this.nearest].map(s => s.kind));
    return (Object.keys(symbols) as (keyof typeof symbols)[]).filter(kind => kinds.has(kind))
      .map(kind => ({ label: symbols[kind].key, draw: g => serviceMark(g, 0, 0, kind) }));
  }

  draw(g: CanvasRenderingContext2D, toS: (x: number, z: number) => [number, number], labels: boolean): void {
    g.save();
    g.textBaseline = 'middle';
    for (const site of [...this.sites, ...this.nearest]) {
      const [x, y] = toS(...site.door);
      serviceMark(g, x, y, site.kind);
      if (labels) {
        const name = siteName(site);
        g.font = 'bold 11px system-ui'; g.textAlign = 'left';
        g.fillStyle = '#19212b'; g.fillRect(x + 8, y - 8, g.measureText(name).width + 7, 16);
        g.fillStyle = '#fff'; g.fillText(name, x + 11, y);
      }
    }
    g.restore();
  }

  /** Ostatní potraviny až po přiblížení a jen tam, kde nezakryjí nic z `taken`; blíž k hráči mají přednost. */
  drawShops(g: CanvasRenderingContext2D, toS: (x: number, z: number) => [number, number], zoom: number,
    visible: (x: number, y: number) => boolean, taken: LabelBox[]): void {
    this.shown = [];
    if (zoom < GROCERY_ZOOM) return;
    g.save();
    for (const site of this.shops.slice(1)) {
      const [x, y] = toS(...site.door);
      if (!visible(x, y) || !placeLabel(taken, { x0: x - 9, y0: y - 9, x1: x + 9, y1: y + 9 })) continue;
      serviceMark(g, x, y, site.kind);
      this.shown.push(site);
    }
    g.restore();
  }

  /** Místo, které zaberou značky i s názvy; názvy čtvrtí a ulic mu uhnou. */
  boxes(g: CanvasRenderingContext2D, toS: (x: number, z: number) => [number, number], labels: boolean): LabelBox[] {
    g.font = 'bold 11px system-ui';
    return [...this.sites, ...this.nearest].map(site => {
      const [x, y] = toS(...site.door);
      return { x0: x - 9, y0: y - 9, x1: x + (labels ? 15 + g.measureText(siteName(site)).width : 9), y1: y + 9 };
    });
  }

  target(x: number, z: number, radius: number) {
    let best: Site | undefined;
    for (const site of [...this.sites, ...this.nearest, ...this.shown]) {
      const d = Math.hypot(site.door[0] - x, site.door[1] - z);
      if (d <= radius) { radius = d; best = site; }
    }
    return best?.target ?? null;
  }
}
