// Vygenerováno: node tools/floodlit-zones.mjs (needitovat ručně, seznam památek je v nástroji).
// Zóny nočního slavnostního nasvícení památek: natočené obdélníky kolem obrysů budov z OpenStreetMap
// (© přispěvatelé OpenStreetMap, ODbL) v lokálních souřadnicích (geo/proj.ts), angle = natočení osy x zóny
// (rad, kolem osy y od +x k +z), hx a hz = poloviční rozměry (m).

export interface FloodZone { name: string; x: number; z: number; angle: number; hx: number; hz: number }

export const FLOODLIT: FloodZone[] = [
  { name: 'Katedrála sv. Víta', x: -1481.5, z: -370.8, angle: 1.1694, hx: 29.2, hz: 63.4 },
  { name: 'Pražský hrad: Nový královský palác', x: -1512.8, z: -303.4, angle: 1.4137, hx: 74.6, hz: 154.3 },
  { name: 'Pražský hrad: západní křídlo', x: -1608.2, z: -371.4, angle: 1.3963, hx: 19.5, hz: 57 },
  { name: 'Pražský hrad: kostel Všech svatých', x: -1352.4, z: -359.7, angle: 1.2566, hx: 13.7, hz: 17.8 },
  { name: 'Pražský hrad: Rožmberský palác', x: -1280.8, z: -406.6, angle: 1.0472, hx: 23.2, hz: 84.6 },
  { name: 'Bazilika sv. Jiří', x: -1345.6, z: -436.3, angle: 1.1781, hx: 37.9, hz: 28.8 },
  { name: 'Pražský hrad: Lobkowiczký palác', x: -1176.7, z: -457.9, angle: 1.1606, hx: 18.7, hz: 39.2 },
  { name: 'Pražský hrad: Černá věž', x: -1163.3, z: -485.2, angle: 1.3875, hx: 7.2, hz: 7 },
  { name: 'Pražský hrad: Staré proboštství', x: -1520.5, z: -326, angle: 1.2043, hx: 13.1, hz: 12.1 },
  { name: 'Arcibiskupský palác', x: -1726, z: -312, angle: 1.2392, hx: 61.4, hz: 32 },
  { name: 'Loreta', x: -2112.5, z: -197.8, angle: 1.3963, hx: 32.5, hz: 24.6 },
  { name: 'Týnský chrám', x: 102.6, z: -22, angle: 1.2741, hx: 21.6, hz: 30.8 },
  { name: 'Staroměstská radnice', x: -43.3, z: 47.1, angle: 1.1083, hx: 12.1, hz: 10.5 },
  { name: 'sv. Mikuláš (Staré Město)', x: -99.8, z: -44.8, angle: 1.3788, hx: 14.4, hz: 22.8 },
  { name: 'sv. Mikuláš (Malá Strana)', x: -1293.2, z: -51.8, angle: 0.0262, hx: 37.2, hz: 21.2 },
  { name: 'sv. Tomáš', x: -1121.9, z: -138, angle: 1.4748, hx: 17.2, hz: 34.9 },
  { name: 'Národní divadlo', x: -553.9, z: 740.1, angle: 1.4573, hx: 50.6, hz: 20.6 },
  { name: 'Národní muzeum', x: 689.4, z: 955.1, angle: 0.8378, hx: 42.7, hz: 53.8 },
  { name: 'Rudolfinum', x: -415.5, z: -269.1, angle: 0.2705, hx: 32.7, hz: 49.3 },
  { name: 'Obecní dům', x: 466.6, z: -19, angle: 1.3439, hx: 38.1, hz: 44.3 },
  { name: 'Prašná brána', x: 462.1, z: 28, angle: 0.3142, hx: 9.3, hz: 9.7 },
  { name: 'Stavovské divadlo', x: 166, z: 172.7, angle: 0.8639, hx: 14.4, hz: 39.9 },
  { name: 'Klementinum: sv. Salvátor', x: -448.5, z: 150.8, angle: 0.0349, hx: 37.1, hz: 13.1 },
  { name: 'Křižovnický klášter', x: -506.6, z: 83.9, angle: 0.2443, hx: 35.2, hz: 49.3 },
  { name: 'Novoměstská radnice', x: -9.4, z: 1016.9, angle: 0.0436, hx: 28.6, hz: 26.2 },
  { name: 'Vyšehrad: sv. Petr a Pavel', x: -244.8, z: 2567.6, angle: 0.0611, hx: 27.7, hz: 15.5 },
  { name: 'sv. Ludmila', x: 1132.3, z: 1337.9, angle: 1.4312, hx: 21.7, hz: 33.5 },
  { name: 'Fantova budova', x: 1001.5, z: 480.8, angle: 0.4451, hx: 15.6, hz: 109.9 },
];
