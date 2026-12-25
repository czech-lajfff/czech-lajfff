/** Náhrobek Václava I. v ose kostela: střed, půlka délky (podél z) a šířky. Leží v rovině dlažby, chodí se po něm a kolizi nemá v žádné úrovni. */
export const TOMB = { x: -15.265, z: -7.6, half: 1.35, wide: 0.68 } as const;
/** tmavý pás s nápisem uprostřed desky */
export const TOMB_PLATE = { half: 0.9, wide: 0.115 } as const;
/** rajský dvůr: pata stromu s poloměrem koruny a nízký kamenný prstenec; stojí na stejném místě ve všech úrovních */
export const TREE = { x: 1.15, z: -0.75, r: 3.25 } as const, RING = { x: -2.55, z: 2.45, r: 0.8, h: 0.42 } as const;
