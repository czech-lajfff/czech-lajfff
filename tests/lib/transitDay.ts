// Den provozu MHD nad skutečnými trasami: stejný pohyb a odstupy jako v Transit.ts, bez scény a hráče.
import { Polyline, mulberry32 } from '../../src/core/util';
import type { TransitData } from '../../src/data/types';
import { articulatedBus, TRAM_TYPES } from '../../src/transit/models';
import { variantActive } from '../../src/transit/schedule';
import { tramTrack } from '../../src/transit/tramTrack';
import { trainTrack } from '../../src/transit/railPaths';
import { roadBoxes, roadTrack } from '../../src/transit/laneShift';
import { drive, stopsAlong, type CarKind, type Mover } from '../../src/transit/transitMotion';
import { TransitSpacing, type Spaced } from '../../src/transit/transitSpacing';

interface Car extends Mover { id: string; line: Mover['line'] & Spaced['line']; on: boolean; trips: number; began: number; cycle: number; free: number; late: number[]; variant: { span?: [number, number]; runSec: number } }
const KIND: Record<string, CarKind> = { tram: 'tram', bus: 'bus', trolleybus: 'trolleybus', rail: 'train' };

/** doba jízdy z konečné na konečnou, když vozu nikdo nestojí v cestě (s) */
function freeRun(track: Polyline, stopS: number[], kind: CarKind, length: number, dt: number): number {
  const car: Mover = { line: { track, stopS }, kind, s: 0, speed: 0, dwell: 0, next: 0, stoppedAt: -1, length };
  for (let t = dt; ; t += dt) {
    if (car.dwell > 0) car.dwell -= dt;
    else if (drive(car, dt) === 'end') return t;
  }
}
const at = (sorted: number[], q: number) => Math.round(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))] ?? 0);

export function simulate(data: TransitData, o: { from: number; to: number; dt: number; spacing: boolean; onTick?: (cars: Car[], t: number, space: TransitSpacing<Car>) => void; onHit?: (a: Car, b: Car, t: number, space: TransitSpacing<Car>) => void }) {
  const cars: Car[] = [], rnd = mulberry32(99), space = new TransitSpacing<Car>();
  for (const r of data.routes) {
    const kind = KIND[r.mode];
    if (!kind) continue;
    for (const v of r.variants) {
      if (v.shape.length < 4) continue;
      const track = new Polyline(kind === 'train' ? trainTrack(r, v).p : kind === 'tram' ? tramTrack(r, v) : roadTrack(r, v));
      const stopS = stopsAlong(track, v.stops), n = kind === 'train' ? 1 : Math.max(1, Math.min(kind === 'tram' ? 3 : 2, Math.round(track.length / 6.8 / Math.max(120, v.headwaySec))));
      const length = kind === 'tram' ? TRAM_TYPES.articulated.length : kind === 'train' ? 79 : kind === 'trolleybus' || articulatedBus(r.short) ? 17.8 : 12;
      for (let i = 0; i < n; i++) {
        const s = (i + rnd() * 0.5) * track.length / n, next = stopS.findIndex((x) => x > s - 1);
        cars.push({ id: `${r.short} ${v.headsign}`, line: { track, stopS, boxes: roadBoxes(r, v) }, kind, s, speed: 0, dwell: 0, next: next < 0 ? stopS.length : next, stoppedAt: -1, length, on: false, trips: 0, began: -1, cycle: v.headwaySec * n, free: freeRun(track, stopS, kind, length, o.dt), late: [], variant: v });
      }
    }
  }
  const pairs = new Map<string, number>(), stuck: string[] = [];
  let overlap = 0, atStop = 0, seen = 0, t = o.from * 3600, probe = 0, longest = 0, blocked = 0, driving = 0;
  for (; t < o.to * 3600; t += o.dt) {
    for (const c of cars) {
      const active = variantActive(c.variant, t % 86400) ?? true;
      if (!active && c.on && (c.s === 0 || c.s >= c.line.track.length)) { c.on = false; space.remove(c); }
      if (!c.on) {
        if (!active || o.spacing && (c.s === 0 && c.began >= 0 && t - c.began < c.cycle || !space.free(c))) continue;
        c.on = true; if (c.s === 0) c.began = t; else c.began = -1; if (o.spacing) space.add(c);
      }
      driving += o.dt;
      if (c.dwell > 0) { c.dwell -= o.dt; if (c.dwell <= 0) c.stoppedAt = -1; continue; }
      const w = space.waited(c);
      if (w > 0) blocked += o.dt;
      if (w > longest) longest = w;
      if (w > 300 && stuck.length < 40 && !stuck.some((s) => s.startsWith(c.id))) stuck.push(`${c.id} ${(t / 3600).toFixed(2)} h ${c.line.track.sample(c.s).slice(0, 2).map(Math.round).join(';')}`);
      const back = o.spacing ? space.backs(c, o.dt) : 0;
      if (back) { c.s -= back; c.speed = 0; continue; }
      if (drive(c, o.dt, space.hold(c), space.queued(c)) === 'end') { c.trips++; if (c.began >= 0) c.late.push(Math.max(0, t - c.began - c.free)); if (!o.spacing) c.began = t; c.s = 0; c.next = 0; c.speed = 0; if (o.spacing) { c.on = false; space.remove(c); } }
    }
    if (o.spacing) space.update(o.dt);
    o.onTick?.(cars, t, space);
    if ((probe += o.dt) < 5) continue;
    probe = 0;
    // překryv: osa jednoho vozu blíž než 2,2 m od osy druhého
    const on = cars.filter((c) => c.on), body = on.map((c) => { const f = Math.max(c.s, c.length / 2), p: number[] = []; for (let d = 0; d <= c.length; d += c.length / Math.ceil(c.length / 2)) { const s = f - d, [x, z, h] = c.line.track.sample(s), k = Math.min(0, s); p.push(x + Math.sin(h) * k, z + Math.cos(h) * k); } return p; });
    seen += on.length;
    for (let i = 0; i < on.length; i++) for (let j = i + 1; j < on.length; j++) {
      const a = body[i], b = body[j];
      if ((on[i].kind === 'train') !== (on[j].kind === 'train') || Math.hypot(a[0] - b[0], a[1] - b[1]) > on[i].length + on[j].length) continue;
      let hit = false;
      for (let k = 0; k < a.length && !hit; k += 2) for (let m = 0; m < b.length; m += 2) if ((a[k] - b[m]) ** 2 + (a[k + 1] - b[m + 1]) ** 2 < 2.2 ** 2) { hit = true; break; }
      if (hit) { overlap += 2; if (on[i].dwell > 0 || on[j].dwell > 0) atStop += 2; o.onHit?.(on[i], on[j], t, space); const key = `${on[i].id} × ${on[j].id} @${Math.round(a[0] / 50) * 50};${Math.round(a[1] / 50) * 50}`; pairs.set(key, (pairs.get(key) ?? 0) + 1); }
    }
  }
  const late = cars.flatMap((c) => c.late).sort((a, b) => a - b), lines = new Map<string, number[]>();
  for (const c of cars) if (c.late.length) lines.set(c.id, [...(lines.get(c.id) ?? []), ...c.late]);
  const worst = [...lines].map(([id, l]) => [id, at(l.sort((a, b) => a - b), 0.5)] as const).sort((a, b) => b[1] - a[1]);
  return { zpozdeniJizdy: { jizd: late.length, median: at(late, 0.5), p95: at(late, 0.95), nejhorsi: at(late, 1), linkyMedian: worst.slice(0, 6).map(([id, s]) => `${id} ${s} s`) }, prekryvZastavka: +(atStop / Math.max(1, seen)).toFixed(5), prekryvJizda: +((overlap - atStop) / Math.max(1, seen)).toFixed(5), kruhu: space.rings, projetiSkrz: space.passes, couvani: space.retreats, vozu: cars.length, najednou: Math.round(seen / Math.max(1, (o.to - o.from) * 720)), prekryvPodil: +(overlap / Math.max(1, seen)).toFixed(5), cekaniPodil: +(blocked / driving).toFixed(4), nejdelsiCekani: +longest.toFixed(0),
    jizd: cars.reduce((n, c) => n + c.trips, 0), bezJizdy: cars.filter((c) => !c.trips).length, stojiPres300s: stuck, dvojice: [...pairs].sort((a, b) => b[1] - a[1]).slice(0, 25).map(([k, n]) => `${n}× ${k}`) };
}
