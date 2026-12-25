import type { Job } from './types';
import { assembled } from './props';
import { chocks, crashedCar, debris, extinguisher, spreader } from './crashCar';
import { CrashScene } from './crashScene';

/**
 * Vyproštění po dopravní nehodě. Pořadí podle bojového řádu JPO, metodický list 2/D (docs/MISSION-FIRE.md):
 * ustavení vozu a protipožární opatření, přístup k zachraňovanému, vytvoření prostoru, vynesení a předání ZZS.
 * Délky kroků jsou odhad, list časy neuvádí.
 */
export const job: Job = {
  id: 'crash', name: 'tech.crash', unavailable: 'tech.unavailable', available: () => true, blocksRoad: true,
  steps: [
    { label: 'tech.stabilise', seconds: 120 },
    { label: 'tech.battery', seconds: 120 },
    { label: 'tech.glass', seconds: 120 },
    { label: 'tech.door', seconds: 300 },
    { label: 'tech.extricate', seconds: 120 },
    { label: 'tech.sweep', seconds: 180 },
  ],
  geometry(step) {
    const parts = [crashedCar(step > 3), ...debris(step > 2 ? 34 : 22)];
    if (step > 0) parts.push(...chocks(), ...extinguisher());
    if (step > 2) parts.push(...spreader());
    return assembled(parts);
  },
  scene: (...args) => new CrashScene(...args),
};
