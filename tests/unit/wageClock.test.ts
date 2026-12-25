import { describe, expect, it, vi } from 'vitest';
import { Jobs } from '../../src/activities/jobs/Jobs';
import { JOBS, type Job } from '../../src/activities/jobs/shift';
import { wageLine } from '../../src/activities/wage';
import type { GameCtx } from '../../src/core/ctx';
import { GameTime } from '../../src/core/GameTime';
import { ensureLanguage, setLanguage } from '../../src/i18n';
import { ambulanceRating } from '../../src/missions/emsDispatch';
import { MissionRunner } from '../../src/missions/MissionRunner';
import { InspectorJob } from '../../src/transit/InspectorJob';

/** Hodiny a krok simulace jako v `Game.frame`: krok je nejvýš 0,05 s, hodiny jdou podle skutečnosti. */
function clock(fps: number) {
  let ms = Date.UTC(2026, 11, 26, 9, 0, 0); // sobota 10 h v Praze
  const time = new GameTime(undefined, () => ms);
  const run = (seconds: number, update: (dt: number) => void) => {
    for (let i = 0; i < Math.round(seconds * fps); i++) {
      ms += 1000 / fps;
      const dt = Math.min(0.05, 1 / fps);
      time.update(dt);
      update(dt);
    }
  };
  return { time, run, skip: (seconds: number) => { ms += seconds * 1000; } };
}

/** `MZDA=pred` změří starý výpočet, u kterého čas prací šel krokem simulace */
const PRED = process.env.MZDA === 'pred';

function walking(job: Job, fps: number) {
  const c = clock(fps), offers: { action(): void }[] = [], earned: [number, string][] = [];
  const pos = { x: 0, z: 0 }, player = { pos, speed: 0 };
  const ctx = { time: c.time, canTravel: true, player, hud: { notify: vi.fn() },
    economy: { earn: (n: number, label: string) => { earned.push([n, label]); } },
    offerInteraction: (o: { action(): void }) => { offers.push(o); } };
  const map: { waypoint: { quiet?: boolean; label: string } | null } = { waypoint: null };
  const jobs = new Jobs(ctx as unknown as GameCtx, { extraApps: [], toggle: vi.fn() } as never, map as never, () => false);
  const run = (s: number) => c.run(s, (dt) => jobs.update(PRED ? dt : c.time.step));
  const go = (n: number) => { [pos.x, pos.z] = JOBS[job].route[n]; };
  const work = () => { offers.length = 0; run(0.4); offers.at(-1)!.action(); };
  jobs.act('jobs-start', job);
  return { ...c, ctx, jobs, map, run, go, work, earned, player };
}

/** celý okruh: dojití na první místo, čtyři úkony a mezi nimi `leg` sekund chůze */
function round(job: Job, fps: number, leg: number): [number, string, number] {
  let seconds = 3 * leg;
  const g = walking(job, fps);
  g.player.speed = 1.4;
  g.player.pos.x = 9999;
  g.run(60); // cesta na první místo se neplatí
  for (let i = 0; i < 4; i++) {
    g.go(i);
    if (i) g.run(leg);
    g.work();
    const done = () => (g.jobs.shift?.done ?? 4) > i;
    let s = 0;
    while (!done() && s < 2000) { g.run(0.2); s += 0.2; }
    seconds += s + 0.4;
  }
  expect(g.jobs.shift).toBeNull();
  return [...g.earned[0], seconds];
}

function inspector(fps: number, seconds: number): number {
  const c = clock(fps), earn = vi.fn();
  const ctx = { time: c.time, canTravel: true, hud: { notify: vi.fn(), setMission: vi.fn(), dialog: vi.fn() }, economy: { earn }, offerInteraction: vi.fn() };
  const transit = { onRide: [], riding: null as unknown, attend: vi.fn() };
  const job = new InspectorJob(ctx as unknown as GameCtx, transit as never, { passengers: () => [] } as never, {} as never,
    { busy: () => false, otherWork: () => false, rank: () => 1, record: vi.fn(), closePhone: vi.fn(), save: vi.fn() });
  job.start();
  transit.riding = { kind: 'tram' };
  c.run(seconds / 2, (dt) => job.update(dt, c.time.step));
  transit.riding = null; // přechod do dalšího vozu
  c.run(seconds / 2, (dt) => job.update(dt, c.time.step));
  job.shift!.checked = 4;
  job.end();
  return earn.mock.calls[0][0];
}

describe('zastavené hodiny', () => {
  it('drží denní dobu, práce ale běží krokem simulace', () => {
    const c = clock(30), before = c.time.abs;
    c.time.paused = true;
    let worked = 0;
    c.run(3, () => { worked += c.time.step; });
    expect(worked).toBeCloseTo(3);
    expect(c.time.abs).toBe(before);
    c.time.paused = false;
    c.run(1, () => { worked += c.time.step; });
    expect(worked).toBeGreaterThan(3.9);
    expect(worked).toBeLessThan(7.5);
  });
});

describe('hodinová mzda jde podle hodin, ne podle snímků', () => {
  it.each([['leaflets', 230], ['upkeep', 90], ['windows', 60], ['stall', 20]] as const)('%s: 60 a 5 snímků za sekundu dají stejnou výplatu', (job, leg) => {
    const fast = round(job, 60, leg), slow = round(job, 5, leg);
    const due = (r: typeof fast) => JOBS[job].rate * r[2] / 3600;
    if (process.env.MZDA) for (const [fps, r] of [[60, fast], [5, slow]] as const) console.log(`MZDA ${job} ${fps} fps: ${Math.round(r[2])} s skutečně, výplata ${r[0]} Kč, náleží ${due(r).toFixed(1)} Kč`);
    if (PRED) return;
    expect(Math.abs(fast[0] - slow[0])).toBeLessThanOrEqual(1);
    expect(Math.abs(slow[0] - due(slow))).toBeLessThanOrEqual(1);
    expect(slow[1].replace(/\u00a0/g, ' ')).toContain(`${JOBS[job].rate} Kč/h`);
  });

  it('revizor: hodina i tři minuty se platí stejně', () => {
    for (const [seconds, due] of [[180, 13], [580, 41]]) {
      const fast = inspector(60, seconds), slow = inspector(5, seconds);
      if (process.env.MZDA) console.log(`MZDA revizor ${seconds} s: 60 fps ${fast} Kč, 5 fps ${slow} Kč, náleží ${due} Kč`);
      if (PRED) continue;
      expect(Math.abs(fast - slow)).toBeLessThanOrEqual(1);
      expect(Math.abs(slow - due)).toBeLessThanOrEqual(1);
    }
  });

  it('výjezd: odpočet na místě i mzda jdou podle hodin, lhůta jízdy podle simulace', () => {
    const drive = (fps: number) => {
      const c = clock(fps), at = { x: 0, z: 0, radius: 5 };
      let m = MissionRunner.accept(MissionRunner.offer({ id: 'x', kind: 'ambulance', base: 0, limit: 5000,
        objectives: [{ kind: 'interactHold', at, seconds: 600 }] }), { kind: 'foot' }), real = 0;
      c.run(700, (dt) => {
        if (m.state !== 'active') return;
        real += 1 / fps;
        m = MissionRunner.advance(m, { mode: { kind: 'foot' }, dt, work: c.time.step, position: at, holding: true },
          (n) => ambulanceRating(n.clock, n.limit, 0, n.worked));
      });
      return { real, pay: m.rating!.pay, clock: m.clock };
    };
    const fast = drive(60), slow = drive(5);
    expect(slow.real).toBeCloseTo(fast.real, 0);
    expect(Math.abs(fast.pay - slow.pay)).toBeLessThanOrEqual(1);
    expect(slow.clock).toBeLessThan(slow.real / 3);
  });
});

it('odpočet na místě trvá podle hodin i při pěti snímcích za sekundu a navigace při něm mlčí', () => {
  const g = walking('leaflets', 5);
  expect(g.map.waypoint!.quiet).toBe(false);
  g.go(0); // u pracoviště už trasu nehlásí ani před začátkem úkonu
  expect(g.map.waypoint!.quiet).toBe(true);
  g.work();
  expect(g.map.waypoint!.quiet).toBe(true);
  g.run(7.6);
  expect(g.jobs.shift!.done).toBe(0);
  g.player.pos.x += 30; // odešel, cíl se zase ukáže
  expect(g.map.waypoint!.quiet).toBe(false);
  g.player.pos.x -= 30;
  g.run(0.6);
  expect(g.jobs.shift!.done).toBe(1);
  expect(g.map.waypoint!.quiet).toBe(false);
});

it('neplatí se cesta na první místo, večeře, pauza, odchod ani dlouhé stání', () => {
  const g = walking('leaflets', 20), paid = () => g.jobs.shift!.elapsed;
  g.player.pos.x = 100;
  g.run(30);
  expect(paid()).toBe(0);
  g.go(0); g.work(); g.run(8.2);
  const before = paid();
  g.ctx.canTravel = false; g.run(65); // restaurace
  expect(paid()).toBe(before);
  g.ctx.canTravel = true;
  g.skip(3600); g.run(0.05); // hodina pauzy
  expect(paid()).toBeLessThanOrEqual(before + 2);
  const back = paid();
  g.player.pos.x += 500; g.run(60);
  expect(paid()).toBe(back);
  g.go(1); g.run(900); // čtvrthodina stání
  expect(paid() - back).toBeLessThanOrEqual(600);
});

it('rozpis výplaty je česky i anglicky', async () => {
  const plain = (s: string) => s.replace(/\u00a0/g, ' ');
  expect(plain(wageLine(720, 200, 40))).toBe('12 min × 200 Kč/h = 40 Kč');
  expect(plain(wageLine(750, 269.5, 56))).toBe('12 min 30 s × 269,5 Kč/h = 56 Kč');
  expect(plain(wageLine(8, 200, 0))).toBe('8 s × 200 Kč/h = 0 Kč');
  await ensureLanguage('en');
  setLanguage('en');
  expect(plain(wageLine(720, 200, 40))).toBe('12 min × CZK 200/h = CZK 40');
  setLanguage('cs');
});
