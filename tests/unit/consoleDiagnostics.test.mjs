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
