// Most pod Vyšehradem: 20 km/h a jeden vlak (#1701).
import { describe, expect, it } from 'vitest';
import { Polyline } from '../../src/core/util';
import { drive, MAX_V, type Mover } from '../../src/transit/transitMotion';
import { VytonBridge, VYTON_V, vytonZone, type Zone } from '../../src/transit/vytonTrains';
import { vytonSection } from '../../src/world/vytonProfile';

const line = (from: number, to: number) => {
  const p: number[] = [];
  for (let k = 0; k <= 60; k++) { const x = from + ((to - from) * k) / 60; p.push(x, vytonSection(x).z + 2.3); }
  return new Polyline(p);
};
const east = line(-1200, 0), west = line(0, -1200);
const train = (track: Polyline, s: number, speed = MAX_V.train): Mover =>
  ({ line: { track, stopS: [0, track.length] }, kind: 'train', s, speed, dwell: 0, next: 1, stoppedAt: -1, length: 80 });

function run(trains: Mover[], seconds: number, step = 0.1) {
  const running = new Set(trains), bridge = new VytonBridge<Mover>((t) => running.has(t));
  const zones = trains.map((t) => vytonZone(t.line.track) as Zone);
  let together = 0, fastest = 0;
  for (let t = 0; t < seconds; t += step) {
    trains.forEach((car, i) => {
      if (!running.has(car)) return;
      const { speed, hold } = bridge.limit(car, zones[i]);
      if (drive(car, step, hold, false, speed) === 'end') running.delete(car);
    });
    const on = trains.filter((c, i) => c.s > zones[i][0] && c.s - c.length < zones[i][1]);
    together = Math.max(together, on.length);
    for (const c of on) fastest = Math.max(fastest, c.speed);
  }
  return { together, fastest, left: running.size };
}

describe('vlaky na mostě pod Vyšehradem', () => {
  it('úsek mostu najde v obou směrech a jinde ne', () => {
    for (const track of [east, west]) {
      const [from, to] = vytonZone(track)!;
      expect(to - from).toBeGreaterThan(200);
      expect(to - from).toBeLessThan(230);
    }
    expect(vytonZone(new Polyline([-1200, 0, 0, 0]))).toBeNull();
  });

  it('proti sobě jedoucí vlaky projedou po jednom a nejvýš 20 km/h', () => {
    const r = run([train(east, 100), train(west, 100)], 600);
    expect(r.together).toBe(1);
    expect(r.fastest).toBeLessThanOrEqual(VYTON_V + 0.2);
    expect(r.left).toBe(0);
  });

  it('vlak vzadu nezablokuje ten před sebou', () => {
    const [from] = vytonZone(east)!;
    const back = train(east, from - 250, 0), front = train(east, from - 100, 0);
    const bridge = new VytonBridge<Mover>(() => true), zone = vytonZone(east)!;
    expect(bridge.limit(back, zone).hold).toBe(Infinity);
    expect(bridge.limit(front, zone).hold).toBe(Infinity);
  });
});
