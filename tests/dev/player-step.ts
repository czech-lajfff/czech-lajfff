// A/B bez vykreslování: celý Player.update včetně kostry, chůze podél řady domů.
import { Player } from '../../src/player/Player';
import { Collision } from '../../src/world/Collision';

const terrain = { bbox: { minX: -500, minZ: -500, maxX: 500, maxZ: 500 },
  heightAt: () => 0, water: { pool: () => 0, levels: [0] } };
const c = new Collision(terrain as never, { walls: [], deckAt: () => null } as never);
for (let i = 0; i < 80; i++) {
  const x = i * 12;
  c.addTile(String(i), [{ rec: { id: i, h: 10, p: [x, 1, x+10, 1, x+10, 10, x, 10] },
    base: 0, top: 10, flatTop: true }] as never);
}
const p = new Player({ axis: (a: string) => Number(a === 'KeyS'), isDown: () => false, pressed: () => false } as never, c);
const samples = [];
for (let batch = 0; batch < 41; batch++) {
  p.spawn(0, 0);
  const t = performance.now();
  for (let k = 0; k < 8000; k++) p.update(1 / 60, Math.PI / 2);
  if (batch > 5) samples.push((performance.now() - t) * 1000 / 8000);
}
samples.sort((a,b) => a-b);
console.log('Player.update, µs/krok (medián dávek):', samples[samples.length >> 1].toFixed(2));
