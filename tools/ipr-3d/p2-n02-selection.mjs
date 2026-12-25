// Čistá logika oddílu N02: přínos střechy a výběr podle ceny.
export function roofBenefit({ areaM2, iou, heightM }) {
  // Přínos = plocha krytiny × geometrická jistota × mírná váha výškové viditelnosti.
  return areaM2 * iou * (1 + Math.min(Math.max(heightM, 0), 30) / 60);
}

export function roofScorePerPrice({ benefit, gzipBytes, viewTriangles }) {
  if (![benefit, gzipBytes, viewTriangles].every(Number.isFinite) || benefit < 0 || gzipBytes < 0 || viewTriangles < 0) {
    throw new Error('Neplatné vstupy pro cenu střechy.');
  }
  return benefit / Math.max(1, gzipBytes + 4 * viewTriangles);
}

export function mappingsOutsideSection(tiles, { tile, firstSlot, lastSlot }) {
  if (!tiles || typeof tiles !== 'object' || Array.isArray(tiles) || typeof tile !== 'string' ||
      !Number.isSafeInteger(firstSlot) || !Number.isSafeInteger(lastSlot) || firstSlot < 0 || lastSlot < firstSlot) {
    throw new Error('Neplatný rozsah mapování oddílu.');
  }
  return Object.entries(tiles).flatMap(([file, rows]) => {
    if (!Array.isArray(rows)) throw new Error(`Neplatný seznam vazeb dlaždice ${file}.`);
    return rows.filter(row => !(file === tile && Number.isSafeInteger(row.slot) && row.slot >= firstSlot && row.slot <= lastSlot));
  });
}

export function chooseRoofCandidates(rows, { limits = { objects: 128, binGzipBytes: 16_384, proxyTriangles: 2_000 }, canAdd } = {}) {
  if (!Array.isArray(rows) || !limits || !Number.isSafeInteger(limits.objects) || limits.objects < 1 ||
      !Number.isSafeInteger(limits.binGzipBytes) || limits.binGzipBytes < 0 ||
      !Number.isSafeInteger(limits.proxyTriangles) || limits.proxyTriangles < 0 ||
      (canAdd !== undefined && typeof canAdd !== 'function')) {
    throw new Error('Neplatné limity výběru střech.');
  }
  for (const row of rows) {
    if (!Number.isSafeInteger(row.osmId) ||
        ![row.scorePerPrice, row.benefit, row.gzipBytesEstimate, row.viewTrianglesEstimate].every(Number.isFinite) ||
        row.scorePerPrice < 0 || row.benefit < 0 || row.gzipBytesEstimate < 0 || row.viewTrianglesEstimate < 0) {
      throw new Error('Neplatný kandidát výběru střech.');
    }
  }
  const ordered = [...rows].sort((a, b) => b.scorePerPrice - a.scorePerPrice || b.benefit - a.benefit || a.osmId - b.osmId);
  const selected = [], skipped = new Map();
  for (const row of ordered) {
    const next = [...selected, row];
    if (next.length > limits.objects) { skipped.set(row, 'limit objektů'); continue; }
    if (row.gzipBytesEstimate > limits.binGzipBytes) { skipped.set(row, 'limit BIN gzip'); continue; }
    if (next.reduce((n, x) => n + x.viewTrianglesEstimate, 0) > limits.proxyTriangles) {
      skipped.set(row, `konzervativní proxy překročila ${limits.proxyTriangles} tris`); continue;
    }
    if (canAdd) {
      const decision = canAdd(selected, row);
      if (decision !== true) { skipped.set(row, typeof decision === 'string' ? decision : 'limit oddílu gzip'); continue; }
    }
    selected.push(row);
  }
  return { ordered, selected, skipped };
}

export function toTsv(rows) {
  const clean = value => String(value ?? '').replace(/[\t\r\n]+/g, ' ').trim();
  const columns = ['OSM ID', 'IPR ID', 'dlaždice', 'výsledek', 'důvod'];
  return [columns.join('\t'), ...rows.map(r => [r.osmId, r.iprId ?? '', r.tile, r.result, r.reason].map(clean).join('\t'))].join('\n') + '\n';
}
