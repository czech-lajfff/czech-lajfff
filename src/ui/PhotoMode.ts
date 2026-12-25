import { Vector3, MathUtils, type PerspectiveCamera } from 'three';
import type { Game } from '../core/Game';
import type { WeatherType } from '../city/weatherModel';
import { GameTime } from '../core/GameTime';
import { solarPosition } from '../city/sun';
import { moonPosition } from '../city/moon';
import { t, onLanguageChange, type TKey } from '../i18n';
import { limitPhotoPosition } from './photoBounds';
import { savePhoto } from './photoAlbum';
import { PHOTO_POSES, type PhotoPose } from '../player/avatarPose';
import { photoPlan } from './photoTiles';
import { logical } from '../settings/bindings';
import { helpKeys } from './keyLabels';
import './photoMode.css';

const filters = ['none', 'grayscale(1)', 'sepia(1)'] as const;
const skies = ['clear', 'cloudy', 'rain', 'snow', 'fog', 'wind'] as const;

/** Samostatná kamera i hodiny: náhled nesmí změnit uloženou pozici, jízdenky ani předpověď. */
export class PhotoMode {
  private panel = document.createElement('div');
  private camera!: PerspectiveCamera;
  private clock = new GameTime();
  private sky: WeatherType | null = null;
  private filter = 0;
  private framed = false;
  private capture = false;
  private encoding = false;
  private pose: PhotoPose = 'original';
  private scale = 1;
  private firstPerson = false;
  private pointers = new Map<number, { x: number; y: number }>();
  private keys = new Set<string>();
  private origin = new Vector3();
  private candidate = new Vector3();
  private offset = new Vector3();
  private onClose: (() => void) | null = null;
  active = false;

  constructor(private g: Game) {
    this.panel.id = 'photo-mode';
    // Herní Input jinak na window potlačí nativní Tab a šipky na posuvnících.
    this.panel.onkeydown = e => {
      if (['Tab', 'Space', 'ArrowUp', 'ArrowDown'].includes(e.code)) e.stopPropagation();
    };
    this.panel.onpointerdown = e => {
      if (e.target !== this.panel || this.pointers.size >= 2) return;
      this.panel.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    };
    this.panel.onpointermove = e => {
      const prev = this.pointers.get(e.pointerId);
      if (!prev) return;
      const c = this.camera;
      if (this.pointers.size === 1) {
        c.rotation.y -= (e.clientX - prev.x) * .004;
        c.rotation.x = MathUtils.clamp(c.rotation.x - (e.clientY - prev.y) * .004, -1.55, 1.55);
      } else {
        const [a,b] = this.pointers.values(), other = a === prev ? b : a;
        const before = Math.hypot(prev.x - other.x, prev.y - other.y);
        const after = Math.hypot(e.clientX - other.x, e.clientY - other.y);
        if (before > 1 && after > 1) {
          const tan = Math.tan(MathUtils.degToRad(c.fov / 2)) * before / after;
          c.fov = MathUtils.clamp(2 * MathUtils.radToDeg(Math.atan(tan)), 25, 100);
          c.updateProjectionMatrix();
          this.panel.querySelector<HTMLInputElement>('#studio-fov')!.value = String(c.fov);
        }
      }
      prev.x = e.clientX; prev.y = e.clientY;
    };
    this.panel.onpointerup = this.panel.onpointercancel = this.panel.onlostpointercapture =
      e => { this.pointers.delete(e.pointerId); };
    window.addEventListener('keydown', e => {
      if (!this.active) return;
      const code = logical(this.g.input.bindings, e.code);
      if (code === 'KeyO' && !e.repeat) { this.close(); return; }
      this.keys.add(code);
    });
    window.addEventListener('keyup', e => this.keys.delete(logical(this.g.input.bindings, e.code)));
    window.addEventListener('blur', () => this.keys.clear());
    onLanguageChange.push(() => { if (this.active) this.controls(); });
  }

  open(onClose?: () => void): void {
    if (this.active) return;
    const g = this.g;
    this.active = true;
    this.onClose = onClose ?? null;
    g.input.uiOpen = true;
    g.input.unlock();
    g.input.endFrame();
    g.audio.stopEngine(); g.audio.stopSiren();
    this.camera = g.rig.photoCamera();
    this.clock.seconds = g.time.seconds;
    this.origin.copy(g.player.pos);
    this.offset.copy(this.camera.position).sub(this.origin).clampLength(0, 30);
    this.camera.position.copy(this.origin);
    this.camera.position.y += 1;
    this.sky = null; this.filter = 0; this.framed = false;
    this.pose = 'original'; this.scale = 1;
    this.firstPerson = g.player.avatar.firstPerson;
    g.player.avatar.firstPerson = false;
    document.body.classList.add('photo-active');
    document.body.append(this.panel);
    this.controls();
    this.panel.querySelector<HTMLElement>('summary')!.focus();
  }

  private controls(): void {
    const c = this.camera;
    const range = (id: string, key: TKey, min: number, max: number, val: number) =>
      `<label>${t(key)}<input id="studio-${id}" type="range" min="${min}" max="${max}" value="${val}"></label>`;
    this.panel.classList.toggle('framed', this.framed);
    this.panel.innerHTML = `<div class="studio-pad">${([
      ['KeyW','↑','studio.ahead'], ['KeyS','↓','studio.back'], ['KeyA','←','studio.left'], ['KeyD','→','studio.right'],
    ] as const).map(([code, icon, key]) => `<button data-code="${code}" aria-label="${t(key)}">${icon}</button>`).join('')}</div><button id="studio-panel" aria-expanded="true">${t('studio.panel')}</button><section class="photo-panel" role="dialog" aria-labelledby="studio-title">
      <h2 id="studio-title">${t('studio.title')}</h2><p>${t(matchMedia('(pointer: coarse)').matches ? 'studio.hint.touch' : 'studio.hint', helpKeys(this.g.input.bindings))}</p>
      <details><summary>${t('studio.move')}</summary>
      ${range('x','studio.side',-30,30,this.offset.x)}${range('z','studio.forward',-30,30,-this.offset.z)}${range('y','studio.height',-30,30,this.offset.y)}</details>
      ${range('fov','set.fov',25,100,c.fov)}${range('roll','studio.roll',-90,90,MathUtils.radToDeg(c.rotation.z))}
      ${range('time','studio.time',0,1439,this.clock.seconds/60)}<output>${this.clock.format()}</output>
      <label>${t('set.weather')}<select id="studio-weather"><option value="">${t('studio.weather')}</option>${skies.map(s => `<option value="${s}" ${this.sky === s ? 'selected' : ''}>${t(`weather.${s}`)}</option>`).join('')}</select></label>
      <label>${t('studio.filter')}<select id="studio-filter">${(['studio.original','studio.mono','studio.sepia'] as const).map((s,i) => `<option value="${i}" ${i === this.filter ? 'selected' : ''}>${t(s)}</option>`).join('')}</select></label>
      <label>${t('studio.frame')}<input id="studio-frame" type="checkbox" ${this.framed ? 'checked' : ''}></label>
      <label>${t('studio.pose')}<select id="studio-pose">${PHOTO_POSES.map(p => `<option value="${p}" ${p === this.pose ? 'selected' : ''}>${t(`studio.${p}`)}</option>`).join('')}</select></label>
      <div class="studio-poses" role="group" aria-label="${t('studio.pose')}">${PHOTO_POSES.map(p => `<button data-pose="${p}" aria-pressed="${p === this.pose}">${t(`studio.${p}`)}</button>`).join('')}</div>
      <label>${t('studio.resolution')}<select id="studio-scale">${[1,2,4].map(n => `<option value="${n}" ${n === this.scale ? 'selected' : ''}>${n}×</option>`).join('')}</select></label>
      <p role="status"></p><button id="studio-save">${t('studio.save')}</button><button id="studio-close">${t('set.close')}</button></section>`;
    const el = (k: string) => this.panel.querySelector<HTMLInputElement>('#studio-'+k)!;
    for (const axis of ['x','y','z'] as const) el(axis).oninput = () => { this.offset[axis] = +el(axis).value * (axis === 'z' ? -1 : 1); };
    el('fov').oninput = () => { c.fov = +el('fov').value; c.updateProjectionMatrix(); };
    el('roll').oninput = () => { c.rotation.z = MathUtils.degToRad(+el('roll').value); };
    el('time').oninput = () => { this.clock.seconds = +el('time').value * 60; this.panel.querySelector('output')!.value = this.clock.format(); };
    el('weather').onchange = () => { this.sky = el('weather').value as WeatherType || null; };
    el('filter').onchange = () => { this.filter = +el('filter').value; this.g.renderer.domElement.style.filter = filters[this.filter]; };
    el('frame').onchange = () => { this.framed = this.panel.classList.toggle('framed'); };
    for (const button of this.panel.querySelectorAll<HTMLButtonElement>('[data-code]')) {
      const code = button.dataset.code!;
      button.onpointerdown = e => { button.setPointerCapture(e.pointerId); this.keys.add(code); };
      button.onlostpointercapture = () => this.keys.delete(code);
    }
    el('panel').onclick = () => {
      const section = this.panel.querySelector('section')!;
      section.hidden = !section.hidden;
      el('panel').setAttribute('aria-expanded', String(!section.hidden));
    };
    const setPose = (pose: PhotoPose) => {
      this.pose = pose;
      el('pose').value = pose;
      this.g.player.avatar.setPhotoPose(pose);
      for (const b of this.panel.querySelectorAll<HTMLButtonElement>('[data-pose]'))
        b.setAttribute('aria-pressed', String(b.dataset.pose === pose));
    };
    el('pose').onchange = () => setPose(el('pose').value as PhotoPose);
    for (const b of this.panel.querySelectorAll<HTMLButtonElement>('[data-pose]'))
      b.onclick = () => setPose(b.dataset.pose as PhotoPose);
    el('scale').onchange = () => { this.scale = Number(el('scale').value); };
    el('save').disabled = this.encoding;
    el('save').onclick = () => { if (!this.encoding) this.capture = true; };
    el('close').onclick = () => this.close();
  }

  frame(dt: number): void {
    const g = this.g, c = this.camera;
    if (g.input.pressed('Escape') || g.input.pressed('KeyO')) { this.close(); return; }
    const step = (a: string,b: string) => (Number(this.keys.has(a))-Number(this.keys.has(b))) * dt * 12;
    const side = step('KeyD','KeyA'), back = step('KeyS','KeyW'), yaw = c.rotation.y;
    this.offset.x += side*Math.cos(yaw) + back*Math.sin(yaw);
    this.offset.z += back*Math.cos(yaw) - side*Math.sin(yaw);
    this.offset.y += step('KeyE','KeyQ');
    this.candidate.copy(this.offset).clampLength(0, 30).add(this.origin);
    const pos = this.candidate, ground = g.rig.collision.groundAt(pos.x, pos.z, pos.y);
    limitPhotoPosition(c.position, pos, this.origin, { ...ground, level: ground.level ?? 0 });
    this.offset.copy(c.position).sub(this.origin);
    if (c.aspect !== g.camera.aspect) { c.aspect = g.camera.aspect; c.updateProjectionMatrix(); }
    const d = g.city.calendar, h = this.clock.hours;
    g.sky.update(h/24, this.origin, c.position, solarPosition(d.year,d.month,d.day,h), moonPosition(d.year,d.month,d.day,h));
    g.updateGroundPrints(0, dt, c);
    const w = g.city.weather;
    w.withPhotoPreview(this.sky, () => {
      w.apply(g.sky,g.scene,c.position);
      g.applyViewLighting(c, h, 0);
      g.view.render(g.scene,c);
      if (this.capture) {
        this.capture = false;
        try { this.download(); } catch { this.setEncoding(false); this.report('studio.failed'); }
      }
    });
  }

  private download(): void {
    const source = this.g.renderer.domElement, canvas = document.createElement('canvas');
    const w = source.clientWidth, h = source.clientHeight, n = this.scale;
    const gl = this.g.renderer.getContext();
    const plan = photoPlan(w, h, n, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.getParameter(gl.MAX_RENDERBUFFER_SIZE));
    if (!plan) { this.report('studio.failed'); return; }
    canvas.width = plan.width; canvas.height = plan.height;
    const ctx = canvas.getContext('2d')!;
    ctx.filter = filters[this.filter];
    if (n === 1) ctx.drawImage(source, 0, 0, w, h);
    else {
      // Nezvětšujeme WebGL buffer. Každý výřez má vlastní projekci při stejné pozici a čase.
      const camera = this.camera.clone();
      try {
        for (const tile of plan.tiles()) {
          camera.setViewOffset(plan.width, plan.height, tile.x, tile.y, plan.tw, plan.th);
          this.g.view.render(this.g.scene, camera);
          ctx.drawImage(source, 0, 0, source.width * tile.w / plan.tw, source.height * tile.h / plan.th,
            tile.x, tile.y, tile.w, tile.h);
        }
      } finally { this.g.view.render(this.g.scene, this.camera); }
    }
    if (this.framed) { ctx.filter = 'none'; ctx.strokeStyle = 'white'; ctx.lineWidth = 16*n; ctx.strokeRect(0,0,canvas.width,canvas.height); }
    this.setEncoding(true);
    canvas.toBlob(blob => {
      this.setEncoding(false);
      if (!blob) { this.report('studio.failed'); return; }
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = 'Praha.png'; a.click();
      void savePhoto(canvas, blob).catch(() => this.report('studio.albumError'));
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    }, 'image/png');
  }

  private setEncoding(busy: boolean): void {
    this.encoding = busy;
    this.panel.querySelector<HTMLButtonElement>('#studio-save')!.disabled = busy;
  }

  private report(key: TKey): void {
    this.panel.querySelector('[role=status]')!.textContent = t(key);
  }

  close(): void {
    if (!this.active) return;
    const onClose = this.onClose;
    this.onClose = null;
    this.g.player.avatar.setPhotoPose('original');
    this.g.player.avatar.firstPerson = this.firstPerson;
    this.active = false; this.capture = false; this.pointers.clear(); this.keys.clear();
    this.panel.remove(); document.body.classList.remove('photo-active');
    this.g.renderer.domElement.style.filter = '';
    this.g.input.uiOpen = false;
    this.g.input.endFrame();
    this.g.time.update(0);
    onClose?.();
  }
}
