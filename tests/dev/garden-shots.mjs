// Zahrady podle katastru (#1404, docs/ZAHRADY.md): stejné záběry v Dejvicích se zahradami a bez nich.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/garden-shots.mjs [výstupní složka] [filtr míst] [--quality=medium] [--bez]
import { toLatLon } from '../../tools/lib/proj.mjs';
import { pos, shootViews } from './lib/fixed-views.mjs';

const without = process.argv.includes('--bez');
const view = (name, from, to, pitch, y) => [name, ...toLatLon(...from), ...toLatLon(...to), pitch, 0.5, y];
await shootViews({
  out: pos[0] ?? 'test-results/zahrady', only: pos[1]?.split(','),
  states: [{ label: 'leto', date: '2026-06-15', hour: 13 }, { label: 'podzim', date: '2026-10-25', hour: 13 }, { label: 'snih', date: '2027-01-20', hour: 12, snow: 1 }],
  views: [
    view('shora', [-3250, -2010], [-3250, -2250], 0.45, 215),
    view('zahrady', [-3150, -2235], [-3180, -2330], 0.35, 124), // vnitroblok mezi Čihadlem a Fetrovskou
    view('ulice', [-3276, -2151], [-3243, -2237], 0, 115.2), // Na Čihadle, z očí
    view('radovky', [-3351, -2238], [-3333, -2283], 0.02, 114.7), // Na Pískách
    // nad 220 m výšky kamery se detail nepřekresluje a zem kreslí jen přehledová textura; 215 a 235 m proto mají vypadat stejně
    view('shora-nad', [-3250, -2010], [-3250, -2250], 0.45, 235),
    view('z-letadla', [-3250, -1900], [-3250, -2250], 0.75, 520),
  ],
  // prázdný rejstřík a žádný přehled = město bez zahrad, jinak stejný kód
  setupPage: async (page) => {
    if (!without) return;
    await page.route('**/data/gardens/index.json', (r) => r.fulfill({ json: { tiles: [] } }));
    await page.route('**/data/gardens/overview.bin', (r) => r.fulfill({ status: 404 }));
  },
});
