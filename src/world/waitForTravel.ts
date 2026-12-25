/** Wait for safe destination tiles; retry placeholders are not safe for travel. */
export async function waitForTravel(world: {
  travelReady(x: number, z: number, radius: number): boolean;
  travelFailed(x: number, z: number, radius: number): boolean;
  update(x: number, z: number, budget: number): void;
}, x: number, z: number, radius: number): Promise<boolean> {
  const start = performance.now();
  while (!world.travelReady(x, z, radius)) {
    if (world.travelFailed(x, z, radius) || performance.now() - start >= 60_000) return false;
    world.update(x, z, 8);
    await new Promise(resolve => setTimeout(resolve, 30));
  }
  return true;
}
