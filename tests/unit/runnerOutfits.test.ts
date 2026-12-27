import { setImmediate } from 'node:timers/promises';
import { expect, it } from 'vitest';
import { closestMeeting, pickOutfit, runnerPath } from '../../src/attractions/runnerOutfits';
import { marathonRunnerMinute } from '../../src/attractions/marathonLogic';
import { BODIES } from '../../src/people/archetypes';
import { scene } from './support/marathonScene';

const straight = (x: number, z: number, v: number) => runnerPath(0, t => ({ x: x + v * t, z }));

it('předpověď najde minutí protiběžců i mezi vzorky, souběh drží odstup', () => {
  expect(closestMeeting(straight(0, 0, 3.4), straight(103, 2, -3.6), 0)).toBeCloseTo(2, 1);
  expect(closestMeeting(straight(0, 0, 3.4), straight(30, 0, 3.4), 0)).toBeCloseTo(30, 3);
  // kdo už proběhl, se nepočítá
  expect(closestMeeting(straight(0, 0, 3.4), straight(20, 0, -3.4), 20)).toBeGreaterThan(100);
  const finished = runnerPath(0, () => ({ x: NaN, z: NaN }));
  expect(closestMeeting(finished, finished, 0)).toBe(Infinity);
});

it('když se s někým potká u všech obleků, vybere nositele, kterého mine nejdál', () => {
  const others = [2, 9, 5].map((z, outfit) => ({ outfit, path: straight(50, z, -3.4) }));
  expect(pickOutfit(3, straight(0, 0, 3.4), 0, others, 3)).toBe(1);
});

it('barvu svršku souseda vynechá, dokud je volná jiná', () => {
  // obleky 0–5, dvě barvy svršku: sudé a liché
  const beside = [{ outfit: 0, path: straight(3, 0, 3.4) }, { outfit: 2, path: straight(-4, 0, 3.4) }];
  for (let rank = 0; rank < 20; rank++) expect(pickOutfit(rank, straight(0, 0, 3.4), 0, beside, 6, 2) % 2).toBe(1);
});

it('po přesunu ke trati přibývají běžci od nejbližších a nejvýš 40 za snímek', async () => {
  const { m, a, pos } = await scene();
  const runners = m['runners'];
  Object.assign(pos, m.positionAtKm(0));
  a.hour = 485 / 60;
  let before = 0, frames = 0;
  const first: number[] = [];
  for (; frames < 20; frames++) {
    m.update(0);
    expect(runners.size - before).toBeLessThanOrEqual(40);
    if (!frames) first.push(...runners.keys());
    if (runners.size === before) break;
    before = runners.size;
  }
  expect(before).toBeGreaterThan(100);
  expect(frames).toBeLessThanOrEqual(5);
  const d = (r: { x: number; z: number }) => Math.hypot(r.x - pos.x, r.z - pos.z);
  const reach = Math.max(...first.map(rank => d(runners.get(rank)!)));
  for (const [rank, r] of runners) if (!first.includes(rank)) expect(d(r)).toBeGreaterThanOrEqual(reach - 1e-6);
  // sousedé se stejnou barvou svršku jsou v hustém poli výjimka
  const list = [...runners.values()];
  let same = 0, pairs = 0;
  list.forEach((p, i) => list.slice(0, i).forEach(q => {
    if (Math.hypot(p.x - q.x, p.z - q.z) >= 3) return;
    pairs++;
    if (p.outfit % 14 === q.outfit % 14) same++;
  }));
  console.log({ frames, runners: before, pairs, same });
  expect(same / pairs).toBeLessThan(0.03);
});

it('stejné oblečení se v poli neopakuje do 10 m ani v protisměru, u obrátky, na startu a v cíli', async () => {
  const { m, a, pos } = await scene();
  const runners = m['runners'], track = m['track']!;
  const nearest = (km: number) => {
    const p = m.positionAtKm(km)!;
    return track.points.reduce((d, q) => Math.abs(q.km - km) < 0.3 ? d : Math.min(d, Math.hypot(q.x - p.x, q.z - p.z)), Infinity);
  };
  // všechna místa, kde se trať vrací do téže ulice, a k nim start a cíl
  const kms = [0, 0.15, 42.1];
  for (let km = 1; km < 42; km += 1.5) if (nearest(km) < 12 || km % 6 === 1) kms.push(km);
  expect(kms.length).toBeGreaterThan(8);
  let women = 0, all = 0, passes = 0, slowest = 0;
  for (const km of kms) for (const share of [0.15, 0.6]) {
    await setImmediate();
    Object.assign(pos, m.positionAtKm(km));
    const minute = marathonRunnerMinute(km, share);
    const worn = new Map<number, number>();
    for (let second = 0; second <= 120; second++) {
      a.hour = (minute + second / 60) / 60;
      const t = performance.now();
      m.update(1);
      if (second) slowest = Math.max(slowest, performance.now() - t);
      const list = [...runners.entries()];
      for (let i = 0; i < list.length; i++) {
        const [rank, r] = list[i];
        // kdo odběhne z dohledu a vrátí se, je nová postava; dokud je vidět, nepřevlékne se
        expect(worn.get(r.id) ?? r.outfit).toBe(r.outfit);
        worn.set(r.id, r.outfit);
        for (let j = 0; j < i; j++) {
          const o = list[j][1], d = Math.hypot(r.x - o.x, r.z - o.z);
          if (d < 10) passes++;
          if (o.outfit === r.outfit && d < 10) expect.soft(d, JSON.stringify({ km, share, second, ranks: [rank, list[j][0]] })).toBeGreaterThanOrEqual(10);
        }
      }
    }
    for (const r of runners.values()) { all++; if (BODIES[r.look.body].female) women++; }
  }
  console.log({ kms: kms.length, passes, slowest, women: women / all });
  expect(passes).toBeGreaterThan(1000);
  expect(women / all).toBeGreaterThan(0.18);
  expect(women / all).toBeLessThan(0.32);
}, 60000);

it('po skoku hodin se pole oblékne znovu, při běžném chodu zůstane', async () => {
  const { m, a, pos } = await scene();
  const runners = m['runners'], ids = () => new Set([...runners.values()].map(r => r.id));
  Object.assign(pos, m.positionAtKm(21.4));
  const at = (minute: number) => { a.hour = minute / 60; m.update(1); return ids(); };
  at(marathonRunnerMinute(21.4, 0.4));
  const before = ids(), later = at(marathonRunnerMinute(21.4, 0.4) + 1 / 60);
  expect([...later].filter(id => before.has(id)).length).toBeGreaterThan(before.size * 0.9);
  const jumped = at(marathonRunnerMinute(21.4, 0.4) + 3);
  expect(jumped.size).toBeGreaterThan(20);
  expect([...jumped].some(id => later.has(id))).toBe(false);
  // i krátký návrat: kdo se už minul, by se potkal znovu
  const back = at(marathonRunnerMinute(21.4, 0.4) + 2.7);
  expect([...back].some(id => jumped.has(id))).toBe(false);
  const list = [...runners.values()];
  list.forEach((p, i) => list.slice(0, i).forEach(q => { if (p.outfit === q.outfit) expect(Math.hypot(p.x - q.x, p.z - q.z)).toBeGreaterThanOrEqual(10); }));
});
