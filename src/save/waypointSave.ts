// Uložení cíle, který si hráč zvolil sám. Souřadnice berou z uložení, druh a id jen k popisku.
import { LANDMARKS } from '../data/landmarks';
import { entranceLabel, selectEntrance, MISSION_ENTRANCES } from '../missions/entranceAccess';
import { t, type TKey } from '../i18n';
import type { Waypoint } from '../activities/Activities';
import type { SavedWaypoint } from './Save';

const KINDS = new Set(['custom', 'landmark', 'station', 'service', 'duty', 'named', 'entrance']);
const DUTY = new Set(['fire', 'ambulance', 'police']);
const ENTRANCES = new Set(['tyn']);

export function saveChosenWaypoint(point: Waypoint | null): SavedWaypoint | undefined {
  if (!point || point.origin !== 'player' || !point.pick || !Number.isFinite(point.x) || !Number.isFinite(point.z)) return undefined;
  const named = point.pick.kind === 'named' || point.pick.kind === 'service';
  const name = named ? point.label.trim() : '';
  if (named && (!name || name.length > 160)) return undefined;
  return {
    kind: point.pick.kind,
    id: 'id' in point.pick ? point.pick.id : '',
    x: point.x, z: point.z,
    ...(point.walk ? { walk: true as const } : {}),
    ...(point.keep ? { keep: true as const } : {}),
    ...(name ? { name } : {}),
    ...(point.arrival ? { arrival: point.arrival } : {}),
  };
}

export function readChosenWaypoint(v: unknown, inside: (x: number, z: number) => boolean): SavedWaypoint | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const raw = v as Record<string, unknown>;
  if (typeof raw.kind !== 'string' || !KINDS.has(raw.kind)) return undefined;
  if (typeof raw.x !== 'number' || typeof raw.z !== 'number' || !Number.isFinite(raw.x) || !Number.isFinite(raw.z)) return undefined;
  if (!inside(raw.x, raw.z)) return undefined;
  const id = typeof raw.id === 'string' ? raw.id : '';
  if (raw.kind !== 'custom' && raw.kind !== 'named' && (!id || id.length > 80)) return undefined;
  if (raw.kind === 'duty' && !DUTY.has(id)) return undefined;
  if (raw.kind === 'entrance' && !ENTRANCES.has(id)) return undefined;
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  if ((raw.kind === 'named' || raw.kind === 'service') && (!name || name.length > 160)) return undefined;
  const arrival = typeof raw.arrival === 'string' && raw.arrival.trim() && raw.arrival.length <= 200 ? raw.arrival : undefined;
  return {
    kind: raw.kind as SavedWaypoint['kind'], id, x: raw.x, z: raw.z,
    ...(raw.walk === true ? { walk: true as const } : {}),
    ...(raw.keep === true ? { keep: true as const } : {}),
    ...(name ? { name } : {}),
    ...(arrival ? { arrival } : {}),
  };
}

export function restoreChosenWaypoint(
  saved: SavedWaypoint,
  service: (id: string) => Waypoint | null,
  station: (id: string) => { x: number; z: number; name: string } | null,
): Waypoint | null {
  if (saved.kind === 'custom') {
    return { x: saved.x, z: saved.z, origin: 'player', pick: { kind: 'custom' }, get label() { return t('map.customTarget'); } };
  }
  if (saved.kind === 'landmark') {
    const landmark = LANDMARKS.find(item => item.id === saved.id);
    if (!landmark) return null;
    return { x: saved.x, z: saved.z, origin: 'player', pick: { kind: 'landmark', id: landmark.id }, get label() { return landmark.name; } };
  }
  if (saved.kind === 'station') {
    const stop = station(saved.id);
    if (!stop) return null;
    return { x: saved.x, z: saved.z, origin: 'player', pick: { kind: 'station', id: saved.id }, get label() { return stop.name; } };
  }
  if (saved.kind === 'service') {
    const name = saved.name ?? '';
    return {
      x: saved.x, z: saved.z, origin: 'player', pick: { kind: 'service', id: saved.id },
      ...(saved.walk ? { walk: true as const } : {}),
      ...(saved.keep ? { keep: true as const } : {}),
      get label() { return service(saved.id)?.label ?? name; },
      get mapLabel() { return service(saved.id)?.mapLabel; },
      get arrival() { return service(saved.id)?.arrival ?? saved.arrival; },
    };
  }
  if (saved.kind === 'duty') {
    if (!DUTY.has(saved.id)) return null;
    const key = `duty.${saved.id}` as TKey;
    return { x: saved.x, z: saved.z, origin: 'player', pick: { kind: 'duty', id: saved.id }, get label() { return t(key); } };
  }
  if (saved.kind === 'entrance') {
    if (saved.id !== 'tyn') return null;
    const entrance = selectEntrance(MISSION_ENTRANCES, 'tyn');
    if (!entrance) return null;
    return {
      x: saved.x, z: saved.z, origin: 'player', pick: { kind: 'entrance', id: 'tyn' },
      walk: true, keep: true,
      get label() { return entranceLabel('tyn', entrance.state); },
      get arrival() { return t('interior.church'); },
    };
  }
  if (saved.kind === 'named') {
    const name = saved.name ?? '';
    if (!name) return null;
    return {
      x: saved.x, z: saved.z, origin: 'player', pick: { kind: 'named' },
      ...(saved.walk ? { walk: true as const } : {}),
      ...(saved.keep ? { keep: true as const } : {}),
      label: name,
      ...(saved.arrival ? { arrival: saved.arrival } : {}),
    };
  }
  return null;
}
