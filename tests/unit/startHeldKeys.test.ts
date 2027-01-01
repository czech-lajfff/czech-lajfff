import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import { Input } from '../../src/core/Input';
import { keyboardPanel } from '../../src/ui/a11y';

afterEach(() => { vi.unstubAllGlobals(); });

/** Dokument jen s úvodní obrazovkou; `inert` jako po spuštění, kdy obrazovka dožívá do prvního snímku. */
const setup = () => {
  const win = new EventTarget(), loading = { id: 'loading', inert: false };
  vi.stubGlobal('window', win);
  vi.stubGlobal('document', Object.assign(new EventTarget(), {
    querySelectorAll: () => [],
    querySelector: (s: string) => (s.includes('#loading') && !(loading.inert && s.includes(':not([inert])')) ? loading : null),
  }));
  const input = new Input(new EventTarget() as HTMLElement);
  const key = (type: 'keydown' | 'keyup', code: string, repeat = false) =>
    win.dispatchEvent(Object.assign(new Event(type), { code, repeat }));
  const swallowed = (code: string, extra: Partial<KeyboardEvent> = {}) =>
    input.holdSwallowed({ code, repeat: false, ctrlKey: false, metaKey: false, altKey: false, ...extra });
  return { win, input, loading, key, swallowed };
};

it('klávesa stisknutá a držená, dokud úvodní obrazovka dožívá, vede postavu', () => {
  const { input, loading, key } = setup();
  loading.inert = true;
  expect(keyboardPanel()).toBeNull();
  key('keydown', 'KeyW');
  key('keydown', 'KeyW', true);
  expect(input.isDown('KeyW')).toBe(true);
  key('keyup', 'KeyW');
  expect(input.isDown('KeyW')).toBe(false);
});

it('klávesa stisknutá ještě v nabídce nevede postavu ani po spuštění', () => {
  const { input, loading, key, swallowed } = setup();
  key('keydown', 'KeyW');
  loading.inert = true;
  key('keydown', 'KeyW', true);
  swallowed('KeyW', { repeat: true });
  expect(input.isDown('KeyW')).toBe(false);
});

it('stisk, kterým se přeskočil průlet, se drží bez akce a uvolní ho puštění i ztráta okna', () => {
  const { win, input, loading, key, swallowed } = setup();
  loading.inert = true;
  swallowed('KeyW');
  expect(input.isDown('KeyW')).toBe(true);
  expect(input.pressed('KeyW')).toBe(false);
  key('keyup', 'KeyW');
  expect(input.isDown('KeyW')).toBe(false);
  swallowed('KeyW');
  win.dispatchEvent(new Event('blur'));
  expect(input.isDown('KeyW')).toBe(false);
});

it('z přeskočení průletu se nedrží skok, akce ani zkratky prohlížeče', () => {
  const { input, swallowed } = setup();
  for (const code of ['Space', 'KeyE', 'Escape', 'Enter']) swallowed(code);
  swallowed('KeyW', { ctrlKey: true });
  for (const code of ['Space', 'KeyE', 'Escape', 'Enter', 'KeyW']) expect(input.isDown(code)).toBe(false);
});

it('na dotyku berou páčka a rozhlížení prst už před prvním snímkem, nic dalšího se neukáže', () => {
  const css = readFileSync('src/ui/hud.css', 'utf8');
  expect(css).toContain('body.awaiting-frame :is(#hud, #touch) { visibility: hidden; }');
  expect(css).toContain('body.awaiting-frame #touch :is(.touch-stick-zone, .touch-look-zone) { visibility: visible; }');
  expect(css).toContain('body.awaiting-frame #touch .touch-stick-base { visibility: hidden; }');
});
