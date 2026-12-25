// Co má postava Ultra na sobě navíc. Čistá logika bez three.js; Avatar ji používá i bez Ultra, proto je zvlášť od geometrie.
export interface UltraGear {
  /** pokrývka hlavy; vlasy pod ní přilehnou */
  head?: 'service' | 'helmet' | 'guard' | 'work' | 'fire';
  headColor?: string;
  /** oděv s reflexními pruhy: vesta (jen trup), celý (i rukávy a nohavice), nebo zásahový oblek se žlutým lemem pruhů */
  hivis?: 'vest' | 'full' | 'fire';
  /** dýchací přístroj na zádech a maska */
  breathing?: boolean;
  /** barva pracovních rukavic s prsty */
  workGloves?: string;
  /** služební výbava uniformy */
  duty?: 'police' | 'ambulance';
  /** hladké služební kalhoty místo sepraných džínů */
  uniform?: boolean;
  /** počet proužků hodnosti */
  rank?: number;
  lifeVest?: boolean;
  /** stejnokroj Hradní stráže */
  castle?: CastleUniform;
  gloves?: string;
  baton?: boolean;
}

/** Hradní stráž: světlý letní, tmavý po zbytek roku a plášť s kožešinovým límcem do mrazu */
export type CastleUniform = 'light' | 'dark' | 'coat';

export const gearKey = (g: UltraGear): string => JSON.stringify(g);

/** výstražná barva svršku (uniforma záchranářů a kolegů v misích), ne obyčejné žluté tričko */
export function isHivis(rgb: number): boolean { return (rgb >> 16) > 0xd0 && ((rgb >> 8) & 255) > 0xd0 && (rgb & 255) < 0x60; }
