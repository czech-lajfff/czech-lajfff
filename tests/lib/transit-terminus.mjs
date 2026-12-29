import { waitInSim } from './sim-wait.mjs';

export async function waitForTerminus(page, last) {
  // Po posledním stání (tramvaj 14 s) může ještě zbývat kus trati.
  // Při neúspěšném výstupu se vůz vrátí na začátek i s cestujícím.
  const arrival = await waitInSim(page, (last) => {
    const c = window.game.transitSys.riding;
    if (!c) return { early: true };
    return c.stoppedAt === last && c.dwell > 0 && { dwell: c.dwell, remaining: c.line.track.length - c.s };
  }, { sim: 60, arg: last });
  const result = arrival && !arrival.early && await waitInSim(page, (last) => {
    const c = window.game.transitSys.riding;
    if (!c) return 'vystoupil';
    return c.next <= last && 'novy-spoj';
  }, { arg: last, sim: arrival.dwell + 60 + Math.max(0, arrival.remaining) / 4 });
  return { arrival, result };
}
