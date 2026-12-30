import * as THREE from 'three';
import type { GameCtx } from '../core/ctx';
import { LANDMARKS, isGameplayTarget, type Landmark } from '../data/landmarks';
import { toLocal } from '../geo/proj';
import { t } from '../i18n';
import { helpKeys } from '../ui/keyLabels';
import type { LandmarkRuntime } from '../world/Landmarks';
import { photoAxisHeight, photoScore } from './photoAim';
import { orlojPhotoHint } from './orlojPhoto';

/** cíl navigace; `keep` = příjezd hlásí a cíl ruší jeho vlastník (kurýr, závod), `ownMission` = vlastník píše i řádek mise */
export interface Waypoint { x: number; z: number; label: string; keep?: boolean; ownMission?: boolean; walk?: true;
  /** `player` = cíl zvolený člověkem; značky směny, zakázky, Výletu a závodu se neukládají */
  origin?: 'player';
  /** druh a identifikátor pro obnovu popisku po načtení */
  pick?: { kind: 'custom' } | { kind: 'landmark'; id: string } | { kind: 'station'; id: string } | { kind: 'service'; id: string } | { kind: 'duty'; id: string } | { kind: 'named' } | { kind: 'entrance'; id: string };
  /** do kolika metrů od cíle se navigace skryje (výchozí 5) */ near?: number;
  /** na místě se právě pracuje: navigace mlčí a neukazuje vzdálenost */ quiet?: boolean;
  /** delší popisek u cíle na velké mapě, jinak `label` */ mapLabel?: string;
  /** cíl z mapy u dveří: název do „Jsi v cíli“, skončí až na dosah dveří (`keep` sám patří i cílům úkolů) */ arrival?: string }

/** Fotopas: foť památky (C). Odměna za první fotku každé památky. */
export class PhotoPass {
  readonly taken = new Set<string>();
  /** genuine first-time photo event for achievements and calendar challenges */
  onTaken?: (id: string) => void;
  cameraMode = false;
  private lastHint = '';

  private clearHint(): void {
    if (this.lastHint) this.ctx.hud.dismissNotice(this.lastHint);
    this.lastHint = '';
  }

  private advise(text: string): void {
    this.clearHint();
    this.lastHint = text;
    this.ctx.hud.notify(text, 'info');
  }
  /** Snímek v kapesní scéně může zastoupit fotografii fasády stejné památky. */
  interiorSubject?: (camera: THREE.PerspectiveCamera) => string | null;
  /** venkovní cíle fotek (např. zvířata v Zoo); vrací true, když snímek zpracovaly */
  readonly handlers: ((camera: THREE.PerspectiveCamera) => boolean)[] = [];
  constructor(private ctx: GameCtx, private landmarks?: Pick<LandmarkRuntime, 'placed'>) {}

  /** `null` = bez hlášky, úkol už na obrazovce je */
  toggle(hint?: string | null): void {
    this.clearHint();
    this.cameraMode = !this.cameraMode;
    this.ctx.hud.setCameraMode(this.cameraMode);
    if (this.cameraMode && hint !== null) this.ctx.hud.notify(hint ?? t('photo.cameraOn', helpKeys(this.ctx.input.bindings)), 'info', hint ? 8500 : 3500);
  }

  shoot(): void {
    const { camera, collision, hud, audio, economy } = this.ctx;
    audio.shutter();
    let best: { lm: Landmark; score: number } | null = null;
    // Uvnitř nepoužívej venkovní kolize ani cíle v lokálních souřadnicích interiéru.
    if (this.ctx.outdoors) {
      const fwd = new THREE.Vector3();
      camera.getWorldDirection(fwd);
      // z výšky (vyhlídka, věž, letadlo) je vidět dál: památky do 1,6 km, jinak do 420 m
      const high = camera.position.y - collision.groundAt(camera.position.x, camera.position.z, camera.position.y).y > 25;
      const range = high ? 1600 : 420;
      for (const lm of LANDMARKS) {
        if (!isGameplayTarget(lm)) continue;
        const [x, z] = toLocal(lm.lat, lm.lon);
        const ground = collision.groundAt(x, z).y;
        const score = photoScore(fwd, x - camera.position.x, ground - camera.position.y, z - camera.position.z,
          range, lm.photoHeight, () => photoAxisHeight(lm, x, z,
            () => this.ctx.world.tilesNear(x, z, 300).flatMap(tile => tile.data.buildings)));
        if (score < (best?.score ?? Infinity)) best = { lm, score };
      }
    }
    const flash = document.getElementById('fade')!;
    flash.style.background = '#fff';
    flash.classList.add('on');
    setTimeout(() => { flash.classList.remove('on'); setTimeout(() => (flash.style.background = '#000'), 350); }, 80);
    if (this.ctx.outdoors && this.handlers.some((h) => h(camera))) { this.clearHint(); return; }
    const interiorId = this.ctx.outdoors ? null : this.interiorSubject?.(camera);
    const subject = this.ctx.outdoors ? best?.lm : LANDMARKS.find((lm) => lm.id === interiorId);
    if (!subject || !isGameplayTarget(subject)) {
      // Pod orlojem se míří těsně vedle: místo „žádný cíl“ se poradí, kam foťák otočit.
      const hint = this.ctx.outdoors && !this.taken.has('orloj') ? this.nearOrlojHint(camera) : null;
      this.advise(t(hint ? `photo.orloj.${hint}` : 'photo.nothing')); return;
    }
    if (this.taken.has(subject.id)) {
      this.clearHint();
      hud.notify(t('photo.already', { name: subject.name }), 'info');
      return;
    }
    if (subject.id === 'orloj' && this.ctx.outdoors) {
      const model = this.landmarks?.placed.get('orloj');
      if (!model) { this.advise(t('photo.orloj.loading')); return; }
      const hint = orlojPhotoHint(camera, model);
      if (hint) { this.advise(t(`photo.orloj.${hint}`)); return; }
    }
    this.clearHint();
    this.taken.add(subject.id);
    this.onTaken?.(subject.id);
    economy.earn(subject.photo ?? 100, t('photo.earn', { name: subject.name }));
    hud.notify(`📸 ${subject.name} · ${this.taken.size}/${LANDMARKS.filter(isGameplayTarget).length}`, 'good', 5000);
    audio.coin();
  }

  private nearOrlojHint(camera: THREE.PerspectiveCamera) {
    const model = this.landmarks?.placed.get('orloj');
    if (!model) return null;
    const [x, z] = model.site.c;
    return Math.hypot(camera.position.x - x, camera.position.z - z) < 30 ? orlojPhotoHint(camera, model) : null;
  }
}

export { TaxiJob } from './TaxiJob';
