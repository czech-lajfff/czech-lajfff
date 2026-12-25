// Stromy z digitálního modelu povrchu (#1404, docs/ZAHRADY.md). Čistá logika bez souborů a bez dat OSM.

/** nejnižší strom a největší uvěřitelný (vyšší bývají stožáry a jeřáby), nejmenší šířka koruny v m */
export const MIN_TREE = 3, MAX_TREE = 35, MIN_CROWN = 2;

/**
 * Najde vrcholy korun v mřížce výšek nad zemí (1 m, 0 = nic nebo budova). Koruna = okolí vrcholu, kde povrch klesá a
 * neklesne pod polovinu jeho výšky. Vrací [sloupec, řádek, výška, průměr koruny], nejvyšší první.
 */
export function findTrees(grid, w, h) {
  // vyhlazení 3 × 3: jednotlivé větve netvoří samostatné stromy
  const s = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    if (!grid[i]) continue;
    let sum = 0, k = 0;
    for (const [d, f] of [[0, 4], [1, 2], [-1, 2], [w, 2], [-w, 2], [w + 1, 1], [w - 1, 1], [-w + 1, 1], [-w - 1, 1]]) if (grid[i + d]) { sum += grid[i + d] * f; k += f; }
    s[i] = sum / k;
  }
  const tops = [];
  for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) {
    const v = s[y * w + x];
    if (v < MIN_TREE || v > MAX_TREE) continue;
    // Vyšší strom má širší korunu, další vrchol blíž než její poloměr je tatáž koruna.
    const r = Math.min(4, Math.max(1.5, 0.8 + v * 0.16)), n = Math.ceil(r);
    let top = true;
    for (let dy = -n; dy <= n && top; dy++) for (let dx = -n; dx <= n; dx++) {
      if ((!dx && !dy) || dx * dx + dy * dy > r * r) continue;
      const o = s[(y + dy) * w + x + dx] ?? 0;
      if (o > v || (o === v && (dy < 0 || (!dy && dx < 0)))) { top = false; break; }
    }
    if (top) tops.push([x, y, v]);
  }
  tops.sort((a, b) => b[2] - a[2] || a[1] - b[1] || a[0] - b[0]);
  const owner = new Int32Array(w * h).fill(-1), size = tops.map(() => 0);
  const queue = tops.map(([x, y, v], t) => [y * w + x, t, v]);
  // koruny rostou současně po vrstvách, takže si sousední stromy plochu rozdělí
  for (let q = 0; q < queue.length; q++) {
    const [i, t, above] = queue[q];
    if (owner[i] >= 0 || !s[i] || s[i] > above + 0.3 || s[i] < tops[t][2] * 0.5) continue;
    const x = i % w, y = (i - x) / w;
    if (Math.hypot(x - tops[t][0], y - tops[t][1]) > 7) continue;
    owner[i] = t; size[t]++;
    if (x > 0) queue.push([i - 1, t, s[i]]);
    if (x < w - 1) queue.push([i + 1, t, s[i]]);
    if (y > 0) queue.push([i - w, t, s[i]]);
    if (y < h - 1) queue.push([i + w, t, s[i]]);
  }
  return tops.map(([x, y, v], t) => [x, y, v, 2 * Math.sqrt(size[t] / Math.PI)]).filter((t) => t[3] >= MIN_CROWN);
}
