export interface WalkEvent { type: 'jump' | 'stuck' | 'timeout'; x: number; z: number; dy: number }
export type KnownWalk = [id: number, dir: number, lo: number, hi: number, events: WalkEvent[]];

function matches(old: WalkEvent, current: WalkEvent): boolean {
  // 80 cm je posun sondy po uváznutí. Událost v dalším kroku už je samostatná.
  if (old.type !== current.type || Math.hypot(old.x - current.x, old.z - current.z) >= 0.8) return false;
  if (old.type !== 'jump') return true;
  // Rozlišujeme výstup a pád. Povolíme jen numerickou odchylku do mikrometru.
  return Math.sign(old.dy) === Math.sign(current.dy) && Math.abs(current.dy) <= Math.abs(old.dy) + 1e-6;
}

/** Každá stará událost vysvětlí nejvýše jednu současnou. Při překryvu okolí
 * lze již spárovanou událost přesunout na jinou volnou shodu. */
export function compareEvents(known: WalkEvent[], current: WalkEvent[]) {
  const paired = new Map<number, WalkEvent>();
  function assign(event: WalkEvent, visited: Set<number>): boolean {
    for (let i = 0; i < known.length; i++) {
      if (visited.has(i) || !matches(known[i], event)) continue;
      visited.add(i);
      const previous = paired.get(i);
      if (previous && !assign(previous, visited)) continue;
      paired.set(i, event);
      return true;
    }
    return false;
  }
  const added = current.filter(event => !assign(event, new Set()));
  const removed = known.filter((_, i) => !paired.has(i));
  return { added, removed };
}
