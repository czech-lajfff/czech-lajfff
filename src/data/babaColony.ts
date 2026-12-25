/**
 * 33 vil výstavní kolonie Baba (1932–36): cesty OSM s názvem vily a kategorií „(Baba)“ na Wikimedia Commons, u vily Špíšek jen
 * s názvem. Všechny jsou funkcionalistické s plochou střechou.
 */
export const BABA_VILLAS: ReadonlySet<number> = new Set([
  51299622, 51299625, 51300527, 51300529, 51300530, 51300531, 51300533, 51300574, 51300576, 51300600, 51300601,
  51300603, 51300604, 51300605, 51300606, 51300607, 51300650, 51300654, 51304556, 51304557, 51304562, 51757800,
  51757832, 51757834, 127519364, 127519676, 127519832, 127519841, 127519843, 127519863, 127519872, 127519874, 127519884,
]);

/** Tři sousední domy bez kóty, kterým OSM dává taky jen jedno podlaží. */
const NEIGHBOURS: ReadonlySet<number> = new Set([51300651, 51304561, 127519369]);

/** ODHAD výšky (m) domů bez kóty: medián vil kolonie s kótou střechy, viz docs/VYSKY-IPR.md. Změřená kóta má vždy přednost. */
export const BABA_ESTIMATED_HEIGHT = 9.1;
/** Vily, kterým OSM dává 15,2, 17,8 a 20 m, výrazně víc než změřeným vilám kolem; hodnotu nahrazuje odhad. */
const TOO_TALL: ReadonlySet<number> = new Set([127519676, 127519872, 51304562]);

/** Jen domy s obecnou výškou jednoho podlaží (4,3 m) a tři vily výše; jiná hodnota z OSM zůstává. */
export const babaEstimate = (id: number, osmHeight: number): number | undefined =>
  TOO_TALL.has(id) || osmHeight < 5 && (BABA_VILLAS.has(id) || NEIGHBOURS.has(id)) ? BABA_ESTIMATED_HEIGHT : undefined;
