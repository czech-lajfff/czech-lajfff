// Poškozená jízda nesmí přenést část tržby ani vytvořit cestující bez cíle.
import { inPositionLimit } from '../geo/limits';
import type { DrivingLoss } from '../missions/rating';
import type { TaxiKind } from '../activities/taxiDispatch';
import { TAXI, estimateFare, type MeterState } from '../activities/taxiMeter';

type Point = { x: number; z: number };
export interface TaxiRide {
  kind: TaxiKind;
  pickup: Point;
  stops: (Point & { name: string })[];
  metres: number;
  agreed: number;
  transfer: boolean;
  vehicle: Point & { own: boolean; y: number; h: number };
  seeds: number[];
  /** Během nástupu může část rodiny už sedět. Pořadí odpovídá seeds. */
  seated?: boolean[];
  atStand?: boolean;
  boardingSide?: -1 | 1;
  loading: number;
  step: number;
  clock: number;
  deadline?: number;
  loss: DrivingLoss;
  meter: MeterState;
}

const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const num = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && v >= min && v <= max;
const count = (v: unknown, max: number): v is number => num(v, 0, max) && Number.isInteger(v);
const point = (p: unknown): p is Point & Record<string, unknown> => object(p) && inPositionLimit(p.x, p.z);
const day = 86400;

export function readTaxiRide(r: unknown): TaxiRide | undefined {
  if (!object(r) || !point(r.pickup) || !Array.isArray(r.stops) || !num(r.metres, 1, 100000) ||
      !count(r.agreed, 5000) || typeof r.transfer !== 'boolean') return;
  // Sazby se mohou mezi vydáními změnit. Sjednanou cenu zpětně nepřepočítáváme.
  const today = estimateFare(r.metres);
  if (!num(r.agreed, today / 2, today * 2)) return;
  const { kind, vehicle: v, meter: m, loss: l, step, clock, deadline, loading, seeds } = r;
  if (kind !== 'tour' && kind !== 'family' && kind !== 'plain' && kind !== 'hurry') return;
  if (kind === 'tour' ? r.stops.length < 2 || r.stops.length > 4 : r.stops.length !== 1) return;
  if (!point(v) || !num(v.y, -50, 1000) || !num(v.h, -Math.PI, Math.PI) || typeof v.own !== 'boolean' ||
      (r.transfer && (kind !== 'family' || v.own)) || !count(step, r.stops.length) || !num(clock, 0, day)) return;
  if (kind === 'hurry' && step ? !num(deadline, 0, clock + r.metres / 8 + 45) : deadline !== undefined) return;
  if (!Array.isArray(seeds) || seeds.length !== (kind === 'family' ? 3 : 1) || !seeds.every(s => count(s, 999999999)) ||
      !num(loading, 0, kind === 'family' && !step ? 6 : 0)) return;
  const { seated, atStand, boardingSide } = r;
  if (boardingSide !== undefined && boardingSide !== -1 && boardingSide !== 1) return;
  if (atStand !== undefined && typeof atStand !== 'boolean') return;
  if (seated !== undefined && (!Array.isArray(seated) || seated.length !== seeds.length ||
      !seated.every(s => typeof s === 'boolean') || (step && !seated.every(Boolean)) || (loading && seated.some(Boolean)))) return;
  const pickup = { x: r.pickup.x, z: r.pickup.z }, stops: TaxiRide['stops'] = [];
  let previous = pickup;
  for (const s of r.stops) {
    if (!point(s) || typeof s.name !== 'string' || !s.name.trim() || s.name.length > 120 || /[<>\u0000-\u001f]/.test(s.name) ||
        Math.hypot(s.x - previous.x, s.z - previous.z) > 25000) return;
    stops.push({ x: s.x, z: s.z, name: s.name });
    previous = s;
  }
  if (!object(l) || !count(l.roughEvents, 10000) || !count(l.impacts, 10000) || !count(l.redLights, 10000) ||
      !num(l.vehicleDamage, 0, 1e7) || !num(l.propertyDamage, 0, 1e7)) return;
  if (!object(m) || !num(m.metres, 0, 500000) || !num(m.wait, 0, day) ||
      !count(m.rough, 10000) || typeof m.crash !== 'boolean' || (!step && (m.metres || m.wait || m.rough || m.crash))) return;
  const expected = TAXI.start + m.metres * TAXI.km / 1000 + m.wait * TAXI.minute / 60;
  // Před nástupem taxametr ještě neběží. Za jízdy uchováme i zlomky koruny.
  const charge = step ? m.charge : TAXI.start;
  if (!num(charge, expected / 2, Math.min(50000, expected * 2))) return;
  return { kind, pickup, stops, metres: r.metres, agreed: r.agreed, transfer: r.transfer, seeds: [...seeds], loading,
    ...(boardingSide ? { boardingSide } : {}),
    ...(seated ? { seated: [...seated] } : {}), ...(atStand !== undefined ? { atStand } : {}),
    step, clock, ...(typeof deadline === 'number' ? { deadline } : {}),
    vehicle: { own: v.own, x: v.x, y: v.y, z: v.z, h: v.h },
    meter: { metres: m.metres, wait: m.wait, charge, rough: m.rough, crash: m.crash },
    loss: { roughEvents: l.roughEvents, impacts: l.impacts, redLights: l.redLights, vehicleDamage: l.vehicleDamage, propertyDamage: l.propertyDamage } };
}
