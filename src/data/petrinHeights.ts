// Výšky trati lanovky na Petřín odečtené z ČÚZK DMR 5G (výřez po 0,5 m, 25. 12. 2026), © ČÚZK, CC BY 4.0. V souborech z OpenStreetMap
// nejsou. Metry nad hladinou hry; `s` = metry trati v osách `petrinAt` (world/petrinCut.ts).

/** Od mostu u Nebozízku až do horní stanice drží trať jednu přímku: bod na ní a největší skutečný sklon (DPP: 296 ‰). */
export const PETRIN_LINE = { s: 422.8, y: 121.95, grade: 0.296 } as const;
/** horní opěra mostu: v DMR tu na 360.–366. metru skokem začíná těleso trati */
export const PETRIN_BRIDGE_TOP = 364;
export const petrinLine = (s: number): number => PETRIN_LINE.y + PETRIN_LINE.grade * (s - PETRIN_LINE.s);
