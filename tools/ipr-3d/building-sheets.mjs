// Pouze offline. List se volí pro celé okno dávky včetně lemu, ne pro jednotlivý dům.
import { execFileSync } from 'node:child_process';
import { matchSharedBuilding } from './shared-building.mjs';
import { matchApprovedCompound } from './compound-buildings.mjs';
import { clippedSlot, matchClipped } from './clipped-buildings.mjs';
import { matchPart, partSlot } from './object-parts.mjs';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { source as east } from './candidates/p1-vychod-sever.mjs';
import { matchBuildings, prepareObjects } from './pilot.mjs';
import { krovakBounds } from './projection.mjs';
import { readShapeArchive } from './shapefile.mjs';
import { southSheets } from './south-sources.mjs';
import { ATTRIBUTION, LICENSE, SOURCES, fileDigest } from './sources.mjs';

// Pouze pro offline výběr; datový podklad © IPR Praha (CC BY 4.0).
const west = {
  id: '14d6e8bc7bde460bb7b96bf8c9b35e93',
  file: 'BD3_Prah_8-1_shp.zip',
  revision: '2020-07-17',
  date: '2023-11-20',
  bytes: 73975268,
  sha256: '6f94379c6a57570ecc4c23a242478f6e7be6f1ec113cb7878313292be1777a7b',
  url: 'https://www.arcgis.com/sharing/rest/content/items/14d6e8bc7bde460bb7b96bf8c9b35e93/data',
};

const north54 = {
  id: 'd5ed6eaaa5cb4565a2ddba2e5fee2a09',
  file: 'BD3_Prah_4-0_shp.zip',
  revision: '2020-07-17',
  date: '2023-11-20',
  bytes: 45259100,
  sha256: '13623b65be545ba55e31df4067348b2c73dd8fd42d06c3b3831a8d2fd9023973',
  url: 'https://www.arcgis.com/sharing/rest/content/items/d5ed6eaaa5cb4565a2ddba2e5fee2a09/data',
};
const north55 = {
  id: '58784d3884df4a559f82c3de560aefdf',
  file: 'BD3_Prah_5-0_shp.zip',
  revision: '2020-07-17',
  date: '2023-11-20',
  bytes: 62725176,
  sha256: '79ec0e87c7766b744c20432d8b591415710e9de67a7fcec2b05cf68d6ddc16e0',
  url: 'https://www.arcgis.com/sharing/rest/content/items/58784d3884df4a559f82c3de560aefdf/data',
};
const east54 = {
  id: '07bf63bdb6854fab805505eb2ef211ec',
  file: 'BD3_Prah_4-1_shp.zip',
  revision: '2020-07-17',
  date: '2023-11-20',
  bytes: 41242053,
  sha256: '99a8590337dca64c802190afd149d9864956871494e31b98259725954a71e4f6',
  url: 'https://www.arcgis.com/sharing/rest/content/items/07bf63bdb6854fab805505eb2ef211ec/data',
};

const east55 = {
  id: 'b511f7d05c06423a8df4f6aab7e54a33',
  file: 'BD3_Prah_5-1_shp.zip',
  revision: '2020-07-17',
  date: '2023-11-20',
  bytes: 60647905,
  sha256: '359721f98737e8d71415dd71daea79def681e477647b26254094fe690130d9f3',
  url: 'https://www.arcgis.com/sharing/rest/content/items/b511f7d05c06423a8df4f6aab7e54a33/data',
};

const north56 = {
  id: '6cb8ea4959334b27848420b2bc97aff3',
  file: 'BD3_Prah_6-0_shp.zip',
  revision: '2020-07-17',
  date: '2023-11-20',
  bytes: 62355588,
  sha256: 'da7b7cc5f187a730e9c9045bde494dc3e5dfcf575267ed5b03df971ef6e9d91a',
  url: 'https://www.arcgis.com/sharing/rest/content/items/6cb8ea4959334b27848420b2bc97aff3/data',
};
const north57 = {
  id: '189497535778464db9db4e8903f5422e',
  file: 'BD3_Prah_7-0_shp.zip',
  revision: '2020-07-17',
  date: '2023-11-20',
  bytes: 80805131,
  sha256: 'cae28ca2c8e299a6f992da39e0b64b64bc8df5b8df8134e2f35c17ef2600b08e',
  url: 'https://www.arcgis.com/sharing/rest/content/items/189497535778464db9db4e8903f5422e/data',
};
const north58 = {
  id: '9f9cde999495446fa2e8d70731bb4c38',
  file: 'BD3_Prah_8-0_shp.zip',
  revision: '2020-07-17',
  date: '2023-11-20',
  bytes: 83663990,
  sha256: '691945ec73b73e1fd2c18e6271f84ee31295f848f1e669fb0960216d583158c5',
  url: 'https://www.arcgis.com/sharing/rest/content/items/9f9cde999495446fa2e8d70731bb4c38/data',
};

const inventoryArchive = (id, file, bytes, sha256) => ({
  id, file, revision: '2020-07-17', date: '2023-11-20', bytes, sha256,
  url: `https://www.arcgis.com/sharing/rest/content/items/${id}/data`,
});

const southeast54 = {
  '54-2': inventoryArchive('b7e276f7b53a4d628caf36b72ee821bd', 'BD3_Prah_4-2_shp.zip', 43067162,
    '93133a673df3e2b9f1491deb1ae1fd68329b16b22c33c3e7cfa50f140aca09b9'),
  '54-3': inventoryArchive('0d66f89f87c84a7c929e495557f6d6cf', 'BD3_Prah_4-3_shp.zip', 52640104,
    'cb07f561ac9df09d5fc1ae53a1116a31facd89baa81708e18378eb891d04a428'),
  '54-4': inventoryArchive('d47d079424764e32a6b7ba4e31fbd79e', 'BD3_Prah_4-4_shp.zip', 39280076,
    '8adc1f8036467a0cf03c4e9408c47cd1360c0ee8740ee0c4bb6c61eeda7c4d16'),
  '55-3': inventoryArchive('17f34d6aedba416e8ab3a0fcf9ac0db9', 'BD3_Prah_5-3_shp.zip', 50254028,
    '9ef60cf30bb8085146cc98945c5a5cbc50cbb3a06a99d1f71c448d3506a522cd'),
  '55-4': inventoryArchive('0b43b57598994085b5f6285937eeba2b', 'BD3_Prah_5-4_shp.zip', 58557715,
    '9cf56ed8ef3a35209cda907755db9e287c89ac5d5bf76537025a15ceca739a0a'),
  '56-4': inventoryArchive('bbd61b6eec3d40d49df8b81ecadadb7b', 'BD3_Prah_6-4_shp.zip', 40651734,
    '989aec583ae56529d2ab6dd88c09ff375ff58e7abc22f90c49c2438cdd8cf870'),
};

// Západní a jižní listy Prahy; metadata z inventory-snapshot.json, obálky z hlaviček SHP.
const westSouthSheets = new Map([
  ['57-4', { ml: 'Prah74', extent: [-745003, -1050015, -742492, -1047991], source: inventoryArchive(
    'ce9a340abc1445feb86ee639a9921573', 'BD3_Prah_7-4_shp.zip', 56461881,
    '5e0c57277cc676c2d0ffc98ab0ac62f3bced26033e84d2f4c84d286a331cef7e') }],
  ['58-2', { ml: 'Prah82', extent: [-747519, -1046034, -744986, -1043981], source: inventoryArchive(
    'a8978dd720fb4d6f91892083b5af9fcc', 'BD3_Prah_8-2_shp.zip', 77154413,
    '5387cf25a3c48a76d86bfd82e2360ca9c1d64266bb422dd50ca28356277cbbb1') }],
  ['58-3', { ml: 'Prah83', extent: [-747515, -1048009, -744987, -1045976], source: inventoryArchive(
    '7dd336c1bf51436ab7ec5b4ca5f53ef7', 'BD3_Prah_8-3_shp.zip', 19244376,
    '799588064ab408d317c40445b6380419fc0d3df972651873782480b815a8daa8') }],
  ['58-4', { ml: 'Prah84', extent: [-747507, -1050007, -744997, -1047981], source: inventoryArchive(
    '158bc1c3486e408ebee30da2558c477d', 'BD3_Prah_8-4_shp.zip', 26669724,
    'cdd7edbedf0414360e98dd6b9388ce6dfa89e8c2220d635ae5d884358a205bc5') }],
  ['59-0', { ml: 'Prah90', extent: [-750095, -1042057, -747488, -1039997], source: inventoryArchive(
    '7aa60e6ad5b04b04880f5828105ff1c4', 'BD3_Prah_9-0_shp.zip', 33266447,
    '69ff97d53cd3d3b681618b85e189ad5e42c7a483694d6009342d3326e427198a') }],
  ['59-1', { ml: 'Prah91', extent: [-750006, -1044029, -747485, -1041984], source: inventoryArchive(
    '5116ea18845b4c9dbcb2d6a40d620d00', 'BD3_Prah_9-1_shp.zip', 43415950,
    '2ca181d4121ec8e487abc2dcc33e3d0675bcfe3b73615acc823c75d13269eb4f') }],
  ['59-2', { ml: 'Prah92', extent: [-750039, -1046033, -747473, -1043986], source: inventoryArchive(
    '88f5a62785ec4413b1ec2fcc4a107e80', 'BD3_Prah_9-2_shp.zip', 27205710,
    'd972794b78a238a9111ce2fd2662ddc29e1cc0dec5cff08876b8daba3d855507') }],
  ['59-3', { ml: 'Prah93', extent: [-750014, -1048007, -747493, -1045989], source: inventoryArchive(
    '3086e7c9907b45028686c1c920093cc1', 'BD3_Prah_9-3_shp.zip', 35044778,
    '7b5639554f71f15975dc9ca22d2cc59e4ad3053b331e1d9113b201ebc1676e07') }],
  ['59-4', { ml: 'Prah94', extent: [-749837, -1050029, -747496, -1047958], source: inventoryArchive(
    '5641ea996d254da7a6b6929b66f30f08', 'BD3_Prah_9-4_shp.zip', 24955239,
    'c0a201c87171b970958165b7b0d3978ac95fda778b97e85362323a3726593a8b') }],
]);

// Severní řada listů mimo klad Prahy (Krav, řady 8 a 9) pro sever Prahy 8. Délka, SHA-256 a adresa
// podle inventory-snapshot.json, obálky z hlaviček BD3_Krav*.shp. List 29-8 nemá v katalogu archiv.
const krav49 = {
  id: 'e0b972cc9a5446179ed9ac57c5d93db8',
  file: 'BD3_Krav_4-9_shp.zip',
  revision: '2020-07-17',
  date: '2023-11-20',
  bytes: 38121515,
  sha256: '108c3d4f6688c587f03f72682febff87016f35e9dd8677b1d605f8d6eb033b59',
  url: 'https://www.arcgis.com/sharing/rest/content/items/e0b972cc9a5446179ed9ac57c5d93db8/data',
};
const krav59 = {
  id: '4b6f41bedf1d413593e8147b9c6d20ed',
  file: 'BD3_Krav_5-9_shp.zip',
  revision: '2020-07-17',
  date: '2023-11-20',
  bytes: 64664591,
  sha256: '3d150d0bd61932b963308c16eaad5d3052800bb4cc62157c2320228bf2b9f3c1',
  url: 'https://www.arcgis.com/sharing/rest/content/items/4b6f41bedf1d413593e8147b9c6d20ed/data',
};
const krav69 = {
  id: 'd5aeb0ec4bbd4933a1242fc275b82e4f',
  file: 'BD3_Krav_6-9_shp.zip',
  revision: '2020-07-17',
  date: '2023-11-20',
  bytes: 46351333,
  sha256: '4c49ff3308344935b7c492331e142f01b213d9216e141494e25f026b9d4c4505',
  url: 'https://www.arcgis.com/sharing/rest/content/items/d5aeb0ec4bbd4933a1242fc275b82e4f/data',
};
const krav79 = {
  id: 'd80a6a61701c4fd0806bc9ac8fc6b8ab',
  file: 'BD3_Krav_7-9_shp.zip',
  revision: '2020-07-17',
  date: '2023-11-20',
  bytes: 34421363,
  sha256: '174b42e03f4565a4a302221eaba529457e9010b3d55003d2e04709f6d42a1547',
  url: 'https://www.arcgis.com/sharing/rest/content/items/d80a6a61701c4fd0806bc9ac8fc6b8ab/data',
};
const krav89 = {
  id: '06fce6cd6e3541f8aee855e4592870a5',
  file: 'BD3_Krav_8-9_shp.zip',
  revision: '2020-07-17',
  date: '2023-11-20',
  bytes: 21904074,
  sha256: 'b1bc421e83a0c9315133df375fbf2c191dd0b635850994467bcc9ad473525a85',
  url: 'https://www.arcgis.com/sharing/rest/content/items/06fce6cd6e3541f8aee855e4592870a5/data',
};
const krav99 = {
  id: '36081c5b62a24731983affcc86c6d034',
  file: 'BD3_Krav_9-9_shp.zip',
  revision: '2020-07-17',
  date: '2023-11-20',
  bytes: 28735964,
  sha256: 'e6f58036bfe217595429e625a07d0653d49a3cc4464da845f5c276815d4c09b0',
  url: 'https://www.arcgis.com/sharing/rest/content/items/36081c5b62a24731983affcc86c6d034/data',
};
const krav58 = {
  id: '7393cd510afd4e60a1ce831b470f40a3',
  file: 'BD3_Krav_5-8_shp.zip',
  revision: '2020-07-17',
  date: '2023-11-20',
  bytes: 34055282,
  sha256: '162db6f985be3aa097c3f55a01f16573ae9e3898306b3a8bfd732075389850d1',
  url: 'https://www.arcgis.com/sharing/rest/content/items/7393cd510afd4e60a1ce831b470f40a3/data',
};
const krav68 = {
  id: 'c996f43531b54e3cbaa7d33490e1e3d5',
  file: 'BD3_Krav_6-8_shp.zip',
  revision: '2020-07-17',
  date: '2023-11-20',
  bytes: 39229644,
  sha256: '5067db0d33963597598769e887b3409029d2257cbb6b397e874ac9e9c04cbc28',
  url: 'https://www.arcgis.com/sharing/rest/content/items/c996f43531b54e3cbaa7d33490e1e3d5/data',
};
const krav78 = {
  id: '3d80f54c06df41b59463a987ebfbf88f',
  file: 'BD3_Krav_7-8_shp.zip',
  revision: '2020-07-17',
  date: '2023-11-20',
  bytes: 35191446,
  sha256: '4e2517d6bf4affeb58b526eeb26bea1bed82bbc40b5a7ff825e1e449802df898',
  url: 'https://www.arcgis.com/sharing/rest/content/items/3d80f54c06df41b59463a987ebfbf88f/data',
};
const krav88 = {
  id: '3c82c6c22cfb45aa8efded7977f25438',
  file: 'BD3_Krav_8-8_shp.zip',
  revision: '2020-07-17',
  date: '2023-11-20',
  bytes: 25036240,
  sha256: 'd0e03511b86920bcd182cf8ce1d91d7ee080885a1d7a8a262cdaa5b0518fefa2',
  url: 'https://www.arcgis.com/sharing/rest/content/items/3c82c6c22cfb45aa8efded7977f25438/data',
};

// Obálky SHP v EPSG:5514, zaokrouhlené ven na metry. Budovy přesahují klad listů.
const definitions = new Map([
  // Jižní řada pro dlaždice P4/P10; obálky jsou z hlaviček SHP v EPSG:5514.
  ...Object.entries(southeast54).map(([sheet, source]) => [sheet, {
    source, ml: `Prah${sheet.slice(1).replace('-', '')}`, extent: {
      '54-2': [-737510, -1046014, -734994, -1043988],
      '54-3': [-737531, -1048008, -734944, -1045979],
      '54-4': [-737511, -1050018, -734991, -1047991],
      '55-3': [-740067, -1048016, -737486, -1045980],
      '55-4': [-740018, -1050054, -737495, -1047991],
      '56-4': [-742528, -1050008, -739955, -1047989],
    }[sheet],
  }]),
  // Severní řada; obálky z hlaviček BD3_Prah40.shp až BD3_Prah80.shp. Listy 56-0 až 58-0
  // zasahují do oken sedmi dávek Prahy 1 a 2 vydaných před jejich zavedením. Podle rozhodnutí
  // vlastníka (varianta A) tyto dávky zůstávají beze změny jako výslovná výjimka `releasedBefore`.
  ['54-0', { source: north54, ml: 'Prah40', extent: [-737759, -1042020, -734980, -1039991] }],
  ['55-0', { source: north55, ml: 'Prah50', extent: [-740036, -1042040, -737484, -1039989] }],
  ['56-0', { source: north56, ml: 'Prah60', extent: [-742508, -1042035, -739991, -1039998] }],
  ['57-0', { source: north57, ml: 'Prah70', extent: [-745032, -1042011, -742473, -1039951] }],
  ['58-0', { source: north58, ml: 'Prah80', extent: [-747521, -1042016, -744975, -1039992] }],
  // Východní okraj Prahy 3 (T16); obálka z hlavičky archivu BD3_Prah_4-1_shp.zip.
  ['54-1', { source: east54, ml: 'Prah41', extent: [-737513, -1044010, -734979, -1041961] }],
  // Mapový list Prahy 3 na východě; obálka z hlavičky archivu BD3_Prah_5-1_shp.zip.
  ['55-1', { source: east55, ml: 'Prah51', extent: [-740011, -1044096, -737483, -1041996] }],
  ['56-1', { source: east, ml: 'Prah61', extent: [-742542, -1044023, -739987, -1041975] }],
  ['57-1', { source: SOURCES.buildings, ml: 'Prah71', extent: [-745007, -1044012, -742473, -1041929] }],
  ['58-1', { source: west, ml: 'Prah81', extent: [-747511, -1044023, -744955, -1041971] }],
  // Řady 9 a 8 severně od řady 0 (Bohnice, Čimice, Kobylisy, Střížkov); obálky z hlaviček
  // BD3_Krav49.shp až BD3_Krav99.shp a BD3_Krav58.shp až BD3_Krav88.shp.
  ['24-9', { source: krav49, ml: 'Krav49', extent: [-737510, -1040028, -734974, -1037989] }],
  ['25-9', { source: krav59, ml: 'Krav59', extent: [-740012, -1040007, -737490, -1037991] }],
  ['26-9', { source: krav69, ml: 'Krav69', extent: [-742513, -1040008, -739982, -1037960] }],
  ['27-9', { source: krav79, ml: 'Krav79', extent: [-745014, -1040060, -742490, -1037968] }],
  ['28-9', { source: krav89, ml: 'Krav89', extent: [-747492, -1040016, -744988, -1037983] }],
  ['29-9', { source: krav99, ml: 'Krav99', extent: [-749932, -1039995, -747494, -1038866] }],
  ['25-8', { source: krav58, ml: 'Krav58', extent: [-740049, -1038012, -737481, -1036036] }],
  ['26-8', { source: krav68, ml: 'Krav68', extent: [-742509, -1038012, -739989, -1035994] }],
  ['27-8', { source: krav78, ml: 'Krav78', extent: [-745017, -1038022, -742488, -1036103] }],
  ['28-8', { source: krav88, ml: 'Krav88', extent: [-746663, -1038020, -744983, -1036017] }],
  ...southSheets,
  ...westSouthSheets,
]);
const intersects = (a, b) => a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];

function definition(sheet) {
  const spec = definitions.get(sheet);
  if (!spec) throw new Error(`Neznámý list budov IPR: ${sheet}.`);
  return spec;
}

export function buildingSheetExtent(sheet) {
  return [...definition(sheet).extent];
}

const inventory = JSON.parse(readFileSync(new URL('./inventory-snapshot.json', import.meta.url), 'utf8'));

// Metadata listu lze použít i před výběrem okna (například pro předstažení
// zdroje do data-raw). Při každém použití zůstává svázaná s připnutou inventurou.
export function buildingSheetSource(sheet) {
  const { source, ml } = definition(sheet);
  const entries = inventory.sheets.filter(row => row.sheet === sheet);
  const [row] = entries;
  if (entries.length !== 1 || row.name + '.zip' !== source.file || row.url !== source.url ||
      !row.url.endsWith(`/items/${source.id}/data`) || row.bytes !== source.bytes || row.sha256 !== source.sha256) {
    throw new Error(`List ${sheet} neodpovídá inventuře IPR.`);
  }
  return { sheet, stem: 'BD3_' + ml, ...source, license: LICENSE, attribution: ATTRIBUTION };
}

function sourcesFor(selected, box, omitted = []) {
  if (!Array.isArray(selected) || !selected.length || new Set(selected).size !== selected.length) {
    throw new Error('Prázdný nebo duplicitní výběr listů IPR.');
  }
  const sources = [...selected].sort().map(buildingSheetSource);
  const required = [...definitions.keys()].filter(sheet => intersects(definition(sheet).extent, box) && !omitted.includes(sheet));
  const missing = required.find(sheet => !selected.includes(sheet));
  if (missing) throw new Error(`V okně včetně lemu chybí list IPR ${missing}.`);
  const extra = selected.find(sheet => !required.includes(sheet));
  if (extra) throw new Error(`List IPR ${extra} je mimo okno včetně lemu.`);
  return sources;
}

export function checkSheetMembers(sheet, members) {
  const stem = 'BD3_' + definition(sheet).ml;
  for (const ext of ['dbf', 'shp', 'prj', 'cpg']) {
    const files = members.filter(name => name.toLowerCase().endsWith('.' + ext));
    if (files.length !== 1 || files[0] !== `${stem}.${ext}`) {
      throw new Error(`List ${sheet}: očekáván právě jeden člen ${stem}.${ext}.`);
    }
  }
}

// ID_BUD označuje více ploch téhož domu. Ani zdánlivě stejné domy z různých
// archivů nesléváme: z okenního výřezu nelze dokázat shodu celých objektů.
export function prepareSheetObjects(groups, datum) {
  const owners = new Map(), faces = [];
  for (const { sheet, records } of groups) {
    const { ml } = definition(sheet);
    for (const face of records) {
      if (face.sheet !== ml) throw new Error(`List ${sheet}: jiné ML v DBF na řádku ${face.record}.`);
      const owner = owners.get(face.id);
      if (owner && owner !== sheet) throw new Error(`ID_BUD ${face.id} je na listech ${owner} i ${sheet}.`);
      owners.set(face.id, sheet);
      faces.push(face);
    }
  }
  return prepareObjects(faces, datum).map(object => ({ ...object, sheet: owners.get(object.id) }));
}

// Tři vydaná okna D7 uváděla jen tehdy dostupný list 57-1. Jejich výběry
// neměníme, ale i zde musí soutěžit objekty z 57-2 včetně lemu.
const legacyWindows = new Map([
  [-1, [-700, 300, 200, 1200]],
  [-2, [-1100, 400, -400, 1100]],
  [-3, [-1600, 400, -900, 1100]],
]);

// Výjimka podle rozhodnutí vlastníka ze 17. 12. 2026 (varianta A): sedm dávek Prahy 1 a 2 vyšlo
// dříve, než existovaly definice listů 56-0 až 58-0, a jejich okno s lemem do nich zasahuje.
// Vydané výběry a sloty se nemění, proto v nich tyto listy nesoutěží. Výjimka platí jen pro
// přesně vydanou dlaždici, okno a výběr listů; každá jiná dávka (i doplnění téže dlaždice)
// musí uvést všechny listy okna. Dlaždice −4/−2, −3/−2 a −2/−2 doplnilo P1 z listu 57-0
// (p1-doplneni-rules.mjs), jejich dávky uvádějí oba listy, a z výjimky proto vypadly.
export const releasedBeforeNorthSheets = Object.freeze([
  { tile: [-5, -2], bounds: [-2340, -694, -1890, -400], sheets: ['57-1', '58-1'], omitted: ['57-0', '58-0'] },
  { tile: [-1, -2], bounds: [-600, -1100, 100, -400], sheets: ['57-1'], omitted: ['57-0'] },
  { tile: [0, -2], bounds: [-100, -1100, 600, -400], sheets: ['56-1', '57-1'], omitted: ['56-0', '57-0'] },
  { tile: [1, -2], bounds: [400, -1100, 1100, -400], sheets: ['56-1'], omitted: ['56-0'] },
].map(entry => Object.freeze(entry)));

const sameList = (a, b) => a.length === b.length && a.every((value, i) => value === b[i]);
function releasedOmission(tile, bounds, sheets) {
  if (!Array.isArray(tile) || !Array.isArray(sheets)) return [];
  const entry = releasedBeforeNorthSheets.find(row => sameList(row.tile, tile) && sameList(row.bounds, bounds) &&
    sameList(row.sheets, [...sheets].sort()));
  return entry ? entry.omitted : [];
}

export function buildingSheetSources({ tile, bounds, sheets = ['57-1'] }) {
  if (!Array.isArray(bounds) || bounds.length !== 4 || ![...bounds].every(Number.isFinite) ||
      bounds[0] >= bounds[2] || bounds[1] >= bounds[3]) throw new Error('Neplatné okno budov IPR.');
  const legacy = tile?.[1] === 1 && legacyWindows.get(tile[0]);
  if (legacy && legacy.every((v, i) => bounds[i] === v) &&
      Array.isArray(sheets) && sheets.length === 1 && sheets[0] === '57-1') {
    sheets = ['57-1', '57-2'];
  }
  return sourcesFor(sheets, krovakBounds(bounds), releasedOmission(tile, bounds, sheets));
}

export async function readBuildingSheets(dir, batch, datum, readArchive = readShapeArchive) {
  if (!Number.isFinite(datum)) throw new Error('Neplatné výškové datum.');
  const sources = buildingSheetSources(batch);
  const box = krovakBounds(batch.bounds);
  for (const source of sources) {
    const path = join(dir, source.file);
    const digest = await fileDigest(path);
    if (digest.bytes !== source.bytes) throw new Error(`Nesouhlasí délka ${source.file}.`);
    if (digest.sha256 !== source.sha256) throw new Error(`Nesouhlasí SHA-256 ${source.file}.`);
    checkSheetMembers(source.sheet, execFileSync('unzip', ['-Z1', path], { encoding: 'utf8' }).split(/\r?\n/));
  }
  const groups = sources.map(({ sheet, file, stem }) => ({
    sheet, records: readArchive(join(dir, file), stem, box),
  }));
  return { sources, objects: prepareSheetObjects(groups, datum) };
}

function envelope(p) {
  const box = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < p.length; i += 2) {
    box[0] = Math.min(box[0], p[i]);
    box[1] = Math.min(box[1], p[i + 1]);
    box[2] = Math.max(box[2], p[i]);
    box[3] = Math.max(box[3], p[i + 1]);
  }
  return box;
}

// Dlaždice určuje, odkud smí pocházet výběr, nikoliv konkurence. Nevycházíme
// z výpisu adresáře: chybějící soused nesmí potichu zlepšit shodu.
export function matchBuildingWindow(worldDir, { tile, bounds }, objects, selection) {
  const target = tileFile(...tile);
  const { list } = JSON.parse(readFileSync(join(worldDir, 'index.json'), 'utf8'));
  const wanted = new Map(selection.map(row => [row.id, row]));
  if (wanted.size !== selection.length) throw new Error('Duplicitní OSM ID ve výběru.');
  const input = [], positions = new Map();
  for (const [tx, tz] of list) {
    const file = tileFile(tx, tz);
    const data = decodeTile(readFileSync(join(worldDir, file)));
    if (data.tx !== tx || data.tz !== tz) throw new Error(`Jiná dlaždice světa: ${file}.`);
    for (const building of data.buildings) {
      const chosen = file === target ? wanted.get(building.id) : undefined;
      const inside = intersects(envelope(building.p), bounds);
      if (chosen) {
        if (positions.has(building.id)) throw new Error(`Nejednoznačný obrys OSM ${building.id}.`);
        if (!inside) throw new Error(`Obrys OSM ${building.id} je mimo okno.`);
        positions.set(building.id, input.length);
      } else if (!inside) continue;
      // matchBuildings indexuje podle ID. Části se stejným OSM ID musejí
      // soutěžit jednotlivě, proto dočasný klíč řádku i pro sousedy.
      input.push({ ...chosen, ...building, file, osmId: building.id, id: input.length + 1 });
    }
  }
  const matches = matchBuildings(input, objects, input);
  const rows = selection.map(({ id }) => {
    if (!positions.has(id)) throw new Error(`V okně ${target} chybí obrys OSM ${id}.`);
    const index = positions.get(id), match = matches[index], row = wanted.get(id);
    if (row.secondOsmId) return matchSharedBuilding(row, input, objects);
    if (partSlot(row.slot)) return { ...match, ...matchPart(row, input[index], input, objects, tile), osmIds: [id] };
    if (clippedSlot(row.slot)) return { ...match, ...matchClipped(row, input[index], input, objects, tile), osmIds: [id] };
    const group = row.secondIprId && matchApprovedCompound(row, input[index], input, objects, match.candidates);
    return { ...match, ...group, osmIds: [id] };
  });
  return { rows, outlineCount: input.length };
}
