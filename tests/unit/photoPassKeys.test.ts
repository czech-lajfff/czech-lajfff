import { afterEach, expect, it, vi } from 'vitest';
import { PhotoPass } from '../../src/activities/Activities';
import type { GameCtx } from '../../src/core/ctx';
import { Trip } from '../../src/activities/Trip';
import { Economy } from '../../src/activities/Economy';
import { GameTime } from '../../src/core/GameTime';
import { helpKeys } from '../../src/ui/keyLabels';
import { setLanguage, setTouchUi, t } from '../../src/i18n';
import { bind } from '../../src/settings/bindings';

afterEach(() => {
  setTouchUi(false);
  setLanguage('cs');
});

it.each(['cs', 'en'] as const)('fotopas po změně klávesy radí skutečnou spoušť (%s)', lang => {
  setLanguage(lang);
  const notify = vi.fn();
  const input = { bindings: {} };
  const pass = new PhotoPass({ input, hud: { notify, setCameraMode: vi.fn() } } as unknown as GameCtx);
  pass.toggle();
  expect(notify.mock.calls[0][0]).toMatch(/\bC\b/);
  pass.toggle();
  input.bindings = bind({}, 'KeyC', 'KeyN');
  pass.toggle();
  expect(notify.mock.calls[1][0]).toMatch(/\bN\b/);
  pass.toggle();
  setTouchUi(true);
  pass.toggle();
  expect(notify.mock.calls[2][0]).toContain('📷');
  expect(notify.mock.calls[2][0]).not.toMatch(/\bN\b/);
});

it.each(['cs', 'en'] as const)('Výlet, dolní řádek a telefon ukazují novou klávesu (%s)', lang => {
  setLanguage(lang);
  const input = { bindings: {} }, hud = { notify: vi.fn() };
  const trip = new Trip({
    input, economy: new Economy(hud, new GameTime()), hud,
    player: { pos: { x: 0, y: 0, z: 0 }, godMode: false, swimming: false },
    photo: { taken: new Set() }, canTravel: () => true, getWaypoint: () => null, setWaypoint: () => {},
  });
  expect(trip.page()[1]).toContain('(C)');
  input.bindings = bind(bind({}, 'KeyC', 'KeyY'), 'KeyE', 'KeyU');
  const keys = helpKeys(input.bindings);
  expect(trip.page()[1].match(/\(Y\)/g)).toHaveLength(2);
  expect(trip.page()[1]).toContain('(U)');
  expect(t('hud.help', keys)).toContain('· Y ');
  expect(t('phone.photos.hint', keys)).toContain('<kbd>Y</kbd>');
  setTouchUi(true);
  expect(trip.page()[1]).not.toContain('(Y)');
  expect(trip.page()[1]).toContain('<span class="trip-camera">(📷)</span>');
});

it('před oznámením úspěchu odvolá radu z neúspěšného záběru', () => {
  vi.useFakeTimers();
  vi.stubGlobal('document', { getElementById: () => ({ style: {}, classList: { add: vi.fn() } }) });
  try {
    const hud = { notify: vi.fn(), dismissNotice: vi.fn() };
    const pass = new PhotoPass({
      outdoors: false, hud, audio: { shutter: vi.fn(), coin: vi.fn() }, economy: { earn: vi.fn() },
    } as unknown as GameCtx);
    pass.shoot();
    expect(hud.notify).toHaveBeenCalledWith(t('photo.nothing'), 'info');
    pass.interiorSubject = () => 'orloj';
    pass.onTaken = () => expect(hud.dismissNotice).toHaveBeenCalledWith(t('photo.nothing'));
    pass.shoot();
    expect(pass.taken.has('orloj')).toBe(true);
    expect(hud.dismissNotice).toHaveBeenCalledTimes(1);
  } finally {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  }
});
