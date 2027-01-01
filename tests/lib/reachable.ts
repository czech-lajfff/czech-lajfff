// Dá se na místo pádu dojít chůzí? Sonda staví postavu rovnou na trasu, takže může začít i za zábradlím.
import type { Player } from '../../src/player/Player';

const STEP = 0.3, REACH = 12;

/**
 * Prohledá okolí cíle po mřížce skutečnou chůzí postavy od `seeds` (místa, kam se člověk určitě dostane).
 * Vrací true, jakmile dojde k cíli ve stejné výšce.
 */
export function reachable(player: Player, goal: { x: number; z: number; y: number }, seeds: { x: number; z: number; y: number }[]): boolean {
  const key = (x: number, z: number, y: number) => `${Math.round(x / STEP)},${Math.round(z / STEP)},${Math.round(y)}`;
  const seen = new Set<string>(), open: { x: number; z: number; y: number; d: number }[] = [];
  const add = (x: number, z: number, y: number) => {
    const k = key(x, z, y), d = Math.hypot(x - goal.x, z - goal.z);
    if (d > REACH || seen.has(k)) return false;
    seen.add(k);
    open.push({ x, z, y, d });
    return d <= STEP && Math.abs(y - goal.y) < 0.5;
  };
  for (const s of seeds) if (add(s.x, s.z, s.y)) return true;
  while (open.length) {
    let best = 0;
    for (let i = 1; i < open.length; i++) if (open[i].d < open[best].d) best = i;
    const from = open[best];
    open[best] = open[open.length - 1];
    open.pop();
    for (let i = 0; i < 8; i++) {
      const tx = from.x + Math.cos(i * Math.PI / 4) * STEP, tz = from.z + Math.sin(i * Math.PI / 4) * STEP;
      if (seen.has(key(tx, tz, from.y))) continue;
      player.spawn(from.x, from.z, 0, from.y);
      // Dojít až k uzlu mřížky: kdyby krok skončil dřív (asi 0,21 m), zaokrouhlí se zpět na výchozí buňku a hledání se nerozroste.
      for (let n = 0, left = STEP; n < 12 && left > 0.04; n++) {
        player.update(0.05, Math.atan2(tx - player.pos.x, tz - player.pos.z));
        const now = Math.hypot(player.pos.x - tx, player.pos.z - tz);
        if (now > left) break; // přešel cíl, nebo ho něco odtlačuje
        left = now;
        // cíl u hrany (odkud se padá) leží mimo uzly mřížky: stačí kolem něj projít
        if (player.onGround && Math.hypot(player.pos.x - goal.x, player.pos.z - goal.z) <= STEP && Math.abs(player.pos.y - goal.y) < 0.5) return true;
      }
      // jen krok, který opravdu došel a nespadl
      if (Math.hypot(player.pos.x - tx, player.pos.z - tz) < 0.2 && player.onGround && Math.abs(player.pos.y - from.y) < 0.5
        && add(player.pos.x, player.pos.z, player.pos.y)) return true;
    }
  }
  return false;
}
