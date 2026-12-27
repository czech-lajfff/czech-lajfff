// Dech v mrazu, sníh od bot a kol a kapky z mokré vozovky (#1408).
import { describe, expect, it } from 'vitest';
import { STATE } from '../../src/people/rig';
import { GROUND_LAYER, PrintLog } from '../../src/world/printLog';
import { PUFF, PUFF_FIELDS, Stir, breathPeriod, breathVisible } from '../../src/world/stir';

const eye = { x: 0, y: 1.7, z: 0 }, states = { sit: STATE.SIT, walk: STATE.WALK, run: STATE.RUN, skip: [STATE.DRIVE] };
const crowd = (list: { x: number; state?: number }[], riders = new Set<number>()) => ({
  n: list.length, ids: list.map((_, i) => i), x: list.map((p) => p.x), y: list.map(() => 0), z: list.map(() => 0), heading: list.map(() => 0), size: () => 1, state: list.map((p) => p.state ?? STATE.STAND), hidden: list.map(() => 0), riders,
});
const rows = (s: Stir) => Array.from({ length: Math.min(s.ring.total, s.ring.capacity) }, (_, i) => [...s.ring.data.slice(i * PUFF_FIELDS, (i + 1) * PUFF_FIELDS)]);

describe('dech', () => {
  const run = (temp: number, people: ReturnType<typeof crowd> & { aboard?: number[] } = crowd([{ x: 2 }]), seconds = 36) => { const s = new Stir(); for (let i = 0; i < seconds * 30; i++) s.breathe(i / 30, eye, people, { temp, snowCover: 1, wet: 0 }, states); return s; };
  it('je vidět jen v chladu a v mrazu víc', () => {
    expect(breathVisible(15)).toBe(0);
    expect(breathVisible(-5)).toBe(1);
    expect(breathVisible(3)).toBeCloseTo(0.5);
    expect(run(10).ring.total).toBe(0);
  });
  it('cestující ve voze MHD dech nevydechuje, člověk venku ano', () => {
    const inside = { ...crowd([{ x: 2 }]), aboard: [1] };
    expect(run(-2, inside).ring.total).toBe(0);
    expect(run(-2, { ...crowd([{ x: 2 }]), aboard: [0] }).ring.total).toBeGreaterThan(0);
  });
  it('stojící člověk vydechne asi desetkrát za 36 s, běžec dvakrát tak často', () => {
    const calm = run(-2).ring.total / 9, fast = run(-2, crowd([{ x: 2, state: STATE.RUN }])).ring.total / 9;
    expect(calm).toBeGreaterThanOrEqual(8); expect(calm).toBeLessThanOrEqual(12);
    expect(fast / calm).toBeGreaterThan(1.7);
    expect(breathPeriod(1)).toBeCloseTo(3.6);
  });
  it('vychází před ústy a míří tam, kam člověk hledí', () => {
    for (const v of rows(run(-2))) { expect(v[10]).toBe(PUFF.breath); expect(v[0]).toBeCloseTo(2, 1); expect(v[1]).toBeGreaterThan(1.4); expect(v[2]).toBeGreaterThan(0.1); expect(v[6]).toBeGreaterThan(0.3); }
  });
  it('výdech je souvislý proud od úst a do půl metru se zastaví', () => {
    const first = rows(run(-2)).slice(0, 9);
    first.forEach((v, j) => { expect(v[2]).toBeCloseTo(0.16); expect(v[2] + v[6] / 2.6).toBeLessThan(0.65); if (j) expect(v[3] - first[j - 1][3]).toBeCloseTo(0.08); });
  });
  it('dech chodce nese jeho rychlost, nezůstane za zády', () => {
    const walk = (speed: number) => {
      const s = new Stir(), p = crowd([{ x: 2, state: STATE.WALK }]), z = p.z as number[];
      for (let i = 0; i < 300; i++) { z[0] = i / 30 * speed; s.breathe(i / 30, { ...eye, z: z[0] }, p, { temp: -2, snowCover: 1, wet: 0 }, states); }
      return rows(s);
    };
    const still = walk(0)[0][6];
    for (const speed of [0.7, 1.4]) {
      const all = walk(speed);
      expect(all[0][6] - still).toBeCloseTo(speed, 1);
      // každý obláček vzniká u úst v místě, kde člověk v tu chvíli je
      for (const v of all) expect(v[2] - v[3] * speed).toBeCloseTo(0.16, 1);
    }
  });
  it('chodec do vlastního dechu nevejde: obláček zmizí dřív, než ho ústa dojdou, i proti větru', () => {
    for (const speed of [0, 0.7, 1.4, 3]) for (const gust of [0, -4]) {
      const s = new Stir(), p = crowd([{ x: 2, state: speed > 2 ? STATE.RUN : STATE.WALK }]), z = p.z as number[];
      s.wind.z = gust;
      for (let i = 0; i < 300; i++) { z[0] = i / 30 * speed; s.breathe(i / 30, { ...eye, z: z[0] }, p, { temp: -2, snowCover: 1, wet: 0 }, states); }
      expect(s.ring.total).toBeGreaterThan(9);
      for (const v of rows(s)) { const t = v[7]; expect(v[2] + v[6] * (1 - Math.exp(-2.6 * t)) / 2.6 + gust * 0.19 * t * Math.min(1, t * 1.5) - (v[3] + t) * speed).toBeGreaterThan(0.02); }
    }
  });
  it('posádka auta, řidič, skrytí a lidé daleko nedýchají', () => {
    expect(run(-2, crowd([{ x: 2 }], new Set([0]))).ring.total).toBe(0);
    expect(run(-2, { ...crowd([{ x: 2 }]), hidden: [1] }).ring.total).toBe(0);
    expect(run(-2, crowd([{ x: 2, state: STATE.DRIVE }, { x: 30 }])).ring.total).toBe(0);
  });
});

describe('sníh a kapky', () => {
  it('každý krok ve sněhu zvedne zrnka u špičky boty, bez sněhu a daleko od kamery ne', () => {
    const run = (cover: number, x = 1) => { const s = new Stir(); s.kick(1, eye, { x, z: 0, angle: 0, len: 0.3, paw: false, layer: GROUND_LAYER }, () => 5, cover); return s; };
    expect(run(1).ring.total).toBe(6);
    for (const v of rows(run(1))) { expect(v[1]).toBeCloseTo(5.03, 2); expect(v[10]).toBe(PUFF.snow); expect(v[5]).toBeGreaterThan(0); }
    expect(run(0).ring.total).toBe(0);
    expect(run(1, 40).ring.total).toBe(0);
  });
  it('krok ohlásí jen chůze; kdo se zastaví, dostane otisky bez odletujícího sněhu', () => {
    const log = new PrintLog(), steps: number[] = [];
    log.onStep = (s) => steps.push(s.z);
    for (let i = 0; i < 60; i++) { log.tick(); log.walk(1, 0, i / 30 * 1.4, 1 / 30); }
    const walked = steps.length;
    expect(walked).toBe(log.boots.total); expect(walked).toBeGreaterThan(2);
    for (let i = 0; i < 60; i++) { log.tick(); log.stand(1, 0, 59 / 30 * 1.4, 0, 1 / 30); }
    expect(log.boots.total).toBe(walked + 2);
    expect(steps.length).toBe(walked);
  });
  it('radlice pluhu hrne sníh dopředu a doprava ke kraji; bez sněhu, vestoje a daleko nic', () => {
    const plough = (over: { speed?: number; cover?: number; x?: number } = {}) => { const s = new Stir(); for (let i = 0; i < 60; i++) s.plough(i / 60, 1 / 60, eye, { x: over.x ?? 3, y: 0, z: 0, h: 0, speed: over.speed ?? 5, half: 1.12 }, over.cover ?? 0.8); return s; };
    const list = rows(plough());
    expect(list.length).toBeGreaterThan(120); expect(list.length).toBeLessThan(300);
    // natočení 0 jede k +z, vpravo je −x
    for (const v of list) { expect(v[10]).toBe(PUFF.snow); expect(v[4]).toBeLessThan(0); expect(v[6]).toBeGreaterThan(0); expect(Math.abs(v[0] - 3)).toBeLessThan(1.25); }
    expect(list.filter((v) => v[0] < 3).length).toBeGreaterThan(list.length * 0.65);
    expect(plough({ speed: 0 }).ring.total + plough({ cover: 0 }).ring.total + plough({ x: 80 }).ring.total).toBe(0);
  });

  it('jedoucí auto zvedá za koly sníh, na mokru kapky, na suchu a v pomalé jízdě nic', () => {
    const drive = (w: { snowCover: number; wet: number }, speed: number) => {
      const s = new Stir({ feet: true, wheels: true });
      for (let i = 0; i < 60; i++) s.spray(i / 60, 1 / 60, eye, [{ id: 1, x: 5, y: 0, z: i / 60 * speed, h: 0, spec: { axleZ: 1.3, track: 1.5 } }], { temp: 0, ...w });
      return s;
    };
    const snow = rows(drive({ snowCover: 1, wet: 0 }, 12));
    expect(snow.length).toBeGreaterThan(20);
    for (const v of snow) { expect(v[10]).toBe(PUFF.snow); expect(Math.abs(Math.abs(v[0] - 5) - 0.75)).toBeLessThan(1e-3); }
    expect(rows(drive({ snowCover: 0, wet: 1 }, 12)).every((v) => v[10] === PUFF.drop || v[10] === PUFF.mist || v[10] === PUFF.sheet)).toBe(true);
    expect(drive({ snowCover: 0, wet: 0 }, 12).ring.total).toBe(0);
    expect(drive({ snowCover: 1, wet: 0 }, 2).ring.total).toBe(0);
  });
});
