// Výška budov s jedním podlažím z RÚIAN podle rastru absolutních výšek budov IPR (#1419). Čistá logika bez souborů.
//
// `building:levels=1` z importu RÚIAN často neplatí a pravidlo „patro × 3,3 + 1“ pak dá 4,3 m i čtyřpatrovému domu.
// Kóta z rastru se použije jen tam, kde je dům jasně vyšší; přízemní domy, garáže a kůlny zůstanou beze změny.

/** rozdíl proti 4,3 m, od kterého se výška opraví (celé podlaží) */
export const MIN_RISE = 3.3;
/** nejmenší podíl plochy obrysu, ve kterém rastr vidí střechu, a nejmenší počet pixelů (1 m²) */
export const MIN_COVER = 0.6, MIN_PIXELS = 20;
/** rozpětí výšek jedné střechy (okap až hřeben); větší rozdíl znamená jiné křídlo */
export const ROOF_BAND = 6;
/** podíl plochy, který musí mít převládající křídlo, aby výška platila pro celý obrys */
export const MIN_SHARE = 0.5;
/** obrys v dlaždici pod tímto podílem plochy z OSM už není celý dům (zjednodušení ubere nejvýš pár procent) */
export const REMAINDER = 0.93;
/** okap: nejmenší podíl pixelů na metr výšky, kvantil spodku pásma a převýšení ploché střechy */
export const EAVE_DENSITY = 0.04, EAVE_QUANTILE = 0.05, FLAT_RISE = 1;
/** podíl střechy v jediném metru výšky, od kterého je střecha plochá se stupni */
export const FLAT_SHARE = 0.65;
/** sklon, od kterého plocha střechy není rovná (°), a nejmenší podíl rovné plochy, aby dům mohl být plochý se stupni */
export const FLAT_SLOPE = 8, FLAT_PART = 0.7;
const LOW = new Set(['garage', 'garages', 'carport', 'shed', 'hut', 'roof', 'greenhouse', 'kiosk', 'ruins', 'construction', 'bridge', 'container', 'static_caravan', 'allotment_house']);

/** Týká se pravidlo tohoto prvku? Jen cesta nebo relace (dům s dvorem) s jedním podlažím z RÚIAN, bez výšky v metrech a bez odsazení paty. */
export function isSingleStorey(el) {
  const t = el.tags ?? {};
  return (el.type === 'way' || el.type === 'relation') && !!t.building && t.building !== 'no' && !LOW.has(t.building)
    && t['building:levels'] === '1' && !!t['ref:ruian:building']
    && !(parseFloat(t.height) > 1) && !t.min_height && !t['building:min_level']
    && !(t['building:part'] && t['building:part'] !== 'no') && t.barrier !== 'city_wall'
    && t.location !== 'underground' && t.tunnel !== 'yes';
}

/** Rastr složený z dlaždic: { cell, tiles: [{ e0, n1, w, h, data }] }, e0/n1 = levý horní roh. 0 = bez budovy. */
export function rasterAt(raster, e, n) {
  for (const t of raster.tiles) {
    const i = Math.floor((e - t.e0) / raster.cell), j = Math.floor((t.n1 - n) / raster.cell);
    if (i >= 0 && j >= 0 && i < t.w && j < t.h) return t.data[j * t.w + i];
  }
  return undefined;
}

/**
 * Platné kóty střechy ve středech pixelů uvnitř obrysu [e, n, …], vzestupně, a počet všech středů uvnitř.
 * `level` = podíl plochy se sklonem pod FLAT_SLOPE.
 * Místo jednoho obrysu lze předat i pole obrysů (kusy zbytku a jejich dvory), vnitřek pak určuje parita.
 */
export function roofSamples(raster, outline, onSample) {
  const rings = Array.isArray(outline[0]) ? outline : [outline];
  const { cell } = raster, [{ e0, n1 }] = raster.tiles;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const ring of rings) for (let i = 0; i < ring.length; i += 2) {
    x0 = Math.min(x0, ring[i]); x1 = Math.max(x1, ring[i]); y0 = Math.min(y0, ring[i + 1]); y1 = Math.max(y1, ring[i + 1]);
  }
  const roof = [], xs = [], limit = Math.tan(FLAT_SLOPE * Math.PI / 180) * cell;
  let inside = 0, level = 0;
  // menší z rozdílů na obě strany: svislá hrana křídla, komínu ani souseda nesmí vypadat jako sklon
  const step = (v, e, n, de, dn) => {
    const a = rasterAt(raster, e + de, n + dn), b = rasterAt(raster, e - de, n - dn);
    return Math.min(a > 0 ? Math.abs(a - v) : Infinity, b > 0 ? Math.abs(b - v) : Infinity);
  };
  for (let j = Math.floor((n1 - y1) / cell); j <= (n1 - y0) / cell; j++) {
    const n = n1 - (j + 0.5) * cell;
    xs.length = 0;
    for (const ring of rings) for (let a = 0, b = ring.length - 2; a < ring.length; b = a, a += 2) {
      const na = ring[a + 1], nb = ring[b + 1];
      if ((na > n) !== (nb > n)) xs.push(ring[a] + ((n - na) / (nb - na)) * (ring[b] - ring[a]));
    }
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2)
      for (let i = Math.ceil((xs[k] - e0) / cell - 0.5); i <= Math.floor((xs[k + 1] - e0) / cell - 0.5); i++) {
        const e = e0 + (i + 0.5) * cell, v = rasterAt(raster, e, n);
        inside++;
        if (!(v > 0)) continue;
        roof.push(v);
        onSample?.(e, n, v);
        if (Math.hypot(step(v, e, n, cell, 0), step(v, e, n, 0, cell)) < limit) level++;
      }
  }
  return { roof: roof.sort((p, q) => p - q), inside, level: roof.length ? level / roof.length : 0 };
}

/**
 * Kóta převládající střechy: ze všech pásem vysokých ROOF_BAND se vezme nejčetnější a z něj 98. percentil (jako
 * u ručně ověřených domů). Nízké dvorní křídlo tak nezvedne komín ani sousední vysoký dům na pár pixelech.
 */
export function mainRoof(sorted) {
  let from = 0, count = 0;
  for (let a = 0, b = 0; a < sorted.length; a++) {
    while (b < sorted.length && sorted[b] <= sorted[a] + ROOF_BAND) b++;
    if (b - a >= count) { from = a; count = b - a; } // při shodě vyšší pásmo
  }
  return { asl: sorted[from + Math.floor(0.98 * (count - 1))], share: count / sorted.length, from };
}

/** Spodek souvislé střechy od pořadí `i` dolů: dokud v dalším metru leží aspoň `least` pixelů. */
function descend(sorted, i, least) {
  for (;;) {
    let j = i;
    while (j > 0 && sorted[j - 1] > sorted[i] - 1) j--;
    if (i - j < least) return i;
    i = j;
  }
}

/**
 * Výška převládající střechy nad okapem. Rastr vznikl z ploch 3D modelu, okap je proto spodek souvislé střechy.
 * Hledá se od středu převládajícího pásma: pásmo má pevnou výšku a u nižší střechy sahá až do dvorního křídla, od
 * kterého ji dělí prázdný metr. Bez takové mezery se pokračuje od spodku pásma. Pod FLAT_RISE je střecha plochá (0).
 * `level` je podíl rovné plochy z `roofSamples`.
 */
export function roofRise(sorted, from, asl, share = 1, level = 1) {
  const least = Math.max(1, EAVE_DENSITY * sorted.length), middle = Math.min(sorted.length - 1, from + Math.floor(share * sorted.length / 2));
  const gap = descend(sorted, middle, least), i = gap >= from + least ? gap : descend(sorted, from, least);
  // pár pixelů na kraji převládajícího pásma může patřit nižšímu přístavku
  const eave = i === from ? sorted[from + Math.floor(EAVE_QUANTILE * (sorted.length - 1 - from))] : sorted[i];
  const rise = Math.round((asl - eave) * 10) / 10;
  if (rise < FLAT_RISE) return 0;
  // Stupňovitý dům s plochými střechami (Müllerova vila): většina plochy v jedné výšce, šikmá střecha ji má rozloženou.
  // Rovný střed mezi šikmými křídly nebo nad mansardou nestačí (dům U Modrého sloupu), proto i podíl rovné plochy.
  return rise > 2 && level >= FLAT_PART && flatLevel(sorted, from, share) !== undefined ? 0 : rise;
}

/** Střed metru výšky, ve kterém leží aspoň FLAT_SHARE převládající střechy; bez takového metru undefined. */
export function flatLevel(sorted, from, share = 1) {
  const n = Math.round(share * sorted.length);
  let level = 0, start = from;
  for (let a = from, b = from; a < from + n; a++) {
    while (b < from + n && sorted[b] <= sorted[a] + 1) b++;
    if (b - a > level) { level = b - a; start = a; }
  }
  return level >= FLAT_SHARE * n ? sorted[start + (level >> 1)] : undefined;
}

/**
 * Kóta okraje převládající střechy: medián výšek těsně uvnitř obrysu po metrech, jen v pásmu `from` až `to`. Nižší křídlo nebo
 * přístavek na malé části obvodu ho na rozdíl od spodku celé střechy nestáhne dolů. Obrys jako u `roofSamples`.
 */
export function edgeEave(raster, outline, from, to) {
  const rings = Array.isArray(outline[0]) ? outline : [outline], found = [];
  const inside = (e, n) => {
    let is = false;
    for (const r of rings) for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2)
      if ((r[i + 1] > n) !== (r[j + 1] > n) && e < r[i] + (r[j] - r[i]) * (n - r[i + 1]) / (r[j + 1] - r[i + 1])) is = !is;
    return is;
  };
  for (const r of rings) for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    const de = r[i] - r[j], dn = r[i + 1] - r[j + 1], len = Math.hypot(de, dn);
    for (let s = 0.5; s < len; s++) {
      const e = r[j] + de * s / len, n = r[j + 1] + dn * s / len;
      let low = Infinity;
      for (const off of [0.75, 1.25, -0.75, -1.25]) {
        const pe = e - dn / len * off, pn = n + de / len * off, v = inside(pe, pn) ? rasterAt(raster, pe, pn) : 0;
        if (v >= from && v <= to) low = Math.min(low, v);
      }
      if (low < Infinity) found.push(low);
    }
  }
  return found.sort((p, q) => p - q)[found.length >> 1];
}

/** Pro ručně vybraný okraj je měření povinné. NaN by se v katalogu tiše změnilo na null. */
export function requiredEdgeRise(id, raster, rings, top) {
  const from = top - ROOF_BAND;
  const eave = edgeEave(raster, rings, from, top);
  if (!Number.isFinite(eave)) throw new Error(`Dům OSM ${id}: edgeEave nenašel na okraji střechy žádný vzorek v pásmu ${from.toFixed(1)}–${top.toFixed(1)} m n. m. Zkontrolujte rastr a seznam edge v keep-roof-tops.json.`);
  return Math.round((top - eave) * 10) / 10;
}

/** plocha obrysu [x, z, …] v m² */
export function outlineArea(p) {
  let a = 0;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) a += p[j] * p[i + 1] - p[i] * p[j + 1];
  return Math.abs(a / 2);
}

/**
 * Kusy domu, které hra opravdu kreslí, když je z obrysu OSM odečtená building:part (tools/lib/buildingParts.mjs);
 * jinak undefined. Kóta celého obrysu by u zbytku patřila odečtené věži: nízká podnož by vyrostla do její výšky.
 */
export function remainder(outline, pieces) {
  const area = pieces.reduce((s, b) => s + outlineArea(b.p) - (b.holes ?? []).reduce((h, r) => h + outlineArea(r), 0), 0);
  const yards = pieces.length === 1 && pieces[0].holes?.length;
  return pieces.length > 1 || yards || area < REMAINDER * outlineArea(outline) ? pieces.flatMap((b) => [b.p, ...(b.holes ?? [])]) : undefined;
}

/**
 * Rozhodnutí pro jeden dům. `foot` je kóta nejvyšší paty, od které hra výšku počítá.
 * `keepTop`: hlavní plocha v rastru neplatí, kóta zůstane na vrcholu, nebo na daném kvantilu střechy (tools/data/keep-roof-tops.json).
 * `flat`: podle ortofota má dům plochou střechu, i když rastr ukazuje skloněné plochy (tamtéž).
 * @returns { roofAsl } nebo { skip: důvod }
 */
export function surveyRoof(raster, ring, foot, levelHeight = 4.3, keepTop = false, flatRoof = false) {
  const { roof, inside, level: even } = roofSamples(raster, ring);
  if (roof.length < MIN_PIXELS) return { skip: 'malo-pixelu' };
  if (roof.length < MIN_COVER * inside) return { skip: 'pokryti' };
  const { asl, share, from } = mainRoof(roof);
  if (asl - foot < levelHeight + MIN_RISE) return { skip: 'prizemni' };
  if (share < MIN_SHARE) {
    // Členitý dům: žádné křídlo nemá polovinu plochy a výška z OSM (4,3 m) je zjevně špatná. Platí proto medián
    // střechy (polovina plochy je výš, polovina níž). Výška střechy nad okapem se u něj neměří (null), odhadne ji hra.
    const mid = roof[roof.length >> 1];
    return mid - foot < levelHeight + MIN_RISE ? { skip: 'clenity' } : { roofAsl: Math.round(mid * 10) / 10, rise: null, share, even };
  }
  const rise = roofRise(roof, from, asl, share, flatRoof ? 1 : even);
  // Stěny ploché střechy sahají až do kóty. 98. percentil by je zvedl do výšky strojovny nebo nástavby na malé části domu.
  // Hlavní plocha platí, jen když je blíž středu celé střechy (jinak je to nižší křídlo), a nikdy ne pod výšku z OSM.
  const flat = rise === 0 && !keepTop ? flatLevel(roof, from, share) : undefined, middle = roof[roof.length >> 1];
  const level = typeof keepTop === 'number' ? roof[Math.floor(keepTop * (roof.length - 1))] : flat !== undefined && Math.abs(flat - middle) < Math.abs(asl - middle) ? Math.min(asl, Math.max(foot + levelHeight, flat)) : asl;
  return { roofAsl: Math.round(level * 10) / 10, rise, share, even };
}
