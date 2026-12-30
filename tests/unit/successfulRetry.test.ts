import { describe, expect, it } from 'vitest';
import { hasSuccessfulRetry } from '../lib/successful-retry.mjs';

describe('přerušené stahování ve smoke testu', () => {
  const failed = { sequence: 4, generation: 1, pathname: '/data/roads.bin', status: 200 };

  it('uzná jen pozdější úplnou odpověď 200 téhož souboru v téže relaci stránky', () => {
    expect(hasSuccessfulRetry(failed, [
      { sequence: 5, generation: 1, pathname: '/data/roads.bin', status: 200 },
    ])).toBe(true);
  });

  it('uzná stažení stejného IPR BIN po zrušení před hlavičkami', () => {
    const ipr = { ...failed, pathname: '/data/ipr-3d/t_-5_-2.bin', status: null };
    const success = { ...ipr, sequence: 5, status: 200 };
    expect(hasSuccessfulRetry(ipr, [success])).toBe(true);
    expect(hasSuccessfulRetry(ipr, [])).toBe(false);
    expect(hasSuccessfulRetry(ipr, [{ ...success, generation: 2 }])).toBe(false);
    expect(hasSuccessfulRetry(ipr, [{ ...success, pathname: '/data/ipr-3d/t_-4_-2.bin' }])).toBe(false);
  });

  it.each(['/data/ipr-3d/manifest.p7-06.json', '/data/ipr-3d/osm-links.p7-06.json'])(
    'uzná úplné opakování dílčího katalogu IPR %s po vypršení hlaviček jen v téže relaci',
    pathname => {
      const part = { ...failed, pathname, status: null };
      const retry = { ...part, sequence: 5, status: 200 };
      expect(hasSuccessfulRetry(part, [retry])).toBe(true);
      expect(hasSuccessfulRetry(part, [])).toBe(false);
      expect(hasSuccessfulRetry(part, [{ ...retry, generation: 2 }])).toBe(false);
    },
  );

  it.each(['/data/river.json', '/data/river-levels.json'])('uzná úplné opakování %s po vypršení hlaviček jen v téže relaci', pathname => {
    const river = { ...failed, pathname, status: null };
    const retry = { ...river, sequence: 5, status: 200 };
    expect(hasSuccessfulRetry(river, [retry])).toBe(true);
    expect(hasSuccessfulRetry(river, [])).toBe(false);
    expect(hasSuccessfulRetry(river, [{ ...retry, generation: 2 }])).toBe(false);
  });

  it.each(['transit-osm', 'transit-ferries', 'unlit-paths'])('vyžaduje úplné opakování %s po zrušení bez hlaviček', name => {
    const part = { ...failed, pathname: `/data/${name}.json`, status: null };
    const retry = { ...part, sequence: 5, status: 200 };
    expect(hasSuccessfulRetry(part, [retry])).toBe(true);
    expect(hasSuccessfulRetry(part, [])).toBe(false);
    expect(hasSuccessfulRetry(part, [{ ...retry, status: null }])).toBe(false);
    expect(hasSuccessfulRetry(part, [{ ...retry, generation: 2 }])).toBe(false);
    expect(hasSuccessfulRetry(part, [{ ...retry, pathname: '/data/river.json' }])).toBe(false);
  });

  it('uzná zrušení roads.bin ve WebKitu před hlavičkami jen s grafem i meshi v téže relaci', () => {
    const road = { ...failed, status: null, webkitCanceled: true };
    const retry = { ...failed, sequence: 5 };
    const ready = new Set([1]);
    expect(hasSuccessfulRetry(road, [retry], ready)).toBe(true);
    expect(hasSuccessfulRetry(road, [retry])).toBe(false);
    expect(hasSuccessfulRetry(road, [retry], new Set([2]))).toBe(false);
    expect(hasSuccessfulRetry(road, [], ready)).toBe(false);
    expect(hasSuccessfulRetry(road, [{ ...retry, generation: 2 }], ready)).toBe(false);
    expect(hasSuccessfulRetry(road, [{ ...retry, pathname: '/data/roads-levels.json' }], ready)).toBe(false);
    expect(hasSuccessfulRetry({ ...road, webkitCanceled: false }, [retry], ready)).toBe(false);
  });

  it.each(['/data/roads.bin', '/data/ipr-3d/manifest.json'])(
    'zrušení %s bez hlaviček zůstává chybou i po novém stažení',
    pathname => {
      expect(hasSuccessfulRetry({ ...failed, pathname, status: null }, [
        { ...failed, pathname, sequence: 5 },
      ])).toBe(false);
    },
  );

  it.each([
    { completed: [{ sequence: 3, generation: 1, pathname: '/data/roads.bin', status: 200 }] },
    { completed: [{ sequence: 5, generation: 1, pathname: '/data/roads-okruh.bin', status: 200 }] },
    { completed: [{ sequence: 5, generation: 2, pathname: '/data/roads.bin', status: 200 }] },
    { completed: [{ sequence: 5, generation: 1, pathname: '/data/roads.bin', status: 206 }] },
    { completed: [{ sequence: 5, generation: 1, pathname: '/data/other.bin', status: 200 }] },
  ])('neignoruje selhání bez doloženého opakování: $completed', ({ completed }) => {
    expect(hasSuccessfulRetry(failed, completed)).toBe(false);
  });
});
