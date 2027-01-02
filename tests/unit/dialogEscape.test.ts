import { afterEach, describe, expect, it, vi } from 'vitest';
import { HeroBriefing } from '../../src/ui/HeroBriefing';
import { RidePicker } from '../../src/ui/RidePicker';
import { Game } from '../../src/core/Game';

afterEach(() => vi.unstubAllGlobals());

const press = (key: string) => ({ key, preventDefault: vi.fn(), stopPropagation: vi.fn() });

/** Dialog bez DOM: pamatuje si posluchače, ovladač pošle jen keydown. */
function dialog() {
  const on: Record<string, (e: unknown) => void> = {};
  const el = { open: true, setAttribute() {}, addEventListener: (type: string, fn: (e: unknown) => void) => { on[type] = fn; }, close: vi.fn(() => { el.open = false; }) };
  vi.stubGlobal('document', { createElement: () => el, body: { append() {} } });
  return { el, on };
}

describe('Escape z keydown zavře nativní dialog', () => {
  it('představení hrdiny se zavře a skutečný Escape ho nezavře podruhé', () => {
    const { el, on } = dialog();
    new HeroBriefing();
    const event = press('Escape');
    on.keydown(event);
    expect(el.close).toHaveBeenCalledOnce();
    expect(event.preventDefault).toHaveBeenCalled();
    expect(event.stopPropagation).toHaveBeenCalled();
    on.keydown(press('Escape'));
    expect(el.close).toHaveBeenCalledOnce();
  });

  it.each([[true, false, 1], [false, false, 0], [true, true, 0]])('výběr prostředku: resume %s, zamčeno %s', (resume, locked, closes) => {
    const { el, on } = dialog();
    const picker = new RidePicker({ input: {} } as unknown as Game, () => {});
    Object.assign(picker, { resume, locked });
    const event = press('Escape');
    on.keydown(event);
    expect(el.close).toHaveBeenCalledTimes(closes);
    expect(event.preventDefault).toHaveBeenCalled();
  });
});

it.each([false, true])('průlet z Telefon → Nastavení telefon neobnoví (nastavení zavírá pauza: %s)', async closesInPause => {
  let suspended = true, open = false, settings = true;
  const close = () => {
    if (!settings) return;
    settings = false;
    // návratový posluchač z openSettings
    if (suspended) { suspended = false; open = true; }
  };
  const game = {
    director: null, started: true, canTravel: true, custody: { hasPendingCase: false }, missions: { busy: () => false },
    jobs: { shift: null }, taxi: { active: false }, roads: { courier: { order: null } }, fireCall: { active: false },
    tow: { isActive: false }, sport: { active: false }, autoWatch: { active: false }, droneState: null,
    // po Pauza → Nápověda je pauza dál otevřená a setPaused(false) nastavení zavře sama
    setPaused: () => { if (closesInPause) close(); },
    phone: { discardSuspended: () => { suspended = false; } }, settingsMenu: { close },
    // dál už průlet sám: pro test stačí, že se k uložení došlo
    save: () => { throw new Error('dost'); },
  };
  await expect(Game.prototype.runFlight.call(game as unknown as Game)).rejects.toThrow('dost');
  expect(open).toBe(false);
});
