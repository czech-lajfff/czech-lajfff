// Odpočinek mimo postel a následky vyčerpání a opilosti ve světě (#257): zdřímnutí na lavičce, usnutí při nulové
// energii a záchytná stanice. Rozhoduje čistá logika v condition.ts, tady je jen poloha, dialog a účet.
import type { GameCtx } from '../core/ctx';
import { seatKey, seatsOf, type Seat } from '../city/seatLogic';
import type { StreetFurniture } from '../city/StreetFurniture';
import { toLocal } from '../geo/proj';
import { formatKc } from '../core/util';
import { fmtDate, fmtPct, t } from '../i18n';
import { waitForTravel } from '../world/waitForTravel';
import { soberAt, type Alcohol } from './alcohol';
import { collapses, Exhaustion } from './condition';
import { NAP_CEILING } from './energy';

/** Areál nemocnice Bulovka, Budínova 67/2 (adresní bod OSM). Pavilon stanice veřejné zdroje neuvádějí. */
const DETOX = toLocal(50.1154784, 14.464476);
/** Cena noci od roku 2019 (rozhovor s ředitelem Městské polikliniky Praha, červen 2026; docs/POTREBY.md). */
export const DETOX_PRICE = 3000;
/** Pod touto energií nabídne lavička zdřímnutí; stejná hranice jako zívání. */
const NAP_OFFER = 40;
const BENCH_REACH = 1.8, BENCH_SEARCH = 40;
interface Bench extends Seat { y: number; key: number; d: number }

export interface RestDeps {
  furniture: StreetFurniture;
  /** místo na lavičce už zabral chodec */
  taken(key: number): boolean;
  /** v režimu ubývá energie */
  active(): boolean;
  energy(): number;
  alcohol(): Alcohol;
  /** mise, směna nebo jízda, kterou usnutí nesmí přerušit */
  busy(): boolean;
  /** stanice už za tohle pití byla; uloží se */
  setDetox(): void;
  /** přepočte energii ke změně režimu odpočinku */
  settle(): void;
  save(): void;
}

export class Rest {
  napping = false;
  private seated = false;
  private travelling = false;
  private standing = { x: 0, y: 0, z: 0 };
  private readonly exhaustion = new Exhaustion();
  constructor(private ctx: GameCtx, private deps: RestDeps) {}

  /** jednou za snímek venku */
  update(dt: number): void {
    const { ctx, deps } = this, p = ctx.player;
    if (this.seated) {
      p.avatar.animate(dt, 0, 'sit');
      ctx.rig.target.copy(p.pos);
      return;
    }
    const free = ctx.canTravel && !this.travelling && !this.napping && !ctx.input.uiOpen && !p.swimming && p.onGround && !p.heroTrial;
    if (free && collapses(deps.alcohol()) && !p.godMode && !deps.busy()) { void this.detox(); return; }
    if (!deps.active()) return;
    const event = this.exhaustion.update(deps.energy(), free && !deps.busy(), dt);
    if (event === 'warn') ctx.hud.notify(t('condition.exhausted'), 'bad', 9000);
    else if (event === 'sleep') { void ctx.fade(() => this.nap(this.bench(BENCH_SEARCH), 'nap.collapsed')); return; }
    if (!free || deps.energy() >= NAP_OFFER) return;
    const bench = this.bench(BENCH_REACH);
    if (bench) ctx.offerInteraction({ key: 'KeyE', dist: bench.d, label: t('nap.offer'), action: () => this.nap(bench, 'nap.text') });
  }

  /** zavřený dialog = probuzení */
  wake(): void {
    if (!this.napping) return;
    this.deps.settle();
    this.napping = false;
    if (this.seated) {
      const p = this.ctx.player, s = this.standing;
      this.seated = false;
      p.mode = 'foot';
      p.spawn(s.x, s.z, p.heading, s.y);
    }
    this.deps.save();
  }

  private bench(reach: number): Bench | null {
    const p = this.ctx.player.pos;
    let best: Bench | null = null;
    this.deps.furniture.forEachNear(p.x, p.z, reach + 1, (kind, x, z, h, y) => {
      if (kind !== 'bench' || Math.abs(y - p.y) > 3) return;
      seatsOf(kind, x, z, h).forEach((seat, i) => {
        const d = Math.hypot(seat.x - p.x, seat.z - p.z), key = seatKey(x, z, i);
        if (d <= reach && (!best || d < best.d) && !this.deps.taken(key)) best = { ...seat, y, key, d };
      });
    });
    return best;
  }

  private nap(bench: Bench | null, text: 'nap.text' | 'nap.collapsed'): void {
    const { ctx, deps } = this, p = ctx.player;
    if (this.napping || p.mode !== 'foot' || !ctx.outdoors) return;
    deps.settle();
    this.napping = true;
    if (bench) {
      // Po probuzení postava stojí před lavičkou, kam přišla nebo kde má volno.
      const front = { x: bench.x + Math.sin(bench.heading) * .9, z: bench.z + Math.cos(bench.heading) * .9 };
      const spot = bench.d <= BENCH_REACH ? { x: p.pos.x, z: p.pos.z } : ctx.collision.freeSpot(front.x, front.z, .4, 6) ?? front;
      this.standing = { x: spot.x, y: bench.d <= BENCH_REACH ? p.pos.y : bench.y, z: spot.z };
      this.seated = true;
      p.mode = 'cutscene';
      p.vel.set(0, 0, 0);
      p.speed = 0;
      p.pos.set(bench.x, bench.y + bench.top, bench.z);
      p.heading = bench.heading;
      p.avatar.animate(1, 0, 'sit');
      p.sync();
      ctx.rig.target.copy(p.pos);
    }
    ctx.hud.dialog(t('nap.title'), t(text, { max: fmtPct(NAP_CEILING / 100) }), [{ label: t('energy.wake'), action: () => {} }]);
    deps.save();
  }

  private async detox(): Promise<void> {
    const { ctx, deps } = this, p = ctx.player, [x, z] = DETOX;
    const from = { x: p.pos.x, y: p.pos.y, z: p.pos.z, heading: p.heading, bore: p.bore };
    this.travelling = true;
    try {
      await ctx.fade(async () => {
        const release = ctx.world.pinFocus(x, z);
        try { await waitForTravel(ctx.world, x, z, 80); } finally { release(); }
        const spot = ctx.world.travelReady(x, z, 80) && ctx.outdoors && p.mode === 'foot' ? ctx.collision.freeSpot(x, z, .4, 80) : null;
        // Bez načteného cíle postava zůstane, kde je; účet dostane jen ten, kdo na stanici opravdu byl.
        deps.setDetox();
        if (!spot) { ctx.hud.notify(t('detox.failed'), 'bad'); return; }
        try { p.spawn(spot.x, spot.z); }
        catch (error) { p.spawn(from.x, from.z, from.heading, from.y, from.bore); throw error; }
        ctx.rig.target.copy(p.pos);
        ctx.rig.snap();
        ctx.economy.spend(DETOX_PRICE, t('detox.bill'), true);
        const time = fmtDate(new Date(soberAt(deps.alcohol())), { weekday: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Prague' });
        ctx.hud.dialog(t('detox.title'), t('detox.text', { price: formatKc(DETOX_PRICE), time }), []);
        deps.save();
      });
    } catch (error) {
      console.error('detox transfer failed:', error);
      ctx.hud.notify(t('detox.failed'), 'bad');
    } finally { this.travelling = false; }
  }
}
