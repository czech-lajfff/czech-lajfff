import { describe, expect, it, vi } from 'vitest';
import type * as THREE from 'three';
import { LineSignAtlas } from '../../src/transit/Transit';

vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => null }) });
const line = (mode: string, short: string) => ({ route: { mode, short }, variant: { headsign: 'Konečná' } }) as never;
// 2 tramvaje, 85 autobusů (dvě stránky), 1 vlak; linky se v datech střídají
const trams = [line('tram', '1'), line('tram', '2')], buses = Array.from({ length: 85 }, (_, i) => line('bus', String(100 + i))), rail = line('rail', 'S1');
const atlas = new LineSignAtlas([trams[0], ...buses, trams[1], rail]);
const sign = (l: never) => atlas.plate(l, 1, 0.3);
const map = (l: never) => (sign(l).material as THREE.MeshBasicMaterial).map!;

describe('stránky atlasu cedulí linek', () => {
  it('druhy dopravy mají vlastní stránky a autobusy nejvýš po 80', () => {
    expect(map(trams[0])).toBe(map(trams[1]));
    expect(map(buses[0])).toBe(map(buses[79]));
    expect(map(buses[80])).toBe(map(buses[84]));
    expect(new Set([map(trams[0]), map(buses[0]), map(buses[80]), map(rail)]).size).toBe(4);
    expect([map(trams[0]), map(buses[0]), map(buses[80]), map(rail)].map((t) => [t.width, t.height])).toEqual([[2048, 48], [2048, 480], [2048, 48], [2048, 48]]);
  });

  it('souřadnice míří na buňku uvnitř stránky', () => {
    // 81. autobus je první buňka druhé stránky, 11. začíná třetí sloupec druhé řady první
    const first = sign(buses[80]).geometry.attributes.uv, later = sign(buses[10]).geometry.attributes.uv;
    expect([first.getX(0), first.getY(0)]).toEqual([0, 1]);
    expect([later.getX(0), later.getY(0)]).toEqual([expect.closeTo(2 / 8, 6), expect.closeTo(1 - 1 / 10, 6)]);
  });

  it('cedule na voze sdílí materiál se samostatnou tabulí téže linky', () => {
    expect(atlas.make(buses[5], [2, 5]).material).toBe(sign(buses[5]).material);
  });
});

describe('text v buňce, na kterou cedule míří', () => {
  const draws: { text: string; x: number; y: number }[] = [];
  const canvas = { width: 0, height: 0, getContext: () => ({ fillRect: () => {}, fillText: (text: string, x: number, y: number) => draws.push({ text, x, y }) }) };
  /** nakreslí stránku a vrátí texty v buňce, na kterou míří střed tabule */
  const textsAt = (signs: LineSignAtlas, l: never) => {
    const mesh = signs.plate(l, 1, 0.3), map = (mesh.material as THREE.MeshBasicMaterial).map!, uv = mesh.geometry.attributes.uv;
    draws.length = 0;
    expect(map.image).toBe(canvas);
    const x = (uv.getX(0) + uv.getX(3)) / 2 * map.width, y = (1 - (uv.getY(0) + uv.getY(3)) / 2) * map.height;
    const cell = draws.filter((d) => Math.floor(d.x / 256) === Math.floor(x / 256) && Math.floor(d.y / 48) === Math.floor(y / 48));
    map.onUpdate!(map);
    return cell.map((d) => d.text);
  };

  it('každá linka najde svůj nápis i na stránce nakreslené až později a po vynulování plátna', () => {
    vi.stubGlobal('document', { createElement: () => canvas });
    const lines = [line('tram', '9'), ...Array.from({ length: 170 }, (_, i) => line('bus', String(100 + i))), line('trolleybus', '59'), line('rail', 'S7')];
    const signs = new LineSignAtlas(lines);
    for (const l of [...lines, lines[1]] as { route: { short: string; mode: string } }[]) {
      const full = ['tram', 'bus', 'trolleybus'].includes(l.route.mode);
      expect(textsAt(signs, l as never), l.route.short).toEqual(full ? [l.route.short, 'Konečná'] : [l.route.short]);
    }
  });
});
