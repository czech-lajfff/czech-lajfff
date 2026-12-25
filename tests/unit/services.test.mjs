import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { buildServices } from '../../tools/lib/services.mjs';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { toLocal } from '../../tools/lib/proj.mjs';
import { readRoads } from '../../tools/lib/road-files.mjs';

it('vybere čtyři druhy, spojí urgent s nemocnicí a přichytí opravený vjezd na sjízdnou síť', () => {
  const raw = JSON.parse(readFileSync('tests/fixtures/pipeline/services.json'));
  const graph = new RoadGraph(readRoads());
  const fixes = JSON.parse(readFileSync('tests/fixtures/pipeline/services-fixes.json'));
  const run = () => buildServices(raw, fixes, graph);
  const a = run();
  raw.elements.reverse();
  expect(JSON.stringify(run())).toBe(JSON.stringify(a));
  expect(a.sites.map(s => s.kind).sort()).toEqual(['ambulance','fire','hospital','police']);
  expect(a.sites.find(s => s.kind === 'hospital').door).toEqual(toLocal(50.0871,14.415));
  expect(JSON.stringify(a)).not.toContain('TEST');
  const pos = graph.nearest(...toLocal(...fixes['node/40'].road), 'car');
  expect(a.sites.find(s => s.kind === 'police').drive).toMatchObject({ edge: pos.edge, s: pos.s, x: pos.x, z: pos.z });
  for (const {drive: p} of a.sites) {
    expect(graph.nearest(p.x, p.z, 'car').dist).toBeLessThan(1e-6);
    expect(graph.routeXZ(0,0,p.x,p.z,'car')).not.toBeNull();
  }
});
