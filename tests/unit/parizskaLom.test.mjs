import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeLod, decodeTile } from '../../src/data/worldCodec.mjs';
import { collectIprLodNeighbours, restoreIprLodSeams } from '../../src/world/iprLodSeams';
import { collectLom, restoreLom } from '../../tools/ipr-3d/parizska-lom.mjs';

const read = file => readFileSync('public/data/world/' + file + '.bin');
const records = decodeTile(read('t_-1_-1')).buildings;
const blocks = decodeLod(read('lod')).tiles.find(t => t.tx === -1 && t.tz === -1).buildings;
const id = 37086978, next = 37086980;
const get = (list, key) => list.find(b => b.id === key);
const a = get(records, id), b = get(records, next), low = get(blocks, next);
const active = new Map([[id, a]]);
const neighbours = collectLom(records, [a]);

it('D106 obnoví celý obrys souseda jen s aktivním domem a ověřenou dvojicí', () => {
  const group = collectIprLodNeighbours(records, [a]);
  expect(restoreIprLodSeams(blocks, group, active).get(next)).toEqual(b.p);
  expect(restoreIprLodSeams(blocks, group, new Map()).size).toBe(0);
  const changed = blocks.map(rec => rec === low ? shifted(rec, 0) : rec);
  expect(restoreIprLodSeams(changed, group, active).size).toBe(0);
});

it('oddělí různé uliční konce před přesnou obnovou; nic dalšího se nemění', () => {
  const copy = low.p.slice();
  expect(restoreIprLodSeams(blocks, neighbours, active).size).toBe(0);
  const fixed = restoreLom(blocks, neighbours, active);
  expect([...fixed.keys()]).toEqual([next]);
  expect(fixed.get(next)).toEqual(Float32Array.of(...b.p.slice(0,8), ...copy.slice(4)));
  expect(low.p).toEqual(copy);
  expect(neighbours.get(next)).toEqual(b.p);
  expect(restoreLom([...blocks].reverse(), neighbours, active)).toEqual(fixed);
});

it('neopravuje bez aktivní vazby, po ztrátě ověření ani při převzetí souseda', () => {
  expect(restoreLom(blocks, neighbours, new Map()).size).toBe(0);
  expect(restoreLom(blocks, new Map(neighbours), active).size).toBe(0);
  expect(restoreLom(blocks, neighbours, new Map([...active, [next,b]])).size).toBe(0);
  expect(restoreLom(blocks.filter(r => r.id !== id), neighbours, active).size).toBe(0);
});

function shifted(rec, index) {
  const p = rec.p.slice();
  p[index] += .00002;
  expect(p[index]).not.toBe(rec.p[index]);
  return { ...rec, p };
}

it('ani zlomek milimetru není shoda, ani když se posunuly oba obrysy', () => {
  for (const [i,j] of [[16,2], [14,4], [12,6], [18,0]]) {
    for (const [left, right] of [[shifted(a,i), b], [a, shifted(b,j)], [shifted(a,i), shifted(b,j)]]) {
      const map = collectLom([left,right], [left]);
      expect(restoreLom(blocks, map, new Map([[id,left]])).size).toBe(0);
    }
  }
  expect(restoreLom(blocks.map(r => r === low ? shifted(r,0) : r), neighbours, active).size).toBe(0);
});

it('odmítne třetí obrys, kolizi ID, změnu pořadí a vrácení cizí kotvy', () => {
  const third = { id: 77, p: Float32Array.of(...b.p.slice(2,6), -110,-191) };
  for (const rec of [third, { ...b, id: next + 2**32 }, a, { ...third, p: low.p, holes: [third.p] }]) {
    expect(restoreLom(blocks, collectLom([...records,rec], [a]), active).size).toBe(0);
    expect(restoreLom([...blocks,rec], neighbours, active).size).toBe(0);
  }
  for (const p of [
    Float32Array.of(...a.p.slice(-2), ...low.p.slice(2)),
    Float32Array.of(...low.p.slice(0,4), ...low.p.slice(6,8), ...low.p.slice(4,6), ...low.p.slice(8)),
  ]) expect(restoreLom(blocks.map(r => r === low ? { ...low,p } : r), neighbours, active).size).toBe(0);
});

it('odliší změnu po sběru plných obrysů od platného výsledku kontroly', () => {
  const map = collectLom(records, [a]);
  expect(restoreLom(blocks, map, new Map([[id, shifted(a,16)]])).size).toBe(0);
  map.set(next, shifted(b,4).p);
  expect(restoreLom(blocks, map, active).size).toBe(0);
});
