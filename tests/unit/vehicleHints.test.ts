import { describe, expect, it, vi } from 'vitest';
import { VehicleManager } from '../../src/vehicles/Vehicles';

const drop = (VehicleManager.prototype as unknown as { dropStaleHints(this: unknown): void }).dropStaleHints;

describe('rady k vozidlu', () => {
  const fleet = (current: unknown, hinted: unknown) => ({ current, hinted, planeTips: ['x'], ctx: { hud: { dismissSource: vi.fn() } } });

  it.each([['výstupu', null], ['přesednutí', { kind: 'taxi' }]])('po %s hned zmizí i s částmi, které ještě čekají', (_, current) => {
    const vm = fleet(current, { kind: 'plane' });
    drop.call(vm);
    expect(vm.ctx.hud.dismissSource.mock.calls).toEqual([['vehicle-hint'], ['car-controls']]);
    expect(vm.planeTips).toEqual([]);
    expect(vm.hinted).toBeNull();
  });

  it('dokud hráč sedí v tomtéž vozidle, zůstanou', () => {
    const car = { kind: 'car' }, vm = fleet(car, car);
    drop.call(vm);
    expect(vm.ctx.hud.dismissSource).not.toHaveBeenCalled();
    expect(vm.planeTips).toEqual(['x']);
  });
});
