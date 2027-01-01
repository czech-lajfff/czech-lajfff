import type { LandmarkArea } from './landmarkQueue';

/** déle než tohle se u cíle na dlaždice památek nečeká (ms) */
const SITE_WAIT_MS = 2000;
/** dlaždice, na které čeká první obraz po přesunu (`Game.preparingStreet`); přednost je nesmí odsunout */
const FIRST_VIEW_RADIUS = 110;

/**
 * Dlaždice pro blízké památky: ať stojí, než se obraz odkryje. Skončí, jakmile jsou tu, při náhradní dlaždici
 * a nejpozději po `SITE_WAIT_MS`; `prepareSite` pak postaví, co se dá.
 */
async function waitForSites(world: Parameters<typeof waitForTravel>[0], x: number, z: number, sites: readonly LandmarkArea[]): Promise<void> {
  const start = performance.now();
  while (!sites.every(s => world.travelReady(s.x, s.z, s.radius)) && !sites.some(s => world.travelFailed(s.x, s.z, s.radius))
    && performance.now() - start < SITE_WAIT_MS) {
    world.update(x, z, 8);
    await new Promise(resolve => setTimeout(resolve, 30));
  }
}

/** Wait for safe destination tiles; retry placeholders are not safe for travel. */
export async function waitForTravel(world: {
  travelReady(x: number, z: number, radius: number): boolean;
  travelFailed(x: number, z: number, radius: number): boolean;
  update(x: number, z: number, budget: number): void;
  /** co se má u cíle stáhnout, než bude vidět; `undefined` = nic */
  travelExtra?(x: number, z: number): Promise<unknown> | undefined;
  prepareSite?(x: number, z: number): void;
  /** památky u cíle, které čekají na dlaždice; `undefined` nebo prázdné = nečeká se */
  waitingSites?(x: number, z: number): readonly LandmarkArea[];
  prioritize?(areas: readonly LandmarkArea[]): () => void;
}, x: number, z: number, radius: number): Promise<boolean> {
  const start = performance.now();
  // Cíl se ověřuje po každém čekání: jiné `pinFocus` mohlo stream přesměrovat a jeho dlaždice uvolnit.
  const arrived = async () => {
    while (!world.travelReady(x, z, radius)) {
      if (world.travelFailed(x, z, radius) || performance.now() - start >= 60_000) return false;
      world.update(x, z, 8);
      await new Promise(resolve => setTimeout(resolve, 30));
    }
    return true;
  };
  // Přednost od začátku: cíl i dlaždice blízkých památek se žádají dřív než ostatní okolí.
  const sites = world.waitingSites?.(x, z) ?? [];
  const release = sites.length ? world.prioritize?.([{ x, z, radius: Math.max(radius, FIRST_VIEW_RADIUS) }, ...sites]) : undefined;
  try {
    if (!await arrived()) return false;
    await waitForSites(world, x, z, sites);
    if (!await arrived()) return false;
  } finally { release?.(); }
  world.prepareSite?.(x, z);
  const extra = world.travelExtra?.(x, z);
  if (!extra) return true;
  // déle než 2 s se kvůli vzhledu nečeká
  await Promise.race([extra, new Promise(resolve => setTimeout(resolve, 2000))]);
  if (world.travelReady(x, z, radius)) return true;
  if (!await arrived()) return false;
  world.prepareSite?.(x, z);
  return true;
}
