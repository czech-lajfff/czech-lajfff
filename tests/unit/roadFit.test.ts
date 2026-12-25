import { describe, expect, it } from 'vitest';
import { crossingWidth, BuildingEdges, clearanceAlong, fitWidth, footways, leastWidth, mappedWalks } from '../../tools/lib/roadFit.mjs';

const wall = (z0: number, z1: number) => ({ p: [0, z0, 100, z0, 100, z1, 0, z1] });
const street = [0, 0, 100, 0];
/** osa vede na východ: vpravo je jih (+z) */
const fit = (houses: { p: number[]; minH?: number }[], o: object = {}, tracks: number[][] = []) => {
  const t = new BuildingEdges([]);
  for (const p of tracks) t.addLine(p);
  return fitWidth({ w: 10, cls: 'secondary', lanes: 2, oneway: false, walkL: true, walkR: true,
    clear: clearanceAlong(street, new BuildingEdges(houses)), tracks: clearanceAlong(street, t), ...o });
};

describe('šířka vozovky podle domů', () => {
  it('strany: vpravo ve směru cesty je jih', () => {
    const [s] = clearanceAlong(street, new BuildingEdges([wall(6, 20), wall(-20, -9)]));
    expect([s.left, s.right]).toEqual([9, 6]);
  });
  it('vedle trati na vlastním tělese končí před pražci, koleje uvnitř vozovky ji nezužují', () => {
    // osa krajní koleje 4,6 m od osy pásu: vozovka 10 m by zakryla bližší kolejnici, dva pruhy potřebují 6,8 m
    expect(fit([], { oneway: true }, [[0, 4.6, 100, 4.6]])).toBe(6.8);
    expect(fit([], { oneway: true }, [[0, 5.2, 100, 5.2]])).toBe(7.6);
    expect(fit([], { oneway: true }, [[0, 1.5, 100, 1.5]])).toBe(10);
  });
  it('v široké ulici se nemění, v úzké nechá místo na chodník', () => {
    expect(fit([])).toBe(10);
    expect(fit([wall(8, 20)])).toBe(10);
    expect(fit([wall(5, 20)])).toBe(7);
  });
  it('nikdy pod šířku pruhů', () => {
    expect(fit([wall(3, 20)])).toBe(leastWidth(2, false, 'secondary'));
    expect(leastWidth(1, true, 'secondary')).toBeCloseTo(4.2);
  });
  it('dům nad ulicí vozovku nezúží', () => expect(fit([{ ...wall(2, 20), minH: 4 }])).toBe(10));
  it('jednosměrka s jedním pruhem vedle kolejí nechá místo na ostrůvek (Biskupcova)', () => {
    expect(fit([], { oneway: true, lanes: 1 }, [[0, -6, 100, -6]])).toBeCloseTo(4.2);
    expect(fit([], { oneway: true, lanes: 1 })).toBe(10);
    // kolej v jízdním pruhu nic nemění
    expect(fit([], { oneway: true, lanes: 1 }, [[0, -1, 100, -1]])).toBe(10);
  });
});

describe('samostatně zakreslený chodník', () => {
  const walk = (z: number, t = {}) => ({ p: [0, z, 100, z], t: { highway: 'footway', ...t } });
  it('značený až za zeleným pruhem, pěšina jen v místě dopočítaného', () => {
    expect(mappedWalks(street, 10, footways([walk(10, { footway: 'sidewalk' })]))).toEqual({ right: 10 });
    expect(mappedWalks(street, 10, footways([walk(-10)]))).toEqual({});
    expect(mappedWalks(street, 10, footways([walk(-6.5)]))).toEqual({ left: 6.5 });
  });
  it('přechod, most a krátký kus nestačí', () => {
    expect(mappedWalks(street, 10, footways([walk(7, { footway: 'crossing' }), walk(-7, { bridge: 'yes' })]))).toEqual({});
    expect(mappedWalks(street, 10, footways([{ p: [0, 7, 40, 7], t: { highway: 'footway', footway: 'sidewalk' } }]))).toEqual({});
  });
  it('vozovka končí na jeho hraně', () => expect(fit([], { mapped: { right: 5 }, walkR: false })).toBe(7.5));
});

describe('šířka vozovky podle přechodu od obrubníku k obrubníku', () => {
  const road = [0, 0, 100, 0];
  it('kolmý přechod dá svou délku, i když osa silnice není přesně uprostřed', () => {
    expect(crossingWidth([50, -4, 50, 4], road)).toBe(8);
    expect(crossingWidth([50, -3.5, 50, 0, 50, 4.5], road)).toBe(8);
  });
  it('osa daleko od středu omezí šířku podle bližšího obrubníku', () => {
    expect(crossingWidth([50, -2, 50, 6], road)).toBe(4);
  });
  it('mírně šikmý přechod se přepočte kolmo, příliš šikmý a neprotínající se nepočítá', () => {
    expect(crossingWidth([49, -4, 51, 4], road)).toBe(8);
    expect(crossingWidth([45, -4, 55, 4], road)).toBeNull();
    expect(crossingWidth([50, 1, 50, 9], road)).toBeNull();
    expect(crossingWidth([120, -4, 120, 4], road)).toBeNull();
  });
});
