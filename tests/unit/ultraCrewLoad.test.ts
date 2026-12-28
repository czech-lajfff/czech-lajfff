// Posádky Ultra se stahují až po zapnutí úrovně: po výpadku sítě musí jít načíst i bez obnovení stránky.
import { afterEach, describe, expect, it, vi } from 'vitest';
import config from '../../vite.config';
import { VehiclePeople } from '../../src/people/VehiclePeople';
import { setUltraPeople } from '../../src/people/ultra/ultraFlag';
import { loadLate } from '../../src/core/loadLate';
import type { PeopleRenderer } from '../../src/people/PeopleRenderer';

vi.mock('../../src/core/loadLate', () => ({ loadLate: vi.fn((load: () => Promise<unknown>) => load()) }));

afterEach(() => setUltraPeople(false));

describe('odložené načtení posádek Ultra', () => {
  it('sestavení jim dá druhý pokus s čerstvou adresou', () => {
    const plugin = (config.plugins as unknown as { name?: string; renderDynamicImport?: (o: { targetModuleId: string }) => unknown }[])
      .flat().find((p) => p?.name === 'retry-late-imports')!;
    expect(plugin.renderDynamicImport!({ targetModuleId: '/x/src/people/ultra/ultraCrew.ts' })).not.toBeNull();
  });

  it('jdou přes loadLate, aby se opakovalo i ve vývoji', async () => {
    setUltraPeople(true);
    new VehiclePeople({ remove() {} } as unknown as PeopleRenderer).update([], [], { x: 0, y: 0, z: 0 }, { temp: 15 }, null);
    expect(loadLate).toHaveBeenCalledTimes(1);
  });
});
