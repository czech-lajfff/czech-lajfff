import { describe, expect, it } from 'vitest';
import { reportData, reportText, type Outcome } from '../../src/benchmark/report';
import { PART_IDS } from '../../src/settings/graphicsParts';
import { QUALITY_PRESETS } from '../../src/settings/Settings';
// @ts-expect-error nástroj bez typů
import { addRow, END, parseReport, PER_AUTHOR, START, sweep, tableRow } from '../../tools/benchmark-report.mjs';

const s = { frames: 100, fps: 58.3, low1: 41, p50: 16.7, p95: 18.2, p99: 24, cpu: 8, gpu: 12 };
const outcome: Outcome = { kind: 'quick', goal: 'max', refresh: 144, gpuTimer: false, unsteady: true, held: false, loadSeconds: 9.6, memoryMb: null, quality: 'custom',
  graphics: { ...QUALITY_PRESETS.ultra, ultraOff: ['grass', 'ao'] }, route: s, routeFull: true, levels: { ultra: s, high: s, medium: s, low: s }, parts: Object.fromEntries(PART_IDS.map((id) => [id, 0.5])) };
const machine = { gpu: 'ANGLE (Intel, Mesa Intel(R) UHD Graphics 630 (CFL GT2), OpenGL 4.6) x_y', userAgent: 'Firefox/140.0 Linux', cores: 12, memory: undefined, screen: [2560, 1440] as [number, number], view: [1280, 720] as [number, number], pixelRatio: 1.5 };
const data = () => JSON.parse(JSON.stringify(reportData(outcome, machine, '4.0.0 abc123')));
const body = (d: unknown) => `### Výsledek / Result\n\nKarta\n\n\`\`\`json\n${JSON.stringify(d)}\n\`\`\``;

describe('ověření hlášení benchmarku', () => {
  it('přijme přesně to, co vytvoří aplikace', () => {
    const r = parseReport(`### Výsledek\n\n${reportText(data())}`);
    expect(r.error).toBeUndefined();
    expect(tableRow(12, r.data)).toBe('| #12 | `ANGLE (Intel, Mesa Intel(R) UHD Graphics 630 (CFL GT2), OpenGL 4.6) x_y` | Firefox 140 | Linux | 1280×720, 144 | nejvyšší | Ultra bez 2 prvků (cíl nedrží) | 58.3 (41), kolísá | 58.3 | 58.3 | 58.3 | 58.3 | `4.0.0 abc123` |');
  });
  it('starší hlášení v:1 bez routeFull bere jako celou trasu, jednu scénu v tabulce označí', () => {
    const old = data(); delete old.routeFull;
    expect(parseReport(body(old)).error).toBeUndefined();
    expect(parseReport(body(old)).data.routeFull).toBe(true);
    const bad = data(); bad.routeFull = 'ne';
    expect(parseReport(body(bad)).error).toMatch(/routeFull/);
    const scene = data(); scene.routeFull = false;
    expect(tableRow(12, scene)).not.toBe(tableRow(12, data()));
    expect(tableRow(12, scene)).toMatch(/jedna scéna/);
  });
  it('projdou i předvolby všech úrovní', () => {
    for (const q of ['low', 'medium', 'high', 'ultra'] as const)
      expect(parseReport(body(reportData({ ...outcome, quality: q, graphics: QUALITY_PRESETS[q] }, machine, ''))).error).toBeUndefined();
  });
  it('odmítne značky, zmínky, odkazy a řádky v textech', () => {
    for (const gpu of ['x | y', '@nekdo', '<img src=x>', '[a](b)', 'https://zlo.example', 'a www.zlo.example', 'a\nb', '`id`', '$(id)', '#1', '', 'x'.repeat(161)]) {
      const d = data(); d.device.gpu = gpu;
      expect(parseReport(body(d)).error, gpu).toMatch(/device/);
    }
    const d = data(); d.build = '$(rm)';
    expect(parseReport(body(d)).error).toMatch(/build/);
  });
  it('odmítne pole navíc, chybějící a mimo rozsah; cizí text se nevrací', () => {
    expect(parseReport(body({ ...data(), zlo: '@vsichni' })).error).toBe('Data obsahují pole navíc.');
    const { route: _, ...less } = data();
    expect(parseReport(body(less)).error).toMatch(/route/);
    for (const change of [(d: any) => { d.route.fps = 1e9; }, (d: any) => { d.route.fps = '60'; }, (d: any) => { d.parts['<b>'] = 1; }, (d: any) => { d.ultraOff = ['| x']; }, (d: any) => { d.device.nick = 'x'; }]) {
      const d = data(); change(d);
      expect(parseReport(body(d)).error).toMatch(/^Pole „\w+“/);
    }
    expect(parseReport(`${body(data())}\n${body(data())}`).error).toMatch(/právě jeden/);
    expect(parseReport('```json\n{"__proto__":1\n```').error).toMatch(/JSON/);
    expect(parseReport(null).error).toBeTruthy();
    expect(parseReport(`\`\`\`json\n"${'x'.repeat(13_000)}"\n\`\`\``).error).toMatch(/dlouhá/);
  });
  it('řádek přidá, při úpravě hlášení nahradí a zbytek těla nechá', () => {
    const empty = `Úvod\n\n${START}\n${END}\n\nKonec`;
    const one = addRow(empty, 5, '| #5 | a |', 'U_a'), two = addRow(one, 55, '| #55 | b |', 'U_b'), again = addRow(two, 5, '| #5 | c |', 'U_a');
    expect(again).toMatch(/^Úvod\n/);
    expect(again).toMatch(/\nKonec$/);
    expect(again).toContain('| #55 | b | <!-- uU_b -->\n| #5 | c | <!-- uU_a -->');
    expect(again).not.toContain('| #5 | a |');
    expect(() => addRow('bez značek', 1, '', 'U_a')).toThrow(/značky/);
    expect(() => tableRow('1; rm', data())).toThrow();
    expect(() => addRow(empty, 1, '', '--> @nekdo')).toThrow(/účet/);
  });
  const empty = `${START}\n${END}`;
  const lines = (b: string) => b.split('\n').filter((l) => l.startsWith('| #')).map((l) => +/\d+/.exec(l)![0]);
  it('jeden běh zpracuje všechna otevřená hlášení, chybné jen označí', () => {
    const good = body(data()), issues = [{ number: 9, body: good, author: { id: 'U_b' } }, { number: 7, body: good, author: { id: 'U_a' } }, { number: 8, body: '@vsichni', author: { id: 'U_c' } }];
    const r = sweep(issues, empty);
    expect(lines(r.body)).toEqual([7, 9]);
    expect(r.steps).toEqual([{ number: 7 }, { number: 8, error: 'V hlášení není právě jeden blok s daty.' }, { number: 9 }]);
    for (const author of [null, {}, { id: '' }, { id: '--> x' }]) {
      const lost = sweep([{ number: 1, body: good, author }, issues[0]], empty);
      expect(lines(lost.body)).toEqual([9]);
      expect(lost.steps[0].error).toMatch(/účet/);
    }
    expect(sweep([], r.body).body).toBe(r.body);
  });
  it('jeden účet tabulku nezahltí a plná tabulka vyřadí nejstarší', () => {
    const from = (n: number, id: string, first = 1) => Array.from({ length: n }, (_, i) => ({ number: first + i, body: body(data()), author: { id } }));
    const other = sweep(from(1, 'U_b'), empty).body;
    expect(lines(sweep(from(40, 'U_a', 2), other).body)).toEqual([1, ...Array.from({ length: PER_AUTHOR }, (_, i) => 42 - PER_AUTHOR + i)]);
    let full = empty;
    for (let i = 1; i <= 600; i++) full = addRow(full, i, tableRow(i, data()), `U_${i}`);
    expect(full.length).toBeLessThanOrEqual(60_000);
    expect(lines(full).at(-1)).toBe(600);
    expect(lines(full)[0]).toBeGreaterThan(1);
  });
});
