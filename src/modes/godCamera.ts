import { MathUtils, Vector3 } from 'three';
import type { Game } from '../core/Game';
import { t } from '../i18n';

/** Volná kamera v načteném okolí postavy. Mění jedinou herní kameru až po běžném kroku rig,
 * takže dál běží obloha, jízdní řády i simulační hodiny. Další místo lze načíst přes mapu. */
export class GodCamera {
  private view;
  private panel = document.createElement('dialog');
  private keys = new Set<string>();
  private origin: Vector3;
  private delta = new Vector3();
  private drag: number | null = null;

  constructor(private g: Game, close: () => void) {
    this.view = g.rig.photoCamera();
    this.origin = g.player.pos.clone();
    this.panel.id = 'god-camera-view';
    this.panel.setAttribute('aria-label', t('god.camera'));
    this.panel.innerHTML = `<section><b>${t('god.camera')}</b><p>${t('god.flyHint')}</p>
      ${([['KeyW','studio.ahead'],['KeyS','studio.back'],['KeyA','studio.left'],['KeyD','studio.right'],
        ['KeyE','god.up'],['KeyQ','god.down']] as const).map(([key,label]) =>
        `<button data-key="${key}">${t(label)}</button>`).join(' ')}
      <button id="god-camera-close">${t('set.close')}</button></section>`;
    this.panel.oncancel = e => { e.preventDefault(); close(); };
    this.panel.onkeydown = e => {
      e.stopPropagation();
      if (e.code === 'F2') { e.preventDefault(); close(); return; }
      if (/^(Key[WASDQE]|Arrow(Left|Right|Up|Down))$/.test(e.code)) {
        e.preventDefault(); this.keys.add(e.code);
      }
    };
    this.panel.onkeyup = e => this.keys.delete(e.code);
    this.panel.onpointerdown = e => {
      if (e.target !== this.panel) return;
      this.drag = e.pointerId; this.panel.setPointerCapture(e.pointerId);
    };
    this.panel.onpointermove = e => {
      if (this.drag !== e.pointerId) return;
      this.turn(-e.movementX * .004, -e.movementY * .004);
    };
    this.panel.onlostpointercapture = e => { if (this.drag === e.pointerId) this.drag = null; };
    for (const btn of this.panel.querySelectorAll<HTMLButtonElement>('[data-key]')) {
      const key = btn.dataset.key!;
      btn.onpointerdown = e => { btn.setPointerCapture(e.pointerId); this.keys.add(key); };
      btn.onlostpointercapture = () => this.keys.delete(key);
    }
    this.panel.querySelector<HTMLButtonElement>('#god-camera-close')!.onclick = close;
    window.addEventListener('blur', this.clear);
    document.body.append(this.panel);
    this.panel.showModal();
    g.input.uiOpen = true;
  }

  private clear = () => this.keys.clear();

  private turn(yaw: number, pitch: number): void {
    this.view.rotation.y += yaw;
    this.view.rotation.x = MathUtils.clamp(this.view.rotation.x + pitch, -1.55, 1.55);
  }

  update(dt: number): void {
    const axis = (pos: string, neg: string) => Number(this.keys.has(pos)) - Number(this.keys.has(neg));
    this.turn(axis('ArrowLeft','ArrowRight') * dt, axis('ArrowUp','ArrowDown') * dt);
    this.delta.set(axis('KeyD','KeyA'), 0, axis('KeyS','KeyW')).applyQuaternion(this.view.quaternion);
    this.delta.y += axis('KeyE','KeyQ');
    const p = this.view.position;
    p.addScaledVector(this.delta.clampLength(0,1), dt * 30).sub(this.origin).clampLength(0,180).add(this.origin);
    const floor = this.g.collision.groundAt(p.x,p.z,p.y);
    p.y = Math.max(p.y, (floor.water ? floor.level : floor.y) + 0.4);
    this.g.camera.position.copy(p);
    this.g.camera.quaternion.copy(this.view.quaternion);
  }

  dispose(): void {
    window.removeEventListener('blur', this.clear);
    this.panel.close(); this.panel.remove();
    this.g.input.uiOpen = this.g.hud.dialogOpen;
    this.g.input.endFrame();
  }
}
