import { describe, expect, it } from 'vitest';
import { ShowRunner, VOICES, fireworksAllowed, type ShowDeps } from '../../src/attractions/fireworkRunner';
import { buildShow, showEnd } from '../../src/attractions/fireworkShow';

function setup() {
  const log = { created: 0, disposed: 0, times: [] as number[], flash: 0, bangs: 0, stopped: 0 };
  const deps: ShowDeps = {
    create: () => { log.created++; return { flash: 0.2, update: (t) => { log.times.push(t); }, dispose: () => { log.disposed++; } }; },
    bang: () => { log.bangs++; return { stop: () => { log.stopped++; }, lasts: 4 }; },
    density: () => 1, smoke: () => false, reflect: () => true, flash: (v) => { log.flash = v; },
  };
  const runner = new ShowRunner(deps);
  const newYear = { y: 2027, m: 1, d: 1 };
  /** plynulý běh po 0,25 s */
  const run = (from: number, to: number, outdoors = true) => { for (let t = from; t <= to; t += 0.25) runner.tick(newYear, t, outdoors); };
  return { log, runner, run, newYear };
}

describe('životní cyklus ohňostroje', () => {
  it('vypínač v adrese', () => {
    expect(fireworksAllowed('')).toBe(true);
    expect(fireworksAllowed('?quality=low')).toBe(true);
    expect(fireworksAllowed('?fireworks=0')).toBe(false);
  });
  it('mimo 31. 12. a 1. 1. nic nevznikne', () => {
    const { log, runner } = setup();
    runner.tick({ y: 2026, m: 12, d: 30 }, 100, true);
    expect(log.created).toBe(0);
  });
  it('vypnutí uklidí efekt, zhasne záblesk a zruší čekající rány', () => {
    const { log, runner, run } = setup();
    run(0, 8);
    expect(log.bangs).toBeGreaterThan(0);
    expect(log.flash).toBeGreaterThan(0);
    runner.enabled = false;
    run(8.25, 9);
    expect(log.disposed).toBe(1);
    expect(log.flash).toBe(0);
    expect(log.stopped).toBeGreaterThan(0);
    expect(log.times.at(-1)).toBeLessThanOrEqual(8);
  });
  it('uvnitř nezní ani nesvítí a po návratu naváže na čas', () => {
    const { log, run } = setup();
    run(0, 8);
    const before = log.bangs, drawn = log.times.length;
    run(8.25, 60, false);
    expect(log.flash).toBe(0);
    expect(log.bangs).toBe(before);
    expect(log.times).toHaveLength(drawn);
    expect(log.stopped).toBeGreaterThan(0);
    run(60.25, 61);
    expect(log.times.at(drawn)).toBe(60.25);
    expect(log.created).toBe(1);
  });
  it('konec představení uklidí i uvnitř', () => {
    const { log, run } = setup();
    run(0, 1);
    run(700, 701, false);
    expect(log.disposed).toBe(1);
    expect(log.flash).toBe(0);
    run(702, 703);
    expect(log.created).toBe(1);
  });
  it('po doběhnutí poslední rány za koncem nezůstane ve frontě nic a dozvuk se neutíná', () => {
    const { log, runner, newYear } = setup();
    const shells = buildShow(newYear.y), last = Math.max(...shells.map((s) => s.burst)), end = showEnd(shells);
    for (let t = last - 0.05; t <= end + 20; t += 0.1) runner.tick(newYear, t, true);
    expect(log.bangs).toBeGreaterThan(0);
    expect((runner as unknown as { bangs: unknown[] }).bangs).toEqual([]);
    expect(log.stopped).toBe(0);
  });
  it('skok času zruší čekající rány a nic nedohání', () => {
    const { log, runner, run, newYear } = setup();
    run(0, 8);
    const before = log.bangs;
    runner.tick(newYear, 300, true);
    expect(log.stopped).toBeGreaterThan(0);
    expect(log.bangs).toBe(before);
  });
  it('najednou čeká nejvýš tolik ran, kolik je hlasů', () => {
    const { log, runner, newYear } = setup();
    runner.tick(newYear, 560, true);
    runner.tick(newYear, 560.9, true);
    expect(log.bangs).toBeGreaterThan(1);
    expect(log.bangs).toBeLessThanOrEqual(VOICES);
  });
});
