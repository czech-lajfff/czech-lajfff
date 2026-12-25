// Pravidla inventury proudu N07 pro dlaždici 0/3, městská část Praha 2.

export const N07_PRAHA2 = Object.freeze({
  districtCode: 500089,
  tile: Object.freeze([0, 3]),
  section: 'p2-07',
  bounds: Object.freeze([-150, 1350, 650, 2150]),
  sheets: Object.freeze(['56-2', '57-2']),
  minIou: 0.65,
  maxOffset: 3,
  minGap: 0.15,
  slotStart: 5768, // 5000 + 6 * 128; 128-slot window for section p2-07 (p2-03 = 5000 + 2*128).
  tempSlotStart: 20000, // mimo sloty i připnuté řezy již vydaných dávek.
  maxCameraTriangles: 2_000, // konzervativní součet viditelných LOD0 a LOD1 při prolínání.
});

/** Při opakované inventuře vyjmi pouze vlastní vydaný slotový blok této dlaždice. */
export function isN07PublishedSlot(file, slot) {
  const tileFile = `t_${N07_PRAHA2.tile[0]}_${N07_PRAHA2.tile[1]}.bin`;
  return file === tileFile && Number.isSafeInteger(slot) &&
    slot >= N07_PRAHA2.slotStart && slot < N07_PRAHA2.slotStart + 128;
}

/** Střed obálky vnějšího půdorysu ve formátu BuildingRec (střídavě x/z). */
export function buildingEnvelopeCenter(p) {
  if (!p || p.length < 6 || p.length % 2 || !Array.from(p).every(Number.isFinite)) {
    throw new Error('Neplatný obrys OSM pro střed obálky.');
  }
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < p.length; i += 2) {
    minX = Math.min(minX, p[i]); maxX = Math.max(maxX, p[i]);
    minZ = Math.min(minZ, p[i + 1]); maxZ = Math.max(maxZ, p[i + 1]);
  }
  return [(minX + maxX) / 2, (minZ + maxZ) / 2];
}

/** První geometrická překážka v pořadí pravidel D187. */
export function firstMatchObstacle(row, {
  minIou = N07_PRAHA2.minIou,
  maxOffset = N07_PRAHA2.maxOffset,
  minGap = N07_PRAHA2.minGap,
} = {}) {
  if (row.status === 'ambiguous' && /nárokuje|claim|dvojí/i.test(row.reason ?? '')) {
    return 'Dvojí nárok OSM na jeden objekt IPR.';
  }
  const [best, second] = row.candidates ?? [];
  if (!best) return 'Bez geometrického překryvu s IPR.';
  if (best.iou < minIou) return `IoU ${best.iou.toFixed(3)} < ${minIou.toFixed(2)}.`;
  if (best.offset === null || best.offset > maxOffset) {
    return `Odstup ${best.offset === null ? 'nedefinován' : best.offset.toFixed(2) + ' m'} > ${maxOffset.toFixed(1)} m.`;
  }
  if (second && best.iou - second.iou < minGap) {
    return `Náskok ${ (best.iou - second.iou).toFixed(3) } < ${minGap.toFixed(2)}.`;
  }
  if (row.status !== 'accepted') return row.reason ?? 'Párování nebylo přijato.';
  return null;
}

/** Zachovat původní pochozí horní plochu, kterou worker vytváří pro plochou střechu. */
export function isWalkableProceduralRoof(style) {
  return style?.roofShape === 'flat';
}

/** Přínos na cenu: plocha ověřeného IPR průmětu / podíl rozpočtu BIN a kamerových tris. */
export function iprBenefitPerBudget({ coveredArea, iou, gzipBytes, cameraTriangles }) {
  if (![coveredArea, iou, gzipBytes, cameraTriangles].every(Number.isFinite) ||
      coveredArea < 0 || iou < 0 || gzipBytes < 0 || cameraTriangles < 0) {
    throw new Error('Neplatná cena nebo přínos střechy IPR.');
  }
  const cost = Math.max(1 / 16_384, gzipBytes / 16_384) + Math.max(1 / 2_000, cameraTriangles / 2_000);
  return coveredArea * iou / cost;
}
