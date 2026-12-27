import { describe, expect, it } from 'vitest';
import { browserName, gpuName, issueUrl, MAX_URL, memoryStep, reportData, reportText, systemName, type Outcome } from '../../src/benchmark/report';
import { combine, drift, loadMs, refreshRate, summarize, type Summary } from '../../src/benchmark/stats';
import { PART_IDS } from '../../src/settings/graphicsParts';
import { QUALITY_PRESETS, type GraphicsSettings } from '../../src/settings/Settings';

const many = (ms: number, n = 200) => Array.from({ length: n }, () => ms);
const summary = (fps: number, over: Partial<Summary> = {}): Summary => ({ frames: 500, fps, low1: fps * 0.7, p50: 1000 / fps, p95: 1100 / fps, p99: 1300 / fps, cpu: 5, gpu: 8, ...over });

describe('statistika benchmarku', () => {
  it('FPS, percentily a nejhorší procento', () => {
    const s = summarize({ raf: [...many(10, 198), 100, 100], cpu: many(4), gpu: many(7) });
    expect(s).toMatchObject({ frames: 200, p50: 10, p95: 10, low1: 10, cpu: 4, gpu: 7 });
    expect(s.fps).toBeCloseTo(91.7, 1);
    expect(summarize({ raf: [], cpu: [], gpu: [] })).toMatchObject({ frames: 0, fps: 0, low1: 0 });
  });
  it('trasa bere rozestupy ze všech scén a zátěž z nejhorší', () => {
    const s = combine([{ raf: many(10), cpu: many(3), gpu: many(9) }, { raf: many(30), cpu: many(8), gpu: many(5) }]);
    expect(s).toMatchObject({ frames: 400, fps: 50, cpu: 8, gpu: 9 });
    expect(loadMs(s)).toBe(9);
  });
  it('obnovu displeje pozná i s vynechanými snímky', () => {
    expect(refreshRate([...many(16.7, 60), ...many(33.4, 40)])).toBe(60);
    expect(refreshRate(many(8.3))).toBe(120);
    expect(refreshRate(many(6.9))).toBe(144);
    expect(refreshRate([])).toBe(60);
  });
  it('kolísání mezi stejnými měřeními', () => {
    expect(drift({ cpu: 5, gpu: 10 }, { cpu: 5, gpu: 13 })).toBeCloseTo(0.3);
    expect(drift({ cpu: 0, gpu: 0 }, { cpu: 5, gpu: 13 })).toBe(0);
  });
});

describe('hlášení', () => {
  const outcome: Outcome = {
    kind: 'full', goal: 60, refresh: 60, gpuTimer: true, unsteady: true, held: true, loadSeconds: 12.4, memoryMb: 900, quality: 'custom',
    graphics: { ...QUALITY_PRESETS.ultra, ultraOff: ['grass'] }, route: summary(60), routeFull: true,
    levels: { ultra: summary(40), high: summary(60), medium: summary(60), low: summary(60) }, parts: Object.fromEntries(PART_IDS.map((id) => [id, 1.234])),
  };
  const UA = 'Mozilla/5.0 (Linux; Android 14; SM-S918B Build/UP1A) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.6778.39 Mobile Safari/537.36';
  const machine = { gpu: 'ANGLE (NVIDIA, GeForce RTX 4070 | `x` <b>)', userAgent: UA, cores: 8, memory: 8, touch: true, screen: [1920, 1080] as [number, number], view: [1280, 720] as [number, number], pixelRatio: 1.25 };
  const d = reportData(outcome, machine, '4.0.0 abc1234');
  it('zařízení jen hrubě, bez modelu telefonu a znaků pro tabulku', () => {
    expect(browserName(UA)).toBe('Chrome 131');
    expect(systemName(UA)).toBe('Android');
    expect(browserName('Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0')).toBe('Firefox 140');
    expect(browserName('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15')).toBe('Safari 18');
    expect(gpuName(machine.gpu)).toBe('ANGLE (NVIDIA, GeForce RTX 4070 x b )');
    expect(memoryStep(16)).toBe('8+ GB');
    const text = reportText(d);
    expect(text).not.toMatch(/SM-S918B|Mozilla|UP1A/);
    expect(JSON.parse(/```json\n(.*)\n```/.exec(text)![1])).toEqual(JSON.parse(JSON.stringify(d)));
    expect(d.routeFull).toBe(true);
    expect(reportData({ ...outcome, routeFull: false }, machine, '4.0.0 abc1234').routeFull).toBe(false);
    expect(reportText(reportData({ ...outcome, routeFull: false }, machine, '4.0.0 abc1234'))).toMatch(/Nejnáročnější scéna|Most demanding scene/);
  });
  it('i nejdelší hlášení se vejde do adresy, jinak se vloží ze schránky', () => {
    const { url, filled } = issueUrl('https://github.com/x/y/', d, reportText(d));
    expect(filled).toBe(true);
    expect(url.length).toBeLessThan(MAX_URL);
    expect(url).toMatch(/^https:\/\/github\.com\/x\/y\/issues\/new\?template=benchmark\.yml/);
    expect(issueUrl('https://github.com/x/y', d, 'x'.repeat(9000)).filled).toBe(false);
  });
});

