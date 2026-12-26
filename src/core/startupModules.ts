// Zahřívání shaderů a registrace vstupů vyžadují systémy již v konstruktoru hry.
// Stahování jejich kódu překryje síťové požadavky mapy; přechod ve hře pak na JS nečeká.
import { t } from '../i18n';
import { startModule } from './startLoad';

const MODULES = {
  AirportSystem: { load: () => import('../airport/AirportSystem'), devPath: '/src/airport/AirportSystem.ts' },
  Attractions: { load: () => import('../attractions/Attractions'), devPath: '/src/attractions/Attractions.ts' },
  Interiors: { load: () => import('../interiors/Interiors'), devPath: '/src/interiors/Interiors.ts' },
  InteriorCrowd: { load: () => import('../interiors/InteriorCrowd'), devPath: '/src/interiors/InteriorCrowd.ts' },
  Places: { load: () => import('../activities/Places'), devPath: '/src/activities/Places.ts' },
  Lodging: { load: () => import('../activities/Lodging'), devPath: '/src/activities/Lodging.ts' },
  MallVisit: { load: () => import('../interiors/MallVisit'), devPath: '/src/interiors/MallVisit.ts' },
  transportMuseum: { load: () => import('../attractions/transportMuseum'), devPath: '/src/attractions/transportMuseum.ts' },
  Climbing: { load: () => import('../sports/Climbing'), devPath: '/src/sports/Climbing.ts' },
} as const;

export type StartupModuleName = keyof typeof MODULES;
export type StartupModuleOverrides = Partial<{ [K in StartupModuleName]: () => Promise<unknown> }>;
export const STARTUP_MODULE_NAMES = Object.keys(MODULES) as readonly StartupModuleName[];

type ModuleResult<K extends StartupModuleName> = Awaited<ReturnType<(typeof MODULES)[K]['load']>>;

/** Načte všech devět startovních modulů najednou; každý soubor má vlastní pokusy, timeout a cache. */
export async function loadStartupModules(overrides: StartupModuleOverrides = {}) {
  const label = () => t('ui.load.file.startup');
  const load = <K extends StartupModuleName>(name: K): Promise<ModuleResult<K>> => {
    const mod = MODULES[name];
    const loader = (overrides[name] ?? mod.load) as unknown as () => Promise<ModuleResult<K>>;
    return startModule(`startup:${name}`, label, loader, mod.devPath);
  };
  const [AirportSystem, Attractions, Interiors, InteriorCrowd, Places, Lodging, MallVisit, transportMuseum, Climbing] = await Promise.all([
    load('AirportSystem'), load('Attractions'), load('Interiors'), load('InteriorCrowd'), load('Places'), load('Lodging'),
    load('MallVisit'), load('transportMuseum'), load('Climbing'),
  ]);
  return {
    AirportSystem: AirportSystem.AirportSystem,
    Attractions: Attractions.Attractions,
    Interiors: Interiors.Interiors,
    InteriorCrowd: InteriorCrowd.InteriorCrowd,
    Places: Places.Places,
    Lodging: Lodging.Lodging,
    MallVisit: MallVisit.MallVisit,
    registerTransportMuseum: transportMuseum.registerTransportMuseum,
    Climbing: Climbing.Climbing,
  };
}
export type StartupModules = Awaited<ReturnType<typeof loadStartupModules>>;
