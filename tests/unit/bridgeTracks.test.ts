import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeBase, unpackWorldSync } from '../../src/data/worldCodec.mjs';
import type { RailRec } from '../../src/data/types';
import { Polyline } from '../../src/core/util';
import { bareBridgeTracks, type RailChord } from '../../src/transit/bridgeTracks';
import { trainTrack } from '../../src/transit/railPaths';
import { mergeTransitData } from '../../src/transit/transitData';
import { negrelliDeck, negrelliRails } from '../../src/world/negrelliViaduct';
import { rokytkaRails } from '../../src/world/rokytkaViaduct';

/** Díly po 6 m podél osy x, jak je vydává `Transit.railGeometry`. */
const chords = (from: number, to: number, y = 0): RailChord[] => Array.from({ length: (to - from) / 6 }, (_, i) => ({ ax: from + 6 * i, ay: y, az: 0, bx: from + 6 * i + 6, by: y, bz: 0 }));
const rail = (id: number, p: number[], extra: Partial<RailRec> = {}): RailRec => ({ id, p: Float32Array.from(p), t: 'rail', bridge: 1, ...extra }) as RailRec;

describe('mostní koleje bez linky', () => {
  it('naváže přesně na konec nakresleného dílu, bez mezery a překryvu', () => {
    const [half, ...rest] = bareBridgeTracks([rail(1, [-0.1, 0, 100, 0]), rail(2, [0, 0, 60, 0])], chords(0, 60));
    expect(rest).toEqual([]);
    expect(half.drawn).toHaveLength(1);
    expect(half.drawn[0][0]).toBeCloseTo(60.1, 4);
    expect(half.drawn[0][1]).toBeCloseTo(100.1, 4);
  });

  it('nekryje nenakreslený díl, jinou výškovou vrstvu, souběžnou ani křížící kolej', () => {
    const track = rail(4, [0, 0, 48, 0]), whole = [[0, 48]];
    // díl 24–48 linka nevydala (tunel, sdílený vzorek)
    expect(bareBridgeTracks([track], chords(0, 24))[0].drawn).toEqual([[24, 48]]);
    // kolej v tunelu pod mostem
    expect(bareBridgeTracks([track], chords(0, 48, -8), () => 5)[0].drawn).toEqual(whole);
    expect(bareBridgeTracks([track], chords(0, 48, 5.2), () => 5)).toEqual([]);
    expect(bareBridgeTracks([track], [{ ax: 0, ay: 0, az: 4, bx: 48, by: 0, bz: 4 }])[0].drawn).toEqual(whole);
    expect(bareBridgeTracks([track], [{ ax: 24, ay: 0, az: -3, bx: 24, by: 0, bz: 3 }])[0].drawn).toEqual(whole);
    // šikmé křížení: 6m díl pod 10° projde osou a asi 5,5 m z něj je do půl metru
    for (const angle of [1.5, 2, 4, 10]) {
      const dx = 3 * Math.cos(angle * Math.PI / 180), dz = 3 * Math.sin(angle * Math.PI / 180);
      expect(bareBridgeTracks([track], [{ ax: 24 - dx, ay: 0, az: -dz, bx: 24 + dx, by: 0, bz: dz }])[0].drawn, `${angle}°`).toEqual(whole);
    }
  });

  it('souběžný zápis téže koleje s odchylkou pár centimetrů kryje', () => {
    const noisy = chords(0, 48).map((c, i) => ({ ...c, az: i % 2 ? 0.04 : -0.04, bz: i % 2 ? -0.04 : 0.04 }));
    expect(bareBridgeTracks([rail(5, [0, 0, 48, 0])], noisy)).toEqual([]);
  });

  it('vynechá tramvaje, tunely a pozemní koleje', () => {
    expect(bareBridgeTracks([rail(1, [0, 0, 48, 0], { t: 'tram' }), rail(2, [0, 0, 48, 0], { tunnel: 1 }), rail(3, [0, 0, 48, 0], { bridge: undefined })], [])).toEqual([]);
  });

  it('v datech pokryje Negrelliho viadukt a Rokytku nechá linkám', () => {
    const json = (f: string) => JSON.parse(readFileSync('public/data/' + f, 'utf8'));
    const transit = mergeTransitData(json('transit.json'), json('transit-osm.json'));
    const lines = transit.routes.filter((r) => r.mode === 'rail').flatMap((r) => r.variants.map((v) => new Polyline(Array.from(trainTrack(r, v).p))));
    const rails = decodeBase(unpackWorldSync(readFileSync('public/data/world/base.bin'))).bridgeRails;
    const drawn = lines.flatMap((line) => Array.from({ length: Math.floor(line.length / 6) }, (_, i) => {
      const [ax, az] = line.sample(6 * i), [bx, bz] = line.sample(6 * i + 6);
      return { ax, ay: 0, az, bx, by: 0, bz };
    }));
    const bare = bareBridgeTracks(rails, drawn);
    const length = (ids: Set<number>) => bare.filter((b) => ids.has(b.id)).reduce((sum, b) => sum + b.drawn.reduce((n, [a, c]) => n + c - a, 0), 0);
    // Negrelliho viadukt kreslí dlaždice.
    expect(length(negrelliRails)).toBe(0);
    // Jen odbočení cesty 12216087: od místa, kde se od koleje linky vzdálí o půl metru.
    expect(length(rokytkaRails)).toBeLessThan(30);
  });

  it('na severním konci Negrelliho viaduktu vedou právě dvě koleje', () => {
    const rails = decodeBase(unpackWorldSync(readFileSync('public/data/world/base.bin'))).bridgeRails;
    const bare = negrelliDeck(rails, { heightAt: () => 0, waterLevelAsl: 185.1 }).lines.map(({ p }) => ({ track: new Polyline(p) }));
    // řez napříč po metru od konce desky (z = −1261) k Křižíkově
    for (let z = -1260; z <= -1218; z++) {
      const across = bare.flatMap(({ track }) => {
        for (let s = 0.5; s <= track.length; s += 0.5) {
          const [ax, az] = track.sample(s - 0.5), [bx, bz] = track.sample(s);
          if (az !== bz && (az - z) * (bz - z) <= 0) return [ax + (bx - ax) * (z - az) / (bz - az)];
        }
        return [];
      });
      expect(across, `z ${z}`).toHaveLength(2);
      expect(Math.abs(across[0] - across[1]), `z ${z}`).toBeGreaterThan(3);
    }
  });
});
