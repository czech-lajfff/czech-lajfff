// Doplnění vydaných dávek Prahy 1 (t_-4_-2, t_-3_-2, t_-2_-2) o list 57‑0, pouze offline.
// Kandidáti: všechny dosud nevybrané budovy celého okna dlaždice bez ohledu na MČ; vydaná dávka
// zůstává prefixem, nové sloty v bloku 16000–16383. Výběr podle varianty B: změřený základ vydané
// dávky (A/B celé dlaždice, --zaklad) plus odhad doplňku, max(ΔLOD0, ΔLOD1) ≤ 2 000 s rezervou LOD1 64.
// Datový podklad IPR: CC BY 4.0. Obrysy OSM: © přispěvatelé OpenStreetMap, ODbL 1.0.
// Použití: node tools/ipr-3d/p1-doplneni-inventory.mjs --raw=/…/data-raw --zaklad=zaklad.json --out=DIR
//          [--orez=-3,-2:5,…] [--write-batch]
//   zaklad.json: { "-4,-2": { "near": ΔLOD0, "far": ΔLOD1 }, … } vydaných dávek z A/B (bez → dávka na main).
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeLod, decodeTerrain, decodeTile, tileFile, TILE_SIZE } from '../../src/data/worldCodec.mjs';
import { acceptedObjects, buildingFootprint, BRIDGES } from './pilot.mjs';
import { buildingSheetSources, matchBuildingWindow, readBuildingSheets } from './building-sheets.mjs';
import { encodeBuildingTiles } from './tiles.mjs';
import { packIprFile } from './file-pack.mjs';
import { fileDigest, rawDirectory } from './sources.mjs';
import { multiArea } from './geometry.mjs';
import { batchCatalog } from './batches.mjs';
import { benefitPerCost, rankByBenefit } from './p2-n08-rules.mjs';
import { appendRows, MAX_TILE_GZIP, P1_SHEETS, P1_TILES, p1Levels, p1Slot, selectAdditions } from './p1-doplneni-rules.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const arg = key => process.argv.find(v => v.startsWith(`--${key}=`))?.slice(key.length + 3);
const raw = rawDirectory(arg('raw'));
if (!arg('out') || !arg('zaklad')) throw new Error('Zadejte --out=DIR a --zaklad=soubor.json se změřeným základem vydaných dávek.');
const out = resolve(arg('out'));
const base = JSON.parse(await readFile(resolve(arg('zaklad')), 'utf8'));
const trims = new Map((arg('orez') ?? '').split(';').filter(Boolean).map(v => {
  const [key, n] = v.split(':');
  if (!Number.isInteger(Number(n)) || Number(n) < 0) throw new Error(`Neplatný ořez ${v}.`);
  return [key, Number(n)];
}));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
// Stejný tvar jako vydané dávky: jeden řádek na budovu, aby diff ukázal jen připojené sloty.
const batchJson = ({ tile, bounds, sheets, buildings }) => [
  '{', `  "tile": ${JSON.stringify(tile).replace(/,/g, ', ')},`, `  "bounds": ${JSON.stringify(bounds).replace(/,/g, ', ')},`,
  `  "sheets": ${JSON.stringify(sheets).replace(/,/g, ', ')},`, '  "buildings": [',
  buildings.map(row => '    ' + JSON.stringify(row).replace(/^\{/, '{ ').replace(/\}$/, ' }').replace(/,"/g, ', "').replace(/":/g, '": ')).join(',\n'),
  '  ]', '}', ''].join('\n');
const json = value => JSON.stringify(value) + '\n';
const TEMP_SLOT = 60000;
const worldDir = join(root, 'public/data/world');
const iprDir = join(root, 'public/data/ipr-3d');
const terrainBytes = await readFile(join(root, 'public/data/terrain.bin'));
const terrain = decodeTerrain(terrainBytes);

// Obsazená ID: každá dlaždice smí mít jednu dávku a každý OSM i IPR objekt jediný slot (resolveBuildingBatches).
const { registry } = batchCatalog();
const claimedOsm = new Set(BRIDGES.flatMap(b => b.ids)), claimedIpr = new Set(BRIDGES.map(b => b.iprId));
for (const rows of Object.values(registry)) for (const row of rows) {
  claimedOsm.add(row.id); if (row.secondOsmId) claimedOsm.add(row.secondOsmId);
  claimedIpr.add(row.iprId); if (row.secondIprId) claimedIpr.add(row.secondIprId);
}

// Výchozí oddíl katalogu (manifest.json, osm-links.json a jeho dlaždice) je společný pro všechny tři dlaždice.
const defaultManifest = JSON.parse(await readFile(join(iprDir, 'manifest.json'), 'utf8'));
const gz = bytes => gzipSync(bytes, { level: 9 }).length;
let defaultPart = gz(await readFile(join(iprDir, 'manifest.json'))) + gz(await readFile(join(iprDir, 'osm-links.json')));
for (const { file } of defaultManifest.tiles) defaultPart += gz(await readFile(join(iprDir, file)));
const PART_LIMIT = 48 * 1024, PART_MARGIN = 1024;
const partBudget = PART_LIMIT - PART_MARGIN - defaultPart;

const { createServer } = await import('vite');
const vite = await createServer({ root, configFile: false, envFile: false,
  server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true } });
const tiles = new Map(), reports = new Map(), allEligible = [], sources = new Map();
let result;
try {
  const [{ fitIprRoof }, { sampleHeight }, { buildTileGeometry, buildLodGeometry },
    { IPR_LOW_EAVE, iprPlainFacade }, { iprLodAdditions, lodBuildingIds },
    { isChurchBuilding, isHiddenBuilding }] = await Promise.all([
    vite.ssrLoadModule('/src/world/iprRoof.ts'), vite.ssrLoadModule('/src/world/heightfield.ts'),
    vite.ssrLoadModule('/src/world/buildingGeometry.ts'), vite.ssrLoadModule('/src/world/facade.ts'),
    vite.ssrLoadModule('/src/world/iprLodAdditions.ts'), vite.ssrLoadModule('/src/world/landmarkRules.ts'),
  ]);
  const lod = decodeLod(await readFile(join(worldDir, 'lod.bin')));
  const lodIds = lodBuildingIds(lod);

  for (const { tile, bounds } of P1_TILES) {
    const key = tile.join(','), tileName = tileFile(...tile);
    const batchFile = join(root, `tools/ipr-3d/batches/t_${tile[0]}_${tile[1]}.json`);
    const released = JSON.parse(readFileSync(batchFile, 'utf8'));
    const levels = base[key];
    if (!Number.isFinite(levels?.near) || !Number.isFinite(levels?.far)) throw new Error(`V základu chybí ${key}.`);
    const batch = { tile, bounds, sheets: [...P1_SHEETS] };
    // Okno beze změny, listy přesně podle okna: dávka tím vypadne z výjimky releasedBeforeNorthSheets.
    if (released.bounds.join() !== bounds.join()) throw new Error(`Vydaná dávka ${key} má jiné okno.`);
    for (const source of buildingSheetSources(batch)) sources.set(source.sheet, source);
    const targetWorldBytes = await readFile(join(worldDir, tileName));
    const worldTile = decodeTile(targetWorldBytes);
    // Více obrysů se stejným OSM ID (díly vztahu) potřebuje doložené dílování; doplněk je nebere.
    const idCount = new Map();
    for (const rec of worldTile.buildings) idCount.set(rec.id, 1 + (idCount.get(rec.id) ?? 0));
    const multiPart = [...new Set(worldTile.buildings.filter(rec => !claimedOsm.has(rec.id) && idCount.get(rec.id) > 1)
      .map(rec => rec.id))].sort((a, b) => a - b);
    const scoped = worldTile.buildings.filter(rec => !claimedOsm.has(rec.id) && idCount.get(rec.id) === 1)
      .map(rec => ({ rec })).sort((a, b) => a.rec.id - b.rec.id);
    const tempSelection = scoped.map(({ rec }, i) => ({ slot: TEMP_SLOT + i, id: rec.id }));
    const { objects } = await readBuildingSheets(raw, batch, terrain.waterLevelAsl);
    const { rows: matches, outlineCount } = matchBuildingWindow(worldDir, batch, objects, tempSelection);
    const accepted = acceptedObjects(matches, objects);
    const bySlot = new Map(accepted.map(o => [o.slot, o]));
    const matchBySlot = new Map(matches.map(r => [r.slot, r]));
    const owners = new Map();
    for (const object of accepted) owners.set(object.id, [...(owners.get(object.id) ?? []), object.slot]);
    for (const [iprId, slots] of owners) if (slots.length > 1 || claimedIpr.has(iprId)) for (const slot of slots) {
      const row = matchBySlot.get(slot);
      row.status = 'ambiguous';
      row.reason = claimedIpr.has(iprId) ? `IPR ${iprId} už má slot v jiné dávce.` : `Dvojí nárok na IPR ${iprId}; bez doloženého dílování.`;
      bySlot.delete(slot);
    }
    const lodTile = lod.tiles.find(t => t.tx === tile[0] && t.tz === tile[1]);
    const eligible = [], reportRows = multiPart.map(osmId => ({ osmId, iprId: '', tile: key, iou: '', offsetM: '', margin: '',
      result: 'náhradní geometrie', reason: 'Více obrysů se stejným OSM ID; bez doloženého dílování.', eaveM: '', facade: '',
      lod1: '', roofAreaM2: 0, binGzipBytes: 0, renderedDelta: 0, benefitPerCost: 0, slot: '' }));
    for (const [i, { rec }] of scoped.entries()) {
      const slot = TEMP_SLOT + i, match = matchBySlot.get(slot), object = bySlot.get(slot);
      const best = match?.candidates?.[0];
      const baseRow = { osmId: rec.id, iprId: best?.id ?? '', tile: key, iou: best?.iou ?? '',
        offsetM: best?.offset ?? '', margin: best && match.candidates[1] ? best.iou - match.candidates[1].iou : '',
        result: 'náhradní geometrie', reason: '', eaveM: '', facade: '', lod1: '',
        roofAreaM2: 0, binGzipBytes: 0, renderedDelta: 0, benefitPerCost: 0, slot };
      if (match?.status !== 'accepted') {
        baseRow.reason = match?.reason ?? 'V inventuře chybí výsledek párování.';
        reportRows.push(baseRow); continue;
      }
      if (!object) {
        baseRow.reason = match?.reason ?? 'Neplatná nosná geometrie nebo dvojí nárok.';
        reportRows.push(baseRow); continue;
      }
      if (isHiddenBuilding(rec)) {
        baseRow.reason = 'Dům nahrazuje vlastní model památky.';
        reportRows.push(baseRow); continue;
      }

      const ground = Array.from({ length: rec.p.length / 2 }, (_, j) => sampleHeight(terrain, rec.p[2*j], rec.p[2*j+1]));
      const base = Math.min(...ground), max = Math.max(...ground), top = max + rec.h;
      let roof;
      try { roof = fitIprRoof(rec, object.faces, base); } catch (e) {
        baseRow.reason = `fitIprRoof: ${e.message}`; reportRows.push(baseRow); continue;
      }
      if (!roof) {
        const minRoofY = Math.min(...object.faces.filter(f => f.kind === 1).flatMap(f => f.points.map(p => p[1])));
        baseRow.reason = minRoofY < base + IPR_LOW_EAVE ? `IPR_LOW_EAVE (${(minRoofY-base).toFixed(2)} m < ${IPR_LOW_EAVE} m).`
          : 'fitIprRoof odmítl nosnou geometrii.';
        reportRows.push(baseRow); continue;
      }

      // Zmrazený základ dlaždice: nové sloty jdou do vrstvy IPRA, která vyžaduje celou střechu v dlaždici.
      const x0 = tile[0] * TILE_SIZE, z0 = tile[1] * TILE_SIZE;
      if (object.faces.some(f => f.points.some(([x, , z]) => x < x0 || x > x0 + TILE_SIZE || z < z0 || z > z0 + TILE_SIZE))) {
        baseRow.reason = `Střecha přesahuje dlaždici ${tile[0]}/${tile[1]}; vrstva IPRA vyžaduje celou střechu v dlaždici.`;
        reportRows.push(baseRow); continue;
      }

      // IPR3 -> kvantování do dm/Float32 -> fit znovu, stejně jako po načtení v workeru.
      const candidate = { ...object, slot };
      let encoded, packed, decodedFaces, quantizedRoof;
      try {
        encoded = encodeBuildingTiles([candidate], { borders: new Map(), compactAbove: 16 * 1024 });
        if (encoded.length !== 1 || encoded[0].file !== tileName) {
          baseRow.reason = `Přesah střechy mimo dlaždici ${tile[0]}/${tile[1]}; chybí schválený důkaz hranice.`;
          reportRows.push(baseRow); continue;
        }
        packed = packIprFile(encoded[0].bytes);
        baseRow.binGzipBytes = gzipSync(packed, { level: 9 }).length;
        if (baseRow.binGzipBytes > MAX_TILE_GZIP) {
          baseRow.reason = `Samostatný IPRZ BIN překračuje 16 KiB (${baseRow.binGzipBytes} B gzip).`;
          reportRows.push(baseRow); continue;
        }
        decodedFaces = decodeIprTile(Uint8Array.from(encoded[0].bytes).buffer, ...tile).get(slot);
        quantizedRoof = fitIprRoof(rec, decodedFaces, base);
      } catch (e) {
        baseRow.reason = `Kvantování/obal IPRZ: ${e.message}`; reportRows.push(baseRow); continue;
      }
      if (!quantizedRoof) {
        baseRow.reason = 'fitIprRoof selhal po kvantování IPR3.';
        reportRows.push(baseRow); continue;
      }
      const plain = iprPlainFacade(quantizedRoof.eave, base);
      // IPR mění pouze vykreslení: původní záznam OSM zůstává jediným zdrojem
      // kolizí, průchodů, říms a pochozích střech, jak vyžaduje řetězec D187.
      const placed = { rec, base, top, iprRoof: quantizedRoof };
      const inLod = lodTile?.buildings.some(b => b.id === rec.id) ?? false;
      let lodMode = inLod ? 'výměna LOD1' : '';
      if (!inLod) {
        const added = lodTile && iprLodAdditions(lodTile, worldTile.buildings, new Map([[rec.id, placed]]), lodIds);
        if (!added?.some(b => b.b.id === rec.id)) {
          const why = rec.minH ? 'min_height' : rec.holes?.length ? 'otvory půdorysu'
            : isChurchBuilding(rec) ? 'kostelní geometrie' : !lodTile ? 'chybí dlaždice LOD1'
              : [...rec.p].some((v, j) => j % 2 === 0 ? Math.floor(v / TILE_SIZE) !== tile[0] : Math.floor(v / TILE_SIZE) !== tile[1])
                ? 'obrys přesahuje dlaždici LOD1' : lodIds.has(rec.id) ? 'ID již patří jinému LOD1 obrysu' : 'pravidlo doplnění LOD1';
          baseRow.reason = `LOD1: ${why}.`; reportRows.push(baseRow); continue;
        }
        lodMode = 'doplnění LOD1';
      }

      // Měřený přírůstek obou sítí (stav při současném přechodu LOD0/LOD1).
      const nearBase = buildTileGeometry([{ rec, base, top }], isHiddenBuilding);
      const nearIpr = buildTileGeometry([placed], isHiddenBuilding);
      const nearDelta = ((nearIpr?.index?.length ?? 0) - (nearBase?.index?.length ?? 0)) / 3;
      const lodRow = lodTile?.buildings.find(b => b.id === rec.id) ?? rec;
      const farBase = buildLodGeometry([{ b: lodRow, base, tx: tile[0], tz: tile[1] }], undefined, true);
      const farIpr = buildLodGeometry([{ b: lodRow, base, tx: tile[0], tz: tile[1] }], undefined, true, new Map([[rec.id, placed]]));
      const farDelta = ((farIpr?.index?.length ?? 0) - (farBase?.index?.length ?? 0)) / 3;
      const triangleDelta = Math.max(0, nearDelta + farDelta);
      const areaM2 = multiArea(buildingFootprint(rec));
      const benefit = benefitPerCost({ areaM2, gzipBytes: baseRow.binGzipBytes, cameraTriangles: triangleDelta });
      Object.assign(baseRow, { eaveM: quantizedRoof.eave - base,
        facade: plain ? 'holá pod IPR_MIN_EAVE' : 'běžná', lod1: lodMode,
        roofAreaM2: areaM2, renderedDelta: triangleDelta, nearDelta, farDelta, benefitPerCost: benefit,
        reason: `Jednoznačná shoda; fitIprRoof zdroj i IPR3; ${lodMode}; ${plain ? 'holá fasáda' : 'běžná fasáda'}; původní OSM kolize a průchody zachovány.` });
      eligible.push({ tileKey: key, row: baseRow, object: candidate, benefitPerCost: benefit, areaM2, binGzipBytes: baseRow.binGzipBytes,
        cameraTriangles: triangleDelta, nearTriangles: nearDelta, farTriangles: farDelta, date: object.dates });
      reportRows.push(baseRow);
    }


    const releasedGzip = gz(await readFile(join(iprDir, tileName)));
    tiles.set(key, { tile, tileName, batch, released: released.buildings, releasedCount: released.buildings.length,
      base: levels, binBudget: MAX_TILE_GZIP - releasedGzip, releasedGzip, targetWorldBytes, osmInTile: worldTile.buildings.length,
      scoped: scoped.length, competitors: outlineCount });
    reports.set(key, reportRows);
    allEligible.push(...eligible);
  }

  // Velikost doplňku dlaždice: samostatný IPRZ BIN (konzervativně k vydanému BIN) a řádky katalogu a vazeb.
  function additionSize(key, entries) {
    const { tile, tileName } = tiles.get(key);
    const objects = entries.map((entry, i) => ({ ...entry.object, slot: p1Slot(tile, i) }));
    const files = encodeBuildingTiles(objects, { borders: new Map(), compactAbove: 16 * 1024 });
    if (files.length !== 1 || files[0].file !== tileName) return { reason: `přesah dlaždice ${tile}` };
    const binGzip = gz(packIprFile(files[0].bytes));
    const rowsGzip = gz(Buffer.from(json(objects.map(o => ({ slot: o.slot, id: o.id, dates: o.dates }))))) +
      gz(Buffer.from(json(objects.map((o, i) => ({ slot: o.slot, id: entries[i].row.osmId })))));
    return { binGzip, rowsGzip };
  }
  const ranked = rankByBenefit(allEligible);
  result = selectAdditions({ ranked, tiles, size: additionSize, partBudget });
  // Ořez z konce podle měření celé dlaždice: posledních N přidaných budov dlaždice.
  for (const [key, n] of trims) {
    const list = result.selected.get(key);
    if (!list) throw new Error(`Ořez neznámé dlaždice ${key}.`);
    for (const entry of list.splice(Math.max(0, list.length - n))) result.blocked.set(entry, `ořez z konce podle měření celé dlaždice (${n})`);
  }
} finally {
  await vite.close();
}

await mkdir(out, { recursive: true });
const summary = [];
for (const [key, tile] of tiles) {
  const additions = result.selected.get(key);
  const rows = appendRows(tile.released, additions.map(e => ({ id: e.row.osmId, iprId: e.row.iprId })), tile.tile);
  const finalSlot = new Map(additions.map((e, i) => [e, rows[tile.released.length + i].slot]));
  for (const row of reports.get(key)) {
    const entry = allEligible.find(e => e.row === row);
    if (entry && finalSlot.has(entry)) { row.result = 'doplnit'; row.finalSlot = finalSlot.get(entry); }
    else {
      row.result = 'náhradní geometrie';
      if (entry) row.reason = `Jednoznačná shoda, ale nevešla se: ${result.blocked.get(entry) ?? 'nižší pořadí'}.`;
    }
  }
  const estimate = p1Levels(tile.base, additions);
  if (process.argv.includes('--write-batch') && additions.length) {
    await writeFile(join(root, `tools/ipr-3d/batches/t_${tile.tile[0]}_${tile.tile[1]}.json`),
      batchJson({ ...tile.batch, buildings: rows }));
  }
  const reportRows = reports.get(key).sort((a, b) => a.osmId - b.osmId);
  const dir = join(out, `t_${tile.tile[0]}_${tile.tile[1]}`);
  await mkdir(dir, { recursive: true });
  const tsv = ['OSM ID\tIPR ID\tdlaždice\tvýsledek\tslot\tΔLOD0\tΔLOD1\tdůvod', ...reportRows.map(r =>
    [r.osmId, r.iprId, r.tile, r.result, r.finalSlot ?? '', r.nearDelta ?? '', r.farDelta ?? '', r.reason]
      .map(v => String(v ?? '').replace(/[\t\r\n]/g, ' ')).join('\t'))].join('\n') + '\n';
  await writeFile(join(dir, 'inventura.tsv'), tsv);
  const audit = { tile: tile.tileName, window: tile.batch.bounds, sheets: tile.batch.sheets, osmInTile: tile.osmInTile,
    unclaimedOsm: tile.scoped, competitorOutlines: tile.competitors, released: tile.releasedCount,
    releasedLevels: tile.base, releasedBinGzip: tile.releasedGzip,
    additions: additions.map((e, i) => ({ slot: rows[tile.released.length + i].slot, id: e.row.osmId, iprId: e.row.iprId,
      areaM2: e.areaM2, binGzipBytes: e.binGzipBytes, nearTriangles: e.nearTriangles, farTriangles: e.farTriangles,
      benefitPerCost: e.benefitPerCost })),
    estimatedLevels: estimate, trimmed: trims.get(tile.tile.join(',')) ?? 0, candidateRows: reportRows };
  await writeFile(join(dir, 'audit.json'), JSON.stringify(audit, null, 2) + '\n');
  summary.push({ tile: tile.tileName, released: tile.releasedCount, added: additions.length,
    slots: additions.length ? [rows[tile.released.length].slot, rows.at(-1).slot] : [], base: tile.base, estimate,
    counts: Object.fromEntries([...new Set(reportRows.map(r => r.result))].map(k => [k, reportRows.filter(r => r.result === k).length])) });
}
const sourceRows = [];
for (const source of sources.values()) {
  const digest = await fileDigest(join(raw, source.file));
  sourceRows.push({ sheet: source.sheet, file: source.file, bytes: digest.bytes, sha256: digest.sha256 });
}
const report = { defaultPartGzip: defaultPart, partBudget, partUsed: result.partUsed, sources: sourceRows,
  terrainSha256: hash(terrainBytes), tiles: summary };
await writeFile(join(out, 'souhrn.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, null, 2));
