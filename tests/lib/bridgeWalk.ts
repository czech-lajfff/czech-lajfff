import { cechApproaches } from '../../src/world/historicBridgeLayout';
import type { WalkEvent } from './bridgeWalkEvents';
import { Polyline } from '../../src/core/util';
import type { Input } from '../../src/core/Input';
import { Player } from '../../src/player/Player';
import type { Collision } from '../../src/world/Collision';

export interface WalkPath { id: number; line: Polyline; bridge: boolean; lo: number; hi: number }
export const walker = (collision: Collision) => new Player({
  axis: (_: string, key: string) => Number(key === 'KeyW'),
  isDown: () => false, pressed: () => false, takeEdges: () => [],
} as unknown as Input, collision);

/** Po uváznutí pokračujeme o 80 cm dál, aby nezmizely další závady téhož úseku. */
export function walk(player: Player, { id, line, bridge, lo, hi }: WalkPath, dir: number, report?: (fall: { x: number; z: number; y: number; landingX: number; landingZ: number; drop: number }, walked: number) => void) {
  const events: WalkEvent[] = [];
  const pos = player.pos, to = dir === 1 ? hi : lo;
  let best = dir === 1 ? lo : hi, slow = 0, steps = 0;
  let edge: { x: number; z: number; y: number } | undefined;
  // kde sonda postavu postavila; pád hned tam neříká, že se tam dá dojít
  let start = { x: 0, z: 0 };
  function spawn() {
    edge = undefined;
    const [x, z, h] = line.sample(best);
    start = { x, z };
    if (report) {
      // Na Karlově, Čechově a mostě Legií vede streetAt na spodní náplavku.
      // Pro horní chodníky použijeme stejné vazby jako kresba silnic.
      // Spojka 1249854717 vede na horní tramvajové nástupiště 141493877.
      const upper = id === 132415117 || id === 1249854717 || id === 250682927 || id === 250682929 || cechApproaches.has(id) || player.collision.bridges?.cech?.ids.has(id);
      const hint = upper ? player.collision.bridges.deckAt(x, z) : undefined;
      player.spawn(x, z, h + (dir < 0 ? Math.PI : 0), hint ?? player.collision.streetAt(x, z).y);
      return;
    }
    // V uzlu 1573170490 navazuje chodník Záběhlické na pěšinu 141873952.
    // Nad oběma je železnice 12241785. Infinity by sondu vysadilo na kolejích.
    const underRail = id === 143766529 && Math.hypot(x - 4125.4, z - 3489.5) < 0.1;
    // Spodní nástup krytých schodů leží pod lávkou 303049012. Opačný směr začíná nahoře.
    const lowerLanding = id === 303049011 && dir === 1 && best === 0;
    player.spawn(x, z, h + (dir < 0 ? Math.PI : 0), bridge && !underRail && !lowerLanding ? Infinity : player.collision.streetAt(x, z).y);
  }
  spawn();
  for (; steps < 200 + (hi - lo) * 50 && ((to - best) * dir >= 0.1 || edge);) {
    const [x, z] = line.sample(best + dir * Math.min(0.5, Math.abs(to - best))), y = pos.y;
    if (report && player.onGround) edge = { x: pos.x, z: pos.z, y };
    player.update(0.05, Math.atan2(x - pos.x, z - pos.z));
    if (edge && (player.onGround || player.swimming)) {
      const drop = edge.y - pos.y;
      if (drop >= 1.5) report?.({ ...edge, landingX: pos.x, landingZ: pos.z, drop }, Math.hypot(edge.x - start.x, edge.z - start.z));
      edge = undefined;
    }
    steps++;
    const { s, d } = line.project(pos.x, pos.z), dy = pos.y - y;
    if (![pos.x, pos.z, pos.y, s, d].every(Number.isFinite)) throw Error('Neplatná poloha chodce');
    if (Math.abs(dy) > 0.5) events.push({ type: 'jump', x: pos.x, z: pos.z, dy });
    if ((s - best) * dir > 0.015 && Math.abs(s - best) < 0.65) { best = s; slow = 0; }
    else slow++;
    if (!edge && (slow >= 15 || d > 1.5)) {
      events.push({ type: 'stuck', x: pos.x, z: pos.z, dy });
      best += dir * 0.8;
      slow = 0;
      if ((to - best) * dir <= 0) break;
      spawn();
    }
  }
  if ((to - best) * dir > 0.1) events.push({ type: 'timeout', x: pos.x, z: pos.z, dy: 0 });
  return { events, steps };
}
