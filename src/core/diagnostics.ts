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

/** Název, který z adresy smí zůstat: bez cesty, dotazu, zavináče, mezer a kódovaných znaků. */
const SAFE_NAME = /^[\w$-]+\.[a-z0-9]{2,5}$/i;
const SCRIPT = /^[\w$-]+\.(?:[cm]?[jt]s|wasm)$/;

/** Z adresy nechá jen název souboru: doména, cesta ani parametry k opravě nepomůžou.
 * Cesta na disku může nést jméno uživatele s mezerou i apostrofem, proto zmizí celá až do konce řádku. */
const shortUrls = (text: string): string => text
  .replace(/\bfile:[^\n]+/gi, '[file]')
  .replace(/\b(?:data|blob):\S+/gi, '[data]')
  .replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, url => {
    const path = url.replace(/^[^:]+:\/\//, '').replace(/[?#].*$/, ''), slash = path.indexOf('/');
    if (slash < 0) return '[web]';
    const name = path.slice(path.lastIndexOf('/') + 1);
    // název dat prozradí dlaždici, u kódu jsou čísla součástí otisku
    return SCRIPT.test(name) ? name : SAFE_NAME.test(name) ? name.replace(PAIR, '#') : '[file]';
  })
  .replace(/(?:\b[a-z]:[\\/]|\\\\|(?<![\w.\]])~?\/(?:home|users|root|mnt|media|volumes|private|var|tmp)\/)[^\n]*/gi, '[file]');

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

/** Řádky zásobníku (Chrome „at f (url)“, Firefox a Safari „f@url“) bez úvodní zprávy.
 * Řádek se skládá znovu jen z názvu funkce, skriptu a místa v něm; cokoli jiného v adrese se zahodí. */
export function cleanStack(stack: string): string[] {
  return stack.split('\n').flatMap(raw => {
    const line = raw.trim(), at = /^at (?:(.*?) \()?(.*?):(\d+):(\d+)\)?$/.exec(line), gecko = at ? null : /^([^@]*)@(.*):(\d+):(\d+)$/.exec(line);
    const [, fn = '', url, row, column] = at ?? gecko ?? [];
    if (url === undefined || (gecko && /["\s]/.test(line))) return [];
    const name = url.replace(/[?#].*$/, '').split('/').pop()!;
    const place = `${/^[a-z][a-z0-9+.-]*:\/\//i.test(url) && SCRIPT.test(name) ? name : '[file]'}:${row}:${column}`;
    const safe = /^(?:(?:async|new) )?[\w$.<>/[\]]{1,80}$/.test(fn) ? fn : fn && '?';
    return at ? [safe ? `at ${safe} (${place})` : `at ${place}`] : [`${safe}@${place}`];
  }).slice(0, MAX_FRAMES);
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
  /** snímky úvodního panoramatu a přeletu (#1712): 0–1 = pád při prvním snímku, tisíce = po dlouhém kroužení */
  titleFrames: number;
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
    scale: state.scale, hidden: state.hidden, fallback: state.fallback, titleFrames: state.titleFrames,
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
  /** rozlišení kresleného obrazu a poměr pixelů displeje (screenLine) */
  screen?: string;
  frames: FrameStats;
  render: RenderStats;
  errors: readonly LoggedError[];
}

/** Úroveň do hlášení; v režimu Auto i s použitými stupni (čísla podle AUTO_STEPS), bez nich nejde poznat, co se kreslilo. */
export const qualityLine = (quality: string, auto: boolean, taken: readonly number[], economy = false): string =>
  auto ? `${quality}, auto [${taken.join(', ')}]${economy ? ' eco' : ''}` : quality;

/** Jen čísla: velikost kresleného obrazu, poměr pixelů vykreslování a displeje. Nic o okně ani o adrese. */
export const screenLine = (width: number, height: number, ratio: number, deviceRatio: number): string =>
  `${width} × ${height} px, ${ratio.toFixed(2)}× / ${deviceRatio.toFixed(2)}×`;

export function buildId(doc: Document = document): string {
  return doc.querySelector<HTMLMetaElement>('meta[name="build"]')?.content ?? '';
}

export function releaseId(doc: Document = document): string {
  return releaseTag(doc.querySelector<HTMLMetaElement>('meta[name="release"]')?.content);
}

/** Vlastní značka pádu; jiné texty chyb píše prohlížeč nebo knihovna a mohou nést cokoli. */
const ownError = (e: LoggedError): boolean => /^crash: (?:gpu|error)$/.test(e.message) && !e.stack.length;

/** `link` = text do adresy formuláře: jen naše pole, bez textů chyb, zásobníku a zprávy WebGL. */
export function reportText(r: ReportInput, link = false): string {
  const [version = '', sha = ''] = r.build.split(' ');
  const ms = (value: number) => value.toFixed(1);
  const line = (label: string, value: string) => `${label}: ${value || t('report.unknown')}`;
  const f = r.frames, g = r.render, loss = r.loss, errors = link ? r.errors.filter(ownError) : r.errors;
  return [
    'Czech LajFFF',
    ...(r.release ? [line(t('report.release'), r.release)] : []),
    line(t('report.version'), version),
    line(t('report.commit'), sha),
    line(t('report.browser'), r.browser),
    line(t('report.gpu'), r.gpu),
    line(t('report.quality'), r.quality),
    ...(r.screen ? [line(t('report.screen'), r.screen)] : []),
    ...(r.device ? [line(t('report.device'), r.device)] : []),
    ...(loss ? [
      line(t('report.phase'), [t(`report.phase.${loss.phase}`), loss.step].filter(Boolean).join(' · ')),
      ...(link && loss.status ? [] : [line(t('report.status'), loss.status)]),
      line(t('report.canvas'), `${loss.width} × ${loss.height} px, ${loss.pixelRatio.toFixed(2)}×, ${Math.round(loss.scale * 100)} %`),
      line(t('report.tab'), t(loss.hidden ? 'report.hidden' : 'report.visible')),
      line(t('report.lastFrame'), loss.ageMs === null ? t('report.noFrame') : `${loss.ageMs} ms`),
      line(t('report.titleFrames'), String(loss.titleFrames)),
      line(t('report.fallback'), t(loss.fallback ? 'report.yes' : 'report.no')),
    ] : []),
    line(t('report.frames'), f.frames
      ? `${f.fps.toFixed(0)} FPS, avg ${ms(f.avgMs)} ms, p95 ${ms(f.p95Ms)} ms, p99 ${ms(f.p99Ms)} ms, max ${ms(f.maxMs)} ms, CPU p95 ${ms(f.cpuP95Ms)} ms, > 33 ms: ${f.over33}/${f.frames}` : ''),
    line(t('report.render'), `draw ${g.calls}, tris ${g.triangles}, geometries ${g.geometries}, textures ${g.textures}`),
    ...(r.trail?.length ? ['', `${t('report.trail')}:`, ...r.trail.map(s => `[${s.seconds} s] ${t(s.key)}${s.detail ? `: ${s.detail}` : ''}`)] : []),
    '',
    `${t('report.errors')}: ${r.errors.length || t('report.noErrors')}`,
    ...errors.flatMap((e, i) => [
      `${i + 1}. [${e.seconds} s] ${e.message}${e.count > 1 ? ` (${e.count}×)` : ''}`,
      ...e.stack.map(frame => `   ${frame}`),
    ]),
    ...(link && withheld(r) ? [t('report.withheld')] : []),
    '', links.bug,
  ].join('\n');
}

const withheld = (r: ReportInput): boolean => !!r.loss?.status || !r.errors.every(ownError);

/** Adresu formuláře vidí GitHub už při otevření, proto nese jen naše pole. Texty chyb vkládá člověk sám ze schránky,
 * stejně jako hlášení, které se do adresy nevejde (`filled` = v adrese je celé). */
export function bugReport(r: ReportInput, kind: 'error' | 'gpu' | 'pause' = 'pause') {
  const text = reportText(r), evidence = reportText(r, true);
  const url = new URL(links.bug);
  const phase = r.loss ? ' · ' + t(`report.phase.${r.loss.phase}`) : '';
  url.searchParams.set('title', '[Chyba]: ' + t(`report.kind.${kind}`) + phase);
  url.searchParams.set('version', r.release ? `${r.release} (${r.build.replace(' ', ', ')})` : r.build);
  url.searchParams.set('device', [r.browser, r.gpu].filter(Boolean).join(' · '));
  // Ani zpráva s vlastními zpětnými apostrofy nesmí ukončit blok.
  const fence = '`'.repeat(Math.max(3, ...Array.from(evidence.matchAll(/`+/g), m => m[0].length + 1)));
  url.searchParams.set('evidence', [fence, evidence, fence].join('\n'));
  const fits = url.href.length <= MAX_URL, filled = fits && !withheld(r);
  if (!fits) url.searchParams.delete('evidence');
  if (url.href.length > MAX_URL) url.searchParams.delete('device');
  return { text, release: r.release ?? '', github: { url: url.href.length <= MAX_URL ? url.href : links.bug, filled } };
}
