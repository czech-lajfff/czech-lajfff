import { expect, it } from 'vitest';
import { collection } from '../../src/interiors/museum';

it('zaměření známé sbírky nezávisí na semínku ani velikosti písmen', () => {
  expect(collection('TECHNICKÉ muzeum',-1)).toContain('tram');
  expect(collection('Sbírka map',0)).toContain('globe');
  expect(collection('Národní muzeum',2)).toContain('minerals');
});
it('anonymní dveře si drží rozmanité sbírky i pro záporná semínka', () => {
  expect(new Set([0,1,2].map(n => collection('',n))).size).toBe(3);
  expect(collection('Museum',-2)).toBe(collection('Muzeum',-2));
});

it('klenby vejdou mezi stěny a pohledová strana míří do lodi', async () => {
  const { vault } = await import('../../src/interiors/church');
  const parts: import('three').BufferGeometry[] = [];
  vault(parts,24,44);
  for (const g of parts) {
    g.computeBoundingBox();
    expect(g.boundingBox!.min.x).toBeGreaterThanOrEqual(-12.001);
    expect(g.boundingBox!.max.x).toBeLessThanOrEqual(12.001);
    expect(g.boundingBox!.min.y).toBeGreaterThan(9);
    const normals = g.attributes.normal;
    for (let k=0;k<normals.count;k++) expect(normals.getY(k)).toBeLessThanOrEqual(.001);
    g.dispose();
  }
});
