import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../../src/core/util';
import { F, TICK_MS, ZERO_STATE, decodeState, type NetState } from '../../src/multiplayer/protocol.mjs';
import { Sender } from '../../src/multiplayer/sender';
import { MAX_DELAY, RemoteTrack } from '../../src/multiplayer/smoothing';

type Motion = (ms: number) => { x: number; speed: number; heading?: number; vehicle?: number };

/** odesílatel (60 snímků/s) → rozesílka po 50 ms → příjemce; hodiny stran jsou posunuté o `skew` */
function run(motion: Motion, { latency = 0, jitter = 0, loss = 0, ms = 8000, skew = 1_000_000, fps = 60, maxDelay = MAX_DELAY, drop = (_t: number): boolean => false } = {}) {
  const random = mulberry32(7), sender = new Sender(), track = new RemoteTrack(maxDelay), paths: number[] = [];
  let server: NetState = ZERO_STATE.slice(), fresh = false, due = 0, dueDown = 0;
  const up: { at: number; bytes: Uint8Array }[] = [], down: { at: number; state: NetState }[] = [];
  const out: { t: number; x: number; heading: number; vehicle: number; truth: number }[] = [];
  let frame = 0;
  for (let t = 0; t <= ms; t++) {
    if (t >= (frame * 1000) / fps) {
      frame++;
      const m = motion(t), s = ZERO_STATE.slice();
      s[F.x] = Math.round(m.x * 100); s[F.speed] = Math.round(m.speed * 100); s[F.pose] = 1;
      s[F.heading] = m.heading ?? 0; s[F.vehicle] = m.vehicle ?? 0;
      const bytes = sender.next(s, t + skew);
      // spolehlivý přenos: ztracená zpráva přijde po opakování a zdrží všechny za ní
      const late = () => latency / 2 + (random() * jitter) / 2 + (random() < loss ? 200 + latency : 0);
      if (bytes) { due = Math.max(due, t + late()); up.push({ at: due, bytes }); }
    }
    while (up.length && up[0].at <= t) { server = decodeState(up.shift()!.bytes, server); fresh = true; }
    if (t % TICK_MS === 13 && fresh) {
      fresh = false;
      dueDown = Math.max(dueDown, t + latency / 2 + (random() * jitter) / 2 + (random() < loss ? 200 + latency : 0));
      down.push({ at: dueDown, state: server });
    }
    if (!drop(t)) while (down.length && down[0].at <= t) { const { state } = down.shift()!; paths.push(t - (state[F.t] - skew)); track.push(state, t); }
    if (t % 16 === 0) {
      const p = track.sample(t);
      if (p) out.push({ t, x: p.x, heading: p.heading, vehicle: p.vehicle, truth: motion(t).x });
    }
  }
  return { out, track, paths };
}
const drive: Motion = (ms) => ({ x: (ms / 1000) * 14, speed: 14 });
/** největší odchylka rychlosti zobrazeného pohybu od skutečné po ustálení (m/s) */
const wobble = (out: { t: number; x: number }[], v: number, from = 3000) => {
  let worst = 0;
  for (let i = 1; i < out.length; i++) if (out[i].t > from) worst = Math.max(worst, Math.abs((out[i].x - out[i - 1].x) / ((out[i].t - out[i - 1].t) / 1000) - v));
  return worst;
};

describe('vyhlazení pohybu ostatních', () => {
  for (const latency of [0, 100, 250]) {
    it(`auto 14 m/s se zpožděním ${latency} ms jede plynule a obraz je pozadu jen o cestu a malou rezervu`, () => {
      const { out, track } = run(drive, { latency });
      expect(wobble(out, 14)).toBeLessThan(1.5);
      const last = out.at(-1)!, lag = ((last.truth - last.x) / 14) * 1000;
      expect(lag).toBeGreaterThan(latency);
      expect(lag).toBeLessThan(latency + 200);
      expect(track.starved).toBeLessThanOrEqual(2);
    });
  }
  it('kolísání sítě zvětší rezervu, ale pohyb zůstane plynulý', () => {
    const calm = run(drive, { latency: 100 }), rough = run(drive, { latency: 100, jitter: 120, ms: 12_000 });
    expect(rough.track.delay).toBeGreaterThan(calm.track.delay + 40);
    expect(rough.track.delay).toBeLessThanOrEqual(MAX_DELAY);
    expect(wobble(rough.out, 14, 6000)).toBeLessThan(5);
    for (let i = 1; i < rough.out.length; i++) expect(rough.out[i].x).toBeGreaterThanOrEqual(rough.out[i - 1].x - 0.05);
  });
  // Provozní cíle z docs/VICE-HRACU.md: domýšlí se nejvýš 1 % pohybu při běžné a 5 % při špatné síti.
  for (const [name, net, share, behind] of [
    ['běžná síť: 60 ms, kolísání 30 ms, ztráta 0,1 %', { latency: 60, jitter: 30, loss: 0.001 }, 0.01, 450],
    ['špatná síť: 150 ms, kolísání 100 ms, ztráta 2 %', { latency: 150, jitter: 100, loss: 0.02 }, 0.05, 900],
  ] as const) it(`${name} se vejde do cílů a nikdo se nevrací`, () => {
    const { out, track } = run(drive, { ...net, ms: 60_000 });
    expect(track.shown.moving).toBeGreaterThan(50_000);
    expect(track.shown.guessed / track.shown.moving).toBeLessThan(share);
    for (const o of out) if (o.t > 6000) expect(((o.truth - o.x) / 14) * 1000).toBeLessThan(behind);
    for (let i = 1; i < out.length; i++) expect(out[i].x).toBeGreaterThanOrEqual(out[i - 1].x - 0.05);
  });
  it('strop rezervy 180 ms zkrátí chůzi vedle sebe na špatné síti pod 350 ms za cenu domýšlení', () => {
    const walk: Motion = (ms) => ({ x: (ms / 1000) * 1.4, speed: 1.4 }), net = { latency: 150, jitter: 100, loss: 0.02, ms: 60_000 };
    const measure = (maxDelay: number) => {
      const { out, track, paths } = run(walk, { ...net, maxDelay }), median = (a: number[]) => a.sort((p, q) => p - q)[a.length >> 1];
      const total = median(out.filter((o) => o.t > 6000).map((o) => ((o.truth - o.x) / 1.4) * 1000));
      return { total, buffer: total - median(paths), guessed: track.shown.guessed / track.shown.moving };
    };
    const now = measure(MAX_DELAY), short = measure(180);
    expect(now.buffer).toBeGreaterThan(now.total / 2); // většinu zpoždění dělá vyrovnávací paměť, ne síť
    expect(short.total).toBeLessThan(350);
    expect(short.guessed).toBeGreaterThan(now.guessed);
    expect(short.guessed).toBeLessThan(0.25);
  });
  it('pomalý odesílatel (8 snímků/s) nezpůsobí trhání', () => {
    const { out, track } = run(drive, { latency: 100, fps: 8, ms: 12_000 });
    expect(wobble(out, 14, 6000)).toBeLessThan(3);
    expect(track.delay).toBeGreaterThan(120);
  });
  it('po dlouhém stání se člověk rozejde naráz, ne plíživě přes celou přestávku', () => {
    const walk: Motion = (ms) => (ms < 5400 ? { x: 0, speed: 0 } : { x: ((ms - 5400) / 1000) * 1.4, speed: 1.4 });
    const { out } = run(walk, { latency: 100 });
    expect(Math.max(...out.filter((o) => o.t < 5400).map((o) => o.x))).toBe(0);
    expect(wobble(out, 1.4, 6000)).toBeLessThan(0.3);
  });
  it('po zastavení nepřejede cílové místo', () => {
    const stop: Motion = (ms) => (ms < 3000 ? { x: (ms / 1000) * 5, speed: 5 } : { x: 15, speed: 0 });
    const { out } = run(stop, { latency: 100 });
    expect(Math.max(...out.map((o) => o.x))).toBeLessThan(15.05);
    expect(out.at(-1)!.x).toBeCloseTo(15, 1);
  });
  it('při výpadku dat jen krátce pokračuje, zastaví se a pak se srovná', () => {
    const { out } = run(drive, { latency: 100, drop: (t) => t > 3000 && t < 4000 });
    const at = (t: number) => out.find((o) => o.t >= t)!.x;
    expect(at(3970) - at(3500)).toBeLessThan(0.5);
    expect(out.at(-1)!.truth - out.at(-1)!.x).toBeLessThan(14 * 0.65);
    for (let i = 1; i < out.length; i++) expect(out[i].x).toBeGreaterThanOrEqual(out[i - 1].x - 0.05);
  });
  it('přemístění a nástup do vozidla neprokládá', () => {
    const jump: Motion = (ms) => (ms < 3000 ? { x: 0, speed: 1 } : { x: 500, speed: 1, vehicle: 1 });
    const { out } = run(jump, { latency: 100 });
    for (const o of out) expect(o.x < 1 || o.x > 499).toBe(true);
    for (const o of out) expect(o.vehicle).toBe(o.x > 499 ? 1 : 0);
  });
  it('otáčení přes sever jde kratší cestou', () => {
    const turn: Motion = (ms) => ({ x: ms / 1000, speed: 1, heading: (4000 + Math.floor(ms / 20)) % 4096 });
    const { out } = run(turn);
    let last = out[0].heading;
    for (const o of out) {
      expect(Math.cos(o.heading - last)).toBeGreaterThan(0.99);
      last = o.heading;
    }
  });
  it('starší a zdvojený stav ignoruje a bez dat nic nevrací', () => {
    const track = new RemoteTrack(), s = ZERO_STATE.slice();
    expect(track.sample(0)).toBeNull();
    expect(track.silence(5)).toBe(Infinity);
    s[F.t] = 100; s[F.x] = 100;
    track.push(s, 10);
    const old = s.slice(); old[F.t] = 90; old[F.x] = 900;
    track.push(old, 20);
    expect(track.sample(500)!.x).toBe(1);
    expect(track.silence(60)).toBe(50);
  });
});

describe('odesílání', () => {
  const s = (x: number) => { const a = ZERO_STATE.slice(); a[F.x] = x; a[F.pose] = 1; return a; };
  const count = (state: (t: number) => NetState, from: number, to: number, sender = new Sender()) => {
    let n = 0;
    for (let t = from; t < to; t += 16) if (sender.next(state(t), t)) n++;
    return n;
  };
  it('za pohybu nejvýš 20 zpráv za sekundu, v klidu jedna', () => {
    expect(count((t) => s(t), 1000, 6000)).toBeLessThanOrEqual(101);
    expect(count((t) => s(t), 1000, 6000)).toBeGreaterThan(90);
    expect(count(() => s(5), 1000, 6000)).toBeLessThanOrEqual(6);
  });
});
