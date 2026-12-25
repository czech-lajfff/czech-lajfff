import { describe, expect, it } from 'vitest';
import { VISITOR_ORIGINS, VISITOR_SHARE_TOTAL } from '../../src/data/visitorOrigins';

describe('katalog VISITOR_ORIGINS', () => {
  it('id jsou jedinečná, ve slug tvaru a katalog má 16 zemí včetně zbytku ostatní', () => {
    expect(VISITOR_ORIGINS).toHaveLength(16);
    const ids = VISITOR_ORIGINS.map(o => o.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
    expect(ids[ids.length - 1]).toBe('other');
  });

  it('podíly jsou kladné a jejich součet odpovídá zaokrouhlenému celku 100,1', () => {
    for (const o of VISITOR_ORIGINS) {
      expect(Number.isFinite(o.share), o.id).toBe(true);
      expect(o.share, o.id).toBeGreaterThan(0);
    }
    expect(VISITOR_SHARE_TOTAL).toBeCloseTo(100.1, 6);
    expect(VISITOR_SHARE_TOTAL).toBeCloseTo(VISITOR_ORIGINS.reduce((s, o) => s + o.share, 0), 12);
  });

  it('podíly jednotlivých zemí řadí sestupně, až poslední je zbytek ostatní', () => {
    const named = VISITOR_ORIGINS.slice(0, -1);
    for (let i = 1; i < named.length; i++) {
      expect(named[i].share, named[i].id).toBeLessThanOrEqual(named[i - 1].share);
    }
    expect(VISITOR_ORIGINS[0].id).toBe('germany');
    expect(VISITOR_ORIGINS[0].share).toBe(14.7);
    const other = VISITOR_ORIGINS[VISITOR_ORIGINS.length - 1];
    expect(other.share).toBe(28.5);
    expect(other.share).toBeGreaterThan(VISITOR_ORIGINS[0].share);
  });

  it('jazyky jsou platné kódové značky a známé země mají očekávaný jazyk', () => {
    for (const o of VISITOR_ORIGINS) {
      expect(o.language, o.id).toMatch(/^[a-z]{2}(-[A-Z]{2})?$/);
    }
    const byId = new Map(VISITOR_ORIGINS.map(o => [o.id, o.language]));
    expect(byId.get('germany')).toBe('de');
    expect(byId.get('usa')).toBe('en-US');
    expect(byId.get('uk')).toBe('en-GB');
    expect(byId.get('poland')).toBe('pl');
    expect(byId.get('south-korea')).toBe('ko');
  });

  it('pojmenované země dohromady dávají zbytek po ostatních, tedy 71,6', () => {
    const named = VISITOR_ORIGINS.slice(0, -1).reduce((s, o) => s + o.share, 0);
    expect(named).toBeCloseTo(71.6, 6);
    expect(named + VISITOR_ORIGINS[VISITOR_ORIGINS.length - 1].share).toBeCloseTo(VISITOR_SHARE_TOTAL, 12);
  });
});
