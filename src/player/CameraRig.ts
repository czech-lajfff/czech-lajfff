import { underDeck } from './underDeck';
import './alcohol.css';
import { impairment } from './alcohol';
import type { Bore } from '../roads/tunnels';
import * as THREE from 'three';
import type { Input } from '../core/Input';
import type { Collision } from '../world/Collision';
import { clamp, damp, angleDiff } from '../core/util';
import { cameraArmLimit, cameraBoxClearFraction, cameraBoxHitDistance, type CameraBasis, type CameraBox, type CameraPoint } from './cameraObstruction';
import { followHeight, followLinear, freeArm, overheadDrop, shoulderWish, SIDE_REACH, stepArm, stepFloorLift, stepRoom, type ArmForecast } from './cameraMotion';
import { BOARD_TIME, boardBlend, followStrength, FOLLOW_TURN, restDrive, REVERSE_PITCH, stepDrive, stepTurn } from './driveCamera';
import { fallSpeed, hit, impactStrength, land, restShake, shakePose, stepShake } from './cameraShake';
import { SHOT_REST, SHOT_TIME, clearestView, shotPoint, shotViews, SKIP_GRACE, type ShotKind, type ShotSubject, type ShotView } from './cameraShots';

const CAMERA_MIN_ARM = 0.85;
/** zády těsně u zdi: kamera jde až ke zdi, zvedne se nad hlavu a místo na postavu se podívá před ni */
const WALL_ARM = 0.1, OVER_HEAD = 0.75, OVER_AHEAD = 3;
/** O kolik víc se nahlíží shora, když by zeď přitlačila objektiv k vlastnímu dlouhému vozu. */
const OWN_LIFTS = [0.5, 0.75, 1] as const, OWN_CLEAR = 3, OWN_GAIN = 2, MAX_OWN_PITCH = 1.3;
/** do jaké délky ramene se kontrolují rohy blízké roviny a s jakou rezervou před zdí (m) */
const CORNER_ARM = 2.5, CORNER_ROOM = 0.04;
/** odsazení přes rameno nejvýš tento podíl poloviny šířky záběru u postavy, jinak na výšku u zdi vyjede z obrazu */
const SHOULDER_SHARE = 0.5;
/** na výšku nemá hlava klesnout pod tuhle výšku obrazu (−1 dole, 0 střed), jinak ji zakryjí dotyková tlačítka */
const HEAD_ON_SCREEN = -0.45, LENS_MAX = 0.25;
/** Přitažená kamera se od HEAD_FAR k HEAD_NEAR (m od osy postavy) zvedne HEAD_LIFT nad oči, aby neskončila v hlavě. */
const HEAD_FAR = 0.8, HEAD_NEAR = 0.45, HEAD_LIFT = 0.65;
const NEAR_CORNERS = [[0, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]] as const;
/** rychlost dotahování cíle (1/s) vodorovně a svisle; svisle nejvýš o `HEIGHT_LAG` metrů */
const FOLLOW_RATE = 18, HEIGHT_RATE = 6, HEIGHT_LAG = 0.55;
/** jak vysoko nad ohniskem má být při pohledu přes postavu volno (m) */
const HEADROOM = 1.1;
/** štít visí až 0,56 m pod zdí nad podloubím (`SIGN_FACE`) a kolizi nemá; tolik volna má zůstat i nad kamerou (m) */
const SIGN_ROOM = 0.6;
/** o kolik sekund chůze dřív se kamera skloní */
const DROP_LEAD = 0.7;
/** poloviční šířka překážky, kterou má kamera jen minout (sloupek lampy, značka), ne se před ni přitáhnout */
const THIN = 0.3;
/** kdy dopředu se hledá roh nebo zeď (s) */
const FORECAST = [0.12, 0.3, 0.55, 0.9];
/** jak dlouho po nástupu se rameno kamery vrací za vůz rychleji (s) */
const BOARD_RETURN = 2;
/** větší posun za snímek je přemístění */
const TELEPORT = 12;

/** Co kamera potřebuje od kolizí města i interiéru; bez přetypování, aby chybějící metodu našel už překlad. */
export interface CameraCollision extends Pick<Collision, 'rayDistance3d'> {
  cameraClearFraction?: Collision['cameraClearFraction'];
  groundAt(x: number, z: number, yHint?: number): { y: number; water: boolean; bridge?: boolean; level?: number };
  waterNear?: Collision['waterNear'];
  soffitAt?: Collision['soffitAt'];
  tramView?: Collision['tramView'];
}

/** Kamera drží nad hladinou tolik (m); náraz ani dopad ji nesníží pod druhou mez. */
const OVER_WATER = 0.35, OVER_WATER_MIN = 0.3;
/** Nejmenší odstup, při kterém má smysl zkracovat rameno pod mostem (m). */
const DUCK_MIN_ARM = 0.01;

/** Kamera z třetí osoby s orbitou myší, kolizí se stěnami a režimy pro vozidla. */
export class CameraRig {
  activeBore?: () => Bore | undefined;
  yaw = Math.PI; // dívá se na sever (-z)
  pitch = 0.25;
  distance = 6;
  targetDistance = 6;
  height = 1.7;
  /** automatické srovnání za vozidlem */
  follow = false;
  followYaw = 0;
  /** sklon, na který se pohled bez pohybu myši srovná */
  followPitch = 0.22;
  firstPerson = false;
  /** plynulý přechod jen u nouzového pohledu dlouhého vozu; běžná klávesa V kameru nepřesouvá */
  softEyes = false;
  private photo = false;
  private pitchBefore: number | null = null;
  /** sedadlo vozidla v lokálních souřadnicích modelu; pohled na nohou používá výšku `height` */
  firstPersonSeat = false;
  readonly firstPersonOffset = new THREE.Vector3();
  firstPersonHeading = 0;
  /** Třírozměrná kontrola paprsku přes skutečné fasády a plochy střech při Pérákově ukázce. */
  avoidBuildingClip = false;
  heroAirborne = false;
  heroGliding = false;
  heroAnticipating = false;
  readonly heroVelocity = new THREE.Vector3();
  private heroDistance = 6;
  private heroLift = 0.6;
  private heroOrbit = 0;
  private heroSearchIndex = 0;
  private heroTrapped = false;
  private heroVisualFraction = 1;
  private heroVisualTick = false;
  private heroVisualAirborne = false;
  private readonly heroVisualFocus = new THREE.Vector3(Infinity, Infinity, Infinity);
  private heroBoxes: readonly CameraBox[] = [];
  private heroBoxesX = Infinity;
  private heroBoxesZ = Infinity;
  private heroBoxesAt = -Infinity;
  private heroBoxesRadius = 0;
  private readonly heroVisualOrigin = new THREE.Vector3();
  private readonly heroVisualPoint = new THREE.Vector3();
  /** násobek citlivosti myši / dotyku a inverze osy Y (z nastavení) */
  sensitivity = 1;
  invertY = false;
  private motion = matchMedia('(prefers-reduced-motion: reduce)');
  private blurred = false;
  private viewYaw = this.yaw;
  private viewPitch = this.pitch;
  private idle = 0;
  private arm = freeArm(6);
  private floorLift = 0;
  /** o kolik most nad vodou snížil bod pohledu, kameru a zkrátil rameno */
  private duck = { eye: 0, camera: 0, reach: 0 };
  private shoulder = 0;
  private readonly room = { right: SIDE_REACH, left: SIDE_REACH };
  private drop = 0;
  private dropWish = 0;
  /** první snímek po `snap()` je hned v ustálené poloze: `snap()` a `update(0)` dají přesné místo, kde kamera zůstane */
  private settle = true;
  /** posun středu záběru ve výškách obrazu (`stepLens`) */
  private lens = 0;
  private ahead: ArmForecast[] = [];
  private aheadOld = false;
  /** Game: pěšky se kamera dívá přes rameno; v ostatních režimech míří na střed. */
  motionMode: 'foot' | 'vehicle' | 'other' = 'foot';
  /** Game: hráč řídí vozidlo, jehož příď udává `followYaw`; odstup, zorný úhel a předstih se řídí jízdou */
  driving = false;
  /** Game: omezený pohyb z nastavení nebo ze systému */
  reducedMotion = false;
  /** nastavení „Kamera při chůzi: Uprostřed“ */
  centered = false;
  private drive = restDrive();
  private shake = restShake();
  /** Krátké záběry; automatický prohlížeč je má vypnuté, aby testy viděly běžnou kameru (`?shots=1` je zapne). */
  shots = typeof navigator === 'undefined' || !navigator.webdriver || new URLSearchParams(location.search).get('shots') === '1';
  /** volba hráče v nastavení */
  shotsAllowed = true;
  private shot: { kind: ShotKind; view: ShotView; time: number } | null = null;
  private clock = 0;
  private readonly shotAt = new Map<ShotKind, number>();
  private turnRate = 0;
  private lastFollowYaw = 0;
  /** přechod mezi chůzí a vozidlem: posun proti nové poloze, který během `BOARD_TIME` zmizí */
  private boardTime = BOARD_TIME;
  private lastFirstPerson = false;
  private viewBlend = 1;
  private readonly viewFrom = new THREE.Vector3();
  private readonly lastCam = new THREE.Vector3();
  private lastCamReady = false;
  private readonly boardOffset = new THREE.Vector3();
  private boardYaw = 0;
  private boardHeight = 0;
  private boardDistance = 0;
  private lastMode: 'foot' | 'vehicle' | 'other' = 'foot';
  private lastHeight = this.height;
  private readonly lastTarget = new THREE.Vector3();
  private lastYaw = this.yaw;
  private yawRate = 0;
  private readonly targetSpeed = new THREE.Vector3();
  /** Vozidla, která nejsou součástí 2.5D světa (provoz, MHD, volná vozidla). */
  cameraObstacles?: (x: number, z: number, radius: number) => readonly CameraBox[];
  /** Výška skutečných vln nad klidnou hladinou (peřeje v Troji); řeka jinde je rovná a vlny má jen ve stínování. */
  waves?: (x: number, z: number) => number;
  /** hladina pod kamerou v tomto snímku */
  private surface = -Infinity;
  /** Volitelná kontrola skutečně vykreslované geometrie pro hrdinskou ukázku. */
  cameraVisualFraction?: (from: THREE.Vector3, to: THREE.Vector3) => number;
  private remoteView: { x: number; y: number; z: number; yaw: number; pitch: number } | null = null;
  readonly target = new THREE.Vector3();
  private smoothTarget = new THREE.Vector3();
  private readonly view = new THREE.Vector3();

  constructor(readonly camera: THREE.PerspectiveCamera, private input: Input, public collision: CameraCollision) {}

  /** O kolik stupňů jízda rozšiřuje zorný úhel; Game ho přičte k nastavení. */
  get fovBoost(): number { return this.drive.fov; }

  /** Délka vozu MHD, kterým se jede (0 = žádný). Vlastní vůz není překážka, rameno u zdi by v něm skončilo. */
  ownLength = 0;
  private ownLift = 0;

  setMode(dist: number, height: number, follow: boolean): void {
    this.ownLength = 0;
    this.targetDistance = dist;
    this.height = height;
    this.follow = follow;
  }

  /** Temporarily render the main scene from a fictional fixed city-camera position without moving the player rig. */
  setRemoteView(view: { x: number; y: number; z: number; yaw: number; pitch: number }): void {
    this.remoteView = { ...view };
  }

  rotateRemoteView(yaw: number, pitch: number): void {
    if (this.remoteView) { this.remoteView.yaw = yaw; this.remoteView.pitch = pitch; }
  }

  clearRemoteView(): void { this.remoteView = null; }

  snap(): void {
    // přemístění záběr ukončí, jinak by kamera zůstala na starém místě
    this.shot = null;
    this.ownLift = 0;
    this.smoothTarget.copy(this.target);
    this.lastTarget.copy(this.target);
    this.targetSpeed.set(0, 0, 0);
    this.yawRate = 0;
    this.lastYaw = this.yaw;
    this.drive = restDrive();
    this.shake = restShake();
    this.turnRate = 0;
    this.lastFollowYaw = this.followYaw;
    this.boardTime = BOARD_TIME;
    this.lastMode = this.motionMode;
    this.lastHeight = this.height;
    // Teleports and fixed camera cuts must not inherit a short arm from the place we just left.
    this.arm = freeArm(this.distance);
    this.squeeze = 1;
    this.floorLift = 0;
    this.drop = this.dropWish = 0;
    this.room.right = this.room.left = SIDE_REACH;
    this.settle = true;
    this.heroBoxesAt = -Infinity;
    this.heroVisualFocus.set(Infinity, Infinity, Infinity);
    this.viewBlend = 1;
    this.lastCamReady = false;
    this.lastFirstPerson = this.firstPerson;
  }

  /** Ukončí jen nouzový přechod z kabiny. Plynulý nástup a výstup z vozu zůstane. */
  endViewBlend(): void {
    this.viewBlend = 1;
    this.lastFirstPerson = this.firstPerson;
    this.softEyes = false;
  }

  /** Náraz vozidla nebo postavy rychlostí `speed` (m/s). */
  impact(speed: number): void { this.shake = hit(this.shake, impactStrength(speed)); }

  /** Dopad na zem z výšky `height` (m). */
  landed(height: number): void { this.shake = land(this.shake, fallSpeed(height)); }

  get shotActive(): boolean { return this.shot !== null; }

  /** Kamera je právě v očích postavy; během krátkého záběru stojí venku, i když je první osoba zapnutá. */
  get fromEyes(): boolean { return this.eyes && !this.shot; }

  /** Pohled z očí: zapnutý hráčem, nebo jen na dobu focení. */
  private get eyes(): boolean { return this.firstPerson || this.photo; }

  /** Game: hráč pěšky fotí. `firstPerson` zůstává, takže se po zavření vrátí pohled, který měl hráč předtím. */
  get photoEyes(): boolean { return this.photo; }
  set photoEyes(on: boolean) {
    if (on === this.photo) return;
    this.photo = on;
    if (this.firstPerson) return;
    if (on) {
      // zezadu se kamera dívá na postavu shora, z očí by stejný sklon mířil do země
      this.pitchBefore = this.pitch;
      this.pitch = Math.min(this.pitch, 0);
    } else this.snap();
  }

  /** Hráč foťák zavřel sám: vrátí i sklon. Při nástupu nebo změně scény ho nastavuje ten, kdo kameru převzal. */
  endPhoto(): void {
    if (this.photo && this.pitchBefore !== null) this.pitch = this.pitchBefore;
    this.pitchBefore = null;
    this.photoEyes = false;
  }

  /** Krátký záběr na vůz nebo postavu. Bez volného místa, při omezeném pohybu nebo brzy po stejném záběru se nespustí. */
  playShot(kind: ShotKind, subject: ShotSubject): boolean {
    if (!this.shots || !this.shotsAllowed || this.shot || this.reducedMotion || this.motion.matches || this.remoteView || this.photo || this.input.uiOpen || this.avoidBuildingClip || this.activeBore?.()) return false;
    const last = this.shotAt.get(kind);
    if (last !== undefined && this.clock - last < SHOT_REST[kind]) return false;
    const boxes = this.cameraObstacles?.(subject.x, subject.z, subject.half + 12) ?? [];
    const possible = shotViews(kind, subject).filter(({ from, to, look }) => [from, to].every(p => {
      const ground = this.collision.groundAt(p.x, p.z, p.y);
      return !ground.water && p.y - ground.y > 0.8 && p.y - ground.y < 3
        && this.collision.rayDistance3d(look.x, look.y, look.z, p.x, p.y, p.z) === null
        && boxes.every(box => cameraBoxHitDistance(p, p, box, 0.5) === null
          // cizí vůz nesmí stát mezi kamerou a tím, co ukazuje; vlastní vůz pohled obsahuje
          && (cameraBoxHitDistance(look, look, box) !== null || cameraBoxHitDistance(p, look, box) === null));
    }));
    const view = clearestView(possible, (from, point) => this.collision.rayDistance3d(from.x, from.y, from.z, point.x, point.y, point.z) !== null
      // vůz, u kterého bod stojí (vlastní tramvaj), pohled nezakrývá
      || boxes.some(box => cameraBoxHitDistance(from, point, box) !== null && cameraBoxHitDistance(point, point, box) === null));
    if (!view) return false;
    this.shot = { kind, view, time: 0 };
    this.shotAt.set(kind, this.clock);
    return true;
  }

  private stepShot(dt: number): boolean {
    const shot = this.shot;
    if (!shot) return false;
    shot.time += dt;
    const skip = shot.time > SKIP_GRACE && this.input.active;
    if (skip || shot.time >= SHOT_TIME[shot.kind] || this.reducedMotion || this.remoteView || this.photo || this.input.uiOpen) { this.shot = null; return false; }
    const p = shotPoint(shot.view, shot.time, SHOT_TIME[shot.kind]), { look } = shot.view;
    this.camera.position.set(p.x, p.y, p.z);
    this.camera.lookAt(look.x, look.y, look.z);
    return true;
  }

  update(dt: number, level = 0): void {
    this.clock += dt;
    const settled = this.settle;
    this.place(dt, level);
    if (this.stepShot(dt)) { this.clearLens(); return; }
    this.stepLens(dt, settled);
    // vzdálený pohled bezpečnostní kamery s hráčem neotřásá
    if (this.reducedMotion || this.remoteView) { this.shake = restShake(); return; }
    this.shake = stepShake(this.shake, dt);
    const { yaw, pitch, roll, dip } = shakePose(this.shake);
    if (dip) this.camera.position.y = Math.max(this.camera.position.y - (this.eyes ? dip * 0.6 : dip), Math.min(this.camera.position.y, this.surface + OVER_WATER_MIN));
    // jen natočení: poloha se nárazem nezmění, takže kamera neprojde zdí
    if (yaw || pitch || roll) { this.camera.rotateY(yaw); this.camera.rotateX(pitch); this.camera.rotateZ(roll); }
  }

  /** Posune střed záběru (ne sklon) tak, aby na výšku zůstala hlava nad tlačítky: hlavně u zdi, kde je kamera těsně nad ní. */
  /** jiný pohled než za postavou: posun hned zruší a po návratu se rozjede od nuly */
  clearLens(): void {
    this.lens = 0;
    this.camera.clearViewOffset();
  }

  private stepLens(dt: number, settled: boolean): void {
    const { camera } = this, narrow = clamp((1 - camera.aspect) / 0.4, 0, 1);
    let want = 0;
    if (narrow && this.motionMode === 'foot' && !this.eyes && !this.remoteView) {
      camera.updateMatrixWorld();
      const head = this.view.copy(this.target);
      head.y += this.height;
      head.applyMatrix4(camera.matrixWorldInverse);
      const screen = head.y / (-head.z * Math.tan(camera.fov * Math.PI / 360));
      if (head.z < 0) want = clamp((HEAD_ON_SCREEN - screen) / 2, 0, LENS_MAX) * narrow;
    }
    // cíl se u zdi mění skokem (rameno se zkracuje hned), posun za ním jde plynule; pohled z očí a z bezpečnostní kamery je střih
    const shift = this.lens = settled || this.eyes || this.remoteView ? want : damp(this.lens, want, 6, dt);
    // šířka plného obrazu = poměr stran, jinak by ho `setViewOffset` přepsal
    if (shift > 0.001) camera.setViewOffset(camera.aspect, 1, 0, shift, camera.aspect, 1);
    else if (camera.view?.enabled) camera.clearViewOffset();
  }

  private place(dt: number, level: number): void {
    this.closeToHead = false;
    this.surface = -Infinity;
    const effect = this.motion.matches ? 0 : impairment(level);
    const blur = effect > 0 && level >= .8;
    if (blur !== this.blurred) {
      document.getElementById('app')?.classList.toggle('alcohol-blur', blur);
      this.blurred = blur;
    }
    if (this.remoteView) {
      const { x, y, z, yaw, pitch } = this.remoteView;
      this.camera.position.set(x, y, z);
      this.camera.lookAt(x + Math.sin(yaw) * 10, y - Math.sin(pitch) * 10, z + Math.cos(yaw) * 10);
      return;
    }
    const phase = effect ? performance.now() * .0014 : 0;
    const roll = Math.sin(phase) * effect * .11;
    const bob = Math.sin(phase * .73) * effect * .14;
    this.stepBoarding(dt);
    this.stepDriving(dt);
    const inp = this.input;
    if (!inp.uiOpen) {
      this.yaw -= inp.mouseDX * 0.0025 * this.sensitivity;
      this.pitch = clamp(this.pitch + inp.mouseDY * 0.0022 * this.sensitivity * (this.invertY ? -1 : 1), -0.9, 1.35);
      if (inp.wheel && !this.photo) this.targetDistance = clamp(this.targetDistance + inp.wheel * 1.2, 2.5, 60);
    }
    // držený prst je rozhlížení, i když stojí: kamera se za vůz vrací až po puštění
    if (inp.lookHeld || Math.abs(inp.mouseDX) + Math.abs(inp.mouseDY) > 0) this.idle = 0; else this.idle += dt;
    if (this.follow && this.idle > 1.2) {
      const strength = this.driving ? followStrength(this.idle, Math.hypot(this.targetSpeed.x, this.targetSpeed.z)) : 1;
      this.yaw += angleDiff(this.yaw, this.followYaw + this.drive.lead + this.drive.lag) * (1 - Math.exp(-FOLLOW_TURN * strength * dt));
      this.pitch = damp(this.pitch, this.followPitch + REVERSE_PITCH * this.drive.reverse, 1.5 * strength, dt);
    }
    this.distance = damp(this.distance, this.targetDistance, 6, dt);
    this.followTarget(dt, FOLLOW_RATE / (1 + 4 * effect));
    // Oči řidiče i chodce jsou pevně na svém místě; opožděný cíl by je za jízdy odsunul do zadních sedadel.
    const t = this.view.copy(this.smoothTarget);
    if (this.eyes) t.copy(this.target);
    const response = effect ? 1 - Math.exp(-dt / (.35 * effect)) : 1;
    const board = this.eyes ? 0 : boardBlend(this.boardTime);
    this.viewYaw = effect ? this.viewYaw + angleDiff(this.viewYaw, this.yaw) * response : this.yaw + this.boardYaw * board;
    this.viewPitch += (this.pitch - this.viewPitch) * response;
    const fx = Math.sin(this.viewYaw) * Math.cos(this.viewPitch), fz = Math.cos(this.viewYaw) * Math.cos(this.viewPitch), fy = Math.sin(this.viewPitch);
    t.addScaledVector(this.boardOffset, board);
    const height = this.height + this.boardHeight * board;
    const bore = this.activeBore?.();
    const origin = bore?.contact(t.x,t.z,0.2);
    let eyeY = origin ? clamp(t.y + height + bob, origin.y+0.3, origin.ceiling-0.25) : t.y + height + bob;
    if (this.eyes) {
      let x = t.x, z = t.z, y = eyeY;
      if (this.firstPerson && this.firstPersonSeat) {
        const c = Math.cos(this.firstPersonHeading), s = Math.sin(this.firstPersonHeading), o = this.firstPersonOffset;
        x += o.x * c + o.z * s;
        z += -o.x * s + o.z * c;
        y = origin ? clamp(t.y + o.y + bob, origin.y + 0.3, origin.ceiling - 0.25) : t.y + o.y + bob;
      }
      // po skoku do vody oči zapadnou pod hladinu, ta se ale zespodu nekreslí
      if (!this.firstPersonSeat && !bore) {
        this.surface = this.surfaceAt(x, y, z, false);
        y = Math.max(y, this.surface + OVER_WATER_MIN);
      }
      this.camera.position.set(x, y, z);
      this.camera.lookAt(x + Math.sin(this.viewYaw) * 10, y - Math.sin(this.viewPitch) * 10, z + Math.cos(this.viewYaw) * 10);
      if (effect) this.camera.rotateZ(roll);
      this.blendView(dt);
      return;
    }
    if (this.avoidBuildingClip && this.collision.cameraClearFraction && !bore) {
      const cameraClearFraction = this.collision.cameraClearFraction.bind(this.collision);
      this.heroDistance = damp(this.heroDistance, this.heroAirborne || this.heroAnticipating ? 7.5 : this.distance, 4, dt);
      // U rychlého skoku nesmí zpožděný cíl posunout postavu až mimo záběr.
      const focus = { x: this.target.x, y: this.target.y + 1.05, z: this.target.z };
      const d = this.heroDistance;
      const radius = d + (this.heroAirborne || this.heroAnticipating ? 12 : 2);
      const now = performance.now();
      if (now - this.heroBoxesAt >= 250 || Math.hypot(focus.x - this.heroBoxesX, focus.z - this.heroBoxesZ) > 2
          || radius > this.heroBoxesRadius) {
        this.heroBoxes = this.cameraObstacles?.(focus.x, focus.z, radius + 2) ?? [];
        this.heroBoxesX = focus.x; this.heroBoxesZ = focus.z;
        this.heroBoxesAt = now; this.heroBoxesRadius = radius;
      }
      const boxes = this.heroBoxes;
      const clearance = (point: { x: number; y: number; z: number }, origin = focus, visual = true) => {
        let fraction = cameraClearFraction(origin, point);
        for (const box of boxes) fraction = Math.min(fraction, cameraBoxClearFraction(origin, point, box));
        if (visual && this.cameraVisualFraction) {
          const moved = this.heroVisualFocus.distanceToSquared(this.heroVisualOrigin.set(origin.x, origin.y, origin.z)) > 4;
          if (moved || this.heroVisualAirborne !== this.heroAirborne || !this.heroVisualTick) {
            this.heroVisualFraction = this.cameraVisualFraction(this.heroVisualOrigin,
              this.heroVisualPoint.set(point.x, point.y, point.z));
            this.heroVisualFocus.copy(this.heroVisualOrigin);
            this.heroVisualAirborne = this.heroAirborne;
            this.heroVisualTick = true;
          } else this.heroVisualTick = false;
          fraction = Math.min(fraction, this.heroVisualFraction);
        }
        return fraction;
      };
      // Hledáme volný směr dříve, než zkrátíme rameno: například u pomníku je
      // obvykle lepší mírně obletět překážku než přisunout objektiv do postavy.
      const anticipating = this.heroAirborne || this.heroAnticipating;
      const horizontal = (lift: number) => Math.sqrt(Math.max(0.25, d * d - (1.05 + lift) ** 2));
      let bestAngle = this.heroOrbit, bestLift = this.heroLift;
      const response = 1 - Math.exp(-5 * dt);
      // Nejbližší výšky a směry zkoušíme před vzdálenými oblety.
      const offsets = [0, -0.3, 0.3, -0.65, 0.65, -1.05, 1.05, -1.55, 1.55, Math.PI];
      const lifts = [0.6, 1.3, 2, 2.7, 3.4, 4.2, 5, 6].sort(
        (a, b) => Math.abs(a - this.heroLift) - Math.abs(b - this.heroLift));
      const placeAt = (offset: number, lift: number) => {
        const a = this.viewYaw + offset, r = horizontal(lift);
        return clearance({ x: focus.x - Math.sin(a) * r, y: focus.y + lift, z: focus.z - Math.cos(a) * r }, focus, false);
      };
      // Zakrytý záběr se nedá opustit postupně, mezipoloha je zakrytá vždy; kamera pak přeskočí rovnou na volné místo.
      const trapped = placeAt(this.heroOrbit, this.heroLift) < 0.99;
      const check = (offset: number, lift: number) => {
        const angle = this.viewYaw + offset, arm = horizontal(lift);
        const dx = -Math.sin(angle) * arm, dz = -Math.cos(angle) * arm;
        // Levný test cíle vyřadí překážky před mezipolohou a předpovědí.
        if (placeAt(offset, lift) < 0.99) return false;
        if (trapped) return true;
        const stepAngle = this.viewYaw + this.heroOrbit + angleDiff(this.heroOrbit, offset) * response;
        const stepLift = this.heroLift + (lift - this.heroLift) * response, stepArm = horizontal(stepLift);
        if (clearance({ x: focus.x - Math.sin(stepAngle) * stepArm, y: focus.y + stepLift,
          z: focus.z - Math.cos(stepAngle) * stepArm }, focus, false) < 0.99) return false;
        if (anticipating) for (const ahead of [0.08, 0.24, 0.6]) {
          const future = { x: focus.x + this.heroVelocity.x * ahead,
            y: focus.y + this.heroVelocity.y * ahead - (this.heroGliding ? 0 : 0.5 * 19.6 * ahead * ahead),
            z: focus.z + this.heroVelocity.z * ahead };
          const support = this.collision.groundAt(future.x, future.z, focus.y).y;
          future.y = Math.max(future.y, support + 1.05);
          if (clearance({ x: future.x + dx, y: future.y + lift, z: future.z + dz }, future, false) < 0.99) return false;
        }
        return true;
      };
      const started = performance.now();
      if (check(this.heroOrbit, this.heroLift)) {
        this.heroSearchIndex = 0;
      } else {
        const count = lifts.length * offsets.length;
        // další snímky pokračují, kde hledání skončilo, jinak by se vzdálené směry na pomalém stroji nezkusily nikdy
        if (trapped && !this.heroTrapped) this.heroSearchIndex = 0;
        // první okruh směrů se ze zakrytého místa zkusí vždy, aby pomalý počítač nenechal kameru v postavě
        const sure = trapped ? offsets.length : 0;
        for (let i = 0; i < (trapped ? count : 8) && (i < sure || performance.now() - started < (trapped ? 4 : 1.5)); i++) {
          const index = this.heroSearchIndex % count;
          this.heroSearchIndex = (index + 1) % count;
          const lift = lifts[Math.floor(index / offsets.length)]!;
          const offset = this.heroOrbit + offsets[index % offsets.length]!;
          if (!check(offset, lift)) continue;
          bestAngle = offset; bestLift = lift;
          if (trapped) { this.heroOrbit = offset; this.heroLift = lift; }
          break;
        }
      }
      this.heroTrapped = trapped;
      this.heroOrbit += angleDiff(this.heroOrbit, bestAngle) * response;
      this.heroLift = damp(this.heroLift, bestLift, 5, dt);
      const angle = this.viewYaw + this.heroOrbit;
      const arm = horizontal(this.heroLift);
      let x = focus.x - Math.sin(angle) * arm, z = focus.z - Math.cos(angle) * arm;
      let y = focus.y + this.heroLift;
      const clear = clearance({ x, y, z });
      if (clear < 0.99) {
        const reach = Math.max(0, clear - 0.02);
        x = focus.x + (x - focus.x) * reach;
        z = focus.z + (z - focus.z) * reach;
        y = focus.y + this.heroLift * reach;
      }
      this.surface = this.surfaceAt(x, y, z);
      this.camera.position.set(x, Math.max(y, this.surface + OVER_WATER), z);
      this.camera.lookAt(focus.x, focus.y, focus.z);
      return;
    }
    let d = this.distance + this.boardDistance * board + this.drive.distance;
    if (bore && origin) {
      // Pochod pouze v aktivní troubě; kontrolovat celý úsek, ne jen konec za zdí.
      this.camera.position.set(t.x,eyeY,t.z);
      for (let s=0.25;s<=Math.min(d,16);s+=0.25) {
        const x=t.x-fx*s, z=t.z-fz*s, y=eyeY+fy*s, c=bore.contact(x,z,0.25);
        if (!c || c.hit || y<c.y+0.25 || y>c.ceiling-0.25) break;
        this.camera.position.set(x,y,z);
      }
      this.camera.lookAt(t.x,eyeY,t.z);
      if (effect) this.camera.rotateZ(roll);
      return;
    }
    const ducked = this.stepDuck(t, eyeY, d, dt);
    eyeY = ducked.eyeY; d = ducked.d;
    let pitch = ducked.pitch - this.stepDrop(t, eyeY, dt);
    if (this.motionMode === 'other' && this.follow && (this.height === 7 || this.height === 1.6)) {
      const view = this.collision.tramView?.(t.x,t.y,t.z,eyeY,d,this.viewYaw,pitch);
      if (view) { eyeY=view.eye; d=view.arm; pitch=view.pitch; }
    }
    const boxes = this.cameraObstacles?.(t.x, t.z, d + 2) ?? [];
    const flat = pitch;
    pitch = Math.min(MAX_OWN_PITCH, pitch + this.ownLift);
    const basis = cameraBasis(this.viewYaw, pitch);
    const side = this.stepShoulder(t, eyeY, basis, boxes, dt);
    const eye = { x: t.x - basis.right.x * side, y: eyeY, z: t.z - basis.right.z * side };
    const cast = (a: CameraPoint, b: CameraPoint) => this.collision.rayDistance3d(a.x, a.y, a.z, b.x, b.y, b.z);
    // nad řekou kamera nezajede pod hladinu (úseky mezi jezy mají různou výšku)
    const floorAt = (x: number, y: number, z: number) => {
      const g = this.collision.groundAt(x, z, y), water = this.surfaceAt(x, y, z, true, g) + OVER_WATER;
      return { soft: Math.max(g.y + 0.6, water), hard: Math.max(g.y + 0.4, water) };
    };
    const limitAt = (from: CameraPoint, frame: CameraBasis, lift = 0) => {
      const at = (arm: number, up: number) => cameraArmLimit(from, frame, arm, this.camera.fov, this.camera.aspect, this.camera.near,
        (a, b) => this.solidHit(a, b, frame, cast), boxes, 0.12, up);
      // Paprsky k rohům obrazu se rozbíhají až ke konci ramene; zkrácené rameno se proto ověří znovu s celou šířkou obrazu.
      let limit = at(d, lift);
      if (limit < d && limit > WALL_ARM) limit = Math.min(limit, at(limit, lift));
      // Do kopce zem kameru zvedne: rovné rameno projde pod lavičkou nebo autem na svahu, zvednutá kamera by stála v nich.
      for (let i = 0; i < 3 && limit > WALL_ARM; i++) {
        const y = from.y + frame.orbit.y * limit;
        const up = floorAt(from.x + frame.orbit.x * limit, y, from.z + frame.orbit.z * limit).soft - y;
        if (up <= lift) break;
        const next = at(limit, up);
        if (next >= limit) break;
        limit = next;
      }
      return limit;
    };
    // předpověď stojí nejvíc paprsků; mimo otáčení stačí každý druhý snímek, mezi nimi se jen přiblíží její čas
    this.ahead = this.settle || Math.abs(this.yawRate) > 0.3 || (this.aheadOld = !this.aheadOld) ? this.forecast(eye, d, pitch, limitAt, cast)
      : this.ahead.map(({ time, limit }) => ({ time: Math.max(0.01, time - dt), limit }));
    const settled = this.settle;
    this.settle = false;
    const overHead = this.motionMode !== 'vehicle', limit = limitAt(eye, basis);
    this.liftOverOwn(eye, d, flat, limitAt, dt, settled);
    // nad hlavou musí být místo; pod nízkým stropem zůstává nejkratší rameno
    const above = { x: eye.x, y: eye.y + OVER_HEAD, z: eye.z };
    const raised = overHead && limit < CAMERA_MIN_ARM && cast(eye, above) === null && limitAt(above, basis) >= limit - 0.01;
    // Rameno zkrácené o zeď u chodce by po nástupu nechalo kameru vteřiny uvnitř dlouhého vozu, proto se vrací rychleji.
    const back = this.motionMode === 'vehicle' && this.boardTime < BOARD_RETURN ? 4 : 1;
    this.arm = stepArm(this.arm, d, Math.max(raised ? WALL_ARM : CAMERA_MIN_ARM, limit), dt * back, this.ahead);
    d = this.arm.arm;
    const px = eye.x + basis.orbit.x * d, pz = eye.z + basis.orbit.z * d;
    let py = eyeY + basis.orbit.y * d;
    // At the hard stop keep the camera above the avatar's head instead of putting the lens inside it.
    if (d < 1.25) {
      const candidate = Math.min(OVER_HEAD, (1.25 - d) * 0.75);
      if (raised || limitAt(eye, basis, candidate) >= d - 0.01) py += candidate;
    }
    const lookY = eyeY;
    const over = d < CAMERA_MIN_ARM ? OVER_AHEAD * (1 - d / CAMERA_MIN_ARM) : 0;
    const floor = floorAt(px, py, pz);
    this.surface = this.surfaceAt(px, py, pz);
    this.floorLift = settled ? Math.max(0, floor.soft - py) : stepFloorLift(this.floorLift, py, floor.soft, floor.hard, dt);
    this.camera.position.set(px, py + this.floorLift, pz);
    this.camera.lookAt(eye.x - basis.orbit.x * over, lookY - basis.orbit.y * over, eye.z - basis.orbit.z * over);
    if (overHead) this.clearCorners(t, eyeY, d, dt, cast);
    if (effect) this.camera.rotateZ(roll);
    this.blendView(dt);
  }

  /** Posuzuje se vždy nezvednutý pohled, takže zvednutí samo sebe nezruší. */
  private liftOverOwn(eye: CameraPoint, d: number, pitch: number, limitAt: (from: CameraPoint, frame: CameraBasis) => number, dt: number, settled: boolean): void {
    let target = 0;
    const need = Math.min(d, this.ownLength / 2 + OWN_CLEAR);
    let best = this.ownLength > 0 ? limitAt(eye, cameraBasis(this.viewYaw, pitch)) : need;
    if (best < need) {
      // Pod nadjezdem nebo v podloubí pohled shora rameno ještě zkrátí: zvedá se jen, když opravdu získá místo.
      let gain = OWN_GAIN;
      for (const lift of OWN_LIFTS) {
        const reach = limitAt(eye, cameraBasis(this.viewYaw, Math.min(MAX_OWN_PITCH, pitch + lift)));
        if (reach > best + gain) { best = reach; target = lift; gain = 0; }
        if (target > 0 && best >= need) break;
      }
    }
    this.ownLift = settled || this.reducedMotion ? target : damp(this.ownLift, target, 3, dt);
  }

  /** Nouzový pohled dlouhého vozu kameru přesune plynule; výchozí bod jede s vozem. Klávesa V zůstane skokem. */
  private blendView(dt: number): void {
    if (this.firstPerson !== this.lastFirstPerson) {
      if (this.softEyes && this.lastCamReady) {
        this.viewFrom.copy(this.lastCam).sub(this.target);
        this.viewBlend = this.reducedMotion ? 1 : 0;
      } else this.viewBlend = 1;
      this.lastFirstPerson = this.firstPerson;
    }
    this.softEyes = false;
    if (this.viewBlend < 1) {
      const destX = this.camera.position.x, destY = this.camera.position.y, destZ = this.camera.position.z;
      this.viewBlend = Math.min(1, this.viewBlend + dt / BOARD_TIME);
      const k = this.viewBlend * this.viewBlend * (3 - 2 * this.viewBlend);
      const cabinX = this.target.x + this.viewFrom.x, cabinY = this.target.y + this.viewFrom.y, cabinZ = this.target.z + this.viewFrom.z;
      this.camera.position.lerpVectors(this.view.set(cabinX, cabinY, cabinZ), this.camera.position, k);
      if (this.collision.rayDistance3d(cabinX, cabinY, cabinZ, this.camera.position.x, this.camera.position.y, this.camera.position.z) !== null) {
        this.viewBlend = 1;
        this.camera.position.set(destX, destY, destZ);
      }
    }
    this.lastCam.copy(this.camera.position);
    this.lastCamReady = true;
  }

  /** Loď nebo plavec pod mostem: pohled se sníží pod podhled, aby kamera nevyskočila na mostovku. */
  private stepDuck(t: CameraPoint, eyeY: number, d: number, dt: number): { eyeY: number; d: number; pitch: number } {
    const pitch = this.viewPitch, far = d * Math.cos(pitch), now = this.duck;
    if (far <= DUCK_MIN_ARM) {
      now.eye = now.camera = now.reach = 0;
      return { eyeY, d, pitch };
    }
    const arm = Math.sin(pitch) * d, soffitAt = this.collision.soffitAt?.bind(this.collision);
    let eye = 0, camera = 0, reach = 0;
    const water = soffitAt ? this.collision.groundAt(t.x, t.z, -Infinity) : undefined, level = water?.level ?? 0;
    if (soffitAt && water?.water && t.y < level + 1 && t.y > level - 2.5) {
      const sx = Math.sin(this.viewYaw), sz = Math.cos(this.viewYaw);
      // nízká lávka nebo molo po pás je pro tělo zem, ne strop
      const view = underDeck(eyeY, eyeY + arm, far, level + OVER_WATER, (s) => soffitAt(t.x - sx * s, t.z - sz * s, t.y));
      eye = eyeY - view.eye; camera = eyeY + arm - view.camera; reach = 1 - view.reach / far;
    }
    const step = (from: number, to: number) => this.settle ? to : Math.abs(to - from) < 0.002 ? to : damp(from, to, to > from ? 14 : 5, dt);
    now.eye = step(now.eye, eye); now.camera = step(now.camera, camera); now.reach = step(now.reach, reach);
    if (!now.eye && !now.camera && !now.reach) return { eyeY, d, pitch };
    const from = eyeY - now.eye, long = d * (1 - now.reach);
    const adjustedPitch = long > DUCK_MIN_ARM ? Math.asin(clamp((eyeY + arm - now.camera - from) / long, -1, 1)) : pitch;
    return { eyeY: from, d: long, pitch: adjustedPitch };
  }

  /** Hladina i s vlnami v místě kamery; `bank` počítá i s břehem, kde terén klesá pod hladinu mimo masku řeky. Na mostě a na suchu −∞. */
  private surfaceAt(x: number, y: number, z: number, bank = true, g = this.collision.groundAt(x, z, y)): number {
    const level = g.water ? g.level ?? 0 : bank && !g.bridge ? this.collision.waterNear?.(x, z) : undefined;
    return level === undefined ? -Infinity : level + (g.water ? this.waves?.(x, z) ?? 0 : 0);
  }

  /** Podíl vodorovného odstupu, o který se kamera u zdi přitáhla nad postavu; ke zdi hned, zpět pozvolna. */
  private squeeze = 1;

  /** Kamera je u zdi tak blízko, že by byl vidět vnitřek hlavy, a zvednout ji nejde: tělo se skryje jako z první osoby. */
  private closeToHead = false;
  get inHead(): boolean { return this.closeToHead && !this.shot; }

  /** Střed a rohy blízké roviny vůči kameře. */
  private nearCorners(): CameraPoint[] {
    const { camera } = this;
    camera.updateMatrixWorld();
    const m = camera.matrixWorld.elements, h = Math.tan(camera.fov * Math.PI / 360) * camera.near, w = h * camera.aspect;
    return NEAR_CORNERS.map(([u, v]) => ({
      x: m[0] * u * w + m[4] * v * h - m[8] * camera.near, y: m[1] * u * w + m[5] * v * h - m[9] * camera.near, z: m[2] * u * w + m[6] * v * h - m[10] * camera.near,
    }));
  }

  /** Je mezi osou postavy a rohem obrazu (kamera o ox, oz od osy ve výšce y) zeď? */
  private cornerHit(t: CameraPoint, ox: number, oz: number, y: number, o: CameraPoint, cast: (a: CameraPoint, b: CameraPoint) => number | null): boolean {
    const dx = ox + o.x, dz = oz + o.z, far = 1 + CORNER_ROOM / Math.max(0.05, Math.hypot(dx, dz));
    return cast({ x: t.x, y: y + o.y, z: t.z }, { x: t.x + dx * far, y: y + o.y, z: t.z + dz * far }) !== null;
  }

  /** Hotový obraz u zdi: žádný roh blízké roviny nesmí být za zdí, jinak se kamera vodorovně přitáhne k ose postavy. */
  private clearCorners(t: CameraPoint, eyeY: number, d: number, dt: number, cast: (a: CameraPoint, b: CameraPoint) => number | null): void {
    const { camera } = this, { x, y, z } = camera.position;
    let want = 1, corners: CameraPoint[] | null = null;
    if (d < CORNER_ARM) {
      corners = this.nearCorners();
      const hits = (k: number, list: CameraPoint[]) => list.filter(o => this.cornerHit(t, (x - t.x) * k, (z - t.z) * k, y, o, cast));
      const blocked = hits(1, corners);
      if (blocked.length) {
        let free = 0, wall = 1;
        for (let i = 0; i < 6; i++) { const k = (free + wall) / 2; if (hits(k, blocked).length) wall = k; else free = k; }
        want = free;
      }
    }
    this.squeeze = want < this.squeeze ? want : damp(this.squeeze, want, 6, dt);
    const k = this.squeeze < 0.999 ? this.squeeze : 1, reach = Math.hypot(x - t.x, z - t.z) * k;
    // plynule od dnešní výšky; dál od postavy (i při pohledu vzhůru zpod očí) se nic nemění
    const top = y + Math.max(0, eyeY + HEAD_LIFT - y) * clamp((HEAD_FAR - reach) / (HEAD_FAR - HEAD_NEAR), 0, 1);
    if (this.squeeze < 0.999) camera.position.set(t.x + (x - t.x) * k, y, t.z + (z - t.z) * k);
    if (top > y) {
      corners ??= this.nearCorners();
      const px = camera.position.x, pz = camera.position.z;
      // zvednout jen tam, kde nad postavou nic není a obraz zůstane před zdí
      if (cast({ x: t.x, y: eyeY, z: t.z }, { x: t.x, y: top + camera.near, z: t.z }) === null
        && corners.every(o => !this.cornerHit(t, px - t.x, pz - t.z, top, o, cast))) camera.position.y = top;
    }
    this.closeToHead = reach < HEAD_NEAR && camera.position.y < eyeY + HEAD_LIFT * 0.6;
  }

  /** Nástup a výstup: kamera přejede z místa, kde byla, místo aby přeskočila ke středu vozidla a za jeho příď. */
  private stepBoarding(dt: number): void {
    const mode = this.motionMode, changed = mode !== this.lastMode && (mode === 'vehicle' || this.lastMode === 'vehicle');
    this.boardTime += dt;
    if (changed && !this.reducedMotion && this.lastTarget.distanceToSquared(this.target) < TELEPORT * TELEPORT) {
      this.boardOffset.copy(this.smoothTarget).sub(this.target);
      this.boardYaw = angleDiff(this.yaw, this.lastYaw);
      this.boardHeight = this.lastHeight - this.height;
      this.boardDistance = this.distance - this.targetDistance;
      this.distance = this.targetDistance;
      this.boardTime = 0;
      this.smoothTarget.copy(this.target);
      this.lastTarget.copy(this.target);
      this.lastYaw = this.yaw;
    } else if (changed) this.boardTime = BOARD_TIME;
    if (changed) this.lastFollowYaw = this.followYaw;
    this.lastMode = mode;
    this.lastHeight = this.height;
  }

  private stepDriving(dt: number): void {
    if (dt <= 0) return;
    this.turnRate = stepTurn(this.turnRate, angleDiff(this.lastFollowYaw, this.followYaw), dt);
    this.lastFollowYaw = this.followYaw;
    const v = this.targetSpeed, speed = this.driving ? v.x * Math.sin(this.followYaw) + v.z * Math.cos(this.followYaw) : 0;
    this.drive = stepDrive(this.drive, { speed, turn: this.driving ? this.turnRate : 0, base: this.distance,
      cabin: this.firstPerson, reduced: this.reducedMotion }, dt);
  }

  private followTarget(dt: number, rate: number): void {
    const s = this.smoothTarget, a = this.lastTarget, b = this.target;
    if (dt > 0) {
      if (a.distanceToSquared(b) > TELEPORT * TELEPORT) { s.copy(b); a.copy(b); this.targetSpeed.set(0, 0, 0); }
      const blend = 1 - Math.exp(-10 * dt);
      this.targetSpeed.x += ((b.x - a.x) / dt - this.targetSpeed.x) * blend;
      this.targetSpeed.z += ((b.z - a.z) / dt - this.targetSpeed.z) * blend;
      this.yawRate += (angleDiff(this.lastYaw, this.yaw) / dt - this.yawRate) * (1 - Math.exp(-30 * dt));
      s.x = followLinear(s.x, a.x, b.x, rate, dt);
      s.z = followLinear(s.z, a.z, b.z, rate, dt);
      s.y = followHeight(s.y, a.y, b.y, this.motionMode === 'other' ? rate : HEIGHT_RATE, dt, HEIGHT_LAG);
      a.copy(b);
    }
    this.lastYaw = this.yaw;
  }

  /** Odsazení do strany od postavy (kladné vpravo); u zdi se plynule přesune na volnou stranu. S omezeným pohybem nebo volbou „Uprostřed“ stojí za postavou. */
  private stepShoulder(t: THREE.Vector3, eyeY: number, basis: CameraBasis, boxes: readonly CameraBox[], dt: number): number {
    if (this.reducedMotion || this.motion.matches) return this.shoulder = 0;
    let want = 0;
    if (this.motionMode === 'foot' && !this.centered) {
      const probe = (back: number, side: number): number => {
        const from = { x: t.x + basis.orbit.x * back, y: eyeY + basis.orbit.y * back, z: t.z + basis.orbit.z * back };
        const to = { x: from.x - basis.right.x * side * SIDE_REACH, y: from.y, z: from.z - basis.right.z * side * SIDE_REACH };
        let hit = this.collision.rayDistance3d(from.x, from.y, from.z, to.x, to.y, to.z) ?? SIDE_REACH;
        for (const box of boxes) hit = Math.min(hit, cameraBoxHitDistance(from, to, box) ?? SIDE_REACH);
        return hit;
      };
      // zeď vedle ramene kamery zabírá víc obrazu než zeď vedle postavy
      const back = this.arm.arm * 0.6, right = probe(0, 1), left = probe(0, -1);
      this.room.right = stepRoom(this.room.right, Math.min(right, probe(back, 1)), dt);
      this.room.left = stepRoom(this.room.left, Math.min(left, probe(back, -1)), dt);
      want = shoulderWish(this.room.right, this.room.left);
      // tvrdá mez: bod pohledu nesmí být ve zdi
      this.shoulder = clamp(this.shoulder, -Math.max(0, left - 0.12), Math.max(0, right - 0.12));
    }
    this.shoulder = this.settle ? want : damp(this.shoulder, want, 2.5, dt);
    const max = SHOULDER_SHARE * this.arm.arm * Math.tan(this.camera.fov * Math.PI / 360) * this.camera.aspect;
    return clamp(this.shoulder, -max, max);
  }

  /** Zeď nad průchodem (podloubí, průjezd) i se štítem by z výšky zakryla cestu; kamera se pod ni předem skloní. */
  private stepDrop(t: THREE.Vector3, eyeY: number, dt: number): number {
    const want = this.motionMode !== 'foot' ? 0 : overheadDrop(this.viewPitch, (pitch) => {
      const o = cameraBasis(this.viewYaw, pitch).orbit, d = this.distance;
      const x = t.x + this.targetSpeed.x * DROP_LEAD, z = t.z + this.targetSpeed.z * DROP_LEAD;
      return this.collision.rayDistance3d(x, eyeY + HEADROOM, z, t.x + o.x * d, eyeY + o.y * d + SIGN_ROOM, t.z + o.z * d) !== null;
    });
    // dvojí vyhlazení: jediný snímek se zásahem do hrany pilíře nesmí obrazem škubnout
    if (this.settle) this.drop = this.dropWish = want;
    this.dropWish = damp(this.dropWish, want, 5, dt);
    this.drop = damp(this.drop, this.dropWish, want > this.drop ? 6 : 2, dt);
    return this.drop;
  }

  /**
   * Zásah do překážky, kterou musí rameno respektovat. Tenký sloupek mezi postavou a kamerou se přehlédne,
   * pokud za ním zbývá dost místa a oba souběžné paprsky vedle něj jsou volné.
   */
  private solidHit(from: CameraPoint, to: CameraPoint, basis: CameraBasis, cast: (a: CameraPoint, b: CameraPoint) => number | null): number | null {
    const hit = cast(from, to);
    if (hit === null) return null;
    const length = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z);
    if (length - hit < 0.6) return hit;
    for (const s of [-THIN, THIN]) {
      const ox = basis.right.x * s, oz = basis.right.z * s;
      const beside = cast({ x: from.x + ox, y: from.y, z: from.z + oz }, { x: to.x + ox, y: to.y, z: to.z + oz });
      if (beside !== null) return hit;
    }
    // Zeď mířící koncem ke kameře je do šířky také tenká: musí končit hned za čelem a kamera v ní nesmí stát.
    const at = (distance: number): CameraPoint => {
      const k = distance / length;
      return { x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k, z: from.z + (to.z - from.z) * k };
    };
    const back = cast(at(hit + 0.02), to);
    if (back !== null && back > 2 * THIN) return hit;
    const inside = [-THIN, THIN].every((s) => cast(to, { x: to.x + basis.right.x * s, y: to.y, z: to.z + basis.right.z * s }) !== null);
    return inside ? hit : null;
  }

  /** Kde bude zeď za chvíli, když postava půjde a pohled se bude otáčet stejně jako teď. */
  private forecast(eye: CameraPoint, d: number, pitch: number, limitAt: (from: CameraPoint, frame: CameraBasis) => number, cast: (a: CameraPoint, b: CameraPoint) => number | null): ArmForecast[] {
    const v = this.targetSpeed, out: ArmForecast[] = [];
    if (Math.hypot(v.x, v.z) < 0.3 && Math.abs(this.yawRate) < 0.1) return out;
    let before = 0.04;
    for (const time of FORECAST) {
      const basis = cameraBasis(this.viewYaw + clamp(this.yawRate * time, -1, 1), pitch);
      const from = { x: eye.x + v.x * time, y: eye.y, z: eye.z + v.z * time };
      // za zdí postava nebude, dál už předpověď neplatí
      if (cast(eye, from) !== null) break;
      const limit = limitAt(from, basis);
      // zásah přijde někdy mezi dvěma ověřenými časy, počítá se s dřívějším
      if (limit < d) out.push({ time: before, limit: Math.max(CAMERA_MIN_ARM, limit) });
      before = time;
    }
    return out;
  }

  /** Oddělená kamera nemění orbitu ani vyhlazení herní kamery. */
  photoCamera(): THREE.PerspectiveCamera {
    const camera = this.camera.clone();
    camera.rotation.reorder('YXZ');
    // fotorežim i volná kamera míří na střed; export fotky navíc `setViewOffset` používá na dlaždice
    camera.clearViewOffset();
    return camera;
  }

  /** dopředný směr kamery v rovině */
  get forwardYaw(): number { return this.yaw; }
}

function cameraBasis(yaw: number, pitch: number): CameraBasis {
  const sy = Math.sin(yaw), cy = Math.cos(yaw), sp = Math.sin(pitch), cp = Math.cos(pitch);
  return {
    orbit: { x: -sy * cp, y: sp, z: -cy * cp },
    forward: { x: sy * cp, y: -sp, z: cy * cp },
    // osa šířky ořezové roviny; na obrazovce míří doleva
    right: { x: cy, y: 0, z: -sy },
    up: { x: sy * sp, y: cp, z: cy * sp },
  };
}
