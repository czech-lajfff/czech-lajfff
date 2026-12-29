import type { GameCtx } from '../core/ctx';
import { formatKc } from '../core/util';
import { t } from '../i18n';
import type { PlacedPerson } from '../people/PlacePeople';
import { advancePhase, STATE } from '../people/rig';
import type { Interiors } from './Interiors';
import { buildMunicipalHouse } from './municipalHouse';
import { MUNICIPAL_DESK, MUNICIPAL_FARES, municipalStatus } from './municipalSchedule';
import {
  MUNICIPAL_LATE, MUNICIPAL_MAYOR_OPEN, municipalPhase, municipalStop, municipalTicket,
  sanitizeMunicipalTicket, type MunicipalTicket,
} from './municipalTour';
import { concertOffer, sameConcert, CONCERT_MINUTES, showStartLabel } from '../attractions/performanceLogic';
import { dateKey } from '../activities/purchaseLogic';
import { addConcertEnsemble } from './concertEnsemble';

export const MUNICIPAL_INTERIOR = 'municipal-house';
// Před prostředními dveřmi modelu #304 (střed + lokální portál, 1,2 m od líce).
export const MUNICIPAL_DOOR = { x: 500.15, z: -11.36 };
const hhmm = (m: number) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
const formation = [[0, 0], [-.42, -.85], [.42, -.74], [-.42, .78], [.42, .96]] as const;

export class MunicipalVisit {
  private ticket?: MunicipalTicket;
  private group: PlacedPerson[] = [];
  private unlockMayor?: () => void;
  private cue?: ReturnType<typeof municipalStop>['cue'];
  /** vstup na prohlídku už se od pokladny zkoušel */
  private tried = false;
  private closing = false;
  private exitFailed = false;

  constructor(private ctx: GameCtx, private interiors: Interiors) {}

  serialize(): MunicipalTicket | undefined { return this.ticket; }

  /** Načtení rozpracované prohlídky otevře scénu v aktuální zastávce, ne od začátku. */
  restore(raw: unknown): boolean {
    this.ticket = sanitizeMunicipalTicket(raw);
    if (!this.ticket?.admitted) return false;
    if (municipalPhase(this.ticket, this.ctx.time.abs) !== 'tour') {
      this.ticket = undefined;
      this.ctx.hud.notify(t('municipal.finished'));
      return false;
    }
    this.enter();
    return true;
  }

  private atDesk() {
    const { x, z } = this.ctx.player.pos;
    return this.ctx.canTravel && Math.hypot(x - MUNICIPAL_DOOR.x, z - MUNICIPAL_DOOR.z) < 2.2;
  }

  openDesk(): void {
    if (!this.atDesk()) return;
    const { time, economy, audio, hud } = this.ctx;
    const status = () => municipalStatus(time.today, time.seconds, time.live);
    const { desk, next, source } = status();
    const price = MUNICIPAL_FARES.adult;
    const describe = (m: number, lang: MunicipalTicket['language']) => ({ time: hhmm(m), lang: t(`municipal.lang.${lang}`) });
    if (this.ticket) {
      const ticket = this.ticket;
      const phase = municipalPhase(ticket, time.abs);
      if (phase === 'waiting' || phase === 'boarding') {
        hud.dialog(t('municipal.desk'), [
          t('municipal.booked', describe(ticket.minute, ticket.language)),
          t(phase === 'waiting' ? 'municipal.wait' : 'municipal.ready'),
        ].map(p => `<p>${p}</p>`).join(''), []);
        return;
      }
    }

    const concert = concertOffer(this.ctx.gameMode, 'smetana', dateKey(time.today), time.seconds);
    const quoted = next && municipalTicket(time.abs, time.seconds, next);
    const opts: { label: string; action: () => void }[] = [];
    if (concert) opts.push({ label: t('show.concertBuy', { price: formatKc(concert.price) }), action: () => {
      const current = concertOffer(this.ctx.gameMode, 'smetana', dateKey(time.today), time.seconds);
      if (!this.atDesk() || this.ticket || !sameConcert(concert, current)) { this.openDesk(); return; }
      if (!economy.canSpend(concert.price)) { hud.notify(t('places.noMoney'), 'bad'); return; }
      const startsAt = time.abs + concert.start - time.seconds;
      this.interiors.enter(MUNICIPAL_INTERIOR, t('municipal.name'), MUNICIPAL_DOOR.x, MUNICIPAL_DOOR.z, 0, undefined, {
        afterEnter: scene => {
          // Vstupné až uvnitř: po nezdařené přípravě sálu hráč neplatí.
          economy.spend(concert.price, t('show.concert'), true);
          audio.coin();
          this.interiors.startConcert(scene, { x: 0, y: .6, z: 2.4, pitch: -.34 }, startsAt);
        },
      });
    } });
    if (desk && next && quoted) opts.push({ label: t('municipal.buy', { price: formatKc(price) }), action: () => {
      const now = status();
      if (!this.atDesk() || this.ticket || !now.desk || now.next !== next ||
          municipalTicket(time.abs, time.seconds, next).start !== quoted.start) return;
      if (!economy.spend(price, t('municipal.name'))) { hud.notify(t('places.noMoney'), 'bad'); return; }
      this.ticket = quoted;
      this.tried = false;
      audio.coin();
      hud.notify(t('municipal.wait'), 'good', 7000);
    } });
    const concertValues = concert ? {
      venue: t('show.concertVenue.smetana'), time: showStartLabel(concert.start), min: CONCERT_MINUTES,
      price: formatKc(concert.price), minPrice: formatKc(concert.priceRange?.min ?? concert.price),
      maxPrice: formatKc(concert.priceRange?.max ?? concert.price),
    } : undefined;
    const concertDetails = concert && concertValues ? `<p>${t(concert.model ? 'show.concertScheduledModel' : 'show.concertScheduled', concertValues)}</p><p>${t(
      concert.model ? 'show.concertInfoModel' : 'show.concertInfo', concertValues,
    )}</p>` : '';
    hud.dialog(t('municipal.desk'), [
      t(concert ? concert.model ? 'show.concertDeskOpenModel' : 'show.concertDeskOpen' : desk ? 'municipal.deskOpen' : 'municipal.deskClosed'),
      t('municipal.hours', { open: hhmm(MUNICIPAL_DESK.open), close: hhmm(MUNICIPAL_DESK.close) }),
      next ? t('municipal.next', describe(...next)) : t(source === 'unknown' ? 'municipal.unknown' : 'municipal.noTour'),
      ...(source === 'model' ? [t('municipal.model')] : []),
      t('municipal.fares', { adult: formatKc(price), reduced: formatKc(MUNICIPAL_FARES.reduced), family: formatKc(MUNICIPAL_FARES.family) }),
      t('municipal.scope', { minutes: MUNICIPAL_LATE / 60 }),
      t('municipal.languageNote'),
    ].map(p => `<p>${p}</p>`).join('') + concertDetails, opts);
  }

  private enter(afterEnter?: () => void): void {
    this.interiors.enter(MUNICIPAL_INTERIOR, t('municipal.name'), MUNICIPAL_DOOR.x, MUNICIPAL_DOOR.z, 0, undefined, { afterEnter });
  }

  private close(finished: boolean): void {
    if (this.closing) return;
    this.closing = true;
    this.ctx.hud.closeDialog();
    void this.interiors.exit().then(() => {
      this.closing = false;
      if (this.interiors.current?.type === MUNICIPAL_INTERIOR) {
        this.exitFailed = true;
        return;
      }
      this.exitFailed = false;
      this.ticket = undefined;
      this.group = [];
      this.unlockMayor = undefined;
      this.cue = undefined;
      this.ctx.hud.notify(t(finished ? 'municipal.finished' : 'municipal.abandoned'), 'info', 6500);
    }, () => {
      this.closing = false;
      if (this.interiors.current?.type === MUNICIPAL_INTERIOR) this.exitFailed = true;
    });
  }

  build(exit?: () => Promise<void>) {
    this.exitFailed = false;
    this.closing = false;
    const crowd = this.interiors.crowd;
    const touring = !!this.ticket;
    const elapsed = touring ? this.ctx.time.abs - this.ticket!.start : 0;
    const mayorLocked = touring && elapsed < MUNICIPAL_MAYOR_OPEN;
    const room = buildMunicipalHouse(() => touring ? this.close(false) : void exit?.(), mayorLocked);
    addConcertEnsemble(room.scene, -17.5, 15, 1.17);
    this.cue = undefined;
    const stop = touring ? municipalStop(elapsed) : undefined;
    if (stop) room.spawn.z = stop.z + 1.65;
    if (touring && mayorLocked) {
      this.unlockMayor = room.unlockMayor;
      room.spots.push({
        x: 0, z: 14.1, radius: 1.45, label: () => t('municipal.mayorLocked'),
        available: () => !!this.unlockMayor, action: () => this.ctx.hud.notify(t('municipal.mayorLocked')),
      });
    }
    if (touring && crowd && stop) {
      crowd.clear();
      room.scene.add(crowd.people.mesh);
      const seed = this.ticket!.start | 0;
      this.group = formation.map(([x, dz], i) => crowd.group.spawn({
        seed: seed ^ Math.imul(i + 1, 0x9e3779b1), x, z: stop.z + dz, y: 0, heading: i ? Math.PI : 0,
        uniform: i === 0 ? 0x343d52 : undefined,
      }));
    }
    return room;
  }

  update(fading: boolean): void {
    if (!this.ticket || fading) return;
    const { hud, time, input, player } = this.ctx;
    const phase = municipalPhase(this.ticket, time.abs);
    // Po nezdařeném vstupu to prohlídka zkusí znovu, až hráč od pokladny odejde a vrátí se.
    if (Math.hypot(player.pos.x - MUNICIPAL_DOOR.x, player.pos.z - MUNICIPAL_DOOR.z) >= 2.2) this.tried = false;
    if (phase === 'boarding' && !this.tried && !input.uiOpen && this.atDesk()) {
      this.tried = true;
      const ticket = this.ticket;
      this.enter(() => { ticket.admitted = true; });
      return;
    }
    if (phase === 'missed') {
      this.ticket = undefined;
      hud.notify(t('municipal.missed'));
      return;
    }
    if (this.interiors.current?.type !== MUNICIPAL_INTERIOR) return;
    if (phase === 'finished') { if (!this.exitFailed) this.close(true); return; }

    const elapsed = time.abs - this.ticket.start;
    const stop = municipalStop(elapsed);
    if (this.unlockMayor && elapsed >= MUNICIPAL_MAYOR_OPEN) {
      this.unlockMayor();
      this.unlockMayor = undefined;
    }
    const crowd = this.interiors.crowd;
    if (crowd) this.group.forEach((p, i) => {
      const z = stop.z + formation[i][1];
      const heading = stop.walking ? stop.heading : i && formation[i][1] > 0 ? Math.PI : 0;
      const state = stop.walking ? STATE.WALK : STATE.STAND;
      if (p.z === z && p.heading === heading && p.state === state) return;
      p.phase = advancePhase(p.phase, Math.min(.25, Math.abs(z - p.z)), p.look.height, p.stride);
      p.z = z;
      p.heading = p.shown = heading;
      crowd.people.setTransform(p.id, p.x, p.y, p.z, heading);
      crowd.people.setGait(p.id, p.phase, stop.walking ? 1 : 0);
      crowd.group.setState(p, state);
    });
    const text = () => t(`municipal.cue.${stop.cue}`);
    if (stop.cue !== this.cue) {
      this.cue = stop.cue;
      hud.notify(text(), 'info', 11000);
    }
    const dist = Math.hypot(player.pos.x, player.pos.z - stop.z);
    if (!stop.walking && dist < 2.6)
      this.ctx.offerInteraction({ key: 'KeyE', dist, label: t('municipal.guide'),
        action: () => hud.dialog(t('municipal.guide'), text(), []) });
  }
}
