// Sněhový pluh (#200): radlice sahá na vozovku, spouští se jen před neodhrnutým úsekem a nechává za sebou odhrnutý pruh.
import { beforeEach, describe, expect, it } from 'vitest';
import { BLADE_GAP, BLADE_TIME, BLADE_UP, bladeHeight, moveBlade, workAhead, type Span, type WorkSegment } from '../../src/activities/maintenanceLogic';
import { bladeGeometry } from '../../src/vehicles/maintenanceModel';
import { sanitizeMaintenance } from '../../src/save/maintenanceSave';
import { AwaySnow, PLOUGH_MAX, ploughUniforms, PloughTrack, snowedOver } from '../../src/world/ploughTrack';

const seg: WorkSegment = { step: 0, x: 0, z: 0, dx: 1, dz: 0, radius: 2, length: 50, offset: 0 };

describe('radlice', () => {
  it('spodní hrana je v počátku a při práci 0–1 cm nad vozovkou', () => {
    for (const lod of [0, 1] as const) {
      const g = bladeGeometry(lod); g.computeBoundingBox();
      expect(g.boundingBox!.min.y).toBeCloseTo(0);
      expect(g.getAttribute('aWheel').count).toBe(g.getAttribute('position').count);
    }
    expect(bladeHeight(0)).toBe(BLADE_GAP);
    expect(BLADE_GAP).toBeLessThanOrEqual(0.01);
    expect(bladeHeight(1)).toBeCloseTo(BLADE_UP);
  });
  it('dolů i nahoru jede plynule asi 2 s', () => {
    let t = 1, last = bladeHeight(1), time = 0;
    while (t > 0) { t = moveBlade(t, true, 0.05); time += 0.05; const h = bladeHeight(t); expect(last - h).toBeGreaterThanOrEqual(0); expect(last - h).toBeLessThan(0.012); last = h; }
    expect(time).toBeCloseTo(BLADE_TIME, 1);
    expect(moveBlade(0.99, false, 1)).toBe(1);
  });
  it('spustí se před neodhrnutým úsekem, na hotovém, v protisměru a mimo trasu ne', () => {
    const none: Span[][] = [[]], half: Span[][] = [[[0, 25]]];
    expect(workAhead([seg], none, { x: 5, z: 1 }, 1, 0, 6)).toBe(0);
    expect(workAhead([seg], none, { x: -10, z: 1 }, 1, 0, 6)).toBe(-1);
    expect(workAhead([seg], none, { x: -4, z: 1 }, 1, 0, 6)).toBe(0);
    expect(workAhead([seg], none, { x: 5, z: 1 }, -1, 0, 6)).toBe(-1);
    expect(workAhead([seg], none, { x: 5, z: 4 }, 1, 0, 6)).toBe(-1);
    expect(workAhead([seg], half, { x: 5, z: 1 }, 1, 0, 6)).toBe(-1);
    expect(workAhead([seg], half, { x: 21, z: 1 }, 1, 0, 6)).toBe(0);
  });
});

describe('pruh po pluhu', () => {
  let track: PloughTrack;
  const eye = { x: 0, z: 0 }, n = () => ploughUniforms.uPloughN.value;
  beforeEach(() => { track = new PloughTrack(); track.clear(); });
  it('rovná jízda je jediná úsečka ve směru jízdy, zatáčka víc', () => {
    for (let x = 0; x <= 40; x += 0.2) track.add(x, 0);
    track.update(0, 0, true, eye);
    expect(n()).toBe(1);
    const s = ploughUniforms.uPlough.value[0];
    expect(s.x).toBe(0); expect(s.z).toBeGreaterThan(39); expect(s.w).toBe(0);
    for (let a = 0; a <= 1.57; a += 0.02) track.add(40 + 12 * Math.sin(a), 12 - 12 * Math.cos(a));
    track.update(0, 0, true, eye);
    expect(n()).toBeGreaterThan(3); expect(n()).toBeLessThan(14);
    for (let i = 1; i < track.swaths.length; i++) expect(Math.hypot(track.swaths[i].ax - track.swaths[i - 1].bx, track.swaths[i].az - track.swaths[i - 1].bz)).toBeLessThan(0.01);
  });
  it.each([12, 50, 100, 200, 400])('v oblouku o poloměru %i m leží pruh pod radlicí a uniformy stačí na 60 m dráhy', (R) => {
    for (const step of [0.07, 0.13, 0.5]) {
      track.clear();
      const path: [number, number][] = [];
      for (let d = 0; d <= Math.min(120, 5 * R); d += step) { const p: [number, number] = [R * Math.sin(d / R), R - R * Math.cos(d / R)]; path.push(p); track.add(...p); }
      const worst = Math.max(...path.slice(0, -Math.ceil(0.5 / step)).map(([x, z]) => Math.min(...track.swaths.map((s) => {
        const ex = s.bx - s.ax, ez = s.bz - s.az, t = Math.max(0, Math.min(1, ((x - s.ax) * ex + (z - s.az) * ez) / Math.max(1e-9, ex * ex + ez * ez)));
        return Math.hypot(x - s.ax - ex * t, z - s.az - ez * t);
      }))));
      expect(worst).toBeLessThan(0.12);
      const length = track.swaths.reduce((m, s) => m + Math.hypot(s.bx - s.ax, s.bz - s.az), 0);
      expect(length / track.swaths.length * PLOUGH_MAX).toBeGreaterThan(60);
    }
  });
  it('zvednutá radlice a skok polohy pruh přeruší', () => {
    track.add(0, 0); track.add(2, 0); track.lift(); track.add(4, 0); track.add(5, 0); track.add(60, 0);
    expect(track.swaths.map((s) => [s.ax, s.bx])).toEqual([[0, 2], [4, 5], [60, 60]]);
  });
  it('nový sníh pruh zakryje a s roztátým sněhem zmizí', () => {
    track.add(0, 0); track.add(2, 0); track.lift();
    track.update(750, 1, true, eye);
    expect(ploughUniforms.uPloughK.value[0]).toBeCloseTo(0.5);
    track.update(800, 1, true, eye);
    expect(n()).toBe(0);
    track.add(0, 0); track.add(2, 0); track.update(0, 0, false, eye);
    expect(track.swaths.length).toBe(0);
  });
  it('shader dostane nejvýš daný počet nejbližších úseček', () => {
    for (let i = 0; i < 60; i++) { track.add(i, i * 3); track.add(i + 1, i * 3); track.lift(); }
    track.update(0, 0, true, eye);
    expect(n()).toBe(PLOUGH_MAX);
    expect(ploughUniforms.uPlough.value[0].y).toBe(0);
  });
});

describe('pruh v uložené pozici', () => {
  const eye = { x: 0, z: 0 };
  it('přežije uložení i s tím, kolik na něj napadlo', () => {
    const track = new PloughTrack();
    track.add(0, 0); track.add(20.123, 0); track.lift();
    track.update(300, 1, true, eye);
    const plough = { at: 1.8e9, swaths: track.save() };
    expect(plough.swaths).toEqual([]); // skok přes 3 m je nový začátek, ne odhrnutý úsek
    for (let x = 0; x <= 20; x += 0.5) track.add(x, 0);
    track.update(300, 1, true, eye);
    plough.swaths = track.save();
    const saved = sanitizeMaintenance(JSON.parse(JSON.stringify({ plough })))!.plough!;
    expect(saved).toEqual(plough);
    const next = new PloughTrack();
    next.load(saved.swaths);
    next.update(0, 0, true, eye);
    expect(ploughUniforms.uPloughN.value).toBe(1);
    expect(ploughUniforms.uPloughK.value[0]).toBeCloseTo(0.8);
    expect(ploughUniforms.uPlough.value[0].toArray()).toEqual([0, 0, 20, 0]);
    next.bury(0.8); next.update(0, 0, true, eye);
    expect(ploughUniforms.uPloughN.value).toBe(0);
  });
  it('sníh z doby mimo simulaci nezasype pruh odhrnutý až po načtení', () => {
    const track = new PloughTrack();
    track.load([0, 0, 20, 0, 0]);
    for (let x = 0; x <= 20; x += 0.5) track.add(x, 5);
    track.bury(1); // historie sněžení dorazila, až když řidič znovu odhrnoval
    track.update(0, 0, true, eye);
    expect(ploughUniforms.uPloughN.value).toBe(1);
    expect(ploughUniforms.uPlough.value[0].toArray()).toEqual([0, 5, 20, 5]);
    expect(track.save()).toEqual([0, 5, 20, 5, 0]);
  });
  it('neplatný záznam se zahodí a zbytek uložení zůstane', () => {
    const last = { stars: 4, pay: 19, fraction: 0.96, seconds: 85 };
    for (const swaths of [[], [1, 2, 3], [0, 0, 1e9, 0, 0], [0, 0, 5, 0, 2], [0, 0, 5, 0, null], Array(805).fill(0)])
      expect(sanitizeMaintenance({ last, plough: { at: 5, swaths } })).toEqual({ last, shift: undefined });
  });
  it('sněžení mimo simulaci pruh zakryje, starší ani pozdější se nepočítá', () => {
    const hour = (snow: number, cover?: number) => ({ hours: 1, snow, rain: 0, temp: -2, ...(cover === undefined ? {} : { cover }) });
    expect(snowedOver([hour(1), hour(0), hour(0)], 2, 0)).toBe(0);
    expect(snowedOver([hour(0), hour(0), hour(1)], 3, 1)).toBe(0);
    expect(snowedOver([hour(0), hour(0.1), hour(0)], 3, 0)).toBeCloseTo(0.24);
    expect(snowedOver([hour(0), hour(1), hour(0)], 3, 0)).toBe(1);
    // naměřené srážky: 0,02 mm/h je síla sněžení 0,1
    expect(snowedOver([hour(0.01, 0.6)], 1, 0)).toBeCloseTo(0.24);
    expect(snowedOver([hour(0, 0.6), hour(0, 0), hour(0, 0.4)], 3, 0)).toBe(1);
  });
  it('historie, která dorazí dřív, než naroste vykreslená pokrývka, pruh nesmaže a přičte se jednou', () => {
    const track = new PloughTrack(), hour = { hours: 1, snow: 0.01, rain: 0, temp: -2, cover: 0.6 };
    track.load([0, 0, 20, 0, 0]);
    const away = new AwaySnow(0, 3600);
    expect(away.settle(track, [], 3600, false, 0)).toBe('hide');
    expect(away.savedAt(3601)).toBe(0);
    expect(away.settle(track, [hour], 3600, false, 0.6)).toBe('hide'); // data jsou tu, sníh se teprve dokresluje
    expect(away.settle(track, [hour], 3601, false, 0.6)).toBe('hide');
    expect(track.save()[4]).toBeCloseTo(0.24);
    expect(away.savedAt(3601)).toBe(3601);
    expect(away.settle(track, [hour], 3605, true, 0.6)).toBe('done');
    track.update(0, 0, true, eye);
    expect(ploughUniforms.uPloughN.value).toBe(1);
    expect(ploughUniforms.uPloughK.value[0]).toBeCloseTo(0.76);
  });
  it('když venku podle měření sníh neleží, čekání skončí a pruh zmizí', () => {
    const track = new PloughTrack();
    track.load([0, 0, 20, 0, 0]);
    expect(new AwaySnow(0, 3600).settle(track, [{ hours: 1, snow: 0, rain: 0, temp: 4, cover: 0 }], 3600, false, 0)).toBe('done');
    expect(track.save()).toEqual([]);
  });
});
