/** Nabídka prostředků režimu Jízda (#1809). Čistá data: jen to, co v simulaci opravdu jezdí. */
import type { VehicleKind } from '../vehicles/Vehicles';
import type { CarBody } from '../vehicles/carSpecs';
import type { TKey } from '../i18n/dict';

/** ovládání, a tím i nápověda v kartě */
export type RideControls = 'board' | 'cycle' | 'car' | 'boat' | 'paddle' | 'plane';

export const RIDE_GROUPS = ['bikes', 'cars', 'services', 'water', 'plane'] as const;
export type RideGroup = typeof RIDE_GROUPS[number];

export interface RideChoice {
  id: string;
  group: RideGroup;
  /** lak vozu, ať se od sebe karoserie poznají; stejný v náhledu i po nasednutí */
  paint?: string;
  name: TKey;
  controls: RideControls;
  /** bez `vehicle` jde o prkno nebo koloběžku (`board`) */
  vehicle?: VehicleKind;
  body?: CarBody;
  board?: 'skateboard' | 'scooter';
}

const car = (body: CarBody, name: TKey, paint: string): RideChoice => ({ id: body, group: 'cars', name, controls: 'car', vehicle: 'car', body, paint });
const own = (group: RideGroup, vehicle: VehicleKind, name: TKey, controls: RideControls, paint?: string): RideChoice => ({ id: vehicle, group, name, controls, vehicle, paint });

export const RIDE_CHOICES: readonly RideChoice[] = [
  { id: 'scooter', group: 'bikes', name: 'ride.scooter', controls: 'board', board: 'scooter' },
  { id: 'skateboard', group: 'bikes', name: 'ride.skateboard', controls: 'board', board: 'skateboard' },
  own('bikes', 'escooter', 'ride.escooter', 'cycle'),
  own('bikes', 'ebike', 'ride.ebike', 'cycle'),
  own('bikes', 'cargoBike', 'ride.cargoBike', 'cycle'),
  car('hatchback', 'god.body.hatchback', '#a8332f'), car('estate', 'god.body.estate', '#2f5f94'), car('sedan', 'god.body.sedan', '#b9bfc4'),
  car('liftback', 'god.body.liftback', '#4b5157'), car('coupe', 'god.body.coupe', '#e9e7e2'), car('mpv', 'god.body.mpv', '#3f6b52'), car('suv', 'god.body.suv', '#23272c'),
  own('cars', 'taxi', 'god.body.taxi', 'car'),
  own('cars', 'van', 'god.body.van', 'car', '#d8d5cc'),
  own('services', 'ambulance', 'god.body.ambulance', 'car'),
  own('services', 'fire', 'god.body.fire', 'car'),
  own('services', 'police', 'god.body.police', 'car'),
  own('services', 'responseVan', 'god.body.responseVan', 'car'),
  own('water', 'boat', 'ride.boat', 'boat'),
  own('water', 'paddle', 'ride.paddle', 'boat'),
  own('water', 'kayak', 'ride.kayak', 'paddle'),
  own('water', 'paddleboard', 'ride.paddleboard', 'paddle'),
  own('water', 'rowboat', 'ride.rowboat', 'paddle'),
  own('plane', 'plane', 'ride.plane', 'plane'),
];
