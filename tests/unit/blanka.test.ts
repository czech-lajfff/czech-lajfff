import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { selectThroughBores } from '../../tools/lib/ringTunnels.mjs';

const load = () => JSON.parse(readFileSync('tests/fixtures/pipeline/blanka-portals.json', 'utf8')).elements;
const spec = [{ ways: [10, 11], ends: [100, 103] }];
const box = { south: 50.08, north: 50.12, west: 14.37, east: 14.44 };

describe('Výběr průběžné osy Blanky z offline OSM', () => {
  it('přijme pouze souvislý směr a přístupy na stejných OSM uzlech', () => {
    const { bores, elements, portals } = selectThroughBores(load(), spec, box);
    expect(bores).toEqual(spec);
    expect([...portals]).toEqual([100, 103]);
    expect(elements.map((e: { id: number }) => e.id)).toEqual([10, 11, 12, 13]);
  });

  it('nepropojí křížení v témže x,z ani nájezd v nesprávném směru', () => {
    const els = load();
    expect(() => selectThroughBores(els.filter((e: { id: number }) => e.id !== 12), spec, box)).toThrow(/100/);
    els[2].tags.oneway = '-1';
    expect(() => selectThroughBores(els, spec, box)).toThrow(/100/);
    els[2].tags.oneway = 'yes';
    els[2].geometry[1].lat += 0.001;
    expect(() => selectThroughBores(els, spec, box)).toThrow(/100/);
  });

  it('uříznutá osa nevytvoří slepou větev ani falešný portál, i když se vrátí do výřezu', () => {
    for (const b of [{ ...box, east: 14.415 }, { ...box, north: 50.108 }]) {
      const result = selectThroughBores(load(), spec, b);
      expect(result.bores).toHaveLength(0);
      expect(result.elements).toHaveLength(0);
      expect(result.portals.size).toBe(0);
    }
  });

  it('odmítne přerušenou osu i neověřenou rychlost', () => {
    const els = load();
    els[1].nodes[0] = 999;
    expect(() => selectThroughBores(els, spec, box)).toThrow(/Přerušená osa/);
    els[1].nodes[0] = 101;
    els[1].tags.maxspeed = '50';
    expect(() => selectThroughBores(els, spec, box)).toThrow(/Neověřená osa/);
  });

  it('přepínač bez historického snímku skončí chybou a nevytvoří jiný náhled', () => {
    const cwd = mkdtempSync(join(tmpdir(), 'blanka-test-'));
    try {
      const result = spawnSync(process.execPath, [resolve('tools/preview-okruh.mjs'), 'okruh.bin', '--blanka-osm'], {
        cwd, encoding: 'utf8',
      });
      expect(result.status).toBe(1);
      expect(result.stderr.trim()).toBe('Chybí historický snímek OSM pro Blanku: data-raw/osm.json');
      expect(readdirSync(cwd)).toEqual([]);
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });
});
