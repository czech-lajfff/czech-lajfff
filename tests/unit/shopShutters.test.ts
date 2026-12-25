import { afterEach, describe, expect, it } from 'vitest';
import { shopShutterIsActive, shopShutterRemaining, setShopShutter, shopShutterTarget, shopShutterUniforms, updateShopShutter } from '../../src/world/shopShutters';

describe('dočasná roleta výlohy', () => {
  afterEach(() => updateShopShutter(1000));

  it('uses an anonymous, orientation-independent frontage identity', () => {
    const first = shopShutterTarget({ ax: 10, az: 20, bx: 15, bz: 20, nx: 0, nz: 1 });
    const reverse = shopShutterTarget({ ax: 15, az: 20, bx: 10, bz: 20, nx: 0, nz: -1 });
    expect(first.id).toBe(reverse.id);
    expect(first.id).not.toContain('name');
  });

  it('lowers over a short mechanical transition and automatically restores', () => {
    const front = shopShutterTarget({ ax: 1, az: 2, bx: 5, bz: 2, nx: 0, nz: 1 });
    expect(setShopShutter(front, 100, 30)).toBe(true);
    expect(shopShutterIsActive(front.id, 100)).toBe(true);
    updateShopShutter(101.2);
    expect(shopShutterUniforms.uShopShutterDrop.value).toBeCloseTo(0.5, 1);
    expect(shopShutterRemaining(129)).toBe(1);
    updateShopShutter(130);
    expect(shopShutterIsActive(front.id, 130)).toBe(false);
    expect(shopShutterUniforms.uShopShutterOn.value).toBe(0);
    expect(shopShutterUniforms.uShopShutterDrop.value).toBe(0);
  });
});
