// A/B stejné sady dlaždic ve skutečných world workerech, bez renderování hry a bez sítě v měřeném úseku.
// BASE_URL=http://localhost:5175 GAME_URL=http://localhost:5174 PW_GL=mesa xvfb-run -a node tests/dev/barvy-osm-worker.mjs
import { launchBrowser } from '../lib/browser.mjs';

const urls = [process.env.BASE_URL ?? 'http://localhost:5175/', process.env.GAME_URL ?? 'http://localhost:5174/'];
const browser = await launchBrowser();
try {
  const pages = await Promise.all(urls.map(async (url) => {
    const page = await browser.newPage();
    const host = new URL(url).origin;
    await page.route(host + '/worker-bench', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
    await page.goto(host + '/worker-bench');
    await page.evaluate(async () => {
      const { decodeTerrain, unpackTerrain, unpackWorld } = await import('/src/data/worldCodec.mjs');
      const buf = (p) => fetch(p).then((r) => { if (!r.ok) throw new Error(p + ': ' + r.status); return r.arrayBuffer(); });
      const dataUrl = new URL('/data/', location.href).href;
      const manifest = await fetch('/data/world/index.json').then((r) => r.json());
      const terrain = decodeTerrain(await unpackTerrain(await buf('/data/terrain.bin')));
      const base = (await unpackWorld(await buf('/data/world/base.bin'))).buffer;
      const worker = new Worker('/src/world/worldWorker.ts', { type: 'module' });
      const send = (message, expect) => new Promise((resolve, reject) => {
        const finish = (err, data) => {
          clearTimeout(timer);
          worker.onmessage = worker.onerror = null;
          if (err) reject(new Error(err)); else resolve(data);
        };
        const timer = setTimeout(() => finish('worker timeout: ' + JSON.stringify(message)), 30_000);
        worker.onerror = (e) => finish(e.message);
        worker.onmessage = ({ data }) => {
          if (data.t === expect) finish(null, data);
          else finish(data.message ?? 'Neočekávaná zpráva: ' + data.t);
        };
        worker.postMessage(message);
      });
      worker.postMessage({ t: 'init', dataUrl, manifest, terrain, base }, [base]);
      await send({ t: 'ping' }, 'pong');
      const tiles = manifest.list.filter(([x, z]) => x >= -2 && x < 2 && z >= -2 && z < 2);
      if (tiles.length !== 16) throw new Error('Chybí dlaždice v testu');
      window.measureTiles = async () => {
        const times = [];
        for (const [tx, tz] of tiles) {
          const data = await send({ t: 'tile', tx, tz }, 'tile');
          times.push({ buildings: data.stages.buildings, tile: data.ms });
          worker.postMessage({ t: 'drop', tx, tz });
        }
        return times;
      };
    });
    return page;
  }));

  const samples = [[], []];
  for (let round = 0; round < 12; round++) {
    // Střídáme pořadí A/B. První dva průchody zahřejí JIT a cache.
    for (const i of round % 2 ? [1, 0] : [0, 1]) {
      const result = await pages[i].evaluate(() => window.measureTiles());
      if (round >= 2) samples[i].push(...result);
    }
  }
  const percentile = (values, p) => values.sort((a, b) => a - b)[Math.ceil(values.length * p) - 1].toFixed(2);
  console.table(samples.map((s, i) => ({
    verze: i ? 'větev' : 'main', dlaždic: s.length,
    'budovy p50 (ms)': percentile(s.map((t) => t.buildings), 0.5),
    'budovy p95 (ms)': percentile(s.map((t) => t.buildings), 0.95),
    'dlaždice p50 (ms)': percentile(s.map((t) => t.tile), 0.5),
    'dlaždice p95 (ms)': percentile(s.map((t) => t.tile), 0.95),
  })));
} finally {
  await browser.close();
}
