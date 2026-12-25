import { describe, expect, it, vi } from 'vitest';
import { loadManifest } from '../../src/data/manifestVersion';
import { FORMAT_VERSION } from '../../src/data/worldCodec.mjs';
import manifest from '../../public/data/world/index.json';

describe('verze manifestu', () => {
  it('vydaná data odpovídají kodeku', () => expect(manifest.version).toBe(FORMAT_VERSION));
  it.each([
    [FORMAT_VERSION, FORMAT_VERSION, ['default']],
    [999, FORMAT_VERSION, ['default', 'reload']],
    [998, 999, ['default', 'reload']],
  ] as const)('při verzích %s → %s načte index jen podle potřeby', async (first, last, modes) => {
    const read = vi.fn().mockResolvedValueOnce({ version: first }).mockResolvedValue({ version: last });
    const retry = vi.fn();
    expect((await loadManifest(read, retry)).version).toBe(last);
    expect(read.mock.calls.map(([cache]) => cache)).toEqual(modes);
    expect(retry).toHaveBeenCalledTimes(modes.length - 1);
  });
});
