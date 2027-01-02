import { expect, it } from 'vitest';
import { Box3, BufferGeometry, Mesh, OrthographicCamera, Vector3 } from 'three';
import { skipShadowOutside } from '../../src/render/shadowOutside';

const box = (x: number) => new Box3(new Vector3(x - 1, -1, -1), new Vector3(x + 1, 1, 1));

function setup(shown: [number, number]) {
  const geometry = new BufferGeometry();
  geometry.setDrawRange(3, 30);
  const mesh = new Mesh(geometry);
  skipShadowOutside(mesh, [box(0), box(100), box(200)], () => shown);
  const light = new OrthographicCamera(-10, 10, 10, -10, 0.1, 100);
  light.position.z = 20;
  light.updateMatrixWorld();
  const before = () => mesh.onBeforeShadow(null as never, mesh as never, light, light, geometry, null as never, null as never);
  const after = () => mesh.onAfterShadow(null as never, mesh as never, light, light, geometry, null as never, null as never);
  const main = () => mesh.onBeforeRender(null as never, null as never, light, geometry, null as never, null as never);
  return { range: geometry.drawRange, geometry, before, after, main, light };
}

it('nekreslí do stínu, když jsou všechny kreslené části mimo výřez, a rozsah vrátí', () => {
  const { range, before, after } = setup([1, 3]);
  before();
  expect(range).toEqual({ start: 3, count: 0 });
  after();
  expect(range).toEqual({ start: 3, count: 30 });
});

it('kreslí celý rozsah, když je některá část ve výřezu', () => {
  const { range, before, light } = setup([0, 2]);
  before();
  expect(range).toEqual({ start: 3, count: 30 });
  light.position.x = 100;
  light.updateMatrixWorld();
  before();
  expect(range).toEqual({ start: 3, count: 30 });
});

it('po spadlém snímku vrátí rozsah při dalším stínovém průchodu', () => {
  const { range, before, light } = setup([1, 2]);
  before();
  expect(range.count).toBe(0);
  light.position.x = 100;
  light.updateMatrixWorld();
  before();
  expect(range).toEqual({ start: 3, count: 30 });
});

it('po spadlém snímku nepřepíše rozsah nastavený mezi průchody', () => {
  const { range, geometry, before, after } = setup([1, 2]);
  before();
  geometry.setDrawRange(0, 12);
  before();
  after();
  expect(range).toEqual({ start: 0, count: 12 });
});

it('vrátí rozsah před hlavním průchodem, když se stín po chybě už nevykreslí', () => {
  const { range, before, main } = setup([1, 2]);
  before();
  main();
  expect(range).toEqual({ start: 3, count: 30 });
});
