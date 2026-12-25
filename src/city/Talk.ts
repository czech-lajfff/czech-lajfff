import { Vector3, type PerspectiveCamera } from 'three';
import type { GameCtx } from '../core/ctx';
import type { PhotoPass } from '../activities/Activities';
import type { CityLife } from './CityLife';
import type { Ped } from './Pedestrians';
import { t } from '../i18n';
import { helpKeys } from '../ui/keyLabels';
import { dialogue } from './talkLogic';

import type { Favours } from './favours';

type Point = { x: number; y: number; z: number };
const rangeSq = (a: Point, b: Point) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2;

/** Rozhovor používá živé chodce, včetně druhé osoby na fotce; žádná nová postava ani značka. */
export class Talk {
  private group: [Ped, Ped] | null = null;
  private asked = new WeakSet<Ped>();
  private point = new Vector3();

  constructor(private ctx: GameCtx, private city: CityLife, private photo: PhotoPass, private favours: Favours) {
    photo.handlers.unshift(camera => this.shoot(camera));
  }

  private clearLine(a: Point, b: Point): boolean {
    return this.ctx.collision.rayDistance(a.x, a.z, b.x, b.z, b.y + 1) + 0.05 >= Math.hypot(a.x - b.x, a.z - b.z);
  }

  update(): void {
    const { player, canTravel } = this.ctx;
    const list = this.city.peds.list;
    if (this.group) {
      if (canTravel && this.photo.cameraMode && this.group.every(p => list.includes(p) && rangeSq(player.pos, p) < 18 ** 2)) return;
      this.release();
    }
    if (!canTravel || this.photo.cameraMode || this.ctx.input.uiOpen) return;
    let nearest: Ped | null = null, best = 3 ** 2;
    for (const p of list) {
      const d = rangeSq(player.pos, p);
      if (d < best && !p.favourStep && !p.xing && (p.talkLeft ?? 0) <= 0 && this.clearLine(player.pos, p)) {
        nearest = p; best = d;
      }
    }
    const p = nearest;
    if (p) this.ctx.offerInteraction({ key: 'KeyE', dist: Math.sqrt(best), label: t(this.favours.canGuide(p) ? 'favour.offer' : 'talk.label'), action: () => this.greet(p) });
  }

  private greet(p: Ped): void {
    if (this.favours.greet(p)) return;
    if (p.seed % 4 === 0 && !this.asked.has(p)) {
      let partner: Ped | undefined, best = 4 ** 2;
      for (const q of this.city.peds.list) {
        const d = rangeSq(p, q);
        if (!q.favourStep && !q.xing && d > 0.7 ** 2 && d < best && Math.abs(p.y - q.y) < 1 && this.clearLine(p, q)) {
          partner = q; best = d;
        }
      }
      if (partner) {
        this.asked.add(p);
        this.group = [p, partner];
        p.talkLeft = partner.talkLeft = Infinity;
        this.photo.toggle(t('talk.request', helpKeys(this.ctx.input.bindings)));
        return;
      }
    }
    p.talkLeft = 4;
    const area = p.path.src.area?.k, w = this.city.weather.p;
    const line = dialogue(p.seed, this.ctx.time.hours, area === 'park' ? 'park' : area === 'square' || area === 'plaza' ? 'square' : 'street', w.rain, w.snow);
    this.ctx.hud.notify(t('talk.exchange', { hello: t(line.hello), reply: t(line.reply) }), 'info', 4500);
  }

  private release(): void {
    if (this.group) for (const p of this.group) p.talkLeft = 0;
    this.group = null;
  }

  private shoot(camera: PerspectiveCamera): boolean {
    if (!this.group || !this.ctx.canTravel || !this.photo.cameraMode) return false;
    camera.updateMatrixWorld();
    for (const p of this.group) {
      if (!this.city.peds.list.includes(p) || rangeSq(this.ctx.player.pos, p) >= 18 ** 2) { this.release(); return false; }
      // V záběru musí být nohy i hlava každé postavy, ne pouze střed skupiny.
      for (const y of [p.y, p.y + p.look.height]) {
        const v = this.point.set(p.x, y, p.z).project(camera);
        if (!(Math.abs(v.x) < 0.96 && Math.abs(v.y) < 0.98 && Math.abs(v.z) < 1) || !this.clearLine(camera.position, p)) {
          this.ctx.hud.notify(t('talk.retry'), 'info');
          return true;
        }
      }
    }
    this.release();
    this.photo.toggle();
    this.ctx.hud.notify(t('talk.thanks'), 'good');
    return true;
  }
}
