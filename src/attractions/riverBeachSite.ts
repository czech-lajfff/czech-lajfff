// Osy areálu Žlutých lázní; bez dalších závislostí, čte je i worker světa (lawns.ts).
/** Roh písčitého hřiště a jeho osy: u proti proudu podél řeky, v od řeky k nábřeží. */
export const ORIGIN_X = -532.4, ORIGIN_Z = 4197.6, U = [-0.335, 0.942] as const, V = [0.942, 0.335] as const;
export const SAND = { u: 61.9, v: 23.6 } as const;
export const beachPoint = (u: number, v: number) => ({ x: ORIGIN_X + U[0] * u + V[0] * v, z: ORIGIN_Z + U[1] * u + V[1] * v });
