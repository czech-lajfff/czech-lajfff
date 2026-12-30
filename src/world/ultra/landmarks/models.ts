// Seznam podrobných památek Ultra. Staví je worker (landmarkWorker.ts), klíče jsou z landmarkRules.TOWERS.
import type { Mason } from './mason';
import type { Statues } from './statues';
import type { CharlesBody } from '../../Bridges';
import { belvedere } from './belvedere';
import { bridge } from './bridge';
import { bridgeTower } from './bridgeTower';
import { CASTLE_ULTRA } from '../../castle/castlePlan';
import { blackTowerGate } from './blackTower';
import { lobkowiczPalace } from './lobkowicz';
import { castle } from './castle';
import { cathedral } from './cathedral';
import { cech, type CechBody } from './cech';
import { legii, type LegiiBody } from './legii';
import { CHARLES_MODELS } from './charles';
import { column } from './column';
import { GILT, trinityShape } from '../../trinityColumn';
import { KIND } from './mason';
import { castleWell, holyCrossSaints, kohlFountain } from './courtyardFountain';
import { courtyardGate } from './courtyardGate';
import { hus } from './hus';
import { mikulas } from './mikulas';
import { fantaStation } from './fanta';
import { stationHall } from './stationHall';
import { municipalHouse } from './municipalHouse';
import { klementinum } from './klementinum';
import { nationalMuseum } from './nationalMuseum';
import { nationalTheatre } from './nationalTheatre';
import { orloj } from './orloj';
import { palackeho, type PalackehoBody } from './palackeho';
import { powder } from './powder';
import { rudolfinum } from './rudolfinum';
import { salvator } from './salvator';
import { brevnov } from './brevnov';
import { emauzy } from './emauzy';
import { estates } from './estates';
import { loreta } from './loreta';
import { strahov } from './strahov';
import { stoneBell } from './stoneBell';
import { townHall } from './townHall';
import { tynNorth, tynSouth } from './tyn';
import { vitusMain, vitusNorth, vitusSouth } from './vitus';
import { vysehradChurch } from './vysehrad';
import { leopoldGate, taborGate } from './vysehradGates';
import { brickGate } from './brickGate';
import { newTownHall } from './newTownHall';
import { wallenstein } from './wallenstein';
import { schwarzenberg } from './schwarzenberg';
import { kinsky } from './kinsky';
import { stateOpera } from './stateOpera';
import { czernin } from './czernin';
import { stGeorge } from './stGeorge';
import { tomas } from './tomas';
import { agnes } from './agnes';
import { krizovnici } from './krizovnici';
import { staronova } from './staronova';
import { stUrsula } from './stUrsula';
import { svJakub } from './svJakub';
import { jubilee } from './jubilee';
import { maisel } from './maisel';
import { klaus } from './klaus';
import { pinkas } from './pinkas';
import { jewishTownHall } from './jewishTownHall';
import { sitkov } from './sitkov';
import { snowChurch } from './snezna';
import { svIgnac } from './svIgnac';
import { mikulasLesser } from './mikulasLesser';
import { lesserBelfry } from './lesserBelfry';

export interface LandmarkModel {
  /** sada soch (public/models/ultra/sochy-<sada>.bin) */
  statues?: string;
  /** dosah podrobného modelu a jeho drobné výzdoby (m), jinak podle landmarkField.ts */
  near?: number; fine?: number;
  /** dosah se měří od obrysu stavby (`site` v landmarkRules), ne od obalové koule: u dlouhé haly by koule sahala daleko do stran */
  outline?: boolean;
  /** dlouhá stavba: šířka pásů podél x (m), kreslí se jen pásy v záběru (runs.ts) */
  runs?: number;
  /** stín vrhá jen hmota, drobná výzdoba ani její hrubá náhrada ne */
  plainShadow?: boolean;
  /** podíl nočního nasvícení reflektory, jinak 1 */
  flood?: number;
  /**
   * reflektory z dálky: jas s výškou ubývá pomalu (Hrad, mostecká věž); 2 = nahoře skoro stejně jako u paty;
   * 'street' = bez reflektorů, jen pouliční lampy u země (STREET_LIT); 'gable' = totéž a jeden slabší reflektor na východní štít (GABLE_LIGHT)
   */
  farFlood?: boolean | number | 'street' | 'gable';
  /** o kolik níž než pata modelu začíná světlo reflektorů (m): nízká kašna uprostřed dvora jinak zůstane ve tmě */
  floodDrop?: number;
  /** sochy Karlova mostu: lucerny ze strany a zespodu, stejný shader jako běžná dávka */
  statueLamp?: boolean;
  /** těleso mostu čte lampy ve výšce mostovky místo mapy ulic */
  lampMap?: 'bridge';
  build: (m: Mason, statues: Statues, data?: unknown) => void;
}
/** světlá omítka Hradu dostane z reflektorů méně, aby se římsy a šambrány nepřepálily do bíla vedle běžných křídel (floodlight.ts) */
const CASTLE_FLOOD = 0.55;
const COURT = { near: 260, fine: 70, flood: CASTLE_FLOOD, farFlood: true } as const;
/** památka, na kterou v noci svítí jen pouliční lampy (floodlight.ts, STREET_LIT) */
const STREET = { flood: 0, farFlood: 'street' } as const;
/** tmavý kámen katedrály svítí po celé výšce, z Karlova mostu nesmí splynout s nebem */
const CATHEDRAL_LIGHT = { flood: 1.1, farFlood: 2 };
export const MODELS: Record<string, LandmarkModel> = {
  marianColumn: { statues: 'namesti', build: column },
  trinityColumn: { build(m) {
    trinityShape(0, m.under, (g, color) => {
      m.mesh(g, null, color === GILT ? { color, kind: KIND.gold } : { color, rough: .87, soot: .14 }, true);
      g.dispose();
    });
  } },
  townHall: { statues: 'svati', build: townHall },
  hus: { statues: 'namesti', build: hus },
  orloj: { statues: 'svati', build: orloj },
  mikulasOldTown: { statues: 'svati', build: mikulas },
  stoneBell: { build: stoneBell },
  tynNorth: { statues: 'svati', build: tynNorth },
  tynSouth: { build: tynSouth },
  charlesBridge: { near: 900, flood: 0, lampMap: 'bridge', build: (m, _, data) => bridge(m, data as CharlesBody) },
  palackehoBridge: { flood: 0, lampMap: 'bridge', build: (m, _, data) => palackeho(m, data as PalackehoBody) },
  cechBridge: { flood: 0, build: (m, _, data) => cech(m, data as CechBody) },
  // z Karlova mostu (přes 400 m od obrysu) už stačí běžný model
  legiiBridge: { flood: 0, near: 300, lampMap: 'bridge', build: (m, _, data) => legii(m, data as LegiiBody) },
  ...CHARLES_MODELS,
  // tmavý kámen: reflektory z dálky svítí až k ochozu, jinak by v noci zbyl jasný jen spodek
  oldTownBridge: { statues: 'brana', flood: 1.6, farFlood: true, build: bridgeTower },
  // věže katedrály jsou vidět z celého středu města, prolamované helmice a kraby jen do 150 m;
  // reflektory stejné jako na těle katedrály (hradKatedrala), aby na styku nebyl v noci předěl
  vitusMain: { near: 1000, fine: 150, ...CATHEDRAL_LIGHT, build: vitusMain }, vitusNorth: { near: 1000, fine: 150, ...CATHEDRAL_LIGHT, build: vitusNorth }, vitusSouth: { near: 1000, fine: 150, ...CATHEDRAL_LIGHT, build: vitusSouth },
  // jižní průčelí Hradu je hlavní pohled z Karlova mostu a Petřína: hmota s okny do 1 000 m, příčky oken a výzdoba do 220 m, u katedrály do 140 m
  // (z Hradčanského náměstí ji kryjí paláce); II. nádvoří je uzavřené, zvenku je vidět jen z výšky
  ...Object.fromEntries((Object.keys(CASTLE_ULTRA) as (keyof typeof CASTLE_ULTRA)[]).filter((key) => key !== 'hradKatedrala' && key !== 'hradLobkowicz' && key !== 'hradCernaVez').map((key) => [key, { statues: key === 'hradNadvori1' ? 'hrad' : undefined, near: key === 'hradNadvori2' ? 260 : 1000, fine: key === 'hradNadvori2' ? 110 : 220, flood: CASTLE_FLOOD, farFlood: true, build: (m: Mason, st: Statues) => castle(m, key, st) }])),
  // východní konec Hradu, pohled z Mánesova mostu a z Jiřské; na předhradbu a bránu svítí jen lucerny
  // Společná kóta Hradu je 62 m, dlažba u východní brány leží níž. Náběh světla skončí pod ní.
  hradLobkowicz: { near: 1000, fine: 180, flood: CASTLE_FLOOD, farFlood: true, floodDrop: 12, build: lobkowiczPalace },
  hradCernaVez: { near: 1000, fine: 180, flood: CASTLE_FLOOD, farFlood: true, floodDrop: 12, build: blackTowerGate },
  hradKatedrala: { near: 1000, fine: 140, ...CATHEDRAL_LIGHT, build: cathedral },
  // II. nádvoří: vidět jsou jen ze dvora, v noci mají tentýž díl reflektorů jako jeho průčelí
  kohlFountain: { ...COURT, floodDrop: 1, statues: 'nadvori2', build: kohlFountain },
  castleWell: { ...COURT, build: castleWell },
  // vstup je vidět přes celé Hradčanské náměstí
  courtyardGate: { ...COURT, near: 420, fine: 200, statues: 'hrad', build: courtyardGate },
  holyCrossSaints: { ...COURT, statues: 'nadvori2', build: holyCrossSaints },
  // věže jsou vidět přes Hrad z nábřeží i z Petřína, průčelí uzavírá náměstí za katedrálou
  stGeorge: { statues: 'svati', near: 700, fine: 160, flood: CASTLE_FLOOD, farFlood: true, build: stGeorge },
  nationalTheatre: { statues: 'divadlo', build: nationalTheatre },
  nationalMuseum: { statues: 'muzeum', build: nationalMuseum },
  vysehradChurch: { statues: 'vysehrad', build: vysehradChurch },
  leopoldGate: { build: leopoldGate },
  taborGate: { build: taborGate },
  brickGate: { build: brickGate },
  newTownHall: { build: newTownHall },
  wallenstein: { build: wallenstein },
  schwarzenberg: { build: schwarzenberg },
  kinsky: { statues: 'muzeum', build: kinsky },
  stateOpera: { statues: 'divadlo', build: stateOpera },
  czernin: { statues: 'divadlo', build: czernin },
  tomas: { statues: 'svati', build: tomas },
  staronovaSynagogue: { farFlood: 'gable', build: staronova },
  jubileeSynagogue: { build: jubilee },
  maiselSynagogue: { build: maisel },
  klausSynagogue: { build: klaus },
  pinkasSynagogue: { build: pinkas },
  jewishTownHall: { ...STREET, build: jewishTownHall },
  brevnovMargaret: { statues: 'brana', build: brevnov },
  emauzy: { statues: 'brana', build: emauzy },
  sitkovWater: { build: sitkov },
  pannaMarieSnezna: { build: snowChurch },
  svIgnac: { statues: 'brana', build: svIgnac },
  agnesConvent: { build: agnes },
  krizovnici: { statues: 'brana', build: krizovnici },
  stUrsula: { statues: 'brana', build: stUrsula },
  svJakub: { statues: 'brana', build: svJakub },
  mikulas: { statues: 'brana', build: mikulasLesser },
  belfry: { statues: 'brana', build: lesserBelfry },
  rudolfinum: { statues: 'muzeum', build: rudolfinum },
  powder: { statues: 'brana', build: powder },
  municipalHouse: { statues: 'muzeum', build: municipalHouse },
  fantaStation: { statues: 'divadlo', near: 190, fine: 60, runs: 4, plainShadow: true, build: fantaStation },
  stationHall: { near: 230, outline: true, fine: 40, runs: 6, plainShadow: true, flood: 0, build: stationHall },
  klementinum: { build: klementinum },
  salvator: { statues: 'brana', build: salvator },
  loreta: { statues: 'brana', build: loreta },
  strahovMonastery: { statues: 'brana', build: strahov },
  estatesTheatre: { build: estates },
  belvedere: { flood: 0, build: belvedere },
};
