import { afterEach, describe, expect, it, vi } from 'vitest';
import { installKeyboardNavigation, keyboardPanel, padNavigate } from '../../src/ui/a11y';

afterEach(() => vi.unstubAllGlobals());

function map(focus: number) {
  const keys: string[] = [], clicks: string[] = [];
  vi.stubGlobal('KeyboardEvent', class { key: string; constructor(_: string, init: { key: string }) { this.key = init.key; } });
  const control = (id: string) => ({
    id, tabIndex: 0, getClientRects: () => [1], matches: () => false,
    focus() { doc.activeElement = this; }, click: () => clicks.push(id),
    dispatchEvent: (e: { key: string }) => { keys.push(`${id}:${e.key}`); return true; },
  });
  const items = ['bigmap-canvas', 'zoom-in', 'close'].map(control);
  const doc = { activeElement: items[focus] as unknown, querySelector: () => null, querySelectorAll: () => [] };
  vi.stubGlobal('document', doc);
  vi.stubGlobal('HTMLSelectElement', class {});
  const panel = {
    id: 'bigmap', querySelectorAll: () => items,
    querySelector: (selector: string) => control(selector),
  } as unknown as HTMLElement;
  return { panel, keys, clicks, doc, items };
}

describe('velká mapa na ovladači', () => {
  it('na plátně křížek posouvá a A vybírá cíl', () => {
    const { panel, keys } = map(0);
    for (const button of [12, 13, 14, 15, 0]) padNavigate(panel, button);
    expect(keys).toEqual(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter'].map(k => `bigmap-canvas:${k}`));
  });

  it('LB a RB přibližují, Y projde tlačítka dokola, B pošle Escape', () => {
    const { panel, keys, clicks, doc, items } = map(0);
    padNavigate(panel, 5); padNavigate(panel, 4);
    expect(clicks).toEqual(['[data-map="in"]', '[data-map="out"]']);
    padNavigate(panel, 3);
    expect(doc.activeElement).toBe(items[1]);
    padNavigate(panel, 0);
    expect(clicks.at(-1)).toBe('zoom-in');
    padNavigate(panel, 3); padNavigate(panel, 3);
    expect(doc.activeElement).toBe(items[0]);
    padNavigate(panel, 1);
    expect(keys).toEqual(['bigmap-canvas:Escape']);
  });

  it('mapa je panelem ovladače, klávesnici ale Tab a šipky nepřebírá', () => {
    let down!: (e: unknown) => void;
    const panel = { id: 'bigmap' };
    vi.stubGlobal('document', {
      querySelector: (s: string) => s === '#bigmap:not(.hidden)' ? panel : null,
      querySelectorAll: () => [], addEventListener: (_: string, fn: typeof down) => { down = fn; },
    });
    expect(keyboardPanel()).toBe(panel);
    installKeyboardNavigation();
    const preventDefault = vi.fn();
    down({ key: 'Tab', preventDefault });
    down({ key: 'ArrowLeft', preventDefault });
    expect(preventDefault).not.toHaveBeenCalled();
  });
});
