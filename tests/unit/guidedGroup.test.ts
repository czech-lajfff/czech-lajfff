import { describe, expect, it } from 'vitest';
import { arcOrder, guidedSlot, GuidedGroup, pairGlance, partnerOf, type GroupSpace, type Spot } from '../../src/city/guidedGroup';
import { TOUR_ROUTES, tourPhase, tourPose } from '../../src/city/tourGroups';
import { pruneTrail, recordTrail } from '../../src/missions/guideLogic';

const free: GroupSpace = { clear: () => true, open: () => true, settle: (x, z) => ({ x, z }) };
const gap = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.z - b.z);

/** průvodce jde po bodech, skupina za ním stejně jako v misi */
class Tour {
  readonly guide: Spot = { x: 0, z: 0 };
  readonly group: GuidedGroup;
  trail: Spot[] = [{ x: 0, z: 0 }];
  jump = 0;
  closest = Infinity;
  constructor(readonly n: number, space: GroupSpace = free, private readonly dt = 1 / 30) {
    this.group = new GuidedGroup(space);
    this.group.start(Array.from({ length: n }, (_, i) => ({ x: -2 - (i >> 1) * 1.4, z: i % 2 ? 0.36 : -0.36 })), this.trail, Array(n).fill(0));
  }
  step(vx = 0, vz = 0): void {
    const { guide, group, trail, dt } = this, last = { ...guide }, was = group.walkers.map(({ x, z }) => ({ x, z }));
    guide.x += vx * dt; guide.z += vz * dt;
    expect(recordTrail(trail, last, guide)).toBe(true);
    group.update(dt, guide, Math.hypot(vx, vz), trail);
    const length = trail.length;
    pruneTrail(trail, group.cursors(length).map((c) => Math.max(0, c - 3)));
    group.dropped(length - trail.length);
    group.walkers.forEach((w, i) => { this.jump = Math.max(this.jump, gap(w, was[i]) / dt); });
    for (const [i, a] of group.walkers.entries()) for (const b of group.walkers.slice(0, i)) this.closest = Math.min(this.closest, gap(a, b));
  }
  walk(x: number, z: number, speed = 1.4): void {
    for (let d = gap(this.guide, { x, z }); d > 0.03; d = gap(this.guide, { x, z })) {
      const v = Math.min(speed, d / this.dt);
      this.step((x - this.guide.x) / d * v, (z - this.guide.z) / d * v);
    }
  }
  wait(s: number): void { for (let t = 0; t < s; t += this.dt) this.step(); }
}

describe('skupina za průvodcem', () => {
  it('řady po dvou, z lichého počtu vznikne trojice; rozestupy odpovídají zadání', () => {
    for (let n = 2; n <= 25; n++) {
      const slots = Array.from({ length: n }, (_, i) => guidedSlot(i, n)), rows = new Map<number, number[]>();
      slots.forEach((s, i) => { const row = Math.round((s.back - 2) / 1.4); rows.set(row, [...rows.get(row) ?? [], i]); });
      const backs: number[] = [];
      for (const row of rows.values()) {
        expect([2, 3]).toContain(row.length);
        const lats = row.map((i) => slots[i].lat).sort((a, b) => a - b);
        for (let k = 1; k < lats.length; k++) { expect(lats[k] - lats[k - 1]).toBeGreaterThanOrEqual(0.6); expect(lats[k] - lats[k - 1]).toBeLessThanOrEqual(0.8); }
        backs.push(row.reduce((a, i) => a + slots[i].back, 0) / row.length);
      }
      expect(backs[0]).toBeGreaterThan(1.5); expect(backs[0]).toBeLessThan(2.5);
      for (let k = 1; k < backs.length; k++) { expect(backs[k] - backs[k - 1]).toBeGreaterThanOrEqual(1.2); expect(backs[k] - backs[k - 1]).toBeLessThanOrEqual(1.6); }
      for (let i = 0; i < n; i++) expect(Math.abs(slots[i].back - slots[partnerOf(i, n)].back)).toBeLessThan(0.1);
      expect([...arcOrder(n)].sort((a, b) => a - b)).toEqual(slots.map((_, i) => i));
    }
  });

  it('dvojice se na sebe občas podívá ve stejnou chvíli', () => {
    let looking = 0;
    for (let t = 0; t < 110; t++) { expect(pairGlance(0, 4, t)).toBe(pairGlance(1, 4, t)); looking += Number(pairGlance(0, 4, t)); }
    expect(looking).toBeGreaterThan(10); expect(looking).toBeLessThan(50);
  });

  it.each([4, 5, 6])('%i lidí jde vedle sebe i po zatáčce, nikdo neskáče ani nestojí v druhém', (n) => {
    const t = new Tour(n);
    t.walk(15, 0);
    const abreast = () => { for (let i = 0; i < n; i++) { const d = gap(t.group.walkers[i], t.group.walkers[partnerOf(i, n)]); expect(d).toBeGreaterThan(0.55); expect(d).toBeLessThan(0.95); } };
    abreast();
    for (const w of t.group.walkers.slice(0, 2)) { expect(gap(w, t.guide)).toBeGreaterThan(1.5); expect(gap(w, t.guide)).toBeLessThan(2.7); }
    t.walk(15, 12);
    abreast();
    for (const w of t.group.walkers) { expect(Math.abs(w.x - 15)).toBeLessThan(0.85); expect(Math.abs(Math.sin(w.heading))).toBeLessThan(0.2); }
    expect(t.jump).toBeLessThan(3.1);
    expect(t.closest).toBeGreaterThan(0.45);
  });

  it.each([4, 5])('%i lidí projde úzkým průchodem za sebou a potom se zase rozestoupí', (n) => {
    // průchod široký 1,4 m mezi x = 12 a 16
    const wall = (x: number, z: number) => x > 12 && x < 16 && Math.abs(z) > 0.7;
    const t = new Tour(n, {
      clear: (x, z) => !(x > 11.75 && x < 16.25 && Math.abs(z) > 0.45),
      open: (ax, az, bx, bz) => !wall(bx, bz) && !wall((ax + bx) / 2, (az + bz) / 2),
      settle: (x, z) => ({ x, z }),
    });
    let single = false;
    for (let x = 0.5; x <= 34; x += 0.5) {
      t.walk(x, 0);
      for (const w of t.group.walkers) if (w.x > 12 && w.x < 16) expect(Math.abs(w.z)).toBeLessThan(0.45);
      if (t.group.narrow) single = true;
    }
    expect(single).toBe(true);
    expect(t.group.narrow).toBe(false);
    for (let i = 0; i < n; i++) expect(gap(t.group.walkers[i], t.group.walkers[partnerOf(i, n)])).toBeLessThan(0.95);
    expect(t.closest).toBeGreaterThan(0.4);
  });

  it.each([4, 5, 8])('%i lidí se při výkladu rozestoupí do půlkruhu čelem k průvodci a znovu vyjde', (n) => {
    const t = new Tour(n);
    t.walk(15, 0);
    t.wait(8);
    for (const w of t.group.walkers) {
      const d = gap(w, t.guide);
      expect(d).toBeGreaterThan(1.4); expect(d).toBeLessThan(3);
      expect(w.x).toBeLessThan(t.guide.x + 0.5);
      expect(Math.cos(w.heading - Math.atan2(t.guide.x - w.x, t.guide.z - w.z))).toBeGreaterThan(0.99);
      expect(w.speed).toBe(0);
    }
    const zs = t.group.walkers.map((w) => w.z);
    expect(Math.max(...zs) - Math.min(...zs)).toBeGreaterThan(2);
    expect(t.closest).toBeGreaterThan(0.45);
    // průvodce se otočí a projde skupinou zpátky
    t.walk(0, 0);
    for (const w of t.group.walkers) { expect(w.x).toBeGreaterThan(t.guide.x + 1.3); expect(gap(w, t.guide)).toBeLessThan(2.6 + 1.6 * Math.ceil(n / 2)); }
    expect(t.jump).toBeLessThan(3.1);
  });

  it('bez místa na půlkruh zůstanou v doslechu a při pěti snímcích za sekundu dojdou také', () => {
    const t = new Tour(4, { clear: () => false, open: () => false, settle: (x, z) => ({ x, z }) }, 0.2);
    t.walk(12, 0);
    t.wait(8);
    for (const w of t.group.walkers) expect(gap(w, t.guide)).toBeLessThan(5);
  });

  it.each([1 / 144, 1 / 60, 1 / 30, 1 / 20])('při délce snímku %f s jde ustáleně, bez cukání', (dt) => {
    const t = new Tour(5, free, dt);
    t.walk(15, 0);
    const speeds: number[] = [];
    for (let i = 0; i < 2 / dt; i++) {
      const was = t.group.walkers.map(({ x, z }) => ({ x, z }));
      t.step(1.4, 0);
      t.group.walkers.forEach((w, k) => speeds.push(gap(w, was[k]) / dt));
    }
    expect(Math.min(...speeds)).toBeGreaterThan(1.1);
    expect(Math.max(...speeds)).toBeLessThan(1.7);
  });

  it('koho zdrží překážka, tomu cíl neuteče a po uvolnění dojde po stopě', () => {
    let blocked = true;
    const t = new Tour(4, { clear: () => true, open: () => true, settle: (x, z) => ({ x: blocked ? Math.min(x, 3) : x, z }) });
    t.walk(10, 0); t.walk(10, 6);
    for (const w of t.group.walkers) expect(w.s).toBeLessThan(5.5);
    blocked = false;
    t.walk(10, 8); t.wait(10);
    for (const w of t.group.walkers) expect(gap(w, t.guide)).toBeLessThan(4);
    expect(t.jump).toBeLessThan(3.1);
  });

  it.each([0.3, 0.35, 0.4, 0.6].flatMap((off) => [144, 60, 30].map((fps) => [off, fps])))('kolem rohu %f m od zdi projdou všichni při %i snímcích za sekundu', (off, fps) => {
    // dům zabírá x < 10 − off, z > off; průvodce ho obchází zprava
    const cx = 10 - off, inside = (x: number, z: number, r = 0) => x < cx + r && z > off - r;
    const t = new Tour(5, {
      clear: (x, z) => !inside(x, z, 0.25),
      open: (ax, az, bx, bz) => { for (let k = 0; k <= 40; k++) if (inside(ax + (bx - ax) * k / 40, az + (bz - az) * k / 40)) return false; return true; },
      settle: (x, z) => {
        const dx = x - cx, dz = off - z; // vzdálenost od zdí, kladná venku
        if (dx >= 0.25 || dz >= 0.25) return { x, z };
        if (dx > 0 && dz > 0) { const d = Math.hypot(dx, dz); return d >= 0.25 ? { x, z } : { x: cx + dx / d * 0.25, z: off - dz / d * 0.25 }; }
        return dx > dz ? { x: cx + 0.25, z } : { x, z: off - 0.25 };
      },
    }, 1 / fps);
    t.walk(10, 0); t.walk(10, 14);
    for (const w of t.group.walkers) expect(gap(w, t.guide)).toBeLessThan(9);
    t.wait(8);
    for (const w of t.group.walkers) expect(gap(w, t.guide)).toBeLessThan(4.5);
  });

  for (const fps of [60, 30, 20]) it.each([0.3, 0.5, 0.75, 1, 1.25, 1.6])(`po výkladu na konci zdi se celá skupina sejde i na její druhé straně při ${fps} snímcích za sekundu, odstup %f m`, off => {
    for (const past of [-0.6, 0.1, 0.5, 1.2]) for (const back of [true, false]) {
      // tenká zeď z = off, končí v x = 10
      const settle = (x: number, z: number) => {
        const cx = Math.min(x, 10), dx = x - cx, dz = z - off, d = Math.hypot(dx, dz);
        return d >= 0.25 ? { x, z } : d > 1e-6 ? { x: cx + dx / d * 0.25, z: off + dz / d * 0.25 } : { x, z: off - 0.25 };
      };
      const t = new Tour(4, {
        clear: (x, z) => { const p = settle(x, z); return p.x === x && p.z === z; },
        open: (ax, az, bx, bz) => (az - off) * (bz - off) >= 0 || ax + (bx - ax) * (off - az) / (bz - az) > 10,
        settle,
      }, 1 / fps), corner = Math.max(10 + past, 10.5);
      t.walk(10 + past, 0); t.wait(8);
      t.walk(corner, 0);
      if (back) { t.walk(corner, off + 1); t.walk(corner - 10, off + 1); } else t.walk(corner, off + 11);
      t.wait(8);
      for (const w of t.group.walkers) expect(gap(w, t.guide), `${off} m od zdi, ${past} m za koncem`).toBeLessThan(5);
    }
  });

  it.each([120, 144])('za rohem domu dojde i poslední, komu cíl po stopě utekl na místo, při %i snímcích za sekundu', (fps) => {
    // dům x > 0, |z| < 1,5; průvodce obejde roh 0,3 m od zdi, krátce zastaví a popojde
    const near = (x: number, z: number) => { const cx = Math.max(0, x), cz = Math.max(-1.5, Math.min(1.5, z)); return { cx, cz, d: Math.hypot(x - cx, z - cz) }; };
    const group: GuidedGroup = new GuidedGroup({
      clear: (x, z) => near(x, z).d >= 0.25,
      open: (ax, az, bx, bz) => {
        let from = 0, to = 1;
        for (const [a, d, lo, hi] of [[ax, bx - ax, 0, 1e9], [az, bz - az, -1.5, 1.5]]) {
          if (Math.abs(d) < 1e-12) { if (a <= lo || a >= hi) return true; continue; }
          const p = (lo - a) / d, q = (hi - a) / d;
          from = Math.max(from, Math.min(p, q)); to = Math.min(to, Math.max(p, q));
        }
        return from >= to;
      },
      settle: (x, z) => {
        const { cx, cz, d } = near(x, z);
        if (d >= 0.25) return { x, z };
        if (d > 1e-9) return { x: cx + (x - cx) / d * 0.25, z: cz + (z - cz) / d * 0.25 };
        const w = group.walkers.reduce((a, b) => (gap(b, { x, z }) < gap(a, { x, z }) ? b : a));
        return w.x < 0 ? { x: -0.25, z } : { x, z: (Math.sign(w.z) || 1) * 1.75 };
      },
    });
    const guide = { x: 8, z: -1.8 }, trail = [{ ...guide }];
    group.start([0, 1, 2, 3].map((i) => ({ x: 9.9 + (i >> 1) * 0.5, z: -1.8 - i % 2 })), trail, [0, 0, 0, 0]);
    const step = (x: number, z: number) => {
      const last = { ...guide }, speed = gap(last, { x, z }) * fps;
      guide.x = x; guide.z = z;
      recordTrail(trail, last, guide);
      group.update(1 / fps, guide, speed, trail);
      const had = trail.length;
      pruneTrail(trail, group.cursors(had).map((c) => Math.max(0, c - 3)));
      group.dropped(had - trail.length);
    };
    const wait = (s: number) => { for (let i = 0; i < s * fps; i++) step(guide.x, guide.z); };
    const walk = (x: number, z: number) => {
      for (let d = gap(guide, { x, z }); d >= 0.01; d = gap(guide, { x, z })) {
        const k = Math.min(d, 1.4 / fps) / d;
        step(guide.x + (x - guide.x) * k, guide.z + (z - guide.z) * k);
      }
    };
    walk(-0.3, -1.8); walk(-0.3, 1.8); walk(1.5, 1.8); wait(2); walk(7.5, 1.8); wait(20);
    expect(group.standing).toBe(true);
    for (const w of group.walkers) expect(gap(w, guide)).toBeLessThan(4);
  });

  it('kolemjdoucí na trase skupinu do zástupu nesrovná', () => {
    const t = new Tour(4, { ...free, clear: (_x, _z, people) => !people });
    t.walk(12, 0);
    expect(t.group.narrow).toBe(false);
  });

  it('naváže na uloženou stopu ze starší verze', () => {
    const group = new GuidedGroup(free), trail = Array.from({ length: 6 }, (_, i) => ({ x: i * 0.9, z: 0 }));
    group.start([3, 2, 1, 0].map((i) => ({ x: i * 0.9, z: 0 })), trail, [4, 3, 2, 1]);
    expect(group.cursors(6)).toEqual([4, 3, 2, 1]);
    for (let i = 0; i < 90; i++) group.update(1 / 30, trail[5], 0, trail);
    for (const w of group.walkers) expect(gap(w, trail[5])).toBeLessThan(3);
  });

  it('v fits() nepošle do space.open NaN, když cíl leží na místě člena skupiny', () => {
    const seen: number[] = [];
    const space: GroupSpace = {
      clear: () => true,
      open: (ax, az, bx, bz) => { seen.push(ax, az, bx, bz); return Number.isFinite(ax + az + bx + bz); },
      settle: (x, z) => ({ x, z }),
    };
    const group = new GuidedGroup(space);
    // Průvodce zastaví v (0, 3) (stopAt = 3); turista stojí přímo na stopě v (0, 1).
    // Při opětovném odchodu průvodce `stop()` zkouší `fits(w, at(s = 1))` = `fits((0,1), (0,1))`.
    const trail = [{ x: 0, z: 0 }, { x: 0, z: 3 }];
    group.start([{ x: 0, z: 1 }], trail, [0]);
    for (let i = 0; i < 60; i++) group.update(1 / 30, { x: 0, z: 3 }, 0, trail);
    const w = group.walkers[0];
    w.stand = { x: 0, z: 1 };
    w.x = 0; w.z = 1;
    group.standing = true;
    seen.length = 0;
    group.update(1 / 30, { x: 0, z: 4 }, 1, trail);
    expect(seen.every(Number.isFinite)).toBe(true);
    expect(w.s).toBeGreaterThanOrEqual(1);
  });
});

describe('výpravy na Královské cestě', () => {
  it.each([9, 10, 26])('výprava o %i lidech jde plynule celý okruh i na zastávku', (n) => {
    for (const r of TOUR_ROUTES) for (let i = 1; i < n; i++) {
      const loop = 75 + r.length / 1.1;
      let last = tourPose(r, tourPhase(r, 43200), i, n), top = 0;
      for (let s = 0.25; s <= loop; s += 0.25) { const p = tourPose(r, tourPhase(r, 43200 + s), i, n); top = Math.max(top, gap(p, last) / 0.25); last = p; }
      expect(top).toBeLessThan(3);
    }
  });
});
