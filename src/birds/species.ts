// Ptáci pro Ptačí perspektivu (#1806). Hmotnosti, rozměry a rychlosti se zdroji a odhady: docs/PTACI.md.

export type BirdId = 'peregrine' | 'swift' | 'kestrel';

export interface BirdSpec {
  id: BirdId;
  /** kg */ mass: number;
  /** rozpětí (m) a plocha křídel (m²) */ span: number; area: number;
  /** délka těla (m) */ length: number;
  /** odporová plocha těla se složenými křídly (m²), dává mezní rychlost střemhlav */ bodyDrag: number;
  /** profilový odpor rozevřených křídel */ wingDrag: number;
  /** největší součinitel vztlaku */ liftMax: number;
  /** mez přetížení při vybrání */ gMax: number;
  /** rychlost klidného klouzání (m/s) */ trim: number;
  /** výkon mávání (W) a největší tah jako násobek tíhy */ power: number; thrust: number;
  /** největší náklon (rad) a rychlost klonění (rad/s) */ bank: number; roll: number;
  /** umí se třepotat na místě */ hover: boolean;
}

export const BIRDS: Readonly<Record<BirdId, BirdSpec>> = {
  peregrine: { id: 'peregrine', mass: 0.789, span: 1.02, area: 0.1257, length: 0.45, bodyDrag: 0.0014, wingDrag: 0.033, liftMax: 1.5, gMax: 9, trim: 13, power: 60, thrust: 0.6, bank: 1.3, roll: 4, hover: false },
  swift: { id: 'swift', mass: 0.038, span: 0.4, area: 0.0168, length: 0.17, bodyDrag: 0.0003, wingDrag: 0.025, liftMax: 1.5, gMax: 8, trim: 9.5, power: 3.5, thrust: 0.8, bank: 1.4, roll: 8, hover: false },
  kestrel: { id: 'kestrel', mass: 0.203, span: 0.73, area: 0.0708, length: 0.34, bodyDrag: 0.002, wingDrag: 0.037, liftMax: 1.6, gMax: 6, trim: 9, power: 12, thrust: 1.1, bank: 1.2, roll: 4.5, hover: true },
};
