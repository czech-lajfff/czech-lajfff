// A/B V24 přes sdílenou kontrolu dávek IPR 3D.
// Jedna dlaždice na běh: --tile=1,-10 | 1,-9 | 6,-11 | -4,-10.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const cases = new Map([
  ['1,-10', {
    views: [
      ['den', [750, null, -4750], [780, 20, -4750]],
      ['strechy', [750, 85, -4750], [780, 18, -4750]],
      ['dalky', [350, 180, -4750], [760, 20, -4750]],
      ['letadlo', [750, 320, -4550], [750, 0, -4750]],
      ['hranice', [610, null, -4505], [640, 18, -4500]],
    ],
    // Servisní cesta crossing boundary tile 1/−10 ↔ 1/−9.
    routes: [[[610.2, -4502.1], [610.2, -4497]]],
    entrances: [{ osm: 3257401975, type: 'shop' }],
  }],
  ['1,-9', {
    views: [
      ['den', [750, null, -4250], [780, 20, -4250]],
      ['strechy', [750, 85, -4250], [780, 18, -4250]],
      ['dalky', [350, 180, -4250], [760, 20, -4250]],
      ['letadlo', [750, 320, -4050], [750, 0, -4250]],
      ['hranice', [690, null, -4495], [720, 18, -4500]],
    ],
    routes: [[[689.8, -4495.9], [689.8, -4502.1]]],
  }],
  ['6,-11', {
    views: [
      ['den', [3250, null, -5250], [3280, 20, -5250]],
      ['strechy', [3250, 85, -5250], [3280, 18, -5250]],
      ['dalky', [2850, 180, -5250], [3260, 20, -5250]],
      ['letadlo', [3250, 320, -5050], [3250, 0, -5250]],
      ['hranice', [3398, null, -4995], [3420, 18, -5000]],
    ],
    // Žernosecká crossing boundary tile 6/−11 ↔ 6/−10.
    routes: [[[3398.3, -5002.1], [3398.3, -4997]]],
    entrances: [{ osm: 282827053, type: 'shop' }],
  }],
  ['-4,-10', {
    views: [
      ['den', [-1750, null, -4750], [-1720, 20, -4750]],
      ['strechy', [-1750, 85, -4750], [-1720, 18, -4750]],
      ['dalky', [-2150, 180, -4750], [-1740, 20, -4750]],
      ['letadlo', [-1750, 320, -4550], [-1750, 0, -4750]],
      ['hranice', [-1618, null, -4495], [-1588, 18, -4500]],
    ],
    routes: [[[-1618.1, -4502.1], [-1618.1, -4497]]],
  }],
]);

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '1,-10';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
const [tx, tz] = tileArg.split(',').map(Number);
const batchPath = join(process.cwd(), `tools/ipr-3d/batches/t_${tx}_${tz}.json`);
const hasBatch = existsSync(batchPath) && JSON.parse(readFileSync(batchPath, 'utf8')).buildings.length > 0;
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? 'test-results/p8-v24';
const tile = [tx, tz];

if (!hasBatch && ['chybi', 'chybny-hash'].includes(mode)) {
  console.log(`Přeskočeno: dlaždice ${tileArg} nemá vydanou dávku; režim ${mode} pro ni nemá cíl.`);
  process.exit(0);
}

// Nejdřív nechat doběhnout přehled LOD1. Nový oddíl se otevírá teprve při
// načtení dlaždice; teleport před dokončením LOD1 by mohl závodit se záznamem
// zdrojového bloku pro pozdní výměnu střech.
if (hasBatch) {
  const launch = chromium.launch.bind(chromium);
  chromium.launch = async (...args) => {
    const browser = await launch(...args);
    const newPage = browser.newPage.bind(browser);
    browser.newPage = async (...pageArgs) => {
      const page = await newPage(...pageArgs);
      const evaluate = page.evaluate.bind(page);
      page.evaluate = async (fn, arg) => {
        const source = typeof fn === 'function' ? fn.toString() : '';
        if (/player\.spawn\(x,\s*z,\s*0\)/.test(source)) {
          await page.waitForFunction(() => window.game?.world?.lodDone, null, { timeout: 180_000 });
        }
        return evaluate(fn, arg);
      };
      return page;
    };
    return browser;
  };
}
const exercise = process.argv.includes('--no-walk') ? { ...test, routes: [] } : test;
await checkIprBuildingBatch({ label: `p8-v24-${tileArg.replace(',', '_')}`, tile, previous: [], ...exercise });

if (mode === 'davka' && hasBatch && process.argv.some(arg => arg.startsWith('--srovnat='))) {
  const baselinePath = process.argv.find(arg => arg.startsWith('--srovnat='))?.slice(10);
  const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
  const batch = JSON.parse(readFileSync(`${out}/${noMulti ? 'davka-fallback' : 'davka'}.json`, 'utf8'));
  const delta = Object.fromEntries(Object.keys(batch.counts).map(view => [view, {
    calls: batch.counts[view].tileCalls - baseline.counts[view].tileCalls,
    lod0: batch.counts[view].lod0Tris - baseline.counts[view].lod0Tris,
    lod1: batch.counts[view].lod1Tris - baseline.counts[view].lod1Tris,
  }]));
  console.log('A/B Δ dlaždice po pohledech (draw cally / LOD0 / LOD1):', JSON.stringify(delta));
  console.log('A/B maximum:', Math.max(0, ...Object.values(delta).map(row => Math.max(row.lod0, row.lod1))));
  const geometryDelta = {
    lod0: batch.geometry.lod0 - baseline.geometry.lod0,
    lod1: batch.geometry.lod1 - baseline.geometry.lod1,
  };
  assert.ok(geometryDelta.lod0 <= 2_000, `Celá geometrie ΔLOD0 = ${geometryDelta.lod0} > 2 000`);
  assert.ok(geometryDelta.lod1 <= 2_000, `Celá geometrie ΔLOD1 = ${geometryDelta.lod1} > 2 000`);
  console.log('A/B Δ celé geometrie (LOD0 / LOD1):', JSON.stringify(geometryDelta));
}
