import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { decodeRoads, EDGE } from '../../src/data/roadCodec.mjs';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { bicycleDirections } from '../../tools/lib/bicycle-directions.mjs';

const F = EDGE.BIKE_F, B = EDGE.BIKE_B;

describe('směry pro jízdní kola v OSM', () => {
  it('respektuje výslovný směr nezávisle na směru pro auta i starším označení pruhu', () => {
    expect(bicycleDirections({ 'oneway:bicycle': 'yes' }, 0)).toBe(F);
    expect(bicycleDirections({ 'oneway:bicycle': '-1' }, 1)).toBe(B);
    expect(bicycleDirections({ 'oneway:bicycle': 'no' }, -1)).toBe(F | B);
    expect(bicycleDirections({ 'oneway:bicycle': 'yes', cycleway: 'opposite_lane' }, 1)).toBe(F);
  });

  it('při chybějícím směru pro kola použije běžný směr a starší protisměrný pruh', () => {
    expect(bicycleDirections({}, -1)).toBe(B);
    expect(bicycleDirections({}, 0)).toBe(F | B);
    expect(bicycleDirections({ 'cycleway:left': 'opposite_track' }, 1)).toBe(F | B);
    expect(bicycleDirections({ 'oneway:bicycle': 'no_planned' }, 1)).toBe(F);
  });

  it('offline převod je deterministický a navigace odmítne zakázaný směr i navrhovanou spojku', () => {
    const root = mkdtempSync(join(tmpdir(), 'pl-bicycle-directions-'));
    try {
      const build = (out: string) => {
        execFileSync(process.execPath, [
          'tools/build-roads.mjs', '--osm=tests/fixtures/pipeline/bicycle-directions.json', `--out=${out}`,
        ]);
        return readFileSync(join(out, 'roads.bin'));
      };
      const bytes = build(join(root, 'first'));
      expect(build(join(root, 'second')).equals(bytes)).toBe(true);
      const data = decodeRoads(bytes);
      const graph = new RoadGraph(data);
      const edgeOf = (id: number) => data.edges.way.findIndex(w => data.ways.id[w] === id);
      const ride = (id: number, forward: boolean) => {
        const edge = edgeOf(id);
        const a = { edge, s: 5, ...graph.pointAt(edge, 5), dist: 0 };
        const b = { edge, s: 50, ...graph.pointAt(edge, 50), dist: 0 };
        return graph.route(forward ? a : b, forward ? b : a, 'bike');
      };
      expect(ride(8001, false)?.steps[0].forward).toBe(false);
      expect(ride(8001, true)).toBeNull();
      expect(graph.allowed(edgeOf(8001), true, 'car')).toBe(true);
      expect(graph.allowed(edgeOf(8001), false, 'car')).toBe(false);
      expect(ride(8002, false)).toBeNull();
      expect(ride(8003, false)).not.toBeNull();
      expect(graph.allowed(edgeOf(8004), true, 'bike')).toBe(false);
      expect(edgeOf(8005)).toBe(-1);
      expect(ride(8006, false)).toBeNull();
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
});
