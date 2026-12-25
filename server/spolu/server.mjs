// Místní server společné procházky (#1226), jen pro vývoj a zkoušení: nic neukládá, nezapisuje jména ani adresy.
// Použití: node server/spolu/server.mjs [--port=8787] [--host=127.0.0.1] [--delay=0] [--jitter=0] [--loss=0]
//   --delay  umělé zpoždění cesty od jednoho člověka k druhému (ms), --jitter jeho náhodné zvětšení (ms),
//   --loss   podíl ztracených zpráv v %: spolehlivý přenos je doručí znovu, takže zdrží je i vše za nimi
import { pathToFileURL } from 'node:url';
import { WebSocketServer } from 'ws';
import { MAX_WEATHER_BYTES, TICK_MS } from '../../src/multiplayer/protocol.mjs';
import { Rate } from './limits.mjs';
import { CLOSE, Hub } from './room.mjs';

const HELLO_MS = 5000, ALIVE_MS = 15_000;
/** stropy zkušební verze, ne kapacita: na skutečný provoz je určí zátěžový test */
const MAX_CONNECTIONS = 200;
/** na jednu adresu: otevřená spojení, pokusy o připojení a založené skupiny za minutu (domácnost i škola sdílejí adresu) */
const PER_ADDRESS = 32, TRIES = [120, 60], OPENS = [10, 10];
/** ztracenou zprávu TCP pošle znovu nejdřív po 200 ms a jedné cestě tam a zpět */
export const RESEND_MS = 200;

/** prohlížeč posílá původ stránky vždy; cizí web se k místnímu serveru připojit nesmí */
export function localOrigin(origin) {
  if (!origin) return true; // test v Node, ne stránka
  try { return ['localhost', '127.0.0.1', '[::1]'].includes(new URL(origin).hostname); } catch { return false; }
}

export function startServer({ port = 8787, host = '127.0.0.1', delay = 0, jitter = 0, loss = 0, random = Math.random, clock = Date.now } = {}) {
  const tries = new Rate(...TRIES), opens = new Rate(...OPENS), open = new Map();
  const hub = new Hub({ clock, mayOpen: (conn, now) => opens.take(conn.address, now) });
  // Rozhoduje se už před přijetím spojení, tedy dřív než o přihlášení.
  const allowed = (address) => wss.clients.size < MAX_CONNECTIONS && (open.get(address) ?? 0) < PER_ADDRESS && tries.take(address, performance.now());
  const wss = new WebSocketServer({
    port, host, maxPayload: MAX_WEATHER_BYTES, perMessageDeflate: false,
    verifyClient: ({ origin, req }) => localOrigin(origin) && allowed(req.socket.remoteAddress),
  });
  wss.on('connection', (ws, req) => {
    const address = req.socket.remoteAddress;
    open.set(address, (open.get(address) ?? 0) + 1);
    let due = 0;
    const timers = new Set();
    const conn = {
      address,
      send: (data) => { if (ws.readyState === ws.OPEN) ws.send(data); },
      // zahlcenému spojení by se rozloučení zařadilo až za všechno nedoručené
      close: (code) => { if (code === CLOSE.stuck) ws.terminate(); else ws.close(code); },
      buffered: () => ws.bufferedAmount,
    };
    const hello = setTimeout(() => { if (!hub.members.has(conn)) hub.reject(conn, CLOSE.protocol); }, HELLO_MS + delay + jitter);
    ws.alive = true;
    ws.on('pong', () => { ws.alive = true; });
    ws.on('error', () => ws.terminate());
    ws.on('message', (raw, binary) => {
      const data = binary ? new Uint8Array(raw) : raw.toString();
      if (!delay && !jitter && !loss) { hub.receive(conn, data, performance.now()); return; }
      // pořadí zůstává jako u skutečného WebSocketu: pozdější zpráva nepředběhne dřívější
      due = Math.max(due, performance.now() + delay + random() * jitter + (random() * 100 < loss ? RESEND_MS + 2 * delay : 0));
      const timer = setTimeout(() => { timers.delete(timer); hub.receive(conn, data, performance.now()); }, due - performance.now());
      timers.add(timer);
    });
    ws.on('close', () => {
      const left = open.get(address) - 1;
      if (left) open.set(address, left); else open.delete(address);
      clearTimeout(hello); for (const timer of timers) clearTimeout(timer);
      hub.leave(conn);
    });
  });
  const tick = setInterval(() => hub.tick(performance.now()), TICK_MS);
  const alive = setInterval(() => {
    tries.sweep(performance.now()); opens.sweep(performance.now());
    for (const ws of wss.clients) {
      if (!ws.alive) { ws.terminate(); continue; }
      ws.alive = false;
      ws.ping();
    }
  }, ALIVE_MS);
  return new Promise((resolve, reject) => {
    wss.once('error', reject);
    wss.once('listening', () => resolve({
      hub, port: wss.address().port,
      close: () => {
        clearInterval(tick); clearInterval(alive);
        for (const ws of wss.clients) ws.terminate();
        return new Promise((done) => wss.close(() => done()));
      },
    }));
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const arg = (name, def) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? def;
  const number = (name, def) => {
    const n = Number(arg(name, def));
    if (!Number.isFinite(n) || n < 0) throw new Error(`neplatná hodnota --${name}`);
    return n;
  };
  const host = arg('host', '127.0.0.1'), delay = number('delay', 0), jitter = number('jitter', 0), loss = number('loss', 0);
  const { port } = await startServer({ host, port: number('port', 8787), delay, jitter, loss });
  console.log(`Společná procházka: ws://${host}:${port}, zpoždění ${delay} ms, kolísání ${jitter} ms, ztráta ${loss} %`);
}
