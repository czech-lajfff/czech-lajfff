// Jídlo a pití z trhu v ruce hráče: postava ho drží, po soustech ubývá a prázdný obal patří do koše.
import * as THREE from 'three';
import type { GameCtx } from '../core/ctx';
import { t } from '../i18n';
import type { Avatar } from '../player/Avatar';
import { applyLampLight } from '../world/lampLight';
import type { FurnKind } from './furnitureModels';
import { Meal, readSnack, type SavedSnack } from './snackMeal';
import { morselGeometry, snackGeometry } from './snackModel';

export interface SnackDeps {
  avatar(): Avatar;
  /** hráč má ruce volné: stojí nebo jde venku, neběží, netelefonuje a nikam nenastupuje */
  free(): boolean;
  /** kamera je v očích hráče a ruce nejsou vidět */
  eyes(): boolean;
  fine(): boolean;
  /** hráč snědl nebo vypil díl porce */
  taste(key: string, share: number): void;
  furniture: { forEachNear(x: number, z: number, r: number, cb: (kind: FurnKind, x: number, z: number, h: number, y: number) => void): void };
  compile(o: THREE.Object3D): Promise<unknown>;
}

/** koš na dosah (m) */
const BIN = 1.9;
/** po odložení se jídlo vrátí do ruky, až je chvíli klid (s) */
const CALM = 0.8;
/** kousek v prstech je trochu natočený, aby byl zepředu vidět řez i kůrka */
const TURNED = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.35);
/** posun kousku od bodu mezi palcem a prsty až na bříška prstů (m): podrobná ruka ho má na nich položený, jednoduchá se ho dotýká z boku */
const NUDGE = { fine: new THREE.Vector3(0, -0.003, 0), simple: new THREE.Vector3(0.003, 0, 0) };
const OFF = new THREE.Vector3(), AT = new THREE.Vector3(), Q = new THREE.Quaternion();

export class HeldSnack {
  private meal: Meal | null = null;
  private readonly group = new THREE.Group();
  private readonly item: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private readonly morsel: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private built = '';
  /** kousek v prstech je v podobě pro Ultra */
  private morselFine = false;
  private held = false;
  /** v ruce ještě nic není: nová věc se ukáže, až se pro ni ruka zvedne */
  private empty = true;
  private calm = CALM;
  private ready = false;
  private warmed = false;

  constructor(private readonly ctx: Pick<GameCtx, 'scene' | 'player' | 'hud' | 'offerInteraction'>, private readonly deps: SnackDeps) {
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62 });
    applyLampLight(m, 'object');
    this.item = new THREE.Mesh(new THREE.BufferGeometry(), m);
    // kousek klobásy je mastnější než papír a pečivo; shader má společný
    const shiny = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62 });
    applyLampLight(shiny, 'object');
    this.morsel = new THREE.Mesh(morselGeometry(false), shiny);
    this.item.name = 'held-snack'; this.morsel.name = 'held-snack-morsel';
    this.group.add(this.item, this.morsel);
    this.group.visible = false;
    this.item.receiveShadow = this.morsel.receiveShadow = true;
    // poloha se mění každý snímek a věc je vždy u hráče
    this.item.frustumCulled = this.morsel.frustumCulled = false;
  }

  /** hráč drží nedojedené jídlo nebo pití */
  get unfinished(): boolean { return !!this.meal && !this.meal.done; }
  get current(): Meal | null { return this.meal; }

  take(key: string, eaten = 0): void {
    this.meal = new Meal(key, eaten);
    // ruka nejdřív klesne se starou věcí (prázdným obalem), teprve pak zvedne novou
    this.calm = 0;
    if (this.empty) this.rebuild();
    if (this.group.parent !== this.ctx.scene) this.ctx.scene.add(this.group);
    if (this.warmed) return;
    this.warmed = true;
    // shader se přeloží mimo snímek, do té doby se věc nekreslí
    const done = () => { this.ready = true; };
    this.deps.compile(this.group).then(done, done);
  }

  /** odhodí jídlo i obal */
  discard(): void { this.meal = null; this.held = false; this.empty = true; this.group.visible = false; this.deps.avatar().setSnack(null); }

  /** před pohybem postavy: posune jídlo a nastaví pózu */
  update(dt: number): void {
    const meal = this.meal;
    if (!meal) return;
    // taška kurýra zabírá stejnou ruku: jídlo jde stranou, dokud ji hráč nepředá
    this.calm = this.deps.free() && !this.deps.avatar().holding ? Math.min(CALM, this.calm + dt) : 0;
    if (this.calm < CALM) { meal.pause(); this.deps.avatar().setSnack(null); return; }
    // jí se, jen když věc postava opravdu drží
    const share = this.held ? meal.update(dt) : 0;
    this.deps.avatar().setSnack(meal.pose());
    if (!share) return;
    this.deps.taste(meal.key, share);
    if (meal.done) this.ctx.hud.notify(t('snack.done'), 'info');
  }

  /** po pohybu postavy: věc do ruky a nabídka koše */
  place(): void {
    const meal = this.meal;
    if (!meal) return;
    const avatar = this.deps.avatar();
    this.held = avatar.snackAt(AT, Q) && !avatar.holding;
    if (this.calm >= CALM) this.empty = false;
    this.group.visible = this.held && !this.empty && this.ready && avatar.root.visible && !this.deps.eyes();
    if (this.group.visible) {
      if (this.calm >= CALM) this.rebuild();
      this.item.position.copy(AT); this.item.quaternion.copy(Q);
      this.morsel.visible = meal.morsel;
      // sousto drží palec a prsty pravé ruky, u obou podob postavy na jejich skutečném místě
      if (meal.morsel) { avatar.pinchAt(1, this.morsel.position).add(OFF.copy(avatar.detailed ? NUDGE.fine : NUDGE.simple).applyQuaternion(Q)); this.morsel.quaternion.copy(Q).multiply(TURNED); }
    }
    if (this.calm < CALM) return;
    const { x, y, z } = this.ctx.player.pos;
    let best = BIN;
    this.deps.furniture.forEachNear(x, z, BIN, (kind, bx, bz, _h, by) => { if (kind === 'waste_basket' && Math.abs(by - y) < 1.5) best = Math.min(best, Math.hypot(bx - x, bz - z)); });
    if (best < BIN) this.ctx.offerInteraction({ key: 'KeyE', dist: best, label: t(meal.done ? 'snack.bin.empty' : 'snack.bin.rest'), action: () => this.discard() });
  }

  save(): SavedSnack | undefined { return this.meal?.save(); }
  load(raw: unknown): void { const s = readSnack(raw); if (s) this.take(s.key, s.eaten); else if (this.meal) this.discard(); }

  private rebuild(): void {
    const { item, key, visible } = this.meal!, fine = this.deps.fine();
    if (item === 'tray' && fine !== this.morselFine) {
      this.morselFine = fine;
      this.morsel.geometry.dispose();
      this.morsel.geometry = morselGeometry(fine);
      this.morsel.material.roughness = fine ? 0.36 : 0.62;
    }
    const id = `${key}:${visible.toFixed(3)}:${fine}`;
    if (id === this.built) return;
    this.built = id;
    this.item.geometry.dispose();
    this.item.geometry = snackGeometry(item, visible, fine, key);
  }
}
