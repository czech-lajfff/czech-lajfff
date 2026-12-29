import { buoyancy, floatDepth, MIN_SWIM_SPEED, reachableBank, RIVER_CURRENT_SPEED, swimDrain } from './swim';
import { onUnderPath, onStvanicePath, onStvaniceExit } from '../world/underPaths';
import { riverFlow } from '../world/waterDetail';
import type { Bore, TunnelContact } from '../roads/tunnels';
import { walkSpeed, staminaCap, recovery, yawnPose } from './fatigue';
import { BONE, type BasketballPoseAction, type FitnessPoseRig } from './avatarPose';
import { FallHeightTracker, INJURY_TIME, needsFallEmergency, recoverySpeed } from './fallRecovery';
import { sprintSpeed } from './energy';
import { impairment } from './alcohol';
import * as THREE from 'three';
import { type AvatarHero, Avatar, type AvatarOpts } from './Avatar';
import { playerFace, playerWear } from './playerWear';
import { stature } from './playerTraits';
import { DEFAULT_LOOK, lookArch, lookPalette, sameLook, sanitizeLook, wornLook, type PlayerLook } from './playerLook';
import type { Input } from '../core/Input';
import type { Collision } from '../world/Collision';
import { damp, angleDiff } from '../core/util';
import { viewMove } from '../core/viewMove';

import type { SportPose, SportState } from './sportPose';
import { VaultRun, VAULT_HAND } from './vaultPose';
import { probeGrip, slideGrip, type Grip } from './ledges';
import { nextMove, type MoveState } from './moveState';
import { trainedFitness } from './fitness';
import { WADE_DEPTH } from '../world/shoreWater';
import { SWIM_PER_METRE } from './skillSources';
import { mastery, practise, sanitizeSkills, fitnessRank, fitnessLevel, staminaRate, swimSpeed, type Activity, type Practice } from './skills';
import { inlineDrive } from '../sports/inlineMotion';
import { DEFAULT_UNIFORM_RANKS, type UniformRanks } from './careerUniforms';
import { planarVelocityStep } from '../modes/godPhysics';
import { HERO_CHARGE_SECONDS, glideStep, springImpulse, springLandingSafe, stepSpringCharge, type GlideWind, type SpringCharge, type SpringEdge } from './heroMotion';

const ROLL_TIME = 0.45;
const STEP = 1 / 60;
const CLIMB_TIME = 0.32;
const DEFAULT_AIR_GRAVITY = 19.6;
/** výstup těla na schod: rychlost dotažení (1/s) a největší opoždění za skutečnou výškou (m) */
const STAIR_RATE = 16, STAIR_LAG = 0.3;

export type PlayerMode = 'foot' | 'vehicle' | 'transit' | 'interior' | 'cutscene' | 'skydive' | 'climbing';
export interface PlayerExercisePose {
  kind: 'pullup' | 'dip' | 'bench';
  phase: number;
  stage?: 'approach' | 'working' | 'dismount' | 'release';
  moveSpeed?: number;
  rig?: FitnessPoseRig;
}

/** Pěší pohyb hráče: chůze, běh, skok, plavání, kolize se stěnami, povrch z terénu a mostů. */
export class Player {
  bore?: Bore;
  /** vzhled hráče (C3b #68): menu vzhledu, tričko z obchodu; ukládá se v nastavení i v savu */
  private _look: PlayerLook = { ...DEFAULT_LOOK };
  private winter = false;
  private skiing = false;
  /** podrobná postava ve střední kvalitě: přípravu shaderů doplní Game */
  readonly detail: AvatarHero = { swap: 'unseen' };
  readonly avatar = new Avatar(avatarOpts(this._look), this.detail);
  private careerRanks: UniformRanks = { ...DEFAULT_UNIFORM_RANKS };
  /** volá se po každé změně vzhledu (Game ho uloží do nastavení) */
  onLookChange: ((l: PlayerLook) => void) | null = null;
  /** Přemístění mimo simulovaný pohyb (i na malou vzdálenost). */
  onSpawn?: () => void;
  readonly pos = new THREE.Vector3();
  readonly vel = new THREE.Vector3();
  /** Poloha pro vykreslení: dopočet mezi dvěma pevnými kroky, aby postava na 144 Hz ani při kolísavých snímcích necukala. */
  private readonly drawn = new THREE.Vector3();
  private readonly drawnFor = new THREE.Vector3(NaN, NaN, NaN);
  private readonly stepFrom = new THREE.Vector3();
  /** o kolik je vykreslené tělo na schodu ještě pod skutečnou výškou */
  private stair = 0;
  /** odstup nakresleného povrchu pod nohama od `pos` (chodník, pěší zóna), dohání se plynule */
  private lift = 0;
  heading = 0;
  mode: PlayerMode = 'foot';
  moveState: MoveState = 'idle';
  private accumulated = 0;
  private actionQueued = false;
  // Jednorázový požadavek; není-li svět připraven, zůstane funkční kinematický dopad.
  fallVelocity: THREE.Vector3 | null = null;
  ragdollActive = false;
  private injuryLeft = 0;
  private remaining = 0;
  private launchY = -Infinity;
  private readonly fallHeight = new FallHeightTracker();
  /** Jednorázové oznámení dopadu na pevnou oporu; voda dopad ruší. */
  onFallLanding?: (height: number) => void;
  /** Závažný pád na pevnou oporu; napojení na záchrannou službu zajišťuje hra. */
  onFallEmergency?: (height: number) => void;
  /** Tlumený hrdinský dopad nepřivolává sanitku. */
  fallEmergencyProtected = false;
  private climb: ReturnType<Collision['climbTarget']> = null;
  /** Přeskok nízké překážky v běhu: pevná dráha obloukem, rychlost zůstává. */
  /** sedí někdo na překážce v daném místě? Přes lidi na lavičce se neskáče */
  vaultTaken?: (x: number, z: number) => boolean;
  private vault: { from: THREE.Vector3; to: THREE.Vector3; run: VaultRun; top: number } | null = null;
  private grip: Grip | null = null;
  private climbFrom = new THREE.Vector3();
  onGround = true;
  /** na pěšině pod mostem: true = přišel po zemi, desky nad ní ho nezvednou; undefined = mimo pěšiny */
  private underDeck?: boolean;
  /** kde pěšinu viděl naposled: prkno a kolo hýbou hráčem mimo `update` */
  private underAt = new THREE.Vector3();
  swimming = false;
  /** hloubka vody při brodění u břehu (m), jinak 0 */
  wading = 0;
  /** Temporary gravity override for a sport flight; ordinary movement keeps the game default. */
  airGravity = DEFAULT_AIR_GRAVITY;
  private leftBridge = false;
  onBridgeSplash?: () => void;
  onBoardTakeoff?: () => boolean;
  /** Fired on the first freefall-to-water transition, before buoyancy damps vertical velocity. */
  onWaterEntry?: (velocity: Readonly<THREE.Vector3>, position: Readonly<THREE.Vector3>, level: number) => void;
  skills = sanitizeSkills(null);
  /** držený venkovní cvik; nastavuje ho OutdoorFitness pouze po platném stisku a při stání na zemi */
  exercisePose: PlayerExercisePose | null = null;
  godMode = false; // společná závora tréninku pro režim #243
  /** Gravity and surface overrides are used only during a god-mode session. */
  godGravity = 9.81;
  godSurfaceGrip = 1;
  onLevelUp?: (level: number) => void;

  train(activity: Activity, metres: number): void {
    const old = this.skills.fitness;
    this.skills = trainedFitness(this.skills, activity, metres, this.godMode, Date.now());
    const level = fitnessLevel(this.skills.fitness);
    if (level > fitnessLevel(old)) this.onLevelUp?.(level);
  }

  onPractice?: (skill: Practice | 'strength', level: number) => void;

  /** Body dovednosti z práce, jízdy a sportu (`skillSources.ts`). */
  practise(skill: Practice | 'strength', points: number): void {
    const old = fitnessLevel(this.skills[skill] ?? 0);
    this.skills = practise(this.skills, skill, points, this.godMode);
    const level = fitnessLevel(this.skills[skill] ?? 0);
    if (level > old) this.onPractice?.(skill, level);
  }

  private tiredSeconds = 0;
  stamina = 1;
  /** rychlost z posledního snímku (pro HUD) */
  speed = 0;
  /** Odhad hladiny v promile. */
  drunk = 0;
  /** nápoj se ještě vstřebává: hladina může být nulová, řídit se už nesmí */
  drinkPending = false;
  /** bruslení: klouzavý pohyb na ledu či in-line cestě (nastavují Rink a InlineSkating) */
  skating = false;
  /** in-line brusle mají vlastní rychlost, odpor a jízdu vzad; nastavuje src/sports/InlineSkating.ts */
  inlineSkating = false;
  /** basketbalový postoj řídí hra #240; null ponechá běžnou pěší animaci. */
  basketballAction: BasketballPoseAction | null = null;
  basketballPhase = 0;
  /** sportovní póza vedené postavy (míčové hry); null ponechá běžnou pěší animaci */
  sportMove: { state: SportState; phase: number; pose: SportPose } | null = null;
  private iceRecovery = 0;
  private iceBrake = 0;
  private fightPose: 'punch' | 'guard' | null = null;
  private fightPoseLeft = 0;
  private fightPoseDuration = 0;
  /** Neuložený ovladač Pérákovy ukázky; běžná hra používá původní pohyb. */
  heroTrial = false;
  private springCharge: SpringCharge = { charging: false, seconds: 0 };
  private pendingSpringEdges: SpringEdge[] = [];
  private springJumpActive = false;
  /** Klávesa držená při plachtění se po dopadu musí nejprve uvolnit. */
  private springWaitRelease = false;
  private springStartY = 0;
  private springFactor = 0;
  private _heroGliding = false;
  private springCompression = 0;
  /** hladina vody, ve které hráč naposledy byl (úseky řeky mezi jezy) */
  waterLevel = 0;

  constructor(private input: Input, public collision: Collision) {
    this.avatar.root.name = 'player';
    this.avatar.ground = (x, z, y) => {
      const g = this.collision.groundAt(x, z, y, undefined, this.bore);
      return g.water ? y : g.y + this.surfaceLift(x, z, g);
    };
  }

/** Samostatný život vede postavu daným směrem a tempem (m/s); null = řídí člověk. */
  lead: { yaw: number; pace: number } | null = null;

  spawn(x: number, z: number, heading = 0, heightHint = Infinity, bore?: Bore): void {
    this.ragdollActive = false; this.fallVelocity = null;
    this.fallHeight.reset();
    this.exercisePose = null;
    this.fightPose = null; this.fightPoseLeft = this.fightPoseDuration = 0;
    this.airGravity = DEFAULT_AIR_GRAVITY;
    this.avatar.setSwimKit(false);
    this.avatar.snapPose();
    this.actionQueued = false; this.accumulated = 0;
    this.basketballAction = null; this.basketballPhase = 0; this.sportMove = null;
    this.injuryLeft = 0; this.moveState = 'idle'; this.remaining = 0; this.launchY = -Infinity; this.climb = null; this.vault = null; this.grip = null;
    this.springCharge = { charging: false, seconds: 0 };
    this.pendingSpringEdges.length = 0;
    this.springJumpActive = this._heroGliding = false;
    this.springWaitRelease = false;
    this.springCompression = 0;
    this.bore = bore;
    const g = this.collision.groundAt(x, z, heightHint, undefined, bore);
    this.swimming = g.water;
    this.leftBridge = g.bridge;
    this.underDeck = undefined;
    this.onGround = !g.water;
    if (g.water) this.waterLevel = g.level;
    this.pos.set(x, g.water ? Math.max(g.y, g.level - floatDepth) : g.y + 0.05, z);
    this.vel.set(0, 0, 0);
    this.iceRecovery = this.iceBrake = 0;
    this.heading = heading;
    this.sync();
    this.onSpawn?.();
  }

  get heroCharge(): number { return this.springCharge.seconds / HERO_CHARGE_SECONDS; }
  get heroGliding(): boolean { return this._heroGliding; }

  setHeroTrial(active: boolean): void {
    this.heroTrial = active;
    this.springCharge = { charging: false, seconds: 0 };
    this.pendingSpringEdges.length = 0;
    this.input.takeEdges('Space');
    this.springJumpActive = this._heroGliding = false;
    this.springWaitRelease = false;
    this.springCompression = 0;
    this.avatar.setHeroCostume(active);
  }

  /** Pracovní póza při službě (klek u pacienta, tlačení nosítek, proudnice); nastavuje ji mise, null ji zruší. */
  workPose: 'kneel' | 'push' | 'hose' | 'tool' | 'sitSupport' | null = null;

  update(dt: number, camYaw: number, energy = 100, calm = false, month = 7, wind: GlideWind = { x: 0, z: 0, speed: 0 }): void {
    if (this.heroTrial) this.pendingSpringEdges.push(...this.input.takeEdges('Space'));
    else this.input.takeEdges?.('Space');
    if (this.ragdollActive && this.mode === 'foot') return;
    if (this.mode !== 'foot') { this.fallHeight.reset(); this.exercisePose = null; this.grip = this.vault = null; this.actionQueued = false; this.accumulated = 0; return; }
    // Záporný nebo neplatný dt nesmí vrátit akumulátor ani časovače zpět; dlouhý snímek se ořízne na tři kroky.
    const frameDt = Number.isNaN(dt) ? 0 : Math.max(0, Math.min(dt, 3 * STEP));
    if (this.exercisePose && !this.swimming && !this.skating) {
      const { kind, phase, stage = 'working', moveSpeed = 0, rig } = this.exercisePose;
      this.vel.set(0, 0, 0);
      this.speed = stage === 'approach' || stage === 'release' ? moveSpeed : 0;
      this.moveState = 'idle';
      const animDt = Number.isNaN(dt) ? 0 : Math.max(0, Math.min(dt, 0.1));
      this.avatar.animate(animDt, this.speed, stage === 'working' || stage === 'dismount' ? kind : 'ground', undefined, phase, rig);
      this.sync();
      return;
    }
    this.exercisePose = null;
    if (this.fightPoseLeft > 0) {
      this.fightPoseLeft = Math.max(0, this.fightPoseLeft - frameDt);
      if (!this.fightPoseLeft) this.fightPose = null;
    }
    this.actionQueued ||= !this.heroTrial && !this.input.uiOpen && this.input.pressed('Space');
    this.accumulated += frameDt;
    let elapsed = 0;
    // Polohu mohlo mezi snímky změnit něco jiného (stánky, přemístění): takový posun se nedopočítává.
    if (!this.drawnFor.equals(this.pos)) { this.stepFrom.copy(this.pos); this.stair = 0; }
    const groundY = this.onGround ? this.pos.y : NaN;
    while (this.accumulated >= STEP) {
      this.stepFrom.copy(this.pos);
      const edges = this.heroTrial ? this.pendingSpringEdges.splice(0) : [];
      this.step(STEP, camYaw, this.actionQueued, energy, month, edges, wind);
      this.actionQueued = false;
      this.accumulated -= STEP;
      elapsed += STEP;
    }
    const before = this.viewPos.clone();
    this.interpolate(frameDt, groundY);
    if (!elapsed) { this.avatar.root.position.add(this.drawn).sub(before); return; }
    const state = this.moveState;
    const pose = this.iceRecovery > 0 ? 'air' : this.heroGliding ? 'freefall' : this.swimming ? 'swim' : this.skating ? 'skate'
      : state === 'roll' || state === 'hardLand' ? state
      : this.vault ? 'vault' : this.climb || !this.onGround ? 'air' : this.sportMove ? this.sportMove.state : this.basketballAction ? 'basketball'
      : this.workPose && (this.workPose === 'push' || this.speed < 0.4) ? this.workPose : 'ground';
    const combatPose = this.fightPoseLeft > 0 && this.onGround && !this.swimming && !this.skating ? this.fightPose : null;
    if (this.vault) this.avatar.setSport({ edge: this.vault.top - this.viewPos.y, hand: [VAULT_HAND, this.vault.run.near + 0.05 - Math.hypot(this.viewPos.x - this.vault.from.x, this.viewPos.z - this.vault.from.z)] });
    else if (this.sportMove) this.avatar.setSport(this.sportMove.pose);
    const phase = this.vault ? this.vault.run.phase : combatPose === 'punch' && this.fightPoseDuration > 0 ? 1 - this.fightPoseLeft / this.fightPoseDuration
      : this.sportMove && pose === this.sportMove.state ? this.sportMove.phase : this.basketballAction ? this.basketballPhase : 1 - this.remaining / ROLL_TIME;
    this.avatar.animate(elapsed, this.speed, combatPose ?? pose, undefined, phase, undefined, this.basketballAction ?? 'dribble');
    this.tiredSeconds = energy < 40 && !calm ? this.tiredSeconds + elapsed : 0;
    const yawn = pose === 'ground' && !this.avatar.holding ? yawnPose(energy, this.tiredSeconds) : 0;
    if (yawn) {
      const bones = this.avatar.bones;
      bones[BONE.HEAD].rotation.x -= 0.14 * yawn;
      bones[BONE.R_UPPER_ARM].rotation.x -= 0.85 * yawn;
      bones[BONE.R_FOREARM].rotation.x -= 1.5 * yawn;
    }
    this.sync();
    if (this.heroGliding) this.avatar.root.rotateX(0.32);
    this.avatar.setHeroMotion(elapsed, this.heroGliding, wind.x * wind.speed, wind.z * wind.speed,
      Math.max(this.springCompression, this.heroCharge));
    this.springCompression = Math.max(0, this.springCompression - elapsed * 2.8);
    if (this.iceRecovery > 0) {
      const lean = Math.sin(Math.PI * this.iceRecovery / 0.65);
      this.avatar.root.rotation.z = lean * 1.15;
      this.avatar.root.position.y -= 0.30 * lean;
    }
  }

  /** Vodorovný krok tunelem nebo kolizní mřížkou; stejná cesta pro běžný pohyb i skluz po svahu. */
  private moveHorizontal(tx: number, tz: number) {
    const contact = this.bore?.contact(tx, tz, 0.35);
    if (contact) return { x: contact.x, z: contact.z, contact, res: null };
    this.bore = undefined;
    const res = this.collision.resolve(tx, tz, 0.35, this.pos.y, 1.8, undefined, this.heroTrial);
    return { x: res.x, z: res.z, contact: null, res };
  }

  private step(dt: number, camYaw: number, pressed: boolean, energy: number, month: number, edges: readonly SpringEdge[] = [], wind: GlideWind = { x: 0, z: 0, speed: 0 }): void {
    const inp = this.input;
    let launchedThisStep = false;
    if (this.heroTrial) {
      this.springCompression = Math.max(0, this.springCompression - dt * 2.8);
      const held = inp.isDown('Space');
      const waiting = this.springWaitRelease;
      if (waiting && !held) this.springWaitRelease = false;
      const charging = waiting
        ? { state: { charging: false, seconds: 0 }, jump: null }
        : stepSpringCharge(this.springCharge, edges, held, dt,
          this.onGround && !this.swimming && !this.skating && !inp.uiOpen);
      this.springCharge = charging.state;
      if (charging.jump !== null) {
        const impulse = springImpulse(charging.jump, camYaw);
        this.heading = camYaw;
        this.vel.set(impulse.x, impulse.y, impulse.z);
        this.onGround = false;
        this.launchY = this.springStartY = this.pos.y;
        this.springJumpActive = true;
        this.springFactor = Math.min(1, charging.jump / HERO_CHARGE_SECONDS);
        this._heroGliding = false;
        this.moveState = 'jump';
        launchedThisStep = true;
      }
      this._heroGliding = this.springJumpActive && !this.onGround && inp.isDown('Space');
    }
    const springboardFlight = this.airGravity !== DEFAULT_AIR_GRAVITY && !this.onGround && !this.swimming;
    let fx = springboardFlight ? 0 : inp.axis('KeyS', 'KeyW');
    let sx = springboardFlight ? 0 : inp.axis('KeyA', 'KeyD');
    if (!this.skating) this.iceRecovery = this.iceBrake = 0;
    this.iceRecovery = Math.max(0, this.iceRecovery - dt);
    this.iceBrake = Math.max(0, this.iceBrake - dt);
    // Dotykové tlačítko skoku pošle jen stisk, ne drženou klávesu.
    if (this.skating && pressed && !inp.uiOpen) this.iceBrake = 0.22;
    const brake = this.skating && (inp.isDown('Space') || this.iceBrake > 0 || this.iceRecovery > 0);
    if (brake) fx = sx = 0;
    const effect = impairment(this.drunk);
    if (effect && (fx || sx)) sx += Math.sin(performance.now() * .0013) * effect * .65;
    if (this.lead) { fx = this.lead.pace > 0 ? 1 : 0; sx = 0; camYaw = this.lead.yaw; }
    const len = Math.hypot(fx, sx);
    // ShiftLeft je kanonická akce sprintu; Input už přeložil fyzickou klávesu.
    this.injuryLeft = Math.max(0, this.injuryLeft - dt);
    // interiér terén nemá
    const shore = this.onGround && !this.swimming && !this.godMode ? this.collision.terrain?.water.wadeLevel?.(this.pos.x, this.pos.z) : undefined;
    this.wading = Math.max(0, (shore ?? -Infinity) - this.pos.y);
    const running = this.injuryLeft === 0 && inp.isDown('ShiftLeft') && this.stamina > 0.05;
    const inline = this.inlineSkating ? inlineDrive(fx, running, brake, len > 0.01) : null;
    let target = inline ? inline.speed : this.swimming
      ? (this.godMode ? 1.6 : Math.max(swimSpeed(this.skills.fitness, this.stamina, this.skills.swimming), MIN_SWIM_SPEED))
      : this.skating ? (running ? 7.5 : 4.5) : running ? sprintSpeed(energy) : walkSpeed(energy);
    // ve vodě po kolena se jde pomaleji, po pás skoro krokem
    target *= 1 - 0.55 * Math.min(1, this.wading / WADE_DEPTH);
    this.remaining = Math.max(0, this.remaining - dt);
    const action = !this.heroTrial && this.onGround && !this.skating && !this.swimming && !inp.uiOpen && this.injuryLeft === 0 && pressed;
    if (action && this.onBoardTakeoff?.()) return;
    if (this.vault) { this.stepVault(dt); return; }
    const ledge = this.climb ?? (action && !this.bore ? this.collision.climbTarget(this.pos.x, this.pos.z, this.pos.y, this.heading) : null);
    if (action && running && !ledge && !this.bore && this.speed > 2.5 && this.startVault()) return;
    const step = { levelJump: false, grounded: this.onGround, vy: this.vel.y, moving: len > 0.01, running,
      actionPressed: action, gripHeld: false, sideways: false, ledge, finished: this.remaining === 0 };
    if (!springboardFlight && !this.bore && !this.onGround && !this.swimming && !this.climb && !inp.uiOpen && inp.isDown('Space')
      && !(this.heroTrial && this._heroGliding)) {
      const current = probeGrip(this.collision, this.pos.x, this.pos.y, this.pos.z, this.heading);
      if (current && (!this.grip || this.grip.seg === current.seg)) {
        const attached = !!this.grip;
        const g = this.grip ?? current;
        const side = attached && fx <= 0 && sx ? slideGrip(this.collision, g, sx * dt) : null;
        const facing = Math.atan2(-g.nx, -g.nz);
        const top = attached && fx > 0 ? this.collision.climbTarget(g.x, g.z, g.y, facing, 1.95, g) : null;
        this.moveState = nextMove(this.moveState, { ...step, gripHeld: true, sideways: !!sx,
          actionPressed: !!top, ledge: { rise: g.top - g.y, clearAbove: !!top, clearSide: !!side } });
        this.fallHeight.reset(); // zachycení přeruší volný pád i při ručkování
        this.grip = side ?? g;
        this.heading = facing;
        this.pos.set(this.grip.x, this.grip.y, this.grip.z);
        this.vel.set(0, 0, 0); this.speed = 0;
        if (this.moveState !== 'climb' || !top) return;
        this.climb = top; this.climbFrom.copy(this.pos); this.remaining = CLIMB_TIME;
      }
    }
    this.grip = null;
    if (action) {
      this.moveState = nextMove(this.moveState, step);
      if (this.moveState === 'climb' && ledge && !this.climb) {
        this.climb = ledge; this.climbFrom.copy(this.pos); this.remaining = CLIMB_TIME;
      } else if (this.moveState === 'jump') {
        this.launchY = this.pos.y; this.vel.y = 5.2; this.onGround = false;
      }
    }
    if (this.climb) {
      this.fallHeight.reset(); // výlez není pokračováním pádu
      const c = this.climb, from = this.climbFrom;
      const t = 1 - this.remaining / CLIMB_TIME, u = Math.max(0, (t - 0.55) / 0.45);
      if (Math.abs(this.collision.groundAt(c.x, c.z, c.y).y - c.y) < 0.12) {
        this.pos.set(from.x + (c.x - from.x) * u, from.y + c.rise * Math.min(1, t / 0.55), from.z + (c.z - from.z) * u);
        this.vel.set(0, 0, 0); this.speed = 0;
        if (this.remaining === 0) { this.climb = null; this.onGround = true; this.launchY = -Infinity; this.moveState = 'idle'; }
        return;
      }
      this.climb = null; this.remaining = 0; this.onGround = false;
    }
    if (this.remaining > 0) target *= this.moveState === 'hardLand' ? 0.08 : 0.45;
    if (this.injuryLeft > 0) target *= recoverySpeed(this.injuryLeft);
    if (len < 0.01) target = 0;
    if (this.lead) target = Math.min(this.lead.pace, this.swimming ? target : sprintSpeed(energy));
    // směr podle kamery
    const [dirX, dirZ] = len ? viewMove(camYaw, fx / len, sx / len) : [0, 0];
    const accel = inline?.response ?? (this.skating ? (brake ? 6 : len > 0.01 ? 1.6 : 0.35)
      : this.onGround || this.swimming ? 12 : this.heroTrial && this.springJumpActive ? 0.04 : 2.5);
    const response = brake ? accel : accel / (1 + 4 * effect);
    const grip = this.godMode && !this.swimming && (this.onGround || this.skating) ? this.godSurfaceGrip : 1;
    if (!springboardFlight) {
      [this.vel.x, this.vel.z] = planarVelocityStep(this.vel.x, this.vel.z, dirX * target, dirZ * target, response, grip, dt);
    }
    const motion = this.skating && Math.hypot(this.vel.x, this.vel.z) > 0.25;
    if (len > 0.01 || motion) {
      const backing = this.inlineSkating && fx < -0.1 && Math.abs(sx) < 0.1;
      const want = backing ? this.heading : motion ? Math.atan2(this.vel.x, this.vel.z) : Math.atan2(dirX, dirZ);
      this.heading += angleDiff(this.heading, want) * Math.min(1, dt * 12);
    }
    if (this.heroTrial && this.springCharge.charging && this.onGround) {
      this.vel.x = this.vel.y = this.vel.z = 0;
    } else if (this.heroTrial && this.springJumpActive && !this.onGround) {
      if (this._heroGliding) {
        const glide = glideStep({ x: this.vel.x, y: this.vel.y, z: this.vel.z, heading: this.heading },
          inp.axis('KeyD', 'KeyA'), wind, this.springFactor, dt); // kladné řízení zatáčí doleva
        this.vel.set(glide.x, glide.y, glide.z);
        this.heading = glide.heading;
      } else if (launchedThisStep) {
        const impulse = springImpulse(this.springFactor * HERO_CHARGE_SECONDS, this.heading);
        this.vel.set(impulse.x, impulse.y, impulse.z);
      } else {
        if (len > 0.01) {
          this.vel.x = damp(this.vel.x, dirX * (8.5 + 5.5 * this.springFactor), 1.2, dt);
          this.vel.z = damp(this.vel.z, dirZ * (8.5 + 5.5 * this.springFactor), 1.2, dt);
        } else {
          this.vel.x *= Math.exp(-0.02 * dt);
          this.vel.z *= Math.exp(-0.02 * dt);
        }
      }
    }
    const rate = this.swimming && !this.godMode ? -swimDrain(month, this.skills.fitness) : staminaRate(fitnessRank(this.skills.fitness), running && len > 0);
    this.stamina = Math.max(0, Math.min(staminaCap(energy), this.stamina + rate * (rate > 0 ? recovery(energy) : 1) * dt));

    if (!this.swimming && !this._heroGliding) this.vel.y -= (this.godMode ? DEFAULT_AIR_GRAVITY * this.godGravity / 9.81 : this.airGravity) * dt;

    // integrace + kolize
    let nx = this.pos.x, nz = this.pos.z;
    if (this.swimming && !this.godMode) {
      const [, dx, dz] = riverFlow(nx, nz);
      nx += dx * RIVER_CURRENT_SPEED * dt; nz += dz * RIVER_CURRENT_SPEED * dt;
    }
    const previousBore = this.bore;
    let contact: TunnelContact | null | undefined;
    // Rychlá brusle nesmí při delším simulačním kroku přeskočit tenký mantinel.
    const steps = this.skating ? Math.max(1, Math.ceil(Math.hypot(this.vel.x, this.vel.z) * dt / 0.17)) : 1;
    for (let i = 0; i < steps; i++) {
      const tx = nx + this.vel.x * dt / steps, tz = nz + this.vel.z * dt / steps;
      const moved = this.moveHorizontal(tx, tz);
      nx = moved.x; nz = moved.z; contact = moved.contact;
      const res = moved.res;
      if (!this.skating || !res || !res.hit) continue;
      const impact = -(this.vel.x * res.nx + this.vel.z * res.nz);
      if (impact > 3.8) {
        this.iceRecovery = 0.65;
        this.vel.x = this.vel.z = 0;
        break;
      }
      if (impact > 0) {
        this.vel.x += impact * res.nx;
        this.vel.z += impact * res.nz;
      }
    }
    let ny = this.pos.y + this.vel.y * dt;
    const hint = this.swimming ? this.waterLevel + 0.1 : this.pos.y;
    const underPath = onUnderPath(nx, nz);
    if (!underPath || this.underAt.distanceToSquared(this.pos) > 1) this.underDeck = undefined;
    if (underPath) {
      this.underAt.copy(this.pos);
      if (this.underDeck === undefined) {
        const here = this.collision.groundAt(this.pos.x, this.pos.z, this.pos.y);
        this.underDeck = !(here.bridge && this.pos.y > here.y - 0.2) ||
          (onStvaniceExit(nx, nz) && this.pos.x - nx > 2 * Math.abs(this.pos.z - nz)) ||
          (nx > 1136 && onStvanicePath(nx, nz) && Math.abs(here.y - this.collision.terrain.heightAt(nx, nz)) < 0.15);
      }
    }
    const ground = (x: number, z: number, bore?: Bore) => this.collision.groundAt(x, z, hint, undefined, bore, undefined, this.underDeck);
    let g = contact ? { y: contact.y, water: false, bridge: false, level: contact.y } : ground(nx, nz);
    // Při rychlém vodorovném letu může šikmý IPR/OSM střešní trojúhelník stoupnout o víc než yHint+0,12.
    // Zachyť jeho přesnou výšku, pokud svislá dráha skutečně protne plochu shora; jinak by hráč propadl pod střechu.
    if (this.heroTrial && !this.swimming && !this.onGround && this.vel.y <= 0) {
      const support = this.collision.buildingSupportNear(nx, nz, 0.6);
      if (support && this.pos.y >= support.y - 0.15 && ny <= support.y) {
        nx = support.x; nz = support.z;
        g = { y: support.y, water: false, bridge: false, level: support.y };
      }
    }
    // schody / obrubníky: krok až 0,6 m; strmější svah zastaví (i ve vzduchu, jinak výskok přeskočí stěnu terénu)
    const blocked = !this.swimming && g.y > this.pos.y + 0.65;
    if (blocked) {
      const px = this.pos.x, pz = this.pos.z, dx = nx - px, dz = nz - pz, e = 0.15;
      const hx = ground(nx + e, nz).y - ground(nx - e, nz).y;
      const hz = ground(nx, nz + e).y - ground(nx, nz - e).y;
      const up = dx * hx + dz * hz, n2 = hx * hx + hz * hz;
      if (up > 0 && n2 > 1e-9) {
        const moved = this.moveHorizontal(px + dx - hx * up / n2, pz + dz - hz * up / n2);
        nx = moved.x; nz = moved.z; contact = moved.contact;
        g = contact ? { y: contact.y, water: false, bridge: false, level: contact.y } : ground(nx, nz);
      }
    }
    if ((blocked && (g.y > this.pos.y + 0.65 || Math.hypot(nx - this.pos.x, nz - this.pos.z) < 1e-9)) ||
        (this.swimming && !g.water && !reachableBank(this.pos.y, this.waterLevel, g.y))) {
      nx = this.pos.x; nz = this.pos.z;
      this.bore = previousBore;
      contact = this.bore?.contact(nx, nz, 0.35);
      g = ground(nx, nz, this.bore);
    }
    if (ny > this.pos.y) {
      // Nad tunelem mohou na stejných souřadnicích ležet povrchové stavby.
      const limited = contact ? Math.min(ny, Math.max(this.pos.y, contact.ceiling - 1.8))
        : this.collision.limitAscent(nx, nz, this.pos.y, ny);
      if (limited < ny) { ny = limited; this.vel.y = 0; }
    }
    const impact = this.vel.y;
    const gy = g.y, water = g.water;
    // hladina úseku řeky (mezi jezy, #31); na souši u vody se drží poslední známá, ať jde vylézt na břeh
    if (water) this.waterLevel = g.level;
    const wl = this.waterLevel;
    const afloat = this.swimming;
    const enteringWater = water && !afloat && ny <= wl - 0.7;
    this.swimming = water && (afloat || ny <= wl - 0.7);
    if (this.swimming) {
      if (enteringWater) this.onWaterEntry?.(this.vel, new THREE.Vector3(nx, ny, nz), wl);
      if (this.leftBridge) this.onBridgeSplash?.();
      this.leftBridge = false;
      const buoy = buoyancy(afloat ? this.pos.y : wl - 0.7, this.vel.y, wl, gy, dt);
      ny = buoy.y; this.vel.y = buoy.vy;
      this.onGround = false;
    } else if (ny <= gy) {
      ny = gy;
      this.vel.y = 0;
      this.onGround = true;
    } else if (ny > gy + 0.3) {
      this.onGround = false;
    } else if (this.onGround && this.vel.y <= 0) {
      ny = gy; // držet se svahu
    }
    const fallHeight = this.fallHeight.step(this.pos.y, ny, this.onGround, this.swimming);
    if (fallHeight !== null) {
      this.onFallLanding?.(fallHeight);
      if (!this.fallEmergencyProtected && needsFallEmergency(fallHeight, this.godMode)) this.onFallEmergency?.(fallHeight);
    }
    if (this.onGround) this.leftBridge = g.bridge;
    const springLanding = this.heroTrial && this.springJumpActive && this.onGround && !this.swimming && springLandingSafe(this.springStartY, g.y);
    if (springLanding) {
      // Pružné podrážky pohltí i vodorovný skluz, aby úzká skutečná římsa hráče hned neshodila.
      this.vel.x = this.vel.z = 0;
      this.vel.y = 0;
      this.injuryLeft = 0;
      this.fallVelocity = null;
      this.springCompression = 1;
    }
    step.actionPressed = false;
    step.grounded = this.onGround;
    step.vy = springLanding ? 0 : impact;
    step.levelJump = springLanding || Number.isFinite(this.launchY) && ny >= this.launchY - 0.12;
    const state = this.swimming ? 'idle' : nextMove(this.moveState, step);
    if (this.onGround || this.swimming) {
      this.launchY = -Infinity;
      if (this.heroTrial) {
        const wasGliding = this._heroGliding;
        this._heroGliding = false;
        if (this.springJumpActive) {
          this.springWaitRelease = wasGliding && inp.isDown('Space');
          this.springJumpActive = false;
          this.springCharge = { charging: false, seconds: 0 };
        }
      }
    }
    if (state !== this.moveState)
      this.remaining = state === 'roll' ? ROLL_TIME : state === 'hardLand' ? 1.2 : state === 'stagger' ? 0.15 : 0;
    if (state === 'hardLand' && this.moveState !== state) {
      this.injuryLeft = this.remaining + INJURY_TIME * (1 - 0.4 * mastery(this.skills.agility));
      this.fallVelocity = this.vel.clone().setY(Math.max(-4,impact));
    }
    this.moveState = state;
    this.speed = Math.hypot(nx - this.pos.x, nz - this.pos.z) / Math.max(dt, 1e-4);
    if (len && !this.skating && ((afloat && this.swimming && ny >= wl - floatDepth - 0.2) || (this.onGround && running))) {
      const metres = Math.min(this.speed, target) * dt;
      this.train(this.swimming ? 'swim' : 'run', metres);
      if (this.swimming) this.practise('swimming', metres * SWIM_PER_METRE);
    }
    this.pos.set(nx, ny, nz);
  }

  private startVault(): boolean {
    const to = this.collision.vaultTarget(this.pos.x, this.pos.z, this.pos.y, this.heading);
    const over = to && (to.near + to.far) / 2;
    if (!to || this.vaultTaken?.(this.pos.x + Math.sin(this.heading) * over!, this.pos.z + Math.cos(this.heading) * over!)) return false;
    this.vault = { from: this.pos.clone(), to: new THREE.Vector3(to.x, to.y, to.z), run: new VaultRun(to.near, to.far, Math.hypot(to.x - this.pos.x, to.z - this.pos.z), this.speed), top: to.top };
    this.moveState = 'vault'; this.onGround = false; this.launchY = -Infinity;
    return true;
  }

  private stepVault(dt: number): void {
    const v = this.vault!;
    this.fallHeight.reset(); // ruce na překážce, není to volný pád
    const before = v.run.travelled, length = v.run.length, along = v.run.step(dt);
    // počátek postavy jde při zemi, nad překážku ji zvedá póza: boky, nohy a ruka mají výšku podle hrany
    this.pos.lerpVectors(v.from, v.to, along / length);
    this.speed = (along - before) / dt;
    this.vel.set((v.to.x - v.from.x) / length * this.speed, 0, (v.to.z - v.from.z) / length * this.speed);
    if (!v.run.done) return;
    // poslední krok bývá neúplný, běžec po dopadu pokračuje rychlostí náběhu
    this.vel.multiplyScalar(v.run.speed / Math.max(1e-6, this.speed)); this.speed = v.run.speed;
    this.vault = null;
    // Pod překážkou může být o kus níž: zbytek dopadne běžným pádem.
    this.onGround = this.collision.groundAt(this.pos.x, this.pos.z, this.pos.y).y > this.pos.y - 0.3;
    this.moveState = this.onGround ? 'run' : 'fall';
  }

  bikeImpact(speed: number): void {
    this.vault = null; // po vstání se nesmí pokračovat ve staré dráze přeskoku
    this.moveState = 'hardLand'; this.remaining = 1.2;
    this.injuryLeft = this.remaining + INJURY_TIME;
    this.fallVelocity = new THREE.Vector3(Math.sin(this.heading)*speed, .6, Math.cos(this.heading)*speed);
  }

  /** Poloha, kterou má sledovat kamera; po přemístění mimo pěší krok přímo `pos`. */
  get viewPos(): Readonly<THREE.Vector3> { return this.mode === 'foot' && this.drawnFor.equals(this.pos) ? this.drawn : this.pos; }

  private interpolate(dt: number, groundY: number): void {
    // delší skok než běh za jeden krok je přemístění, ne pohyb; Pérák má vlastní kameru vyladěnou na skutečnou polohu
    const jump = this.heroTrial || this.stepFrom.distanceToSquared(this.pos) > 1;
    this.drawn.lerpVectors(jump ? this.pos : this.stepFrom, this.pos, Math.min(1, this.accumulated / STEP));
    // Schod nebo obrubník vyzvedne `pos` v jediném kroku; tělo na něj vystoupá, nohy drží terén přes IK.
    if (this.onGround && !jump && !Number.isNaN(groundY)) {
      this.stair = Math.max(-STAIR_LAG, Math.min(STAIR_LAG, this.stair + this.pos.y - groundY)) * Math.exp(-STAIR_RATE * dt);
      this.drawn.y = this.pos.y - this.stair;
    } else this.stair = 0;
    this.followSurface(dt, jump);
    this.drawn.y += this.lift;
    this.drawnFor.copy(this.pos);
  }

  /** Ve skoku a pádu odstup drží až do dopadu, ve vodě a při šplhání se ztratí. */
  private followSurface(dt: number, jump = false): void {
    const off = this.swimming || !!this.climb || !!this.vault;
    if (!off && !this.onGround) return;
    const lift = off ? 0 : this.surfaceLift(this.pos.x, this.pos.z, this.pos);
    this.lift = jump ? lift : lift + (this.lift - lift) * Math.exp(-STAIR_RATE * dt);
  }

  /** Prkno, koloběžka a sáně posouvají `pos` samy: tělo i model pod ním pak stojí ve `viewPos` na nakresleném povrchu. */
  ride(dt: number): void {
    this.followSurface(dt);
    this.stepFrom.copy(this.pos); this.stair = 0;
    this.drawn.copy(this.pos); this.drawn.y += this.lift;
    this.drawnFor.copy(this.pos);
  }

  /** V interiérech a tunelech nakreslený povrch odstup nemá. */
  private surfaceLift(x: number, z: number, at: { y: number; bridge?: boolean }): number {
    return this.bore || at.bridge ? 0 : this.collision.footLift?.(x, z, at.y) ?? 0;
  }

  sync(): void {
    this.avatar.root.position.copy(this.viewPos);
    this.avatar.root.rotation.set(0, this.heading, 0);
  }

  /** Face a visible opponent and play a short, non-lethal combat pose. */
  face(x: number, z: number): void {
    this.heading = Math.atan2(x - this.pos.x, z - this.pos.z);
    this.sync();
  }

  setFightPose(pose: 'punch' | 'guard' | null, duration = 0): void {
    this.fightPose = pose;
    this.fightPoseLeft = pose ? Math.max(0, duration) : 0;
    this.fightPoseDuration = this.fightPoseLeft;
  }

  private shown = true;
  private behindLens = false;
  setVisible(v: boolean): void { this.shown = v; this.avatar.root.visible = v && !this.behindLens; }

  /** Hráč fotí z vlastních očí, do záběru nepatří ani jeho nohy. O viditelnosti jinak dál rozhoduje `setVisible`. */
  set photographing(on: boolean) {
    if (on === this.behindLens) return;
    this.behindLens = on;
    this.setVisible(this.shown);
  }

  get look(): PlayerLook { return { ...this._look }; }

  /** nový vzhled (validuje se); bez změny nic nedělá */
  setLook(l: PlayerLook): void {
    const next = sanitizeLook(l);
    if (sameLook(next, this._look)) return;
    this._look = next;
    this.dress();
    this.onLookChange?.(this.look);
  }

  /** prosinec nebo sníh: výchozí vzhled dostane zimní kabát, čepici a šálu (uložený vzhled se nemění) */
  setWinter(on: boolean): void {
    if (on === this.winter) return;
    this.winter = on;
    if (sameLook(this._look, DEFAULT_LOOK)) this.dress();
  }

  /** na běžkách má výchozí vzhled místo kabátu bundu */
  setSkiing(on: boolean): void {
    if (on === this.skiing) return;
    this.skiing = on;
    if (sameLook(this._look, DEFAULT_LOOK)) this.dress();
  }

  /** co má hráč opravdu na sobě: v zimě kabát, na běžkách bunda, jinak zvolený vzhled */
  get worn(): PlayerLook { return wornLook(this._look, this.winter, this.skiing); }

  private dress(): void { this.avatar.setLook(avatarOpts(this.guise(this.worn), this.careerRanks)); }

  private guise = (l: PlayerLook): PlayerLook => l;
  /** oblečení jen pro tuto relaci (společná procházka); zvolený a uložený vzhled se nemění */
  setGuise(guise: (l: PlayerLook) => PlayerLook): void { this.guise = guise; this.dress(); }

  /** Ranks are career-save data, not appearance settings; the selected uniform displays their current insignia. */
  setCareerRanks(ranks: UniformRanks): void {
    this.careerRanks = { ...ranks };
    this.dress();
  }

  /** nové tričko z obchodu: náhodná barva vršku (s dlouhým rukávem i rukávů) se promítne do vzhledu a uloží */
  recolor(): void {
    this.setLook({ ...this._look, top: new THREE.Color().setHSL(Math.random(), 0.55, 0.45).getHex() });
  }
}

/** parametry postavy pro vzhled hráče */
export function avatarOpts(l: PlayerLook, ranks: UniformRanks = DEFAULT_UNIFORM_RANKS): AvatarOpts {
  const service = l.uniform === 'ems-duty' ? 'ambulance' : l.uniform === 'police-duty' ? 'police' : null;
  return {
    arch: lookArch(l), hairStyle: l.hair === 'shaved' ? 'crop' : l.hair, palette: lookPalette(l), scale: stature(l), careerUniform: l.uniform,
    detail: { wear: playerWear(l), face: playerFace(l), eyes: l.eyes },
    ...(service ? { careerBadge: { service, rank: ranks[service] } } : {}),
  };
}
