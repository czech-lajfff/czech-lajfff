import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../src/ui/Menus', () => ({
  overlay: (id: string) => {
    let el = document.getElementById(id) as HTMLDivElement | null;
    if (!el) {
      el = document.createElement('div') as unknown as HTMLDivElement;
      el.id = id;
      document.body.append(el);
    }
    return el;
  },
}));

vi.mock('../../src/i18n', () => ({
  t: (k: string) => k,
}));

class FakeElement {
  id = '';
  className = '';
  tagName: string;
  innerHTML = '';
  textContent = '';
  hidden = false;
  open = false;
  tabIndex = 0;
  href = '';
  isConnected = true;
  dataset: Record<string, string> = {};
  attrs = new Map<string, string>();
  style: Record<string, string> = {};
  children: FakeElement[] = [];
  listeners = new Map<string, Array<(e: unknown) => void>>();
  onclick: (() => void) | null = null;
  onkeydown: ((e: unknown) => void) | null = null;
  onclose: (() => void) | null = null;
  focused = 0;
  blurred = 0;
  classList = {
    set: new Set<string>(),
    add: (...names: string[]) => names.forEach((n) => this.classList.set.add(n)),
    remove: (...names: string[]) => names.forEach((n) => this.classList.set.delete(n)),
    contains: (name: string) => this.classList.set.has(name),
  };
  constructor(tag: string) {
    this.tagName = tag.toUpperCase();
  }
  setAttribute(k: string, v: string): void { this.attrs.set(k, v); }
  getAttribute(k: string): string | null { return this.attrs.get(k) ?? null; }
  appendChild(child: FakeElement): FakeElement { this.children.push(child); return child; }
  append(...nodes: FakeElement[]): void { this.children.push(...nodes); }
  remove(): void { this.isConnected = false; }
  focus(): void {
    this.focused += 1;
    (globalThis.document as unknown as { activeElement: FakeElement | null }).activeElement = this;
  }
  blur(): void {
    this.blurred += 1;
    const doc = globalThis.document as unknown as { activeElement: FakeElement | null };
    if (doc.activeElement === this) doc.activeElement = null;
  }
  contains(other: unknown): boolean {
    if (other === this) return true;
    return this.children.some((c) => c.contains(other));
  }
  getClientRects(): unknown[] { return this.hidden ? [] : [{}]; }
  matches(sel: string): boolean {
    return sel.split(',').some((s) => s.trim().toLowerCase() === this.tagName.toLowerCase());
  }
  addEventListener(type: string, fn: (e: unknown) => void): void {
    const list = this.listeners.get(type) ?? [];
    list.push(fn);
    this.listeners.set(type, list);
  }
  dispatch(type: string, event: unknown): void {
    if (type === 'keydown') this.onkeydown?.(event);
    for (const fn of this.listeners.get(type) ?? []) fn(event);
  }
  showModal(): void { this.open = true; }
  close(): void { this.open = false; this.onclose?.(); }
  querySelector(sel: string): FakeElement | null {
    return this.querySelectorAll(sel)[0] ?? null;
  }
  querySelectorAll(_sel: string): FakeElement[] {
    return [];
  }
}

function installFakeDocument(options: {
  activePanel?: FakeElement | null;
  byId?: Record<string, FakeElement>;
} = {}) {
  const docListeners = new Map<string, Array<(e: unknown) => void>>();
  const byId = options.byId ?? {};
  const body = new FakeElement('body');
  const fakeDoc = {
    activeElement: null as FakeElement | null,
    body,
    createElement: (tag: string) => new FakeElement(tag),
    getElementById: (id: string) => byId[id] ?? null,
    querySelector: (sel: string) => {
      if (sel.includes('#crash')) return options.activePanel?.id === 'crash' ? options.activePanel : null;
      return null;
    },
    querySelectorAll: (sel: string) => {
      if (sel.includes('.menu-overlay') && options.activePanel?.classList.contains('menu-overlay')) return [options.activePanel];
      return [];
    },
    addEventListener: (type: string, fn: (e: unknown) => void) => {
      const list = docListeners.get(type) ?? [];
      list.push(fn);
      docListeners.set(type, list);
    },
    dispatch: (type: string, event: unknown) => {
      for (const fn of docListeners.get(type) ?? []) fn(event);
    },
  };
  vi.stubGlobal('HTMLElement', FakeElement);
  vi.stubGlobal('Node', FakeElement);
  vi.stubGlobal('document', fakeDoc);
  vi.stubGlobal('location', { search: '', reload: vi.fn() });
  vi.stubGlobal('navigator', { webdriver: false });
  return fakeDoc;
}

describe('ovládání panelů klávesnicí (fokus, Tab, Esc)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('installKeyboardNavigation drží Tab i Shift+Tab uvnitř aktivního panelu a nespadne bez activeElement', async () => {
    const panel = new FakeElement('div');
    panel.id = 'crash';
    const first = new FakeElement('button');
    const last = new FakeElement('button');
    panel.querySelectorAll = () => [first, last];
    const doc = installFakeDocument({ activePanel: panel });
    const { installKeyboardNavigation } = await import('../../src/ui/a11y');
    installKeyboardNavigation();

    // Bez aktivního prvku Tab zaměří první ovládací prvek a šipka nespadne.
    const arrow = { key: 'ArrowDown', altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, prevented: false, preventDefault() { this.prevented = true; } };
    doc.dispatch('keydown', arrow);
    expect(doc.activeElement).toBe(first);
    expect(arrow.prevented).toBe(true);

    // Tab z posledního prvku přejde na první (neuteče pod panel).
    last.focus();
    const tabNext = { key: 'Tab', altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, prevented: false, preventDefault() { this.prevented = true; } };
    doc.dispatch('keydown', tabNext);
    expect(doc.activeElement).toBe(first);
    expect(tabNext.prevented).toBe(true);

    // Shift+Tab z prvního prvku přejde na poslední.
    const tabPrev = { key: 'Tab', altKey: false, ctrlKey: false, metaKey: false, shiftKey: true, prevented: false, preventDefault() { this.prevented = true; } };
    doc.dispatch('keydown', tabPrev);
    expect(doc.activeElement).toBe(last);
    expect(tabPrev.prevented).toBe(true);
  });

  it('showCrash po otevření přesune fokus na hlavní tlačítko #crash-reload', async () => {
    const overlay = new FakeElement('div');
    overlay.id = 'crash';
    const reload = new FakeElement('button');
    const report = new FakeElement('button');
    const link = new FakeElement('a');
    overlay.querySelector = (sel: string) => {
      if (sel === '#crash-reload') return reload;
      if (sel === '#crash-report') return report;
      if (sel === '#crash-github') return link;
      if (sel === '[role="status"]') return hint;
      return null;
    };
    const doc = installFakeDocument({ byId: { crash: overlay } });
    const hint = new FakeElement('p');
    const { showCrash } = await import('../../src/ui/CrashScreen');
    const updateLink = showCrash('error', true, () => {}, { text: 'err', github: { url: 'https://example.com', filled: true }, release: '' });
    expect(hint.textContent).toBe('crash.prefill');
    updateLink({ text: 'GPU', github: { url: 'https://example.com/new', filled: false }, release: '' });
    expect(hint.textContent).toBe('crash.paste');
    expect(doc.activeElement).toBe(reload);
    expect(reload.focused).toBe(1);
  });

  it('showPrivacy po zavření klávesou Esc vrátí fokus na původní tlačítko', async () => {
    const opener = new FakeElement('button');
    const doc = installFakeDocument();
    opener.focus();
    const { showPrivacy } = await import('../../src/ui/Privacy');
    showPrivacy();
    const dialog = doc.body.children[0]!;
    expect(dialog.open).toBe(true);

    let stopped = false, prevented = false;
    dialog.dispatch('keydown', { key: 'Escape', stopPropagation: () => { stopped = true; }, preventDefault: () => { prevented = true; } });
    expect(stopped).toBe(true);
    expect(prevented).toBe(true);
    expect(dialog.open).toBe(false);
    expect(doc.activeElement).toBe(opener);
    expect(opener.focused).toBe(2);
  });
});
