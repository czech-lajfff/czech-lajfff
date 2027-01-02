// Letiště pěšky: dveře terminálu na obrysu, pás dráhy a vytlačení z něj, volné stání, provoz na dráze 06/24.
import { describe, it, expect, vi } from 'vitest';
import { Airport } from '../../src/airport/Airport';
import { nearestOnRing, terminalDoor, runwayStrips, inStrip, pushOutOfStrip, nearestStand } from '../../src/airport/ground';
import { RunwayTraffic, TRAFFIC_GAP } from '../../src/airport/traffic';
import type { AirportBuilding, RunwayRec } from '../../src/data/regionTypes';

const square = [0, 0, 10, 0, 10, 10, 0, 10];

describe('dveře terminálu', () => {
  it('nejbližší bod obrysu a vnější normála (obě orientace obrysu)', () => {
    for (const ring of [square, [0, 10, 10, 10, 10, 0, 0, 0]]) {
      const q = nearestOnRing(ring, 5, -3);
      expect(q.x).toBeCloseTo(5, 6);
      expect(q.z).toBeCloseTo(0, 6);
      expect(q.nz).toBeCloseTo(-1, 6);
      const r = nearestOnRing(ring, 14, 4);
      expect(r.nx).toBeCloseTo(1, 6);
    }
  });
  it('dveře jen na terminálu, místo před nimi venku', () => {
    const b: AirportBuilding[] = [
      { p: [20, 0, 30, 0, 30, 10, 20, 10], h: 8, k: 'hangar' },
      { p: square, h: 15, k: 'terminal' },
    ];
    const d = terminalDoor(b, 25, 5)!;
    expect(d.x).toBeCloseTo(10, 6);
    expect(d.sx).toBeCloseTo(12, 6);
    expect(d.sz).toBeCloseTo(5, 6);
    expect(terminalDoor([b[0]], 0, 0)).toBeNull();
  });
});

const runway: RunwayRec = { ref: '06/24', w: 45, length: 3000, ends: [{ id: '06', x: -3000, z: 0, course: Math.PI / 2 }, { id: '24', x: 0, z: 0, course: Math.PI * 1.5 }] };

describe('pás dráhy', () => {
  const [s] = runwayStrips([runway], 25, 100);
  it('pás = dráha + okraj, přesah za prahy', () => {
    expect(inStrip(s, -1500, 40)).toBe(true);
    expect(inStrip(s, -1500, 50)).toBe(false);
    expect(inStrip(s, 80, 0)).toBe(true);
    expect(inStrip(s, 130, 0)).toBe(false);
  });
  it('vytlačení k nejbližšímu okraji', () => {
    const a = pushOutOfStrip(s, -1500, 40);
    expect(a.x).toBeCloseTo(-1500, 6);
    expect(a.z).toBeGreaterThan(47.4);
    expect(inStrip(s, a.x, a.z)).toBe(false);
    const b = pushOutOfStrip(s, -1500, -10);
    expect(b.z).toBeLessThan(-47.4);
    const c = pushOutOfStrip(s, 90, 5);
    expect(c.x).toBeGreaterThan(100);
    expect(inStrip(s, c.x, c.z)).toBe(false);
    expect(pushOutOfStrip(s, 0, 500)).toEqual({ x: 0, z: 500 });
  });
  it('volné stání do dané vzdálenosti', () => {
    const stands = [{ x: 0, z: 0, h: 0 }, { x: 40, z: 0, h: 0 }, { x: 200, z: 0, h: 0 }];
    expect(nearestStand(stands, 5, 0, 90)).toBe(stands[0]);
    expect(nearestStand(stands, 5, 0, 90, [{ x: 1, z: 0 }])).toBe(stands[1]);
    expect(nearestStand(stands, 150, 0, 30)).toBeNull();
  });
});

describe('provoz na dráze 06/24', () => {
  const run = (tr: RunwayTraffic, sec: number, hold = false) => { for (let i = 0; i < sec * 10; i++) tr.update(0.1, hold); };
  it('přistání na 24: přiblížení, dosednutí za prahem, dojezd; pak vzlet', () => {
    const tr = new RunwayTraffic(runway, () => 5);
    expect(tr.active).toBe(false);
    run(tr, 21);
    expect(tr.phase).toBe('approach');
    expect(tr.x).toBeGreaterThan(0); // před prahem 24 (východně)
    expect(tr.y).toBeGreaterThan(5);
    run(tr, 30);
    expect(tr.active).toBe(true);
    let landed = false, maxS = 0;
    for (let i = 0; i < 1200 && tr.phase !== 'wait'; i++) { tr.update(0.1, false); if (tr.phase === 'rollout') { landed = true; expect(tr.y).toBe(5); } maxS = Math.max(maxS, tr.s); }
    expect(landed).toBe(true);
    expect(maxS).toBeLessThan(runway.length);
    expect(tr.timer).toBe(TRAFFIC_GAP);
    run(tr, TRAFFIC_GAP + 1);
    expect(['lineup', 'takeoff']).toContain(tr.phase);
    run(tr, 60);
    expect(['climb', 'wait']).toContain(tr.phase);
  });
  it('čeká, dokud je dráha blokovaná; daleké přiblížení přeruší', () => {
    const tr = new RunwayTraffic(runway, () => 5);
    run(tr, 40, true);
    expect(tr.phase).toBe('wait');
    run(tr, 1);
    expect(tr.phase).toBe('approach');
    tr.update(0.1, true);
    expect(tr.phase).toBe('goaround');
    expect(tr.active).toBe(false);
  });
});

describe('pronájem letadla', () => {
  it('nepřesune hráče ani neobnoví letadlo mimo venkovní pěší režim nebo po odchodu během zatmívání', () => {
    let runFade!: () => void;
    const spawn = vi.fn();
    const enter = vi.fn();
    const resetRental = vi.fn();
    const ctx = {
      outdoors: false,
      player: { mode: 'foot', spawn },
      hud: { notify: vi.fn() },
      input: { bindings: {} },
      fade: (cb: () => void) => { runFade = cb; return Promise.resolve(); },
    };
    const vehicles = { enter, current: null };
    const rental = { pos: { x: 10, z: 20 }, occupied: false };
    const airport = Object.assign(Object.create(Airport.prototype), { ctx, vehicles, rental, resetRental }) as Airport;

    airport.rentPlane();
    expect(resetRental).not.toHaveBeenCalled();
    expect(spawn).not.toHaveBeenCalled();

    ctx.outdoors = true;
    airport.rentPlane();
    expect(resetRental).not.toHaveBeenCalled();
    ctx.player.mode = 'cutscene';
    runFade();
    expect(resetRental).not.toHaveBeenCalled();
    expect(spawn).not.toHaveBeenCalled();
    expect(enter).not.toHaveBeenCalled();

    ctx.player.mode = 'foot';
    airport.rentPlane();
    runFade();
    expect(resetRental).toHaveBeenCalledOnce();
    expect(spawn).toHaveBeenCalledWith(14, 20);
    expect(enter).toHaveBeenCalledWith(rental);
  });

  it('rada ke vzletu patří k vozidlu, po výstupu tedy zmizí s ostatními', () => {
    const notify = vi.fn(), rental = { pos: { x: 10, z: 20 }, occupied: false };
    const vehicles = { current: null as unknown, enter(v: unknown) { this.current = v; } };
    const ctx = { outdoors: true, player: { mode: 'foot', spawn() {} }, hud: { notify }, input: { bindings: {} }, fade: (cb: () => void) => { cb(); return Promise.resolve(); } };
    (Object.assign(Object.create(Airport.prototype), { ctx, vehicles, rental, resetRental() {} }) as Airport).rentPlane();
    expect(notify).toHaveBeenCalledWith(expect.any(String), 'info', 9000, 'vehicle-hint');
  });
});
