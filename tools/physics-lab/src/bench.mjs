// Měření času kroku a otisky opakovatelnosti; běží v Node i v prohlížeči.
import { BIKE, CAR, DT, SURF, V, rng } from './spec.mjs';
import { SCENARIOS, play, streetLoad } from './scenarios.mjs';
import { PERF_ONLY, VARIANTS } from './variants.mjs';

const floor = (sim) => { for (let x = -150; x < 150; x += 100) for (let z = -150; z < 150; z += 100) sim.staticShape({ shape: 'box', half: [50, 1, 50], pos: [x + 50, -1, z + 50] }); };
const hold = (c, v) => { const e = v - V.len(c.body.lin()); c.input.throttle = Math.max(0, Math.min(1, e)); };
const circle = (sim, n, spec) => {
  floor(sim); const list = [];
  for (let i = 0; i < n; i++) list.push(sim.vehicle(spec, { pos: [(i % 6 - 2.5) * 40, 0, (Math.floor(i / 6) - 1.5) * 40], speed: spec ? 6 : 0, mu: () => SURF.asfaltSucho }));
  return { tick() { for (const c of list) { hold(c, 6); c.input.steer = 0.2; } } };
};
/** zátěže: build(sim) → { tick }, props = zvládne i Havok */
export const LOADS = {
  auto1: { name: '1 auto', build: (sim) => circle(sim, 1, CAR) },
  auta20: { name: '20 aut', build: (sim) => circle(sim, 20, CAR) },
  kola10: { name: '10 kol', build: (sim) => circle(sim, 10, BIKE) },
  predmety50: { name: '50 předmětů v ohradě', props: true, build: (sim) => (SCENARIOS.predmety.setup(sim, { n: 50 }), { tick() {} }) },
  predmety200: { name: '200 předmětů v ohradě', props: true, build: (sim) => (SCENARIOS.predmety.setup(sim, { n: 200 }), { tick() {} }) },
  postavy5: { name: '5 padajících postav', build: (sim) => { floor(sim); const r = rng(2); for (let i = 0; i < 5; i++) sim.ragdoll([i * 1.5, 1, 0], i, [r() * 4, 2, r() * 4]); return { tick() {} }; } },
  ulice: { name: 'ulice: 10 aut, 3 postavy, 50 předmětů, 400 zdí, terén', build: (sim) => streetLoad(sim, { cars: 10 }) },
};
const q = (a, k) => a[Math.min(a.length - 1, Math.floor(k * a.length))];

/** Varianty se střídají po kolech, pořadí se každé kolo obrací. První kolo jen zahřívá. */
export async function bench({ rounds = 7, seconds = 6, only, now = () => performance.now(), log = () => {} } = {}) {
  const all = { ...VARIANTS, ...PERF_ONLY }, engines = {}, out = {};
  for (const [id, v] of Object.entries(all)) engines[id] = await v.load();
  for (const [lid, load] of Object.entries(LOADS)) {
    if (only && !only.includes(lid)) continue;
    const ids = Object.keys(all).filter((id) => !all[id].propsOnly || load.props), t = Object.fromEntries(ids.map((id) => [id, { steps: [], early: [], read: [], medians: [] }]));
    for (let r = 0; r <= rounds; r++) for (const id of r % 2 ? [...ids].reverse() : ids) {
      const sim = engines[id].create(all[id].opt), s = load.build(sim), one = [];
      for (let i = 0; i < seconds / DT; i++) {
        s.tick(); const a = now(); sim.step(); const b = now(); sim.readAll(); const c = now();
        if (r) { one.push(b - a); t[id].read.push(c - b); if (i < 120) t[id].early.push(b - a); }
      }
      if (r) { t[id].steps.push(...one); one.sort((x, y) => x - y); t[id].medians.push(q(one, 0.5)); }
      sim.free();
    }
    out[lid] = { nazev: load.name, varianty: {} };
    for (const id of ids) {
      const x = t[id]; for (const k of ['steps', 'early', 'read']) x[k].sort((a, b) => a - b);
      const f = (n) => +n.toFixed(4);
      out[lid].varianty[id] = { median_ms: f(q(x.steps, 0.5)), p95_ms: f(q(x.steps, 0.95)), p99_ms: f(q(x.steps, 0.99)), prvni_2s_p95_ms: f(q(x.early, 0.95)), cteni_poloh_ms: f(q(x.read, 0.5)), rozptyl_medianu_ms: [f(Math.min(...x.medians)), f(Math.max(...x.medians))], kroku: x.steps.length };
    }
    log(lid, out[lid]);
  }
  return out;
}

const REPEAT = [['smyk', {}], ['sloupek', {}], ['dveAuta', {}], ['kolo', {}], ['chodec', {}], ['predmety', { n: 50 }], ['stoh', {}], ['dlazba', {}]];
/** Otisk koncového stavu scén; dva běhy v jednom procesu musí dát totéž. */
export async function repeat() {
  const out = {};
  for (const [id, v] of Object.entries(VARIANTS)) {
    const E = await v.load(); out[id] = {};
    for (const [sc, p] of REPEAT) out[id][sc] = [0, 1].map(() => { const sim = E.create(v.opt); play(sim, SCENARIOS[sc], p); const h = sim.hash(); sim.free(); return h; });
  }
  return out;
}
