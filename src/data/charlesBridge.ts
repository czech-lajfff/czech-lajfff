// Karlův most: sochy a sousoší na parapetech, Bruncvík a plynové lucerny.
// Polohy z OpenStreetMap (© přispěvatelé OpenStreetMap, ODbL; uzly historic=memorial a highway=street_lamp
// s lamp_type=gaslight podél cesty „Karlův most“, staženo 3. 12. 2026). Na mostě stojí 30 soch a sousoší
// (prague.eu: většina z let 1706–1714) a svítí 37 plynových luceren (v adventu je od 16 h ručně rozsvěcí lampář).
//
// Sochy jsou ve hře obecné stylizované postavy (počet a uspořádání postav, ne podoba řezeb): originály jsou volná
// díla, kopie na mostě jsou věrné repliky. Obsazení `cast`: první znak hlavní postava (M muž, S starší muž, W žena),
// další znaky doprovod: m / s / w dospělý, c dítě v náručí hlavní postavy, a malá postava (anděl, dítě) vedle;
// u sousoší (group) velké písmeno = postava v plné velikosti, malé = o něco menší.

export type CharlesStatueKind =
  /** světec s doprovodem (hlavní postava uprostřed) */
  | 'saint'
  /** sousoší rovnocenných postav vedle sebe */
  | 'group'
  /** kříž s Kristem a dvěma postavami pod ním (sv. Kříž s Kalvárií) */
  | 'calvary'
  /** klečící světice u kříže, Kristus se k ní sklání (sv. Luitgarda) */
  | 'luitgarda'
  /** Panna Marie s mrtvým Kristem na klíně a postavy kolem (Pieta) */
  | 'pieta'
  /** sv. Jan Nepomucký: bronzová socha s křížem v náručí a svatozáří z pěti zlatých hvězd */
  | 'nepomuk'
  /** Bruncvík: rytíř se zlatým mečem na sloupu pod mostem u Kampy */
  | 'bruncvik';

export interface CharlesStatue {
  /** OSM uzel */
  id: number;
  name: string;
  lat: number;
  lon: number;
  kind: CharlesStatueKind;
  cast?: string;
  /** skála pod postavami (sousoší na skalním podstavci) */
  rock?: boolean;
}

export const CHARLES_STATUES: CharlesStatue[] = [
  { id: 1326652925, name: 'svatý Ivo', lat: 50.0861790, lon: 14.4131630, kind: 'saint', cast: 'Ma' },
  { id: 1326653642, name: 'svaté Barbora, Markéta a Alžběta', lat: 50.0862490, lon: 14.4127470, kind: 'group', cast: 'WWW' },
  { id: 1326653738, name: 'Pieta', lat: 50.0862890, lon: 14.4123370, kind: 'pieta', cast: 'Wm' },
  { id: 1326691541, name: 'svatý Josef', lat: 50.0863700, lon: 14.4119140, kind: 'saint', cast: 'Mc' },
  { id: 1326692838, name: 'svatý František Xaverský', lat: 50.0864160, lon: 14.4114890, kind: 'saint', cast: 'Mmm', rock: true },
  { id: 1326694419, name: 'svatý Kryštof', lat: 50.0864600, lon: 14.4110670, kind: 'saint', cast: 'Mc' },
  { id: 1326696034, name: 'svatý František Borgia', lat: 50.0865080, lon: 14.4106410, kind: 'saint', cast: 'Maa' },
  { id: 1326697443, name: 'svatá Ludmila', lat: 50.0865600, lon: 14.4102120, kind: 'saint', cast: 'Wa' },
  { id: 1326698533, name: 'svatý František Serafinský', lat: 50.0866140, lon: 14.4097900, kind: 'saint', cast: 'Maa' },
  { id: 1714896921, name: 'svatý Mikuláš Tolentinský', lat: 50.0867620, lon: 14.4089530, kind: 'saint', cast: 'Ma' },
  { id: 1714896919, name: 'svatá Luitgarda', lat: 50.0868480, lon: 14.4085200, kind: 'luitgarda', rock: true },
  { id: 1714896924, name: 'svatý Vojtěch', lat: 50.0869100, lon: 14.4081000, kind: 'saint', cast: 'M' },
  { id: 1326712565, name: 'svatí Jan z Mathy, Felix z Valois a Ivan', lat: 50.0869890, lon: 14.4076800, kind: 'group', cast: 'MMSm', rock: true },
  { id: 1326713041, name: 'svatý Václav', lat: 50.0870770, lon: 14.4073040, kind: 'saint', cast: 'M' },
  { id: 1326714464, name: 'Madona se svatým Bernardem', lat: 50.0863010, lon: 14.4132150, kind: 'saint', cast: 'Wcm' },
  { id: 1326744552, name: 'Madona se svatými Dominikem a Tomášem Akvinským', lat: 50.0863700, lon: 14.4127950, kind: 'saint', cast: 'Wcmm' },
  { id: 1326746379, name: 'svatý Kříž s Kalvárií', lat: 50.0864370, lon: 14.4123910, kind: 'calvary', cast: 'wm' },
  { id: 1326748501, name: 'svatá Anna', lat: 50.0864770, lon: 14.4119480, kind: 'saint', cast: 'Wcw' },
  { id: 1326750530, name: 'svatí Cyril a Metoděj', lat: 50.0865270, lon: 14.4115160, kind: 'group', cast: 'SMmw', rock: true },
  { id: 1326751694, name: 'svatý Jan Křtitel', lat: 50.0865770, lon: 14.4111010, kind: 'saint', cast: 'M' },
  { id: 1326752829, name: 'svatí Norbert, Václav a Zikmund', lat: 50.0866290, lon: 14.4106730, kind: 'group', cast: 'SMM' },
  { id: 1326769332, name: 'svatý Jan Nepomucký', lat: 50.0866800, lon: 14.4102490, kind: 'nepomuk' },
  { id: 1326770692, name: 'svatý Antonín Paduánský', lat: 50.0867120, lon: 14.4098200, kind: 'saint', cast: 'Mc' },
  { id: 1326772759, name: 'svatý Juda Tadeáš', lat: 50.0867840, lon: 14.4094200, kind: 'saint', cast: 'M' },
  { id: 4799904788, name: 'svatý Vincenc Ferrerský a svatý Prokop', lat: 50.0866840, lon: 14.4093780, kind: 'group', cast: 'MS', rock: true },
  { id: 1370412303, name: 'svatý Augustin', lat: 50.0868500, lon: 14.4089850, kind: 'saint', cast: 'Ma' },
  { id: 1714896917, name: 'svatý Kajetán', lat: 50.0869370, lon: 14.4085680, kind: 'saint', cast: 'Maa' },
  { id: 1714896915, name: 'svatý Filip Benicius', lat: 50.0870130, lon: 14.4081480, kind: 'saint', cast: 'M' },
  { id: 1714896926, name: 'svatý Vít', lat: 50.0870950, lon: 14.4077300, kind: 'saint', cast: 'M', rock: true },
  { id: 1326780320, name: 'svatý Salvátor se svatými Kosmou a Damiánem', lat: 50.0871790, lon: 14.4073530, kind: 'group', cast: 'MMM' },
  { id: 1346673301, name: 'Bruncvík', lat: 50.0866530, lon: 14.4093670, kind: 'bruncvik' },
];

/** plynové lucerny (OSM highway=street_lamp kolem mostu; hra si ponechá ty na parapetech, viz Landmarks.ts) */
export const CHARLES_LAMPS: [number, number][] = [
  [50.0872240, 14.4071323], [50.0870416, 14.4074781], [50.0871287, 14.4075256], [50.0869562, 14.4078875],
  [50.0870481, 14.4079290], [50.0868809, 14.4083270], [50.0869668, 14.4083557], [50.0867639, 14.4086521],
  [50.0867910, 14.4087244], [50.0867392, 14.4087664], [50.0868856, 14.4087679], [50.0867261, 14.4091623],
  [50.0868083, 14.4091931], [50.0868263, 14.4093815], [50.0866572, 14.4095903], [50.0867401, 14.4096202],
  [50.0866009, 14.4099954], [50.0866885, 14.4100226], [50.0865501, 14.4104287], [50.0866400, 14.4104494],
  [50.0864992, 14.4108609], [50.0865890, 14.4108964], [50.0864508, 14.4112801], [50.0865412, 14.4113069],
  [50.0864017, 14.4117025], [50.0864938, 14.4117264], [50.0863528, 14.4121213], [50.0864463, 14.4121451],
  [50.0862913, 14.4125617], [50.0863842, 14.4125907], [50.0862285, 14.4129604], [50.0863194, 14.4129926],
  [50.0861658, 14.4133507], [50.0862541, 14.4133710], [50.0862361, 14.4135540], [50.0861008, 14.4137471],
  [50.0861946, 14.4137840], [50.0861904, 14.4139988],
];

/**
 * Schodiště z Karlova mostu na Kampu (OSM highway=steps, cesty 93486560, 494691190, 93484478 a 494691188, každá
 * step_count 25): z paty na náměstí Na Kampě vedou na obě strany dolní ramena na podesty a od nich horní ramena
 * zpět k mostu, 50 schodů z Kampy na most. Ramena po dvojicích (dolní, horní), body [lat, lon].
 */
export const KAMPA_STAIRS: { from: [number, number]; to: [number, number]; steps: number }[] = [
  { from: [50.0867768, 14.4087245], to: [50.0868185, 14.4085287], steps: 25 },
  { from: [50.0868395, 14.4085395], to: [50.0867979, 14.4087340], steps: 25 },
  { from: [50.0867768, 14.4087245], to: [50.0867432, 14.4088821], steps: 25 },
  { from: [50.0867643, 14.4088930], to: [50.0867979, 14.4087340], steps: 25 },
];

/**
 * Severní zdi nájezdu u Staroměstské mostecké věže.
 * OpenStreetMap © přispěvatelé, ODbL: barrier=wall 1420959337 a 1420959338, uzly stažené 25. 12. 2026.
 * První uzel 1083674663 je nároží věže (budova 839278890). Mezi zdmi je zavřená branka
 * u pěšiny 26937453. Schody 253791778 na vyhlídku jsou na opačné straně věže.
 */
export const CHARLES_APPROACH_WALLS: { id: number; nodes: [number, number][] }[] = [
  { id: 1420959337, nodes: [[50.0862066, 14.4137014], [50.0861946, 14.4137840], [50.0861855, 14.4138470]] },
  { id: 1420959338, nodes: [[50.0861825, 14.4138744], [50.0861788, 14.4138991], [50.0861778, 14.4139257], [50.0861788, 14.4139445], [50.0861807, 14.4139611], [50.0861852, 14.4139807], [50.0861904, 14.4139988]] },
];

/**
 * Jižní pata Staroměstské mostecké věže v místních metrech.
 * OpenStreetMap © přispěvatelé, ODbL: budova 93479848, jihozápadní a jihovýchodní nároží.
 * Z fotografií z Vltavy (VltavaTour 3088, 3114) pata padá svislou kamennou zdí do vody.
 */
export const CHARLES_TOWER_SOUTH: [number, number][] = [[-557.30, 151.80], [-546.70, 154.70]];

/**
 * Říční hrana severní terasy Křižovnického náměstí v místních metrech.
 * Obrys z OSM square 19439710. Z věže (Wikimedia: Staroměstská mostecká věž a Křižovnické náměstí)
 * a z Vltavy je na hraně náměstí kovové zábradlí; na západní straně ústí schody 253791778.
 */
export const CHARLES_NORTH_TERRACE: [number, number][] = [
  [-543.20, 123.90], [-553.00, 121.80], [-557.10, 138.30], [-554.20, 138.70], [-554.40, 141.10],
];
