// LOD vzdálených vrstev podle vzdálenosti a výšky kamery (čistá logika, testy v tests/unit/perf.test.ts).
//
// Obecné API pro systémy s geometrií viditelnou z dálky nebo z letadla (budovy, stromy, mosty, okolí Prahy):
//   const scale = lodScale(settings.drawDistance);           // medium 1, high ~1,3, low ~0,7
//   const level = lodLevel(dist3D, LOD_DIST.blocks, scale);  // 0 = plný detail, 1, 2… = hrubší
// kde dist3D je vzdálenost kamery od objektu (nebo od okraje jeho dlaždice) včetně výšky kamery, takže z letadla
// se hrubší úrovně uplatní dřív. Rozpočet průletu (≤ 400k trojúhelníků hlavního průchodu na medium, viz
// docs/PERF.md) platí pro všechny vrstvy dohromady; nová vrstva viditelná z výšky má mít hrubou úroveň od ~2 km.

/** prahy vzdálenosti (m, pro kvalitu medium) mezi úrovněmi detailu jednotlivých vrstev */
export const LOD_DIST = {
  /** budovy: LOD1 bloky → LOD2 (bez budov < 120 m², obdélníky) → LOD3 (jen budovy ≥ 400 m²) */
  blocks: [2200, 4500],
  /** stromy: plný model → střední (plochý kmen, méně chomáčů) po stromech kolem kamery, dál po dlaždicích nízký (bez kmene) → 4 chomáče */
  trees: [70, 200, 700],
  /** mosty: plná geometrie → bez zábradlí a parapetů */
  bridges: [450],
  /** mosty bez zábradlí → bez podhledů a sloučené po 10 m → po 25 m (v 1 500 m má 720p pixel asi 2,4 m, ve 2 500 m 4 m) */
  bridgesFar: [1500, 2500],
  /**
   * vlastní modely památek (gotické věže #45, Petřínská rozhledna): plný model → okna jako obdélníky, makovice
   * jen hrotem, parapety plným pásem (okno 1,1 × 2,4 m má v 500 m na 720p ~1 × 3 px) → silueta (štíhlé věžičky
   * a fiály se čtyřmi stěnami, bez parapetů a malých oken); viz towerModels.ts a petrinTower v Landmarks.ts
   */
  landmarks: [350, 1000],
  /** vozy MHD: plný model (okna, dveře, podvozky, sběrače) → hrubý (pásy skříně, zjednodušené čelo) */
  vehicles: [140],
  /** Výletní lodě: detaily paluby a kolesa → členěná silueta → pásy oken bez detailů. */
  cruises: [110, 260],
  /**
   * diváci (attractions/crowd.ts, po buňkách): všichni → řídnutí na 45 % (postava 1,7 m má ve 220 m na 720p
   * ~4 px) → skrytí (v 650 m ~1,4 px)
   */
  crowd: [220, 650],
} as const;

/**
 * Dosah LOD0 domů od okraje dlaždice. Mezi diváky dáme přednost detailu lidí
 * před fasádami vzdálenými přes několik ulic. Podíl se týká jen živých diváků
 * u kamery. Při průletu zkrátíme dosah fasád o stejný počet metrů jako dohled
 * (viewFraction). LOD1 zachová střechy IPR. Obě omezení se nesčítají.
 */
export function buildingDetailRange(drawDistance: number, maxDist: number, spectatorShare: number, airFrac = 1): number {
  const share = Math.min(1, Math.max(0, spectatorShare));
  const fraction = Math.min(0.5 - 0.2 * share, airFrac - 0.5);
  return Math.min(maxDist, Math.max(400, drawDistance * fraction));
}

/** Společné měřítko vzdálených bloků. Výška ani dav se nesčítají. */
export function buildingBlockScale(airFrac: number, spectatorShare: number, drawDistance: number): number {
  const share = Math.min(1, Math.max(0, spectatorShare));
  const quality = Math.min(1, Math.max(0, (drawDistance - 1400) / 400));
  const crowdScale = 1 - (0.22 - 0.07 * quality) * share;
  return Math.min(airFrac, crowdScale, 0.9 + 0.1 * quality);
}

/**
 * LOD1 nese členité střechy i po odnačtení blízké dlaždice. Na střední a
 * nižší kvalitě je ponecháme ještě čtvrtinu dohledu za prolnutím fasád.
 * S přibývajícími živými diváky se tento pás zúží až na osminu dohledu.
 * S rostoucí kvalitou vracíme celý dosah LOD1. Druhý práh ani dohled
 * siluet neměníme. Pro úvodní scénu bez nastavení platí původní prahy.
 */
export function buildingBlockDistances(scale: number, detailRange: number, drawDistance?: number, spectatorShare = 0): readonly [number, number] {
  const full = LOD_DIST.blocks[0] * scale;
  const far = LOD_DIST.blocks[1] * scale;
  if (drawDistance === undefined || drawDistance >= 1800) return [full, far];
  const share = Math.min(1, Math.max(0, spectatorShare));
  const end = Math.min(full, detailRange + drawDistance * (2 - share) / 8);
  const quality = Math.max(0, (drawDistance - 1400) / 400);
  return [end + (full - end) * quality, far];
}

/**
 * Siluety LOD3 na střední kvalitě začínají už od `from` metrů, s kratším dohledem od `low`; zpět na LOD2 až
 * o `gap` blíž, než se zapnuly.
 */
export const COARSE_BLOCKS = { from: 2500, low: 3000, gap: 100 } as const;

/**
 * Práh LOD2 → LOD3. Na střední kvalitě 2,5 km (drobné domy tam mají pár pixelů v oparu), ke kvalitě vysoká se
 * plynule vrací celý dosah. Kratší práh nízké kvality a Ultra se nemění.
 * Mezi 60 a 150 m nad terénem se celý dosah vrací také: shora by ve vilových čtvrtích bez drobných domů zbyla holá zem.
 */
export function coarseBlockDistance(far: number, drawDistance?: number, ultra = false, heightAboveGround = 0): number {
  if (ultra || drawDistance === undefined || drawDistance >= 1800) return far;
  const quality = Math.max(0, (drawDistance - 1400) / 400), air = Math.min(1, Math.max(0, (heightAboveGround - 60) / 90));
  const from = drawDistance < 1400 ? COARSE_BLOCKS.low : COARSE_BLOCKS.from;
  return Math.min(far, from + (far - from) * Math.max(quality, air));
}

/**
 * Úroveň bloku domů s odstupem na zkráceném prahu siluet: jemnější blok zhrubne až o `gap` dál než práh, takže
 * kamera kroužící kolem prahu domy nepřepíná. Blíž než práh siluety nejsou nikdy.
 */
export function blockLevel(dist: number, [near, far]: readonly [number, number], coarseFrom: number, current: number): number {
  const level = lodLevel(dist, [near, coarseFrom]);
  return level === 2 && current < 2 && coarseFrom < far && dist <= Math.min(far, coarseFrom + COARSE_BLOCKS.gap) ? 1 : level;
}

/** násobek prahů LOD podle nastaveného dohledu (medium 1400 m = 1) */
export function lodScale(drawDistance: number): number {
  return Math.min(2, Math.max(0.7, drawDistance / 1400));
}

/** Úroveň mostu: 0 plná, 1 bez zábradlí, 2 a 3 zjednodušené. Měřítko dohledu posouvá jen dvě poslední, zpět k jemnější se vracejí s odstupem. */
export function bridgeLevel(dist: number, scale = 1, current = 0): number {
  return dist > LOD_DIST.bridges[0] ? 1 + lodLevelHyst(dist, LOD_DIST.bridgesFar, Math.max(1, scale), current - 1) : 0;
}

/** úroveň detailu pro vzdálenost: počet prahů (× scale), které vzdálenost překročila */
export function lodLevel(dist: number, thresholds: readonly number[], scale = 1): number {
  let l = 0;
  while (l < thresholds.length && dist > thresholds[l] * scale) l++;
  return l;
}

/**
 * Úroveň detailu s hysterezí: na hrubší úroveň se přepne při překročení prahu, zpět na jemnější až při
 * vzdálenosti o `margin` (podíl prahu) kratší. Kamera stojící na prahu tak nepřepíná sem a tam.
 */
export function lodLevelHyst(dist: number, thresholds: readonly number[], scale: number, current: number, margin = 0.08): number {
  const l = lodLevel(dist, thresholds, scale);
  if (l >= current) return l;
  return Math.max(l, lodLevel(dist * (1 + margin), thresholds, scale));
}

/**
 * Podíl dohledu pro vzdálené vrstvy (LOD1 bloky, stromy) podle výšky kamery nad terénem a nastaveného dohledu:
 * u země 1, od 150 m nad terénem clamp(dohled / 1800 m, 0,6, 1) (high 1, medium ~0,78, low 0,6), mezi tím lineárně.
 */
export function viewFraction(drawDistance: number, heightAboveGround: number): number {
  const target = Math.min(1, Math.max(0.6, drawDistance / 1800));
  const k = Math.min(1, Math.max(0, (heightAboveGround - 60) / 90));
  return 1 + (target - 1) * k;
}

/** Poslední metry před prahem: jemná geometrie se nekreslí dál než bez přechodu. */
export const LOD_BAND = { buildings: 28, landmarks: 30, trees: 14 } as const;

/** Počet pixelů hrubšího modelu v poli Bayer 4×4. */
export function lodSteps(distance: number, end: number, width: number): number {
  return Math.round(16 * Math.min(1, Math.max(0, 1 + (distance - end) / width)));
}
