import { describe, expect, it } from 'vitest';
import {
  addSpan, MAINTENANCE_KINDS, MIN_COVERAGE, shiftLimit, spanLength, WORK_SPEED, type Span,
} from '../../src/activities/maintenanceLogic';

describe('maintenanceLogic', () => {
  it('spanLength sčítá délky intervalů a prázdný seznam má nulu', () => {
    expect(spanLength([])).toBe(0);
    expect(spanLength([[0, 2]])).toBe(2);
    expect(spanLength([[0, 2], [5, 9], [9.5, 10]])).toBe(6.5);
  });

  it('spanLength po sloučení překryvů addSpan odpovídá skutečně pokryté délce', () => {
    const spans: Span[] = [];
    expect(addSpan(spans, 0, 10)).toBe(10);
    expect(spanLength(spans)).toBe(10);
    expect(addSpan(spans, 5, 15)).toBe(5);
    expect(spanLength(spans)).toBe(15);
    expect(addSpan(spans, 20, 25)).toBe(5);
    expect(spanLength(spans)).toBe(20);
  });

  it('opětovné přidání už pokrytého úseku nepřidá nic a délku nezmění', () => {
    const spans: Span[] = [[0, 10], [20, 25]];
    expect(addSpan(spans, 2, 8)).toBe(0);
    expect(addSpan(spans, 0, 10)).toBe(0);
    expect(spanLength(spans)).toBe(15);
    expect(spans).toEqual([[0, 10], [20, 25]]);
  });

  it('prázdný nebo převrácený interval addSpan odmítne', () => {
    const spans: Span[] = [[0, 5]];
    expect(addSpan(spans, 10, 10)).toBe(0);
    expect(addSpan(spans, 12, 10)).toBe(0);
    expect(spans).toEqual([[0, 5]]);
  });

  it('shiftLimit vychází z minuty základny, metrů a času na silnici, vždy zaokrouhleno nahoru', () => {
    expect(shiftLimit(0, 0)).toBe(60);
    expect(shiftLimit(400, 30)).toBe(190);
    expect(shiftLimit(401, 0)).toBe(161);
    expect(shiftLimit(4, 0)).toBe(61);
    expect(shiftLimit(0, 0.2)).toBe(61);
  });

  it('pracovní rychlost je 30 km/h přepočtených na m/s a minimální pokrytí je 75 %', () => {
    expect(WORK_SPEED).toBeCloseTo(30 / 3.6, 10);
    expect(MIN_COVERAGE).toBe(0.75);
    expect(MAINTENANCE_KINDS).toEqual(['sweep', 'water', 'salt', 'plough']);
  });
});
