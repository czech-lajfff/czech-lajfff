/** Barvy mapy (#1348): světlá mapa pro den, tmavá pro noc a přístupné palety. Trasa a značky se kreslí nad ní. */
export type MapTheme = 'day' | 'night';
export interface MapColors {
  ground: string; building: string; buildingEdge: string; water: string; waterText: string;
  casing: string; minor: string; mainCasing: string; main: string; foot: string; rail: string;
  text: string; halo: string; area: Record<string, string>;
}

const areas = (o: { park: string; forest: string; grass: string; cemetery: string; pitch: string; square: string; land: string }): Record<string, string> => ({
  park: o.park, orchard: o.park, vineyard: o.park, flowerbed: o.park, forest: o.forest, scrub: o.forest, grass: o.grass, allotments: o.grass,
  cemetery: o.cemetery, pitch: o.pitch, pitch_turf: o.pitch, pitch_clay: o.pitch, pitch_hard: o.pitch, pitch_rubber: o.pitch, pitch_sand: o.pitch,
  playground: o.pitch, square: o.square, railway: o.land, industrial: o.land, construction: o.land, brownfield: o.land, parking: o.land, parking_gravel: o.land,
});

export const MAP_COLORS: Record<MapTheme, MapColors> = {
  day: {
    ground: '#ece6db', building: '#d5cbbc', buildingEdge: '#beb2a0', water: '#9ac3d6', waterText: '#2c5f78',
    casing: '#c4b9a8', minor: '#ffffff', mainCasing: '#cfab69', main: '#fbe0a4', foot: '#fbf8f1', rail: '#a39a8c',
    text: '#2a2f36', halo: 'rgba(255, 253, 248, .92)',
    area: areas({ park: '#c4daab', forest: '#a9c98f', grass: '#d4e1bb', cemetery: '#c0cfae', pitch: '#b3d39f', square: '#f7f1e4', land: '#ded8cd' }),
  },
  night: {
    ground: '#272c34', building: '#373e48', buildingEdge: '#454d59', water: '#1b3a50', waterText: '#8fbdd6',
    casing: '#1c2027', minor: '#525b68', mainCasing: '#1c2027', main: '#86714a', foot: '#434b56', rail: '#5d6673',
    text: '#eef1f4', halo: 'rgba(20, 24, 30, .9)',
    area: areas({ park: '#2d4033', forest: '#263a2c', grass: '#303d34', cemetery: '#33403a', pitch: '#35503f', square: '#3a404a', land: '#2d323a' }),
  },
};

/** Čtvrti podle těžiště jejich zástavby; vlastní jména se nepřekládají. */
export const QUARTERS: readonly [name: string, lat: number, lon: number][] = [
  ['Staré Město', 50.0868, 14.4205], ['Josefov', 50.0905, 14.4178], ['Malá Strana', 50.0872, 14.4042], ['Hradčany', 50.0903, 14.3945],
  ['Nové Město', 50.0785, 14.4235], ['Vyšehrad', 50.0650, 14.4190], ['Smíchov', 50.0700, 14.4030], ['Karlín', 50.0928, 14.4510],
  ['Žižkov', 50.0850, 14.4590], ['Vinohrady', 50.0757, 14.4475], ['Holešovice', 50.1050, 14.4420], ['Bubeneč', 50.1040, 14.4030],
  ['Dejvice', 50.1030, 14.3870], ['Libeň', 50.1060, 14.4730], ['Troja', 50.1170, 14.4230], ['Nusle', 50.0610, 14.4370],
  ['Vršovice', 50.0670, 14.4580], ['Břevnov', 50.0840, 14.3630], ['Strašnice', 50.0730, 14.4900], ['Střešovice', 50.0925, 14.3750],
  ['Košíře', 50.0685, 14.3760], ['Podolí', 50.0550, 14.4230], ['Michle', 50.0540, 14.4580], ['Kobylisy', 50.1240, 14.4530],
];
export const RIVER_LABELS: readonly [lat: number, lon: number][] = [[50.0826, 14.4122], [50.0600, 14.4143], [50.0968, 14.4330]];
