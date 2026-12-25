// Stejné scény pro všechny varianty. Každá scéna: setup(sim, p) → stav, tick před krokem, after po kroku, result.
import { BIKE, CAR, DT, G, SURF, V, VAN, rng } from './spec.mjs';

export const KMH = 1 / 3.6;
/** Rovina z desek 100 × 100 m: na jediné desce 800 m má tvarový dotaz Rapieru chybu až 3,5 cm (na 100 m do 1,2 mm). */
const flat = (sim, rz = 100, rx = 100) => { for (let x = -rx + 50; x < rx; x += 100) for (let z = -rz + 50; z < rz; z += 100) sim.staticShape({ shape: 'box', half: [50, 1, 50], pos: [x, -1, z] }, 'zem'); };
const heading = (q) => { const f = V.rot(q, [0, 0, 1]); return Math.atan2(f[0], f[2]); };
const roll = (q) => Math.asin(Math.max(-1, Math.min(1, -V.rot(q, [1, 0, 0])[1]))) * 180 / Math.PI;
const r1 = (x, d = 2) => Number.isFinite(x) ? +x.toFixed(d) : null;
const fwdSpeed = (b) => V.dot(b.lin(), V.rot(b.quat(), [0, 0, 1]));
/** řidič: drží rychlost plynem a brzdou */
const cruise = (veh, v) => { const e = v - fwdSpeed(veh.body); veh.input.throttle = Math.max(0, Math.min(1, e * 0.6)); veh.input.brake = e < -1 ? Math.min(0.4, -e * 0.05) : 0; };
const car = (sim, surf, o = {}, spec = CAR) => sim.vehicle(spec, { pos: [0, 0, 0], mu: typeof surf === 'function' ? surf : () => surf, ...o });

export const SCENARIOS = {
  brzdeni: {
    name: 'Brzdění', T: 14,
    setup(sim, { surf = SURF.asfaltSucho, kmh = 100, abs = true }) { flat(sim, 300, 50); const c = car(sim, surf, { pos: [0, 0, -200], speed: kmh * KMH }); c.input.abs = abs; return { c, v: kmh * KMH, t0: null }; },
    tick(s, t) { if (t < 0.7) cruise(s.c, s.v); else { s.c.input.throttle = 0; s.c.input.brake = Math.min(1, (t - 0.7) / 0.15); s.t0 ??= { t, z: s.c.body.pos()[2], v: fwdSpeed(s.c.body) }; } },
    after(s, t) { if (s.t0 && !s.end && V.len(s.c.body.lin()) < 0.15) { s.end = { t, z: s.c.body.pos()[2] }; s.after = t + 1; } return s.end && t > s.after; },
    result: (s) => { const d = s.end ? s.end.z - s.t0.z : NaN, k = (s.v / s.t0.v) ** 2; return { draha_m: r1(d * k, 1), zpomaleni_g: r1(s.v ** 2 / 2 / (d * k) / G), cas_s: s.end && r1(s.end.t - s.t0.t), uhel_st: r1(heading(s.c.body.quat()) * 57.3, 1), klid_mm: s.end && r1((s.c.body.pos()[2] - s.end.z) * 1000, 0) }; },
  },
  zrychleni: {
    name: 'Zrychlení 0–100 km/h', T: 20,
    setup(sim) { flat(sim, 600, 50); return { c: car(sim, SURF.asfaltSucho, { pos: [0, 0, -400] }), m: {} }; },
    tick(s, t) { s.c.input.throttle = t < 0.5 ? 0 : 1; },
    after(s, t) { const v = fwdSpeed(s.c.body) * 3.6; for (const k of [50, 60, 100]) if (v >= k) s.m[k] ??= t - 0.5; return s.m[100] !== undefined; },
    result: (s) => ({ t0_100_s: r1(s.m[100]), t0_50_s: r1(s.m[50]), t60_100_s: r1(s.m[100] - s.m[60]) }),
  },
  otoceni: {
    name: 'Poloměr otáčení', T: 26,
    setup(sim) { flat(sim); return { c: car(sim, SURF.asfaltSucho), minX: 1e9, maxX: -1e9 }; },
    tick(s, t) { cruise(s.c, 2); s.c.input.steer = Math.min(1, t) * CAR.maxSteer; },
    after(s, t) { if (t < 5) return; const b = s.c.body, x = V.add(b.pos(), V.rot(b.quat(), [-CAR.track / 2 - 0.1, 0, CAR.wheelbase / 2]))[0]; s.minX = Math.min(s.minX, x); s.maxX = Math.max(s.maxX, x); },
    result: (s) => ({ prumer_m: r1(s.maxX - s.minX, 1) }),
  },
  kruh: {
    name: 'Zatáčka na hranici přilnavosti', T: 75,
    setup(sim, { surf = SURF.asfaltSucho, R = 45.7, spec = CAR, v0 = 0.55 }) { flat(sim); const v = Math.sqrt(surf.peak * G * R) * v0; return { R, spec, v, c: car(sim, surf, { pos: [-R, 0, 0], speed: v }, spec), best: 0, roll: 0, avg: [] }; },
    tick(s, t) {
      const b = s.c.body, p = b.pos(), d = Math.hypot(p[0], p[2]) - s.R, h = heading(b.quat()), want = Math.atan2(p[2], -p[0]);
      let e = want - h; e = Math.atan2(Math.sin(e), Math.cos(e)); s.d = d;
      // kruh se jede doleva (střed vlevo od auta), poslední člen vyrovnává nedotáčivost
      s.c.input.steer = Math.max(-0.45, Math.min(0.45, Math.atan(s.spec.wheelbase / s.R) + 0.05 * d + 0.9 * e + 0.004 * V.len(b.lin()) ** 2 / s.R));
      cruise(s.c, s.v + 0.25 * t);
    },
    after(s) { const b = s.c.body, v = V.len(b.lin()); s.avg.push(Math.abs(s.d) < 1.5 ? v * v / (s.R + s.d) / G : 0); if (s.avg.length > 60) s.avg.shift(); if (s.avg.length === 60) { const a = s.avg.reduce((x, y) => x + y) / 60; if (a > s.best && Math.min(...s.avg) > 0) { s.best = a; s.roll = Math.abs(roll(b.quat())); } } return Math.abs(s.d) > 12; },
    result: (s) => ({ bocni_g: r1(s.best), naklon_st: r1(s.roll, 1), nejvyssi_kmh: r1(Math.sqrt(s.best * G * s.R) * 3.6, 0) }),
  },
  obrubnik: {
    name: 'Přejezd obrubníku', T: 6,
    setup(sim, { kmh = 20, yaw = 0, h = 0.12 }) { flat(sim); sim.staticShape({ shape: 'box', half: [40, h / 2, 60], pos: [0, h / 2, 66] }, 'chodnik'); const c = car(sim, SURF.asfaltSucho, { yaw, speed: kmh * KMH, pos: [-Math.sin(yaw) * 5, 0, 5 - Math.cos(yaw) * 5] }); return { c, v: kmh * KMH, h, a: 0, min: 1e9, pitch: 0, last: c.body.lin()[1] }; },
    tick(s) { cruise(s.c, s.v); },
    after(s, t) { const vy = s.c.body.lin()[1]; if (t > 0.3) { s.a = Math.max(s.a, Math.abs(vy - s.last) / DT); s.min = Math.min(s.min, fwdSpeed(s.c.body)); s.pitch = Math.max(s.pitch, Math.abs(Math.asin(V.rot(s.c.body.quat(), [0, 0, 1])[1]) * 57.3)); } s.last = vy; },
    result: (s) => ({ prejel: s.c.body.pos()[2] > 10 && Math.abs(s.c.body.pos()[1] - CAR.cg - s.h) < 0.06, svisle_g: r1(s.a / G), nejnizsi_kmh: r1(s.min * 3.6, 1), klopeni_st: r1(s.pitch, 1) }),
  },
  dlazba: {
    name: 'Jízda po dlažbě', T: 6,
    setup(sim, { rough = 0.006, kmh = 50 }) {
      // pás 6 × 100 m, mřížka 0,25 m s náhodnými výškami ±rough
      const nx = 25, nz = 401, st = 0.25, rnd = rng(5), v = new Float32Array(nx * nz * 3), idx = [];
      for (let z = 0; z < nz; z++) for (let x = 0; x < nx; x++) v.set([(x - 12) * st, (rnd() * 2 - 1) * rough, z * st - 10], (z * nx + x) * 3);
      for (let z = 0; z < nz - 1; z++) for (let x = 0; x < nx - 1; x++) { const a = z * nx + x; idx.push(a, a + nx, a + 1, a + 1, a + nx, a + nx + 1); }
      sim.trimesh(v, new Uint32Array(idx));
      sim.vis = [...(sim.vis ?? []), { shape: 'mesh', verts: v, idx: new Uint32Array(idx) }];
      return { c: car(sim, SURF.dlazbaSucho, { speed: kmh * KMH }), v: kmh * KMH, a: [], last: 0 };
    },
    tick(s) { cruise(s.c, s.v); },
    after(s, t) { const vy = s.c.body.lin()[1]; if (t > 1) s.a.push((vy - s.last) / DT); s.last = vy; },
    result: (s) => ({ svisle_rms_ms2: r1(Math.sqrt(s.a.reduce((x, y) => x + y * y, 0) / s.a.length)) }),
  },
  smyk: {
    name: 'Smyk ruční brzdou', T: 9,
    setup(sim, { surf = SURF.asfaltMokro, kmh = 55 }) { flat(sim); return { c: car(sim, surf, { pos: [0, 0, -40], speed: kmh * KMH }), v: kmh * KMH, h: 0, prev: 0 }; },
    tick(s, t) { const i = s.c.input; i.throttle = 0; if (t < 0.7) cruise(s.c, s.v); else if (t < 2) { i.steer = 0.4; i.hand = t > 0.8 ? 1 : 0; } else { i.steer = 0; i.hand = 0; i.brake = 1; } },
    after(s) { const h = heading(s.c.body.quat()); let d = h - s.prev; d = Math.atan2(Math.sin(d), Math.cos(d)); s.h += d; s.prev = h; },
    result: (s) => ({ otoceni_st: r1(s.h * 57.3, 0), stoji: V.len(s.c.body.lin()) < 0.1 }),
  },
  sloupek: {
    name: 'Náraz do sloupku', T: 4,
    setup(sim, { kmh = 50, r = 0.08 }) { flat(sim); const z = 14; sim.staticShape({ shape: 'cylinder', half: [1.5, r], pos: [0.25, 1.5, z] }, 'sloupek'); return { c: car(sim, SURF.asfaltSucho, { speed: kmh * KMH }), z: z - r, v: kmh * KMH, pen: 0, rot: 0 }; },
    tick(s, t) { if (!s.hit) cruise(s.c, s.v); else { s.c.input.throttle = 0; s.c.input.brake = 1; } void t; },
    after(s) { const b = s.c.body, v = fwdSpeed(b); if (!s.hit && v < s.v * 0.9) s.hit = true; if (s.hit) s.min = Math.min(s.min ?? 9, v); const p = b.pos(), q = b.quat();
      // sloupek v soustavě auta: o kolik je jeho líc za předním nárazníkem
      const l = V.rot([-q[0], -q[1], -q[2], q[3]], [0.25 - p[0], 0, s.z + 0.08 - p[2]]); if (Math.abs(l[0]) < CAR.half[0]) s.pen = Math.max(s.pen, CAR.half[2] + 0.08 - l[2]); s.thru = p[2] > s.z; },
    result: (s) => ({ pronik_cm: r1(s.pen * 100, 1), odraz_kmh: r1((s.min ?? NaN) * 3.6, 1), proletel: s.thru }),
  },
  dveAuta: {
    name: 'Náraz do druhého auta', T: 5,
    setup(sim, { kmh = 50, side = false }) { flat(sim); const a = car(sim, SURF.asfaltSucho, { pos: [0, 0, -10], speed: kmh * KMH }), b = car(sim, SURF.asfaltSucho, { pos: [side ? 0 : 0.5, 0, 4], yaw: side ? Math.PI / 2 : 0 }); return { a, b, v: kmh * KMH }; },
    tick(s) { if (!s.hit) cruise(s.a, s.v); else s.a.input.throttle = 0; },
    after(s, t) {
      const va = s.a.body.lin(), vb = s.b.body.lin();
      if (!s.hit && V.len(vb) > 0.5) { s.hit = t; s.va0 = s.prev; }
      if (s.hit && !s.res && t > s.hit + 0.1) s.res = { va, vb };
      s.prev = va;
    },
    result: (s) => ({ pred_kmh: r1(s.va0[2] * 3.6, 1), auto1_kmh: r1(s.res.va[2] * 3.6, 1), auto2_kmh: r1(s.res.vb[2] * 3.6, 1), hybnost_pct: r1((s.res.va[2] + s.res.vb[2]) / s.va0[2] * 100, 1), odraz: r1((s.res.vb[2] - s.res.va[2]) / s.va0[2]) }),
  },
  prevraceni: {
    name: 'Převrácení', T: 6,
    setup(sim, { v = 9, spec = VAN }) {
      // boční smyk na hladkém povrchu do zarážky vysoké 30 cm (klopení přes překážku)
      flat(sim); sim.staticShape({ shape: 'box', half: [0.2, 0.15, 12], pos: [4, 0.15, 0], mu: 0.5 }, 'zarazka');
      const low = { peak: 0.02, slide: 0.02 }, c = car(sim, low, {}, spec); c.body.setLin([v, 0, 0]); return { c, max: 0 };
    },
    tick() {},
    after(s) { s.max = Math.max(s.max, Math.abs(roll(s.c.body.quat()))); const u = V.rot(s.c.body.quat(), [0, 1, 0])[1]; if (u < 0.5) s.over = true; },
    result: (s) => ({ prevratilo: !!s.over, naklon_max_st: r1(s.max, 0) }),
  },
  kolo: {
    name: 'Jízda na kole s náklonem', T: 14,
    setup(sim, { v = 6, R = 12 }) { flat(sim); return { c: car(sim, SURF.asfaltSucho, { speed: v }, BIKE), v, R, n: 0, lean: 0, vv: 0, yaw: 0, prev: 0, min: 0 }; },
    tick(s, t) { cruise(s.c, s.v); s.c.input.steer = Math.max(0, Math.min(1, (t - 1) / 1.5)) * Math.atan(BIKE.wheelbase / s.R); },
    after(s, t) { const b = s.c.body, h = heading(b.quat()); let d = h - s.prev; d = Math.atan2(Math.sin(d), Math.cos(d)); s.prev = h; const l = roll(b.quat()); s.max = Math.max(s.max ?? 0, Math.abs(l)); if (t > 7) { s.n++; s.lean += l; s.vv += V.len(b.lin()); s.yaw += d / DT; } if (Math.abs(l) > 60) s.fell = true; },
    result: (s) => { const v = s.vv / s.n, w = s.yaw / s.n, R = v / w; return { spadlo: !!s.fell, naklon_st: r1(s.lean / s.n, 1), teorie_st: r1(Math.atan(v * w / G) * 57.3, 1), polomer_m: r1(R, 1), rychlost_kmh: r1(v * 3.6, 1) }; },
  },
  koloBrzda: {
    name: 'Brzdění kola', T: 6,
    setup(sim) { flat(sim); return { c: car(sim, SURF.asfaltSucho, { speed: 25 * KMH }, BIKE), pitch: 0 }; },
    tick(s, t) { if (t < 1) cruise(s.c, 25 * KMH); else { s.c.input.throttle = 0; s.c.input.brake = 0.45 / 0.9; s.t0 ??= { z: s.c.body.pos()[2], v: fwdSpeed(s.c.body) }; } },
    after(s) { if (s.t0 && !s.end && V.len(s.c.body.lin()) < 0.2) s.end = s.c.body.pos()[2]; s.pitch = Math.max(s.pitch, -Math.asin(V.rot(s.c.body.quat(), [0, 0, 1])[1]) * 57.3); },
    result: (s) => ({ draha_m: r1(s.end - s.t0.z, 1), zpomaleni_ms2: r1(s.t0.v ** 2 / 2 / (s.end - s.t0.z), 1), klopeni_st: r1(s.pitch, 1) }),
  },
  chodec: {
    name: 'Sražená postava', T: 9,
    setup(sim, { kmh = 40 }) { flat(sim); const c = car(sim, SURF.asfaltSucho, { pos: [0, 0, -8], speed: kmh * KMH }); return { c, v: kmh * KMH, sim, doll: sim.ragdoll([0, 0.005, 4], Math.PI / 2, [0, 0, 0]), jitter: 0 }; },
    tick(s) {
      if (!s.hit) cruise(s.c, s.v); else { s.c.input.throttle = 0; s.c.input.brake = 1; }
      if (!s.hit) for (const p of s.doll.parts) p.setLin([0, 0, 0]);             // do nárazu stojí
    },
    after(s, t) {
      const p = s.doll.parts[0];
      if (!s.hit && s.c.body.pos()[2] + CAR.half[2] > 3.8) s.hit = { t, z: 4, v: fwdSpeed(s.c.body) };
      if (s.hit) { s.far = p.pos()[2]; const max = Math.max(...s.doll.parts.map((x) => V.len(x.lin()))); s.peak = Math.max(s.peak ?? 0, max); if (t > s.hit.t + 4) s.jitter = Math.max(s.jitter, max); s.gap = Math.max(s.gap ?? 0, ...s.doll.joints.map(() => 0)); }
    },
    result: (s) => ({ odhozeni_m: r1(s.far - s.hit.z, 1), naraz_kmh: r1(s.hit.v * 3.6, 0), nejvyssi_rychlost_casti_ms: r1(s.peak, 1), zbytkovy_pohyb_ms: r1(s.jitter), rozpad_m: r1(spread(s.doll.parts)) }),
  },
  predmety: {
    name: 'Volné předměty', T: 10,
    setup(sim, { n = 50 }) {
      flat(sim); for (const [x, z, hx, hz] of [[-4, 0, 0.2, 4], [4, 0, 0.2, 4], [0, -4, 4, 0.2], [0, 4, 4, 0.2]]) sim.staticShape({ shape: 'box', half: [hx, 1, hz], pos: [x, 1, z] }, 'ohrada');
      const rnd = rng(11), items = [];
      for (let i = 0; i < n; i++) {
        const k = i % 4, shape = ['box', 'cylinder', 'ball', 'box'][k], half = [[0.25, 0.2, 0.2], [0.3, 0.2], [0.16], [0.4, 0.08, 0.15]][k], mass = [8, 12, 0.6, 6][k];
        items.push(sim.dynamic({ shape, half, mass, mu: 0.7, rest: shape === 'ball' ? 0.6 : 0.1, pos: [(i % 6 - 2.5) * 1.05 + rnd() * 0.1, 1 + Math.floor(i / 36) * 0.9 + rnd() * 0.1, (Math.floor(i / 6) % 6 - 2.5) * 1.05 + rnd() * 0.1], quat: V.axis(V.norm([rnd() - 0.5, rnd() - 0.5, rnd() - 0.5]), rnd() * 3), angDamp: 0.3 }));
      }
      return { items };
    },
    tick() {}, after() {},
    result: (s) => ({ spi: s.items.filter((b) => b.asleep()).length, propadlo: s.items.filter((b) => b.pos()[1] < 0.05).length, uteklo: s.items.filter((b) => Math.abs(b.pos()[0]) > 4.2 || Math.abs(b.pos()[2]) > 4.2).length }),
  },
  stoh: {
    name: 'Stoh deseti beden', T: 10,
    setup(sim) { flat(sim); return { items: Array.from({ length: 10 }, (_, i) => sim.dynamic({ shape: 'box', half: [0.25, 0.25, 0.25], mass: 10, mu: 0.6, pos: [0, 0.25 + i * 0.5, 0] })) }; },
    tick() {}, after() {},
    result: (s) => { const p = s.items[9].pos(); return { stoji: p[1] > 4.6, posun_mm: r1(Math.hypot(p[0], p[2]) * 1000, 1), stlaceni_mm: r1((4.75 - p[1]) * 1000, 1) }; },
  },
};
function spread(parts) { const p = parts[0].pos(); return Math.max(...parts.map((b) => V.len(V.add(b.pos(), p, -1)))); }

/** Skládaná scéna pro měření: hráč, okolní auta, padající chodci, předměty a okolí z kvádrů. */
export function streetLoad(sim, { cars = 9, dolls = 3, props = 50, walls = 400, terrain = true } = {}) {
  const rnd = rng(3);
  if (terrain) {
    // město: výškové pole 192 × 192 m po 3 m s mírným zvlněním
    const n = 64, size = 189, h = new Float32Array(n * n), at = (x, z) => 0.6 * Math.sin(x / 23) * Math.cos(z / 31);
    for (let z = 0; z < n; z++) for (let x = 0; x < n; x++) h[z * n + x] = at(x * 3 - size / 2, z * 3 - size / 2);
    sim.heightfield({ n, size, heights: h, center: [0, 0, 0] });
  } else flat(sim);
  for (let i = 0; i < walls; i++) { const a = i / walls * Math.PI * 2, r = 45 + rnd() * 45; sim.staticShape({ shape: 'box', half: [4, 6, 0.2], pos: [Math.cos(a) * r, 5, Math.sin(a) * r], quat: V.yaw(rnd() * 6) }); }
  const list = [];
  for (let i = 0; i < cars; i++) { const R = 14 + (i % 3) * 7, a = Math.floor(i / 3) * Math.PI * 2 / Math.ceil(cars / 3) + (i % 3) * 0.7; list.push({ R, v: 6 + (i % 3) * 1.5, c: car(sim, SURF.asfaltSucho, { pos: [-R * Math.cos(a), 0.65, R * Math.sin(a)], yaw: a, speed: 6 }) }); }
  for (let i = 0; i < dolls; i++) sim.ragdoll([i * 2 - 2, 1.4, 0], i, [1, 0, 2]);
  for (let i = 0; i < props; i++) sim.dynamic({ shape: 'box', half: [0.25, 0.25, 0.25], mass: 10, mu: 0.6, pos: [(i % 10 - 4.5) * 0.8, 2 + Math.floor(i / 30), (Math.floor(i / 10) % 3 - 6) * 0.8], ang: [rnd() * 4, rnd() * 4, 0] });
  return { tick() { for (const { c, R, v } of list) { const p = c.body.pos(), d = Math.hypot(p[0], p[2]) - R, e0 = Math.atan2(p[2], -p[0]) - heading(c.body.quat()), e = Math.atan2(Math.sin(e0), Math.cos(e0)); c.input.steer = Math.max(-0.5, Math.min(0.5, Math.atan(CAR.wheelbase / R) + 0.08 * d + 0.9 * e)); cruise(c, v); } } };
}

/** Odehraje scénu; onStep(t) smí uložit snímek pro ukázku. */
export function play(sim, sc, params = {}, onStep) {
  const s = sc.setup(sim, params);
  if (onStep) onStep(0, s);
  for (let i = 0; i < sc.T * 60; i++) {
    const t = (i + 1) * DT;
    sc.tick(s, t); sim.step();
    const stop = sc.after(s, t);
    if (onStep) onStep(t, s);
    if (stop) break;
  }
  return sc.result(s);
}
