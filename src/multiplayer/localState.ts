// Co o sobě klient společné procházky posílá (#1226): převod hráče a jeho vozidla na celočíselný stav protokolu.
import type { AvatarState } from '../player/avatarPose';
import type { PlayerMode } from '../player/Player';
import type { MoveState } from '../player/moveState';
import type { VehicleKind } from '../vehicles/Vehicles';
import type { CarBody } from '../vehicles/carSpecs';
import { F, FIELDS, SPACES, clampState, packAngle, type NetState } from './protocol.mjs';

// Pořadí je součást protokolu: nové položky jen na konec. Nula znamená „nic“ (v pozici: člověk není venku k vidění).
export const POSES = ['', 'ground', 'air', 'swim', 'skate', 'roll', 'hardLand', 'sit'] as const satisfies readonly (AvatarState | '')[];
export const VEHICLES = ['', 'car', 'van', 'taxi', 'police', 'ambulance', 'responseVan', 'fire', 'ebike', 'cargoBike', 'escooter',
  'boat', 'paddle', 'kayak', 'paddleboard', 'rowboat', 'plane'] as const satisfies readonly (VehicleKind | '')[];
export const BODIES = ['', 'mpv', 'liftback', 'coupe', 'hatchback', 'sedan', 'estate', 'suv', 'van', 'taxi', 'ambulance', 'fire',
  'police', 'responseVan', 'wasteTruck'] as const satisfies readonly (CarBody | '')[];
export const FLAG = { braking: 1, left: 2, right: 4, night: 8, hazards: 16, raft: 32, kneeling: 64 } as const;

/** co stačí znát o hráči; Game to splňuje, testy podstrčí prostý objekt */
export interface LocalPlayer {
  pos: { x: number; y: number; z: number };
  heading: number; speed: number;
  mode: PlayerMode;
  swimming: boolean; skating: boolean; onGround: boolean;
  moveState: MoveState;
}
export interface LocalVehicle {
  kind: VehicleKind;
  carSpec: { body: CarBody } | null;
  pos: { x: number; y: number; z: number };
  heading: number; speed: number; pitch: number; lean: number; steerAngle: number;
  braking: boolean; blink: number; raft: boolean; kneeling: boolean;
  damage: { hazards: boolean };
  paint: { getHex(): number };
  /** letadlo má místo náklonů kvaternion */
  attitude?: { heading: number; pitch: number; roll: number };
}

function footPose(p: LocalPlayer): (typeof POSES)[number] {
  if (p.mode === 'transit' || p.mode === 'cutscene' || p.mode === 'interior') return '';
  return p.swimming ? 'swim' : p.skating ? 'skate' : p.moveState === 'roll' || p.moveState === 'hardLand' ? p.moveState
    : p.onGround ? 'ground' : 'air';
}

/** Celočíselný stav bez časových údajů (ty doplní odesílač). `outdoors` = hráč je ve městě, ne v interiéru ani metru,
 *  `unit` = pořadové číslo řízeného vozidla. */
export function localState(player: LocalPlayer, vehicle: LocalVehicle | null, outdoors: boolean, night: boolean, unit = 0): NetState {
  const s = new Array<number>(FIELDS.length).fill(0);
  if (!outdoors) return s; // z interiéru se poloha neposílá: má vlastní souřadnice a ostatním do ní nic není
  const v = player.mode === 'vehicle' ? vehicle : null, at = v ?? player;
  const pose = v ? 'sit' : footPose(player);
  if (!pose) return s;
  s[F.space] = SPACES.indexOf('city');
  s[F.x] = at.pos.x * 100; s[F.y] = at.pos.y * 100; s[F.z] = at.pos.z * 100;
  s[F.heading] = packAngle(v?.attitude?.heading ?? at.heading);
  s[F.speed] = at.speed * 100;
  s[F.pose] = POSES.indexOf(pose);
  if (v) {
    s[F.unit] = unit;
    s[F.vehicle] = VEHICLES.indexOf(v.kind);
    s[F.body] = v.carSpec ? BODIES.indexOf(v.carSpec.body) : 0;
    s[F.paint] = v.paint.getHex();
    s[F.pitch] = (v.attitude?.pitch ?? v.pitch) * 1000;
    s[F.roll] = (v.attitude?.roll ?? v.lean) * 1000;
    s[F.steer] = v.steerAngle * 1000;
    s[F.flags] = (v.braking ? FLAG.braking : 0) | (v.blink > 0 ? FLAG.left : v.blink < 0 ? FLAG.right : 0) | (night ? FLAG.night : 0)
      | (v.damage.hazards ? FLAG.hazards : 0) | (v.raft ? FLAG.raft : 0) | (v.kneeling ? FLAG.kneeling : 0);
  }
  return clampState(s);
}
