import { describe, expect, it } from 'vitest';
import { captureGpuLoss, bugReport, ultraFallText, ErrorLog, MAX_ERRORS, qualityLine, screenLine, cleanMessage, cleanStack, reportText } from '../../src/core/diagnostics';
import { releaseTag } from '../../src/core/release';
import pkg from '../../package.json';
import { StartGuard, nextStart, NO_FALLS } from '../../src/settings/startGuard';
import { applyPreset, defaultSettings } from '../../src/settings/Settings';
import { runStore, takeFailure } from '../../src/settings/startRuns';
import { FrameWindow } from '../../src/core/Telemetry';

const input = (log: ErrorLog, build = '1.2.3 abc123def456', loss?: ReturnType<typeof captureGpuLoss>) => {
  const frames = new FrameWindow();
  for (let i = 0; i < 10; i++) frames.push(20, 8);
  return reportText({ loss, build, browser: 'Firefox/140', gpu: 'Intel UHD 630', quality: 'medium', frames: frames.stats(),
    render: { calls: 101, triangles: 250_000, geometries: 7, textures: 9 }, errors: log.items });
};

describe('hlášení chyb', () => {
  it('ze zprávy odstraní místo, adresu, e-mail a úryvek uloženého postupu', () => {
    expect(cleanMessage('Dlaždice 12_-3: chybí náhradní LOD1.')).toBe('Dlaždice #: chybí náhradní LOD1.');
    expect(cleanMessage('NaN at 14.4213, -50.0875 height 12.5')).toBe('NaN at # height #');
    expect(cleanMessage('HTTP 404 https://example.cz/tajne/world/12_8.bin?klic=1')).toBe('HTTP 404 #.bin');
    expect(cleanMessage('user jan.novak@example.cz failed')).toBe('user [e-mail] failed');
    // starší znění (Node 18) vstup necituje, novější ano; test zkouší obě nezávisle na verzi Node
    let message = '';
    try { JSON.parse('{"pos":[123.4,567.8],"photos":x}'); } catch (e) { message = (e as Error).message; }
    expect(message).not.toBe('');
    for (const text of [message, 'Unexpected token x in JSON at position 30',
      'Unexpected token \'x\', "{"pos":[123.4,567.8],"photos":x}" is not valid JSON',
      'Unexpected token \'x\', ..."67.8],"photos":x}" is not valid JSON'])
      expect(cleanMessage(text)).not.toMatch(/"pos"|photos|123\.4|67\.8/);
    expect(cleanMessage('Unexpected token \'x\', ..."s":["Karlův most"],x"... is not valid JSON')).not.toContain('Karlův');
    expect(cleanMessage('x'.repeat(5000)).length).toBeLessThan(300);
  });

  it('ze zásobníku nechá název souboru s řádkem v Chromu i ve Firefoxu', () => {
    expect(cleanStack('Error: tajné at doma\n    at Game.frame (https://a.cz/assets/Game-B6Q.js?v=1:12:34)\n    at https://a.cz/x/main.js:1:2'))
      .toEqual(['at Game.frame (Game-B6Q.js:12:34)', 'at main.js:1:2']);
    expect(cleanStack('frame@https://a.cz/assets/Game-B6Q.js:12:34\n@https://a.cz/main.js:1:2\n'))
      .toEqual(['frame@Game-B6Q.js:12:34', '@main.js:1:2']);
  });

  it('drží posledních 20 chyb a opakovanou jen počítá', () => {
    const log = new ErrorLog();
    for (let i = 0; i < 100; i++) log.add('stejná', 1);
    expect(log.items).toEqual([{ message: 'stejná', stack: [], seconds: 1, count: 100 }]);
    for (let i = 0; i < 30; i++) log.add(`chyba ${i}`, i);
    expect(log.items).toHaveLength(MAX_ERRORS);
    expect(log.items[MAX_ERRORS - 1].message).toBe('chyba 29');
  });

  it('neznámý objekt nevypisuje, mohl by nést uložená data', () => {
    const log = new ErrorLog();
    log.add({ pos: [1, 2] }, 0);
    log.add(undefined, 0);
    expect(log.items.map(e => e.message)).toEqual(['[object]', '[undefined]']);
  });

  it('text obsahuje všechna pole a chybějící commit přizná', () => {
    const log = new ErrorLog();
    log.add(new TypeError('x is undefined'), 42);
    const text = input(log);
    for (const part of ['1.2.3', 'abc123def456', 'Firefox/140', 'Intel UHD 630', 'medium', '50 FPS', 'draw 101', '1. [42 s] TypeError: x is undefined'])
      expect(text).toContain(part);
    expect(input(new ErrorLog(), '1.2.3')).toContain('Sestavení: neznámé');
  });
});

const gpu = {
  started: false, interior: false, flight: false, hidden: false, lastFrameAt: 0,
  width: 1920, height: 1080, pixelRatio: 1.5, scale: 0.75, fallback: false, loadingStep: null, titleFrames: 0,
};

const lost = (statusMessage = '') => Object.assign(new Event('webglcontextlost'), { statusMessage });

describe('ztráta grafiky', () => {
  it.each([['loading', 'Maluji mapu…'], ['title', null]])('Ultra při %s selže a příště ohlásí vysokou', (phase, loadingStep) => {
    const data = new Map<string, string>();
    const store = {
      get length() { return data.size; }, key: (i: number) => [...data.keys()][i] ?? null,
      getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v); },
      removeItem: (k: string) => { data.delete(k); },
    };
    const guard = new StartGuard(runStore(store), 'prague-life-start:test');
    guard.begin('ultra');
    const loss = captureGpuLoss({ ...gpu, loadingStep }, lost(), guard);
    guard.stop();
    expect(loss).toMatchObject({ phase, step: loadingStep ?? '', mayLower: true });
    const failure = takeFailure(store, null);
    expect(failure).toEqual({ level: 'ultra', state: 'failed' });
    const settings = applyPreset(defaultSettings(), 'ultra');
    const next = nextStart(settings, failure, NO_FALLS, 'ultra', 1);
    expect(next.lowering).toMatchObject({ settings: { quality: 'high' }, own: { ultraEffects: true } });
    expect(ultraFallText(next.lowering!.to, !!next.falls.hold)).toContain('Vysoká');
    expect(takeFailure(store, null)).toBeNull();
  });

  it('neslibuje snížení na skryté kartě, bez úložiště ani na nejnižší úrovni', () => {
    for (const [hidden, level] of [[true, 'ultra'], [false, 'low']] as const) {
      let value = '';
      const guard = new StartGuard({ getItem: () => value, setItem: (_, v) => { value = v; } });
      guard.begin(level);
      guard.away(hidden);
      expect(captureGpuLoss({ ...gpu, hidden }, lost(), guard).mayLower).toBe(false);
      if (hidden) expect(guard.previousFailure()).toBeNull();
    }
    const guard = new StartGuard(null);
    guard.begin('ultra');
    expect(captureGpuLoss(gpu, lost(), guard).mayLower).toBe(false);
  });

  it('uchová stav při události a očistí zprávu ještě před otevřením hlášení', () => {
    const state = { ...gpu, flight: true, hidden: true, lastFrameAt: 100, fallback: true, titleFrames: 7 };
    const loss = captureGpuLoss(state, lost('GPU 14.42, 50.08 a@example.cz'), null, 345);
    state.hidden = false;
    state.width = 800;
    expect(loss).toMatchObject({ status: 'GPU # [e-mail]', mayLower: false });
    const text = input(new ErrorLog(), '', loss);
    for (const part of ['přelet kamery', '1920 × 1080 px', '1.50×', '75 %', 'skrytá', '245 ms', 'Snímky před vstupem do města: 7', 'Náhradní úroveň: ano']) expect(text).toContain(part);
    expect(text).not.toMatch(/14.42|50.08|a@example.cz/);
    expect(captureGpuLoss({ ...gpu, started: true }, lost(), null).phase).toBe('simulation');
    expect(captureGpuLoss({ ...gpu, started: true, interior: true }, lost(), null).phase).toBe('interior');
  });
});

describe('formulář chyby', () => {
  const data = { browser: 'Chrome/159', gpu: 'Čip & +#? 東京', build: '1.2.3 abc123def456', quality: 'ultra',
    frames: new FrameWindow().stats(), render: { calls: 1, triangles: 2, geometries: 3, textures: 4 } };
  it('přenese jen technická pole, beze změny znaků a bez údajů ze zprávy', () => {
    const loss = captureGpuLoss(gpu, lost(), null);
    const { text, github } = bugReport({ ...data, loss, errors: [] }, 'gpu');
    const u = new URL(github.url), q = u.searchParams;
    expect(github.filled).toBe(true);
    expect([...q.keys()]).toEqual(['template', 'title', 'version', 'device', 'evidence']);
    expect(q.get('template')).toBe('1-chyba.yml');
    expect(q.get('title')).toBe('[Chyba]: Ztráta grafiky · úvodní obrazovka');
    expect(q.get('version')).toBe(data.build);
    expect(q.get('device')).toContain(data.gpu);
    expect(q.get('evidence')).toBe('```\n' + text + '\n```');
    expect(text).not.toMatch(/example.cz|14\.42|50\.08/);
    expect(text.endsWith(u.origin + u.pathname + '?template=1-chyba.yml')).toBe(true);
  });
  it('uvede vydání v textu i ve formuláři, bez značky řádek chybí', () => {
    const { text, release, github } = bugReport({ ...data, release: 'alpha-2026-12-26-2', errors: [] });
    expect(release).toBe('alpha-2026-12-26-2');
    expect(text).toContain('Czech LajFFF\nVydání: alpha-2026-12-26-2\nVerze: 1.2.3\n');
    expect(new URL(github.url).searchParams.get('version')).toBe('alpha-2026-12-26-2 (1.2.3, abc123def456)');
    expect(bugReport({ ...data, errors: [] }).text).not.toContain('Vydání');
  });
  it('značku bere jen v dohodnutém tvaru', () => {
    expect(releaseTag(pkg.release)).toBe(pkg.release);
    for (const tag of ['alpha-2026-12-27', 'beta-2027-03-01-2', 'v1.0.0']) expect(releaseTag(tag)).toBe(tag);
    for (const bad of [undefined, '', '0.1.0', 'alpha', 'alpha-2026-12-26-', 'alpha-2026-12-26<b>', 'v1.0']) expect(releaseTag(bad)).toBe('');
  });
  it('adresa neprozradí jméno z cesty na disku ani dlaždici, ani ze zásobníku', () => {
    const log = new ErrorLog();
    const add = (message: string, at: string) => { const e = new Error(message); e.stack = `Error: ${message}\n    at load (${at})`; log.add(e); };
    add('load failed C:/Users/Jan Novak/file.dat', 'https://example.cz/world/t_12_-3.bin:1:2');
    add('load failed \\\\server\\Novak\\a.bin', 'file:///C:/Users/Jan%20Novak/app.js:3:4');
    add(`open '${'/home'}/novak/world 12_-3.bin' failed`, 'chrome-extension://abcdefgh/Game-B1_2q.js:5:6');
    add(`t_12_-3.bin v ${'/Users'}/Novak/x`, 'blob:https://example.cz/12_-3:7:8');
    const { text, github } = bugReport({ ...data, errors: log.items }, 'error');
    for (const part of [text, decodeURIComponent(github.url)]) expect(part).not.toMatch(/novak|users|12_-3|example\.cz|abcdefgh|server/i);
    expect(github.filled).toBe(false);
    expect(text).toContain('load failed [file]');
    expect(text).toContain("open '[file]");
    expect(text).toContain('at load ([file]:1:2)');
    expect(text).toContain('at load (Game-B1_2q.js:5:6)');
  });
  it('adresa nenese text chyby, zásobník ani zprávu WebGL, náhled je nese očištěné', () => {
    const log = new ErrorLog(), at = (message: string, frame: string) => { const e = new TypeError(message); e.stack = `TypeError: ${message}\n    at load (${frame})`; log.add(e); };
    at('obyčejná zpráva', 'https://example.org/lib(v2)/app.js?token=ExampleSecret:1:2');
    at('fetch https://private.example.org', 'https://example.org/assets/jane@example.org.js:1:2');
    at("load failed C:/Users/O'Connor Jane/file.dat", "https://example.org/O'Connor (x)/jane doe.js?a=(b):3:4");
    at("GET https://example.org/a(b)/x.js?token=ExampleSecret) https://u:ExampleSecret@example.org/O'Connor", 'https://example.org/assets/Game-B1_2q.js#ExampleSecret:5:6');
    log.add('crash: error', 9);
    const loss = captureGpuLoss(gpu, lost('stav ovladače'), null);
    const { text, github } = bugReport({ ...data, loss, errors: log.items }, 'error');
    const evidence = new URL(github.url).searchParams.get('evidence')!;
    for (const part of [text, evidence]) expect(part).not.toMatch(/ExampleSecret|connor|jane|example\.org|private|v2/i);
    expect(text).toContain('fetch [web]');
    expect(text).toContain('at load (app.js:1:2)');
    expect(text).toContain('at load (Game-B1_2q.js:5:6)');
    expect(text).toContain('stav ovladače');
    expect(evidence).not.toMatch(/obyčejná|TypeError|at load|ovladače|\.js/);
    expect(evidence).toContain('Chyby: 5\n1. [9 s] crash: error\nTexty chyb jsou jen v celém hlášení');
    expect(github.filled).toBe(false);
  });
  it('nad mezí kódované adresy ponechá úplný text pro schránku', () => {
    const log = new ErrorLog();
    for (let i = 0; i < 20; i++) log.add(i + 'ř'.repeat(220));
    const { text, github } = bugReport({ ...data, gpu: 'ř'.repeat(1200), errors: log.items }, 'error');
    expect(github.filled).toBe(false);
    expect(github.url.length).toBeLessThanOrEqual(7500);
    expect(new URL(github.url).searchParams.has('evidence')).toBe(false);
    expect(text).toContain('19' + 'ř'.repeat(220));
  });
});

it('hlášení nese v režimu Auto i použité stupně', () => {
  expect(qualityLine('low', false, [10])).toBe('low');
  expect(qualityLine('low', true, [10, 11, 13])).toBe('low, auto [10, 11, 13]');
  expect(qualityLine('ultra', true, [])).toBe('ultra, auto []');
});

it('hlášení nese rozlišení obrazu a úsporný základ, bez adresy stránky', () => {
  expect(qualityLine('ultra', true, [0], true)).toBe('ultra, auto [0] eco');
  expect(screenLine(1080, 2160, 1.25, 2.625)).toBe('1080 × 2160 px, 1.25× / 2.63×');
  const frames = new FrameWindow();
  const report = reportText({ build: '1.2.3 abc', browser: 'Firefox/140', gpu: 'x', quality: 'low', screen: screenLine(640, 360, 1, 2),
    frames: frames.stats(), render: { calls: 1, triangles: 1, geometries: 1, textures: 1 }, errors: [] }, true);
  expect(report).toContain('640 × 360 px, 1.00× / 2.00×');
  expect(report).not.toContain('localhost');
});
