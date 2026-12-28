/**
 * Pomalý snímek v režimu Auto: `active` je true, dokud procesor dlouhodobě nestíhá 30 FPS (core/autoQuality.ts).
 * Systémy podle něj smějí zlevnit práci za snímek, např. vzdálené objekty počítat každý druhý snímek s dopočtem.
 * Bez režimu Auto je vždy false. Zapisuje jen Game, a to jen při změně.
 */
export const slowFrame = { active: false };
