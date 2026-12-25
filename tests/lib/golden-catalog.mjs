// Konstanty zlaté cesty (tests/dev/golden.mjs) převzaté z katalogu src/data/landmarks.ts.
// Produkční build nemá modul /src v prohlížeči k dispozici, proto se cíle opisují sem
// a shodu s katalogem (souřadnice, photo i vstupné) hlídá tests/unit/goldenCatalog.test.mjs.
import { toLocal } from '../../tools/lib/proj.mjs';

const target = (lat, lon, photo) => ({ lat, lon, photo, pos: toLocal(lat, lon) });

export const LANDMARKS = {
  orloj: target(50.08700, 14.42078, 300),
  prasna: target(50.08710, 14.42750, 200),
  tyn: target(50.08778, 14.42275, 250),
  'stm-vez': target(50.08627, 14.41385, 150),
  'karluv-most': target(50.08645, 14.41140, 300),
  petrin: target(50.08353, 14.39508, 300),
  vit: target(50.09088, 14.40050, 400),
};

export const PETRIN_TOWER_PRICE = 250;

export const landmarkTarget = (id) => {
  const lm = LANDMARKS[id];
  if (!lm) throw new Error(`Chybí cíl fotopasu v testu: ${id}`);
  return lm;
};

/** Střed horního ciferníku a místo na náměstí před jeho lícem. */
export function orlojTarget({ c: [x, z], a, origin }) {
  const dx = -Math.sin(a), dz = Math.cos(a);
  return {
    pos: [x + 1.08 * dx, z + 1.08 * dz, origin + 8.6],
    stand: [x + 22 * dx, z + 22 * dz],
  };
}

/** Přes page.evaluate funguje i nad sestavenou virtuální simulací. */
export async function placedOrloj(page) {
  const site = await page.evaluate(() => {
    const { site: { c, a }, origin } = window.game.landmarks.placed.get('orloj');
    return { c, a, origin };
  });
  return orlojTarget(site);
}
