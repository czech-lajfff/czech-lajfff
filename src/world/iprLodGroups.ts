import type { BuildingRec, Coords } from '../data/types';

type Footprint = Pick<BuildingRec, 'id' | 'p' | 'holes'>;
type Stamp = [id: number, detail: number, overview: number];
type Group = {
  owners: Stamp[];
  neighbours: Stamp[];
  replacedBy?: number;
  crossings?: [id: number, corner: number, edge: number, restored: number][];
  chains?: [id: number, chords: number[], restored: number][];
};

// D92: jeden zjednodušený blok může zasahovat do několika střech najednou.
// Přebíráme původní cesty z detailu, včetně otvorů. Zde jsou
// pouze vazby a otisky obou vrstev, žádné náhradní souřadnice.
const market = {
  // Tržiště. Na západní straně zůstává mezi průsečíky hrana přehledu
  // proti protějšímu domu v −4/0 i bez načtení jeho detailu.
  owners: [[5651356, 2587193819, 2306096463]], neighbours: [
    [69194, 2404917852, 1705885026],
    [69195, 58179557, 2400424415],
    [69197, 2896879253, 1584108735],
    [69193, 1974005116, 1634697771],
    [30325707, 4057836642, 1634543745],
    [30325077, 4113949288, 2050463088],
    [5651352, 1063809216, 3892905378],
    [30325074, 785314794, 1047409724],
  ], chains: [
    [30325707, [6], 2887019948],
    [30325074, [0, 2], 3076960654],
  ], crossings: [[5651352, 10, 2, 2740152168]]
} satisfies Group;

// Obě cesty podél styku u 85570 včetně dvou dvorů. Obdélník
// 86057 nemá společné kotvy, potřebuje celý obvod i dvůr.
export const NERUDOVA_COURT = 86058;
const nerudova: Group = {
  owners: [[NERUDOVA_COURT, 3537736345, 196285729]],
  neighbours: [[85570, 2322168867, 3917947269], [86057, 58439404, 2051170000]],
  chains: [[85570, [0, 5], 1527849852]]
};

export const JOSEFOV_BLOCK = 30123528;
const josefov: Group = {
  owners: [[JOSEFOV_BLOCK, 1939147305, 286191828]],
  neighbours: [[30123529, 1166272191, 1855641354], [30123532, 1012837745, 329974897], [30123530, 1499122881, 316306302]]
};

export const JOSEFOV_STEP = 27820693;
const step: Group = {
  owners: [[JOSEFOV_STEP, 2640904004, 3042386363]], neighbours: [[1321668611, 3981573724, 1754132779]]
};

// Při osazení třetí střechy se její obrys přebírá celý. Ostatní
// cesty na opačných stranách bloku zůstávají beze změny.
export const MARKET_STEP = 30325707;
const completeMarket: Group = {
  owners: [...market.owners, [69196, 1270405152, 1071183556], [MARKET_STEP, 4057836642, 1634543745]],
  neighbours: market.neighbours.filter(([id]) => id !== MARKET_STEP),
  chains: [...market.chains.filter(([id]) => id !== MARKET_STEP), [69197, [0, 1, 18], 792035239]],
  crossings: market.crossings,
};

const groups: Group[] = [
  completeMarket,
  step,
  josefov,
  nerudova,
  // K domu 69196 přiléhá ještě poslední tětiva. Při načtení starší
  // sestavy bez něj zůstane tato strana v přehledu původní.
  { ...market, owners: [...market.owners, [69196, 1270405152, 1071183556]],
    chains: [...market.chains, [69197, [0, 1, 18], 792035239]] },
  { ...market, replacedBy: 69196, chains: [...market.chains, [69197, [0, 1], 96656523]] },
  // Havelská. Obnovit styk se střechou, zachovat protější stranu bloku.
  { owners: [[173673227, 2386661085, 2083402248]], neighbours: [
    [128153, 1596749737, 1162169757],
    [4460726, 3572690263, 215325773],
    [173673157, 3135721934, 2345768855],
    [173673225, 303086697, 2724623149],
    [173673241, 636784721, 4283852771],
    [320522906, 2591700749, 458404547]
  ], chains: [
    [128153, [2], 1723569542],
    [173673225, [0, 1], 1758714894],
    [173673241, [0], 3519957316]
  ] },
  { owners: [[927257805, 4228191934, 2201841774]], neighbours: [
    [12549503, 3649276845, 690389243],
    [927243542, 1737772352, 4096002031]
  ], chains: [[12549503, [4], 2634046176], [927243542, [0], 757107042]] },
  { owners: [[141898348, 3271922817, 1433398688]], neighbours: [
    [141898353, 411781665, 1102996839]
  ] },
  { owners: [[30751767, 945032485, 1396225084]], neighbours: [
    [6826332, 3927570221, 2007599860],
    [27124757, 2595346798, 161162280],
    [27124759, 3764017992, 1332853476],
    [394112278, 3866244807, 1017228522]
  ] },
  { owners: [[30790254, 2679661793, 2057012155]], neighbours: [
    [30790252, 113779093, 824911776],
    [30790253, 3264062824, 3830050376]
  ] },
  { owners: [[30774546, 2208696443, 1584716729]], neighbours: [
    [30774548, 473883777, 673087084]
  ] },
  // U pasáže Merkur zasahuje kvádr 31515653 do 53 m² střechy.
  { owners: [[31516049, 2072380075, 2928612211]], neighbours: [
    [31515653, 1861455399, 2388509094],
    [31515649, 3412089929, 3119114792],
    [31515656, 2054460282, 1537109088],
    [31515648, 2815497392, 3836470111],
    [31515645, 2337206346, 2218057613],
    [31515644, 3819972870, 2123731576]
  ] },
  { owners: [[77397, 2563660439, 726913995]], neighbours: [
    [77395, 4150384794, 1347632799],
    [77396, 848995386, 2168684969]
  ] },
  { owners: [[29169206, 1844509290, 3775860054]], neighbours: [
    [60023, 1462508205, 1517124505],
    [60025, 2153909398, 1592926619],
    [60027, 2912924128, 1920450103]
  ] },
  { owners: [[173673013, 865990938, 4112637050]], neighbours: [
    [173673083, 3212373700, 102154835],
    [173673133, 3939314606, 709274959],
    [7098181, 3561995752, 1181852260],
    [1316953086, 4190001882, 1002812834]
  ] },
  // Kampa. Tětiva v přehledu jde přes sousední střechu.
  { owners: [[36975861, 2459891829, 599296168]], neighbours: [[36975859, 2772862133, 814992438]] },
  { owners: [[29112562, 1413347183, 3030716228]], neighbours: [
    [29112560, 3946368100, 4268784357],
    [29112565, 3876360395, 3884376276],
    [73235, 2842244224, 1056269209],
    [29112561, 3620898128, 2977932285],
    [5651358, 2170446043, 4008640428]
  ] },
  { owners: [[173673094, 3882397489, 1391831063]], neighbours: [[12551120, 1607052821, 4236044622]] },
  { owners: [[5117185, 93691981, 2351942589]], neighbours: [[12549432, 266108613, 2057851203]] },
  { owners: [[30325783, 724581967, 2591897778]], neighbours: [[30325784, 3539626252, 1496656571]] },
  { owners: [[74162, 2777540730, 1315187644]], neighbours: [[74161, 2912054647, 2925502585]] },
  { owners: [[4440724, 927865909, 2397281737]], neighbours: [[31616520, 2840041324, 45060672]] },
  { owners: [[26426952, 2201973692, 3016505751]], neighbours: [[26426954, 1918644400, 1620969964]] },
  { owners: [[36746187, 4288206231, 1453679402]], neighbours: [[36746180, 2375952204, 928367660]] },
  { owners: [[179164010, 4185753502, 2365470663]], neighbours: [[179164006, 2956319839, 960358433]] },
  { owners: [[31776143, 3483937788, 13363037]], neighbours: [[31776829, 3745354189, 4281793528]] },
  { owners: [[2850989, 2921811708, 1042299292]], neighbours: [[2437983, 2446443621, 2599836250], [173673056, 2774307233, 3715529458]] },
  { owners: [[37086978, 2116946662, 232467520]], neighbours: [[37086980, 3675467524, 3691178531]] },

  { owners: [[4265915, 2152116108, 2150531945]], neighbours: [[27909257, 1343210001, 513779708]] },
  { owners: [[173673070, 4240459539, 1935540690]], neighbours: [[173673075, 619574590, 2097896144]] },
  { owners: [[31776867, 3357934939, 394745040]], neighbours: [[31776865, 498647883, 1611490901], [31776868, 1906687876, 2548873801]] },

  { owners: [[31514843, 1562487936, 2205890782]], neighbours: [[31514845, 2395736223, 1157376007]] },
  // D98. Dosavadní soused 27909225 má vlastní střechu. Se dvěma
  // vlastníky zachováme stejný soubor obrysů jako u samotné 27909228.
  { owners: [
    [27909228, 2122519535, 4115019817],
    [27909225, 812779241, 3289505985]
  ], neighbours: [
    [27909223, 4164555719, 583817890],
    [27916535, 3068636574, 422376269],
    [27916536, 3274718062, 1263561713]
  ] },
  { owners: [[140575, 3501675486, 2117483567]], neighbours: [[42742293, 1331468478, 3418438719]] },
  { owners: [[31513597, 2182677610, 2063727635]], neighbours: [[31513596, 149797052, 3084032914]] },
  { owners: [[34114710, 1675736724, 1691742970]], neighbours: [[34114709, 3646265166, 2419417934]] },
  { owners: [[5912240, 1454933673, 4260795738]], neighbours: [[27851227, 894578016, 3187528667]] },
  { owners: [[31616665, 527427151, 782512083]], neighbours: [[430503887, 842013930, 3294333395]] },
  { owners: [[179176530, 1486894743, 3722790417]], neighbours: [[179176484, 3500138114, 1892127990]] },
  { owners: [[556379477, 2990693658, 3419594961]], neighbours: [[179173610, 4069891607, 1930984591]] },
  { owners: [
    [2390721, 1088067240, 1297532123]
  ], neighbours: [
    [179172302, 3513891386, 3832962220]
  ] },
  { owners: [
    [628001627, 3401836932, 1213729788]
  ], neighbours: [
    [1052956887, 2286139912, 4075853710]
  ] },
  { owners: [
    [86198, 4280186461, 2207343075]
  ], neighbours: [
    [86200, 2663259777, 1620098386]
  ] },
  // Tržiště. Obnovení domu 29169097 pokračuje až k 5651360.
  // Od D132 má jeden ze sousedů vlastní střechu. Se dvěma
  // vlastníky zachováme stejné obrysy ostatních tří sousedů.
  { owners: [[29169102, 3002587236, 2467259404], [29169107, 3211350097, 2284827120]], neighbours: [
    [29169097, 3874778992, 3630800176],
    [29169101, 935083701, 2956861982],
    [5651360, 2910853326, 1547960773]
  ] },
  { replacedBy: 29169107, owners: [[29169102, 3002587236, 2467259404]], neighbours: [
    [29169097, 3874778992, 3630800176],
    [29169101, 935083701, 2956861982],
    [29169107, 3211350097, 2284827120],
    [5651360, 2910853326, 1547960773]
  ] },
  // Nerudova. Obě obnovené strany dvora pokračují do dalšího domu.
  // Soused 73471 (Valdštejnský palác) má vlastní model a v přehledu z dálky není.
  // Bez jeho obnoveného obrysu klesl přírůstek dlaždice −3/−1 z 21017 na 20412 vrcholů (iprLodReserve.json).
  { owners: [[73472, 1203231413, 370178714]], neighbours: [
    [30765458, 498117170, 1282473908],
    [30765447, 2961402307, 977952988],
    [73474, 1700078390, 1228957659]
  ] },
  // Truhlářská. Druhý dvorní domek navazuje na třetí, obnovit všechny najednou.
  { owners: [[158484394, 519532992, 1512784901]], neighbours: [
    [158483749, 3106082826, 1381380951],
    [158484393, 3026859095, 1690903961],
    [158483772, 922183217, 3701084822],
  ] },
  { replacedBy: 179172296, owners: [
    [36733869, 170087573, 425070125],
    [36733872, 2463502237, 1756155457]
  ], neighbours: [
    [35101816, 3120852563, 3551069830],
    [179172296, 4191902, 1256092207],
    [36733871, 2316147071, 3309947905],
    [161469, 3653065616, 2408519956],
    [179172300, 1546083164, 4184908092]
  ] },
  // Truhlářská. Třetí vlastník nahrazuje původní obnovený obrys.
  { owners: [
    [36733869, 170087573, 425070125],
    [36733872, 2463502237, 1756155457],
    [179172296, 4191902, 1256092207]
  ], neighbours: [
    [35101816, 3120852563, 3551069830],
    [36733871, 2316147071, 3309947905],
    [161469, 3653065616, 2408519956],
    [179172300, 1546083164, 4184908092]
  ] },
  { owners: [
    [179172291, 1553752978, 2081246233],
    [179172304, 2308189421, 1064030471],
    [179172311, 2672781672, 3731424813]
  ], neighbours: [
    [35329644, 2722426140, 2049217989]
  ] },
  { owners: [
    [27124730, 1831983811, 2300144298]
  ], neighbours: [
    [27124725, 3927070757, 3321687634]
  ] },
  { owners: [
    [30001434, 2683556702, 2660050841]
  ], neighbours: [
    [66554, 1216286619, 1753360416],
    [1175032343, 255588464, 2373676336]
  ] },
  { owners: [
    [30763914, 3579612977, 2311150763]
  ], neighbours: [
    [274501592, 4278967949, 2284277907]
  ] },
  { owners: [
    [27851035, 3398831821, 118042385]
  ], neighbours: [
    [27851037, 27643058, 1249652230],
    [556379484, 2011919592, 1772429275]
  ] },
  { replacedBy: 27909225, owners: [
    [27909228, 2122519535, 4115019817]
  ], neighbours: [
    [27909223, 4164555719, 583817890],
    [27916535, 3068636574, 422376269],
    [27916536, 3274718062, 1263561713],
    [27909225, 812779241, 3289505985]
  ] },
];

export function stamp({ p, holes }: Footprint): number {
  let hash = 2166136261;
  for (const ring of [p, ...(holes ?? [])]) {
    hash = Math.imul(hash ^ ring.length, 16777619);
    for (const bits of new Uint32Array(ring.buffer, ring.byteOffset, ring.length)) {
      hash = Math.imul(hash ^ bits, 16777619);
    }
  }
  return hash >>> 0;
}

type Source = { group: Group; detail: Footprint[] };
export type Neighbours = Map<number, Coords> & { groups?: Source[] };
export type Seams = Map<number, Coords> & { courtyards?: Map<number, Coords[]> };

export function collectGroups(all: readonly Footprint[], selected: readonly Footprint[], paths: Neighbours) {
  for (const group of groups) {
    // V novém výběru se při neúplné aktivaci nesmí použít starší,
    // menší skupina a obnovit jen část společného bloku.
    if (group.replacedBy !== undefined && selected.some(b => b.id === group.replacedBy)) continue;
    if (!group.owners.some(([id]) => selected.some(b => b.id === id))) continue;
    // Ani při chybějícím členu skupiny neobnovit jen jednu společnou hranu.
    for (const [id] of group.neighbours) paths.delete(id);
    const detail: Footprint[] = [];
    for (const [id, hash] of [...group.owners, ...group.neighbours]) {
      const matches = all.filter(b => b.id >>> 0 === id);
      if (matches.length !== 1 || matches[0].id !== id || stamp(matches[0]) !== hash) break;
      const b = matches[0];
      detail.push({ id, p: b.p.slice(), holes: b.holes?.map(h => h.slice()) });
    }
    if (detail.length === group.owners.length + group.neighbours.length) {
      (paths.groups ??= []).push({ group, detail });
    }
  }
}

// Oba původní obvody musí mít stejný směr a každá kotva jediný protějšek.
// Otisk výsledku zahrnuje i původní dvory, ověřené spolu s celým blokem.
function restoreChords(near: Coords, far: Coords, chords: number[]): Coords | undefined {
  const anchors: number[] = [];
  for (let i = 0; i < far.length; i += 2) {
    let match = -1;
    for (let j = 0; j < near.length; j += 2) {
      if (near[j] !== far[i] || near[j + 1] !== far[i + 1]) continue;
      if (match !== -1) return;
      match = j;
    }
    if (match === -1) return;
    anchors.push(match);
  }
  const path: number[] = [];
  let perimeter = 0;
  for (const [i, start] of anchors.entries()) {
    const end = anchors[(i + 1) % anchors.length];
    const length = (end - start + near.length) % near.length;
    if (!length) return;
    perimeter += length;
    path.push(far[2 * i], far[2 * i + 1]);
    if (!chords.includes(i)) continue;
    for (let offset = 2; offset < length; offset += 2) {
      const j = (start + offset) % near.length;
      path.push(near[j], near[j + 1]);
    }
  }
  return perimeter === near.length ? Float32Array.from(path) : undefined;
}

// Jedna hrana přehledu přetíná obě ramena rohu detailu. Parametry
// vztahujeme k původním úsečkám, zaokrouhlujeme až výsledné průsečíky.
function retainOverviewEdge(near: Coords, far: Coords, corner: number, edge: number): Coords | undefined {
  const x = far[2 * edge], z = far[2 * edge + 1], next = (2 * edge + 2) % far.length;
  const dx = far[next] - x, dz = far[next + 1] - z;
  const k = 2 * corner;
  const path = new Float32Array(near.length + 2);
  path.set(near.subarray(0, k));
  path.set(near.subarray(k + 2), k + 4);
  let previous = 0;
  for (const offset of [0, 2]) {
    const i = (k + offset + near.length - 2) % near.length, j = (i + 2) % near.length;
    const ax = near[i], az = near[i + 1], ux = near[j] - ax, uz = near[j + 1] - az;
    const det = ux * dz - uz * dx;
    if (!det) return;
    const t = ((x - ax) * dz - (z - az) * dx) / det;
    const u = ((x - ax) * uz - (z - az) * ux) / det;
    if (!(t > 0 && t < 1 && u > previous && u < 1)) return;
    previous = u;
    path[k + offset] = ax + t * ux;
    path[k + offset + 1] = az + t * uz;
  }
  if (path[k] === path[k + 2] && path[k + 1] === path[k + 3]) return;
  return path;
}

export function restoreGroups(coarse: readonly Footprint[], sources: readonly Source[] | undefined,
  active: ReadonlyMap<number, Footprint>, result: Seams) {
  for (const { group, detail } of sources ?? []) {
    if (!group.owners.every(([id, hash]) => active.get(id)?.id === id && stamp(active.get(id)!) === hash) ||
        group.neighbours.some(([id]) => active.has(id))) continue;
    if (![...group.owners, ...group.neighbours].every(([id, hash, far], i) => {
      const rows = coarse.filter(b => b.id === id);
      return rows.length === 1 && stamp(rows[0]) === far && detail[i]?.id === id && stamp(detail[i]) === hash;
    })) continue;
    const neighbours = detail.slice(group.owners.length);
    if (group.chains && !group.chains.every(([id, chords, hash]) => {
      const index = neighbours.findIndex(b => b.id === id);
      const b = neighbours[index];
      const p = restoreChords(b.p, coarse.find(row => row.id === id)!.p, chords);
      if (!p || stamp({ ...b, p }) !== hash) return false;
      neighbours[index] = { ...b, p };
      return true;
    })) continue;
    if (group.crossings && !group.crossings.every(([id, corner, edge, hash]) => {
      const index = neighbours.findIndex(b => b.id === id);
      const b = neighbours[index];
      const p = retainOverviewEdge(b.p, coarse.find(row => row.id === id)!.p, corner, edge);
      if (!p || stamp({ ...b, p }) !== hash) return false;
      neighbours[index] = { ...b, p };
      return true;
    })) continue;
    for (const { id, p, holes } of neighbours) {
      if (id === 26426954) {
        // Nerudova. Rozdělíme pouze tětivu 8–10. Celý detail by
        // na opačné straně zasáhl do bloku 420783556 v přehledu.
        result.set(id, Float32Array.of(...p.slice(0, 2), ...p.slice(8, 22)));
        continue;
      }
      if (id === 27909257) {
        // D104. Z detailu jen cesta 4–5–6–7 proti domu 4265915.
        // Tětivu 0–3 u 4265916 neměníme. Obě pořadí ověřily otisky výše.
        result.set(id, Float32Array.of(...p.slice(0, 2), ...p.slice(6)));
        continue;
      }
      result.set(id, p);
      (result.courtyards ??= new Map()).set(id, holes ?? []);
    }
  }
}

export function courtFootprints(coarse: readonly Footprint[]): Footprint[] {
  const members = [...nerudova.owners, ...nerudova.neighbours, ...josefov.owners, ...josefov.neighbours, ...step.owners, ...step.neighbours,
    ...completeMarket.owners, ...completeMarket.neighbours];
  return coarse.filter(b => members.some(([id]) => id === b.id)).map(b => ({ id: b.id, p: b.p.slice() }));
}

// Otisky sousedů a sestavení výsledné cesty ověřit před aktivací
// vlastníka i v detailu. Do přehledu se nikdy nevrátí jen jeden dvůr.
export function validCourts(coarse: readonly Footprint[], paths: Neighbours, owner: Footprint): boolean {
  const result: Seams = new Map();
  restoreGroups(coarse, paths.groups, new Map([[owner.id, owner]]), result);
  const group = owner.id === JOSEFOV_BLOCK ? josefov : owner.id === JOSEFOV_STEP ? step : nerudova;
  return group.neighbours.every(([id]) => result.courtyards?.has(id));
}

export function validMarket(coarse: readonly Footprint[], paths: Neighbours, active: ReadonlyMap<number, { rec: Footprint }>) {
  const members = new Map<number, Footprint>();
  for (const [id] of completeMarket.owners) {
    const placed = active.get(id);
    if (!placed) return false;
    members.set(id, placed.rec);
  }
  const result: Seams = new Map();
  restoreGroups(coarse, paths.groups, members, result);
  return completeMarket.neighbours.every(([id]) => result.has(id));
}
