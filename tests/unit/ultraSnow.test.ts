import { expect, it } from 'vitest';
import type { BufferGeometry } from 'three';
import { FURN } from '../../src/city/furnitureModels';
import { HUT_LOOKS } from '../../src/city/ultra/marketGeometry';
import { buildSquare, SQUARE_KINDS } from '../../src/city/ultra/marketSquare';
import { ultraFurniture } from '../../src/city/ultra/ultraFurniture';
import { buildHut } from '../../src/city/ultra/ultraHut';
import { snowCap, snowClumps } from '../../src/city/ultra/ultraSnow';
import { buildTree } from '../../src/city/ultra/ultraTree';

const finite = (g: BufferGeometry) => { for (const a of Object.values(g.attributes)) { let ok = true; for (const v of a.array) ok &&= Number.isFinite(v); expect(ok).toBe(true); } };
const tris = (g: BufferGeometry) => g.index!.count / 3;

it('stánek: sníh leží souvisle na střeše, na zboží pod ní nepadá', () => {
  const hut = buildHut('svarak', HUT_LOOKS[0][0], 40), g = snowCap(hut.solid, { floor: 2 }), p = g.getAttribute('position'), deep = g.getAttribute('aDeep');
  finite(g);
  let min = 9, max = 0, thick = 0, area = 0;
  for (let i = 0; i < p.count; i++) { min = Math.min(min, p.getY(i)); max = Math.max(max, p.getY(i)); thick = Math.max(thick, deep.getX(i)); if (deep.getX(i) > 0.03) area += 0.04 ** 2; }
  expect(min).toBeGreaterThan(1.95); expect(max).toBeLessThan(3.6); expect(thick).toBeGreaterThan(0.07);
  expect(area).toBeGreaterThan(7); expect(tris(g)).toBeLessThan(18000);
  const q = hut.solid.getAttribute('position'), cover = hut.solid.getAttribute('aCover');
  for (let i = 0; i < q.count; i++) if (q.getY(i) > 1.1 && q.getY(i) < 1.9 && Math.abs(q.getZ(i)) < 0.9 && Math.abs(q.getX(i)) < 1.4) expect(cover.getX(i)).toBe(1);
});
it.each(FURN)('mobiliář %s má platnou pokrývku', kind => {
  const g = snowCap(ultraFurniture(kind), { cell: 0.025, round: 0.06, depth: 0.075, floor: 0.2 }); finite(g); expect(tris(g), kind).toBeLessThan(30000); if (kind === 'bench') expect(tris(g)).toBeGreaterThan(500);
});
it.each(SQUARE_KINDS)('střed trhu %s má platnou pokrývku', kind => {
  const o = buildSquare(kind); finite(snowCap(o.solid, { cell: 0.05, floor: 1.9 })); finite(snowClumps(o.clumps)); expect(o.clumps.length).toBeGreaterThan(20);
});
it('strom má platnou pokrývku', () => {
  const tree = buildTree(), snow = tree.foliage.getAttribute('aSnow').array;
  finite(tree.snow); finite(tree.foliage);
  // na větvích nerovnoměrně: část zasněžená, část zelená
  let white = 0, green = 0; for (const v of snow) { if (v > 0.6) white++; if (v < 0.3) green++; }
  console.log('strom', white / snow.length, green / snow.length, tris(tree.snow) / 60, tris(tree.foliage));
  expect(white / snow.length).toBeGreaterThan(0.08); expect(green / snow.length).toBeGreaterThan(0.2);
});
