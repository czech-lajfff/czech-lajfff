import { START_MONEY, type WalletEntry } from '../activities/Economy';
import type { ModeId } from '../core/gameMode';
import { SPAWN } from '../data/startPlace.mjs';
import { toLocal } from '../geo/proj';
// Verzovaný save v localStorage (každé čtení i zápis v try/catch). Načtený save se validuje (sanitizeSave):
// poškozený nebo ručně upravený save nesmí zastavit start hry (neplatná poloha = načítání dlaždic mimo svět).
import { readClock, type GodClock } from '../modes/godClock';
import { activeSaveSlot, saveSlot, type SaveSlot } from './saveSlots';
import { clearSave as clearGuardedSave, loadSlot, writeSlot, type Slot } from './saveGuard';
import { savedMoment } from './saveTime';
import { readRaceBook, type RaceBook } from '../racing/raceBook';
import { readOwnCar, type OwnCarSave } from '../vehicles/ownCar';
import type { Ticket } from '../activities/Economy';
import type { WeatherSave } from '../city/Weather';
import { sanitizeMunicipalTicket, type MunicipalTicket } from '../interiors/municipalTour';
import { regionRect } from '../geo/region';
import { readSportRecords, type SportRecords } from './sportRecords';
import { readFerryStats, type FerryStats } from './ferryStats';
import { sanitizeGuide } from '../missions/guideLogic';
import { readShift } from '../activities/jobs/shift';
import { sanitizeJobs, type Jobs } from './jobs';
import { FANTA_DOOR, sanitizeFantaResume, type FantaResume } from '../interiors/fantaPlan';
import { sanitizeMaintenance } from './maintenanceSave';
import { sanitizeSkills, type Skills } from '../player/skills';
import { readFlat, type FlatSave } from '../activities/flatLogic';
import { readEnergy, type Energy } from '../player/energy';
import { readAlcohol, type Alcohol } from '../player/alcohol';
import { readCaffeine, type CaffeineState } from '../player/caffeine';
import { readSnack, type SavedSnack } from '../city/snackMeal';
import { readEuroCents, readMuseumPass, type MuseumPass } from '../activities/purchaseLogic';
import { readSkydive, type SkydiveProgress } from '../sports/skydiveProgress';
import { readAutoSave, type AutoSaveState } from '../auto/autoSave';
import { readBalloonFlightSave, type BalloonFlightSave } from '../vehicles/balloonFlight';
import { emptyDriverPoints, sanitizeDriverPoints, type DriverPointsState } from '../roads/driverPoints';
import { sanitizeWantedState, type WantedState } from '../law/wanted';
import { readMilestones, type MilestoneSave } from '../activities/milestoneLogic';
import { readCustodyState, type CustodyState } from '../law/custodyLogic';
import { readChosenWaypoint } from './waypointSave';
export const SAVE_VERSION = 9;
const SLOT = activeSaveSlot();
const ACTIVE_MODE = SLOT.mode;

type Fields = Record<string, unknown>;

/** Klíč je zdrojová verze; každý krok převádí právě na následující verzi. */
const migrations: Record<number, (s: Fields, legacy: unknown) => Fields> = {
  // Nákupy z původního v5 tímto krokem jen projdou, nepřepíšou se.
  6: s => ({ ...s, purchases: s.purchases ?? { euroCents: 0, museumPass: null } }),
  7: s => ({ ...s, trafficFineWarningUsed: s.trafficFineWarningUsed === true }),
  8: s => ({ ...s, driverPoints: sanitizeDriverPoints(s.driverPoints ?? emptyDriverPoints()) }),
  // Původní v5 Padáku má kurýra mimo jobs. sanitizeJobs níže načte i tento formát.
  5: s => ({ ...s, skydive: readSkydive(s.skydive) }),
  4: s => ({
    ...s,
    tickets: s.ticket ? [s.ticket] : [],
    // Na staré větvi patřila pěší směna do jobs; statistiky kurýra tehdy byly vedle v poli courier.
    jobs: s.jobs == null || (isObj(s.jobs) && 'job' in s.jobs && !('stats' in s.jobs))
      ? { stats: { courier: s.courier } } : s.jobs,
  }),
  3: s => ({ ...s, energy: readEnergy() }),
  2: s => ({ ...s, skills: { fitness: 0 } }),
  1: (s, legacy) => ({ ...s, courier: legacy, lucky: false, height: undefined }),
};

export interface SaveData {
  godClock?: GodClock;
  v: number;
  pos: [number, number];
  height?: number; // vodítko pro výběr povrchu při načtení, nikoli výška teleportu
  tunnel?: { id:number; vehicle?:'car'|'van'|'taxi' };
  /** Starší save bez historie přívozů se při načtení doplní v adaptéru směny. */
  ferry?: FerryStats;
  energy: Energy;
  alcohol?: Alcohol;
  /** Profil 1: aktivní záznamy kofeinu; starší save bez pole znamená prázdný stav. */
  caffeine?: CaffeineState;
  /** jídlo nebo pití z trhu v ruce */
  snack?: SavedSnack;
  jobs: Jobs;
  /** Aktivní pěší směna se ukládá odděleně od statistik misí. */
  walkingShift?: unknown;
  skills: Skills;
  skydive: SkydiveProgress;
  lucky: boolean;
  heading: number;
  money: number;
  wallet?: WalletEntry[];
  /** Hráč už dostal úvodní upozornění místo první pokuty. */
  trafficFineWarningUsed: boolean;
  /** Bodové konto řidiče; v8 a starší saves migrují na prázdný stav. */
  driverPoints: DriverPointsState;
  tickets: Ticket[];
  photos: string[];
  purchases: { euroCents: number; museumPass: MuseumPass | null };
  /** pražský čas uložení (hra po načtení běží ve skutečném čase); starší save: dny od začátku hry (`resumeUntil`) */
  time: { day: number; seconds: number };
  /** počasí (sled úseků, vlhkost); volitelné kvůli starším save */
  weather?: WeatherSave;
  /** atrakce: kresba na Lennonově zdi, fotopas Zoo, rekordy závodu (src/attractions); volitelné */
  attractions?: unknown;
  /** objevené druhy z atlasu fauny; volitelné kvůli starším save */
  faunaAtlas?: unknown;
  /** dron: půjčení, baterie a místo, kde zůstal ležet (`readGarage`); volitelné kvůli starším save */
  drone?: unknown;
  /**
   * vzhled hráče (C3b #68, `PlayerLook`); volitelné kvůli starším save (bez zvýšení SAVE_VERSION), při načtení
   * se validuje (`sanitizeLook`), proto `unknown`
   */
  look?: unknown;
  /** Výlet po Praze (splněné kroky, `sanitizeTrip`); volitelné kvůli starším save */
  trip?: unknown;
  /** Průvodce prvním spuštěním; starý save bez pole nápovědu automaticky neotevře. */
  onboarding?: unknown;
  /** Odznaky a denní výzvy; aditivní migrace starých uložení bez zvýšení verze. */
  milestones?: MilestoneSave;
  /** Vypůjčené běžky (konec výpůjčky v herním čase); vrací se v půjčovně i po načtení. */
  skiRental?: { until: number };
  ownCar?: OwnCarSave;
  lodging?: unknown;
  /** Vnořené schéma odtahu; starý save bez pole migruje na prázdný dispečink v readTowSave. */
  tow?: unknown;
  /** Výslovný per-save souhlas s omezeným auto-life pilotem; starší uložené hry zůstávají vypnuté. */
  auto?: AutoSaveState;
  municipal?: MunicipalTicket;
  flat?: FlatSave;
  /** Poloha v historické dvoraně; pos zůstává u dveří venku kvůli preloadu dlaždic. */
  fantaHall?: FantaResume;
  /** Aditivní pole: místní rekordy a časované duchy běhů; bez zvýšení verze, stará uložení doplní adaptér. */
  sportRecords?: SportRecords;
  /** Rozpracovaný vyhlídkový let; ukládá se i při otevřeném telefonu nebo po stisku pauzy. */
  balloon?: BalloonFlightSave;
  /** Pozornost policie po pouličních potyčkách; additivní, starší savy zůstávají platné. */
  wanted?: WantedState;
  /** Policejní případ; starší pozice se doplňuje z odděleného, monotónního záznamu. */
  law?: CustodyState;
  arrestPatrol?: unknown;
  /** Noční závody aut (pověst, sázky, rekordy); aditivní pole, `race` patří závodu člunů. Rozjetý závod po načtení propadá. */
  streetRace?: RaceBook;
  /** Osobní cíl cesty; starší save bez pole se načte bez cíle. */
  waypoint?: SavedWaypoint;
  /** čas uložení (ISO); prázdný, když v save chybí nebo je nečitelný */
  savedAt: string;
}

export interface SavedWaypoint {
  kind: 'custom' | 'landmark' | 'station' | 'service' | 'duty' | 'named' | 'entrance';
  id: string;
  x: number; z: number;
  walk?: true;
  keep?: true;
  /** vlastní jméno u služby před načtením dat a u míst bez id */
  name?: string;
  arrival?: string;
}

/** náhradní hodnoty za neplatná pole save (místo startu nové hry, počáteční peníze) */
export interface SaveDefaults { pos: [number, number]; heading: number; money: number }

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const num = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
/** Peníze musí zůstat v rozsahu, kde má přičtení 1 Kč stále přesný účinek. */
const moneyOk = (x: unknown): x is number => num(x) && Math.abs(x) <= Number.MAX_SAFE_INTEGER && x + 1 !== x;
const TICKETS = ['30', '90', '24h'] as const;
/** Hratelná oblast včetně letiště a terénu za hranicemi podrobných dlaždic města. */
const { minX, minZ, maxX, maxZ } = regionRect();

/**
 * Kontrola načteného save: jiná verze nebo nečitelný obsah = null, jednotlivá neplatná pole se
 * nahradí (poloha mimo svět nebo NaN = místo startu, nečíselné peníze = počáteční (záporné jsou dluh z pokut), neplatná
 * jízdenka = žádná, čas mimo den se převede do dne). Počasí a atrakce se zahodí, když nemají očekávaný tvar
 * (jejich `restore`/`load` pak začnou od výchozího stavu); vzhled validuje `sanitizeLook`.
 */
export function sanitizeSave(input: unknown, def: SaveDefaults, legacyCourier?: unknown): SaveData | null {
  if (!isObj(input) || !num(input.v) || !Number.isInteger(input.v) || input.v > SAVE_VERSION) return null;
  let raw = input;
  for (let v = input.v; v < SAVE_VERSION; v++) {
    if (!migrations[v]) return null;
    raw = { ...migrations[v](raw, legacyCourier), v: v + 1 };
  }
  const jobs = sanitizeJobs(raw.jobs, raw);
  const ownCar = readOwnCar(raw.ownCar), ride = jobs.courierRun?.vehicle;
  // Starší rozvoz neodlišoval vlastní dodávku. Porovnáme obě uložené polohy
  // ještě předtím, než se vůz při načtení případně odsune od překážky.
  if (ride?.kind === 'van' && ownCar?.body === 'van' &&
      Math.hypot(ride.x - ownCar.x, ride.y - ownCar.y, ride.z - ownCar.z) < 0.1) ride.kind = 'ownVan';
  const p = raw.pos;
  const posOk = Array.isArray(p) && p.length === 2 && num(p[0]) && num(p[1]) && p[0] >= minX && p[0] <= maxX && p[1] >= minZ && p[1] <= maxZ;
  const pos: [number, number] = posOk ? [p[0] as number, p[1] as number] : [...def.pos];
  const fantaHall = posOk && Math.hypot(pos[0] - FANTA_DOOR.x, pos[1] - FANTA_DOOR.z) < 3
    ? sanitizeFantaResume(raw.fantaHall) : undefined;
  const heading = posOk && num(raw.heading) ? raw.heading : def.heading;
  const wallet: WalletEntry[] = [];
  if (Array.isArray(raw.wallet)) for (const row of raw.wallet.slice(0, 30)) {
    if (!isObj(row) || !num(row.amount) || typeof row.t !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(row.t)
      || typeof row.label !== 'string' || row.label.length > 300) continue;
    wallet.push({ t: row.t, amount: row.amount, label: row.label, key: row.key === 'rental.damageLog' ? row.key : undefined });
  }
  const money = moneyOk(raw.money) ? raw.money : def.money;
  const tickets: Ticket[] = [];
  // Uložení v5 z #320 ještě používá jednu jízdenku a neprojde migrací z v4.
  for (const tk of Array.isArray(raw.tickets) ? raw.tickets : [raw.ticket]) {
    if (isObj(tk) && TICKETS.includes(tk.kind as Ticket['kind']) && num(tk.until)) {
      tickets.push({ kind: tk.kind as Ticket['kind'], until: tk.until });
    }
  }
  const pu = isObj(raw.purchases) ? raw.purchases : {};
  const purchases = { euroCents: readEuroCents(pu.euroCents), museumPass: readMuseumPass(pu.museumPass) };
  const photos = Array.isArray(raw.photos) ? raw.photos.filter((x): x is string => typeof x === 'string') : [];
  const tm = isObj(raw.time) ? raw.time : {};
  const day = num(tm.day) && tm.day >= 0 ? Math.floor(tm.day) : 0;
  const seconds = num(tm.seconds) ? ((tm.seconds % 86400) + 86400) % 86400 : 12 * 3600;
  const maintenance = sanitizeMaintenance((isObj(raw.jobs) ? raw.jobs.maintenance : undefined) ?? raw.maintenance);
  if (maintenance) jobs.maintenance = maintenance;
  const w = raw.weather;
  const weather = isObj(w) && num(w.seed) && Array.isArray(w.segs) && w.segs.every(num)
    ? { seed: w.seed, segs: w.segs as number[], wet: clamp01(w.wet), snowCover: clamp01(w.snowCover) } : undefined;
  const skiRental = isObj(raw.skiRental) && num(raw.skiRental.until) && raw.skiRental.until > 0
    ? { until: raw.skiRental.until } : undefined;
  const savedAt = typeof raw.savedAt === 'string' && Number.isFinite(Date.parse(raw.savedAt)) ? raw.savedAt : '';
  const law = readCustodyState(raw.law);
  const guide = (isObj(raw.jobs) ? raw.jobs.guide : undefined) ?? raw.guide;
  if (guide !== undefined) jobs.guide = sanitizeGuide(guide);
  const wanted = sanitizeWantedState(raw.wanted);
  const waypoint = readChosenWaypoint(raw.waypoint, (x, z) => x >= minX && x <= maxX && z >= minZ && z <= maxZ);
  return {
    v: SAVE_VERSION, pos, height: posOk && num(raw.height) ? raw.height : undefined,
    flat: readFlat(raw.flat), // starší save bez pole zůstane bez bytu
    tunnel: posOk && isObj(raw.tunnel) && num(raw.tunnel.id) && Number.isSafeInteger(raw.tunnel.id) && raw.tunnel.id > 0
      ? {id:raw.tunnel.id,vehicle:raw.tunnel.vehicle==='van'||raw.tunnel.vehicle==='taxi'||raw.tunnel.vehicle==='car' ? raw.tunnel.vehicle : undefined} : undefined,
    energy: readEnergy(raw.energy),
    alcohol: raw.alcohol === undefined ? undefined : readAlcohol(raw.alcohol),
    ...(raw.caffeine === undefined ? {} : { caffeine: readCaffeine(raw.caffeine) }),
    ...(readSnack(raw.snack) ? { snack: readSnack(raw.snack) } : {}),
    ownCar,
    skills: sanitizeSkills(raw.skills),
    ferry: raw.ferry === undefined ? undefined : readFerryStats(raw.ferry),
    skydive: readSkydive(raw.skydive),
    jobs, lucky: raw.lucky === true, heading, money,
    ...(Array.isArray(raw.wallet) ? { wallet } : {}),
    trafficFineWarningUsed: raw.trafficFineWarningUsed === true,
    driverPoints: sanitizeDriverPoints(raw.driverPoints),
    tickets, photos, purchases, time: { day, seconds }, weather, ...(skiRental ? { skiRental } : {}),
    ...(raw.sportRecords === undefined ? {} : { sportRecords: readSportRecords(raw.sportRecords) }),
    ...(wanted ? { wanted } : {}),
    ...(raw.streetRace === undefined ? {} : { streetRace: readRaceBook(raw.streetRace) }),
    attractions: isObj(raw.attractions) ? raw.attractions : undefined, faunaAtlas: raw.faunaAtlas, ...(raw.drone === undefined ? {} : { drone: raw.drone }), look: raw.look, trip: raw.trip, onboarding: raw.onboarding, lodging: raw.lodging,
    milestones: readMilestones(raw.milestones), auto: readAutoSave(raw.auto), fantaHall, tow: raw.tow,
      balloon: readBalloonFlightSave(raw.balloon), ...(law ? { law } : {}), ...(raw.arrestPatrol !== undefined ? { arrestPatrol: raw.arrestPatrol } : {}), savedAt,
    walkingShift: raw.walkingShift === undefined ? readShift(raw.partTimeShift) ?? readShift(input.jobs) ?? undefined : raw.walkingShift,
    municipal: sanitizeMunicipalTicket(raw.municipal),
    ...(waypoint ? { waypoint } : {}),
  };
}
const clamp01 = (x: unknown): number => (num(x) ? Math.min(1, Math.max(0, x)) : 0);

let savedAtMs: number | null = null;
/** Čas posledního uložení této pozice (ms), null = zatím neuloženo. */
export function lastSavedAt(): number | null { return savedAtMs; }
/** Čas posledního uložení patří pozici, se kterou relace skutečně běží (Nová hra začíná bez něj). */
export function useSaveTime(save: Pick<SaveData, 'savedAt'> | null): void {
  savedAtMs = savedMoment(save);
}

const saveDefaults = (): SaveDefaults => ({
  pos: toLocal(SPAWN.lat, SPAWN.lon), heading: SPAWN.heading, money: START_MONEY,
});

function decodeSave(raw: string, courier: string | null, def: SaveDefaults, slot: SaveSlot):
  { save: SaveData | null; problem?: Slot['problem'] } {
  const data: unknown = JSON.parse(raw);
  if (!isObj(data)) return { save: null, problem: 'damaged' };
  if (num(data.v) && Number.isInteger(data.v) && data.v > SAVE_VERSION) return { save: null, problem: 'newer' };
  // Starší běžná uložení bez `mode` patří Real life; nové nesou id svého režimu.
  // Staré Sporty ve stejném klíči nejdou spolehlivě poznat, proto se nemigrují (docs/audit/sporty-prevod-1126.md).
  if (slot.god ? data.mode !== 'god' : data.mode !== undefined && data.mode !== slot.mode)
    return { save: null, problem: 'damaged' };
  let legacy: unknown;
  if (data.v === 1 && courier !== null) {
    try { legacy = JSON.parse(courier); }
    catch { return { save: sanitizeSave(data, def), problem: 'damaged' }; }
  }
  const save = sanitizeSave(data, def, legacy);
  if (save && slot.god) save.godClock = readClock(data.godClock);
  const flatDamaged = data.flat !== undefined && data.flat !== null && !save?.flat;
  // I opravitelnou pozici lze otevřít, ale náhradní peníze, souřadnice či neobnovitelný byt nesmějí přepsat originál.
  if (!save || !moneyOk(data.money) || !Array.isArray(data.pos) || data.pos.length !== 2 ||
      data.pos[0] !== save.pos[0] || data.pos[1] !== save.pos[1] || flatDamaged) return { save, problem: 'damaged' };
  return { save };
}

/** Rozhraní pro hru zůstává stejné; důvod odmítnutí zná i nabídka přes checkSlot(). */
export function loadSave(def = saveDefaults()): SaveData | null {
  const save = loadSlot<SaveData>((raw, courier) => decodeSave(raw, courier, def, SLOT));
  useSaveTime(save);
  return save;
}

/** Náhled nabídky čte cílový slot bez přebrání jeho ochrany proti souběžnému zápisu. */
export function inspectSave(mode: ModeId): SaveData | null {
  const slot = saveSlot(mode);
  try {
    const raw = localStorage.getItem(slot.key);
    if (raw === null) return null;
    const courier = slot.courierKey === null ? null : localStorage.getItem(slot.courierKey);
    const result = decodeSave(raw, courier, saveDefaults(), slot);
    return result.problem ? null : result.save;
  } catch {
    return null;
  }
}

/** false = pozice je chráněná nebo zápis selhal (např. plné úložiště). */
export function writeSave(d: Omit<SaveData, 'v' | 'savedAt'>): boolean {
  try {
    const now = new Date();
    const ok = writeSlot(JSON.stringify({ ...d, mode: ACTIVE_MODE === 'real-life' ? undefined : ACTIVE_MODE, v: SAVE_VERSION, savedAt: now.toISOString() }));
    if (ok) savedAtMs = now.getTime();
    return ok;
  } catch { return false; }
}

/** Po smazání pozice (i z telefonu, kdy relace pokračuje) nesmí pauza uvádět stáří smazaného uložení. */
export function clearSave(): boolean {
  const ok = clearGuardedSave();
  if (ok) savedAtMs = null;
  return ok;
}
