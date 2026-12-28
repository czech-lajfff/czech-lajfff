// Náhled v editoru postavy: skutečná postava hráče (v Ultra podrobná) ve vlastním malém rendereru. Hlavní smyčka v úvodní
// obrazovce ještě neběží a v pauze kreslí stojící svět, proto samostatné plátno. Zavřený editor nekreslí a paměť grafické karty
// vrátí: kontext se pustí a při dalším otevření obnoví. Renderer zůstává jeden, sdílené geometrie postav by jinak držely každý starý.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Avatar } from '../player/Avatar';
import { avatarOpts } from '../player/Player';
import type { UniformRanks } from '../player/careerUniforms';
import type { PlayerLook } from '../player/playerLook';
import { lightPlayer, releaseLightPlayer, ultraPeople } from '../people/ultra/ultraFlag';
import { lampUniforms } from '../world/lampLight';
import { trackDisposeListeners } from '../render/disposeListeners';
import { LOOK_SHOTS, shotDistance, shotSide, turnTo, ZOOM, type LookFocus } from './lookView';

/** má náhled podrobnou postavu? */
const detailed = () => ultraPeople() || lightPlayer();

/** jak dlouho čekat na podrobnou postavu, než se ukáže jednoduchá (ms) */
const PATIENCE = 12_000;

export class LookPreview {
  /** postava s posledním vzhledem, od prvního `start`; na scénu přijde, až je připravená */
  avatar!: Avatar;
  private shown: Avatar | null = null;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(24, 0.75, 0.05, 30);
  private readonly key = new THREE.DirectionalLight(0xfff1df, 2.3);
  private room: THREE.WebGLRenderTarget | null = null;
  private raf = 0;
  private last = 0;
  private lost = false;
  /** co si renderer pověsil na sdílené geometrie postav; se ztraceným kontextem se to zahodí */
  private readonly listeners = trackDisposeListeners();
  private preparing: Avatar | null = null;
  private orderedAt = 0;
  private aim: LookFocus = 'body';
  private yaw = LOOK_SHOTS.body.yaw;
  private yawTo = this.yaw;
  private zoom = 1;
  private lift = 0;
  /** skutečný záběr, plynule dojíždí za cílovým: střed a vzdálenost (m) */
  private readonly view = { at: 0, dist: 0, side: 0 };
  private readonly pointers = new Map<number, { x: number; y: number }>();

  /** `busy` = na novou podobu se čeká */
  constructor(readonly canvas: HTMLCanvasElement, private readonly busy: (on: boolean) => void) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.setClearColor(0x000000, 0);
    this.key.position.set(1.6, 3.4, 2.6);
    this.key.castShadow = true;
    this.key.shadow.mapSize.set(2048, 2048);
    this.key.shadow.bias = -0.0004;
    this.key.shadow.normalBias = 0.01;
    Object.assign(this.key.shadow.camera, { left: -1.3, right: 1.3, top: 1.5, bottom: -1.5, near: 0.5, far: 8 });
    this.key.target.position.set(0, 0.95, 0);
    // bodová světla bez útlumu: směrové světlo smí být jen jedno (kaskády stínů v core/cityLighting.ts)
    const fill = new THREE.PointLight(0xcfe0ff, 0.45, 0, 0), rim = new THREE.PointLight(0xdfeaff, 1.5, 0, 0);
    fill.position.set(-3, 1.7, 2.4); rim.position.set(-1.8, 2.8, -3);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(1.4, 40).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: 0.4 }));
    floor.receiveShadow = true;
    this.scene.add(new THREE.HemisphereLight(0xdfe9f6, 0x5a5048, 1.05), this.key, this.key.target, fill, rim, floor);
    canvas.addEventListener('webglcontextlost', () => { this.lost = true; this.room = null; this.listeners.release(); if (this.raf) setTimeout(() => this.restore()); });
    canvas.addEventListener('webglcontextrestored', () => {
      this.lost = false;
      // editor se zavřel dřív, než se kontext stihl obnovit
      if (!this.raf) this.renderer.forceContextLoss();
    });
    canvas.addEventListener('pointerdown', (e) => { this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY }); canvas.setPointerCapture(e.pointerId); });
    canvas.addEventListener('pointermove', (e) => this.drag(e));
    for (const end of ['pointerup', 'pointercancel'] as const) canvas.addEventListener(end, (e) => this.pointers.delete(e.pointerId));
    canvas.addEventListener('wheel', (e) => { e.preventDefault(); this.zoomBy(Math.exp(Math.sign(e.deltaY) * 0.12)); }, { passive: false });
  }

  /** začne kreslit; po zavření sestaví postavu znovu */
  start(look: PlayerLook, ranks: UniformRanks): void {
    if (this.raf) return;
    releaseLightPlayer();
    this.dress(look, ranks);
    this.view.dist = 0;
    this.yaw = this.yawTo;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
    // až po `raf`: podle něj `restore` pozná otevřený editor
    this.restore();
  }

  /** nový vzhled: podrobná postava se připraví stranou, dosavadní zatím zůstává v záběru */
  update(look: PlayerLook, ranks: UniformRanks): void { if (this.raf) this.dress(look, ranks); }

  private dress(look: PlayerLook, ranks: UniformRanks): void {
    this.discard();
    if (!detailed() && this.shown) { this.avatar = this.shown; this.avatar.setLook(avatarOpts(look, ranks)); return; }
    this.avatar = new Avatar(avatarOpts(look, ranks), { swap: 'now' });
    this.orderedAt = performance.now();
  }

  /** Zahodí podobu, která se ještě neukázala. Rozpracovanou uvolní až `present`: three.js mezitím čeká na její shadery. */
  private discard(): void { if (this.avatar !== this.shown && this.avatar !== this.preparing) this.avatar?.dispose(); }

  /** záběr na upravovanou část; opakovaná volba téže části nechá natočení a přiblížení hráči */
  focus(on: LookFocus): void {
    if (on === this.aim) return;
    this.aim = on;
    this.zoom = 1;
    this.lift = 0;
    this.yawTo = turnTo(this.yaw, LOOK_SHOTS[on].yaw);
  }
  turnBy(rad: number): void { this.yawTo += rad; }
  zoomBy(k: number): void { this.zoom = Math.min(ZOOM.max, Math.max(ZOOM.min, this.zoom * k)); }

  private drag(e: PointerEvent): void {
    const from = this.pointers.get(e.pointerId);
    if (!from) return;
    const other = [...this.pointers].find(([id]) => id !== e.pointerId)?.[1];
    if (other) {
      const gap = (p: { x: number; y: number }) => Math.max(20, Math.hypot(p.x - other.x, p.y - other.y));
      this.zoomBy(gap(from) / gap({ x: e.clientX, y: e.clientY }));
    } else {
      this.yaw = this.yawTo += (e.clientX - from.x) * 0.01;
      // svisle se jde podívat výš a níž, jen kam až postava sahá
      const step = (e.clientY - from.y) / Math.max(1, this.canvas.clientHeight) * this.view.dist * 0.42;
      this.lift = Math.min(1, Math.max(-1, this.lift + step));
    }
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  }

  private get still(): boolean { return document.body.classList.contains('calm-motion') || matchMedia('(prefers-reduced-motion: reduce)').matches; }

  /** kontext uvolněný při zavření; dokud jeho ztráta ještě neproběhla, obnoví ho až její událost */
  private restore(): void { if (this.lost && this.raf) this.renderer.forceContextRestore(); }

  /** nová postava jde na scénu i se zkompilovanými shadery */
  private present(now: number): void {
    const next = this.avatar;
    if (next === this.shown || this.preparing === next) return;
    const waiting = detailed() && !next.detailed && !next.plain && now - this.orderedAt < PATIENCE;
    this.busy(waiting && now - this.orderedAt > 250);
    if (waiting) return;
    this.preparing = next;
    const show = () => {
      if (this.preparing === next) this.preparing = null;
      if (next !== this.avatar || !this.raf) { next.dispose(); return; }
      this.shown?.dispose();
      this.shown = next;
      this.scene.add(next.root);
      this.busy(false);
    };
    this.listeners.run(() => this.renderer.compileAsync(next.root, this.camera, this.scene)).then(show, show);
  }

  private readonly frame = (now: number): void => {
    this.raf = requestAnimationFrame(this.frame);
    const dt = Math.min(0.05, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (!w || !h || this.lost || this.renderer.getContext().isContextLost()) return;
    const size = this.renderer.getSize(new THREE.Vector2());
    if (size.x !== w || size.y !== h) { this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); }
    // odlesky jen v Ultra, stejně jako ve městě
    if (ultraPeople() && !this.room) {
      const pmrem = new THREE.PMREMGenerator(this.renderer), room = new RoomEnvironment();
      this.room = this.listeners.run(() => pmrem.fromScene(room, 0.04));
      room.dispose(); pmrem.dispose();
      this.scene.environmentIntensity = 0.45;
    }
    this.scene.environment = ultraPeople() ? this.room!.texture : null;
    this.present(now);
    const a = this.shown;
    if (!a) return;
    const shot = LOOK_SHOTS[this.aim], H = a.height, ease = this.still || !this.view.dist ? 1 : 1 - Math.exp(-7 * dt);
    const dist = shotDistance(shot, H, THREE.MathUtils.degToRad(this.camera.fov), this.camera.aspect, this.zoom);
    const at = Math.min(H, Math.max(0.05, shot.at * H + this.lift));
    this.lift = at - shot.at * H;
    this.view.at += (at - this.view.at) * ease;
    this.view.dist += (dist - this.view.dist) * ease;
    this.yaw += (this.yawTo - this.yaw) * ease;
    this.view.side += (shotSide(shot, H, this.yaw) - this.view.side) * ease;
    a.root.rotation.y = this.yaw;
    a.animate(dt, 0);
    this.camera.position.set(this.view.side, this.view.at + this.view.dist * 0.04, this.view.dist);
    this.camera.lookAt(this.view.side, this.view.at, 0);
    // pouliční lampy a výlohy patří do města, náhled má vlastní světlo
    const lamps = lampUniforms.uLampK.value, city = lamps.clone();
    lamps.set(0, 0, 0);
    this.listeners.run(() => this.renderer.render(this.scene, this.camera));
    lamps.copy(city);
  };

  /** Přestane kreslit a uvolní postavy i paměť grafické karty. Volá se po odebrání plátna ze stránky. */
  stop(): void {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.pointers.clear();
    this.discard();
    this.shown?.dispose();
    this.shown = null;
    this.scene.environment = null;
    this.room?.dispose();
    this.room = null;
    if (!this.lost) this.renderer.forceContextLoss();
    this.listeners.release();
  }
}
