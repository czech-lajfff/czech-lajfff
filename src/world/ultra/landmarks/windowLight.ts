// Světlo za okny podrobných památek podle využití: divadla a koncertní síně při představení, muzea v otevírací době,
// kostely při večerních bohoslužbách, úřady v pracovní dny. Vánoční prázdno a letní divadelní přestávka se drží.
import { modelConcertSchedule, publicHoliday, type Day } from '../../../attractions/calendar';
import { museumHours } from '../../../activities/purchaseLogic';

/** svítí celý dům, jen část místností, noční a orientační světlo (podíl záře skla ve stone.ts) */
export const LIT_FULL = 1.5, LIT_PART = 0.55, LIT_LOW = 0.1;
/** Hrad: po celou noc stejně, jen vybraná okna (soot skla v castle.ts) */
export const LIT_CASTLE = 0.35;

type Use = (day: Day & { wd: number }, hour: number) => number;
const within = (h: number, from: number, to: number, level = LIT_FULL): number => h >= from && h < to ? level : 0;
/**
 * Divadlo: modelové večerní představení v 19.00. Foyer svítí od otevření dveří po odchod diváků, dřív jen provoz.
 * O letních prázdninách a na Štědrý den se nehraje.
 */
const theatre: Use = ({ m, d }, h) => m === 7 || m === 8 || (m === 12 && d === 24) ? 0 : Math.max(within(h, 18, 22.75), within(h, 9, 23.5, LIT_PART));
const concert = (venue: 'rudolfinum' | 'smetana'): Use => (day, h) => modelConcertSchedule(day).some((s) => s.venue === venue && h >= s.start / 3600 - 1 && h < (s.start / 60 + s.duration) / 60 + 0.5) ? LIT_FULL : within(h, 9, 20, LIT_PART);
const museum: Use = (day, h) => { const o = museumHours(day); return o ? Math.max(within(h, o.open, o.close), within(h, 8, o.close + 1, LIT_PART)) : 0; };
const gallery: Use = (day, h) => day.wd === 1 ? 0 : museum(day, h);
const church: Use = (_, h) => within(h, 17, 19, LIT_PART);
const office: Use = (day, h) => day.wd === 0 || day.wd === 6 || publicHoliday(day) ? 0 : Math.max(within(h, 7, 18), within(h, 18, 20, LIT_PART));
/** živá synagoga: přes den návštěvníci, večer bohoslužba; v sobotu svítí jen světla zapálená před šabatem */
const synagogue: Use = ({ wd }, h) => wd === 6 ? within(h, 9, 18, LIT_PART) : Math.max(within(h, 9, 17, LIT_PART), wd === 5 ? within(h, 15.5, 20) : within(h, 17, 19));
/** kavárna a restaurace v přízemí svítí do 23 h, sál při koncertu */
const municipal: Use = (day, h) => Math.max(concert('smetana')(day, h), within(h, 8, 23, LIT_PART));
/** nádraží: dvorana svítí po celou dobu provozu 3.30–1.15 (docs/visuals/fantova-hala.md) */
const station: Use = (_, h) => h >= 3.5 || h < 1.25 ? LIT_FULL : LIT_LOW;
const castle: Use = () => LIT_CASTLE;

const USE: Record<string, Use> = {
  nationalTheatre: theatre, stateOpera: theatre, estatesTheatre: theatre, rudolfinum: concert('rudolfinum'), municipalHouse: municipal, fantaStation: station, stationHall: station,
  nationalMuseum: museum, klementinum: museum, kinsky: gallery, agnesConvent: gallery, schwarzenberg: gallery, stoneBell: gallery,
  staronovaSynagogue: synagogue, jubileeSynagogue: synagogue, maiselSynagogue: synagogue, klausSynagogue: synagogue, pinkasSynagogue: synagogue,
  newTownHall: office, jewishTownHall: office, townHall: office, czernin: office, wallenstein: office,
  strahovMonastery: church, brevnovMargaret: church, salvator: church, krizovnici: church, stUrsula: church, svJakub: church, svIgnac: church, emauzy: church, pannaMarieSnezna: church, tomas: church, loreta: church, vysehradChurch: church, mikulasOldTown: church, mikulas: church, tynNorth: church, tynSouth: church,
  hradZapad: castle, hradJih: castle, hradStaryPalac: castle, hradUstav: castle, hradNadvori2: castle, hradNadvori1: castle, stGeorge: castle, hradLobkowicz: castle, hradCernaVez: castle,
  // katedrála a její věže jako Hrad: sklo jen lehce prosvítá
  hradKatedrala: castle, vitusMain: castle, vitusNorth: castle, vitusSouth: castle,
};

/** záře skla památky `key` v daný den a hodinu (0–24) */
export const windowLight = (key: string, day: Day & { wd: number }, hour: number): number => Math.max(LIT_LOW, USE[key]?.(day, hour) ?? 0);
