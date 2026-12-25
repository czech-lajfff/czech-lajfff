import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { checkedOsmWay } from '../offline/porici-osm.mjs';

// Umělá cesta, nikoli odpověď API.
const content = { id: 7, version: 3, tags: { building: 'yes', source: 'test' }, nodes: [4, 2, 9, 4] };
const way = { type: 'way', ...content };
const pin = { version: 3, sha256: createHash('sha256').update(JSON.stringify(content)).digest('hex') };
const check = elements => checkedOsmWay({ elements }, 7, pin);

describe('Vazba OSM pro řezy Na Poříčí', () => {
  it('přijme i jinou obálku, odsazení a pořadí klíčů', () => {
    expect(check([way])).toEqual(way);
    const other = { nodes: way.nodes, tags: { source: 'test', building: 'yes' }, version: 3, id: 7, type: 'way' };
    const json = JSON.stringify({ generator: 'jiný server', version: '0.6', elements: [other] }, null, 4);
    expect(checkedOsmWay(JSON.parse(json), 7, pin)).toEqual(way);
  });

  it('vyžaduje právě jeden prvek v poli, ani další cizí prvek nepřehlédne', () => {
    for (const elements of [undefined, [], { 0: way, length: 1 }, [way, way], [way, { type: 'node', id: 4 }]]) {
      expect(() => check(elements)).toThrow('právě jeden prvek');
    }
  });

  it('odmítne jiný typ, ID či verzi bez převodu řetězců na čísla', () => {
    for (const change of [{ type: 'relation' }, { id: 8 }, { id: '7' }, { version: 4 }, { version: '3' }]) {
      expect(() => check([{ ...way, ...change }])).toThrow('cesta ve verzi');
    }
  });

  it('odmítne změnu, ztrátu i přidání značky', () => {
    for (const tags of [{ ...way.tags, source: 'jiný' }, { building: 'yes' }, { ...way.tags, height: '5' }]) {
      expect(() => check([{ ...way, tags }])).toThrow('změna značek nebo uzlů');
    }
  });

  it('odmítne jiný uzel, pořadí, posun začátku i ztrátu uzavření', () => {
    for (const nodes of [[4, 2, 8, 4], [4, 9, 2, 4], [2, 9, 4, 2], [4, 2, 9]]) {
      expect(() => check([{ ...way, nodes }])).toThrow('změna značek nebo uzlů');
    }
  });
});
