// Hlášení chyb (#1218): posledních 20 chyb stránky a text, který si hráč zkopíruje nebo stáhne. Nic se nikam neposílá.
// Poloha, fotky ani uložený postup do hlášení nepatří. Zprávy chyb je ale mohou obsahovat (název dlaždice, úryvek JSON),
// proto se čistí hned při zápisu a hráč vidí před souhlasem přesně to, co předá.
import { t } from '../i18n';
import type { FrameStats, RenderStats } from './Telemetry';

export const MAX_ERRORS = 20;
const MAX_MESSAGE = 240;
const MAX_FRAMES = 6;

/** Z adresy nechá jen název souboru s řádkem: doména, cesta ani parametry k opravě nepomůžou. */
const shortUrls = (text: string): string => text
  .replace(/\b(?:data|blob):[^\s)'"]+/g, '[data]')
  .replace(/\b(?:https?|file):\/\/[^\s)'"]+/g, url => {
    const line = /(?::\d+){1,2}$/.exec(url)?.[0] ?? '';
    const path = url.slice(0, url.length - line.length).replace(/[?#].*$/, '');
    return (path.split('/').pop() || '/') + line;
  });

/** Zpráva chyby bez adres, e-mailů, úryvků uložených dat a čísel, která by prozradila místo. */
export function cleanMessage(text: string): string {
  return shortUrls(text)
    // V8 přidává k chybě JSON.parse kus vstupu, tedy třeba uloženého postupu
    .replace(/"[^]*"(?:\.{3})? is not valid JSON/, '[data] is not valid JSON')
    .replace(/[^\s@"'<>]+@[^\s@"'<>]+\.[a-z]{2,}/gi, '[e-mail]')
    // dvojice čísel bývá dlaždice nebo souřadnice (12_-3, 14.42, 50.08), desetinné číslo výška či poloha
    .replace(/-?\d+(?:\.\d+)?(?:\s*[,;_/]\s*-?\d+(?:\.\d+)?)+/g, '#')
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

export interface ReportInput {
  /** „verze commit“ z hlavičky stránky, vkládá ji vite.config.ts */
  build: string;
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

export function reportText(r: ReportInput): string {
  const [version = '', sha = ''] = r.build.split(' ');
  const ms = (value: number) => value.toFixed(1);
  const line = (label: string, value: string) => `${label}: ${value || t('report.unknown')}`;
  const f = r.frames, g = r.render;
  return [
    'Czech LajFFF',
    line(t('report.version'), version),
    line(t('report.commit'), sha),
    line(t('report.browser'), r.browser),
    line(t('report.gpu'), r.gpu),
    line(t('report.quality'), r.quality),
    line(t('report.frames'), f.frames
      ? `${f.fps.toFixed(0)} FPS, avg ${ms(f.avgMs)} ms, p95 ${ms(f.p95Ms)} ms, p99 ${ms(f.p99Ms)} ms, max ${ms(f.maxMs)} ms, CPU p95 ${ms(f.cpuP95Ms)} ms, > 33 ms: ${f.over33}/${f.frames}` : ''),
    line(t('report.render'), `draw ${g.calls}, tris ${g.triangles}, geometries ${g.geometries}, textures ${g.textures}`),
    '',
    `${t('report.errors')}: ${r.errors.length || t('report.noErrors')}`,
    ...r.errors.flatMap((e, i) => [
      `${i + 1}. [${e.seconds} s] ${e.message}${e.count > 1 ? ` (${e.count}×)` : ''}`,
      ...e.stack.map(frame => `   ${frame}`),
    ]),
  ].join('\n');
}
