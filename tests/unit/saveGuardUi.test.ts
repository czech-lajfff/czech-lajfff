import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => vi.unstubAllGlobals());

interface FakeElement {
  tag: string;
  dataset: Record<string, string>;
  textContent: string;
  className: string;
  id: string;
  onclick: (() => void) | null;
  children: FakeElement[];
  append(...nodes: FakeElement[]): void;
  setAttribute(): void;
}

function fakeElement(tag: string): FakeElement {
  return {
    tag, dataset: {}, textContent: '', className: '', id: '', onclick: null, children: [],
    append(...nodes) { this.children.push(...nodes); }, setAttribute() {},
  };
}

async function recoveryFor(search: string) {
  const assign = vi.fn();
  vi.stubGlobal('location', { href: `https://example.test/play/${search}`, search, assign });
  vi.stubGlobal('document', { createElement: fakeElement });
  vi.resetModules();
  const { saveRecovery } = await import('../../src/save/saveGuardUi');
  const box = saveRecovery({ raw: '{', courier: null }, true) as unknown as FakeElement;
  const retry = box.children.find((el) => el.dataset.i18n === 'ui.saveRetry')!;
  retry.onclick!();
  expect(assign).toHaveBeenCalledOnce();
  return new URL(assign.mock.calls[0][0] as string);
}

it.each([
  ['?mode=sports&lang=cs', 'sports'],
  ['?mode=god&lang=cs', 'god'],
])('obnova uložení zachová režim %s', async (search, mode) => {
  const target = await recoveryFor(search);
  expect(target.searchParams.get('mode')).toBe(mode);
  expect(target.searchParams.get('lang')).toBe('cs');
  expect(target.searchParams.get('title')).toBe('1');
});

it('obnova v Real life odstraní mode a ponechá title=1', async () => {
  const target = await recoveryFor('?mode=real-life&lang=cs');
  expect(target.searchParams.has('mode')).toBe(false);
  expect(target.searchParams.get('lang')).toBe('cs');
  expect(target.searchParams.get('title')).toBe('1');
});
