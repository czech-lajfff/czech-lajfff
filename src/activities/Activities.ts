import * as THREE from 'three';
import type { GameCtx } from '../core/ctx';
import { LANDMARKS, isGameplayTarget, type Landmark } from '../data/landmarks';
import { toLocal } from '../geo/proj';
import { t } from '../i18n';
import { helpKeys } from '../ui/keyLabels';
import type { LandmarkRuntime } from '../world/Landmarks';
import { orlojPhotoHint } from './orlojPhoto';

/** cíl navigace; `keep` = příjezd hlásí a cíl ruší jeho vlastník (kurýr, závod), `ownMission` = vlastník píše i řádek mise */
export interface Waypoint { x: number; z: number; label: string; keep?: boolean; ownMission?: boolean; walk?: true;
  /** `player` = cíl zvolený člověkem; značky směny, zakázky, Výletu a závodu se neukládají */
  origin?: 'player';
  /** druh a identifikátor pro obnovu popisku po načtení */
  pick?: { kind: 'custom' } | { kind: 'landmark'; id: string } | { kind: 'station'; id: string } | { kind: 'service'; id: string } | { kind: 'duty'; id: string } | { kind: 'named' } | { kind: 'entrance'; id: string };
  /** do kolika metrů od služebního cíle se navigace skryje (výchozí 5) */ near?: number;
  /** na místě se právě pracuje: navigace mlčí a neukazuje vzdálenost */ quiet?: boolean;
  /** delší popisek u cíle na velké mapě, jinak `label` */ mapLabel?: string;
  /** cíl z mapy u dveří: název do „Jsi v cíli“, skončí až na dosah dveří (`keep` sám patří i cílům úkolů) */ arrival?: string }

/** Fotopas: foť památky (C). Odměna za první fotku každé památky. */
export class PhotoPass {
  readonly taken = new Set<string>();
  /** genuine first-time photo event for achievements and calendar challenges */
  onTaken?: (id: string) => void;
  cameraMode = false;
  /** Snímek v kapesní scéně může zastoupit fotografii fasády stejné památky. */
  interiorSubject?: (camera: THREE.PerspectiveCamera) => string | null;
  /** venkovní cíle fotek (např. zvířata v Zoo); vrací true, když snímek zpracovaly */
  readonly handlers: ((camera: THREE.PerspectiveCamera) => boolean)[] = [];
  constructor(private ctx: GameCtx, private landmarks?: Pick<LandmarkRuntime, 'placed'>) {}

  /** `null` = bez hlášky, úkol už na obrazovce je */
  toggle(hint?: string | null): void {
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
        const y = collision.groundAt(x, z).y + (lm.photoHeight ?? 12);
        const to = new THREE.Vector3(x - camera.position.x, y - camera.position.y, z - camera.position.z);
        const d = to.length();
        if (d > range || d < 4) continue;
        const ang = fwd.angleTo(to.normalize());
        const tol = Math.max(0.15, Math.min(0.5, 28 / d));
        if (ang > tol) continue;
        const score = ang / tol + d / range;
        if (!best || score < best.score) best = { lm, score };
      }
    }
    const flash = document.getElementById('fade')!;
    flash.style.background = '#fff';
    flash.classList.add('on');
    setTimeout(() => { flash.classList.remove('on'); setTimeout(() => (flash.style.background = '#000'), 350); }, 80);
    if (this.ctx.outdoors && this.handlers.some((h) => h(camera))) return;
    const interiorId = this.ctx.outdoors ? null : this.interiorSubject?.(camera);
    const subject = this.ctx.outdoors ? best?.lm : LANDMARKS.find((lm) => lm.id === interiorId);
    if (!subject || !isGameplayTarget(subject)) { hud.notify(t('photo.nothing'), 'info'); return; }
    if (this.taken.has(subject.id)) { hud.notify(t('photo.already', { name: subject.name }), 'info'); return; }
    if (subject.id === 'orloj' && this.ctx.outdoors) {
      const model = this.landmarks?.placed.get('orloj');
      if (!model) { hud.notify(t('photo.orloj.loading'), 'info'); return; }
      const hint = orlojPhotoHint(camera, model);
      if (hint) { hud.notify(t(`photo.orloj.${hint}`), 'info'); return; }
    }
    this.taken.add(subject.id);
    this.onTaken?.(subject.id);
    economy.earn(subject.photo ?? 100, t('photo.earn', { name: subject.name }));
    hud.notify(`📸 ${subject.name} · ${this.taken.size}/${LANDMARKS.filter(isGameplayTarget).length}`, 'good', 5000);
    audio.coin();
  }
}

export { TaxiJob } from './TaxiJob';
