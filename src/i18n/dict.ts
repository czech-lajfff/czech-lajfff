// Slovníky po oblastech. Každá oblast má český (zdrojový) a anglický slovník se stejnými klíči;
// TypeScript (Mirror) hlídá úplnost, unit test navíc duplicity klíčů mezi oblastmi.
import type { Dict } from './core';
import * as ui from './strings/ui';
import * as transit from './strings/transit';
import * as attractions from './strings/attractions';
import * as mobility from './strings/mobility';
import * as guide from './strings/guide';
import * as city from './strings/city';
import * as soundCaptions from './strings/soundCaptions';
import * as god from './strings/god';
import * as ride from './strings/ride';
import * as flood from './strings/flood';
import * as hero from './strings/hero';
import * as law from './strings/law';
import * as sports from './strings/sports';
import * as ballSports from './strings/ballSports';
import * as progression from './strings/progression';
import * as racing from './strings/racing';
import * as missions from './strings/missions';
import * as leisure from './strings/leisure';
import * as needs from './strings/needs';
import * as autoLife from './strings/autoLife';
import * as drone from './strings/drone';
import * as benchmark from './strings/benchmark';

export const AREAS = { ui, transit, attractions, mobility, city, guide, soundCaptions, god, flood, hero, law, sports, progression, missions, leisure, needs, autoLife, ballSports, drone, benchmark, racing, ride } as const;

export const cs = { ...ui.cs, ...transit.cs, ...attractions.cs, ...mobility.cs, ...city.cs, ...guide.cs, ...soundCaptions.cs, ...god.cs, ...flood.cs, ...hero.cs, ...law.cs, ...sports.cs, ...progression.cs, ...missions.cs, ...leisure.cs, ...needs.cs, ...autoLife.cs, ...ballSports.cs, ...drone.cs, ...benchmark.cs, ...racing.cs, ...ride.cs };
export const en: Record<keyof typeof cs, Dict[string]> = { ...ui.en, ...transit.en, ...attractions.en, ...mobility.en, ...city.en, ...guide.en, ...soundCaptions.en, ...god.en, ...flood.en, ...hero.en, ...law.en, ...sports.en, ...progression.en, ...missions.en, ...leisure.en, ...needs.en, ...autoLife.en, ...ballSports.en, ...drone.en, ...benchmark.en, ...racing.en, ...ride.en };
export type TKey = keyof typeof cs;
