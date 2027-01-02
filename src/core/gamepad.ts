import type { Input } from './Input';
import type { TouchContext } from '../ui/TouchControls';
import { keyboardPanel, padNavigate } from '../ui/a11y';

// Indexy standardního rozložení podle Gamepad API (nikoli pořadí konkrétního výrobce).
const B = { a: 0, b: 1, x: 2, y: 3, lb: 4, rb: 5, lt: 6, rt: 7, select: 8,
  start: 9, leftStick: 10, up: 12, down: 13, left: 14, right: 15 } as const;
const navigation = [B.a, B.b, B.y, B.lb, B.rb, B.start, B.up, B.down, B.left, B.right];
const active = (mask: number, button: number) => (mask & (1 << button)) !== 0;

export function stick(v = 0): number {
  return Math.sign(v) * Math.max(0, Math.abs(v) - 0.18) / 0.82;
}

/** Dron: levá páčka let, pravá otáčení a kamera, spouště výška, křížek pohled, přiblížení a návrat. */
function droneInput(input: Input, pad: Gamepad, mask: number, fresh: number, x: number, y: number, lt: number, rt: number, dt: number): void {
  if (Math.abs(x) > 0.1 || Math.abs(y) > 0.1 || lt > 0.1 || rt > 0.1) input.markDevice('gamepad');
  input.setPad('KeyA', Math.max(0, -x)); input.setPad('KeyD', Math.max(0, x));
  input.setPad('KeyW', Math.max(0, -y)); input.setPad('KeyS', Math.max(0, y));
  input.setPad('Space', rt); input.setPad('ShiftLeft', lt);
  for (const code of ['KeyF', 'KeyX', 'KeyQ', 'KeyE', 'KeyR']) input.setPad(code, 0);
  for (const [button, code] of [[B.a, 'KeyF'], [B.b, 'KeyR'], [B.x, 'KeyC'], [B.y, 'KeyP'], [B.lb, 'KeyX'], [B.up, 'KeyV'], [B.down, 'KeyG'], [B.start, 'Escape']] as const)
    if (active(fresh, button)) input.press(code);
  if (active(mask, B.right)) input.zoom(-6 * dt);
  if (active(mask, B.left)) input.zoom(6 * dt);
  input.look(stick(pad.axes[2]) * 800 * dt, stick(pad.axes[3]) * 600 * dt);
}

// Samostatná smyčka jen po připojení: funguje i na titulní obrazovce před startem simulace.
export function installGamepad(input: Input, context: () => TouchContext): void {
  let index = -1, raf = 0, previous = 0, last = 0;
  function stop() {
    cancelAnimationFrame(raf);
    index = -1; previous = 0; last = 0; input.clearPad();
  }
  function poll(now: number) {
    const pad = navigator.getGamepads()[index];
    if (!pad) { stop(); return; }
    raf = requestAnimationFrame(poll);
    const dt = last ? Math.min((now - last) / 1000, 0.05) : 0;
    last = now;
    let mask = 0;
    for (let b = 0; b < Math.min(17, pad.buttons.length); b++) if (pad.buttons[b].pressed) mask |= 1 << b;
    const fresh = mask & ~previous;
    previous = mask;
    if (!document.hasFocus()) { input.clearPad(); return; }
    if (mask) input.markDevice('gamepad');
    const ctx = context();
    if (ctx === 'ui' || ctx === 'hidden') {
      input.clearPad();
      if (!fresh) return;
      const panel = keyboardPanel();
      if (panel) {
        for (const b of navigation) if (active(fresh, b)) { padNavigate(panel, b); break; }
      } else if (active(fresh, B.b) || active(fresh, B.start)) input.press('Escape');
      return;
    }
    const x = stick(pad.axes[0]), y = stick(pad.axes[1]);
    const lt = pad.buttons[B.lt]?.value ?? 0, rt = pad.buttons[B.rt]?.value ?? 0;
    if (mask || Math.abs(x) > 0.1 || Math.abs(y) > 0.1 || lt > 0.1 || rt > 0.1) input.markDevice('gamepad');
    if (ctx === 'drone') { droneInput(input, pad, mask, fresh, x, y, lt, rt, dt); return; }
    input.setPad('KeyA', Math.max(0, -x)); input.setPad('KeyD', Math.max(0, x));
    const driving = ctx === 'vehicle' || ctx === 'tram' || ctx === 'paddleboard' || ctx === 'rowboat';
    input.setPad('KeyW', driving ? rt : Math.max(0, -y)); input.setPad('KeyS', driving ? lt : Math.max(0, y));
    input.setPad('ShiftLeft', ctx === 'plane' ? rt : Number(active(mask, B.leftStick)));
    input.setPad('Space', Number(active(mask, B.a)));
    input.setPad('KeyF', Number(active(mask, B.b)));
    input.setPad('KeyX', ctx === 'plane' ? lt : 0);
    input.setPad('KeyQ', ctx === 'plane' ? Number(active(mask, B.lb)) : 0);
    input.setPad('KeyE', ctx === 'plane' ? Number(active(mask, B.rb)) : 0);
    if (ctx === 'plane') {
      if (active(fresh, B.up)) input.press('KeyR');
      if (active(fresh, B.down)) input.press('KeyG');
    }
    input.setPad('KeyR', ctx === 'bmx' ? Number(active(mask, B.lb)) : 0);
    if (ctx === 'bmx') {
      if (active(fresh, B.up) || active(fresh, B.down)) input.press('KeyN');
      if (active(fresh, B.rb)) input.press('KeyQ');
      if (active(fresh, B.right)) input.press('KeyZ');
    }
    if (ctx === 'board') {
      if (active(fresh, B.up)) input.press('KeyR');
      if (active(fresh, B.down)) input.press('KeyB');
      if (active(fresh, B.rb)) input.press('KeyQ');
    }
    if (ctx === 'foot' && active(fresh, B.up)) input.press('KeyN');
    if (ctx === 'foot' && active(fresh, B.down)) input.press('KeyB');
    if (ctx === 'paddleboard' && active(fresh, B.up)) input.press('KeyV');
    if (active(fresh, B.a)) input.press('Space');
    if (active(fresh, B.b)) input.press('KeyF');
    if (active(fresh, B.x)) input.press(ctx === 'bmx' || ctx === 'board' ? 'KeyX' : 'KeyE');
    if (active(fresh, B.y)) input.press('KeyP');
    if (active(fresh, B.select)) input.press('Tab');
    if (active(fresh, B.start)) input.press('Escape');
    input.look(stick(pad.axes[2]) * 800 * dt, stick(pad.axes[3]) * 600 * dt);
  }
  function connect(pad: Gamepad) {
    if (index !== -1 || pad.mapping !== 'standard') return;
    index = pad.index; raf = requestAnimationFrame(poll);
  }
  window.addEventListener('gamepadconnected', e => connect(e.gamepad));
  window.addEventListener('gamepaddisconnected', e => { if (index === e.gamepad.index) stop(); });
  try { for (const pad of navigator.getGamepads?.() ?? []) if (pad) connect(pad); } catch { /* zakázané API v iframe */ }
}
