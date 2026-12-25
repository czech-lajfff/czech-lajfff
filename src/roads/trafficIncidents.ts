// Dopravní události a uzavírky (#189): nehoda, zásah nebo práce na vozovce, které zadává mise. Drží jen polohu na
// silničním grafu a co blokují; auta se podle nich řídí v Traffic.ts, navigace v Navigation.ts. Bez three.js a DOM.
import type { RoadGraph } from './RoadGraph';

/** co mise zadává: střed a rozměry překážky ve světě (heading = směr délky, bez něj podél silnice) */
export interface IncidentSpec {
  /** kdo událost vlastní (id mise); releaseOwner uvolní všechny jeho události naráz */
  owner: string;
  x: number;
  z: number;
  heading?: number;
  length: number;
  width: number;
  /** lane = stojí v pruhu a auta ji objedou, road = silnice je neprůjezdná a auta jedou jinudy */
  blocks: 'lane' | 'road';
}

export interface Incident {
  id: number;
  owner: string;
  x: number;
  z: number;
  heading: number;
  length: number;
  width: number;
  blocks: 'lane' | 'road';
  edge: number;
  /** střed na hraně od uzlu a a příčně vpravo ve směru a → b (m) */
  s: number;
  lat: number;
  /** poloviční rozměr podél a napříč silnicí (m) */
  halfS: number;
  halfLat: number;
}

/** nejdál od osy silnice pro auta, kde událost ještě patří k silnici (m) */
const SNAP = 25;
/** pruh je blokovaný, když od středu pruhu k překážce zbývá míň než polovina vozu a rezerva (m) */
export const INCIDENT_CLEAR = 1.25;

export class TrafficIncidents {
  readonly list: Incident[] = [];
  /** zvýší se při každé změně uzavřených silnic (navigace podle ní přepočítá trasu) */
  version = 0;
  private nextId = 1;
  private readonly roads = new Set<number>();

  /** silnice uzavřené událostí s blocks: 'road' */
  get closed(): ReadonlySet<number> { return this.roads; }

  /** Zařadí událost na nejbližší silnici, po které jezdí auta. Vrací null, když poblíž žádná není. */
  add(g: RoadGraph, o: IncidentSpec): Incident | null {
    if (![o.x, o.z, o.length, o.width].every(Number.isFinite) || o.length <= 0 || o.width <= 0) return null;
    const at = g.nearest(o.x, o.z, 'car', SNAP);
    if (!at) return null;
    const p = g.pointAt(at.edge, at.s), heading = o.heading ?? p.h;
    const cos = Math.abs(Math.cos(heading - p.h)), sin = Math.abs(Math.sin(heading - p.h));
    const it: Incident = {
      id: this.nextId++, owner: o.owner, x: o.x, z: o.z, heading, length: o.length, width: o.width, blocks: o.blocks,
      edge: at.edge, s: at.s, lat: (o.z - p.z) * Math.sin(p.h) - (o.x - p.x) * Math.cos(p.h),
      halfS: (o.length * cos + o.width * sin) / 2, halfLat: (o.length * sin + o.width * cos) / 2,
    };
    this.list.push(it);
    this.sync();
    return it;
  }

  /** Neznámé nebo už odebrané id nic nedělá. */
  remove(id: number): boolean { return this.drop((i) => i.id === id); }

  releaseOwner(owner: string): boolean { return this.drop((i) => i.owner === owner); }

  clear(): boolean { return this.drop(() => true); }

  private drop(match: (i: Incident) => boolean): boolean {
    const n = this.list.length;
    for (let k = n - 1; k >= 0; k--) if (match(this.list[k])) this.list.splice(k, 1);
    if (this.list.length === n) return false;
    this.sync();
    return true;
  }

  private sync(): void {
    const next = new Set<number>();
    for (const i of this.list) if (i.blocks === 'road') next.add(i.edge);
    if (next.size === this.roads.size && [...next].every((e) => this.roads.has(e))) return;
    this.roads.clear();
    for (const e of next) this.roads.add(e);
    this.version++;
  }
}

/** leží bod v obdélníku události? (odstavený vůz zásahu je její součást, ne další překážka) */
export function insideIncident(i: Pick<Incident, 'x' | 'z' | 'heading' | 'length' | 'width'>, x: number, z: number): boolean {
  const dx = x - i.x, dz = z - i.z, sin = Math.sin(i.heading), cos = Math.cos(i.heading);
  return Math.abs(dx * sin + dz * cos) <= i.length / 2 && Math.abs(dx * cos - dz * sin) <= i.width / 2;
}

/** poloha středu překážky vpravo od osy ve směru jízdy */
const incidentLat = (i: Pick<Incident, 'lat'>, forward: boolean): number => (forward ? i.lat : -i.lat);

/** překáží událost autu, které jede `lat` m vpravo od osy? Uzavřená silnice vždy. */
export function incidentBlocks(i: Pick<Incident, 'blocks' | 'lat' | 'halfLat'>, forward: boolean, lat: number): boolean {
  return i.blocks === 'road' || Math.abs(incidentLat(i, forward) - lat) < i.halfLat + INCIDENT_CLEAR;
}

/**
 * Volné pruhy vedle události: z `latOf(pruh)` vybere souvislý rozsah pruhů, které událost neblokuje, nejblíž pruhu
 * `lane`. Vrací false, když nezbývá žádný (auto ji musí objet protisměrem nebo se otočit).
 */
export function freeLanes(i: Pick<Incident, 'blocks' | 'lat' | 'halfLat'>, forward: boolean, lanes: number, lane: number,
  latOf: (lane: number) => number, out: { lo: number; hi: number }): boolean {
  let best = Infinity;
  for (let a = 0; a < lanes; a++) {
    if (incidentBlocks(i, forward, latOf(a))) continue;
    let b = a;
    while (b + 1 < lanes && !incidentBlocks(i, forward, latOf(b + 1))) b++;
    const d = lane < a ? a - lane : lane > b ? lane - b : 0;
    if (d < best) { best = d; out.lo = a; out.hi = b; }
    a = b;
  }
  return best < Infinity;
}
