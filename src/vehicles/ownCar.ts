import { pragueOffset } from '../core/GameTime';
import type { CarBody } from './carSpecs';
import { inPositionLimit } from '../geo/limits';

// Vstupní ceny českých ojetin, nikoli odhad hodnoty každého vozu (docs/VLASTNI-AUTO.md).
export const PRICES = { hatchback: 100000, estate: 115000, sedan: 155000, van: 190000, suv: 250000, coupe: 299900 } satisfies Partial<Record<CarBody, number>>;
export type OwnBody = keyof typeof PRICES;
export const isOwnBody = (v: unknown): v is OwnBody => typeof v === 'string' && Object.hasOwn(PRICES, v);
export interface OwnCarSave { body: OwnBody; x: number; z: number; y: number; h: number; tunnelId?: number; sinceAbs?: number; ticket: boolean; relocated?: boolean; stranded?: boolean; /** zapsaný v evidenci vozidel taxislužby */ taxi?: true }

export function readOwnCar(raw: unknown): OwnCarSave | undefined {
  if (!raw || typeof raw !== 'object') return;
  const { body, x, z, y, h, tunnelId, sinceAbs, since, ticket, relocated, stranded, taxi } = raw as OwnCarSave & { since?: number };
  if (!isOwnBody(body) || ![x,z,y,h].every(Number.isFinite) || Math.abs(y) > 500) return;
  if (!inPositionLimit(x, z)) return;
  return { body, x, z, y, h, ...(relocated === true ? { relocated: true } : stranded === true ? { stranded: true } : {}),
    tunnelId: typeof tunnelId === 'number' && Number.isSafeInteger(tunnelId) && tunnelId > 0 ? tunnelId : undefined,
    sinceAbs: validStamp(sinceAbs) ? sinceAbs : validStamp(since) ? legacyInstant(since) : undefined, ticket: ticket === true, ...(taxi === true ? { taxi } : {}) };
}

function validStamp(s: unknown): s is number {
  return typeof s === 'number' && Number.isFinite(s) && Math.abs(s) < 8e12;
}

// Starý slot ukládal místní čas. Při podzimní dvojznačnosti volíme pozdější
// okamžik, aby migrace nepřipsala neprokazatelnou hodinu parkování.
function legacyInstant(local: number): number {
  const offset = pragueOffset((local + 86400) * 1000) / 1000;
  const candidate = local - offset;
  return pragueOffset(candidate * 1000) / 1000 === offset ? candidate
    : local - pragueOffset((local - 86400) * 1000) / 1000;
}
