import { EventEmitter } from 'node:events';
import { afterEach, expect, it, vi } from 'vitest';
import { collectDiagnostics } from '../lib/console.mjs';

const viewport = 'Viewport argument key "interactive-widget" not recognized and ignored.';
afterEach(() => vi.restoreAllMocks());

it.each(['webkit', 'chromium', 'firefox', undefined])('výjimka pro viewport ve smoke testu (%s)', smokeBrowser => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const page = new EventEmitter(), errors = [];
  collectDiagnostics(page, errors, { smokeBrowser });
  const emit = (type, text) => page.emit('console', { type: () => type, text: () => text });
  emit('error', viewport);
  expect(errors).toEqual(smokeBrowser === 'webkit' ? [] : ['error: ' + viewport]);
  errors.length = 0;
  emit('error', viewport + '!');
  emit('error', 'WebGL context lost');
  emit('warning', viewport);
  page.emit('pageerror', new Error(viewport));
  expect(errors).toEqual(['error: ' + viewport + '!', 'error: WebGL context lost', 'warning: ' + viewport, 'pageerror: ' + viewport]);
});

const notice = '[JavaScript Warning: "The execution of microtasks on this page was reordered to avoid unsafe execution." {file: "http://127.0.0.1:4173/?quality=low" line: 0}]';
const fakePage = (engine) => Object.assign(new EventEmitter(), engine && { context: () => ({ browser: () => ({ browserType: () => ({ name: () => engine }) }) }) });
const collect = (engine, options, type, text) => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const page = fakePage(engine), errors = [];
  collectDiagnostics(page, errors, options);
  page.emit('console', { type: () => type, text: () => text });
  return errors.length;
};

it('vynechá jen celé hlášení Firefoxu o přeřazených mikroúlohách', () => {
  expect(collect('firefox', undefined, 'warning', notice)).toBe(0);
  // bez skutečného prohlížeče nestačí ani tvrzení volajícího
  expect(collect(undefined, { smokeBrowser: 'firefox' }, 'warning', notice)).toBe(1);
});

it.each([
  ['chromium', 'warning', notice],
  ['webkit', 'warning', notice],
  [undefined, 'warning', notice],
  ['firefox', 'error', notice],
  ['firefox', 'warning', notice.replace('{file: "http://127.0.0.1:4173/?quality=low" line: 0}]', '{file: fake application warning')],
  ['firefox', 'warning', notice + ' a ještě něco'],
  ['firefox', 'warning', notice.replace('microtasks on this page', 'tasks on this page')],
])('%s: %s se dál hlásí', (engine, type, text) => {
  expect(collect(engine, { smokeBrowser: engine }, type, text)).toBe(1);
});
