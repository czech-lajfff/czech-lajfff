import { describe, expect, it, vi } from 'vitest';
import { bugReport } from '../../src/core/diagnostics';
import { FrameWindow } from '../../src/core/Telemetry';
import { MAX_TRAIL, Trail, ask, deviceText, trail } from '../../src/core/trail';

describe('průběh před pádem', () => {
  it('spojí postup dlaždic do jednoho kroku a drží jen poslední záznamy', () => {
    const trail = new Trail();
    for (let i = 1; i <= 40; i++) trail.add('load', `Dlaždice ${i} / 40`, i * 1000);
    expect(trail.items).toEqual([{ seconds: 1, key: 'report.trail.load', detail: 'Dlaždice #' }]);
    for (let i = 0; i < 40; i++) trail.add(i % 2 ? 'hidden' : 'visible', '', 50_000);
    expect(trail.items).toHaveLength(MAX_TRAIL);
  });

  it('zapíše zaseknutí viditelné karty, řadu za sebou jedním řádkem', () => {
    const trail = new Trail();
    trail.add('title', '', 0);
    for (const at of [100, 116, 1000, 5200, 5216, 7316]) trail.frame(at);
    expect(trail.items.slice(1)).toEqual([{ seconds: 7, key: 'report.trail.stall', detail: '4.2 s (2×)' }]);
    trail.add('hidden', '', 8000);
    trail.rest();
    trail.add('visible', '', 90_000);
    trail.frame(90_016);
    expect(trail.items.at(-1)!.key).toBe('report.trail.visible');
    trail.add('flight', '', 90_020);
    trail.frame(92_016);
    expect(trail.items.at(-1)).toMatchObject({ key: 'report.trail.stall', detail: '2.0 s' });
  });

  it('dotaz prohlížeče není zaseknutí, ani když ho člověk zruší', () => {
    vi.stubGlobal('confirm', () => false);
    const before = trail.items.length;
    trail.frame(1000);
    expect(ask('Přepsat?')).toBe(false);
    trail.frame(60_000);
    expect(trail.items).toHaveLength(before);
    vi.unstubAllGlobals();
  });

  it('plný průběh se do předvyplněné adresy vejde', () => {
    const trail = new Trail();
    for (let i = 0; i < MAX_TRAIL; i++) trail.add('load', `Příprava města a střech podle úřední mapy ${'ěščř'[i % 4]}`, i * 9000);
    const { text, github } = bugReport({ build: '0.1.0 abc123def456', release: 'alpha-2026-12-26-2', quality: 'ultra',
      browser: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36',
      gpu: 'ANGLE (AMD, AMD Radeon RX 6700 XT (0x000073DF) Direct3D11 vs_5_0 ps_5_0, D3D11)', device: deviceText({ hardwareConcurrency: 16, deviceMemory: 8 }, 900 * 1048576),
      trail: trail.items, frames: new FrameWindow().stats(), render: { calls: 1, triangles: 2, geometries: 3, textures: 4 },
      errors: [{ message: 'crash: gpu', stack: [], seconds: 230, count: 1 }] }, 'gpu');
    expect(text).toContain('Paměť a procesor: JS 900 MB, RAM ≥ 8 GB, CPU 16×');
    expect(text).toContain('Průběh:\n[0 s] načítání: Příprava');
    expect(github.filled).toBe(true);
  });
});
