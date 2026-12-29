import { afterEach, expect, it, vi } from 'vitest';
import { Input } from '../../src/core/Input';

const panelRef = vi.hoisted(() => ({ current: null as HTMLElement | null }));
vi.mock('../../src/ui/a11y', () => ({ keyboardPanel: () => panelRef.current }));

afterEach(() => { vi.unstubAllGlobals(); panelRef.current = null; });
const setup = () => {
  const win = new EventTarget();
  vi.stubGlobal('window', win);
  vi.stubGlobal('document', new EventTarget());
  return { win, input: new Input(new EventTarget() as HTMLElement) };
};

const keyEvent = (win: EventTarget, type: 'keydown' | 'keyup', code: string, extra: Record<string, unknown> = {}) =>
  win.dispatchEvent(Object.assign(new Event(type), { code, ...extra }));

const lockSetup = () => {
  const win = new EventTarget();
  const doc = Object.assign(new EventTarget(), {
    pointerLockElement: null as EventTarget | null,
    exitPointerLock: () => { doc.pointerLockElement = null; },
  });
  const canvas = new EventTarget();
  vi.stubGlobal('window', win);
  vi.stubGlobal('document', doc);
  const input = new Input(canvas as HTMLElement);
  const lost = vi.fn();
  input.onLockLost = lost;
  const lock = (on: boolean) => {
    doc.pointerLockElement = on ? canvas : null;
    doc.dispatchEvent(new Event('pointerlockchange'));
  };
  return { win, doc, canvas, input, lost, lock };
};

it('fyzická klávesa přebíjí analogový vstup, blur uvolní klávesnici, dotyk i gamepad', () => {
  const { win, input } = setup();
  input.setVirtual('KeyW', 0.4);
  input.setVirtual('KeyS', 2);
  expect(input.axis('KeyS', 'KeyW')).toBeCloseTo(-0.6);
  input.bindings = { KeyW: 'KeyI' };
  const key = (type: 'keydown' | 'keyup') => win.dispatchEvent(Object.assign(new Event(type), { code: 'KeyI' }));
  key('keydown');
  expect(input.value('KeyW')).toBe(1);
  key('keyup');
  expect(input.value('KeyW')).toBe(0.4);
  input.setPad('KeyW', 0.7);
  expect(input.value('KeyW')).toBe(0.7);
  key('keydown');
  expect(input.value('KeyW')).toBe(1);
  win.dispatchEvent(new Event('blur'));
  expect(input.value('KeyW')).toBe(0);
  expect(input.isDown('KeyS')).toBe(false);
});

it('UI potlačí pohyb, ale přijme jednorázovou klávesu; delty se po snímku nulují', () => {
  const { input } = setup();
  input.uiOpen = true;
  input.setVirtual('KeyW', 1);
  input.press('Escape');
  input.look(3, -2);
  input.look(1, 5);
  input.zoom(-1);
  expect(input.isDown('KeyW')).toBe(false);
  expect(input.pressed('Escape')).toBe(true);
  expect([input.mouseDX, input.mouseDY, input.wheel]).toEqual([4, 3, -1]);
  input.endFrame();
  expect(input.pressed('Escape')).toBe(false);
  expect([input.mouseDX, input.mouseDY, input.wheel]).toEqual([0, 0, 0]);
  input.uiOpen = false;
  expect(input.isDown('KeyW')).toBe(true);
});

it('zaznamená jen naposledy použité zařízení pro krátkou nápovědu ovládání', () => {
  const { win, input } = setup();
  expect(input.controlDevice).toBe('keyboard');
  input.setVirtual('KeyW', 1);
  expect(input.controlDevice).toBe('touch');
  input.setPad('KeyW', 0.6);
  expect(input.controlDevice).toBe('gamepad');
  win.dispatchEvent(Object.assign(new Event('keydown'), { code: 'KeyW' }));
  expect(input.controlDevice).toBe('keyboard');
});

it('záměrná ztráta pointer locku neotevře pauzu po rychlém zavření UI', () => {
  const win = new EventTarget();
  const doc = Object.assign(new EventTarget(), { pointerLockElement: null as EventTarget | null, exitPointerLock: () => { doc.pointerLockElement = null; } });
  const canvas = new EventTarget();
  vi.stubGlobal('window', win);
  vi.stubGlobal('document', doc);
  const input = new Input(canvas as HTMLElement);
  const lost = vi.fn(); input.onLockLost = lost;
  doc.pointerLockElement = canvas;
  doc.dispatchEvent(new Event('pointerlockchange'));
  input.uiOpen = true;
  input.unlock();
  input.uiOpen = false;
  doc.dispatchEvent(new Event('pointerlockchange'));
  expect(lost).not.toHaveBeenCalled();
  doc.pointerLockElement = canvas;
  doc.dispatchEvent(new Event('pointerlockchange'));
  doc.pointerLockElement = null;
  doc.dispatchEvent(new Event('pointerlockchange'));
  expect(lost).toHaveBeenCalledOnce();
});

it('klávesy se čtou podle KeyboardEvent.code, ne podle znaku rozložení (QWERTZ)', () => {
  const { win, input } = setup();
  input.bindings = { KeyW: 'KeyY' };
  keyEvent(win, 'keydown', 'KeyY', { key: 'z' });
  expect(input.isDown('KeyW')).toBe(true);
  expect(input.pressed('KeyW')).toBe(true);
  input.endFrame();
  keyEvent(win, 'keyup', 'KeyY', { key: 'z' });
  expect(input.isDown('KeyW')).toBe(false);

  // Fyzická klávesa na pozici Z (na QWERTZ nese znak y) nesmí spustit vazbu na KeyY.
  keyEvent(win, 'keydown', 'KeyZ', { key: 'y' });
  expect([input.isDown('KeyW'), input.pressed('KeyW')]).toEqual([false, false]);
  keyEvent(win, 'keyup', 'KeyZ', { key: 'y' });

  // Výchozí WASD podle fyzických kódů funguje i při odlišném znaku (např. AZERTY).
  input.bindings = {};
  for (const [code, key] of [['KeyW', 'z'], ['KeyA', 'q'], ['KeyS', 's'], ['KeyD', 'd']] as const) keyEvent(win, 'keydown', code, { key });
  expect([input.isDown('KeyW'), input.isDown('KeyA'), input.isDown('KeyS'), input.isDown('KeyD')]).toEqual([true, true, true, true]);
  expect(input.axis('KeyA', 'KeyD')).toBe(0);
  for (const code of ['KeyW', 'KeyA', 'KeyS', 'KeyD'] as const) keyEvent(win, 'keyup', code);
  expect([input.isDown('KeyW'), input.isDown('KeyA'), input.isDown('KeyS'), input.isDown('KeyD')]).toEqual([false, false, false, false]);
});

it('současné stisky jsou nezávislé, opakování klávesu znovu nezmáčkne a fyzická klávesa po puštění vrátí dotyk', () => {
  const { win, input } = setup();
  keyEvent(win, 'keydown', 'KeyW');
  keyEvent(win, 'keydown', 'KeyD');
  expect([input.value('KeyW'), input.value('KeyD'), input.axis('KeyA', 'KeyD')]).toEqual([1, 1, 1]);
  expect([input.pressed('KeyW'), input.pressed('KeyD')]).toEqual([true, true]);
  input.endFrame();
  expect([input.pressed('KeyW'), input.pressed('KeyD')]).toEqual([false, false]);
  keyEvent(win, 'keydown', 'KeyW', { repeat: true });
  expect([input.isDown('KeyW'), input.pressed('KeyW')]).toEqual([true, false]);
  keyEvent(win, 'keyup', 'KeyD');
  expect([input.isDown('KeyW'), input.isDown('KeyD'), input.axis('KeyA', 'KeyD')]).toEqual([true, false, 0]);
  input.setVirtual('KeyS', 0.6);
  keyEvent(win, 'keydown', 'KeyS');
  expect(input.value('KeyS')).toBe(1);
  keyEvent(win, 'keyup', 'KeyS');
  expect(input.value('KeyS')).toBe(0.6);
  keyEvent(win, 'keyup', 'KeyW');
  expect(input.isDown('KeyW')).toBe(false);
});

it('přepočtení nastavení se stejnou mapou vazeb nezruší držený Space ani ostatní klávesy', () => {
  const { win, input } = setup();
  const bindings = { KeyW: 'KeyI' };
  input.bindings = bindings;
  keyEvent(win, 'keydown', 'KeyI');
  keyEvent(win, 'keydown', 'Space');
  input.takeEdges('Space');
  input.bindings = bindings;
  expect([input.isDown('KeyW'), input.isDown('Space')]).toEqual([true, true]);
  expect(input.takeEdges('Space')).toEqual([]);
  input.bindings = { KeyW: 'KeyJ' };
  expect([input.isDown('KeyW'), input.isDown('Space')]).toEqual([false, false]);
  expect(input.takeEdges('Space')).toEqual(['cancel']);
});

it('ztráta fokusu okna zruší nabité Space, uvolní všechny zdroje a pozdější keyup už nic neodešle', () => {
  const { win, input } = setup();
  input.setVirtual('KeyA', 0.8);
  input.setPad('KeyD', 0.7);
  input.setPad('Space', 1);
  expect(input.takeEdges('Space')).toEqual(['press']);
  keyEvent(win, 'keydown', 'Space');
  expect(input.takeEdges('Space')).toEqual([]);
  keyEvent(win, 'keydown', 'KeyW');
  input.look(4, -2);
  input.press('Escape');
  win.dispatchEvent(new Event('blur'));
  expect([input.isDown('KeyW'), input.isDown('KeyA'), input.isDown('KeyD'), input.isDown('Space')]).toEqual([false, false, false, false]);
  expect(input.takeEdges('Space')).toEqual(['cancel']);
  expect([input.pressed('KeyW'), input.pressed('Escape')]).toEqual([false, false]);
  keyEvent(win, 'keyup', 'Space');
  keyEvent(win, 'keyup', 'KeyW');
  win.dispatchEvent(new Event('blur'));
  expect(input.takeEdges('Space')).toEqual([]);
  expect(input.value('KeyW')).toBe(0);
});

it('ztráta pointer locku uvolní držené klávesy i analogové vstupy a zruší nabitý Space', () => {
  const { win, input, lost, lock } = lockSetup();
  lock(true);
  expect(input.locked).toBe(true);
  keyEvent(win, 'keydown', 'KeyW');
  keyEvent(win, 'keydown', 'Space');
  input.setVirtual('KeyA', 0.8);
  input.setPad('KeyD', 1);
  input.setVirtual('Space', 0.6);
  expect(input.takeEdges('Space')).toEqual(['press']);
  lock(false);
  expect(input.locked).toBe(false);
  expect(lost).toHaveBeenCalledOnce();
  expect([input.isDown('KeyW'), input.isDown('KeyA'), input.isDown('KeyD'), input.isDown('Space')]).toEqual([false, false, false, false]);
  expect(input.takeEdges('Space')).toEqual(['cancel']);
  // Opožděný keyup a opakovaná zpráva o ztrátě už nic dalšího neodešlou.
  keyEvent(win, 'keyup', 'KeyW');
  lock(false);
  expect(lost).toHaveBeenCalledOnce();
  expect(input.takeEdges('Space')).toEqual([]);
});

it('záměrný unlock (menu) uvolní držené klávesy, ale nevyvolá onLockLost; další skutečná ztráta už ano', () => {
  const { win, input, doc, lost, lock } = lockSetup();
  lock(true);
  keyEvent(win, 'keydown', 'KeyW');
  keyEvent(win, 'keydown', 'Space');
  input.takeEdges('Space');
  input.uiOpen = true;
  input.unlock();
  expect(doc.pointerLockElement).toBeNull();
  lock(false);
  expect(lost).not.toHaveBeenCalled();
  expect([input.isDown('KeyW'), input.isDown('Space')]).toEqual([false, false]);
  expect(input.takeEdges('Space')).toEqual(['cancel']);
  input.uiOpen = false;
  lock(true);
  keyEvent(win, 'keydown', 'KeyW');
  lock(false);
  expect(lost).toHaveBeenCalledOnce();
  expect(input.isDown('KeyW')).toBe(false);
});

it('pořadí otevření telefonu → keydown KeyP → pointerlockchange → obsluha zkratky KeyP zůstane', () => {
  const { win, input, lost, lock } = lockSetup();
  lock(true);
  keyEvent(win, 'keydown', 'KeyW');
  input.uiOpen = true;
  panelRef.current = { id: 'phone' } as unknown as HTMLElement;
  input.unlock();
  keyEvent(win, 'keydown', 'KeyP');
  expect(input.pressed('KeyP')).toBe(true);
  lock(false);
  expect(lost).not.toHaveBeenCalled();
  expect(input.pressed('KeyP')).toBe(true);
  expect(input.isDown('KeyW')).toBe(false);
  input.endFrame();
  expect(input.pressed('KeyP')).toBe(false);
});

it('pořadí otevření dialogu → keydown Digit2 → pointerlockchange → obsluha volby dialogu zůstane', () => {
  const { win, input, lost, lock } = lockSetup();
  lock(true);
  input.uiOpen = true;
  panelRef.current = { id: 'dialog' } as unknown as HTMLElement;
  input.unlock();
  keyEvent(win, 'keydown', 'Digit2');
  expect(input.pressed('Digit2')).toBe(true);
  lock(false);
  expect(lost).not.toHaveBeenCalled();
  expect(input.pressed('Digit2')).toBe(true);
  input.endFrame();
  expect(input.pressed('Digit2')).toBe(false);
});

it('záměrné uvolnění před událostí o získání locku nezanechá příznak, který by potlačil pozdější skutečnou ztrátu', () => {
  const { doc, canvas, input, lost, lock } = lockSetup();
  // Lock byl právě přidělen, ale událost o získání ještě nedorazila.
  doc.pointerLockElement = canvas;
  input.unlock();
  lock(false);
  // Později řádné zamknutí a skutečná ztráta (Esc).
  lock(true);
  expect(input.locked).toBe(true);
  lock(false);
  expect(lost).toHaveBeenCalledOnce();
});

it('clearPad vrátí virtuální osu z dotyku vždy v rozsahu 0..1 a zruší jen Space, který už nedrží fyzická klávesa', () => {
  const { win, input } = setup();
  input.setVirtual('KeyW', 2);
  expect(input.value('KeyW')).toBe(1);
  input.setPad('KeyW', 0.8);
  input.clearPad();
  expect(input.value('KeyW')).toBe(1);

  input.setPad('Space', 1);
  expect(input.takeEdges('Space')).toEqual(['press']);
  input.setVirtual('Space', 0.4);
  input.clearPad();
  expect(input.value('Space')).toBe(0.4);
  expect(input.takeEdges('Space')).toEqual(['cancel']);

  keyEvent(win, 'keydown', 'Space');
  expect(input.takeEdges('Space')).toEqual(['press']);
  input.setPad('Space', 1);
  input.clearPad();
  expect(input.isDown('Space')).toBe(true);
  expect(input.takeEdges('Space')).toEqual([]);
});

it('minimapa přijímá české znaky i numerickou dvojici a nebere zkratku prohlížeče ani číslo dialogu', () => {
  for (const [code, key, action] of [['Digit1', '+', 'Equal'], ['Slash', '-', 'Minus'], ['NumpadAdd', '+', 'Equal'], ['NumpadSubtract', '-', 'Minus']]) {
    const { win, input } = setup();
    keyEvent(win, 'keydown', code, { key, ctrlKey: true });
    expect(input.pressed(action)).toBe(false);
    keyEvent(win, 'keydown', code, { key });
    expect(input.pressed(action)).toBe(true);
  }
  const { win, input } = setup();
  panelRef.current = { id: 'dialog' } as HTMLElement;
  keyEvent(win, 'keydown', 'Digit1', { key: '+' });
  expect(input.pressed('Digit1')).toBe(true);
  expect(input.pressed('Equal')).toBe(false);
});
