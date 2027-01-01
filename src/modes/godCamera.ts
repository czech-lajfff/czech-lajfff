import { MathUtils, Vector3 } from 'three';
import type { Game } from '../core/Game';
import { fmtNum, t } from '../i18n';
import { keyboardCode, logical, physical } from '../settings/bindings';
import { iconSvg } from '../ui/icons';
import { helpKeys } from '../ui/keyLabels';
import { stickVector } from '../ui/TouchControls';
import {
  approachCameraSpeed, cameraEdgeSpeed, cameraSpeed, CAMERA_MAX_HEIGHT, CAMERA_SPEED_STEPS,
} from './godCameraMotion';

const heldKeys = new Set([
  'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyE', 'KeyQ',
  'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'ShiftLeft', 'ShiftRight',
]);

function bindStick(base: HTMLElement): { x: number; y: number; reset: () => void } {
  const nub = base.firstElementChild as HTMLElement;
  let pointer: number | null = null;
  let originX = 0, originY = 0;
  const stick = { x: 0, y: 0, reset: () => {
    if (pointer !== null && base.hasPointerCapture(pointer)) base.releasePointerCapture(pointer);
    pointer = null;
    stick.x = stick.y = 0;
    nub.style.transform = '';
  } };
  base.onpointerdown = e => {
    if (pointer !== null) return;
    pointer = e.pointerId;
    base.setPointerCapture(pointer);
    originX = e.clientX;
    originY = e.clientY;
  };
  base.onpointermove = e => {
    if (pointer !== e.pointerId) return;
    [stick.x, stick.y] = stickVector(e.clientX - originX, e.clientY - originY, 42);
    nub.style.transform = `translate(${stick.x * 36}px, ${stick.y * 36}px)`;
  };
  base.onlostpointercapture = stick.reset;
  return stick;
}

/** Sdílený ovladač samostatné a božské volné kamery. */
export class GodCamera {
  private view;
  private panel = document.createElement('dialog');
  private events = new AbortController();
  private keys = new Set<string>();
  private touchKeys = new Set<string>();
  private velocity = new Vector3();
  private floorSample = { y: 0, water: false, bridge: false, level: 0 };
  private target = new Vector3();
  private step = 18;
  private speed;
  private limit;
  private slider;
  private move;
  private look;
  private stopFollowing;
  private lastLimit = '';
  private help;
  private helpAt = 0;
  private adjustedAt = 0;
  private clean = false;

  constructor(private g: Game, close: () => void, standalone = false) {
    this.view = g.rig.photoCamera();
    this.stopFollowing = g.followSpectator(this.view.position);
    this.panel.id = 'god-camera-view';
    this.panel.classList.toggle('camera-touch', !!g.touch);
    this.panel.setAttribute('aria-label', t('god.camera'));
    const labels = helpKeys(g.input.bindings);
    const boost = physical(g.input.bindings, 'ShiftLeft');
    labels.ShiftLeft = boost.startsWith('Shift') ? 'Shift' : labels.ShiftLeft;
    const hint = g.touch ? t('god.fly.touch') : t('god.fly', labels);
    const arrow = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5m-6 6 6-6 6 6"/></svg>';
    this.panel.innerHTML = `<section class="fly-info">
      <div class="fly-bar">
        <label><output aria-live="off"></output>
          <input type="range" min="0" max="${CAMERA_SPEED_STEPS}" value="${this.step}" aria-label="${t('god.flySpeedLabel')}"></label>
        <button class="fly-visibility" aria-label="${t('god.flyHide')}">${iconSvg('eye')}</button>
        <button class="fly-pause" aria-label="${t('menu.pause')}">${iconSvg('pause')}</button>
        ${standalone ? '' : `<button class="fly-close" aria-label="${t('set.close')}">${iconSvg('close')}</button>`}
      </div>
      <p class="fly-help" hidden>${hint}</p>
      <div class="fly-limit" role="status"></div>
      </section>
      <div class="fly-stick fly-move" aria-label="${t('god.flyMove')}"><span></span></div>
      <div class="fly-stick fly-look" aria-label="${t('god.flyLook')}"><span></span></div>
      <div class="fly-height">
        <button data-key="KeyE" aria-label="${t('god.up')}">${arrow}</button>
        <button data-key="KeyQ" aria-label="${t('god.down')}">${arrow}</button>
      </div>`;
    this.help = this.panel.querySelector<HTMLElement>('.fly-help')!;
    this.speed = this.panel.querySelector('output')!;
    this.limit = this.panel.querySelector<HTMLElement>('.fly-limit')!;
    this.slider = this.panel.querySelector('input')!;
    this.move = bindStick(this.panel.querySelector<HTMLElement>('.fly-move')!);
    this.look = bindStick(this.panel.querySelector<HTMLElement>('.fly-look')!);
    const lock = () => {
      try { void Promise.resolve(this.panel.requestPointerLock?.()).catch(() => {}); }
      catch { /* Zámek nemusí být dostupný ve vložené stránce. */ }
    };
    const pause = () => g.setPaused(true);
    this.panel.querySelector<HTMLButtonElement>('.fly-pause')!.onclick = pause;
    const closeButton = this.panel.querySelector<HTMLButtonElement>('.fly-close');
    if (closeButton) closeButton.onclick = close;
    this.panel.querySelector<HTMLButtonElement>('.fly-visibility')!.onclick = () => this.setClean(true);
    this.panel.onclick = e => {
      if (e.target !== this.panel) return;
      if (this.clean) this.setClean(false);
      else if (!g.touch) lock();
    };
    this.panel.oncancel = e => {
      e.preventDefault();
      if (!document.pointerLockElement) (standalone ? pause : close)();
    };
    const { signal } = this.events;
    this.panel.addEventListener('keydown', e => {
      const code = logical(g.input.bindings, keyboardCode(e.code));
      if (!e.repeat && e.code === 'KeyI' && !e.ctrlKey && !e.altKey && !e.metaKey) {
        e.preventDefault();
        e.stopPropagation();
        this.setClean(!this.clean);
        return;
      }
      if (!standalone && !e.repeat && !e.ctrlKey && !e.altKey && !e.metaKey && (code === 'F2' || code === 'KeyT')) {
        e.preventDefault();
        e.stopPropagation();
        close();
        return;
      }
      if (!heldKeys.has(code) || e.ctrlKey || e.altKey || e.metaKey || (e.target === this.slider && code.startsWith('Arrow'))) return;
      e.preventDefault();
      e.stopPropagation();
      this.keys.add(code);
    }, { signal });
    window.addEventListener('keyup', e => this.keys.delete(logical(g.input.bindings, keyboardCode(e.code))), { signal });
    window.addEventListener('blur', this.clear, { signal });
    document.addEventListener('pointerlockchange', this.clear, { signal });
    document.addEventListener('mousemove', e => {
      if (document.pointerLockElement === this.panel) this.turn(-e.movementX * .003, -e.movementY * .003);
    }, { signal });
    this.panel.addEventListener('wheel', e => {
      e.preventDefault();
      this.setStep(this.step - Math.sign(e.deltaY));
    }, { signal, passive: false });
    this.slider.oninput = () => this.setStep(this.slider.valueAsNumber);
    for (const btn of this.panel.querySelectorAll<HTMLButtonElement>('[data-key]')) {
      const key = btn.dataset.key!;
      btn.onpointerdown = e => { btn.setPointerCapture(e.pointerId); this.touchKeys.add(key); };
      btn.onlostpointercapture = () => this.touchKeys.delete(key);
    }
    g.input.unlock();
    g.input.clearHeld();
    g.input.uiOpen = true;
    document.body.append(this.panel);
    this.resume();
    this.showHelp();
  }

  suspend(): void {
    if (document.pointerLockElement === this.panel) document.exitPointerLock();
    this.clear();
    this.velocity.set(0, 0, 0);
    if (this.panel.open) this.panel.close();
    document.body.classList.remove('free-camera');
    this.g.input.clearHeld();
  }

  resume(): void {
    if (this.panel.open) return;
    this.g.input.uiOpen = true;
    document.body.classList.add('free-camera');
    this.panel.showModal();
    this.panel.focus();
  }

  showHelp(): void {
    this.setClean(false);
    this.help.hidden = false;
    this.helpAt = performance.now() + 6000;
  }

  private setClean(clean: boolean): void {
    this.clean = clean;
    this.panel.classList.toggle('camera-clean', clean);
    if (clean) {
      this.help.hidden = true;
      this.clear();
      this.panel.focus();
    }
  }

  private clear = (): void => {
    this.keys.clear();
    this.touchKeys.clear();
    this.move.reset();
    this.look.reset();
  };

  private setStep(step: number): void {
    this.step = MathUtils.clamp(step, 0, CAMERA_SPEED_STEPS);
    this.slider.valueAsNumber = this.step;
    this.adjustedAt = performance.now() + 1200;
  }

  private turn(yaw: number, pitch: number): void {
    if (yaw || pitch) this.help.hidden = true;
    this.view.rotation.y += yaw;
    this.view.rotation.x = MathUtils.clamp(this.view.rotation.x + pitch, -1.55, 1.55);
  }

  update(dt: number): void {
    if (dt <= 0) return;
    const held = (code: string) => this.keys.has(code) || this.touchKeys.has(code);
    const axis = (pos: string, neg: string) => Number(held(pos)) - Number(held(neg));
    this.turn((axis('ArrowLeft', 'ArrowRight') - this.look.x) * dt * 1.8,
      (axis('ArrowUp', 'ArrowDown') - this.look.y) * dt * 1.6);
    this.target.set(axis('KeyD', 'KeyA') + this.move.x, 0, axis('KeyS', 'KeyW') + this.move.y)
      .applyQuaternion(this.view.quaternion);
    this.target.y += axis('KeyE', 'KeyQ');
    const speed = cameraSpeed(this.step) * (held('ShiftLeft') || held('ShiftRight') ? 1.65 : 1);
    this.target.clampLength(0, 1).multiplyScalar(speed);
    const p = this.view.position;
    const { x0, z0, cell, nx, nz } = this.g.terrain.data;
    const maxX = x0 + cell * (nx - 1), maxZ = z0 + cell * (nz - 1);
    const vx = cameraEdgeSpeed(p.x, this.target.x, x0, maxX);
    const vz = cameraEdgeSpeed(p.z, this.target.z, z0, maxZ);
    const vy = this.target.y > 0 ? cameraEdgeSpeed(p.y, this.target.y, -Infinity, CAMERA_MAX_HEIGHT) : this.target.y;
    const nextX = MathUtils.clamp(p.x + approachCameraSpeed(this.velocity.x, vx, dt) * dt, x0, maxX);
    const nextZ = MathUtils.clamp(p.z + approachCameraSpeed(this.velocity.z, vz, dt) * dt, z0, maxZ);
    const water = this.g.terrain.water;
    const pool = water.pool(nextX, nextZ);
    const surface = pool ? water.levelAt(nextX, nextZ, pool) : -Infinity;
    const deck = this.g.collision.groundAt(nextX, nextZ, undefined, this.floorSample).y;
    const ground = Math.max(this.g.terrain.heightAt(nextX, nextZ), surface, deck) + 0.5;
    const floor = vy < 0 ? cameraEdgeSpeed(p.y, vy, ground, CAMERA_MAX_HEIGHT) : vy;
    const nextY = MathUtils.clamp(p.y + approachCameraSpeed(this.velocity.y, floor, dt) * dt, ground, CAMERA_MAX_HEIGHT);
    this.velocity.set((nextX - p.x) / dt, (nextY - p.y) / dt, (nextZ - p.z) / dt);
    p.set(nextX, nextY, nextZ);
    const limit = vx !== this.target.x || vz !== this.target.z ? t('god.flyEdge')
      : vy !== this.target.y ? t('god.flyCeiling') : floor !== vy ? t('god.flyGround') : '';
    if (limit !== this.lastLimit) this.limit.textContent = this.lastLimit = limit;
    const now = performance.now();
    if (!this.help.hidden && (now >= this.helpAt || this.target.lengthSq() > 0)) this.help.hidden = true;
    const reading = now < this.adjustedAt ? speed : this.velocity.length();
    const label = t('god.flySpeed', { speed: fmtNum(reading * 3.6) });
    if (this.speed.value !== label) this.speed.value = label;
    this.apply();
  }

  apply(): void {
    this.g.camera.position.copy(this.view.position);
    this.g.camera.quaternion.copy(this.view.quaternion);
  }

  dispose(): void {
    this.stopFollowing();
    this.events.abort();
    this.suspend();
    this.panel.remove();
    this.g.input.uiOpen = this.g.hud.dialogOpen;
    this.g.input.endFrame();
  }
}
