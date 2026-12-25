// Na Poříčí · © přispěvatelé OpenStreetMap (ODbL 1.0), viz docs/IPR-PORICI-VYSKY.md.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

export function checkedOsmWay({ elements }, id, { version, sha256 }) {
  assert.ok(Array.isArray(elements) && elements.length === 1, `OSM ${id}: očekáván právě jeden prvek.`);
  const [way] = elements;
  assert.ok(way?.type === 'way' && way.id === id && way.version === version,
    `OSM ${id}: očekávána cesta ve verzi ${version}.`);
  const { tags, nodes } = way;
  assert.ok(tags && typeof tags === 'object' && !Array.isArray(tags) && Array.isArray(nodes),
    `OSM ${id}: chybné značky nebo seznam uzlů.`);

  // Pořadí klíčů značek není významné. Pořadí uzlů včetně uzavření určuje číslování hran.
  const sorted = Object.fromEntries(Object.keys(tags).sort().map(key => [key, tags[key]]));
  const content = JSON.stringify({ id, version, tags: sorted, nodes });
  assert.equal(createHash('sha256').update(content).digest('hex'), sha256,
    `OSM ${id}: změna značek nebo uzlů.`);
  return way;
}
