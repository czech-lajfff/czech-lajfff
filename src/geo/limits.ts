// Společná mez poloh v uložených hrách a sdílených kódech (#1404). Praha sahá 20,4 km od počátku; rezerva je pro okolí.
// Čtení zahodí jen nesmysly. Jestli je na místě podrobné město, ví až načtený svět (`WorldStream.has`).
export const POSITION_LIMIT = 40_000;

export const inPositionLimit = (x: unknown, z: unknown): boolean => typeof x === 'number' && typeof z === 'number' &&
  Math.abs(x) <= POSITION_LIMIT && Math.abs(z) <= POSITION_LIMIT; // NaN neprojde
