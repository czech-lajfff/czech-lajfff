import { Ray, Vector3 } from 'three';
import { expect, it } from 'vitest';
import { archetypeIndex, BODIES, CUT, proportions } from '../../src/people/archetypes';
import { buildFigure } from '../../src/people/figure';

it('mezi šálou a hrudí není z boku vidět skrz postavu', () => {
  const gaps: string[] = [];
  for (const [body, b] of BODIES.entries()) for (const cut of [CUT.JACKET_WINTER, CUT.COAT_WINTER]) {
    if (!b.cuts.includes(cut)) continue;
    const g = buildFigure(archetypeIndex(body, cut), 0);
    const p = proportions(b), hit = new Vector3();
    const ray = new Ray(new Vector3(), new Vector3(1, 0, 0));
    const tris: Vector3[][] = [];
    for (let i = 0; i < g.index!.count; i += 3) {
      const t = [0, 1, 2].map(j => new Vector3().fromBufferAttribute(g.attributes.position, g.index!.getX(i + j)));
      if (t.some(v => v.y >= p.chestY) && t.some(v => v.y <= p.shoulderY + p.height * 0.014)) tris.push(t);
    }
    // Vodorovné řezy od hrudi po spodní lem šály. Po první mezeře už nesmí následovat další látka.
    scan: for (let h = Math.ceil(1000 * (p.chestY - p.shoulderY) / p.height); h < 14; h++) {
      let empty = false;
      for (let z = 20; z < 150; z++) {
        ray.origin.set(-1, p.shoulderY + p.height * h / 1000, p.neckR * z / 50);
        // Zadní stěny se stejně jako při vykreslení nepočítají.
        if (!tris.some(([a, b, c]) => ray.intersectTriangle(a, b, c, true, hit))) empty = true;
        else if (empty) { gaps.push(b.id + '/' + cut + '@' + h + ',' + z); break scan; }
      }
    }
    g.dispose();
  }
  expect(gaps).toEqual([]);
});
