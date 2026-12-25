// Výběr tísňových služeb z OSM a projekt na sjízdnou síť (tools/lib/services.mjs).
import { describe, expect, it } from 'vitest';
// @ts-expect-error — sdílený JS modul pipeline
import { buildServices } from '../../tools/lib/services.mjs';
import { toLocal } from '../../src/geo/proj';

type Tags = Record<string, string>;
type NodeEl = { type: 'node'; id: number; lat: number; lon: number; tags: Tags };
type WayEl = { type: 'way'; id: number; nodes?: number[]; geometry?: { lat: number; lon: number }[]; tags?: Tags };
type RelEl = { type: 'relation'; id: number; members: { type: string; ref: number; role?: string }[]; tags: Tags };
type Element = NodeEl | WayEl | RelEl;
type Site = {
  id: string; kind: string; door: [number, number]; doorSource: string;
  drive: { edge: number; s: number; x: number; z: number };
};
type Hit = { edge: number; s: number; x: number; z: number } | null;

const node = (id: number, lat: number, lon: number, tags: Tags): NodeEl => ({ type: 'node', id, lat, lon, tags });

const fakeGraph = (hit: (x: number, z: number, mode: string, max: number) => Hit =
  () => ({ edge: 7, s: 12.5, x: 1, z: 2 })) => {
  const calls: { x: number; z: number; mode: string; max: number }[] = [];
  return {
    calls,
    nearest(x: number, z: number, mode: string, max: number): Hit {
      calls.push({ x, z, mode, max });
      return hit(x, z, mode, max);
    },
  };
};

const run = (elements: Element[], fixes: Record<string, Record<string, unknown>>, graph: unknown, warn = (_m: string) => {}) =>
  buildServices({ elements }, fixes, graph, warn) as { version: number; sites: Site[] };

describe('services: malá data bez sítě', () => {
  it('rozpozná čtyři druhy služeb podle tagů a normalizovaného provozovatele', () => {
    const raw: Element[] = [
      node(1, 50.0870, 14.4150, { amenity: 'hospital', emergency: 'yes', entrance: 'yes' }),
      node(2, 50.0871, 14.4151, { healthcare: 'hospital', emergency: 'yes', entrance: 'main' }),
      node(3, 50.0872, 14.4152, { amenity: 'police', entrance: 'main' }),
      node(4, 50.0873, 14.4153, { emergency: 'ambulance_station', operator: 'Zdravotnická záchranná služba hl. m. Prahy', entrance: 'ambulance' }),
      node(5, 50.0874, 14.4154, { amenity: 'fire_station', operator: 'Hasičský záchranný sbor hlavního města Prahy', entrance: 'yes' }),
      node(6, 50.0875, 14.4155, { amenity: 'fire_station', operator: 'Soukromá společnost', entrance: 'yes' }),
      node(7, 50.0876, 14.4156, { amenity: 'hospital', emergency: 'no', entrance: 'yes' }),
      node(8, 50.0877, 14.4157, { emergency: 'emergency_ward_entrance' }),
    ];
    const graph = fakeGraph();
    const out = run(raw, {}, graph);
    expect(out.version).toBe(1);
    expect(out.sites.map((s) => [s.id, s.kind])).toEqual([
      ['node/1', 'hospital'],
      ['node/2', 'hospital'],
      ['node/3', 'police'],
      ['node/4', 'ambulance'],
      ['node/5', 'fire'],
      ['node/8', 'hospital'],
    ]);
    for (const site of out.sites) {
      expect(site.doorSource).toBe('osm');
      expect(site.drive).toEqual({ edge: 7, s: 12.5, x: 1, z: 2 });
    }
    expect(graph.calls).toHaveLength(6);
    for (const call of graph.calls) {
      expect(call.mode).toBe('car');
      expect(call.max).toBe(300);
    }
  });

  it('u nemocnice upřednostní urgentní vchod a členy inner ignoruje', () => {
    const raw: Element[] = [
      {
        type: 'relation', id: 10, tags: { amenity: 'hospital', emergency: 'yes' },
        members: [
          { type: 'way', ref: 11, role: 'outer' },
          { type: 'way', ref: 15, role: 'inner' },
          { type: 'node', ref: 14, role: '' },
        ],
      },
      { type: 'way', id: 11, nodes: [12, 13, 14] },
      { type: 'way', id: 15, nodes: [16] },
      node(12, 50.0870, 14.4150, { entrance: 'yes' }),
      node(13, 50.0871, 14.4151, { emergency: 'emergency_ward_entrance' }),
      node(14, 50.0872, 14.4152, { entrance: 'main' }),
      node(16, 50.0873, 14.4153, { entrance: 'main' }),
    ];
    const out = run(raw, {}, fakeGraph());
    expect(out.sites).toHaveLength(1);
    expect(out.sites[0]).toMatchObject({ id: 'relation/10', kind: 'hospital', doorSource: 'osm' });
    const [x, z] = toLocal(50.0871, 14.4151);
    expect(out.sites[0].door[0]).toBeCloseTo(x, 5);
    expect(out.sites[0].door[1]).toBeCloseTo(z, 5);
  });

  it('služebna v budově najde dveře domu, které polynom obsahu obsahuje', () => {
    const square = [
      { lat: 50.0874, lon: 14.4212 }, { lat: 50.0874, lon: 14.4214 },
      { lat: 50.0876, lon: 14.4214 }, { lat: 50.0876, lon: 14.4212 },
      { lat: 50.0874, lon: 14.4212 },
    ];
    const raw: Element[] = [
      { type: 'way', id: 20, tags: { building: 'yes' }, nodes: [21], geometry: square },
      node(21, 50.0875, 14.4225, { entrance: 'main' }),
      node(30, 50.0875, 14.4213, { amenity: 'police' }),
    ];
    const out = run(raw, {}, fakeGraph());
    expect(out.sites).toHaveLength(1);
    expect(out.sites[0]).toMatchObject({ id: 'node/30', kind: 'police', doorSource: 'osm' });
    const [x, z] = toLocal(50.0875, 14.4225);
    expect(out.sites[0].door[0]).toBeCloseTo(x, 5);
    expect(out.sites[0].door[1]).toBeCloseTo(z, 5);
  });

  it('opravy umí vynutit druh, vchod, vjezd, přeskočit prvek a přidat ruční služebnu', () => {
    const raw: Element[] = [
      node(40, 50.0870, 14.4150, { amenity: 'police', entrance: 'yes' }),
      node(41, 50.0871, 14.4151, { amenity: 'fire_station', operator: 'HZS Praha', entrance: 'yes' }),
      node(42, 50.0872, 14.4152, { amenity: 'police' }),
      node(43, 50.0873, 14.4153, { amenity: 'police', entrance: 'yes' }),
      node(44, 50.0874, 14.4154, { amenity: 'police' }),
      node(45, 50.0875, 14.4155, { amenity: 'police', entrance: 'main' }),
    ];
    const fixes: Record<string, Record<string, unknown>> = {
      'node/41': { skip: true },
      'node/42': { door: [50.0872, 14.4152], estimated: true },
      'node/43': { road: [50.0874, 14.4152] },
      'node/45': { kind: 'hospital' },
      'node/99': { door: [50.0870, 14.4150] },
      'manual/1': { kind: 'police', door: [50.0870, 14.4150] },
    };
    const graph = fakeGraph();
    const warnings: string[] = [];
    const out = run(raw, fixes, graph, (m) => { warnings.push(m); });
    expect(out.sites.map((s) => [s.id, s.kind, s.doorSource])).toEqual([
      ['manual/1', 'police', 'manual'],
      ['node/40', 'police', 'osm'],
      ['node/42', 'police', 'estimate'],
      ['node/43', 'police', 'osm'],
      ['node/45', 'hospital', 'osm'],
    ]);
    expect(warnings).toEqual([
      'node/44: chybí doložený vstup; doplňte opravu.',
      'node/99: oprava bez prvku ve snímku.',
    ]);
    const roadCall = graph.calls.find((c) => {
      const [x, z] = toLocal(50.0874, 14.4152);
      return Math.abs(c.x - x) < 1e-6 && Math.abs(c.z - z) < 1e-6;
    });
    expect(roadCall).toBeDefined();
  });

  it('ohlásí chybějící síť, chrání výřez a odmítne poškozenou odpověď Overpassu', () => {
    const raw: Element[] = [node(50, 50.0870, 14.4150, { amenity: 'police', entrance: 'yes' })];
    const warnings: string[] = [];
    const out = run(raw, {}, fakeGraph(() => null), (m) => { warnings.push(m); });
    expect(out.sites).toEqual([]);
    expect(warnings).toEqual(['node/50: bez silničního napojení do 300 m.']);

    expect(() => run([node(51, 50.0, 14.4, { amenity: 'police', entrance: 'yes' })], {}, fakeGraph()))
      .toThrow('Bod mimo herní výřez: node/51');
    expect(() => run(
      [node(52, 50.087, 14.415, { amenity: 'police' })],
      { 'node/52': { door: [50.087] } }, fakeGraph(),
    )).toThrow('Bod mimo herní výřez: node/52');
    expect(() => run([node(53, 50.087, 14.415, { amenity: 'police' })], { 'node/53': { door: [NaN, 14.415] } }, fakeGraph()))
      .toThrow('Bod mimo herní výřez: node/53');
    expect(() => buildServices({ remark: 'timeout' }, {}, fakeGraph(), () => {}))
      .toThrow('Overpass: timeout');
    expect(() => buildServices({}, {}, fakeGraph(), () => {}))
      .toThrow('Overpass: chybí seznam prvků');
  });

  it('urgentní vchod nemocnice jako samostatné POI nezdvojí a pořadí prvků výsledek nezmění', () => {
    const raw: Element[] = [
      {
        type: 'relation', id: 60, tags: { amenity: 'hospital', emergency: 'yes' },
        members: [{ type: 'way', ref: 61, role: 'outer' }],
      },
      { type: 'way', id: 61, nodes: [62] },
      node(62, 50.0871, 14.4150, { emergency: 'emergency_ward_entrance' }),
      node(63, 50.0871, 14.4150, { emergency: 'emergency_ward_entrance' }),
    ];
    const out = run(raw, {}, fakeGraph());
    expect(out.sites.map((s) => s.id)).toEqual(['relation/60']);
    expect(run([...raw].reverse(), {}, fakeGraph())).toEqual(out);
  });
});
