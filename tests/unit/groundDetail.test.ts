import { expect, it, vi } from 'vitest';
import { DETAIL_MAX_HEIGHT, detailDue, detailOwed } from '../../src/core/groundDetail';

const low = 100, high = DETAIL_MAX_HEIGHT + 1;
const base = { height: low, far: false, owed: false, dirty: false, sinceLast: 60_000, loaded: () => true };

it('u země se maluje po posunu hráče i po načtení dlaždic, nejdřív po 1,5 s', () => {
  expect(detailDue(base)).toBe(false);
  expect(detailDue({ ...base, far: true, sinceLast: 0, loaded: () => false })).toBe(true);
  expect(detailDue({ ...base, dirty: true, loaded: () => false })).toBe(true);
  expect(detailDue({ ...base, dirty: true, sinceLast: 1000 })).toBe(false);
});

it('z výšky se textura za hráčem neposouvá, ani se při stálém letu neptá na dlaždice', () => {
  const loaded = vi.fn(() => true);
  expect(detailDue({ ...base, height: high, far: true, loaded })).toBe(false);
  expect(loaded).not.toHaveBeenCalled();
});

it('po přesunu a rychlém vzletu se díra opraví jednou, až jsou dlaždice úplné', () => {
  let tiles = 0, dirty = false, last = -Infinity, painted = 0;
  for (let now = 0; now < 20_000; now += 100) {
    if (now > 1000 && now <= 9000 && now % 1000 === 0) { tiles++; dirty = true; }
    if (!detailDue({ height: high, far: true, owed: false, dirty, sinceLast: now - last, loaded: () => tiles === 8 })) continue;
    painted++; dirty = false; last = now;
  }
  expect(painted).toBe(1);
});

/** hráč letí 60 m/s, `busy` drží malování do 3. sekundy; vrací, kolikrát se malovalo */
function fly(height: (t: number) => number, jumpAt = -1) {
  let owed = false, cx = 0, px = 0, x = 0, painted = 0;
  for (let t = 0; t < 60; t += 0.1) {
    x += 6 + (t >= jumpAt && t < jumpAt + 0.1 ? 2000 : 0);
    const h = height(t), far = Math.abs(x - cx) > 256;
    owed = detailOwed({ owed, far, height: h, moved: Math.abs(x - px) });
    px = x;
    if (t < 3 || !detailDue({ height: h, far, owed, dirty: false, sinceLast: 60_000, loaded: () => t > 8 })) continue;
    painted++; owed = false; cx = x;
  }
  return painted;
}

it('kdo vystoupá před prvním malováním, dostane ho jednou z výšky a za letu už ne', () => {
  let owed = detailOwed({ owed: false, far: true, height: low, moved: 0 });
  expect(owed).toBe(true);
  owed = detailOwed({ owed, far: true, height: high, moved: 6 });
  expect(detailDue({ ...base, height: high, far: true, owed, loaded: () => false })).toBe(false);
  expect(detailDue({ ...base, height: high, far: true, owed })).toBe(true);
});

it('stálý let ve výšce nemaluje nikdy, přesun ve výšce jednou', () => {
  expect(fly(() => high)).toBe(0);
  expect(fly(() => high, 10)).toBe(1);
});
