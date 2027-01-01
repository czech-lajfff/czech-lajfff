import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { RepaintTexture } from '../../src/render/repaintTexture';

afterEach(() => { vi.unstubAllGlobals(); });

it('plátno po nahrání nemá žádné body a při opakovaném nahrání se namaluje jednou', () => {
  const canvas = { width: 0, height: 0 };
  vi.stubGlobal('document', { createElement: () => canvas });
  const paint = vi.fn((c: HTMLCanvasElement) => { c.width = 3712; c.height = 2048; });
  const map = new RepaintTexture(paint);
  for (let upload = 1; upload <= 3; upload++) {
    expect(map.image.width).toBe(3712);
    expect(map.image.height).toBe(2048);
    expect(paint).toHaveBeenCalledTimes(upload);
    map.onUpdate!(map);
    expect(canvas.width).toBe(0);
    expect(canvas.height).toBe(0);
    expect([map.width, map.height]).toEqual([3712, 2048]);
    expect(paint).toHaveBeenCalledTimes(upload);
  }
  map.dispose();
});

it('se zadaným rozměrem kreslí až při prvním nahrání a po nahrání uvolní šířku i výšku', () => {
  // Stejně jako v prohlížeči má nové plátno výchozí rozměr 300×150.
  const canvas = { width: 300, height: 150 };
  vi.stubGlobal('document', { createElement: () => canvas });
  const paint = vi.fn((c: HTMLCanvasElement) => { c.width = 3712; c.height = 2048; });
  const map = new RepaintTexture(paint, { width: 3712, height: 2048 });
  expect(paint).not.toHaveBeenCalled();
  expect([canvas.width, canvas.height]).toEqual([0, 0]);
  expect([map.width, map.height]).toEqual([3712, 2048]);

  for (let upload = 1; upload <= 2; upload++) {
    expect([map.image.width, map.image.height]).toEqual([3712, 2048]);
    expect(paint).toHaveBeenCalledTimes(upload);
    map.onUpdate!(map);
    expect([canvas.width, canvas.height]).toEqual([0, 0]);
    expect([map.width, map.height]).toEqual([3712, 2048]);
  }
  map.dispose();
});

it('LineSignAtlas je líný, po nahrání nuluje šířku i výšku a při dalším čtení se znovu nakreslí', async () => {
  const fillRect = vi.fn();
  const fillText = vi.fn();
  const ctx = { fillStyle: '', textBaseline: '', font: '', textAlign: '', fillRect, fillText };
  const canvas = { width: 300, height: 150, getContext: () => ctx };
  vi.stubGlobal('document', { createElement: () => canvas });
  const { LineSignAtlas } = await import('../../src/transit/Transit');
  const atlas = new LineSignAtlas([
    { route: { mode: 'tram', short: '22' }, variant: { headsign: 'Bílá Hora' } },
    { route: { mode: 'bus', short: '119' }, variant: { headsign: 'Letiště' } },
  ] as never);
  const mesh = atlas.plate({ route: { mode: 'tram', short: '22' }, variant: { headsign: 'Bílá Hora' } } as never, 1, 0.3);
  const map = (mesh.material as THREE.MeshBasicMaterial).map as RepaintTexture;
  expect(map).toBeInstanceOf(RepaintTexture);
  expect(fillRect).not.toHaveBeenCalled();
  expect([canvas.width, canvas.height]).toEqual([0, 0]);
  expect([map.width, map.height]).toEqual([2048, 48]);

  expect([map.image.width, map.image.height]).toEqual([2048, 48]);
  expect(fillRect).toHaveBeenCalledTimes(1);
  expect(fillText).toHaveBeenCalledTimes(2); // jen stránka tramvají
  map.onUpdate!(map);
  expect([canvas.width, canvas.height]).toEqual([0, 0]);

  // Simulace obnovy ztraceného kontextu: three.js znovu přečte image.
  expect([map.image.width, map.image.height]).toEqual([2048, 48]);
  expect(fillRect).toHaveBeenCalledTimes(2);
  expect(fillText).toHaveBeenCalledTimes(4);
  map.onUpdate!(map);
  expect([canvas.width, canvas.height]).toEqual([0, 0]);

  mesh.geometry.dispose();
  (mesh.material as THREE.MeshBasicMaterial).dispose();
  map.dispose();
});
