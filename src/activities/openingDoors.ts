import { formatKc } from '../core/util';
import { admission } from '../interiors/gym';
import type { Scene } from 'three';
import type { GameCtx } from '../core/ctx';
import type { Door } from './Places';
import type { Interiors } from '../interiors/Interiors';
import { getLanguage, t, type Lang } from '../i18n';
import { groceries } from '../data/groceries';
import { shopOpenings } from '../data/shopOpenings';
import { groceryStatus, type ShopStatus } from './groceryHours';
import { openingText } from './openingText';

interface ClockReading extends ShopStatus {
  date: Date; minute: number; now: number; shops: ReturnType<typeof groceries>; others: ReturnType<typeof shopOpenings>;
  label?: { lang: Lang; text: string };
}
const clocks = new WeakMap<Door, ClockReading>();

function readClock(ctx: GameCtx, door: Door): ClockReading {
  const time = ctx.time, minute = Math.floor(time.seconds / 60);
  const last = clocks.get(door), shops = groceries(), others = shopOpenings();
  if (last?.date === time.date && last.minute === minute && last.shops === shops && last.others === others) return last;
  const day = time.today;
  const now = Date.UTC(day.y, day.m - 1, day.d) / 1000 + minute * 60;
  const state = groceryStatus(door.poi === undefined ? undefined : shops?.get(door.poi) ?? others?.get(door.poi), day, time.seconds, door.type);
  const reading: ClockReading = { date: time.date, minute, now, shops, others, ...state };
  clocks.set(door, reading);
  return reading;
}

/** V obchodě upozorní předem a po zavření nechá dokončit nákup (min); vchod zůstává otevřený. */
const SHOP_WARNING = 10, SHOP_GRACE = 5;

type TimedVisit = { exitAttempted?: boolean; closesAt: number; warned?: boolean; closed?: boolean } & (
  | { door: Door }
  | { read: () => { now: number; open: boolean } }
);
export interface OpeningVisit {
  hours?: TimedVisit;
  from: { x: number; z: number; heading: number; heightHint: number };
}
const visits = new WeakMap<Scene, TimedVisit>();

/** Pouze obecné dveře z Places; známé vlastní interiéry, recepce a mise mají své vstupy. U zavřených nic nenabídne a vrátí text. */
export function offerOpeningDoor(ctx: GameCtx, rooms: Interiors, door: Door, name: string, dist: number): string | null {
  // Obecní dům má samostatný návštěvnický režim (#479), ne odhad pro obecnou kavárnu.
  const governed = door.type !== 'hotel' && door.landmark?.id !== 'obecni' && !rooms.custom.has(door.type);
  const reading = governed ? readClock(ctx, door) : null;
  const price = door.type === 'gym' || door.type === 'boxing' ? admission[door.type] : 0;
  let label: string;
  if (reading && !(reading.status.open && (price || reading.status.closesAt === null && reading.estimated))) {
    const lang = getLanguage();
    if (reading.label?.lang !== lang) {
      reading.label = { lang, text: t(reading.status.open ? 'places.enterOpen' : 'places.closed', { name, hours: openingText(reading, reading.now) }) };
    }
    label = reading.label.text;
    if (!reading.status.open) return label;
  } else if (price) label = t('gym.entry', { name, price: formatKc(price) });
  else label = t('places.enter', { name });
  ctx.offerInteraction({ key: 'KeyE', dist, label, action: () => {
    const { x, y, z } = ctx.player.pos;
    const distance = Math.hypot(x - door.x, z - door.z);
    if (!ctx.canTravel || !Number.isFinite(distance) || distance >= 2.2) return;
    let visit: OpeningVisit | undefined;
    if (governed) {
      // Potvrzení může přijít mezi snímky nebo těsně po návratu z neaktivní karty.
      ctx.time.update(0);
      const state = readClock(ctx, door), { status } = state;
      if (!status.open) {
        ctx.hud.notify(t('places.closed', { name, hours: openingText(state, state.now) }));
        return;
      }
      // Značka může ležet za zdí. Místo potvrzení E potřebujeme i bez konce směny.
      const heading = ctx.player.heading + Math.PI;
      if (!Number.isFinite(y) || !Number.isFinite(heading)) return;
      visit = { from: { x, z, heightHint: y, heading } };
      if (status.closesAt !== null) visit.hours = { door, closesAt: status.closesAt };
    }
    if (price && !ctx.economy.canSpend(price)) { ctx.hud.notify(t('places.noMoney'), 'bad'); return; }
    // Vstupné až uvnitř: při odmítnutém vstupu nebo neúspěšné přípravě scény hráč neplatí.
    const arrival = visit || price ? {
      ...(visit && { visit }),
      ...(price && { afterEnter: () => { ctx.economy.spend(price, name, true); } }),
    } : undefined;
    rooms.enter(door.type, name, door.x, door.z, door.seed, door.footprint, arrival);
  } });
  return null;
}

/** Obecnou návštěvu svážeme pouze se scénou, do které hráč skutečně vstoupil. */
export function bindOpeningVisit(scene: Scene, visit: OpeningVisit) {
  if (visit.hours) visits.set(scene, visit.hours);
  return visit.from;
}

function visitReading(ctx: GameCtx, visit: TimedVisit): { now: number; open: boolean } {
  if ('read' in visit) return visit.read();
  // Běžící návštěvu drží zavírací doba platná při vstupu; hodiny stažené až uvnitř platí pro příští příchod.
  return { now: readClock(ctx, visit.door).now, open: true };
}

function visitOpen(visit: TimedVisit, reading: { now: number; open: boolean }): boolean {
  // Po uspání karty lze přeskočit celou zavírací dobu až do další směny.
  return reading.open && reading.now < visit.closesAt;
}

const isShop = (visit: TimedVisit): boolean => 'door' in visit && visit.door.type === 'shop';
/** Zákazník z doby před zavřením smí ještě chvíli zaplatit. */
const finishing = (visit: TimedVisit, now: number): boolean => isShop(visit) && now >= visit.closesAt && now < visit.closesAt + SHOP_GRACE * 60;

/** Kontrola u potvrzení, ještě před odečtením peněz, změnou stavu a odměnou za nákup. */
export function canUseOpenInterior(ctx: GameCtx, rooms: Interiors, scene: Scene): boolean {
  if (rooms.scene !== scene || ctx.player.mode !== 'foot') return false;
  const visit = visits.get(scene);
  if (!visit) return true;
  ctx.time.update(0);
  const reading = visitReading(ctx, visit);
  return visitOpen(visit, reading) || finishing(visit, reading.now);
}

/** Volat jen uvnitř, pěšky a mimo zatmívání. */
export function updateOpeningVisit(ctx: GameCtx, rooms: Interiors, save: () => void): void {
  const visit = rooms.scene && visits.get(rooms.scene);
  if (!visit) return;
  const reading = visitReading(ctx, visit);
  if (visitOpen(visit, reading)) {
    const shop = isShop(visit), left = visit.closesAt - reading.now;
    if (!visit.warned && left <= (shop ? SHOP_WARNING : 5) * 60) {
      visit.warned = true;
      ctx.hud.notify(shop ? t('places.shopClosingSoon', { n: Math.max(1, Math.ceil(left / 60)) }) : t('places.closingSoon'), 'info', 6000);
    }
    return;
  }
  if (finishing(visit, reading.now)) {
    if (!visit.closed) {
      visit.closed = true;
      ctx.hud.notify(t('places.shopFinish'), 'info', 6000);
    }
    return;
  }

  // Po neúspěšném odchodu necháme další pokus na návštěvníkovi u dveří.
  if (visit.exitAttempted) return;
  visit.exitAttempted = true;
  ctx.hud.closeDialog();
  // Stejný výstup jako při E včetně místní korekce po obnově venkovní kolize.
  void rooms.exit().then(() => {
    if (!ctx.canTravel) return;
    ctx.hud.notify(t('places.closingExit'), 'info', 6000);
    save();
  });
}
