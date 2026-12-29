import type { HUD } from '../ui/HUD';
import type { GameTime } from '../core/GameTime';
import { formatKc } from '../core/util';
import type { GameMode } from '../core/gameMode';
import { dateKey, exchangeOffer, exchangeBalance, exchangeQuote, type ExchangeDirection } from './purchaseLogic';
import { t, type TKey } from '../i18n';

export interface WalletEntry { t: string; amount: number; label: string; key?: 'rental.damageLog' }

export interface Ticket { kind: '30' | '90' | '24h'; /** konec platnosti (s, `GameTime.abs`) */ until: number }

/** Plnocenné jízdné v aplikaci pro Prahu od 1. 1. 2026: https://pid.cz/jizdne-a-tarif/ */
export const TICKETS: { kind: Ticket['kind']; label: TKey; price: number; minutes: number }[] = [
  { kind: '30', label: 'ticket.30', price: 36, minutes: 30 },
  { kind: '90', label: 'ticket.90', price: 46, minutes: 90 },
  { kind: '24h', label: 'ticket.24h', price: 140, minutes: 24 * 60 },
];

/** peníze na začátku nové hry (Kč) */
export const START_MONEY = 1500;

export class Economy {
  money = START_MONEY;
  euroCents = 0;
  tickets: Ticket[] = [];
  readonly log: WalletEntry[] = [];
  onChange: (() => void)[] = [];

  constructor(private hud: Pick<HUD, 'notify'>, private time: GameTime, private sandbox = false, private mode: GameMode = 'real-life') {}

  /** plynulý čas v sekundách */
  get now(): number { return this.time.abs; }
  /** režim s nekonečnými prostředky neúčtuje skutečné herní platby */
  get isSandbox(): boolean { return this.sandbox; }

  /** Náhled stejné změny, jakou provede earn (pro společný zápis odměny a postupu). */
  balanceAfterEarn(n: number): number | null { return this.sandbox && Number.isFinite(n) && n >= 0 ? this.money : balanceAfter(this.money, n, 'earn'); }

  /** Ruční uložení připíše odměnu Výletu až po úspěšném zápisu. V souboru už je v zůstatku. */
  walletForSave(tripBalance = this.money): WalletEntry[] {
    const rows = this.log.slice(0, 30);
    if (tripBalance > this.money) {
      rows.unshift({ t: this.time.format(), amount: tripBalance - this.money, label: t('trip.log') });
      if (rows.length > 30) rows.pop();
    }
    return rows;
  }

  canSpend(n: number): boolean { return this.sandbox ? Number.isFinite(n) && n >= 0 : balanceAfter(this.money, n, 'spend') !== null; }

  earn(n: number, label: string): void {
    if (this.sandbox) return;
    const next = this.balanceAfterEarn(n);
    if (next === null || n === 0) return;
    this.money = next;
    this.log.unshift({ t: this.time.format(), amount: n, label });
    this.hud.notify(`+${formatKc(n)} · ${label}`, 'good');
    this.changed();
  }

  /** force = strhne i do mínusu (pokuty) */
  spend(n: number, label: string, force = false, key?: WalletEntry['key']): boolean {
    if (this.sandbox) return this.canSpend(n);
    const next = balanceAfter(this.money, n, force ? 'fine' : 'spend');
    if (next === null) return false;
    if (n === 0) return true;
    this.money = next;
    this.log.unshift({ t: this.time.format(), amount: -n, label, key });
    this.changed();
    return true;
  }

  get exchangeOffer() { return this.sandbox ? null : exchangeOffer(this.mode, dateKey(this.time.today)); }

  exchange(direction: ExchangeDirection): boolean {
    const offer = this.exchangeOffer;
    if (!offer) return false;
    const next = exchangeBalance(this.money, this.euroCents, direction, offer.rates);
    if (!next) return false;
    const label = t(direction === 'buy' ? 'exchange.buyLog' : 'exchange.sellLog');
    const amount = exchangeQuote(direction, offer.rates) * (direction === 'buy' ? -1 : 1);
    this.money = next.czk;
    this.euroCents = next.euroCents;
    this.log.unshift({ t: this.time.format(), amount, label });
    this.changed();
    return true;
  }

  buyTicket(kind: Ticket['kind']): boolean {
    const def = TICKETS.find((t) => t.kind === kind);
    if (!def) return false;
    const now = this.now;
    const duration = def.minutes * 60;
    const until = now + duration;
    // PID: platnost běží od aktivace, jízdenky se proto nesčítají (SPP PID čl. III odst. 7).
    // Druhé klepnutí o pár sekund později by jinak strhlo peníze za prodloužení o ty sekundy.
    const covered = this.tickets.reduce((left, tk) => tk.until > now ? Math.max(left, tk.until) : left, 0);
    if (until - covered < duration * 0.1) {
      const left = this.ticketMinutes;
      this.hud.notify(left > 120 ? t('ticket.stillValidH', { h: Math.round(left / 60) }) : t('ticket.stillValidMin', { min: left }), 'bad');
      return false;
    }
    if (!this.spend(def.price, t(def.label))) { this.hud.notify(t('ticket.noMoney'), 'bad'); return false; }
    this.tickets = this.tickets.filter(tk => tk.until > now);
    this.tickets.push({ kind, until });
    this.hud.notify(t('ticket.bought', { label: t(def.label), price: formatKc(def.price) }), 'good');
    this.changed();
    return true;
  }

  hasValidTicket(mode?: 'funicular'): boolean {
    return this.tickets.some(tk => tk.until > this.now && (mode !== 'funicular' || tk.kind === '24h'));
  }

  get ticketMinutes(): number {
    const now = this.now;
    return Math.ceil(this.tickets.reduce((left, tk) => Math.max(left, tk.until - now), 0) / 60);
  }

  ticketLabel(): string {
    const left = this.ticketMinutes;
    if (!left) return t('ticket.none');
    return left > 120 ? t('ticket.leftH', { h: Math.round(left / 60) }) : t('ticket.leftMin', { min: left });
  }

  private changed(): void { for (const f of this.onChange) f(); }
}

/** Peněžní částka je konečná a nezáporná; do dluhu smí pouze vynucená platba. */
export function balanceAfter(balance: number, amount: number, kind: 'earn' | 'spend' | 'fine'): number | null {
  if (!Number.isFinite(amount) || amount < 0 || !Number.isFinite(balance)) return null;
  if (kind === 'spend' && balance < amount) return null;
  const next = kind === 'earn' ? balance + amount : balance - amount;
  return Number.isFinite(next) && (amount === 0 || next !== balance) ? next : null;
}
