import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeTile, decodeTerrain } from '../../src/data/worldCodec.mjs';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { mixedPanel } from '../../src/data/iprStable.mjs';
import { fitIprRoof } from '../../src/world/iprRoof';
import { sampleHeight } from '../../src/world/heightfield';
import { cross } from '../../tools/ipr-3d/geometry.mjs';
import { retileJunction } from '../../tools/ipr-3d/panel-junction.mjs';
import { partition } from '../../tools/ipr-3d/ring-panels.mjs';

function junction() {
  const a = [1,10,0], b = [3,10,1], c = [2,10,3], d = [1,10,4], e = [-2,10,2];
  const p = [.999,10,1.5], q = [1.001,10,1.5];
  const faces = [[a,b,q],[b,c,q],[c,d,q],[d,p,q],[d,e,p],[e,a,p],[a,q,p]];
  const valid = t => !(t.includes(p) && t.includes(q)) && mixedPanel(t);
  const run = () => retileJunction(faces, [[p,q,[1,11,1.5]]], valid, partition);
  return { faces, p, e, run };
}

it('přepočítá oba vějíře najednou bez změny obvodu nebo závislosti na pořadí', () => {
  const { faces, run } = junction();
  const mesh = run();
  expect(mesh).toHaveLength(3);
  expect(mesh.every(mixedPanel)).toBe(true);
  faces.reverse();
  expect(run()).toEqual(mesh);
});

it.each([
  ['otvor', ({ faces }) => faces.splice(1,1)],
  ['opačná orientace', ({ faces }) => faces[1].reverse()],
  ['schod', ({ faces }) => { faces[1] = faces[1].map(([x,y,z]) => [x,y+1,z]); }],
  ['dvojí nárok', ({ faces }) => faces.push(faces[1])],
  ['odkrytá pata i pod 1 mm', ({ e, p }) => { e[1] += .001; p[1] += .0008; }],
])('nepřípustný styk – %s', (_, alter) => {
  const test = junction();
  alter(test);
  expect(test.run).toThrow();
});

it('Hradčany zachovají dvůr, kroky a tenké boční líce jen pro ověřený plášť', () => {
  const read = name => Uint8Array.from(readFileSync('public/data/' + name)).buffer;
  const terrain = decodeTerrain(read('terrain.bin'));
  const b = decodeTile(read('world/t_-5_-1.bin')).buildings.find(o => o.id === 142234);
  const faces = decodeIprTile(read('ipr-3d/t_-5_-1.bin'), -5, -1).get(805);
  const base = Math.min(...Array.from({ length: b.p.length / 2 }, (_,i) =>
    sampleHeight(terrain, b.p[2*i], b.p[2*i+1])));
  const roof = fitIprRoof(b, faces, base);
  expect(roof.near).toEqual(roof.far);
  expect(roof.risers).toEqual(roof.farRisers);
  expect(roof.risers).toHaveLength(33);
  // Do obrysu by po samostatném testu prošlo dalších 30 trojúhelníků
  // z neúplných plášťů. Žádný díl vikýře nesmí zůstat ve vzduchu.
  expect(roof.details).toHaveLength(221);
  const edges = new Map();
  for (const face of roof.details) {
    for (const [i,p] of face.entries()) {
      const q = face[(i+1)%3], k = [String(p),String(q)].sort().join('/');
      if (!edges.has(k)) edges.set(k, []);
      edges.get(k).push(String(p));
    }
  }
  for (const starts of edges.values()) {
    if (starts.length === 2) expect(starts[0]).not.toBe(starts[1]);
  }
  const projections = roof.details.map(t => cross(t.map(p => p.map(Math.fround)))[1]);
  expect(projections.some(n => n > 1)).toBe(true);
  expect(projections.every(n => n > -.01)).toBe(true);
  expect(roof.details.some(t => Math.hypot(...cross(t)) < .15)).toBe(true);
  expect(roof.near.every(t => cross(t.map(p => p.map(Math.fround)))[1] > 0)).toBe(true);
  expect(b.holes).toHaveLength(1);
  const area = ring => Math.abs(ring.reduce((sum, x, i) => i % 2 ? sum :
    sum + x * ring[(i+3)%ring.length] - ring[i+1] * ring[(i+2)%ring.length], 0));
  expect(roof.near.reduce((sum,t) => sum + cross(t)[1], 0)).toBeCloseTo(area(b.p) - area(b.holes[0]), 5);
  expect(roof.seamWidth).toBeLessThan(5);
  expect(fitIprRoof(b, faces.slice(0,-1), base)).toBeNull();
});

it('Josefov zachová i úzké líce tří celých detailů a všechny hrany stupňů', () => {
  const read = name => Uint8Array.from(readFileSync('public/data/' + name)).buffer;
  const terrain = decodeTerrain(read('terrain.bin'));
  const b = decodeTile(read('world/t_-1_-1.bin')).buildings.find(o => o.id === 30825681);
  const faces = decodeIprTile(read('ipr-3d/t_-1_-1.bin'), -1, -1).get(219);
  const base = Math.min(...Array.from({ length: b.p.length / 2 }, (_, i) =>
    sampleHeight(terrain, b.p[2 * i], b.p[2 * i + 1])));
  const roof = fitIprRoof(b, faces, base);
  expect(roof.near).toEqual(roof.far);
  expect(roof.risers).toEqual(roof.farRisers);
  expect(roof.risers).toHaveLength(14);
  expect(roof.details).toHaveLength(43);
  const key = t => t.map(p => p.join()).sort().join('/');
  expect(roof.details.map(key).sort()).toEqual(faces.filter(f => f.kind === 2).map(f => key(f.points)).sort());
  for (const t of roof.details) {
    const n = cross(t), rounded = cross(t.map(p => p.map(Math.fround)));
    expect(n.reduce((dot, v, k) => dot + v * rounded[k], 0)).toBeGreaterThan(0);
  }
  expect(roof.near.every(t => cross(t.map(p => p.map(Math.fround)))[1] > 0)).toBe(true);
  expect(roof.seamWidth).toBeLessThan(0.727);
  expect(fitIprRoof(b, faces.slice(0, -1), base)).toBeNull();
});
