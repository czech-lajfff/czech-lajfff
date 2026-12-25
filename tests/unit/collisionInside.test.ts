import { describe, expect, it } from 'vitest';
import { Collision } from '../../src/world/Collision';

// terén a mosty jako jednoduché náhrady: rovina y = 0 bez vody a bez mostů
const terrain = { bbox: { minX: -500, minZ: -500, maxX: 500, maxZ: 500 }, heightAt: () => 0, water: { pool: () => 0, levels: [0] } };
const bridges = { walls: [], deckAt: () => null };
const box = (id: number, x0: number, z0: number, x1: number, z1: number) =>
  ({ rec: { id, h: 10, p: [x0, z0, x1, z0, x1, z1, x0, z1] }, base: 0, top: 10 });

function world() {
  const c = new Collision(terrain as never, bridges as never);
  // stanice 20 × 20 m a vedle ní dům se dvorem (díra)
  c.addTile('a', [box(1, 0, 0, 20, 20), { rec: { id: 2, h: 10, p: [40, 0, 80, 0, 80, 40, 40, 40], holes: [[50, 10, 70, 10, 70, 30, 50, 30]] }, base: 0, top: 10 }] as never);
  return c;
}

describe('Collision.inside a freeSpot', () => {
  it('přerušitelná kontrola dává stejný výsledek jako původní kolize', () => {
    const c = world();
    for (const y of [0, 9.5, 20]) for (let x = -2; x <= 82; x += 2.25) for (let z = -2; z <= 42; z += 3.25) {
      const steps = c.walkClearSteps(x, z, 0.3, y);
      let step = steps.next();
      while (!step.done) step = steps.next();
      expect(step.value).toBe(!c.inside(x, z, y + 0.45) && !c.resolve(x, z, 0.3, y).hit);
    }
  });
  it('bod v budově, mimo ni a ve dvoře', () => {
    const c = world();
    expect(c.inside(10, 10, 0)).toBe(true);
    expect(c.inside(-5, 10, 0)).toBe(false);
    expect(c.inside(30, 10, 0)).toBe(false);
    expect(c.inside(45, 20, 0)).toBe(true);
    expect(c.inside(60, 20, 0)).toBe(false); // dvůr
    expect(c.inside(10, 10, 20)).toBe(false); // nad střechou
  });

  it('volné místo: venku zůstane, z budovy ven nejblíž ke stěně', () => {
    const c = world();
    expect(c.freeSpot(-5, 10)).toEqual({ x: -5, z: 10 });
    const f = c.freeSpot(10, 3)!;
    expect(c.inside(f.x, f.z, 0)).toBe(false);
    expect(f.z).toBeLessThan(0);
    expect(Math.hypot(f.x - 10, f.z - 3)).toBeLessThan(6);
  });

  it('volné místo není pod nízkou částí budovy (spodní hrana 2 m nad zemí, hráč by stál hlavou v ní)', () => {
    const c = new Collision(terrain as never, bridges as never);
    c.addTile('b', [{ rec: { id: 3, h: 6, minH: 2, p: [0, 0, 20, 0, 20, 20, 0, 20] }, base: 2, top: 8 }] as never);
    const f = c.freeSpot(10, 10)!;
    expect(f).not.toEqual({ x: 10, z: 10 });
    expect(c.inside(f.x, f.z, 0.5)).toBe(false);
  });

  it('výstup z vozu ve velké hale: volné místo i 60 m od středu, když se hledá dost daleko', () => {
    const c = new Collision(terrain as never, bridges as never);
    c.addTile('c', [box(4, -60, -60, 60, 60)] as never);
    expect(c.freeSpot(0, 0, 0.4, 40)).toBeNull();
    const f = c.freeSpot(0, 0, 0.4, 120)!;
    expect(c.inside(f.x, f.z, 0.5)).toBe(false);
  });
});

describe('opora v načtené dlaždici', () => {
  it('pochozí střecha nízkého pavilonu nepřidá neprůchozí stěnu u rozhledny', () => {
    const c = new Collision(terrain as never, bridges as never);
    c.addTile('pavilon', [{ ...box(7, 0, 0, 10, 10), flatTop: true, top: 2,
      rec: { ...box(7, 0, 0, 10, 10).rec, h: 2 } }] as never);
    expect(c.groundAt(1, 1, 2).y).toBe(2);
    expect(c.resolve(1, -0.2, 0.35, 0).hit).toBe(false);
  });

  it('hlavu zastaví spodek desky, dvůr a horní povrch výstup neomezí', () => {
    const c = world(), b = box(8, 60, 80, 90, 100);
    c.addTile('deska', [{ ...b, flatTop: true, rec: { ...b.rec, minH: 2,
      holes: [[70,85,80,85,80,95,70,95]] } }] as never);
    expect(c.limitAscent(65,90,.16,.24)).toBeCloseTo(.2);
    expect(c.limitAscent(75,90,.16,.24)).toBe(.24);
    expect(c.limitAscent(65,90,10,10.1)).toBe(10.1);
    // U již zvednuté paty se světlost nesmí přičíst podruhé.
    c.addTile('deska', [{ ...b, base: 2, flatTop: true, rec: { ...b.rec, minH: 2 } }] as never);
    expect(c.limitAscent(65,90,.16,.24)).toBeCloseTo(.2);
    expect(c.groundAt(65,90,10).y).toBe(10);
  });

  it('výlez vyžaduje prostor pro postavu i pod širokým přístřeškem', () => {
    const c = new Collision(terrain as never, bridges as never);
    c.addTile('zid', [{ ...box(5, 0, 0, 3, 1), flatTop: true, top: 1.1 }] as never);
    expect(c.climbTarget(1, -0.4, 0, 0)?.y).toBe(1.1);
    expect(c.climbTarget(1, -0.4, 0, Math.PI)).toBeNull();
    c.addTile('strop', [{ ...box(6, -5, -5, 8, 8), flatTop: true, top: 3.2,
      rec: { ...box(6, -5, -5, 8, 8).rec, minH: 2.6 } }] as never);
    expect(c.climbTarget(1, -0.4, 0, 0)).toBeNull();
    c.removeTile('strop');
    expect(c.climbTarget(1, -0.4, 0, 0)?.y).toBe(1.1);
  });

  it('střecha vynechá dvůr, chodce v průchodu a dotaz bez výšky', () => {
    const c = world();
    c.addTile('b', [{ ...box(3, 10, 5, 40, 35), flatTop: true,
      rec: { ...box(3, 10, 5, 40, 35).rec, holes: [[16, 10, 22, 10, 22, 20, 16, 20]] },
      ledges: [{ y: 7, p: [9.6, 5, 10, 5, 10, 35, 9.6, 35] }] }] as never);
    expect(c.groundAt(30, 20, 11).y).toBe(10);
    expect(c.groundAt(30, 20, 0).y).toBe(0);
    expect(c.groundAt(30, 20).y).toBe(0);
    expect(c.groundAt(18, 12, 11).y).toBe(0);
    expect(c.groundAt(9.8, 20, 8).y).toBe(7);
    c.removeTile('b');
    expect(c.groundAt(30, 20, 11).y).toBe(0);
    expect(c.groundAt(9.8, 20, 8).y).toBe(0);
  });
});

describe('stěny kolem průchodu a pod zvednutým patrem', () => {
  // průchod v ose x = 10 celým domem 20 × 20 m
  const passage = [[10, -5, 10, 25]];
  const house = () => {
    const c = new Collision(terrain as never, bridges as never, passage);
    c.addTile('p', [box(5, 0, 0, 20, 20)] as never);
    return c;
  };

  it('zeď s průchodem zastaví paprsek vedle otvoru i nad ním, otvor zůstane volný', () => {
    const c = house();
    expect(c.rayDistance3d(4, 2, -5, 4, 2, 5)).toBeCloseTo(5);
    expect(c.rayDistance3d(10, 6, -5, 10, 6, 5)).toBeCloseTo(5);
    expect(c.rayDistance3d(10, 2, -5, 10, 2, 5)).toBeNull();
    expect(c.rayDistance3d(4, 12, -5, 4, 12, 5), 'nad střechou').toBeNull();
  });

  it('chodce a vozidla pustí jen otvor, zeď vedle něj je zastaví', () => {
    const c = house();
    expect(c.resolve(10, 0, 0.35, 0).hit).toBe(false);
    expect(c.resolve(4, 0, 0.35, 0).hit).toBe(true);
    expect(c.rayDistance(4, -5, 4, 5, 2)).toBeCloseTo(5);
    expect(c.rayDistance(10, -5, 10, 5, 2), 'otvor').toBe(10);
    // čelo z = 0 je rozdělené otvorem na x = 8,4 až 11,6
    expect(c.vehicleSegmentsNear(10, 0, 3, 0, 2).filter(w => w.az === 0 && w.bz === 0).map(w => [w.ax, w.bx].map(x => +x.toFixed(2)))).toEqual([[0, 8.4], [11.6, 20]]);
  });

  it('zvednuté patro nad ulicí zastaví paprsek jen ve své výšce a s dlaždicí zmizí', () => {
    const c = new Collision(terrain as never, bridges as never);
    c.addTile('m', [{ rec: { id: 6, h: 10, minH: 4, p: [0, 0, 20, 0, 20, 20, 0, 20] }, base: 0, top: 10 }] as never);
    expect(c.rayDistance3d(4, 6, -5, 4, 6, 5)).toBeCloseTo(5);
    expect(c.rayDistance3d(4, 2, -5, 4, 2, 5)).toBeNull();
    c.removeTile('m');
    expect(c.rayDistance3d(4, 6, -5, 4, 6, 5)).toBeNull();
  });
});
