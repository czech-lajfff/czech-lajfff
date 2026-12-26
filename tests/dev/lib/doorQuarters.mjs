import { toLocal } from '../../../tools/lib/proj.mjs';

const QUARTER_CENTERS = {
  'stare-mesto': [50.0875, 14.4213],
  'nove-mesto': [50.0800, 14.4250],
  'josefov': [50.0900, 14.4185],
  'mala-strana': [50.0880, 14.4040],
  'hradcany': [50.0900, 14.3970],
  'smichov': [50.0730, 14.4050],
  'vinohrady': [50.0750, 14.4400],
  'zizkov': [50.0840, 14.4530],
  'karlin': [50.0930, 14.4470],
  'holesovice': [50.1020, 14.4320],
  'letna': [50.0980, 14.4200],
  'dejvice': [50.1010, 14.3950],
  'bubenec': [50.1030, 14.4050],
  'troja': [50.1120, 14.4150],
  'liben': [50.1050, 14.4700],
  'vysocany': [50.1100, 14.5000],
  'nusle': [50.0650, 14.4400],
  'vysehrad': [50.0640, 14.4180],
  'podoli': [50.0600, 14.4250],
  'vrsovice': [50.0700, 14.4600],
  'brevnov': [50.0850, 14.3700],
};
export const QUARTERS = Object.entries(QUARTER_CENTERS).map(([name, [lat, lon]]) => {
  const [x, z] = toLocal(lat, lon);
  return { name, x, z };
});
export const nearestQuarter = (x, z) => QUARTERS.reduce((best, q) =>
  Math.hypot(x - q.x, z - q.z) < Math.hypot(x - best.x, z - best.z) ? q : best).name;
