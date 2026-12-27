// Hlášení výsledku benchmarku na GitHub. Obsahuje jen to, co člověk vidí v náhledu; nic se neodesílá samo.
// Formát hlídá tools/benchmark-report.mjs, který hlášení na GitHubu ověřuje.
import { fmtNum, t } from '../i18n';
import { partName } from '../settings/graphicsParts';
import type { DeviceInfo, GraphicsSettings, QualityChoice } from '../settings/Settings';
import type { Summary } from './stats';

export const REPORT_VERSION = 1;
/** cíl FPS; `max` = nejvyšší, co displej zvládne */
export type Goal = 30 | 60 | 'max';
type Row = Pick<Summary, 'fps' | 'low1' | 'p50' | 'p95' | 'p99' | 'cpu' | 'gpu'>;

export interface Outcome {
  kind: 'quick' | 'full';
  goal: Goal;
  refresh: number;
  /** z časovače karty, jinak je `gpu` jen odhad z čekání na dokreslení */
  gpuTimer: boolean;
  /** kolísalo: přehřívání, úsporný režim nebo jiná práce počítače */
  unsteady: boolean;
  held: boolean;
  loadSeconds: number;
  memoryMb: number | null;
  /** Ultra se kvůli paměti po načtení neměřila; do hlášení nejde */
  heavy?: boolean;
  quality: QualityChoice;
  graphics: GraphicsSettings;
  route: Summary;
  /** `route` je z celé trasy; v rychlém režimu může jít jen o nejnáročnější scénu */
  routeFull?: boolean;
  levels: Partial<Record<string, Summary>>;
  parts: Partial<Record<string, number>>;
}

export interface Machine extends DeviceInfo {
  userAgent: string;
  screen: [number, number];
  view: [number, number];
  pixelRatio: number;
}

/** Prohlížeč a systém z userAgent jen jako jméno a hlavní verze, bez modelu telefonu a sestavení. */
export function browserName(ua: string): string {
  const of = (re: RegExp, name: string): string | null => { const m = re.exec(ua); return m && `${name} ${m[1]}`; };
  return of(/Edg\w*\/(\d+)/, 'Edge') ?? of(/OPR\/(\d+)/, 'Opera') ?? of(/SamsungBrowser\/(\d+)/, 'Samsung Internet') ?? of(/(?:Firefox|FxiOS)\/(\d+)/, 'Firefox')
    ?? of(/(?:Chrome|CriOS)\/(\d+)/, 'Chrome') ?? of(/Version\/(\d+)[.\d]* .*Safari/, 'Safari') ?? 'jiný';
}
export function systemName(ua: string): string {
  if (/iPhone|iPad|iPod/.test(ua)) return 'iOS';
  if (/Android/.test(ua)) return 'Android';
  if (/Windows/.test(ua)) return 'Windows';
  if (/CrOS/.test(ua)) return 'ChromeOS';
  if (/Mac OS X/.test(ua)) return 'macOS';
  return /Linux/.test(ua) ? 'Linux' : 'jiný';
}
/** Paměť jen po hrubých stupních; prohlížeč víc než 8 GB stejně neprozradí. */
export const memoryStep = (gb?: number): string => (gb === undefined ? 'neznámá' : gb >= 8 ? '8+ GB' : gb >= 4 ? '4–8 GB' : 'pod 4 GB');
/** Název karty bez řídicích znaků a svislítek, která by rozbila tabulku. */
export const gpuName = (gpu?: string): string => (gpu ?? '').replace(/[^\p{L}\p{N} .,()/®™+:_-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 160) || 'neznámá';

const row = ({ fps, low1, p50, p95, p99, cpu, gpu }: Summary): Row => ({ fps, low1, p50, p95, p99, cpu, gpu });

export function reportData(o: Outcome, m: Machine, build: string) {
  const { graphics: { ultraOff, ...graphics } } = o;
  return {
    v: REPORT_VERSION, build, kind: o.kind, goal: o.goal, held: o.held, unsteady: o.unsteady,
    device: {
      gpu: gpuName(m.gpu), browser: browserName(m.userAgent), system: systemName(m.userAgent), touch: !!m.touch,
      cores: m.cores ?? 0, memory: memoryStep(m.memory), screen: m.screen, view: m.view, pixelRatio: Math.round(m.pixelRatio * 100) / 100, hz: o.refresh,
    },
    loadSeconds: Math.round(o.loadSeconds), memoryMb: o.memoryMb, gpuTimer: o.gpuTimer,
    quality: o.quality, graphics, ultraOff: [...ultraOff], route: row(o.route), routeFull: o.routeFull !== false,
    levels: Object.fromEntries(Object.entries(o.levels).map(([k, v]) => [k, row(v!)])),
    parts: Object.fromEntries(Object.entries(o.parts).map(([k, v]) => [k, Math.round(v! * 10) / 10])),
  };
}
export type ReportData = ReturnType<typeof reportData>;

/** Text pro člověka i pro ověření: shrnutí a pod ním přesná data, na GitHubu i v náhledu sbalená (REPORT_FOLD). */
export function reportText(d: ReportData, auto = false): string {
  const r = d.route, dev = d.device, n = (v: number): string => fmtNum(v, 1), parts = d.ultraOff.map((id) => t(partName(id))).join(', ');
  const pick = d.quality !== 'custom' ? t(`set.q.${d.quality}`) : d.graphics.ultraEffects ? t('bench.result.part', { parts }) : t('bench.result.light');
  return [
    t('bench.text.gpu', { gpu: dev.gpu }),
    t('bench.text.browser', { browser: dev.browser, system: dev.system }) + (dev.touch ? t('bench.text.touchscreen') : ''),
    t('bench.text.cores', { cores: dev.cores || '?', memory: dev.memory }),
    t('bench.text.screen', { screen: dev.screen.join(' × '), view: dev.view.join(' × '), hz: dev.hz }),
    t('bench.text.pick', { goal: d.goal === 'max' ? t('bench.goal.max') : `${d.goal} FPS`, pick: pick.replace(/\.$/, '') }),
    t(d.routeFull ? 'bench.text.route' : 'bench.text.scene', { fps: n(r.fps), low: n(r.low1), ms: n(r.p95) }),
    // jen ve shrnutí pro člověka: schéma dat (tools/benchmark-report.mjs) zůstává
    ...(auto ? [t('bench.text.auto')] : []),
    ...(d.unsteady ? [t('bench.text.unsteady')] : []),
    '', `<details><summary>${t('report.technical')}</summary>`, '', '```json', JSON.stringify(d), '```', '', '</details>',
  ].join('\n');
}

/** Předvyplněný formulář hlášení; dlouhý text by adresa neunesla, pak se vkládá ze schránky. */
export const MAX_URL = 7500;
export function issueUrl(repo: string, d: ReportData, text: string): { url: string; filled: boolean } {
  const make = (result: string): string => {
    const u = new URL(`${repo.replace(/\/$/, '')}/issues/new`);
    u.searchParams.set('template', 'benchmark.yml');
    u.searchParams.set('title', `Benchmark: ${d.device.gpu.slice(0, 80)}`);
    if (result) u.searchParams.set('result', result);
    return u.href;
  };
  const full = make(text);
  return full.length <= MAX_URL ? { url: full, filled: true } : { url: make(''), filled: false };
}
