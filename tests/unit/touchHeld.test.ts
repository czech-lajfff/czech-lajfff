import * as THREE from 'three';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { CameraRig } from '../../src/player/CameraRig';
import { TouchControls } from '../../src/ui/TouchControls';
import { Game } from '../../src/core/Game';
import { Collision } from '../../src/world/Collision';

// jen to z DOM, čeho se dotýká TouchControls
class El {
  dataset: Record<string, string> = {}; style: Record<string, string> = {}; className = ''; textContent = ''; children: El[] = [];
  private names = new Set<string>(); private on: Record<string, ((e: unknown) => void)[]> = {};
  classList = {
    add: (n: string) => void this.names.add(n), remove: (n: string) => void this.names.delete(n), contains: (n: string) => this.names.has(n),
    toggle: (n: string, f = !this.names.has(n)) => { if (f) this.names.add(n); else this.names.delete(n); return f; },
  };
  append(...c: El[]) { this.children.push(...c); }
  appendChild(c: El) { this.children.push(c); return c; }
  replaceChildren(...c: El[]) { this.children = c; }
  addEventListener(type: string, f: (e: unknown) => void) { (this.on[type] ??= []).push(f); }
  setAttribute() {}
  getBoundingClientRect() { return { left: 0, top: 0, width: 0, height: 0 }; }
  fire(type: string, x = 0, y = 0, pointerId = 1) { for (const f of this.on[type] ?? []) f({ pointerId, clientX: x, clientY: y, preventDefault() {}, stopPropagation() {} }); }
  find(pred: (e: El) => boolean): El | undefined { return pred(this) ? this : this.children.map((c) => c.find(pred)).find(Boolean); }
}
vi.mock('../../src/ui/icons', () => ({ setIconText: (el: { textContent: string }, text: string) => { el.textContent = text; } }));
const body = new El();
const win = new El();
vi.stubGlobal('window', win);
const doc = new El();
vi.stubGlobal('document', { hidden: false, addEventListener: doc.addEventListener.bind(doc), createElement: () => new El(), createElementNS: () => new El(), createTextNode: () => new El(), body, querySelector: () => null, querySelectorAll: () => [], documentElement: new El() });
vi.stubGlobal('matchMedia', () => ({ matches: false }));
afterAll(() => vi.unstubAllGlobals());

const make = () => {
  const keys = new Map<string, number>();
  const input = { touchMode: false, lookHeld: false, mouseDX: 0, mouseDY: 0, wheel: 0, uiOpen: false,
    markDevice() {}, press() {}, zoom() {}, look() {}, cancel: (code: string) => void keys.delete(code), setVirtual: (code: string, v: number) => void keys.set(code, v) };
  const touch = new TouchControls(input as never);
  const root = touch.root as unknown as El;
  const zone = (name: string) => root.find((e) => e.className === name)!;
  const button = (id: string) => root.find((e) => e.dataset.touch === id)!;
  const update = (ctx: string) => touch.update({ ctx: ctx as never, canE: false, canF: false });
  return { keys, input, zone, button, update };
};

describe('dotyk: co zmizí pod prstem, nezůstane držené', () => {
  it('páčka se pustí, když ji nástup do tramvaje nebo MHD schová', () => {
    for (const ctx of ['tram', 'transit', 'balloon']) {
      const { keys, zone, update } = make(), stick = zone('touch-stick-zone');
      update('foot'); stick.fire('pointerdown', 80, 600); stick.fire('pointermove', 80, 520);
      expect(keys.get('KeyW')).toBe(1);
      update(ctx);
      expect(keys.get('KeyW'), ctx).toBe(0);
      // po návratu jde páčkou zase hýbat, i když pointerup nikdy nepřišel
      update('foot'); stick.fire('pointerdown', 80, 600, 2); stick.fire('pointermove', 80, 520, 2);
      expect(keys.get('KeyW'), ctx).toBe(1);
    }
  });
  it('plyn držený při vystoupení po návratu do auta sám nejede', () => {
    const { keys, button, update } = make();
    update('vehicle'); button('gas').fire('pointerdown');
    expect(keys.get('KeyW')).toBe(1);
    update('foot'); update('vehicle');
    expect(keys.get('KeyW')).toBe(0);
  });
});

describe('dotyk: držený pohled', () => {
  it('pole pro rozhlížení hlásí prst, dokud leží', () => {
    const { input, zone, update } = make(), look = zone('touch-look-zone');
    update('vehicle'); look.fire('pointerdown', 300, 300);
    expect(input.lookHeld).toBe(true);
    look.fire('pointerup');
    expect(input.lookHeld).toBe(false);
    look.fire('pointerdown', 300, 300); update('ui');
    expect(input.lookHeld).toBe(false);
  });
  it('ztráta zachycení ukazatele pustí pohled i páčku', () => {
    const { keys, input, zone, update } = make(), look = zone('touch-look-zone'), stick = zone('touch-stick-zone');
    update('vehicle');
    look.fire('pointerdown', 300, 300); look.fire('lostpointercapture');
    expect(input.lookHeld).toBe(false);
    stick.fire('pointerdown', 80, 600, 2); stick.fire('pointermove', 80, 520, 2); stick.fire('lostpointercapture', 80, 520, 2);
    expect(keys.get('KeyW')).toBe(0);
  });
  it('kamera se za vůz nevrací, dokud prst drží pohled do strany', () => {
    const terrain = { bbox: { minX: -100, minZ: -100, maxX: 100, maxZ: 100 }, heightAt: () => 0, water: { pool: () => 0, levels: [0] } };
    const input = { mouseDX: 0, mouseDY: 0, wheel: 0, uiOpen: false, lookHeld: true };
    const rig = new CameraRig(new THREE.PerspectiveCamera(62, 390 / 844, 0.3, 500), input as never, new Collision(terrain as never, { walls: [], deckAt: () => null } as never));
    rig.follow = true; rig.yaw = 1.2; rig.followYaw = 0; rig.snap();
    for (let i = 0; i < 180; i++) rig.update(1 / 60);
    expect(rig.yaw).toBeCloseTo(1.2);
    input.lookHeld = false;
    for (let i = 0; i < 180; i++) rig.update(1 / 60);
    expect(Math.abs(rig.yaw)).toBeLessThan(0.3);
  });
});

describe('dotyk: odchod z aplikace a otočení displeje', () => {
  it('pustí páčku, plyn i pohled, i když pointerup nepřijde', () => {
    for (const leave of ['blur', 'orientationchange', 'visibilitychange']) {
      const { keys, input, zone, button, update } = make(), stick = zone('touch-stick-zone'), look = zone('touch-look-zone');
      update('vehicle');
      button('gas').fire('pointerdown', 0, 0, 1);
      stick.fire('pointerdown', 80, 600, 2); stick.fire('pointermove', 20, 600, 2);
      look.fire('pointerdown', 300, 300, 3);
      expect(keys.get('KeyA')).toBe(1);
      if (leave === 'visibilitychange') { Object.assign(document, { hidden: true }); doc.fire(leave); Object.assign(document, { hidden: false }); }
      else win.fire(leave);
      expect([keys.get('KeyW'), keys.get('KeyA'), input.lookHeld], leave).toEqual([0, 0, false]);
      // nový prst na páčce zase platí
      stick.fire('pointerdown', 80, 600, 4); stick.fire('pointermove', 80, 520, 4);
      expect(keys.get('KeyW'), leave).toBe(1);
    }
  });
});

it('po startu jsou páčka a rozhlížení na místě dřív, než smyčka obslouží první snímek', () => {
  const { keys, input } = make();
  const touch = new TouchControls(input as never), root = touch.root as unknown as El, loop = vi.fn();
  root.classList.add('hidden'); // tak ho vytvoří konstruktor, dokud nepřijde první update
  const no = false, game = {
    runFrames: Game.prototype['runFrames'], syncTouch: Game.prototype['syncTouch'], touchContext: Game.prototype['touchContext'],
    renderer: { setAnimationLoop: loop }, touch, input, started: true, paused: no, outdoors: true, canSwitchView: () => no,
    offerKeys: { e: no, f: no }, offerButtons: { e: '', f: '' }, basketball: {}, airport: { balloon: {} }, transitSys: {}, taxi: {},
    photo: {}, bmx: {}, maps: {}, metro: {}, player: { mode: 'foot' },
  };
  game.runFrames.call(game as unknown as Game);
  expect(loop).toHaveBeenCalledOnce(); // smyčka je jen přihlášená, žádný snímek ještě neproběhl
  expect(root.classList.contains('hidden')).toBe(false);
  const stickZone = root.find((e) => e.className === 'touch-stick-zone')!;
  expect(stickZone.classList.contains('hidden')).toBe(false);
  stickZone.fire('pointerdown', 80, 600);
  stickZone.fire('pointermove', 80, 520);
  expect(keys.get('KeyW')).toBe(1);
});
