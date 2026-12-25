// Adresa společné procházky (#1226): server a pozvánka. Čistá logika, úložiště i náhoda přicházejí zvenku.
//
// Pozvánka platí jako heslo, proto je za znakem #: tu část prohlížeč neposílá serveru stránky ani v hlavičce Referer,
// takže se nedostane do záznamů. Po načtení se z adresy odstraní a zůstane jen v paměti karty (sessionStorage).
import { cleanKey, cleanRoom, isPrivateRoom } from './protocol.mjs';

export const DEFAULT_SERVER = 'ws://localhost:8787';
const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]']);

/** Adresa serveru z odkazu. Jen tento počítač: cizí odkaz by jinak prozradil adresu IP komukoli. Jinak null. */
export function serverUrl(raw: string | null): string | null {
  try {
    const url = new URL(raw || DEFAULT_SERVER);
    return (url.protocol === 'ws:' || url.protocol === 'wss:') && LOCAL.has(url.hostname) && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}

/** `key` = vlastní skupina (klíč správce), `room` = kód skupiny, do které člověk vstupuje */
export type Invite = { key: string; room?: undefined } | { room: string; key?: undefined };
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
const KEY = 'prague-life-spolu-klic', ROOM = 'prague-life-spolu-skupina', OWN = 'prague-life-spolu-vlastni';

/** 128 náhodných bitů v zápisu hex */
export function newKey(random: (bytes: Uint8Array<ArrayBuffer>) => Uint8Array = (b) => crypto.getRandomValues(b)): string {
  return [...random(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** uloží pozvánku pro obnovení stránky v téže kartě */
export function keepInvite(store: Store | null, invite: Invite): void {
  try {
    store?.removeItem(KEY); store?.removeItem(ROOM); store?.removeItem(OWN);
    store?.setItem(invite.key ? KEY : ROOM, (invite.key ?? invite.room)!);
  } catch { /* zakázané úložiště: po obnovení stránky je potřeba odkaz znovu */ }
}

/** kód vlastní skupiny: správce, který si otevře svůj odkaz, tak nepřijde o klíč */
export function keepOwnRoom(store: Store | null, room: string): void {
  try { store?.setItem(OWN, room); } catch { /* zakázané úložiště */ }
}

/**
 * Do které skupiny jít: `?spolu#skupina=<kód>` = pozvánka, `?spolu=nova` = vlastní skupina, `?spolu=<krátký kód>` = místní
 * zkoušení bez správce, `?spolu` samotné = pokračovat podle paměti karty. Neplatná adresa = null.
 */
export function readInvite(url: URL, store: Store | null, key: () => string = newKey): Invite | null {
  const link = new URLSearchParams(url.hash.slice(1)).get('skupina'), code = url.searchParams.get('spolu') ?? '';
  let invite: Invite | null = null;
  let mine: string | null = null, theirs: string | null = null, own: string | null = null;
  try { mine = cleanKey(store?.getItem(KEY)); theirs = cleanRoom(store?.getItem(ROOM)); own = cleanRoom(store?.getItem(OWN)); } catch { /* zakázané úložiště */ }
  if (link !== null) {
    const room = cleanRoom(link);
    if (mine && room && room === own) return { key: mine };
    invite = room && isPrivateRoom(room) ? { room } : null;
  } else {
    if (code === 'nova') invite = { key: mine ?? key() };
    else if (code) {
      // skutečný kód do dotazu nepatří, zapsal by se do záznamů serveru
      const room = cleanRoom(code);
      return room && !isPrivateRoom(room) ? { room } : null;
    } else invite = theirs ? { room: theirs } : mine ? { key: mine } : null;
  }
  // u vlastní skupiny se nic nemění: přepsání by smazalo její kód
  if (invite && !(mine && invite.key === mine)) keepInvite(store, invite);
  return invite;
}

/** běžná simulace z posledního uloženého postupu: táž adresa bez všeho, co patří ke skupině */
export function soloHref(href: string): string {
  const url = new URL(href);
  for (const k of ['spolu', 'jmeno', 'server']) url.searchParams.delete(k);
  url.hash = '';
  return url.href;
}

/** odkaz pro přátele; z adresy stránky převezme jen server */
export function inviteLink(href: string, room: string): string {
  const url = new URL(href), server = url.searchParams.get('server');
  url.search = '';
  url.searchParams.set('spolu', '');
  if (server) url.searchParams.set('server', server);
  url.hash = `skupina=${room}`;
  return url.href;
}
