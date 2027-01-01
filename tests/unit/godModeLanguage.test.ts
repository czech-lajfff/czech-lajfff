import { expect, it, vi } from 'vitest';
import { onLanguageChange, setLanguage } from '../../src/i18n';

vi.mock('../../src/modes/godMap', () => ({ travelMap() {} }));
vi.mock('../../src/core/gameMode', () => ({
  godSession: true,
  modeEntry: () => ({ url: { param: 'mode', value: 'god' } }),
}));
vi.mock('../../src/modes/GodCharacters', () => ({
  GodCharacters: class { restore() {} },
}));

function makeElement(tag: string) {
  return {
    tag,
    id: '',
    dataset: {} as Record<string, string>,
    textContent: '',
    open: false,
    onclick: null as (() => void) | null,
    onkeydown: null as ((e: unknown) => void) | null,
    oncancel: null as ((e: unknown) => void) | null,
    setAttribute() {},
    addEventListener() {},
  };
}

it('registruje posluchač změny jazyka jen jednou až ve start()', async () => {
  const { GodMode } = await import('../../src/modes/godMode');
  const before = onLanguageChange.length;
  vi.stubGlobal('window', { addEventListener() {} });
  vi.stubGlobal('document', {
    documentElement: { lang: 'cs' },
    querySelectorAll: () => [],
    createElement: makeElement,
    addEventListener() {},
    body: { append() {} },
  });
  try {
    const g = {
      player: { godMode: false, godGravity: 9.81, godSurfaceGrip: 1 },
      settings: { quality: 'low' },
      input: { bindings: { KeyT: 'KeyY' } },
      graphics: { pedDensity: 1 },
      roads: { traffic: { setGodDensity() {}, setGreenWave() {} } },
      peds: { density: 1, densityLimit: 10 },
      transitSys: { setEnabled() {} },
      vehicles: { setGodPhysics() {} },
      physics: { setGodPhysics() {} },
    } as never;
    const mode = new GodMode(g);
    expect(onLanguageChange.length).toBe(before);

    mode.start();
    expect(onLanguageChange.length).toBe(before + 1);

    const openSpy = vi.spyOn(mode, 'open').mockImplementation(() => {});
    const panel = (mode as unknown as { panel: { open: boolean }; badge: { textContent: string } }).panel;
    const badge = (mode as unknown as { badge: { textContent: string } }).badge;
    panel.open = true;
    setLanguage('en');
    expect(openSpy).toHaveBeenCalledTimes(1);
    expect(openSpy).toHaveBeenCalledWith(true);
    expect(badge.textContent).toBe('God mode (Y)');
  } finally {
    onLanguageChange.length = before;
    setLanguage('cs');
    vi.unstubAllGlobals();
  }
});
