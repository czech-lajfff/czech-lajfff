import { afterEach, describe, expect, it, vi } from 'vitest';

async function dataPathWith(fingerprint: string): Promise<string> {
  vi.stubEnv('VITE_DATA_FINGERPRINT', fingerprint);
  vi.resetModules();
  return (await import('../../src/data/dataPath')).dataPath;
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe('cesta k datům s otiskem (#223)', () => {
  it('bez otisku zůstane v data/', async () => {
    expect(await dataPathWith('')).toBe(`${import.meta.env.BASE_URL}data/`);
  });

  it('s otiskem čte neměnnou kopii data/<otisk>/', async () => {
    expect(await dataPathWith('abc123')).toBe(`${import.meta.env.BASE_URL}data/abc123/`);
  });
});
