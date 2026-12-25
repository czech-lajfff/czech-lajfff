import { sampleGrid } from './regionBuild.mjs';
import { round1 } from './proj.mjs';

/** Převod kóty střechy do stávajícího formátu world (worker používá max(DMR) + h).
 * Nad dolní patou je tak roofAsl − min(DMR), nikoli tato výška navíc nad horní patou.
 * Každý detailní/LOD obrys se vzorkuje zvlášť, aby zjednodušení půdorysu neposunulo střechu.
 */
export function surveyedBuildingHeight(terrain, p, roofAsl) {
  let highFoot = -Infinity;
  for (let i = 0; i < p.length; i += 2) highFoot = Math.max(highFoot, sampleGrid(terrain, p[i], p[i + 1]));
  const h = round1(roofAsl - terrain.waterLevelAsl - highFoot);
  if (!Number.isFinite(h) || h <= 1 || h > 6553.5) throw new Error(`Kóta střechy ${roofAsl} m nelze převést proti DMR (h = ${h} m).`);
  return h;
}
