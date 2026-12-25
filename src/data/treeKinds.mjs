// Druhy stromů a keřů sdílené pipeline (tools/build-world.mjs) a hrou (world/planting.ts, seasons.ts, trees.ts).
// Číslo druhu = pořadí v TREE_KINDS, ukládá se do dlaždic: nové druhy přidávej jen na konec.
export const TREE_KINDS = [
  'lipa', 'jirovec', 'platan', 'javor', 'dub', 'topol', 'briza', 'vrba', 'ovocny', 'tresen', 'akat', 'jinan',
  'smrk', 'borovice', 'tis', 'modrin', 'ker', 'plot', 'plot_zeleny',
];
export const KIND = Object.fromEntries(TREE_KINDS.map((k, i) => [k, i]));
/** druh v OSM chybí: známý je jen list (listnatý, jehličnatý), nebo nic; druh pak určí okolí a semínko */
export const BROAD = 253, NEEDLE = 254, UNKNOWN = 255;

/** rod (první slovo latinského nebo českého názvu) → druh ve hře s nejbližší siluetou a průběhem roku */
const GENUS = {
  tilia: 'lipa', lípa: 'lipa', aesculus: 'jirovec', jírovec: 'jirovec', platanus: 'platan', platan: 'platan', acerifolia: 'platan',
  acer: 'javor', javor: 'javor', liquidambar: 'javor', catalpa: 'lipa', corylus: 'lipa', paulownia: 'lipa', morus: 'lipa',
  quercus: 'dub', dub: 'dub', fagus: 'dub', buk: 'dub', carpinus: 'dub', habr: 'dub', juglans: 'dub', ořešák: 'dub', castanea: 'dub', ulmus: 'dub', jilm: 'dub',
  populus: 'topol', topol: 'topol', betula: 'briza', birch: 'briza', bříza: 'briza', salix: 'vrba', vrba: 'vrba', alnus: 'vrba', olše: 'vrba',
  malus: 'ovocny', jabloň: 'ovocny', pyrus: 'ovocny', hrušeň: 'ovocny', sorbus: 'ovocny', crataegus: 'ovocny', magnolia: 'ovocny',
  prunus: 'tresen', třešeň: 'tresen', subhirtella: 'tresen',
  robinia: 'akat', trnovník: 'akat', gleditsia: 'akat', styphnolobium: 'akat', sophora: 'akat', fraxinus: 'akat', jasan: 'akat', ailanthus: 'akat',
  ginkgo: 'jinan', jinan: 'jinan',
  picea: 'smrk', smrk: 'smrk', abies: 'smrk', jedle: 'smrk', pseudotsuga: 'smrk', sequoiadendron: 'smrk', metasequoia: 'modrin',
  pinus: 'borovice', borovice: 'borovice', cedrus: 'borovice', cedr: 'borovice',
  taxus: 'tis', tis: 'tis', thuja: 'tis', juniperus: 'tis', chamaecyparis: 'tis', buxus: 'tis', buchsbaum: 'tis',
  larix: 'modrin', modřín: 'modrin', taxodium: 'modrin',
};

/** druh z tagů OSM (species, taxon, genus i česky, pak leaf_type a leaf_cycle); bez nich UNKNOWN */
export function treeKind(t) {
  for (const key of ['species', 'taxon', 'genus', 'species:cs', 'taxon:cs', 'genus:cs']) {
    const g = GENUS[String(t[key] ?? '').trim().toLowerCase().split(/[\s,;]+/)[0]];
    if (g) return KIND[g];
  }
  if (t.leaf_type === 'needleleaved') return t.leaf_cycle === 'deciduous' ? KIND.modrin : NEEDLE;
  return t.leaf_type === 'broadleaved' || t.leaf_cycle === 'deciduous' ? BROAD : UNKNOWN;
}
