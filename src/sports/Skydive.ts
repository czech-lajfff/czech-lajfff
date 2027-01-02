import { Vector3 } from 'three';
import { BONE } from '../player/avatarPose';
import { helpKeys } from '../ui/keyLabels';
import type { GameCtx } from '../core/ctx';
import { angleDiff, pointInRing } from '../core/util';
import { isHiddenBuilding } from '../world/landmarkRules';
import type { Weather } from '../city/Weather';
import { toLocal } from '../geo/proj';
import { fmtNum, t } from '../i18n';
import { letnaJump } from './skydiveRules';
import { outOfView } from '../people/wardrobe';
import { PACK_TIMES, packPose, smooth } from './chutePacking';
import { canopyToggle, toggleTurn, type TogglePull } from '../player/canopyPose';
import { LAID, ParachuteMesh } from './parachuteMesh';
import { seatDrop, TANDEM_DOWN, TandemLanding } from './tandemLanding';
import { legsUp, PASSENGER } from './tandemPilot';
import { HELMET_MID, SkydiveOutfit } from './skydiveGear';
import { readSkydive, recordLanding } from './skydiveProgress';
import {
  controlledTouchdown, EXIT_RADIUS, headingDelta, JUMP_STEP, jumpWeatherOk, MIN_EXIT_HEIGHT, MIN_OPEN_HEIGHT,
  stepJump, tandemInput, TARGET_RADIUS, type JumpInput, type JumpState,
} from './skydivePhysics';

/** odkud se dá začít balit (m) a jak dlouho smí skokan k látce jít (s) */
const PACK_REACH = 6, WALK_LIMIT = 12;
/** jak hluboko stáhne řidičky při plné brzdě a po dosednutí */
const FLARE = 0.9;
/** v jaké výšce začne tandem zvedat nohy (m) */
const LEGS_FROM = 7;
/** Herní cíl na volné části pláně, ne skutečné výsadiště. */
const [TX, TZ] = toLocal(50.0979, 14.4175);

type Launch = Pick<JumpState, 'x' | 'y' | 'z' | 'vx' | 'vy' | 'vz' | 'heading'>;
type Wind = { x: number; y: number; z: number };
type WeatherGate = Pick<Weather, 'kind' | 'windSpeed' | 'gustSpeed'>;

export class Skydive {
  weather?: WeatherGate;
  progress = readSkydive();
  onLanding?: () => void;
  private state: JumpState | null = null;
  private clock = 0;
  private openRequested = false;
  private tandem = true;
  private pitch = 0;
  private bank = 0;
  /** vrchlík leží na zemi; za jak dlouho skokan odepne postroj (s) */
  private landed = false;
  private unclip = 0;
  /** odpracovaný čas balení (s), kde skokan s balením je a jak dlouho ještě smí jít k látce; vak už má na zádech */
  private packed = 0;
  private packing: 'walk' | 'work' | null = null;
  private walkLeft = 0;
  private bagged = false;
  private headAt: [number, number, number] = [0, 1.02, 0.14];
  /** sedí v letadle, ze kterého jde skákat */
  private aboard = false;
  /** stažení řidiček 0–1; po dosednutí je ještě drží */
  private pull: TogglePull = [0, 0];
  private holding = false;
  /** poutka už pustil, šňůry spadly */
  private dropped = false;
  private readonly lead = { yaw: 0, pace: 0 };
  private readonly equipment = new ParachuteMesh();
  private readonly outfit = new SkydiveOutfit();
  /** instruktor po dosednutí tandemu */
  private instructor: TandemLanding | null = null;
  /** cestující po dosednutí sedí před ním */
  private seated = false;

  constructor(private readonly ctx: GameCtx) {}

  get active(): boolean { return this.state !== null; }

  private height(x: number, y: number, z: number): number {
    const ground = this.ctx.collision.groundAt(x, z, y);
    return y - (ground.water ? ground.level : ground.y);
  }

  /** Při sestupu do střechy rozhoduje celý půdorys, ne parita oříznutého vodorovného paprsku. */
  private inBuilding(x: number, y: number, z: number): boolean {
    for (const tile of this.ctx.world.tilesNear(x, z, 90)) for (const { rec, base, top } of tile.infos) {
      if (y > top || y + 1.8 < base + (rec.minH ?? 0) || rec.h < 2.2) continue;
      if (pointInRing(x, z, rec.p) && !rec.holes?.some(ring => pointInRing(x, z, ring)) && !isHiddenBuilding(rec)) return true;
    }
    return false;
  }

  private block(x: number, y: number, z: number) {
    const w = this.weather;
    if (w && !jumpWeatherOk(w.kind === 'thunder', w.windSpeed, w.gustSpeed)) return 'skydive.weather' as const;
    if (Math.hypot(TX - x, TZ - z) > EXIT_RADIUS) return 'skydive.tooFar' as const;
    if (this.height(x, y, z) < MIN_EXIT_HEIGHT) return 'skydive.tooLow' as const;
    return null;
  }

  offer(x: number, y: number, z: number, exit: () => void): boolean {
    const jump = letnaJump(this.ctx.gameMode, this.progress.tandemDone);
    if (!jump || this.block(x, y, z)) return false;
    this.ctx.offerInteraction({
      key: 'KeyF', dist: -Infinity, label: t(jump === 'solo' ? 'skydive.exitSolo' : 'skydive.exitTandem'),
      onButton: true, action: exit,
    });
    return true;
  }

  begin(launch: Launch): boolean {
    const { player, hud, rig } = this.ctx;
    if (this.active || !this.ctx.outdoors || player.mode !== 'vehicle' || this.ctx.input.uiOpen) return false;
    const jump = letnaJump(this.ctx.gameMode, this.progress.tandemDone);
    if (!jump) { hud.notify(t('skydive.unavailable'), 'bad'); return false; }
    const reason = this.block(launch.x, launch.y - 2, launch.z);
    if (reason) { hud.notify(t(reason, { metres: fmtNum(reason === 'skydive.tooFar' ? EXIT_RADIUS : MIN_EXIT_HEIGHT) }), 'bad'); return false; }
    this.stopPacking(); this.packed = 0; this.bagged = false;
    this.landed = false; this.unclip = 0;
    this.instructor?.dispose(); this.instructor = null;
    this.state = { ...launch, y: launch.y - 2, elapsed: 0, openFor: -1 };
    this.tandem = jump === 'tandem';
    this.clock = this.bank = this.pitch = 0; this.pull = [0, 0];
    this.openRequested = false;
    player.mode = 'skydive';
    player.setVisible(true);
    player.swimming = player.onGround = false;
    rig.firstPerson = false;
    rig.setMode(11, 2.3, true);
    rig.yaw = rig.followYaw = launch.heading;
    this.sync(0.06, 0);
    rig.snap();
    const help = this.tandem ? t('skydive.tandemHelp') : this.ctx.input.touchMode
      ? t('skydive.soloHelp.touch') : t('skydive.soloHelp', helpKeys(this.ctx.input.bindings));
    hud.notify(help, 'info', 6500);
    return true;
  }

  load(progress?: unknown): void {
    this.reset();
    this.progress = readSkydive(progress);
  }

  /** `worn` = postroj zůstává na těle (dosednutí) */
  reset(worn = false): void {
    this.state = null;
    this.stopPacking(); this.packed = 0; this.bagged = false;
    this.unclip = 0; this.landed = false;
    this.holdToggles(0, false);
    this.instructor?.dispose(); this.instructor = null; this.sit(false);
    this.equipment.hide();
    if (!worn) this.outfit.remove(this.ctx.player.avatar);
  }

  update(dt: number, wind: Wind): void {
    const { player, input, collision } = this.ctx;
    let s = this.state;
    if (!s) return;
    if (player.mode !== 'skydive') { this.reset(); return; }
    const turn = input.axis('KeyA', 'KeyD');
    const brake = input.value('KeyS');
    let control: JumpInput = { turn, track: input.axis('KeyS', 'KeyW'), brake, open: this.openRequested };
    const wx = wind.x * wind.z, wz = wind.y * wind.z;
    const targetY = this.tandem ? this.ctx.terrain.heightAt(TX, TZ) : 0;
    this.clock = Math.min(this.clock + dt, JUMP_STEP * 3);
    while (this.clock + 1e-10 >= JUMP_STEP) {
      this.clock = Math.max(0, this.clock - JUMP_STEP);
      const height = this.height(s.x, s.y, s.z);
      if (this.tandem) control = tandemInput(s, { wx, wz, height }, TX - s.x, TZ - s.z, s.y - targetY);
      const n = stepJump(s, control, { wx, wz, height });
      this.openRequested = false;
      this.state = n;
      if (!this.ctx.world.has(n.x, n.z)) { this.finish('hard'); return; }
      const g = collision.groundAt(n.x, n.z, s.y);
      const surface = g.water ? g.level : g.y;
      if (collision.resolve(n.x, n.z, 0.4, Math.max(n.y, surface)).hit ||
          ((n.y <= surface + 3 || Math.floor(n.elapsed * 6) !== Math.floor(s.elapsed * 6)) &&
            this.inBuilding(n.x, Math.max(n.y, surface) + 0.3, n.z))) {
        this.finish('hard'); return;
      }
      if (n.y <= surface) {
        this.finish(controlledTouchdown(n) ? (g.water ? 'water' : 'ground') : 'hard', surface);
        return;
      }
      s = n;
    }
    const open = s.openFor >= 0;
    if (!this.tandem && !open) {
      const height = this.height(s.x, s.y, s.z);
      if (height >= MIN_OPEN_HEIGHT && s.elapsed >= 0.4) {
        this.ctx.offerInteraction({
          key: 'KeyE', dist: -1000, label: t('skydive.open'), action: () => { this.openRequested = true; },
        });
      }
    }
    this.ctx.offerInteraction({
      key: 'KeyF', dist: -1000, label: t('skydive.cancel'), action: () => this.finish('cancel'),
    });
    this.sync(dt, control.turn, control.brake);
  }

  /** Řádek HUD nezabírá uživatelský bod na mapě ani stav jiné mise. */
  status(): string {
    const s = this.state;
    if (!s) return '';
    const x = TX - s.x, z = TZ - s.z, dist = Math.hypot(x, z);
    const bearing = dist < 1 ? 0 : headingDelta(s.heading, Math.atan2(x, z)) * 180 / Math.PI;
    const direction = Math.abs(bearing) <= 5 ? t('skydive.ahead') : t(
      bearing > 0 ? 'skydive.left' : 'skydive.right', { deg: fmtNum(Math.abs(bearing)) });
    return t(s.openFor >= 0 ? (this.tandem ? 'skydive.tandemCanopy' : 'skydive.canopy') : 'skydive.fall', {
      dist: fmtNum(dist), direction, height: fmtNum(Math.max(0, this.height(s.x, s.y, s.z))),
    });
  }

  private sync(dt: number, turn: number, brake = 0): void {
    const { player: p, rig } = this.ctx;
    const s = this.state!, open = s.openFor >= 0;
    p.pos.set(s.x, s.y, s.z);
    p.vel.set(s.vx, s.vy, s.vz);
    p.heading = s.heading;
    p.speed = p.vel.length();
    p.sync();
    this.pitch += ((open ? 0 : 1.28) - this.pitch) * (1 - Math.exp(-dt * 7));
    this.bank += (turn * 0.28 - this.bank) * (1 - Math.exp(-dt * 6));
    p.avatar.root.rotation.set(this.pitch, s.heading, this.bank, 'YXZ');
    this.steer(dt, open ? brake + Math.max(0, -turn) * 0.45 : 0, open ? brake + Math.max(0, turn) * 0.45 : 0);
    p.avatar.setToggles(this.pull);
    // tandem dosedá v sedě, nohy zvedne těsně nad zemí
    const lift = this.tandem && open ? smooth((LEGS_FROM - this.height(s.x, s.y, s.z)) / (LEGS_FROM - 1)) : 0;
    p.avatar.animate(dt, 0, open ? 'canopy' : 'freefall', undefined, this.tandem ? legsUp(PASSENGER, lift) : 0);
    this.outfit.wear(p.avatar, this.tandem ? 'student' : 'solo', open);
    this.equipment.update(this.ctx.scene, p.avatar, open, this.tandem, s.openFor, this.pull, dt, lift);
    rig.target.copy(p.pos);
    rig.followYaw = s.heading;
  }

  /** ruce plynule stahují levou a pravou řidičku */
  private steer(dt: number, left: number, right: number): void {
    const w = 1 - Math.exp(-dt * 6), to = (from: number, at: number) => from + (Math.min(FLARE, at) - from) * w;
    this.pull = [to(this.pull[0], left), to(this.pull[1], right)];
  }

  /** cestující tandemu sedí na zemi, dokud ho instruktor neodepne nebo nevykročí */
  private sit(on: boolean): void {
    if (on === this.seated) return;
    const { player: p } = this.ctx;
    this.seated = on; p.workPose = on ? 'sitSupport' : null; p.avatar.setWork(null);
  }

  /** Po dosednutí drží poutka stažená u boků, dokud neodepne postroj nebo nevykročí. */
  private holdToggles(dt: number, hold: boolean): void {
    const { player: p } = this.ctx;
    if (!hold) {
      if (this.holding) { this.holding = false; p.workPose = null; p.avatar.setWork(null); }
      return;
    }
    if (!this.holding && p.workPose) return;
    this.holding = true;
    this.steer(dt, FLARE, FLARE);
    const d = p.avatar.dims, at = (side: 0 | 1) => canopyToggle(d, side, this.pull[side]).map((v) => v * p.avatar.scale) as [number, number, number];
    p.workPose = 'tool';
    p.avatar.setWork({ leftHand: at(0), rightHand: at(1), turn: [toggleTurn(0, this.pull[0]), toggleTurn(1, this.pull[1])] });
    this.equipment.toggles(p.avatar, this.pull);
  }

  /** Po dosednutí skokan volně chodí a postroj za chvíli odepne. Vrchlík leží, dokud ho rukama nesbalí do vaku, nebo zmizí, až od něj odejde. */
  settle(dt: number, inPlane = false): void {
    const { player: p, outdoors } = this.ctx;
    if (this.active) { this.aboard = false; return; }
    // přilbu si skokan bere už při nástupu do letadla
    const aboard = inPlane && outdoors && letnaJump(this.ctx.gameMode, this.progress.tandemDone) !== null;
    if (aboard !== this.aboard && !this.bagged && !this.landed) { this.aboard = aboard; p.avatar.setHelmet(aboard); if (!aboard) this.equipment.hide(); }
    if (aboard && letnaJump(this.ctx.gameMode, this.progress.tandemDone) === 'tandem') this.equipment.prepare(p.avatar);
    this.instruct(dt);
    if (this.bagged) {
      // vak nosí, dokud nenastoupí, nevejde dovnitř nebo neskočí do vody
      if (!outdoors || p.mode !== 'foot' || p.swimming) { this.bagged = false; this.outfit.remove(p.avatar); }
      else this.outfit.wear(p.avatar, 'bag', true);
      return;
    }
    if (!this.landed) return;
    if (!outdoors) { this.reset(); return; }
    if (this.unclip > 0) {
      this.unclip -= dt;
      if (this.unclip <= 0 || p.mode !== 'foot' || p.swimming) { this.unclip = 0; this.outfit.remove(p.avatar, true); }
      else this.outfit.wear(p.avatar, this.tandem ? 'student' : 'solo', true);
    } else if (!this.packing) p.avatar.setHelmet(p.mode === 'foot' && !p.swimming); // do auta ani do vody s přilbou nejde, u vrchlíku ji má zase
    const worn = this.instructor ? this.instructor.holding : this.unclip > 0 && p.speed < 0.4;
    if (!worn) this.dropped = true;
    this.holdToggles(dt, !this.dropped && !this.instructor);
    this.landed = this.equipment.settle(dt, p.pos, (x, y, z) => outOfView(this.ctx.camera, 4)(x, y, z), !this.dropped, this.instructor?.position);
    if (!this.landed) { this.stopPacking(); this.packed = 0; this.outfit.remove(p.avatar); this.instructor?.dispose(); this.instructor = null; this.sit(false); } else if (!this.instructor) this.pack(dt);
  }

  /** Instruktor vrchlík sbalí sám; s vakem na zádech zůstane stát, dokud hráč neodejde nebo se neotočí jinam. */
  private instruct(dt: number): void {
    const i = this.instructor, p = this.ctx.player;
    if (!i) return;
    if (!this.ctx.outdoors) { i.dispose(); this.instructor = null; return; }
    i.update(dt);
    if (this.seated && (i.unhooked || p.speed > 0.4 || p.mode !== 'foot' || p.swimming)) this.sit(false);
    if (!i.finished) return;
    if (this.landed) { this.landed = false; this.outfit.remove(p.avatar); }
    const { x, y, z } = i.position, far = Math.hypot(x - p.pos.x, z - p.pos.z);
    if (far > LAID.far || (far > LAID.away && outOfView(this.ctx.camera, 4)(x, y, z))) { i.dispose(); this.instructor = null; }
  }

  /** Balení vrchlíku: skokan dojde k látce, klekne a rukama ji shrne do vaku. Pohyb nebo E ho přeruší, příště pokračuje. */
  private pack(dt: number): void {
    const { player: p, input } = this.ctx, spot = this.equipment.packSpot();
    if (!spot) return;
    const free = p.mode === 'foot' && p.onGround && !p.swimming, dx = spot.x - p.pos.x, dz = spot.z - p.pos.z, dist = Math.hypot(dx, dz);
    if (!this.packing) {
      if (!free || this.unclip > 0 || dist > PACK_REACH || p.workPose || p.lead) return;
      this.ctx.offerInteraction({ key: 'KeyE', dist: Math.min(dist, 1), label: t(this.packed > 0 ? 'skydive.packOn' : 'skydive.pack'), action: () => { this.packing = 'walk'; this.walkLeft = WALK_LIMIT; } });
      return;
    }
    const moves = input.axis('KeyA', 'KeyD') !== 0 || input.axis('KeyS', 'KeyW') !== 0 || input.isDown('Space');
    if (this.packed >= PACK_TIMES.worn && !free) this.packed = PACK_TIMES.done; // vak už má na zádech
    // zavřený vak už skokan jen zvedne na záda, to se nepřerušuje
    if ((!free && this.packed < PACK_TIMES.done) || (moves && this.packed < PACK_TIMES.closed)) { this.stopPacking(); return; }
    p.lead = this.lead;
    if (this.packing === 'walk') {
      this.walkLeft -= dt;
      if (this.walkLeft <= 0) { this.stopPacking(); return; }
      if (dist < 0.08) this.packing = 'work';
      else { this.lead.yaw = Math.atan2(dx, dz); this.lead.pace = Math.min(1.3, 0.2 + dist * 2); }
    }
    if (this.packed < PACK_TIMES.closed) this.ctx.offerInteraction({ key: 'KeyE', dist: 0, label: t('skydive.packStop'), action: () => this.stopPacking() });
    if (this.packing !== 'work') return;
    const turn = angleDiff(p.heading, spot.yaw);
    this.lead.yaw = spot.yaw; this.lead.pace = 0;
    p.heading += turn * Math.min(1, dt * 5);
    if (Math.abs(turn) > 0.12 && this.packed < PACK_TIMES.closed) return;
    this.packed += dt;
    if (this.packed >= PACK_TIMES.done) {
      this.stopPacking(); this.packed = 0; this.landed = false; this.bagged = true;
      this.equipment.hide();
      this.outfit.wear(p.avatar, 'bag', true);
      return;
    }
    if (this.packed < PACK_TIMES.helmet) this.headAt = this.helmetSpot();
    const pose = packPose(this.packed, this.headAt), c = Math.cos(p.heading), n = Math.sin(p.heading), y = p.avatar.root.position.y;
    p.workPose = pose.work;
    p.avatar.setWork({ leftHand: pose.left, rightHand: pose.right, knees: 1, turn: pose.turn });
    const at = pose.sack && { x: p.pos.x + pose.sack[0] * c + pose.sack[2] * n, y: y + pose.sack[1], z: p.pos.z - pose.sack[0] * n + pose.sack[2] * c };
    if (at && pose.sack![1] === 0) at.y = this.ctx.collision.groundAt(at.x, at.z, y + 1).y;
    if (this.packed >= PACK_TIMES.slung) this.outfit.wear(p.avatar, this.packed < PACK_TIMES.worn ? 'straps' : 'bag', true);
    this.equipment.pack(pose.packed, at, p.heading, pose.inside, pose.snug ? this.outfit.worn(p.avatar) : null, pose.snug);
    if (pose.helmet) this.outfit.carry(p.avatar, pose.helmet, pose.snug);
  }

  /** střed přilby na hlavě v soustavě postavy (m) */
  private helmetSpot(): [number, number, number] {
    const { avatar } = this.ctx.player, head = avatar.bones[BONE.HEAD];
    head.updateWorldMatrix(true, false);
    return avatar.root.worldToLocal(head.localToWorld(new Vector3(...HELMET_MID))).toArray();
  }

  private stopPacking(): void {
    if (!this.packing) return;
    const { player: p } = this.ctx;
    this.packing = null;
    if (p.lead === this.lead) p.lead = null;
    p.workPose = null;
    p.avatar.setWork(null);
    // přerušené zvedání: přilba jde zpátky na hlavu, příště ji zase sundá
    if (this.packed >= PACK_TIMES.helmet && this.packed < PACK_TIMES.worn) { this.outfit.remove(p.avatar, true); this.packed = PACK_TIMES.closed;
      // zavřený vak zůstane ležet na zemi, ne ve vzduchu
      const spot = this.equipment.packSpot(), pose = packPose(this.packed, this.headAt);
      if (spot && pose.sack) {
        const c = Math.cos(spot.yaw), n = Math.sin(spot.yaw), x = spot.x + pose.sack[0] * c + pose.sack[2] * n, z = spot.z - pose.sack[0] * n + pose.sack[2] * c;
        this.equipment.pack(pose.packed, { x, y: this.ctx.collision.groundAt(x, z, p.pos.y + 1).y, z }, spot.yaw, pose.inside);
      }
    }
  }

  private finish(outcome: 'ground' | 'water' | 'hard' | 'cancel', surface?: number): void {
    const s = this.state;
    if (!s) return;
    const { player: p, rig, hud } = this.ctx;
    const pilot = this.tandem && outcome === 'ground' ? this.equipment.takePilot(this.ctx.scene, p.avatar) : null;
    this.reset(outcome === 'ground');
    hud.setMission('');
    p.mode = 'foot';
    p.speed = 0;
    const recovered = outcome === 'cancel' || outcome === 'hard';
    p.spawn(recovered ? TX : s.x, recovered ? TZ : s.z, s.heading, surface);
    p.swimming = outcome === 'water';
    p.onGround = !p.swimming;
    if (p.swimming) { p.pos.y = p.waterLevel - 1.15; p.sync(); }
    rig.setMode(6, 1.7, false);
    rig.target.copy(p.pos);
    rig.snap();
    if (outcome !== 'ground') {
      hud.notify(t(outcome === 'water' ? 'skydive.water' : outcome === 'hard' ? 'skydive.hard' : 'skydive.cancelled'), 'info');
      return;
    }
    const level = p.pos.y + 1, ground = (x: number, z: number) => this.ctx.collision.groundAt(x, z, level).y; // výška z dosednutí: instruktor chodí po zemi, i když hráč mezitím odejde jinam
    const at = (pilot?.avatar ?? p.avatar).root.position, hang = pilot ? at.y - ground(at.x, at.z) : 0; // instruktor visí výš než cestující
    this.equipment.land(this.ctx.scene, pilot?.avatar ?? p.avatar, ground, pilot ? [FLARE, FLARE] : this.pull, pilot ? seatDrop(pilot.avatar.dims) + hang : 0);
    this.landed = true; this.dropped = false;
    if (pilot) { this.instructor = new TandemLanding(pilot.avatar, pilot.outfit, this.equipment, ground); this.sit(true); }
    else this.holdToggles(0, true); // rovnou z letu, bez běžného postoje mezi tím
    this.unclip = pilot ? TANDEM_DOWN.unhook : LAID.unclip;
    this.outfit.wear(p.avatar, this.tandem ? 'student' : 'solo', true);
    const error = Math.hypot(s.x - TX, s.z - TZ), hit = error <= TARGET_RADIUS;
    if (!p.godMode) {
      this.progress = recordLanding(this.progress, this.tandem, error);
      this.onLanding?.();
    }
    hud.notify(t(this.tandem && !p.godMode ? 'skydive.unlocked' : hit ? 'skydive.hit' : 'skydive.miss', {
      dist: fmtNum(error),
    }), hit ? 'good' : 'info', 6500);
  }
}
