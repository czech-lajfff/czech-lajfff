/** Wait for safe destination tiles; retry placeholders are not safe for travel. */
export async function waitForTravel(world: {
  travelReady(x: number, z: number, radius: number): boolean;
  travelFailed(x: number, z: number, radius: number): boolean;
  update(x: number, z: number, budget: number): void;
  /** co se má u cíle stáhnout, než bude vidět; `undefined` = nic */
  travelExtra?(x: number, z: number): Promise<unknown> | undefined;
}, x: number, z: number, radius: number): Promise<boolean> {
  const start = performance.now();
  while (!world.travelReady(x, z, radius)) {
    if (world.travelFailed(x, z, radius) || performance.now() - start >= 60_000) return false;
    world.update(x, z, 8);
    await new Promise(resolve => setTimeout(resolve, 30));
  }
  const extra = world.travelExtra?.(x, z);
  // déle než 2 s se kvůli vzhledu nečeká
  if (extra) await Promise.race([extra, new Promise(resolve => setTimeout(resolve, 2000))]);
  return true;
}
