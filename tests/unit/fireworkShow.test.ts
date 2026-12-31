import { describe, expect, it } from 'vitest';
import { FINALE_FROM, FLASH_MAX, MAX_SHELLS, SHELL_LIFE, SHOW_SECONDS, activeShells, buildShow, showEnd, showFlash, showStart, showTime } from '../../src/attractions/fireworkShow';
import { toLocal } from '../../src/geo/proj';

const shells = buildShow();
const live = (t: number) => { const out = new Int16Array(MAX_SHELLS); return Array.from(out.subarray(0, activeShells(shells, t, out))); };

describe('novoroční ohňostroj', () => {
  it('stejné semínko dá stejný rozvrh, jiné jiný', () => {
    expect(buildShow()).toEqual(shells);
    expect(buildShow(2028)).not.toEqual(shells);
  });
  it('začíná o půlnoci a trvá asi deset minut', () => {
    expect(showStart(shells)).toBeGreaterThan(-3);
    expect(Math.min(...shells.map((s) => s.burst))).toBeGreaterThan(0);
    expect(Math.min(...shells.map((s) => s.burst))).toBeLessThan(0.5);
    expect(showEnd(shells)).toBeGreaterThan(SHOW_SECONDS - 10);
    expect(showEnd(shells)).toBeLessThan(SHOW_SECONDS + 10);
    expect(live(1).length).toBeGreaterThan(5);
    expect(live(-10)).toEqual([]);
    expect(live(showEnd(shells) + 0.1)).toEqual([]);
  });
  it('má vlny s pauzami a nejhustší poslední minutu', () => {
    const per = (from: number, to: number) => shells.filter((s) => s.burst >= from && s.burst < to).length / (to - from);
    const bursts = shells.map((s) => s.burst).filter((t) => t > 5 && t < FINALE_FROM).sort((a, b) => a - b);
    expect(bursts.filter((t, i) => i && t - bursts[i - 1] > 3).length).toBeGreaterThan(8);
    expect(per(FINALE_FROM, SHOW_SECONDS)).toBeGreaterThan(2.5 * per(0, FINALE_FROM));
  });
  it('vybuchuje 120–280 m nad hladinou nad Vltavou pod Letnou a všemi druhy', () => {
    const [, north] = toLocal(50.0948, 14.4135), [, south] = toLocal(50.092, 14.4135);
    for (const s of shells) {
      expect(s.at[1]).toBeGreaterThanOrEqual(120);
      expect(s.at[1]).toBeLessThanOrEqual(280);
      expect(s.at[2]).toBeGreaterThan(north);
      expect(s.at[2]).toBeLessThan(south);
    }
    expect(new Set(shells.map((s) => s.type)).size).toBe(SHELL_LIFE.length);
  });
  it('žádná puma na obloze se při plném nebi neztratí', () => {
    for (let t = -3; t < showEnd(shells); t += 0.25) {
      const all = shells.filter((s) => s.launch <= t && s.end > t).length;
      expect(all, `t=${t}`).toBeLessThanOrEqual(MAX_SHELLS);
      expect(live(t)).toHaveLength(all);
    }
  });
  it('přisvícení okolí nebliká: nejvýš 3 záblesky za sekundu, ve finále téměř stálé', () => {
    const out = new Int16Array(MAX_SHELLS), STEP = 1 / 60;
    // záblesk = zdvih a následný pokles (nebo naopak) aspoň o 2 % jasu nočního okolí (1,1 + flash * 0,7)
    const visible = 0.02 * 1.1 / 0.7;
    const turns: number[] = [];
    let extreme = 0, dir = 1, finaleMin = 1, finaleMax = 0;
    for (let t = -1; t < showEnd(shells); t += STEP) {
      const v = showFlash(shells, t, out, activeShells(shells, t, out));
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(FLASH_MAX);
      if (t > FINALE_FROM + 4 && t < SHOW_SECONDS - 6) { finaleMin = Math.min(finaleMin, v); finaleMax = Math.max(finaleMax, v); }
      if ((v - extreme) * dir > 0) extreme = v;
      else if (Math.abs(v - extreme) >= visible) { turns.push(t); dir = -dir; extreme = v; }
    }
    let worst = 0;
    for (let i = 0; i < turns.length; i++) { let n = 0; while (turns[i + n] < turns[i] + 1) n++; worst = Math.max(worst, n); }
    // dvě otočky = jeden záblesk
    expect(worst / 2).toBeLessThanOrEqual(3);
    expect(finaleMax - finaleMin).toBeLessThan(0.05);
    console.log(`přisvícení: otočky ${turns.length}, nejhorší sekunda ${worst}, finále ${finaleMin.toFixed(3)}–${finaleMax.toFixed(3)}`);
  });
  it('mimo 31. 12. a 1. 1. neběží', () => {
    expect(showTime(1, 1, 5)).toBe(5);
    expect(showTime(12, 31, 86399)).toBe(-1);
    expect(showTime(1, 2, 0)).toBeNull();
    expect(showTime(12, 30, 0)).toBeNull();
    expect(showTime(7, 1, 0)).toBeNull();
  });
});
