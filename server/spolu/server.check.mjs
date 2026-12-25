// Kontrola místního serveru přes skutečný WebSocket: node server/spolu/server.check.mjs (potřebuje jen `ws`, ne prohlížeč).
// Dva účastníci, umělé zpoždění 0, 100 a 250 ms, ztráta a kolísání, správce skupiny, limit na adresu,
// odmítnutí cizí stránky, objem dat.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { WebSocket } from 'ws';
import { F, PROTOCOL_VERSION, ZERO_STATE, applySnapshot, encodeState } from '../../src/multiplayer/protocol.mjs';
import { roomOf } from './room.mjs';
import { startServer } from './server.mjs';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function join(port, name, group = { room: 'kontrola' }) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}`), me = { ws, texts: [], states: new Map(), seen: [], bytes: 0, frames: 0 };
  ws.on('message', (raw, binary) => {
    if (!binary) { me.texts.push(JSON.parse(raw)); return; }
    me.bytes += raw.length; me.frames++;
    for (const id of applySnapshot(new Uint8Array(raw), me.states)) me.seen.push([id, performance.now() - me.states.get(id)[F.t]]);
  });
  await once(ws, 'open');
  ws.send(JSON.stringify({ type: 'hello', v: PROTOCOL_VERSION, ...group, name, look: {} }));
  while (!me.texts.length) await wait(5);
  return me;
}

for (const [delay, jitter, loss] of [[0, 0, 0], [100, 0, 0], [250, 0, 0], [60, 30, 0.5], [150, 100, 2]]) {
  // pevná náhoda: stejný průběh sítě při každém spuštění
  let seed = 7;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const server = await startServer({ port: 0, delay, jitter, loss, random });
  const a = await join(server.port, 'A'), b = await join(server.port, 'B');
  let sent = ZERO_STATE.slice(), x = 0, up = 0;
  for (let i = 0; i < 60; i++) {
    const s = sent.slice();
    s[F.t] = Math.round(performance.now()); s[F.x] = x += 70; s[F.pose] = 1; s[F.speed] = 1400;
    const bytes = encodeState(sent, s);
    a.ws.send(bytes); up += bytes.length; sent = s;
    await wait(50);
  }
  await wait(delay + 120 + (jitter || loss ? 1500 : 0));
  assert.deepEqual(b.states.get(1), sent, 'poslední stav dorazil beze změny');
  assert.equal(a.frames, 0, 'vlastní stav se nevrací');
  const lag = b.seen.map(([, ms]) => ms).sort((p, q) => p - q), median = lag[lag.length >> 1];
  assert.ok(median >= delay && median < delay + jitter + 90, `zpoždění ${median} ms`);
  const p95 = lag[Math.floor(lag.length * 0.95)];
  console.log(`✓ zpoždění ${delay} ms, kolísání ${jitter} ms, ztráta ${loss} %: doručeno za ${median.toFixed(0)} ms (medián, p95 ${p95.toFixed(0)} ms), nahoru ${(up / 60).toFixed(1)} B a dolů ${(b.bytes / b.frames).toFixed(1)} B na zprávu`);
  b.ws.close();
  while (!a.texts.some((m) => m.type === 'leave')) await wait(5);
  await server.close();
}
const server = await startServer({ port: 0 });
const key = 'a1'.repeat(16), next = 'b2'.repeat(16);
const early = await join(server.port, 'Brzy', { room: roomOf(key) });
assert.deepEqual(early.texts, [{ type: 'error', code: 'absent' }]);
const owner = await join(server.port, 'Správce', { key }), out = await join(server.port, 'Odebraný', { room: roomOf(key) });
owner.ws.send(JSON.stringify({ type: 'renew', key: next, remove: 2 }));
const [code] = await once(out.ws, 'close');
assert.equal(code, 4006);
const late = await join(server.port, 'Znovu', { room: roomOf(key) }), friend = await join(server.port, 'Nový', { room: roomOf(next) });
assert.equal(late.texts[0].code, 'absent');
assert.equal(friend.texts[0].type, 'welcome');
console.log('✓ skupinu otevře jen správce, odebraný se starým odkazem nevrátí');
const crowd = [];
let refused = 0;
for (let i = 0; i < 40; i++) {
  const ws = new WebSocket(`ws://127.0.0.1:${server.port}`);
  crowd.push(ws);
  await Promise.race([once(ws, 'open'), once(ws, 'unexpected-response').then(() => { refused++; ws.on('error', () => {}); ws.terminate(); })]);
}
assert.ok(refused >= 8 && refused < 40, `odmítnuto ${refused}`);
for (const ws of crowd) ws.terminate();
await wait(50);
console.log('✓ počet spojení z jedné adresy je omezený');
const foreign = new WebSocket(`ws://127.0.0.1:${server.port}`, { origin: 'https://example.com' });
const [error] = await once(foreign, 'error');
assert.match(error.message, /401/);
console.log('✓ cizí stránka se nepřipojí');
await server.close();
