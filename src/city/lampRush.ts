// Přednost lamp po skoku: přesun na jiné místo (metro, taxi, let, záběr z jiné čtvrti) přivede hráče tam, kde lampy ještě
// nestojí. Krátce po něm se rozmisťují každý snímek a dlaždice u hráče dostanou víc času.

/** posun mezi snímky (m), který nejde ujet ani uletět (letadlo při dlouhém snímku kolem 50 m) */
const JUMP_M = 80;
/** nejdelší doba přednosti (ms): dlaždice se po skoku teprve načítají */
const RUSH_MS = 8000;

/** `near` = u hráče stojí načtená dlaždice bez lamp, `rest` = chybějí jen vzdálenější */
export type Rush = 'near' | 'rest' | null;
interface Spot { x: number; z: number }

export class LampRush {
  private at: Spot | null = null;
  private until = 0;

  /** Volá se každý snímek venku. */
  update({ x, z }: Spot, now: number, lamps: { pending: number; missingNear(at: Spot): boolean }): Rush {
    if (!this.at || Math.hypot(x - this.at.x, z - this.at.z) > JUMP_M) this.until = now + RUSH_MS;
    this.at = { x, z };
    if (now >= this.until || !lamps.pending) return null;
    return lamps.missingNear(this.at) ? 'near' : 'rest';
  }
}

/** Čas lamp ve snímku po skoku (ms); `left` = zbytek snímku do periody 60 Hz, `covered` = obraz kryje zatmívačka. */
export function rushBudget(rush: Rush, left: number, covered: boolean): number {
  if (rush === 'rest') return Math.min(2, left);
  return covered ? 12 : Math.max(5, left);
}
