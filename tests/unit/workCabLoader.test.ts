import { expect, it, vi } from 'vitest';
import { CAB_KEEP_MS, WorkCabLoader } from '../../src/vehicles/workCabLoader';

const settle = () => new Promise((r) => setTimeout(r, 0));

it('kabina se načte až po nastoupení, vydrží krátké vystoupení a pak se uvolní', async () => {
  let now = 0;
  const load = vi.fn(async (k: string) => ({ k })), dispose = vi.fn(), cabs = new WorkCabLoader(load, dispose, () => now);
  cabs.update(null);
  expect(load).not.toHaveBeenCalled();
  cabs.update('tow'); cabs.update('tow');
  expect(cabs.get('tow')).toBeNull();
  await settle();
  expect(load).toHaveBeenCalledTimes(1);
  expect(cabs.get('tow')).toEqual({ k: 'tow' });
  now = CAB_KEEP_MS - 1; cabs.update(null);
  expect(cabs.get('tow')).not.toBeNull();
  cabs.update('tow'); now += CAB_KEEP_MS + 1; cabs.update('tow');
  expect(dispose).not.toHaveBeenCalled();
  now += CAB_KEEP_MS + 1; cabs.update('waste');
  expect(dispose).toHaveBeenCalledWith({ k: 'tow' });
  expect(cabs.get('tow')).toBeNull();
  await settle();
  cabs.clear();
  expect(dispose).toHaveBeenCalledTimes(2);
  expect([...cabs.ready()]).toEqual([]);
});

it('neúspěch zkusí znovu až po prodlevě', async () => {
  let now = 0;
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const load = vi.fn().mockRejectedValueOnce(new Error('worker')).mockResolvedValue('kabina'), cabs = new WorkCabLoader<string, string>(load, () => {}, () => now);
  cabs.update('tow'); await settle();
  now = 1000; cabs.update('tow');
  expect(load).toHaveBeenCalledTimes(1);
  now = 2001; cabs.update('tow'); await settle();
  expect(cabs.get('tow')).toBe('kabina');
  warn.mockRestore();
});
