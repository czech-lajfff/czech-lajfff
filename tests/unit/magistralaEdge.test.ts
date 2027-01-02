// 5. května za mosty nad Michelskou, jižní hrana desky a odbočky 4844921: sráz až 8 m, musí zastavit chodce i auto.
import { describe, expect, it } from 'vitest';
import { Collision } from '../../src/world/Collision';
import { walker } from '../lib/bridgeWalk';
import { builtSolidParapets } from '../lib/solid-parapets';

const FROM = [3149, 5088], TO = [3185, 5110];

describe('jižní hrana 5. května u odbočky', () => {
  const built = builtSolidParapets();

  it('po celé délce se z hrany nedá sejít ani sjet', { timeout: 120_000 }, async () => {
    const { bridges, terrain } = await built;
    const collision = new Collision(terrain, bridges, [], [], []), player = walker(collision);
    const length = Math.hypot(TO[0] - FROM[0], TO[1] - FROM[1]), ux = (TO[0] - FROM[0]) / length, uz = (TO[1] - FROM[1]) / length;
    // kolmo ven z desky (k jihu)
    const outX = -uz, outZ = ux, yaw = Math.atan2(outX, outZ);
    let checked = 0;
    for (let s = 0; s <= length + 3; s += 1) {
      const x = FROM[0] + ux * s - outX * 4, z = FROM[1] + uz * s - outZ * 4;
      const deck = bridges.deckAt(x, z);
      if (deck === null) continue;
      checked++;
      player.spawn(x, z, yaw, deck);
      let from = deck, worst = 0;
      for (let i = 0; i < 160; i++) {
        player.update(.05, yaw);
        if (player.onGround) { worst = Math.max(worst, from - player.pos.y); from = player.pos.y; }
      }
      expect(worst, `chodec u ${x.toFixed(1)}, ${z.toFixed(1)}`).toBeLessThan(.3);
      // Auto tlačené bokem přes hranu: po každém kroku ho kolize vrátí, výška nesmí spadnout.
      let cx = x, cz = z, y = deck;
      for (let i = 0; i < 40; i++) {
        const hit = collision.resolve(cx + outX * .25, cz + outZ * .25, .9, y + .1, 1.5);
        cx = hit.x; cz = hit.z;
        const next = collision.groundAt(cx, cz, y + .5).y;
        expect(y - next, `auto u ${cx.toFixed(1)}, ${cz.toFixed(1)}`).toBeLessThan(.3);
        y = next;
      }
    }
    expect(checked).toBeGreaterThan(35);
  });
});
