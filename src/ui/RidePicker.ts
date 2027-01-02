/** Výběr prostředku režimu Jízda: karty s náhledem modelu, roztříděné do skupin. */
import './ridePicker.css';
import * as THREE from 'three';
import type { Game } from '../core/Game';
import { onLanguageChange, t } from '../i18n';
import { RIDE_CHOICES, RIDE_GROUPS, type RideChoice } from '../modes/rideChoices';
import { Vehicle } from '../vehicles/Vehicles';
import { CarBatch } from '../vehicles/carBatch';
import { isServiceKind, type ServiceKind } from '../vehicles/beacons';
import { skateModel } from '../player/skateModel';
import { stuntScooterModel } from '../player/stuntScooterModel';

const W = 192, H = 120;

export class RidePicker {
  private panel = document.createElement('dialog');
  private images = new Map<string, string>();
  private resume = false;
  private locked = false;

  constructor(private g: Game, private pick: (choice: RideChoice) => void) {
    this.panel.id = 'ride-picker';
    this.panel.setAttribute('aria-labelledby', 'ride-picker-title');
    this.panel.addEventListener('keydown', event => {
      if (event.key !== 'Escape') return;
      // Esc nesmí zároveň otevřít herní pauzu. Zavírá se tady: ovladač posílá jen keydown, ten `cancel` nevyvolá.
      event.stopPropagation();
      event.preventDefault();
      if (this.resume && !this.locked) this.close();
    });
    this.panel.addEventListener('cancel', event => {
      event.preventDefault();
      if (this.resume && !this.locked) this.close();
    });
    document.body.append(this.panel);
    onLanguageChange.push(() => { if (this.panel.open) this.render(); });
  }

  /** `resume`: během jízdy jde nabídku zavřít a pokračovat v dosavadním prostředku. */
  open(resume = false): void {
    this.resume = resume;
    this.render();
    this.g.input.uiOpen = true;
    this.g.input.unlock();
    if (!this.panel.open) this.panel.showModal();
    // označená je první karta, ne „Hlavní nabídka“
    this.panel.querySelector<HTMLButtonElement>('button[data-ride]')?.focus();
  }

  get isOpen(): boolean { return this.panel.open; }

  /** Po dobu rozpracované výměny nejde výběr opustit ani změnit; jinak by doběhla pod nabídkou nebo za jízdy. */
  lock(locked: boolean): void {
    this.locked = locked;
    this.panel.setAttribute('aria-busy', String(locked));
    for (const button of this.panel.querySelectorAll('button')) button.disabled = locked;
  }

  close(): void {
    this.panel.close();
    this.g.input.uiOpen = false;
  }

  message(text: string): void {
    const status = this.panel.querySelector('output');
    if (status) status.textContent = text;
  }

  private render(): void {
    this.panel.innerHTML = `<header><h2 id="ride-picker-title">${t('ride.title')}</h2>${
      this.resume ? `<button type="button" data-action="resume">${t('ride.resume')}</button>` : ''
    }<button type="button" data-action="menu">${t('ride.menu')}</button></header><nav aria-label="${t('ride.groups')}">${
      RIDE_GROUPS.map(group => `<button type="button" data-group="${group}">${t(`ride.group.${group}` as const)}</button>`).join('')
    }</nav><output role="status"></output><div class="ride-scroll">${
      RIDE_GROUPS.map(group => `<section data-section="${group}"><h3>${t(`ride.group.${group}` as const)}</h3><ul></ul></section>`).join('')
    }</div>`;
    const resume = this.panel.querySelector<HTMLButtonElement>('[data-action="resume"]');
    if (resume) resume.onclick = () => this.close();
    this.panel.querySelector<HTMLButtonElement>('[data-action="menu"]')!.onclick =
      () => { this.close(); this.g.returnToTitle(); };
    for (const link of this.panel.querySelectorAll<HTMLButtonElement>('[data-group]')) link.onclick = () =>
      this.panel.querySelector(`[data-section="${link.dataset.group}"]`)!.scrollIntoView({ block: 'start' });
    for (const choice of RIDE_CHOICES) {
      const item = document.createElement('li'), button = document.createElement('button');
      button.type = 'button';
      button.dataset.ride = choice.id;
      button.innerHTML = `<img alt="" width="${W}" height="${H}"><strong>${t(choice.name)}</strong>${
        choice.controls === 'plane' ? `<span>${t('ride.fromAirport')}</span>` : ''}`;
      button.querySelector('img')!.src = this.preview(choice);
      button.onclick = () => this.pick(choice);
      item.append(button);
      this.panel.querySelector(`[data-section="${choice.group}"] ul`)!.append(item);
    }
    if (this.locked) this.lock(true);
  }

  /** Jeden snímek modelu přes vykreslovač hry; výsledek se drží jako obrázek, model se hned uvolní. */
  private preview(choice: RideChoice): string {
    const cached = this.images.get(choice.id);
    if (cached) return cached;
    let root: THREE.Object3D, dispose: () => void;
    if (choice.board === 'skateboard') {
      const mesh = skateModel();
      root = mesh;
      dispose = () => { mesh.geometry.dispose(); (mesh.material as THREE.Material).dispose(); };
    } else if (choice.board === 'scooter') {
      const model = stuntScooterModel();
      root = model.root;
      dispose = () => model.root.traverse(o => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); } });
    } else if (isServiceKind(choice.vehicle ?? null)) {
      const body = choice.vehicle as ServiceKind;
      // služební vozy kreslí jen sdílená dávka: pro náhled vlastní dávka o jednom voze
      const batch = new CarBatch('ride-preview', 1, false, [], [body]);
      batch.begin();
      batch.add(body, 0, new THREE.Matrix4(), new THREE.Color(body === 'fire' ? '#c73d32' : '#ffffff'));
      batch.end();
      root = new THREE.Group().add(batch.mesh, batch.glassMesh);
      dispose = () => batch.dispose();
    } else {
      const vehicle = new Vehicle(choice.vehicle!, 0, 0, 0, choice.paint ?? '#55758b', false, choice.body);
      // auta mimo hru kreslí jen dávka; pro náhled ukaž podrobné díly
      vehicle.setDetailed(true);
      root = vehicle.model.root;
      dispose = () => vehicle.dispose();
    }
    const scene = new THREE.Scene();
    scene.add(root, new THREE.HemisphereLight('#ffffff', '#55606a', 2.2));
    const sun = new THREE.DirectionalLight('#ffffff', 1.6);
    sun.position.set(3, 5, 2);
    scene.add(sun);
    const box = new THREE.Box3().setFromObject(root), size = box.getSize(new THREE.Vector3()), center = box.getCenter(new THREE.Vector3());
    const radius = Math.max(size.length() / 2, 0.3);
    const camera = new THREE.PerspectiveCamera(30, W / H, radius / 10, radius * 20);
    camera.position.set(1, 0.55, 0.8).normalize().multiplyScalar(radius * 3.1).add(center);
    camera.lookAt(center);

    const { renderer } = this.g;
    const target = new THREE.WebGLRenderTarget(W, H, { colorSpace: THREE.SRGBColorSpace });
    const previous = renderer.getRenderTarget(), clear = renderer.getClearColor(new THREE.Color()), alpha = renderer.getClearAlpha();
    const pixels = new Uint8Array(W * H * 4);
    renderer.setRenderTarget(target);
    renderer.setClearColor('#000000', 0);
    renderer.clear();
    renderer.render(scene, camera);
    renderer.readRenderTargetPixels(target, 0, 0, W, H, pixels);
    renderer.setRenderTarget(previous);
    renderer.setClearColor(clear, alpha);
    target.dispose();
    dispose();

    const canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = H;
    const image = new ImageData(W, H);
    for (let y = 0; y < H; y++) image.data.set(pixels.subarray((H - 1 - y) * W * 4, (H - y) * W * 4), y * W * 4);
    canvas.getContext('2d')!.putImageData(image, 0, 0);
    const url = canvas.toDataURL();
    this.images.set(choice.id, url);
    return url;
  }
}
