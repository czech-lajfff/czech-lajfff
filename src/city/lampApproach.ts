import type { Collision } from '../world/Collision';
import { RAYS, type LightSource } from '../world/lampLight';

const directions = Array.from({ length: RAYS }, (_, i) => {
  const a = i * 2 * Math.PI / RAYS;
  return [Math.sin(a), Math.cos(a)];
});

/** Na hraně ulice a desky se musí sejít příspěvky z obou stran. Vyhodnocuje
 * se jen při stavbě vějíře v noci, nikoli při načítání dlaždice. */
export function lightApproach(s: LightSource, y: number, { bridges, terrain }: Pick<Collision, 'bridges' | 'terrain'>): void {
  if (!s.fan || s.layer === 'both' || !bridges?.deckAt) return;
  const upper = s.layer === 'bridge';
  if (!upper && bridges.deckNear && !bridges.deckNear(s.x - 32, s.z - 32, 64)) return;
  // Nepouštět lampy podjezdu na desku ani u jejího okraje.
  const top = bridges.deckAt(s.x, s.z);
  if (!upper && top !== null && top - y > 1.5) return;
  for (let d = 5; d <= 30; d += 5) for (let i = 0; i < RAYS; i += 2) {
    if (s.fan[i] < d) continue;
    const [dx, dz] = directions[i], x = s.x + d * dx, z = s.z + d * dz;
    const deck = bridges.deckAt(x, z);
    if (deck === null || Math.abs(deck - y) > 0.8 + d * 0.12 ||
        Math.abs(deck - terrain.heightAt(x, z)) > 1 || terrain.isWater(x, z)) continue;
    if (!upper) { s.layer = 'both'; return; }
    // Dolní vějíř začíná až na nájezdu. Střed útlumu zůstane pod skutečnou
    // lampou, ale trojúhelníky už nemusí sahat pod vysokou část mostu.
    const fan = new Float32Array(RAYS);
    for (let j = 0; j < RAYS; j++) {
      const [ux, uz] = directions[j];
      for (let t = 1; t <= 34; t++) {
        const a = x + ux * t, b = z + uz * t;
        const k = Math.round(Math.atan2(a - s.x, b - s.z) * RAYS / (2 * Math.PI));
        if (Math.hypot(a - s.x, b - s.z) > s.fan[(k + RAYS) % RAYS]) break;
        const h = bridges.deckAt(a, b), ground = terrain.heightAt(a, b);
        if ((h !== null && h - ground > 1.5) || Math.abs(ground - deck) > 1 + t * 0.15 || terrain.isWater(a, b)) break;
        fan[j] = t;
      }
    }
    s.approach = { x, z, fan };
    return;
  }
}
