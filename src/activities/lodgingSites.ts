import { toLocal } from '../geo/proj';
import { tileOf, tileKey } from '../data/worldCodec.mjs';
import type { LodgingKind } from './lodgingLogic';

// Doložené POI, které dnešní export nezná (viz docs/UBYTOVANI.md). Bez jmen.
// Botel má dveře na břehu u nástupních schodů, nikoli uprostřed lodi.
const sites: [number, LodgingKind, number, number][] = [
  [270463983, 'botel', 50.0708503, 14.4109380],
  [2598483241, 'guest_house', 50.0859698, 14.4213557],
  [6461391959, 'apartment', 50.0796399, 14.4176487],
  // Pilot nabídky po čtvrtích, uzly tourism=apartment ze snímku OSM 1. 12. 2026.
  [3416103237, 'apartment', 50.0780129, 14.4151616],
  [3726736987, 'apartment', 50.0777327, 14.4178832],
  [6638346676, 'apartment', 50.0788817, 14.4191412],
  [6258112685, 'apartment', 50.0851404, 14.4507815],
  [7027167785, 'apartment', 50.0852539, 14.4475924],
  [12792080101, 'apartment', 50.0836070, 14.4493304],
  [12197822388, 'apartment', 50.0777504, 14.4060257],
  [13755919301, 'apartment', 50.0758662, 14.4084347],
  [3346715592, 'camp_site', 50.1171782, 14.4271570],
];
export const LODGING_ENTRANCES = sites.map(([id, k, lat, lon]) => {
  const [px, pz] = toLocal(lat, lon);
  // Uzel kempu leží uvnitř domu. Stan a interakce jsou na trávníku za domem.
  const x = px + (k === 'camp_site' ? 6 : 0), z = pz + (k === 'camp_site' ? 12 : 0);
  return { id, k, x, z, name: undefined, tile: tileKey(...tileOf(x, z)) };
});
