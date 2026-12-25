import { expect, it } from 'vitest';
import { roofDetails } from '../../src/world/roofDetails';
import { buildingStyle, buildTileGeometry } from '../../src/world/buildingGeometry';

const p = [0,0,24,0,24,16,0,16], q = [4,4,20,4,20,12,4,12];
it('prvky sedí na spádu 1:1, jejich typ určuje semínko domu', () => {
  const r = roofDetails(p,q,10,14,2, 'historic', 'hipped');
  expect(r).toHaveLength(4);
  expect(r[0].y).toBeCloseTo(10 + r[0].z);
  expect(r[0].pitch).toBeCloseTo(Math.PI / 4);
  expect(Math.cos(r[0].yaw)).toBeCloseTo(-1);
  expect(r).toEqual(roofDetails(p,q,10,14,2, 'historic', 'hipped'));
  expect(r).not.toEqual(roofDetails(p,q,10,14,3, 'historic', 'hipped'));
  expect(roofDetails(p,q,10,11,2, 'historic', 'hipped')).toEqual([]);
});
it('historický dům, mansarda, hala a kopule mají odlišnou krytinu', () => {
  const b = { id: 2, h: 12, p };
  expect([{}, { roof:'mansard' }, { t:'industrial' }, { roof:'dome' }].map(s => buildingStyle({...b,...s}).covering))
    .toEqual(['tile','slate','metal','copper']);
});
it('worker nepřidá detaily místo skryté památky, na rovnou střechu ani na kopuli', () => {
  const geo = (roof: string, hidden = false) => buildTileGeometry([{
    rec: { id: 8, h: 16, roof, p: Float32Array.from(p) }, base: 0, top: 16,
  }], () => hidden);
  expect(geo('hipped')?.roofs?.length).toBeGreaterThan(0);
  expect(geo('hipped', true)).toBeNull();
  expect(geo('flat')?.roofs).toBeUndefined();
  expect(geo('dome')?.roofs).toBeUndefined();
});

it('opačné vinutí také orientuje +Z od hřebene k okapu', () => {
  const reverse = (a: number[]) => a.flatMap((_, i) => i % 2 ? [] : a.slice(a.length - i - 2, a.length - i));
  const r = roofDetails(reverse(p), reverse(q), 10, 14, 2, 'historic', 'hipped');
  expect(r).toHaveLength(4);
  for (const d of r) {
    expect((d.x - 12) * Math.sin(d.yaw) + (d.z - 8) * Math.cos(d.yaw)).toBeGreaterThan(0);
  }
});

it('mansarda nese obytné prvky, stejná střecha průmyslové haly nikoli', () => {
  const geo = (t: string) => buildTileGeometry([{
    rec: { id: 8, h: 16, roof: 'mansard', t, p: Float32Array.from(p) }, base: 0, top: 16,
  }], () => false);
  expect(geo('apartments')?.roofs?.length).toBeGreaterThan(0);
  expect(geo('industrial')?.roofs).toBeUndefined();
});

it('meziválečný styl upřednostní střešní okno, aniž posune komíny', () => {
  const sample = (style: 'historic' | 'interwar') => Array.from({ length: 32 }, (_, id) =>
    roofDetails(p, q, 10, 14, id, style, 'gabled')).flat();
  const old = sample('historic'), villas = sample('interwar');
  expect(villas.filter(d => d.kind === 'chimney')).toEqual(old.filter(d => d.kind === 'chimney'));
  expect(villas.filter(d => d.kind === 'window').length).toBeGreaterThan(old.filter(d => d.kind === 'window').length);
});
