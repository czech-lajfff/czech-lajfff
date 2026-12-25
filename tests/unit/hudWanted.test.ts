import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { HUD } from '../../src/ui/HUD';
import { setLanguage } from '../../src/i18n';

const element = () => ({ hidden: true, dataset: {} as Record<string, string>, textContent: '', setAttribute() {}, getClientRects(): object[] { return this.hidden ? [] : [{}]; } });
/** HUD bez stránky: jen prvky ukazatele pozornosti policie. */
function wantedHud() {
  const hud = Object.create(HUD.prototype), box = element(), mini = element(), notify = vi.fn();
  Object.assign(hud, { wantedEl: box, wantedLabel: element(), wantedLevel: element(), wantedMarks: element(), wantedStatus: element(), wantedMini: mini, wantedTold: null, wantedTimer: 0, notify,
    wantedSnapshot: null, wantedStamp: '', wantedHeld: false });
  return { hud: hud as HUD, box, mini, notify };
}
const alert = (level: number) => ({ level, watched: true }) as Parameters<HUD['setWanted']>[0];

beforeEach(() => { vi.useFakeTimers(); vi.stubGlobal('window', globalThis); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); setLanguage('cs'); });
it('během zadržení skryje pozornost policie a po propuštění ji vrátí, když hledanost trvá', () => {
  const { hud, box } = wantedHud();
  hud.setWanted(alert(4));
  expect(box.hidden).toBe(false);
  hud.holdWanted(true);
  expect(box.hidden).toBe(true);
  hud.setWanted(alert(3));
  expect(box.hidden).toBe(true);
  hud.holdWanted(false);
  expect(box.hidden).toBe(false);
  expect(box.dataset.level).toBe('3');
});
it('po propuštění bez hledanosti zůstane skrytá', () => {
  const { hud, box } = wantedHud();
  hud.setWanted(alert(4)); hud.holdWanted(true); hud.setWanted(alert(0)); hud.holdWanted(false);
  expect(box.hidden).toBe(true);
});
it('tečky na telefonu se v zadržení skryjí s panelem a změnu nikdo neoznámí', () => {
  const { hud, mini, notify } = wantedHud();
  hud.setWanted(alert(2));
  expect(mini.hidden).toBe(false);
  vi.advanceTimersByTime(10);
  expect(notify).toHaveBeenCalledTimes(1);
  hud.setWanted(alert(4)); hud.holdWanted(true);
  expect(mini.hidden).toBe(true);
  hud.setWanted(alert(3));
  vi.advanceTimersByTime(10_000);
  expect(notify).toHaveBeenCalledTimes(1);
  expect(vi.getTimerCount()).toBe(0);
  hud.holdWanted(false);
  expect(mini.hidden).toBe(false);
});
