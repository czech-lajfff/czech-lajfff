import { describe, expect, it } from 'vitest';
import { laneBank, laneLength, lanePoint, LANE_SWAY, MAX_FRAMES, rinkLanes, skaterSlots, spectatorSpots } from '../../src/attractions/rinkCrowd';
import { rinkPanels, skateFrameGeometry } from '../../src/attractions/rinkModel';
import { RINK_SITES } from '../../src/attractions/rinkSites';
import { skaterCount, type RinkId } from '../../src/attractions/rinkSchedule';

const rinks = Object.entries(RINK_SITES).map(([id, s]) => ({ id: id as RinkId, w: s.width / 2, l: s.length / 2 }));

describe('lidé na kluzišti', () => {
  it('dráha je uzavřená, plynulá a směr odpovídá pohybu proti směru hodin', () => {
    for (const { w, l } of rinks) for (const { r } of rinkLanes(w)) {
      const P = laneLength(w, l, r), step = 0.05;
      for (let s = 0; s < P; s += 0.41) {
        const a = lanePoint(w, l, r, s), b = lanePoint(w, l, r, s + step);
        expect(Math.hypot(b.u - a.u, b.v - a.v)).toBeCloseTo(step, 3);
        expect(((b.u - a.u) * Math.sin(a.heading) + (b.v - a.v) * Math.cos(a.heading)) / step).toBeGreaterThan(0.99);
        // u = východ, v = jih: proti směru hodin při pohledu shora
        expect(a.u * (b.v - a.v) - a.v * (b.u - a.u)).toBeLessThan(0);
      }
      expect(lanePoint(w, l, r, P + 1).u).toBeCloseTo(lanePoint(w, l, r, 1).u, 6);
    }
  });

  it('ve špičce se dvacet minut nikdo nesrazí a nikdo nevyjede z ledu', () => {
    for (const { id, w, l } of rinks) {
      const lanes = rinkLanes(w), slots = skaterSlots(w, skaterCount(id, 17, 0, 0), true);
      for (let t = 0; t < 1200; t += 0.7) {
        const p = slots.map((k) => {
          const q = lanePoint(w, l, lanes[k.lane].r, k.at * laneLength(w, l, lanes[k.lane].r) + lanes[k.lane].speed * t);
          return { u: q.u + Math.cos(q.heading) * k.inner, v: q.v - Math.sin(q.heading) * k.inner };
        });
        let gap = Infinity;
        for (const [i, a] of p.entries()) {
          if (Math.abs(a.u) > w - 0.5 || Math.abs(a.v) > l - 0.5) gap = -1;
          for (let j = i + 1; j < p.length; j++) {
            // dvojice jede vedle sebe ve stejném rytmu, ostatní se kolem své dráhy vlní
            const d = Math.hypot(a.u - p[j].u, a.v - p[j].v);
            gap = Math.min(gap, slots[j].pair && j === i + 1 ? d + 0.15 : d - 2 * LANE_SWAY);
          }
        }
        expect(gap, `${id} ${t}`).toBeGreaterThan(0.7);
      }
    }
  });

  it('jezdí děti, dospělí i senioři, u mantinelu děti s hrazdičkou; večer jen dospělí', () => {
    for (const { id, w } of rinks) {
      const slots = skaterSlots(w, skaterCount(id, 17, 0, 0), true), frames = slots.filter((s) => s.frame);
      expect(new Set(slots.map((s) => s.kind))).toEqual(new Set(['adult', 'child', 'senior']));
      expect(frames.length).toBeGreaterThanOrEqual(3);
      expect(frames.length).toBeLessThanOrEqual(MAX_FRAMES);
      expect(frames.every((s) => s.kind === 'child' && s.lane === 0)).toBe(true);
      expect(skaterSlots(w, 12, false).every((s) => s.kind === 'adult' && !s.frame)).toBe(true);
      // odchod lidí po špičce ostatní nepřesune
      expect(skaterSlots(w, 7, true)).toEqual(slots.slice(0, 7));
    }
  });

  it('jezdí pár dvojic za ruce, na obou plochách a i večer', () => {
    for (const { id, w } of rinks) for (const kids of [true, false]) {
      const slots = skaterSlots(w, skaterCount(id, 17, 0, 0), kids), pairs = slots.flatMap((s, i) => (s.pair ? [[slots[i - 1], s]] : []));
      expect(pairs.length).toBeGreaterThanOrEqual(2);
      for (const [a, b] of pairs) { expect([a.lane, a.at, a.kind, a.pair]).toEqual([b.lane, b.at, 'adult', undefined]); expect(b.inner).toBeGreaterThan(0.5); }
    }
  });

  it('v oblouku se bruslař naklání dovnitř, na rovině jede rovně a přechod je plynulý', () => {
    for (const { w, l } of rinks) for (const { r, speed } of rinkLanes(w)) {
      const P = laneLength(w, l, r), straight = 2 * (l - w), arc = straight + Math.PI * r / 2;
      expect(laneBank(w, l, r, straight / 2, speed)).toBeCloseTo(0, 6);
      expect(laneBank(w, l, r, arc, speed)).toBeCloseTo(Math.atan(speed * speed / r / 9.81), 2);
      for (let s = 0; s < P; s += 0.1) expect(Math.abs(laneBank(w, l, r, s + 0.1, speed) - laneBank(w, l, r, s, speed))).toBeLessThan(0.02);
    }
  });

  it('diváci stojí za mantinelem čelem k ledu, brána a pokladna zůstanou volné', () => {
    for (const { w, l } of rinks) {
      const spots = spectatorSpots(w, l);
      for (const [i, s] of spots.entries()) {
        for (const [x, z, sx, sz] of rinkPanels(w, l)) expect(Math.abs(s.u - x) > sx / 2 + 0.3 || Math.abs(s.v - z) > sz / 2 + 0.3).toBe(true);
        expect(Math.abs(s.u) > w || Math.abs(s.v) > l).toBe(true);
        // krok před divákem je blíž ledu
        const u = s.u + Math.sin(s.heading) * 0.4, v = s.v + Math.cos(s.heading) * 0.4;
        expect(Math.max(Math.abs(u) - w, Math.abs(v) - l)).toBeLessThan(Math.max(Math.abs(s.u) - w, Math.abs(s.v) - l));
        if (s.u < -w) expect(s.v < -1.8 || s.v > 5).toBe(true);
        for (const o of spots.slice(i + 1)) expect(Math.hypot(o.u - s.u, o.v - s.v)).toBeGreaterThan(0.6);
      }
    }
  });

  it('hrazdička je malá a stojí na ledě', () => {
    const g = skateFrameGeometry();
    g.computeBoundingBox();
    expect(g.boundingBox!.min.y).toBeGreaterThan(-0.02);
    expect(g.boundingBox!.max.y).toBeLessThan(0.8);
    expect(g.getAttribute('position').count / 3).toBeLessThan(400);
  });
});
