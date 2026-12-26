// Hlášení chyb (#1218): posledních 20 chyb stránky a text, který si hráč zkopíruje nebo stáhne. Nic se nikam neposílá.
// Poloha, fotky ani uložený postup do hlášení nepatří. Zprávy chyb je ale mohou obsahovat (název dlaždice, úryvek JSON),
// proto se čistí hned při zápisu a hráč vidí před souhlasem přesně to, co předá.
import { t } from '../i18n';
import { links } from './links';
import { releaseTag } from './release';
import { MAX_URL } from '../benchmark/report';
import type { TrailStep } from './trail';
import type { Quality } from '../settings/Settings';
import type { StartGuard } from '../settings/startGuard';
import type { FrameStats, RenderStats } from './Telemetry';

export const MAX_ERRORS = 20;
const MAX_MESSAGE = 240;
const MAX_FRAMES = 6;

/** Dvojice čísel bývá dlaždice nebo souřadnice (12_-3, 14.42, 50.08). */
const PAIR = /-?\d+(?:\.\d+)?(?:\s*[,;_/]\s*-?\d+(?:\.\d+)?)+/g;

/** Z adresy nechá jen název souboru s řádkem: doména, cesta ani parametry k opravě nepomůžou.
 * Cesta na disku může nést jméno uživatele i s mezerou, proto zmizí celá až do konce řádku, uvozovky nebo závorky. */
const shortUrls = (text: string): string => text
  .replace(/\b(?:data|blob):[^\s)'"]+/g, '[data]')
  .replace(/\bfile:[^\n)'"]+/gi, '[file]')
  .replace(/\b[a-z][a-z0-9+.-]*:\/\/[^\s)'"]+/gi, url => {
    const line = /(?::\d+){1,2}$/.exec(url)?.[0] ?? '';
    const name = url.slice(0, url.length - line.length).replace(/[?#].*$/, '').split('/').pop() || '/';
    // název dat prozradí dlaždici, u kódu jsou čísla součástí otisku
    return (/\.(?:[cm]?[jt]s|wasm)$/.test(name) ? name : name.replace(PAIR, '#')) + line;
  })
  .replace(/(?:\b[a-z]:[\\/]|\\\\|(?<![\w.\]])~?\/(?:home|users|root|mnt|media|volumes|private|var|tmp)\/)[^\n)'"]*/gi, '[file]');

/** Zpráva chyby bez adres, e-mailů, úryvků uložených dat a čísel, která by prozradila místo. */
export function cleanMessage(text: string): string {
  return shortUrls(text)
    // V8 přidává k chybě JSON.parse kus vstupu, tedy třeba uloženého postupu
    .replace(/"[^]*"(?:\.{3})? is not valid JSON/, '[data] is not valid JSON')
    .replace(/[^\s@"'<>]+@[^\s@"'<>]+\.[a-z]{2,}/gi, '[e-mail]')
    // samotné desetinné číslo bývá výška či poloha
    .replace(PAIR, '#')
    .replace(/-?\d+\.\d+/g, '#')
    .replace(/\s+/g, ' ').trim().slice(0, MAX_MESSAGE);
}

/** Řádky zásobníku (Chrome „at f (url)“, Firefox a Safari „f@url“) bez úvodní zprávy. */
export function cleanStack(stack: string): string[] {
  return stack.split('\n').map(line => line.trim())
    .filter(line => /^at .*:\d+:\d+\)?$/.test(line) || /^[^\s"]*@\S+:\d+:\d+$/.test(line))
    .slice(0, MAX_FRAMES).map(line => shortUrls(line).slice(0, MAX_MESSAGE));
}

export interface LoggedError { message: string; stack: string[]; seconds: number; count: number }

export class ErrorLog {
  readonly items: LoggedError[] = [];

  /** Stejná chyba po sobě se jen počítá, jinak by jediná opakovaná vytlačila všechny ostatní. */
  add(error: unknown, seconds = performance.now() / 1000): void {
    let message: string, stack: string[] = [];
    if (error instanceof Error) {
      message = cleanMessage(`${error.name}: ${error.message}`);
      stack = cleanStack(error.stack ?? '');
    } else message = typeof error === 'string' ? cleanMessage(error) : `[${typeof error}]`;
    const last = this.items[this.items.length - 1];
    if (last && last.message === message && last.stack[0] === stack[0]) { last.count++; return; }
    this.items.push({ message, stack, seconds: Math.round(seconds), count: 1 });
    if (this.items.length > MAX_ERRORS) this.items.shift();
  }
}

/** Jediný záznam chyb stránky; plní se od začátku načítání. */
export const errorLog = new ErrorLog();

export function watchErrors(target: Window = window): void {
  // chyba načtení souboru (img, script) má cíl prvek a nebublá, sem dojdou jen výjimky
  target.addEventListener('error', e => errorLog.add(e.error ?? e.message));
  target.addEventListener('unhandledrejection', e => errorLog.add(e.reason));
}

interface GpuState {
  started: boolean;
  interior: boolean;
  flight: boolean;
  loadingStep: string | null;
  hidden: boolean;
  lastFrameAt: number;
  width: number;
  height: number;
  pixelRatio: number;
  scale: number;
  fallback: boolean;
}

/** Jen hodnoty v okamžiku události. Neuchovávat událost, plátno ani stav města. */
export function captureGpuLoss(state: GpuState, event: Event, guard: StartGuard | null, now = performance.now()) {
  const phase: 'flight' | 'interior' | 'simulation' | 'title' | 'loading' = state.flight ? 'flight' : state.started ? (state.interior ? 'interior' : 'simulation')
    : state.loadingStep === null ? 'title' : 'loading';
  // Na skryté kartě se ztráta nepočítá jako selhání úrovně.
  if (!state.hidden) guard?.fail();
  const failure = !state.hidden && guard?.previousFailure();
  return {
    phase, step: phase === 'loading' ? cleanMessage(state.loadingStep ?? '') : '',
    status: cleanMessage((event as WebGLContextEvent).statusMessage ?? ''), width: state.width, height: state.height, pixelRatio: state.pixelRatio,
    scale: state.scale, hidden: state.hidden, fallback: state.fallback,
    ageMs: state.lastFrameAt ? Math.max(0, Math.round(now - state.lastFrameAt)) : null,
    mayLower: !!failure && (failure.state === 'failed' || failure.state === 'lost') && failure.level !== 'low',
  } as const;
}

export function ultraFallText(to: Quality, hold: boolean): string {
  return t(hold ? 'fps.fellAgain' : 'fps.fell', { to: t(`set.q.${to}`) });
}

export interface ReportInput {
  loss?: ReturnType<typeof captureGpuLoss>;
  /** „verze commit“ z hlavičky stránky, vkládá ji vite.config.ts */
  build: string;
  /** značka vydání z hlavičky stránky (core/release.ts); prázdná u stránky bez ní */
  release?: string;
  /** paměť a procesor podle prohlížeče (core/trail.ts) */
  device?: string;
  trail?: readonly TrailStep[];
  browser: string;
  gpu: string;
  quality: string;
  frames: FrameStats;
  render: RenderStats;
  errors: readonly LoggedError[];
}

export function buildId(doc: Document = document): string {
  return doc.querySelector<HTMLMetaElement>('meta[name="build"]')?.content ?? '';
}

export function releaseId(doc: Document = document): string {
  return releaseTag(doc.querySelector<HTMLMetaElement>('meta[name="release"]')?.content);
}

export function reportText(r: ReportInput): string {
  const [version = '', sha = ''] = r.build.split(' ');
  const ms = (value: number) => value.toFixed(1);
  const line = (label: string, value: string) => `${label}: ${value || t('report.unknown')}`;
  const f = r.frames, g = r.render, loss = r.loss;
  return [
    'Czech LajFFF',
    ...(r.release ? [line(t('report.release'), r.release)] : []),
    line(t('report.version'), version),
    line(t('report.commit'), sha),
    line(t('report.browser'), r.browser),
    line(t('report.gpu'), r.gpu),
    line(t('report.quality'), r.quality),
    ...(r.device ? [line(t('report.device'), r.device)] : []),
    ...(loss ? [
      line(t('report.phase'), [t(`report.phase.${loss.phase}`), loss.step].filter(Boolean).join(' · ')),
      line(t('report.status'), loss.status),
      line(t('report.canvas'), `${loss.width} × ${loss.height} px, ${loss.pixelRatio.toFixed(2)}×, ${Math.round(loss.scale * 100)} %`),
      line(t('report.tab'), t(loss.hidden ? 'report.hidden' : 'report.visible')),
      line(t('report.lastFrame'), loss.ageMs === null ? t('report.noFrame') : `${loss.ageMs} ms`),
      line(t('report.fallback'), t(loss.fallback ? 'report.yes' : 'report.no')),
    ] : []),
    line(t('report.frames'), f.frames
      ? `${f.fps.toFixed(0)} FPS, avg ${ms(f.avgMs)} ms, p95 ${ms(f.p95Ms)} ms, p99 ${ms(f.p99Ms)} ms, max ${ms(f.maxMs)} ms, CPU p95 ${ms(f.cpuP95Ms)} ms, > 33 ms: ${f.over33}/${f.frames}` : ''),
    line(t('report.render'), `draw ${g.calls}, tris ${g.triangles}, geometries ${g.geometries}, textures ${g.textures}`),
    ...(r.trail?.length ? ['', `${t('report.trail')}:`, ...r.trail.map(s => `[${s.seconds} s] ${t(s.key)}${s.detail ? `: ${s.detail}` : ''}`)] : []),
    '',
    `${t('report.errors')}: ${r.errors.length || t('report.noErrors')}`,
    ...r.errors.flatMap((e, i) => [
      `${i + 1}. [${e.seconds} s] ${e.message}${e.count > 1 ? ` (${e.count}×)` : ''}`,
      ...e.stack.map(frame => `   ${frame}`),
    ]),
    '', links.bug,
  ].join('\n');
}

/** Do formuláře patří stejný text jako do náhledu. Dlouhé hlášení se vkládá celé ze schránky. */
export function bugReport(r: ReportInput, kind: 'error' | 'gpu' | 'pause' = 'pause') {
  const text = reportText(r);
  const url = new URL(links.bug);
  const phase = r.loss ? ' · ' + t(`report.phase.${r.loss.phase}`) : '';
  url.searchParams.set('title', '[Chyba]: ' + t(`report.kind.${kind}`) + phase);
  url.searchParams.set('version', r.release ? `${r.release} (${r.build.replace(' ', ', ')})` : r.build);
  url.searchParams.set('device', [r.browser, r.gpu].filter(Boolean).join(' · '));
  // Ani zpráva s vlastními zpětnými apostrofy nesmí ukončit blok.
  const fence = '`'.repeat(Math.max(3, ...Array.from(text.matchAll(/`+/g), m => m[0].length + 1)));
  url.searchParams.set('evidence', [fence, text, fence].join('\n'));
  const filled = url.href.length <= MAX_URL;
  if (!filled) url.searchParams.delete('evidence');
  if (url.href.length > MAX_URL) url.searchParams.delete('device');
  return { text, release: r.release ?? '', github: { url: url.href.length <= MAX_URL ? url.href : links.bug, filled } };
}
