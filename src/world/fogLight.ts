// Světla v mlze: auta, vzdálený provoz a lampy je vidět dál než domy, ale ne na jakoukoli vzdálenost.

/** světlo zmizí úplně v tomhle násobku dohledu (`fogFar`), domy už v jednom */
export const LIGHT_FOG_REACH = 2;

/** podíl světla ve vzdálenosti `depth`: do `far` klesne na `keep`, pak do dvojnásobku na nulu */
export function lightInFog(depth: number, near: number, far: number, keep: number): number {
  const s = (a: number, b: number): number => { const t = Math.min(1, Math.max(0, (depth - a) / (b - a))); return t * t * (3 - 2 * t); };
  return (1 - (1 - keep) * s(near, far)) * (1 - s(far, far * LIGHT_FOG_REACH));
}

/** totéž v GLSL. Za jasné noci je dohled přes 3,2 km, světla se kreslí blíž, a druhý činitel je proto přesně 1. */
export const lightInFogGLSL = (depth: string, keep: number): string =>
  `((1.0 - ${(1 - keep).toFixed(2)} * smoothstep(fogNear, fogFar, ${depth})) * (1.0 - smoothstep(fogFar, fogFar * ${LIGHT_FOG_REACH.toFixed(1)}, ${depth})))`;

/**
 * Letištní světla: do dohledu plná, zmizí v jeho `reach` násobku. Za jasna (dohled od 3,2 km) slábnou až za `fogFar + 1000`,
 * kde už končí i záběr kamery (`AirportSystem.adjustView`), takže se tam nemění nic.
 */
export function beaconInFog(depth: number, far: number, reach: number): number {
  const c = Math.min(1, Math.max(0, (far - 3000) / 200)), start = far + 1000 * c * c * (3 - 2 * c), t = Math.min(1, Math.max(0, (depth - start) / (far * reach - start)));
  return 1 - t * t * (3 - 2 * t);
}

export const beaconInFogGLSL = (depth: string, reach: string): string =>
  `(1.0 - smoothstep(fogFar + 1000.0 * smoothstep(3000.0, 3200.0, fogFar), fogFar * (${reach}), ${depth}))`;
