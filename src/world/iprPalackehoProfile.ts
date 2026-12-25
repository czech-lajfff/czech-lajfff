// Palackého most – Mosty 3D, Prah71, těleso 1000408. Datový podklad © IPR Praha, CC BY 4.0.
// https://geoportalpraha.cz/data-a-sluzby/otevrena-data
// Vybraná staničení a kóty (m Bpv) v řezu osou z palackehoLayout.ts, nikoli plášť mostu.
// Postup: docs/visuals/palackeho-most.md.

/** Středy šesti říčních pilířů na ose a líc smíchovské opěry. */
export const PALACKEHO_PIERS = [28.85, 61.75, 96.2, 132.25, 166.7, 202.25] as const;
export const PALACKEHO_ABUTMENT = 228.8;

// Spodní ze dvou horních ploch. Horní je o 1,1 m výš a odpovídá koruně zábradlí;
// tahle navazuje na DMR Palackého náměstí (196,1–196,6) a Janáčkova nábřeží (196,4–196,9).
export const PALACKEHO_SURVEY = [[96, 196.84], [133, 197.21], [166, 197.21], [203, 196.58]] as const;

/** Polovina šířky mostovky. */
export const PALACKEHO_HALF_WIDTH = 7.35;
