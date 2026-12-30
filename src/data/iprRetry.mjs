/** Odstupy dalších pokusů po dočasné chybě sítě; poslední se opakuje, dokud se síť neobnoví. */
export const IPR_RETRY_MS = Object.freeze([1500, 3500, 8000, 20000, 45000, 60000]);

/**
 * Odhad běhu jednoho pokusu pro čekání testu smoke: lhůta hlaviček a jedna lhůta nečinnosti (`ipr3d.ts`).
 * Není to mez: lhůta nečinnosti se s daty obnovuje a pokus může číst víc souborů po sobě.
 */
export const IPR_ATTEMPT_MS = 6000;

/** @param {number} attempt pořadí neúspěšného pokusu od nuly */
export const iprRetryDelay = attempt => IPR_RETRY_MS[Math.min(attempt, IPR_RETRY_MS.length - 1)];
