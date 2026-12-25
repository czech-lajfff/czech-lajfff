// D121. Ověřená lokální síť, XZ po 10 µm, Y po mm. SHA-256 zdroje,
// opravy a dekódování hlídá převodník, SHA celého BIN načítač.
// Lokální otisk navíc brání záměně nebo změně líců mezi čtením a osazením.
const signatures = new Map([
  [27820693, { source: 2784771339, decoded: 1014859515, outline: 2640904004, mixed: true, shared: true }],
  [30325707, { source: 3832484230, decoded: 2753956976, outline: 4057836642, mixed: true, shared: true }],
  [2122812, { source: 671361673, decoded: 2193820675, outline: 4166072042, mixed: true, shared: true }],
  [30123528, { source: 4266159539, decoded: 464874723, outline: 1939147305, mixed: true, shared: true, details: true }],
  [585128463, { source: 3012788935, decoded: 283144814, outline: 3081897390, shell: 57 }],
  [86058, { source: 1585044598, decoded: 1712325968, outline: 3537736345, mixed: true, shared: true }],
  [28701197, { source: 3958297625, decoded: 1227036373, outline: 21763481, mixed: true, shared: true }],
  [28701198, { source: 475866179, decoded: 4139870124, outline: 755253292, mixed: true, shared: true }],
  [28701201, { source: 693554452, decoded: 3017366731, outline: 2382565643, mixed: true, shared: true }],
  [28701196, { source: 1341528913, decoded: 3952869156, outline: 2709850872, mixed: true, shared: true }],
  [69196, { source: 356166252, decoded: 1943847605, outline: 1270405152, mixed: true, shared: true }],
  [5651356, { source: 4025501258, decoded: 3418183369, outline: 2587193819, mixed: true, shared: true }],
  [31777120, { source: 649418447, decoded: 4074822814, outline: 2937623612, mixed: true, shared: true, details: true }],
  [927257805, { source: 704326660, decoded: 809950028, outline: 4228191934, mixed: true, shared: true }],
  [173673227, { source: 3333035639, decoded: 2862657248, outline: 2386661085, mixed: true, shared: true }],
  [142234, { source: 2187320373, decoded: 3656221201, outline: 3759212513, mixed: true, shared: true, details: true }],
  [30825681, { source: 619636264, decoded: 1278841581, outline: 3815464477, mixed: true, shared: true, details: true }],
  [141898348, { source: 3778594625, decoded: 1951801726, outline: 3271922817, mixed: true, shared: true }],
  [30751767, { source: 1670266850, decoded: 3984772029, outline: 945032485, mixed: true, shared: true }],
  [31518926, { source: 327594004, decoded: 301443688, outline: 3714176376, mixed: true, shared: true }],
  [30765096, { source: 3636145826, decoded: 450478499, outline: 3855548404, mixed: true, shared: true }],
  [30790254, { source: 3715053900, decoded: 1473341211, outline: 2679661793, mixed: true, shared: true }],
  [37052876, { source: 739746528, decoded: 1156211421, outline: 1381358818, mixed: true, shared: true }],
  [30094064, { source: 2460750103, decoded: 882702173, outline: 2951058153, mixed: true, shared: true }],
  [5651348, { source: 3643127355, decoded: 1177210834, outline: 2247447717, mixed: true, shared: true }],
  [34686709, { source: 2272990611, decoded: 3359238676, outline: 1209866278, mixed: true, shared: true }],
  [36975860, { source: 59944830, decoded: 4122067672, outline: 1296718044, mixed: true, shared: true }],
  [30872480, { source: 3016011954, decoded: 3834766240, outline: 2603266095, mixed: true, shared: true }],
  [29169107, { source: 3932512697, decoded: 2523841924, outline: 3211350097, mixed: true, shared: true }],
  [30774546, { source: 1666137913, decoded: 3947425260, outline: 2208696443, mixed: true, shared: true }],
  [29169152, { source: 1134708040, decoded: 657962611, outline: 2565587863, mixed: true, shared: true }],
  [173673110, { source: 451564551, decoded: 4264303347, outline: 3100725020, mixed: true, shared: true }],
  [179173605, { source: 3034006313, decoded: 3390619116, outline: 495346595, mixed: true, shared: true }],
  [31516049, { source: 2785097528, decoded: 27309794, outline: 2072380075, mixed: true, shared: true }],
  [77397, { source: 415670448, decoded: 2475788423, outline: 2563660439, mixed: true, shared: true }],
  [29169206, { source: 4007562308, decoded: 2186051884, outline: 1844509290, mixed: true, shared: true }],
  [30751773, { source: 3089878618, decoded: 2777898171, outline: 3719026581, mixed: true, shared: true }],
  [27820691, { source: 2146286908, decoded: 2801705607, outline: 3646249646, mixed: true, shared: true }],
  [173673013, { source: 3015777791, decoded: 3954922255, outline: 865990938, mixed: true, shared: true }],
  [29112562, { source: 2974072643, decoded: 4126781143, outline: 1413347183, mixed: true, shared: true }],
  [36975861, { source: 2174360290, decoded: 3892158030, outline: 2459891829, mixed: true, shared: true }],
  [30872470, { source: 3130439334, decoded: 1037885667, outline: 2116417130, mixed: true, shared: true }],
  [179172296, { source: 2101537002, decoded: 4073854569, outline: 4191902, mixed: true }],
  [67242, { source: 628268169, decoded: 3774232013, outline: 3443853594, mixed: true }],
  [29169102, { source: 3656760103, decoded: 3831420036, outline: 3002587236, mixed: true }],
  [73472, { source: 3635936673, decoded: 1784993126, outline: 1203231413, mixed: true }],
  [173673094, { source: 2732527154, decoded: 2747315384, outline: 3882397489, mixed: true }],
  [5117185, { source: 4125672372, decoded: 546721134, outline: 93691981, mixed: true }],
  [27820478, { source: 36575883, decoded: 769102359, outline: 2301252454, mixed: true }],
  [88192, { source: 1657977928, decoded: 2654153473, outline: 3237792501, mixed: true }],
  [30325783, { source: 3284110232, decoded: 3615567891, outline: 724581967 }],
  [74162, { source: 716968590, decoded: 211884495, outline: 2777540730 }],
  [31616969, { source: 1255083583, decoded: 1155892870, outline: 1178977193 }],
  [4440724, { source: 1501334083, decoded: 135036728, outline: 927865909 }],
]);

function signature(faces) {
  let h = 2166136261;
  for (const c of JSON.stringify(faces.map(f => [f.kind, f.points]))) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
}

function normal([a, b, c]) {
  const x = b[0] - a[0], y = b[1] - a[1], z = b[2] - a[2];
  const u = c[0] - a[0], v = c[1] - a[1], w = c[2] - a[2];
  return [y * w - v * z, z * u - x * w, x * v - y * u];
}

// Změna determinantu je lineární v posunu každého vrcholu
// (koeficienty jsou složky protější hrany) plus součiny chyb.
// Pro výšku stačí rezidua v rozích, uvnitř je chyba afinní.
function stableChange(from, to, ex, ey, ez, mixed) {
  const [x, y, z] = normal(from);
  let bound = 8 * ex * ez;
  for (let i = 0; i < 3; i++) {
    const a = from[i], b = from[(i + 1) % 3];
    bound += Math.abs(b[2] - a[2]) * ex + Math.abs(b[0] - a[0]) * ez;
  }
  const [u, v, w] = normal(to);
  // D123. Velká deska musí zachovat původní mez i po převodu.
  // U malých líců zůstává navíc omezení sklonu D121.
  if (mixed && y <= -.02 && v <= -.02 && y < -bound) {
    // Rozdíl dvou rovin je afinní. Vzájemná rezidua v obou sadách
    // vrcholů omezují výšku v celém jejich společném průmětu.
    const close = ([a, b, c], origin, vertices) => vertices.every(p =>
      Math.abs(a * (p[0] - origin[0]) + b * (p[1] - origin[1]) + c * (p[2] - origin[2])) <= -b * .001);
    return close([x, y, z], from[0], to) && close([u, v, w], to[0], from);
  }
  return y < -bound && v < 0 && Math.hypot(x, z) <= -2 * y && Math.hypot(u, w) <= -2 * v &&
    ey + (Math.abs(x) * ex + Math.abs(z) * ez) / -y <= .001;
}

export const stablePanel = points => checkPanel(points, false);
export const mixedPanel = points => checkPanel(points, true);

function checkPanel(points, mixed) {
  const ints = points.map(p => p.map((c, i) => Math.round(c * (i === 1 ? 1000 : 100000))));
  // Rozdíly uvnitř 500m dlaždice. I součet obou součinů se vejde do 53 bitů.
  if (!ints.flat().every(Number.isSafeInteger) || [0, 2].some(i =>
    Math.max(...ints.map(p => p[i])) - Math.min(...ints.map(p => p[i])) > 50000000) ||
    normal(ints)[1] >= 0) return false;
  const grid = ints.map(p => p.map((c, i) => c / (i === 1 ? 1000 : 100000)));
  const f32 = grid.map(p => p.map(Math.fround));
  const error = (source, i) => Math.max(...source.map((p, j) => Math.abs(p[i] - f32[j][i])));
  mixed = mixed && [points, grid, f32].every(t => normal(t)[1] <= -.02);
  return stableChange(points, grid, .000005, .0005, .000005, mixed) &&
    [grid, points].every(p => stableChange(p, f32, error(p, 0), error(p, 1), error(p, 2), mixed));
}

// D164. Spojovací stěny jsou v obou LOD, následující detaily jen v detailu.
// Svislý návrat mezi dvěma hranami štítu není výškovým polem. Zkoušíme
// ho v dominantní rovině stěny včetně obou přilehlých líců. Při řezu
// nesmí sloužit k dopočtu výšky ze souřadnic XZ.
export const shellEnd = id => signatures.get(id)?.shell;

export function validShell(faces, end) {
  const sides = faces.slice(0, end).filter(f => f.kind === 2).map(f => f.points);
  if (!sides.length || !faces.slice(end).every(f => f.kind === 2)) return false;
  const grid = p => p.map((c, i) => Math.round(c * (i === 1 ? 1000 : 100000)) / (i === 1 ? 1000 : 100000));
  function upright(t) {
    const n = normal(t);
    const axis = Math.abs(n[0]) > Math.abs(n[2]) ? 0 : 2;
    const q = t.map(grid);
    return [t, q, q.map(p => p.map(Math.fround))].every(r => {
      const m = normal(r);
      // Rozdíl ve směru hlavní vodorovné osy musí být pod 1 mm.
      return m[axis] * n[axis] > 0 && Math.abs(m[axis]) >= .02 &&
        Math.abs(m[1]) <= Math.abs(m[axis]) &&
        t.every(p => Math.abs(m.reduce((v, x, i) => v + x * (p[i] - r[0][i]), 0)) <= Math.abs(m[axis]) * .001);
    });
  }
  return faces.slice(0, end).every(({ kind, points: t }) => {
    if (kind === 2) return Math.hypot(...normal(t)) > 0;
    if (mixedPanel(t)) return true;
    const neighbours = sides.filter(s => s.filter(p => t.some(q => String(p) === String(q))).length === 2);
    return neighbours.length === 2 && [t, ...neighbours].every(upright) &&
      neighbours.every(s => normal(s).reduce((v, x, i) => v + x * normal(t)[i], 0) > 0);
  });
}

// Čtečka bez obrysu smí dostat pouze výsledek dekódování.
// Při osazení lze porovnat i zdroj, musí ale sedět otisk půdorysu.
export function stableRoof(id, faces, outline) {
  const expected = signatures.get(id);
  if (!expected) return false;
  const hash = signature(faces);
  const stamp = outline?.();
  const valid = expected.mixed ? mixedPanel : stablePanel;
  if ((stamp !== undefined && stamp !== expected.outline) ||
    (hash !== expected.decoded && (stamp === undefined || hash !== expected.source)) ||
    !(expected.shell ? validShell(faces, expected.shell) : faces.every(f => f.kind === 2 || (f.kind === 1 && valid(f.points))))) {
    throw new Error('Neověřená síť malých líců IPR.');
  }
  return true;
}

export function sharedPanels(id) {
  return signatures.get(id)?.shared === true;
}

// Tenké boční plochy jsou součástí ověřeného pláště vikýře.
export function completeDetails(id) {
  return signatures.get(id)?.details === true;
}
