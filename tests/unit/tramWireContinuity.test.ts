import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Polyline } from '../../src/core/util';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import { curveTracks } from '../../src/roads/trackCurve';
import { offsetPolyline } from '../../src/transit/trackGeom';
import { TramWireContinuity, WIRE_LIMITS } from '../../src/transit/tramWireContinuity';
import { CONTACT_HEIGHT } from '../../src/transit/tramWireHeight';
import { stefanikAxis } from '../../src/world/stefanikProfile';

/** dlaždice s uhlazenými osami tramvají jako ve hře */
const curvedTile = (bytes: Parameters<typeof decodeTile>[0]) => { const t = decodeTile(bytes); t.rails = curveTracks(t.rails); return t; };

function wire(x: number, z: number, bx: number, bz: number, y = 0) {
  return { a: [x, y + CONTACT_HEIGHT, z], b: [bx, y + CONTACT_HEIGHT, bz] } as const;
}

function parallel() {
  const selector = new TramWireContinuity();
  const track = new Polyline([1, 0, 1, 10]);
  const left = wire(0, 0, 0, 10), right = wire(2, 10, 2, 0);
  selector.rebuild([[left, right]]);
  function at(part: object, x: number, s = 5, time = 0, route = track, h = 0) {
    return selector.align(part, route, s, time, { x, y: 0, z: s }, h);
  }
  return { selector, track, left, right, at };
}

describe('Návaznost drátu na jednotlivé články', () => {
  it('dva spoje i druhý článek drží vlastní stranu při kolísání kolem osy a obnově buněk', () => {
    const { selector, left, right, at } = parallel();
    const a = {}, b = {}, rear = {};
    expect(at(a, 0.9)).toBe(left);
    expect(at(b, 1.1)).toBe(right);
    expect(at(rear, 1.1, 3)).toBe(right);
    selector.rebuild([[right], [right, left]]);
    expect(at(b, 0.9, 5.5)).toBe(right);
    expect(at(rear, 0.9, 3.5)).toBe(right);
    expect(at(a, 1.1, 5.5)).toBe(left);
  });

  it('po návratu dlaždice nezamění starou stopu za aktuální ani při stejných objektech', () => {
    const { selector, left, right, at } = parallel();
    const a = {}, b = {};
    expect(at(a, 0.9)).toBe(left);
    expect(at(b, 0.9)).toBe(left);
    selector.rebuild([]);
    expect(at(a, 1.1)).toBeNull();
    selector.rebuild([[left, right]]);
    expect(at(a, 1.1)).toBe(right);
    expect(at(b, 1.1)).toBe(right);
  });

  it('přepočítá začátek po skoku času, staničení, polohy, změně trasy nebo obratu', () => {
    const { at, left, right, track } = parallel();
    for (const [s, time, route, h] of [
      [5, 2, track, 0], [5, -1, track, 0], [9, 0, track, 0], [4, 0, track, 0],
      [5, 0, new Polyline(track.pts), 0], [5, 0, track, Math.PI],
    ] as const) {
      const part = {};
      expect(at(part, 0.9)).toBe(left);
      expect(at(part, 1.1, s, time, route, h)).toBe(right);
    }
    const a = {};
    expect(at(a, -0.8)).toBe(left);
    expect(at(a, 2.3)).toBe(right);
  });

  it('nepřipojí kolmý, nulový, vzdálený ani horní drát a nemění vstup bez kontaktu', () => {
    const selector = new TramWireContinuity();
    const p = { x: 0, y: 0, z: 1 };
    const track = new Polyline([0, 0, 0, 10]);
    selector.rebuild([[wire(-2, 1, 2, 1), wire(0, 1, 0, 1), wire(3, 0, 3, 10), wire(0, 0, 0, 10, 1.5)]]);
    expect(selector.align({}, track, 1, 1, p, 0)).toBeNull();
    expect(p).toEqual({ x: 0, y: 0, z: 1 });
  });

  it('za koncem nepokračuje po jiné koleji ani po navazujícím půdorysu v jiné výšce', () => {
    const selector = new TramWireContinuity();
    const part = {};
    const track = new Polyline([0, 0, 0, 10]);
    const start = wire(0, 0, 0, 5);
    selector.rebuild([[start]]);
    expect(selector.align(part, track, 4.9, 1, { x: 0, y: 0, z: 4.9 }, 0)).toBe(start);
    selector.rebuild([[start, wire(0, 5, 0, 10, 1), wire(1, 0, 1, 10)]]);
    expect(selector.align(part, track, 5, 1.05, { x: 0, y: 0, z: 5 }, 0)).toBe(start);
    expect(selector.align(part, track, 5.2, 1.1, { x: 0, y: 0, z: 5.2 }, 0)).toBeNull();
  });

  it('na vnitřním křížení nepřeskočí; přejede i krátký díl a obrácený spoj ve švu', () => {
    const selector = new TramWireContinuity();
    const track = new Polyline([0, 0, 0, 10]);
    const start = wire(0, 0, 0, 5), last = wire(0, 10, 0, 5.1);
    const part = {};
    selector.rebuild([[start, wire(0, 5, 0, 5.1)], [last, wire(-1, 0, 1, 10)]]);
    expect(selector.align(part, track, 4.9, 1, { x: 0, y: 0, z: 4.9 }, 0)).toBe(start);
    const p = { x: 0.1, y: 0, z: 5.4 };
    expect(selector.align(part, track, 5.4, 1.05, p, 0)).toBe(last);
    expect(p.x).toBe(0);
  });
});

describe('Meze práce nad trolejí', () => {
  // Počítat skutečné dotazy na osu i nezávisle na diagnostice výběru.
  function fixture() {
    const selector = new TramWireContinuity(), part = {};
    let calls = 0;
    const track = {
      length: 200,
      sample(s: number): [number, number, number] {
        if (++calls > WIRE_LIMITS.work) throw Error('Překročena mez vzorků');
        return [0, s, 0];
      },
    };
    function at(z: number, x = 0.1) {
      calls = 0;
      const p = { x, y: 0, z };
      const hit = selector.align(part, track, z, 0, p, 0);
      if (!hit) expect(p).toEqual({ x, y: 0, z });
      expect(selector.work.samples).toBe(calls);
      expect(selector.work.used).toBeLessThanOrEqual(WIRE_LIMITS.work);
      if (selector.work.exhausted) {
        expect(hit).toBeNull();
        expect(selector.work.used).toBe(WIRE_LIMITS.work);
      }
      return hit;
    }
    return { selector, at };
  }

  it('nepřijme dílčího vítěze ani při opakovaném hledání mezi souběžnými dráty', () => {
    const { selector, at } = fixture();
    const lines = Array.from({ length: WIRE_LIMITS.wires }, (_, i) => wire(i / 1000, 0, i / 1000, 10));
    expect(selector.rebuild([lines])).toBe(true);
    for (let i = 0; i < 3; i++) {
      expect(at(5)).toBeNull();
      expect(selector.work.exhausted).toBe(true);
      expect(selector.work.acquire).toBe(true);
    }
    selector.rebuild([[lines[0]]]);
    expect(at(5)).toBe(lines[0]);
    expect(selector.work.exhausted).toBe(false);
  });

  it('omezí i nepatrný cyklus, smyčku ve stejném klíči a větvení se společnými konci', () => {
    const { selector, at } = fixture();
    const ring = Array.from({ length: 8 }, (_, i) => {
      const a = i * Math.PI / 4, b = a + Math.PI / 4;
      return wire(Math.cos(a) / 10000, 5 + Math.sin(a) / 10000, Math.cos(b) / 10000, 5 + Math.sin(b) / 10000);
    });
    const layers = Array.from({ length: 40 }, (_, i) =>
      Array.from({ length: 4 }, () => wire(0, 5 + i, 0, 6 + i))).flat();
    for (const lines of [ring, [wire(0, 5, 0, 5 + 1e-10)], layers]) {
      expect(selector.rebuild([[wire(0, 5, 0, 5), ...lines]])).toBe(true);
      expect(at(5)).toBeNull();
      expect(selector.work.exhausted).toBe(true);
      expect(selector.work.samples).toBeGreaterThan(1);
    }
  });

  it('po ztrátě kontaktu i na výhybce sdílí jeden rozpočet přes všechny větve', () => {
    const { selector, at } = fixture();
    const start = wire(0, 0, 0, 5);
    selector.rebuild([[start]]);
    expect(at(4.9)).toBe(start);
    const dense = Array.from({ length: 500 }, () => [wire(0, 5, 0, 6), wire(0, 6, 0, 7)]).flat();
    expect(selector.rebuild([[start, ...dense]])).toBe(true);
    expect(at(5.1)).toBeNull();
    expect(selector.work.acquire).toBe(false);
    expect(selector.work.exhausted).toBe(true);
    expect(at(5.1)).toBeNull();
    expect(selector.work.acquire).toBe(true);
    expect(selector.work.exhausted).toBe(true);
    selector.rebuild([[start, dense[0]]]);
    expect(at(5.1)).toBe(dense[0]);
  });

  it('zastaví dlouhý postup i bez volání cost a poté hledá od začátku', () => {
    const { selector, at } = fixture();
    const start = wire(0, 0, 0, 5);
    selector.rebuild([[start]]);
    expect(at(4.9)).toBe(start);
    const chain = Array.from({ length: 1000 }, (_, i) => wire(0, 5 + i / 1000, 0, 5 + (i + 1) / 1000));
    selector.rebuild([[start, ...chain]]);
    expect(at(5.95)).toBeNull();
    expect(selector.work).toMatchObject({ exhausted: true, acquire: false, samples: 0 });
    expect(selector.work.hops).toBeGreaterThan(1);
    selector.rebuild([[start, wire(0, 5, 0, 6)]]);
    expect(at(5.95)).not.toBeNull();
    expect(selector.work.acquire).toBe(true);
  });

  it('nezacyklí postup, ani když oba konce spadnou po zaokrouhlení do téhož uzlu', () => {
    const selector = new TramWireContinuity(), part = {};
    const tiny = wire(0, 0, 0, 1e-10);
    const track = new Polyline([0, 0, 0, 1e-10]);
    selector.rebuild([[tiny]]);
    expect(selector.align(part, track, 0, 0, { x: 0, y: 0, z: 0 }, 0)).toBe(tiny);
    const p = { x: 0.1, y: 0, z: 0.01 };
    expect(selector.align(part, track, track.length, 0.05, p, 0)).toBeNull();
    expect(p).toEqual({ x: 0.1, y: 0, z: 0.01 });
    expect(selector.work).toMatchObject({ exhausted: true, used: WIRE_LIMITS.work, acquire: false, samples: 0 });
  });

  it('přestavba počítá i prázdné buňky, opakování a nulové hrany; nevrátí starou síť', () => {
    const { selector, at, left, right } = parallel();
    const part = {};
    expect(at(part, 0.9)).toBe(left);
    const same = Array(WIRE_LIMITS.inputs - 1).fill(left);
    expect(selector.rebuild([same])).toBe(true);
    expect(selector.inputs).toBe(WIRE_LIMITS.inputs);
    expect(selector.rebuild([same, []])).toBe(false);
    selector.rebuild([[left, right]]);
    expect(at(part, 1.1)).toBe(right);
    function* empty() {
      for (let i = 0; i <= WIRE_LIMITS.inputs; i++) yield [];
      throw Error('Čtení za mezí');
    }
    expect(selector.rebuild(empty())).toBe(false);
    expect(selector.rebuild([[left, ...Array(WIRE_LIMITS.inputs).fill(wire(1, 0, 1, 0))]])).toBe(false);
    expect(at(part, 1)).toBeNull();
    expect(selector.rebuild([[left, ...Array.from({ length: WIRE_LIMITS.wires }, () => wire(0, 1, 0, 2))]])).toBe(false);
    expect(at(part, 1)).toBeNull();
  });
});

// Půdorysná regrese bez závislosti na #624: skutečné osy z dlaždic, společné y.
// Výšky, členění drátů a skutečné smýkadlo měří až sonda v prohlížeči.
const tiles = ['0_-2', '1_-2', '0_-1'];
const cells = tiles.map(tile => {
  const { rails } = curvedTile(readFileSync('public/data/world/t_' + tile + '.bin'));
  return rails.flatMap(({ id, p, t, tunnel }) => {
    const segments = [];
    if (t === 'tram' && !tunnel) for (let i = 2; i < p.length; i += 2) {
      segments.push({ ...wire(p[i - 2], p[i - 1], p[i], p[i + 1]), id, tile });
    }
    return segments;
  });
});
const transit = JSON.parse(readFileSync('public/data/transit.json', 'utf8'));

describe('Štefánikův most – směry, výhybky a švy na původních osách', () => {
  it.each([
    ['17', 0, [416050990, 416051011, 416050996]],
    ['17', 1, [9578182, 1019203425, 30079447, 1377439268, 32548470]],
    ['6', 0, [9578182, 1019203426, 22897820, 1377439266, 905486593, 475364626, 416051000, 905486575, 475601684]],
    ['6', 1, [905525699, 416051005, 475364624, 416050984, 416050996]],
    ['15', 0, [416050990, 416051016, 475364627, 416051000, 905486575, 475601684]],
    ['15', 1, [905525699, 416051005, 475364625, 22897819, 32548470]],
  ] as const)('linka %s, směr %i', (line, dir, expected) => {
    const route = transit.routes.find((r: { mode: string; short: string }) => r.mode === 'tram' && r.short === line);
    const { shape } = route.variants.find((v: { dir: number }) => v.dir === dir);
    const track = new Polyline(offsetPolyline(shape, 1.6));
    const straight = line === '17';
    const mid = track.project(...stefanikAxis.point(straight ? 274 : 143, 0)).s;
    const half = straight ? 165 : 300;
    const selector = new TramWireContinuity();
    selector.rebuild(cells);
    const part = {}, ids: number[] = [], visited = new Set<string>();
    let prev, max = 0;
    for (let s = mid - half; s <= mid + half; s += 0.55) {
      const [x, z] = track.sample(s);
      const [fx, fz] = track.sample(s + 7), [bx, bz] = track.sample(s - 7);
      const p = { x, y: 0, z };
      const hit = selector.align(part, track, s, s / 11, p, Math.atan2(fx - bx, fz - bz));
      if (selector.work.exhausted) throw Error('Došel rozpočet v ' + [x, z]);
      if (!hit) throw Error('Chybí drát v ' + [x, z]);
      const segment = hit as typeof cells[number][number];
      if (ids.at(-1) !== segment.id) ids.push(segment.id);
      visited.add(segment.tile);
      if (prev) max = Math.max(max, Math.hypot(p.x - prev.x, p.z - prev.z));
      prev = p;
    }
    expect(ids).toEqual(expected);
    expect(visited.has('0_-1')).toBe(!straight);
    expect(visited.has('1_-2')).toBe(line !== '15');
    expect(max).toBeLessThanOrEqual(1);
  });
});
