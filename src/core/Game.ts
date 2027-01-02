import { CANOPY_LAMP, PLATFORM_LAMP, RAIL_YARDS } from '../roads/railYards';
import { cascades } from '../render/nearShadow';
import { LampStyle } from '../city/lampLayout';
import { isRingTube } from '../roads/ringPortals';
import type { DroneMode } from '../drone/DroneMode';
import { tunnelAhead } from '../roads/tunnelMesh';
import type { DroneFlight } from '../vehicles/DroneFlight';
import type { DroneState } from '../vehicles/droneModel';
import { DRONE_RADIUS } from '../vehicles/droneSpace';
import { createFallTransport, type FallTransport } from '../player/fallTransport';
import { isArcade } from '../world/passageRoad';
import { bindSkatepark } from '../world/SkateparkLayer';
import { WasteJob } from '../activities/wasteJob';
import { loadServices } from '../data/services';
import { litIndicator } from '../vehicles/carLights';
import { drivenSaveSpot } from '../vehicles/vehicleExit';
import { FireCall } from '../missions/FireCall';
import { ServiceDuty, type DutyKind } from '../missions/ServiceDuty';
import { signOnStance } from '../missions/signOnStance';
import { stationSpot, yardGround } from '../missions/stationSpot';
import { BODY_SPECS } from '../vehicles/carSpecs';
import { LONG_BODY, chaseEyesSpent, longChaseAction, rearBlocked } from '../player/longChase';
import { Fires } from '../effects/fire';
import { Weddings } from '../city/weddings';
import { CityQueues, MARKET_QUEUE } from '../city/queues';
import { nearbyMarketNotice } from '../city/marketNotice';
import { offerMarketSale, type SaleDeps } from '../city/marketSale';
import { HeldSnack } from '../city/HeldSnack';
import { christmasMarketHours, christmasMarketSoon, isOpenAt } from '../attractions/calendar';
import { careerRank } from '../missions/career';
import { reconcileCareerUniform } from '../player/careerUniforms';
import { PoliceCheck } from '../missions/PoliceCheck';
import { PoliceCustody } from '../law/PoliceCustody';
import { PhotoMode } from '../ui/PhotoMode';
import { updateSeeThrough } from '../world/seeThrough';
import { loadMobileSettings, mobileProfile } from './mobileProfile';
import { installGamepad } from './gamepad';
import { physical } from '../settings/bindings';
import { keyLabel } from '../ui/keyLabels';
import { AmbulanceJob } from '../missions/AmbulanceJob';
import { RoadMissions } from '../missions/RoadMissions';
import { Talk } from '../city/Talk';
import { GodMode, godSession } from '../modes/godMode';
import { RideMode } from '../modes/rideMode';
import { Favours } from '../city/favours';
import { OwnCarApp } from '../ui/phoneOwnCar';
import { NightRaces } from '../racing/NightRaces';
import { phoneHacking } from '../ui/phoneHacking';
import { phoneAlbum } from '../ui/photoAlbum';
import { floodArchiveApp } from '../ui/floodArchive';
import { phoneJobs } from '../ui/phoneJobs';
import { streamStatus } from '../ui/StreamStatus';
import { dataPath } from '../data/dataPath';
import { Embankments, cutQuays, walledShore, type Quays } from '../world/embankment';
import { MooredShips } from '../world/MooredShips';
import { FrontGardenEdges } from '../world/frontGardenEdges';
import { contactShade } from '../vehicles/contactShade';
import { feetCast, shadeFeet } from '../people/feetShade';
import { shadeBirds, shadeDogs } from '../city/animalShade';
import { FurnitureShade } from '../city/furnitureShade';
import { groundFigure } from '../render/groundedShadow';
import { TERRAIN_UPLOAD_BYTES } from '../world/Terrain';
import { AutoResolution, FrameLimiter } from './framePacing';
import { AutoQuality, autoGraphics } from './autoQuality';
import { slowFrame } from './slowFrame';
import { bindArrayUpload, pumpArrayUploads, resetArrayUploads } from '../render/arrayUpload';
import { uploadGeometry } from '../render/uploadSteps';
import { economyGraphics, forgetSteps, goodRun, readAutoMemory, relearnSteps, rememberSteps, resumeSteps, writeAutoMemory, type AutoMemory } from './autoMemory';
import { LampRush, rushBudget } from '../city/lampRush';
import { uploadBudget } from './uploadBudget';
import { sceneCovered } from './sceneCover';
import { RB_BUILD_MS, buildBudget, heavyStepOk, nextBaseCpu, nextPeriod, runBudgetedSteps, streamBudget, workLeft } from './workBudget';
import { shopLitShare, windowLitShare } from '../world/windowLights';
import * as THREE from 'three';
import type { TerrainData, TransitData } from '../data/types';
import { FuelStations } from '../world/FuelStations';
import type { GameCtx, Interaction, TouchCarAction } from './ctx';
import { escapeHtml } from '../ui/phoneHome';
import { Input } from './Input';
import { GameTime, MAX_STEP, resumeUntil } from './GameTime';
import { resumeWalkingShift } from '../activities/jobs/shift';
import { heroWatchWindow, pragueClockAt } from '../modes/heroSchedule';
import { sunTimes } from '../city/sun';
import { installCityLighting } from './cityLighting';
import { installBatchCulling } from './batchCulling';
import { installRowUploads } from './textureRows';
import { installMultiDrawFallback, type FallbackStats } from './multiDrawFallback';
import type { Terrain } from '../world/Terrain';
import { GroundPrints } from '../world/groundPrints';
import { RIB_TIPS } from '../city/umbrella';
import { Buildings } from '../world/Buildings';
import { ShopSigns } from '../world/ShopSigns';
import { Bridges } from '../world/Bridges';
import type { HlavkuvSurvey } from '../world/hlavkuvProfile';
import { Collision } from '../world/Collision';
import { SceneView } from '../render/SceneView';
import { TextureSharpness } from '../render/textureSharpness';
import { ultraMode } from '../render/ultraMode';
import { releaseLightPlayer, setLightPlayer, setUltraPeople, ultraPeople } from '../people/ultra/ultraFlag';
import { setPeopleShade } from '../people/shade';
import { setCarShaped } from '../vehicles/carShape';
import { prepareCarShape } from '../vehicles/carBatch';
import { registerUltraReady } from '../people/ultra/ultraReady';
import { registerUltraMarket } from '../city/ultra/ultraMarket';
import { suspendUltraPeople } from '../people/ultra/ultraPace';
import { registerUltraLandmarks, type UltraLandmarks } from '../world/ultra/landmarks/ultraLandmarks';
import { registerUltraStreet } from '../city/ultra/ultraStreet';
import { createWater, Sky, distanceCull } from '../world/Environment';
import { WALLENSTEIN_FOUNTAIN_WATER } from '../world/landmarkRules';
import { registerUltraFarLamps } from '../render/UltraFarLamps';
import { registerUltraWater } from '../world/ultra/water/ultraWater';
import { registerUltraGreen } from '../world/ultra/green/ultraGreen';
import { gameTerrain } from '../world/gameTerrain';
import { canalLadders } from '../world/canal';
import { canalGeometry, canalMaterial } from '../world/canalMesh';
import { RiverLocks } from '../world/RiverLocks';
import { loadedSpot } from '../interiors/interiorExit';
import { bridgeSaveSpot } from '../save/bridgeSaveSpot';
import { readCharlesFigures, type CharlesFigures } from '../world/charlesFigures';
import { retryDelay } from '../world/tileRetry';
import { STATUES_LOAD_DIST, loadCharlesFigures, statuesWithin } from '../world/charlesFiguresLoad';
import { createLandmarks, type LandmarkRuntime } from '../world/Landmarks';
import { MarketCollision } from '../world/marketCollision';
import type { LoadedTile, WorldStream } from '../world/WorldStream';
import { hasUnderpassLights, underpassLights } from '../city/underpassLights';
import { castleHallLights } from '../world/castle/castleMesh';
import { sampleHeight } from '../world/heightfield';
import { streamLevel } from '../world/streamLevel';
import type { RiverData } from '../world/river';
import { Player } from '../player/Player';
import { syncMunicipalWear } from '../player/dutyWear';
import { BMX } from '../player/BMX';
import { Freestyle } from '../sports/Freestyle';
import { Skateboard } from '../player/Skateboard';
import { Sledding } from '../player/Sledding';
import type { Skiing } from '../player/Skiing';
import { skiSnowReady } from '../player/skiMotion';
import { CameraRig } from '../player/CameraRig';
import { BOARD_STEP, BOARD_WALK, boardingStep, shotPlace, type ShotPlace, type ShotSubject } from '../player/cameraShots';
import { TRIP_STEPS, rideGoal, type TripStepId } from '../activities/tripLogic';
import { VehicleManager, type SpawnObstacle } from '../vehicles/Vehicles';
import { isBicycle } from '../vehicles/bikeLogic';
import { Transit } from '../transit/Transit';
import { Metro } from '../transit/Metro';
import { BusDriver } from '../transit/driverJob';
import { TramDriver } from '../transit/TramDriver';
import { FerryDriver } from '../transit/FerryDriver';
import { FerryPassengers } from '../transit/FerryPassengers';
import { FunicularDuty } from '../transit/FunicularDuty';
import { PeopleGroup } from '../people/PlacePeople';
import type { Interiors } from '../interiors/Interiors';
import { FANTA_DOOR } from '../interiors/fantaPlan';
import type { Places } from '../activities/Places';
import { MarkerChoice } from '../activities/doorMarker';
import type { Lodging } from '../activities/Lodging';
import { updateOpeningVisit } from '../activities/openingDoors';
import { GUEST_HOUSE_BREAKFAST } from '../activities/lodgingLogic';
import { Jobs } from '../activities/jobs/Jobs';
import { Milestones } from '../activities/Milestones';
import { Flats } from '../activities/Flats';
import { PhotoPass, TaxiJob, type Waypoint } from '../activities/Activities';
import { CityLife } from '../city/CityLife';
import { FaunaAtlas } from '../city/FaunaAtlas';
import type { Pedestrians } from '../city/Pedestrians';
import { Economy } from '../activities/Economy';
import { HUD } from '../ui/HUD';
import { HudContext } from '../ui/HudContext';
import { stepMiniZoom } from '../settings/miniZoom';
import { Maps } from '../ui/Maps';
import { Phone } from '../ui/Phone';
import { LORETA_CENTER, TOWERS } from '../world/landmarkRules';
import { FENCE, fenceLamps } from '../world/maiselFence';
import { HERO_CHARGE_SECONDS, springImpulse } from '../player/heroMotion';
import { LoretaBells, loretaGain, loretaPlays } from '../audio/loreta';
import { AudioFx } from '../audio/AudioFx';
import { keepAudio } from '../audio/keepAudio';
import { DroneSound } from '../audio/DroneSound';
import { hasRoof } from '../city/soundscape';
import { SoundCaptionHud } from '../ui/a11ySoundHud';
import { toLocal } from '../geo/proj';
import { LANDMARKS } from '../data/landmarks';
import { crashKind, FrameGuard } from './frameGuard';
import { showCrash } from '../ui/CrashScreen';
import { lateStart } from './lateStart';
import { closeReport, showReport } from '../ui/ReportScreen';
import { bugReport, buildId, captureGpuLoss, cleanMessage, errorLog, qualityLine, releaseId, screenLine, ultraFallText } from './diagnostics';
import { deviceText, trail } from './trail';
import { links } from './links';
import { phoneCareer } from '../ui/phoneCareer';
import { phoneSkills } from '../ui/phoneSkills';
import { DriveLog, shiftGains, workGains, type Gain } from '../player/skillSources';
import { UrnaExerciseJob } from '../missions/UrnaExerciseJob';
import { fovLoss } from '../player/fatigue';
import '../ui/fatigue.css';
import { exerciseEnergy } from '../player/energy';
import { fitnessLevel } from '../player/skills';
import { restedFitness, fitnessEnergy, trainSet } from '../player/fitness';
import { readEnergy, resumeEnergy, afterPurchase, movementEffort, tired } from '../player/energy';
import { readAlcohol, isAlcoholicDrink, drinkAlcohol, advanceAlcohol, hangover, type Alcohol } from '../player/alcohol';
import { fitForWork, refuseDrink, usableEnergy } from '../player/condition';
import { Rest } from '../player/Rest';
import { caffeineAlertness, caffeineSleepDelaySeconds, compactCaffeine, drinkCaffeine, readCaffeine } from '../player/caffeine';
import { Onboarding } from '../ui/Onboarding';
import { PerfPrompt } from '../ui/PerfPrompt';
import { FpsMeter } from '../ui/FpsMeter';
import { loadSave, writeSave, clearSave, lastSavedAt, useSaveTime, type SaveData } from '../save/Save';
import { savedClockText } from '../save/saveTime';
import { restoreChosenWaypoint, saveChosenWaypoint } from '../save/waypointSave';
import { SportSession } from '../sports/SportSession';
import { InlineSkating } from '../sports/InlineSkating';
import type { StreetChase } from '../sports/StreetChase';
import type { TableTennis } from '../sports/TableTennis';
import { loadLate } from './loadLate';
import { workerAssetFailures } from './workerAssetFailure';
import { VersionNotice } from '../ui/VersionNotice';
import { networkDeadline } from '../data/networkDeadline';
import type { Climbing as ClimbingSystem } from '../sports/Climbing';
import { WaterSports } from '../sports/WaterSports';
import { RunningRoutes } from '../sports/RunningRoutes';
import { GuideJob } from '../missions/GuideJob';
import { EmploymentDesk } from '../activities/EmploymentDesk';
import { InspectorJob } from '../transit/InspectorJob';
import { ParkourTrails } from '../sports/ParkourTrails';
import { Trip } from '../activities/Trip';
import { FloodScenario } from '../sim/FloodScenario';
import { Weather as CityWeather } from '../city/Weather';
import { applyAccessibleColors } from '../ui/a11yColors';
import { endedMobileRun, recoveryChoice, deferRecovery, takeDeferred } from './mobileRecovery';
import { identifyBrowser } from '../settings/browserSupport';
import { guardedLevel, isTemporary, levelReady, lowerAfterFailure, nextStart, NO_FALLS, settingsToSave, StartGuard, unsavedLowering, type Lowering } from '../settings/startGuard';
import { newRunKey, readFalls, runLock, runStore, saveFalls, takeFailure } from '../settings/startRuns';
import { type Settings, type Quality, applyPreset, detectQuality, hasSavedSettings, initialQuality, loadSettings, saveSettings, isUltra, parseQualityParam, effectiveVolume, graphicsOf } from '../settings/Settings';
import { choiceSettings, performanceBase, shouldAskQuality } from '../settings/startChoice';
import { deviceInfo, isTouchDevice, liveDataAllowed, safeStorage } from '../settings/device';
import { FrameWindow, formatTelemetry, type TelemetrySnapshot } from './Telemetry';
import { useVisibleMatrixUpdate } from './matrixUpdate';
import { CROWD_LIVE } from '../people/crowdLayout';
import { buildingBlockScale, buildingDetailRange, viewFraction, lodScale } from '../world/viewLod';
import { travelSightsAt } from '../world/travelSights';
import { VehicleBeams, BEAM_DIST, beamOf } from '../vehicles/beams';
import { ultraCars } from '../vehicles/carUltra';
import { SHELL_LAMPS } from '../vehicles/ultra/carLamps';
import type { CarSpec } from '../vehicles/carSpecs';
import { Headlights, headUniforms, RAIL_HEAD, railHead, setHeadlightShaders, type HeadSource } from '../vehicles/headlights';
import { markMobileReturn, clearMobileReturn } from './mobileReturn';
import { autoCatchUpAllowed, clearModeHref, sessionMode, energyDrainEnabled, modeEntry, modeRules, sessionModeId, sessionRules, type GameMode, type ModeRules } from './gameMode';
import { CabinPeople, type UltraCabin } from '../transit/CabinPeople';
import { isWeekendOrHoliday } from '../transit/schedule';
import { cabinLight } from '../transit/models';
import { createTreeTile, disposeTreeTile, FarTrees, setTreeDensity, setTreeSeason, TreeRings } from '../world/trees';
import { dayOfYear, groundSeason } from '../world/seasons';
import { dropTreesThroughDecks } from '../world/bridgeEdges';
import { lodWarmupMaterials } from './lodWarmup';
import { stepFirstUseWhen, warmupPrograms } from './shaderWarmup';
import { prepareTitleBlocks } from './titleBlocks';
import { PeopleRenderer } from '../people/PeopleRenderer';
import { VehiclePeople } from '../people/VehiclePeople';
import type { MallVisit } from '../interiors/MallVisit';
import type { StartupModules } from './startupModules';
import { StopPeople } from '../transit/StopPeople';
import { StreetPerformers } from '../city/StreetPerformers';
import { StallSellers } from '../city/StallSellers';
import { BeerGardens } from '../city/BeerGardens';
import { temporarySiteAt, type TemporaryKind } from '../world/temporarySites';
import { RiverBeach } from '../attractions/RiverBeach';
import { SeatedPeople } from '../city/SeatedPeople';
import { RiverBathers } from '../city/bathers';
import { WinterPark } from '../city/WinterPark';
import { CastleGuardScene } from '../activities/CastleGuardScene';
import { SettingsMenu, PauseMenu, type PauseSaveResult } from '../ui/Menus';
import { LookMenu } from '../ui/LookMenu';
import { changedClothes } from '../player/outfits';
import { resolveLook, sanitizeLook, type PlayerLook } from '../player/playerLook';
import { TouchControls } from '../ui/TouchControls';
import { hasEyeView } from '../vehicles/boatView';
import { canSwitchView, offerText, resolveTouchContext, type TouchContext } from '../ui/touchLogic';
// silnice, navigace, doprava, kurýr (agent D)
import { TechnicalHelp } from '../missions/TechnicalHelp';
import { banksOf, raisedOf } from '../world/raisedRoads';
import { footingOf } from '../world/footing';
import { RoadSystem } from '../roads/RoadSystem';
import { EDGE, SURFACES } from '../data/roadCodec.mjs';
import type { RoadSurface } from '../vehicles/roadPhysics';
import { applyGroundWeather } from '../city/Weather';
import { pondIce } from '../city/weatherModel';
import type { AirportSystem } from '../airport/AirportSystem';
import { PhysicsProps } from '../physics/PhysicsProps';
import { Basketball } from '../sports/Basketball';
import { BallSports } from '../sports/ball/BallSports';
import { LadderSystem } from '../climb/LadderSystem';
import { StreetFurniture } from '../city/StreetFurniture';
import { StreetCameras } from '../city/StreetCameras';
import { OutdoorFitness } from '../city/OutdoorFitness';
import { PitchFurniture } from '../city/PitchFurniture';
import { Vineyards } from '../world/vineyards';
import { StreetSigns } from '../roads/StreetSigns';
import { TowJob } from '../missions/TowJob';
import { StreetParking, slotKey } from '../vehicles/StreetParking';
// ---- atrakce a sezónní obsah (src/attractions) ----
import type { Attractions } from '../attractions/Attractions';
import { t, getLanguage, requestLanguage, onLanguageChange, fmtDist, fmtNum, type Lang } from '../i18n';
import { phoneDriverPoints } from '../ui/phoneDriverPoints';
import { orlojShows } from '../world/orlojLogic';
import { vehicleLights } from '../world/skyLight';
import { floodUniforms, updateFloodlightEffect } from '../world/floodlight';
import { leanShadowMaps } from '../world/leanShadow';
import { updateShopShutter } from '../world/shopShutters';
import { isNightVariant, setNightVariant } from '../world/nightVariant';
import { detailDue, detailOwed } from './groundDetail';
import { TITLE_FOCUS, TITLE_TILE_RADIUS, TITLE_UPLOAD_BYTES, titleStreamDue, titleUnloadRadius } from './titleScene';
import { AutoLifeApp } from '../auto/AutoLifeApp';
import { AutoWatch, fetchFoodPlaces } from '../auto/AutoWatch';
import { autoBlocked, returnFromAbsence, type AutoWorld } from '../auto/autoReturn';
import { DEFAULT_PREFS, type AutoPrefs } from '../auto/autoDay';
import { autoDiaryHtml } from '../auto/autoDiary';
import { appendAutoDiary, markAutoDiaryRead, type AutoDiaryEntry, type AutoSaveState } from '../auto/autoSave';
import { checkSlot, restorePart } from '../save/saveGuard';
import { evadeIncident, WantedSystem } from '../law/wanted';
import { ArrestPatrolScene } from '../law/ArrestPatrolScene';
import { CellExerciseActivity } from '../law/CellExerciseActivity';
import { CellPastimes } from '../law/CellPastimes';
import { priorBrawls } from '../law/custodyLogic';
import { phoneLaw } from '../ui/phoneLaw';
import { RaceLaw } from '../law/raceLaw';
import { SPAWN, startHeading, startPitch, type LibraryPlace } from '../data/startPlace.mjs';
import { bodySize } from '../people/archetypes';

export { SPAWN, libraryPlace, startHeading, startPitch } from '../data/startPlace.mjs';

function autoSeed(now: number, x: number, z: number): number {
  let h = 0x811c9dc5;
  for (const c of `${Math.trunc(now)}:${Math.round(x * 10)}:${Math.round(z * 10)}`)
    h = Math.imul(h ^ c.charCodeAt(0), 0x01000193) >>> 0;
  return h >>> 0;
}

/** Barvy originální současné pracovní výstroje; nesouvisí s kostýmem žádné filmové či komiksové postavy. */
const HERO_LOOK: PlayerLook = {
  body: 'woman', cut: 'coat-winter', hair: 'bun', skin: 0xc08a62, hairColor: 0x2b1d14,
  top: 0x526b75, bottom: 0x27343b, shoes: 0x55544d, accent: 0xb08145, sleeves: 'long', legs: 'covered',
};


/** cíl z mapy u dveří končí do tolika metrů od nich */
const DOOR_ARRIVAL = 3;
/** do této vzdálenosti od cíle přesunu se na dlaždice památek čeká (m) */
const SITE_WAIT_RANGE = 150;

/** nejdelší čekání Auta na stavbu okolí, než začne měřit (ms) */
const AUTO_BUILD_MS = 8000;

export class Game implements GameCtx {
  /** Dron (#1094) se načítá až z telefonu nebo když ho save nechal ležet ve městě. */
  private drone: DroneMode | null = null;
  private droneSave: unknown;
  private droneLoading: Promise<void> | null = null;
  private get droneFlight(): DroneFlight | null { return this.drone?.flight ?? null; }
  private get droneState(): DroneState | null { return this.droneFlight?.state ?? null; }
  private loadDrone(): Promise<void> {
    if (this.drone) return Promise.resolve();
    return this.droneLoading ??= loadLate(() => import('../drone/DroneMode'))
      .then(({ DroneMode }) => { this.drone = new DroneMode(this, this.droneSave); })
      .finally(() => { this.droneLoading = null; });
  }
  /** Ptačí perspektiva (#1806), načítá se jen ve svém režimu. */
  private bird: import('../birds/BirdMode').BirdMode | null = null;
  private birdStart: { resume(): void } | null = null;
  private loadBird(): void {
    this.birdStart = lateStart(loadLate(() => import('../birds/BirdMode')),
      () => this.crashed || this.crashIfContextLost() ? 'dead' : this.atTitle ? 'away' : 'running',
      ({ BirdMode }) => { this.bird = new BirdMode(this); this.syncTouch(); },
      (e) => { errorLog.add(e); this.hud.notify(t('bird.loadFailed'), 'bad'); });
  }
  private openDrone(): void {
    if (this.drone) { this.drone.open(); return; }
    void this.loadDrone().then(() => this.drone?.open(), () => this.hud.notify(t('drone.loadFailed'), 'bad'));
  }
  private spectator: { position: THREE.Vector3 } | null = null;
  /** Střed oživeného města mimo postavu, například u dronu nebo volné kamery. */
  get viewCenter(): THREE.Vector3 | null { return this.spectator?.position ?? this.drone?.focus ?? null; }

  /** Sleduje živou polohu pozorovatele. Při ukončení volající vrátí sledování uvolňovací funkcí. */
  followSpectator(position: THREE.Vector3): () => void {
    const spectator = { position };
    this.spectator = spectator;
    this.arrivalUntil = 0;
    return () => { if (this.spectator === spectator) this.spectator = null; };
  }
  private spectatorReturn = 0;

  get canOpenGodCamera(): boolean {
    const { x, z } = this.player.pos;
    return this.canTravel && !this.occupied && !this.drone?.active && this.player.onGround &&
      !this.player.swimming && this.world.travelReady(x, z);
  }

  restoreSpectatorStreet(): void {
    this.spectatorReturn = performance.now() + 8000;
    this.streetX = NaN;
    this.input.clearHeld();
  }

  readonly loadServices = loadServices;
  readonly renderer: THREE.WebGLRenderer;
  /** kreslení hlavního pohledu, v Ultra přes řetězec efektů (docs/ULTRA.md) */
  readonly view: SceneView;
  readonly shadowRender = { calls: 0, triangles: 0 };
  /** náhrada WEBGL_multi_draw pro BatchedMesh (Firefox; `?multidraw=0` vynutí i jinde) */
  readonly multiDrawFallback: FallbackStats;
  readonly fireCall: FireCall;
  readonly fires: Fires;
  readonly scene = new THREE.Scene();
  /** uniformy nočního nasvícení památek (world/floodlight.ts; testy a ladění) */
  readonly flood = floodUniforms;
  readonly camera: THREE.PerspectiveCamera;
  readonly input: Input;
  readonly time: GameTime;
  /** Shared four-level pursuit-alert core; offenses will report through this adapter. */
  readonly wanted: WantedSystem;
  readonly terrain: Terrain;
  readonly collision: Collision;
  readonly player: Player;
  readonly rig: CameraRig;
  readonly hud = new HUD();
  private hudContext = new HudContext(this);
  readonly economy: Economy;
  readonly audio = new AudioFx();
  private readonly droneSound = new DroneSound(this.audio);
  private readonly soundCaptionHud = new SoundCaptionHud(this.audio.captions);
  readonly buildings: Buildings;
  readonly shopSigns = new ShopSigns();
  readonly sky: Sky;
  readonly waste: WasteJob;
  readonly vehicles: VehicleManager;
  readonly transitSys: Transit;
  readonly locks: RiverLocks;
  private readonly ferries: Transit['cars'];
  readonly metro: Metro;
  /** minihra řidič tramvaje (větev E) */
  readonly busDriver: BusDriver;
  readonly tramDriver: TramDriver;
  readonly ferryDriver: FerryDriver;
  readonly funicularDuty: FunicularDuty;
  readonly interiors: Interiors;
  private readonly mall: MallVisit;
  readonly places: Places;
  readonly flats: Flats;
  readonly lodging: Lodging;
  readonly photo: PhotoPass;
  readonly jobs: Jobs;
  readonly milestones: Milestones;
  readonly missions: RoadMissions;
  private readonly fallRescue: FallTransport;
  private readonly rest: Rest;
  readonly ambulance: AmbulanceJob;
  readonly taxi: TaxiJob;
  /** Výlet po Praze: zlatá cesta jako aplikace v telefonu */
  readonly trip: Trip;
  readonly guide: GuideJob;
  readonly inspector: InspectorJob;
  /** placená služba složek (Real life); mise se hlásí přes `duty.register` */
  readonly duty: ServiceDuty;
  readonly employment: EmploymentDesk;
  readonly urnaExercise: UrnaExerciseJob | null;
  readonly police: PoliceCheck;
  /** Předávací rozhraní pro budoucí systém rvaček a hledanosti (#978). */
  readonly custody: PoliceCustody;
  readonly arrestPatrol: ArrestPatrolScene;
  /** Starší pozice mimo režimy s celou přenesou původní záznam bez zásahu do evidence. */
  private inactiveLaw: Pick<SaveData, 'law' | 'arrestPatrol'> = {};
  readonly cellExercise: CellExerciseActivity;
  readonly cellPastimes: CellPastimes;
  get law(): PoliceCustody { return this.custody; }
  /** noční závody hlásí jízdy a srazy sem */
  readonly raceLaw: RaceLaw;
  readonly talk: Talk;
  readonly favours: Favours;
  readonly peds: Pedestrians;
  /**
   * postavy z generátoru C1 (C1b #63): sdílený vykreslovač pro chodce (C2a) a diváky; zatím prázdný, ale ve scéně,
   * aby warmup při načítání předkompiloval jeho hlavní i stínový program
   */
  readonly people: PeopleRenderer;
  /** posádky blízkých aut přes stejnou dávku jako chodci a cestující MHD */
  readonly vehiclePeople: VehiclePeople;
  /** lidé na zastávkách MHD (C2c), postavy v `people` */
  readonly cabinPeople: CabinPeople;
  readonly stopPeople: StopPeople;
  /** sedící na lavičkách a u stolků zahrádek (#213) */
  readonly buskers: StreetPerformers;
  readonly stallSellers: StallSellers;
  readonly seated: SeatedPeople;
  readonly bathers: RiverBathers;
  /** stěny stánků vánočního trhu, jen když trh stojí */
  private marketCollision: MarketCollision | null;
  /** lidé na vánočním trhu, jen v Ultra (city/ultra) */
  private updateFarLamps: () => void;
  private updateUltraMarket: (dt: number) => void;
  /** jídlo a pití z trhu v ruce hráče */
  readonly snack: HeldSnack;
  /** nákup na trhu má stejné zákazy jako nákup v interiéru; s taškou v ruce ani s nedojedeným jídlem hráč nic dalšího nevezme */
  private readonly marketSale: SaleDeps = {
    refuse: (key) => (this.player.avatar.holding ? 'snack.handsFull' : this.snack.unfinished ? 'snack.finishFirst' : this.interiors.refuse?.(key) ?? null),
    onBuy: (key) => { this.treat(key); this.snack.take(key); },
  };
  private readyPeople: (ms: number) => Promise<void>;
  /** podrobné památky, jen v Ultra (world/ultra/landmarks) */
  readonly ultraLandmarks: UltraLandmarks;
  private readonly landmarkDir = new THREE.Vector3();
  readonly beerGardens: BeerGardens;
  readonly riverBeach: RiverBeach;
  readonly winterPark: WinterPark;
  readonly weddings: Weddings;
  readonly queues: CityQueues;
  readonly castleGuard: CastleGuardScene;
  /** život města: lampy, počasí, ambient, chodci (addChunk / removeChunk po dlaždicích) */
  readonly city: CityLife;
  readonly maps: Maps;
  /** Temporary historical flood session; does not write to the regular save slot. */
  readonly floodScenario: FloodScenario;
  readonly ownCar: OwnCarApp;
  /** noční závody aut, jen v Real life (#1144) */
  readonly races: NightRaces | null = null;
  readonly phone: Phone;
  readonly faunaAtlas: FaunaAtlas;
  readonly landmarks: LandmarkRuntime;
  /** silnice, graf, GPS navigace, dopravní AI a kurýr (src/roads) */
  readonly roads: RoadSystem;
  /** stopy ve sněhu a v mokré hlíně, jen v Ultra */
  private groundPrints!: GroundPrints;
  private readonly viewDir = new THREE.Vector3();
  private readonly airSky = new THREE.Color();
  private readonly airSun = new THREE.Color();
  readonly technical: TechnicalHelp;
  readonly parkour: ParkourTrails;
  readonly skateboard: Skateboard;
  readonly bmx: BMX;
  readonly freestyle: Freestyle;
  readonly sport = new SportSession(this);
  streetChase: StreetChase | null = null;
  tableTennis: TableTennis | null = null;
  readonly basketball: Basketball;
  /** malá kopaná a nohejbal; zápas se stáhne až při volbě */
  readonly ballSports: BallSports;
  /** šplh po okapech, žebřících a lešení */
  readonly ladders: LadderSystem;
  readonly climbing: ClimbingSystem;
  private readonly sportRetryAt = { tableTennis: 0, streetChase: 0, skiing: 0 };
  private sportLoading = false;
  readonly waterSports: WaterSports;
  readonly running: RunningRoutes;
  readonly sledding: Sledding;
  /** běžky: stáhnou se, až když je dost sněhu nebo zbývá vrátit výpůjčku */
  skiing: Skiing | null = null;
  private skiRental: { until: number } | undefined;
  /** okolí Prahy, letiště, let nad okolím (líně načítané) */
  readonly airport: AirportSystem;
  /** fyzika drobných objektů (Rapier, líně načtený) */
  readonly physics: PhysicsProps;
  /** mobiliář z OSM (#213) */
  readonly embankments: Embankments;
  readonly ships: MooredShips;
  readonly furniture: StreetFurniture;
  readonly cameras: StreetCameras;
  readonly outdoorFitness: OutdoorFitness;
  readonly pitchFurniture: PitchFurniture;
  readonly vineyards: Vineyards;
  readonly fuelStations: FuelStations;
  /** svislé dopravní značky a chodecké semafory ze silničního grafu */
  readonly signs: StreetSigns;
  /** zaparkovaná auta podél ulic (#213) */
  readonly parking: StreetParking;
  readonly tow: TowJob;
  /** atrakce: Zoo, Troja, Výstaviště, interiéry památek, Lennonova zeď, sezónní eventy, závod lodí */
  readonly attractions: Attractions;
  private readonly markerChoice: MarkerChoice;
  /** in-line dráha u vodáckého areálu v Troji */
  readonly inlineSkating: InlineSkating;
  private water: ReturnType<typeof createWater>;
  private trees = new THREE.Group();
  private treeRings = new TreeRings();
  private farTrees = new FarTrees(500);
  readonly beams = new VehicleBeams();
  readonly headlights = new Headlights();
  private bridges: Bridges;
  private treeTiles = new Map<string, THREE.Group>();
  // detailní textura země kolem hráče (malovaná ve workeru)
  private detail = { cx: NaN, cz: NaN, x: NaN, z: NaN, busy: false, dirty: false, owed: false, last: 0 };
  static readonly DETAIL_SIZE = 1024;
  static readonly DETAIL_PX = 2048;
  private cullTimer = 0;
  private offers: Interaction[] = [];
  private clock = new THREE.Timer();
  private clockDelta(): number { this.clock.update(); return this.clock.getDelta(); }
  /** probíhá zatmění mezi místy (`fade`) */
  fading = false;
  private readonly limiter = new FrameLimiter();
  private readonly resolution = new AutoResolution();
  /** režim Auto: kolik stupňů detailů je právě ubráno */
  readonly autoQuality = new AutoQuality();
  private autoHeld = 0;
  private autoWait = 0;
  private autoBuild = 0;
  private shadowOdd = false;
  private shadowSkip = false;
  private autoMemory!: AutoMemory;
  private autoCounted = false;
  /** z minulého spuštění: tento běh má Auto začínat z úsporného základu */
  private autoLight = false;
  private autoUltra = false;
  /** Auto teď opravdu kreslí z úsporného základu (panel FPS to ukazuje); bez Ultry základ nic nemění */
  get autoEconomy(): boolean { return this.autoLight && this.settings.autoQuality && isUltra(this.settings); }
  private autoFrom = { x: 0, z: 0 };
  private readonly sharpness: TextureSharpness;
  private readonly lampRush = new LampRush();
  private debug = document.createElement('div');
  private debugOn = false;
  private debugTimer = 0;
  // ---- nastavení, pauza, dotyk, telemetrie ----
  /** aktuální nastavení (čtou ho systémy; změny přes setSettings) */
  settings: Settings;
  /** úroveň nového návštěvníka (settings/Settings.ts `initialQuality`) */
  readonly defaultQuality: Quality;
  private readonly recommendedQuality: Quality;
  /** posluchači změny nastavení (např. zvuk ambientu, streaming) */
  readonly settingsChanged: ((s: Settings) => void)[] = [];
  readonly settingsMenu: SettingsMenu;
  readonly god: GodMode;
  readonly rideMode: RideMode | null = null;
  readonly photoMode: PhotoMode;
  readonly pauseMenu: PauseMenu;
  private readonly onboarding = new Onboarding(this);
  private readonly perfPrompt = new PerfPrompt(this);
  private readonly fps = new FpsMeter(this);
  private readonly runKey = newRunKey();
  /** null v automatickém prohlížeči a s ?quality=, kde úroveň určuje zadání */
  private readonly startGuard = navigator.webdriver || parseQualityParam(location.search) ? null
    : new StartGuard(runStore(safeStorage()), this.runKey, runLock(this.runKey));
  /** start po nepovedeném spuštění běží v nižší úrovni; hráč se to dozví po začátku */
  private loweredStart: Lowering | null = null;
  /** první spuštění: před startem nabídnout volbu grafiky (ui/QualityChoice.ts); do volby se nastavení neukládá */
  askQuality = false;
  readonly performanceBase: Quality;
  /** Ultra právě náhle skončila: `hold` = nižší úroveň zůstane, dokud ji člověk nezapne */
  private ultraFell: { hold: boolean } | null = null;
  /** Pravidla skutečné relace: God a Pérák mají v mainu vlastní příznak, ne jen gameMode. */
  private get activeRules(): ModeRules {
    return sessionRules(this.gameMode, godSession, this.heroTrial, !!this.floodScenario?.active);
  }
  readonly lookMenu: LookMenu;
  readonly touch: TouchControls | null = null;
  /** telemetrie pro ladicí panel i skripty (window.game.telemetry) */
  readonly telemetry: { frames: FrameWindow; snapshot: () => TelemetrySnapshot; reset: () => void };
  /** Diagnostika měření: oba díly mostu prošly kontrolou dat, nikoli jen stažením. */
  readonly hasHlavkuvIpr: boolean;
  started = false;
  private readonly startAbort = new AbortController();
  private lastFrameAt = 0;
  private manualFrames = false;
  private manualFrameTime = 0;
  private pausedAt = 0;
  /** Po zavření velké mapy otevřené z telefonu vrátí pozastavený telefon na původní místo. */
  private phoneMapRestore: (() => void) | null = null;
  /** Nápověda otevřená z pauzy nese pauzu skrytou pod telefonem; její zavření pauzu vrátí. */
  private pauseAfterMap = false;
  private pauseAfterPhone = false;
  readonly offerKeys = { e: false, f: false };
  /** texty nabídek na dotykových tlačítkách E a F (prázdný = písmeno) */
  private readonly offerButtons = { e: '', f: '' };
  private touchCarAction?: TouchCarAction;
  private autosave = 0;
  private saveAfterEvent = false;
  private lastRide: object | null = null;
  private autoState?: AutoSaveState;
  /** výsledek dopočtu před startem: souhrn k zobrazení nebo důvod, proč nebyl */
  private autoReturn?: { summary?: AutoDiaryEntry; note?: 'auto.dataFailed' | 'auto.busy' };
  /** trasa ze souhrnu zobrazená na velké mapě */
  private autoTrack?: number[];
  private autoSummaryDialogId: string | null = null;
  readonly autoWatch: AutoWatch;
  /** Main can animate the camera back to the title after the save succeeds. */
  onReturnToTitle: ((url: string) => void) | null = null;
  onTitleSuspended?: (suspended: boolean) => void;
  onTitleCrash?: () => void;
  confirmTitleModeChange?: (proceed: () => void) => void;
  private titleSuspended = false;
  private titleVersionTimer = 0;
  get atTitle(): boolean { return this.titleSuspended; }
  /**
   * poslední místo, kde hráč stál pěšky venku: save z vozidla, MHD, interiéru nebo metra ukládá tuto polohu
   * (peníze, fotky a jízdenka se uloží vždy)
   */
  private safeSpot = { x: 0, y: 0, z: 0, heading: 0 };
  /** po smazání uložené hry do příštího ručního uložení vypnuté automatické ukládání */
  private autoSaveOff = false;
  private saveDeleted = false;
  /** poznámka dočasné relace místo „uloženo“; null = běžná relace */
  private temporaryNote: (() => string) | null = null;
  get temporary(): boolean { return this.heroTrial || this.temporaryNote !== null; }
  /** Dočasná relace (společná procházka): postup se neuloží ani nesmaže a pauza s telefonem to nenabízejí. */
  makeTemporary(note: () => string, leave: PauseMenu['transientLeave'] = () => null): void {
    this.temporaryNote = note;
    this.phone.transientSession = true;
    this.pauseMenu.transientSession = true;
    this.pauseMenu.transientNote = note;
    this.pauseMenu.transientLeave = leave;
  }
  saveBeforeSwitch(): boolean { return this.floodScenario?.active ? false : this.autoSaveOff ? this.saveDeleted : this.save(); }
  private lastMinute = -1;
  private lastDate?: Date;
  private lastTicketMinutes = -1;

  constructor({ AirportSystem, Attractions, Interiors, InteriorCrowd, Places, Lodging, MallVisit, registerTransportMuseum, Climbing }: StartupModules, readonly world: WorldStream, terrainData: TerrainData, quays: Quays, readonly transit: TransitData, container: HTMLElement, renderSurface: { canvas: HTMLCanvasElement; context: WebGL2RenderingContext }, browserLang: Lang = 'cs', river: RiverData | null = null, hlavkuv: HlavkuvSurvey | null = null, readonly gameMode: GameMode = 'real-life', readonly heroTrial = false,
    /** značky běhů, jejichž stránka už neběží (settings/startRuns.ts) */
    private readonly endedRuns: ReadonlySet<string> | null = null) {
    installCityLighting();
    this.renderer = new THREE.WebGLRenderer({ ...renderSurface, antialias: true });
    stepFirstUseWhen(this.renderer, () => this.started);
    bindArrayUpload(this.renderer);
    installBatchCulling();
    // před prvním shaderem s BatchedMesh (shaderWarmup, systémy)
    this.multiDrawFallback = installMultiDrawFallback(this.renderer, new URLSearchParams(location.search).get('multidraw') === '0');
    if (this.multiDrawFallback.active) installRowUploads(this.renderer.getContext() as WebGL2RenderingContext);
    this.renderer.domElement.addEventListener('webglcontextrestored', () => contactShade.reload());
    this.view = new SceneView(this.renderer);
    const device = deviceInfo(this.renderer.getContext());
    const mobile = navigator.webdriver ? null : mobileProfile(device, navigator.userAgent, screen.width, screen.height, navigator.maxTouchPoints);
    const recommended = mobile?.quality ?? detectQuality(device);
    this.recommendedQuality = recommended;
    this.gpu = device.gpu ?? '';
    this.defaultQuality = mobile?.quality ?? initialQuality(device, navigator.webdriver);
    const override = parseQualityParam(location.search);
    this.settings = mobile ? loadMobileSettings(safeStorage(), mobile, override, browserLang)
      : loadSettings(safeStorage(), this.defaultQuality, override, browserLang);
    // Hráč bez platného uloženého nastavení (i s uloženým postupem nebo poškozeným záznamem) si grafiku vybere; předvolený je Výkon. Automatické testy jen s ?choice=1.
    this.askQuality = shouldAskQuality({
      heroTrial,
      override,
      automated: navigator.webdriver,
      choiceParam: new URLSearchParams(location.search).has('choice'),
      hasSavedSettings: hasSavedSettings(safeStorage()),
    });
    if (this.askQuality) this.settings = choiceSettings(this.settings, 'performance', performanceBase(recommended), false);
    // Až po předvolbě: nový hráč po nepovedeném startu neběží na výchozí úrovni, ale na té pod Výkonem.
    this.lowerFailedStart(recommended, !!mobile);
    this.performanceBase = (this.askQuality && this.loweredStart?.to) || performanceBase(recommended);
    // Hlavní vstup už vybral jazyk prohlížeče, preference, nebo ?lang=.
    this.settings = { ...this.settings, language: getLanguage() };
    // verze a hardware: po změně se Auto učí znovu
    this.autoMemory = readAutoMemory(safeStorage(), [buildId(), releaseId(), device.gpu, device.cores, device.memory].join('|'));
    if (this.settings.autoQuality) {
      this.autoLight = this.autoMemory.economy;
      this.autoQuality.restore(this.autoMemory.taken);
    }
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, this.graphics.pixelRatio));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    // dřív než první textura, jinak by o ní omezení nevědělo
    this.sharpness = new TextureSharpness(this.renderer);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    const shadowMap = this.renderer.shadowMap, shadowRender = shadowMap.render.bind(shadowMap);
    shadowMap.render = (...args) => {
      // vynechaný snímek nechá mapu i její matici z minulého; mapu, která ještě není, je třeba nakreslit
      // S kaskádami Ultry se nevynechává: podrobná mapa posouvá matici dřív, než ji překreslí.
      if (this.shadowSkip && !cascades.size && args[0].every((l) => (l as THREE.DirectionalLight).shadow?.map)) {
        if (!this.view?.composing) this.shadowRender.calls = this.shadowRender.triangles = 0;
        return;
      }
      leanShadowMaps(this.renderer, args[0]);
      const render = this.renderer.info.render, calls = render.calls, triangles = render.triangles;
      shadowRender(...args);
      if (this.view?.composing) return;
      this.shadowRender.calls = render.calls - calls;
      this.shadowRender.triangles = render.triangles - triangles;
    };
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    container.appendChild(this.renderer.domElement);
    container.appendChild(document.createElement('span')).className = 'fatigue-overlay';
    // matice jen ve viditelných podstromech (skrytá auta, vozy MHD mimo provoz…), viz matrixUpdate.ts
    useVisibleMatrixUpdate(this.scene);
    this.camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.3, 5000);
    this.input = new Input(this.renderer.domElement);
    this.input.boxingClickEnabled = () => this.interiors?.boxingControlsActive ?? false;
    installGamepad(this.input, () => this.touchContext());
    this.time = new GameTime();
    this.wanted = new WantedSystem((state) => this.hud.setWanted(state));
    this.economy = new Economy(this.hud, this.time, this.activeRules.godMode, this.gameMode);

    // svět (globální vrstvy: terén, voda, mosty; budovy, kolize a stromy po dlaždicích)
    const { terrain, riverMask, levels, locks, weirs } = gameTerrain(terrainData, world.base, world.bbox, world.canal,
      world.heightBefore, river, this.renderer.capabilities.getMaxAnisotropy());
    this.terrain = terrain;
    this.scene.add(this.terrain.mesh);
    this.terrain.view.camera = this.camera;
    this.hasHlavkuvIpr = hlavkuv !== null;
    const bridges = new Bridges(world.base, this.terrain, hlavkuv);
    if (bridges.prubezna) world.setStationFloor(bridges.prubezna.floorFaces);
    this.bridges = bridges;
    // `?keepbridges=1`: paprskové sondy v tests/dev čtou indexy dávky mostů
    bridges.dropCopies = !this.multiDrawFallback.active && new URLSearchParams(location.search).get('keepbridges') !== '1';
    this.scene.add(bridges.group);
    this.buildings = new Buildings(world.manifest);
    this.buildings.releaseLodIndex = !this.multiDrawFallback.active;
    this.buildings.skipEmptyTileDraws(this.renderer);
    this.scene.add(this.buildings.group, this.buildings.lodGroup, this.shopSigns.mesh);
    // souběžné podloubí stěny nevyřezává (otvory dělá world/arcades.ts); křížení napříč a ostatní průchody ano; trouby okruhu vedou pod domy
    const passages = world.base.passages.filter((r) => !isRingTube(r.id));
    this.collision = new Collision(this.terrain, bridges, passages.map((r) => r.p), passages.map((r) => r.w), passages.map((r) => isArcade(r)));
    cutQuays(quays, this.terrain, bridges);
    const gardenWater = world.base.water.filter((a) => !WALLENSTEIN_FOUNTAIN_WATER.has(a.id));
    this.water = createWater(gardenWater, (a) => streamLevel(a, terrainData) ?? levels.get(a) ?? 0, riverMask, {
      floorAt: (x, z) => this.terrain.charlesShoreFloorAt(x, z), drawnHeightAt: (x, z) => this.terrain.drawnHeightAt(x, z), deckAt: (x, z) => bridges.deckAt(x, z), walledAt: walledShore, quayAt: (x, z) => this.terrain.quayAt(x, z), keepShoreAt: (x, z) => this.terrain.keepCharlesShore(x, z), cutAt: (x, z) => this.terrain.charlesWaterCut(x, z),
      shoreSurfaceAt: (x, z) => this.terrain.shoreSurfaceAt(x, z),
      stairDeckAt: (x, z, id) => bridges.deckAt(x, z, undefined, id),
    }, locks);
    this.locks = new RiverLocks(locks, this.collision, this.water.lockWater, weirs);
    this.locks.update(this.time);
    if (world.canal) {
      const canal = new THREE.Mesh(canalGeometry(world.canal, {
        bank: (x, z) => sampleHeight(terrainData, x, z), level: (x, z) => this.terrain.waterLevelNear(x, z),
      }), canalMaterial());
      canal.name = 'certovka';
      canal.receiveShadow = true;
      this.scene.add(canal);
    }
    this.scene.add(this.water.mesh, this.locks.mesh, this.locks.weirs);
    this.trees.name = 'trees';
    this.scene.add(this.trees, this.farTrees.mesh, this.treeRings.group, this.beams.mesh);
    this.bindWorld();
    bindSkatepark(this.scene, world, this.collision);
    this.sky = new Sky(this.scene);
    this.landmarks = createLandmarks(this.scene, this.collision, this.buildings, bridges, this.time.christmasSeason, this.multiDrawFallback.active, this.activeRules.godMode || this.time.christmasSeason || christmasMarketSoon(this.time.today));

    // hráč a systémy
    this.player = new Player(this.input, this.collision);
    this.player.detail.warm = (o) => this.renderer.compileAsync(o, this.camera, this.scene);
    this.player.onSpawn = () => this.sport.cancel(true);
    // vzhled z nastavení (poslední volba hráče); po startu případně ze savu, viz start()
    this.player.setLook(sanitizeLook(this.settings.look));
    this.player.onLookChange = (l) => {
      if (this.activeRules.godMode || this.activeRules.heroTrial) return;
      this.settings = { ...this.settings, look: l };
      this.storeSettings();
    };
    this.scene.add(this.player.avatar.root);
    this.rig = new CameraRig(this.camera, this.input, this.collision);
    this.vehicles = new VehicleManager(this);
    this.vehicles.roadSurfaceAt = (x, z) => {
      const graph = this.roads?.graph;
      if (!graph) return 'asphalt';
      const nearest = graph.nearest(x, z, null, 8, edge => (graph.d.edges.flags[edge] & (EDGE.CAR_F | EDGE.CAR_B)) !== 0);
      if (!nearest) return 'unpaved';
      const way = graph.d.edges.way[nearest.edge];
      return (SURFACES[graph.d.ways.surf[way]] ?? 'asphalt') as RoadSurface;
    };
    this.vehicles.dark = () => vehicleLights(this.sky.night, this.city.weather.type === 'fog');
    this.transitSys = new Transit(this);
    this.transitSys.guideTram = () => this.onboarding.tramTask;
    this.vehicles.wakeAt = (v, x, z) => Math.max(this.water.wakes.ferry.strength(x, z),
      v === this.vehicles.current ? 0 : this.water.wakes.player.strength(x, z));
    this.transitSys.wakeAt = (x, z) => this.water.wakes.player.strength(x, z);
    this.ferries = this.transitSys.cars.filter(c => c.kind === 'ferry');
    this.metro = new Metro(this, this.multiDrawFallback.active, () => this.peds.dress ?? { temp: 15 });
    this.metro.navigationTarget = () => this.maps.waypoint;
    this.tramDriver = new TramDriver(this, this.transitSys, () => this.roads.traffic, () => this.missions.refuseSecond());
    this.tramDriver.onCompleted = r => this.missions.record('tram', r);
    this.tramDriver.rank = () => careerRank(this.missions.ratings.tram);
    this.transitSys.riverLocks = this.locks;
    this.interiors = new Interiors(this);
    this.climbing = new Climbing(this, this.interiors);
    this.places = new Places(this, this.interiors, this.buildings, world);
    this.places.nepomuk = this.landmarks.nepomukPos;
    this.photo = new PhotoPass(this, this.landmarks);
    this.maps = new Maps(this, this.transitSys, (id) => this.photo.taken.has(id));
    document.getElementById('mini-zoom')!.onclick = () => this.zoomMini('cycle');
    this.metro.onBoard = station => this.maps.enteredMetro(station);
    this.maps.night = () => this.sky.night;
    this.maps.requestClose = () => this.toggleMap(false);
    this.maps.services.shopDoors = ids => this.places.shopDoors(ids);
    this.maps.services.clock = () => ({ day: this.time.today, seconds: this.time.seconds });
    this.maps.overlays.push((g, toS, _scale, mini) => {
      const track = this.autoTrack;
      if (!track || mini) return;
      g.beginPath();
      for (let i = 0; i < track.length; i += 2) { const [x, y] = toS(track[i], track[i + 1]); if (i) g.lineTo(x, y); else g.moveTo(x, y); }
      g.lineJoin = 'round';
      g.lineWidth = 7; g.strokeStyle = 'rgba(20, 24, 30, .7)'; g.stroke();
      g.lineWidth = 4; g.strokeStyle = '#d9b4ff'; g.stroke();
    });
    this.maps.graph = () => this.roads?.graph ?? null;
    this.maps.onBigClose = () => {
      const restore = this.phoneMapRestore;
      this.phoneMapRestore = null;
      restore?.();
    };
    this.missions = new RoadMissions(this, this.vehicles, this.maps, () => !!this.metro.scene, () => this.fading);
    // čekání ve službě převoz po těžkém pádu nezdrží, výjezd ano
    this.fallRescue = createFallTransport(this, () => this.missions.busy(this.police.idle ? this.police : undefined, this.duty.idle ? this.duty : undefined));
    this.player.onFallEmergency = () => this.fallRescue.request();
    this.player.onFallLanding = height => { if (!this.heroTrial) this.rig.landed(height); }; // Pérák dopadá z výšky pořád
    this.transitSys.onRide.push(() => this.missions.interrupt());
    // ---- okolí Prahy a letiště (G) ----
    const flightWeather = () => ({
      rain: this.city.weather.p.rain,
      snow: this.city.weather.p.snow,
      visibilityScale: this.city.weather.viewScale,
      thunder: this.city.weather.kind === 'thunder',
      sunElevation: this.city.sun.elevation,
    });
    this.airport = new AirportSystem(this, this.vehicles, dataPath, terrainData, this.buildings, this.interiors, (w) => this.setWaypoint(w), flightWeather, this.autoEconomy ? 2048 : this.settings.farTexturePx,
      // jen Firefox novou texturu vyplňuje nulami (záseky 55–70 ms); ~85 MB na kartě zabere až s okolím, jinde až s nahráváním
      !isTouchDevice() && identifyBrowser(navigator.userAgent).name === 'firefox'
        ? () => this.terrain.preallocRegionTexture(this.renderer, this.airport.region.texturePx) : undefined);
    this.physics = new PhysicsProps(this, this.vehicles);
    this.furniture = new StreetFurniture(this);
    this.cameras = new StreetCameras(this);
    this.furniture.addSource(this.cameras);
    this.snack = new HeldSnack(this, {
      avatar: () => this.player.avatar, furniture: this.furniture, taste: (key, share) => this.tasteSnack(key, share),
      free: () => this.canTravel && !this.phone.open && !this.player.skating && !this.player.workPose && !this.missions.handsBusy && !this.autoWatch.active && !this.drone?.active && this.player.speed < 3 && (this.player.moveState === 'idle' || this.player.moveState === 'walk'),
      eyes: () => this.rig.fromEyes, fine: () => this.settings.quality === 'ultra',
      compile: (o) => this.renderer.compileAsync(o, this.camera, this.scene),
    });
    this.pitchFurniture = new PitchFurniture(this);
    this.vineyards = new Vineyards(this);
    this.furniture.addSource(this.pitchFurniture);
    this.basketball = new Basketball(this, this.physics, this.sport, this.pitchFurniture);
    this.ballSports = new BallSports(this, (x, z) => {
      const w = this.city.weather;
      return { hour: this.time.hours, temp: w.temp, rain: w.p.rain, snow: w.p.snow, snowCover: w.snowCover, wind: w.windNow,
        thunder: w.kind === 'thunder', lit: this.sky.night < 0.45 || this.city.lamps.isLitNear(x, z, 40) };
    }, () => this.peds.dress ?? { temp: this.city.weather.temp, rain: 0, snow: 0, month: this.time.date.getMonth() + 1 });
    this.ladders = new LadderSystem(this, this.buildings);
    if (world.canal) this.ladders.addFixed(canalLadders(world.canal, (x, z) => this.terrain.heightAt(x, z), (x, z) => this.terrain.waterLevelNear(x, z)));
    this.furniture.addSource(this.ladders);
    this.outdoorFitness = new OutdoorFitness(this);
    this.outdoorFitness.onExercise = seconds => this.interiors.onExercise?.('weights', seconds);
    this.outdoorFitness.energyLevel = () => this.visibleEnergy;
    this.furniture.addSource(this.outdoorFitness);
    this.signs = new StreetSigns(this);
    this.furniture.addSource(this.signs);
    this.furniture.addSource(this.transitSys.stopProps);
    this.furniture.addSource(new FrontGardenEdges(world, this.collision));
    this.parking = new StreetParking(this, this.vehicles);
    // ---- /okolí ----
    // za hry po jedné za snímek: sousední památky naráz stály až 200 ms
    world.onTileLoaded.push(() => this.landmarks.placePending(world, !this.started));
    // místo v cíli přesunu nebo mise se smí vybírat až s kolizemi památek
    world.prepareSite = (x, z) => this.landmarks.placeNear(x, z);
    // u cíle přesunu se počká na blízké památky a na vzdálenější jen ty, které jsou odtud dobře vidět
    world.waitingSites = (x, z) => this.landmarks.waitingNear(x, z, SITE_WAIT_RANGE, travelSightsAt(x, z, this.metro?.originsAt(x, z)));
    world.onTileLoaded.push((t) => this.water.trimShore(t.rect, [...t.data.roads, ...t.data.rails.map((r) => ({ p: r.p, w: 3 }))], t.data.buildings));
    // život města (lampy, počasí, ambientní zvuk, chodci) po dlaždicích světa; voda jako zvláštní „dlaždice“
    // postavy (C1b): chodci (C2a) a další lidé ve venkovní scéně
    this.people = new PeopleRenderer({ capacity: 256, fewerGeometries: this.multiDrawFallback.active });
    this.scene.add(this.people.mesh);
    this.people.ground = (x, z, y) => this.collision.feetAt(x, z, y);
    // kolečka nosítek a kontejneru stojí na nakreslené dlažbě, ne na terénu pod ní
    const drawnStreet = (x: number, z: number) => {
      const y = this.collision.streetAt(x, z).y;
      return this.roads?.meshes.surface.at(x, z, y) ?? y;
    };
    this.ambulance = new AmbulanceJob(this, this.vehicles, this.missions, [this.scene, this.people, drawnStreet, () => {
        const w = this.city.weather;
        return { temp: w.temp, rain: w.p.rain, snow: w.p.snow, snowCover: w.snowCover, month: this.time.today.m };
      }], () => this.roads.graph, (x, z, r) => this.parking.slotsNear(x, z, r), () => this.roads?.traffic ?? null,
      at => this.maps.setMissionPoint('ems-alarm', at));
    this.taxi = new TaxiJob(this, this.vehicles, this.missions, this.people, () => {
      const w = this.city.weather;
      return { temp: w.temp, rain: w.p.rain, snow: w.p.snow, snowCover: w.snowCover, month: this.time.today.m };
    }, (x, z) => { const e = this.roads?.graph?.nearest(x, z, 'car', 300); return e ? { x: e.x, z: e.z } : null; },
      (a, b) => this.roads?.graph?.routeXZ(a.x, a.z, b.x, b.z, 'car')?.length ?? null,
      () => this.roads?.graph ?? null, () => this.transitSys.stops,
      () => this.roads.traffic.stats.crashes, (x, z, r) => this.parking.slotsNear(x, z, r));
    this.furniture.addSource(this.taxi.stands);
    this.city = new CityLife(this, {
      boats: () => this.vehicles.vehicles.filter(v => v.spec.water).map(v => v.pos)
        .concat(this.transitSys.cars.filter(c => c.kind === 'ferry' && c.mesh.visible).map(c => c.mesh.position)),
      cars: () => this.roads.traffic.cars,
      sky: this.sky,
      people: this.people,
      touristSites: () => ({
        lodgings: this.places.doors.flatMap(d => d.lodging ? [{ x: d.x, z: d.z, kind: d.lodging.kind }] : []),
        stations: [
          ...this.transit.metroStations.flatMap(s => s.entrances.map(e => ({ x: e.x, z: e.z }))),
          ...(this.transit.railStations ?? []).map(s => ({ x: s.x, z: s.z })),
        ],
      }),
      physics: this.physics,
      groundMaterials: [this.terrain.mesh.material as THREE.MeshStandardMaterial],
      wetOnlyMaterials: [this.bridges.weatherMaterial],
      trams: () => this.transitSys.cars.filter((c) => c.kind === 'tram' && c.mesh.visible).map((c) => ({ x: c.mesh.position.x, z: c.mesh.position.z, speed: c.speed })),
      setGrip: (g) => { this.vehicles.grip = g; },
      setRoadConditions: (wet, snow) => { this.vehicles.roadWet = wet; this.vehicles.snowCover = snow; },
      setWind: (d, v) => { this.vehicles.wind.set(d.x, d.y, v); },
    });
    this.vehicles.skydive.weather = this.city.weather;
    this.city.weather.cabin.sources.push((room) => this.vehicles.dryRoom(room), (room) => this.transitSys.dryRoom(room));
    this.buildings.wet = this.city.weather.groundUniforms.uWet;
    this.vehicles.rentalConditions = () => ({ wind: this.city.weather.windNow, rain: this.city.weather.p.rain, snow: this.city.weather.p.snow });
    this.fires = new Fires(this.scene, (x, z) => this.collision.streetAt(x, z).y,
      (x, z, ex, ez, y) => this.collision.rayDistance(x, z, ex, ez, y), () => this.city.lamps.light.invalidate(), this.audio);
    this.embankments = new Embankments(world, this.scene, this.collision, this.city.lamps, this.time, quays,
      (bounds) => this.furniture.reseatPromenade(bounds));
    this.ships = new MooredShips(world, this.scene, this.collision);
    this.furniture.addSource(this.embankments.life);
    this.city.addChunk('water', [], [], world.base.water);
    this.transitSys.overhead.lamps = this.city.lamps;
    // plynové lucerny na parapetech Karlova mostu (polohy z OSM, Landmarks.charlesLamps)
    this.city.lamps.addFixed('charles', this.landmarks.charlesLamps);
    // lucerny na mříži Maiselovy synagogy jsou v modelu památky, přidává se jen jejich světlo na zem a listí (paprsky vedou nad mříží, ta je pro kolize plná)
    const maisel = TOWERS.find((l) => l.key === 'maiselSynagogue')!;
    this.city.lamps.addPassageLights('maisel', fenceLamps(maisel.c, maisel.a).map((l) => ({ ...l, y: this.terrain.heightAt(l.x, l.z) + 1.9, h: FENCE.post + 0.27, power: 0.45 })));
    this.city.lamps.addFixed('historic-bridges', bridges.historicLamps);
    this.city.lamps.addFixed('manes', bridges.manesLamps);
    this.embankments.adopt(this.locks.weirs);
    this.city.lamps.addFixed('palackeho', bridges.palackehoLamps);
    this.city.lamps.addPassageLights('vyton', bridges.vytonLamps);
    this.city.lamps.addPassageLights('footbridges', bridges.footbridgeLamps);
    this.city.lamps.addFixed('funicular', this.transitSys.funicularLamps);
    // nástupiště nádraží: pod zastřešením svítidla (kreslí je Transit), na volných koncích stožáry
    this.city.lamps.addFixed('rail-platforms', RAIL_YARDS.flatMap((yard) => yard.platforms.flatMap((p) => p.lamps.map(([x, z, roof], i) => {
      const [px, pz] = p.lamps[i ? i - 1 : 1];
      return { x, z, y: this.collision.groundAt(x, z).y, style: LampStyle.Modern, yaw: Math.atan2(x - px, z - pz), ...(roof ? { head: CANOPY_LAMP } : {}), power: PLATFORM_LAMP };
    }))));
    registerUltraStreet(this.scene, this.furniture, this.city.lamps, (o) => this.renderer.compileAsync(o, this.camera, this.scene));
    world.onTileLoaded.push((t) => this.city.addChunk(t.key, t.data.roads, t.data.pois, t.data.areas, t.shops, t.render?.trees));
    const passageLights = (t: LoadedTile) => t.infos.flatMap((b) => b.passage?.lights ?? castleHallLights(b.rec.id));
    world.onTileLoaded.push((t) => {
      this.city.lamps.addPassageLights(`passage:${t.key}`, passageLights(t));
      this.city.lamps.addPassageLights(`underpass:${t.key}`, underpassLights(t.key, this.terrain));
    });
    world.onTileUnloaded.push((t) => {
      this.city.removeChunk(t.key);
      if (hasUnderpassLights(t.key)) this.city.lamps.removeChunk(`underpass:${t.key}`);
      if (passageLights(t).length) this.city.lamps.removeChunk(`passage:${t.key}`);
    });
    // lucerny v podloubí kreslí jen Ultra (world/ultra/arcadeVaults.ts), světlo dostanou s nimi
    this.buildings.onVaultLights = (key, lights) => { this.city.lamps.removeChunk(`arcade:${key}`); this.city.lamps.addPassageLights(`arcade:${key}`, lights); };
    this.peds = this.city.peds;
    this.ferryDriver = new FerryDriver(this, this.transitSys, new FerryPassengers(new PeopleGroup(this.people, () => this.peds.dress ?? { temp: 15 })),
      () => ({ x: this.vehicles.wind.x, z: this.vehicles.wind.y, speed: this.vehicles.wind.z }),
      () => !!(this.roads.courier.order || this.taxi.active || this.missions.busy() || this.maps.waypoint?.ownMission));
    this.peds.cover.connect(this.places.doors, this.places.onDoorMoved);
    this.fuelStations = new FuelStations(this, this.furniture, this.city.lamps);
    this.favours = new Favours(this, this.peds, this.maps, this.landmarks.orlojPos);
    this.talk = new Talk(this, this.city, this.photo, this.favours);
    // lidé na nových místech (C2c): zastávky MHD venku, interiéry s vlastním vykreslovačem (uvnitř pokojová teplota)
    this.cabinPeople = new CabinPeople(this.people);
    this.vehiclePeople = new VehiclePeople(this.people);
    this.stopPeople = new StopPeople(this, this.transitSys, this.people, () => this.peds.dress, () => this.peds.weatherFactor);
    this.stopPeople.closures = this.peds.closures;
    this.peds.standing = (x, z) => this.attractions?.marathon.spectatorsNear(x, z) ?? 0;
    this.busDriver = new BusDriver(this, this.transitSys, this.stopPeople, () => this.missions.refuseSecond());
    this.funicularDuty = new FunicularDuty(this, this.transitSys, this.stopPeople.group, () => !!(this.busDriver.shift || this.tramDriver.active
      || this.ferryDriver.active || this.taxi.active || this.missions.busy()));
    this.buskers = new StreetPerformers(this, this.people, this.city.weather, this.multiDrawFallback.active);
    this.seated = new SeatedPeople(this, this.furniture, this.people, () => this.peds.dress, (key) => this.landmarks.towerOrigin(key), this.embankments.life);
    this.bathers = new RiverBathers(this, this.people, this.embankments.life, () => this.peds.dress);
    this.bathers.occupied = (key) => this.seated.occupied(key);
    this.seated.sources.push(this.bathers);
    this.player.vaultTaken = (x, z) => this.seated.list.some((s) => Math.hypot(s.x - x, s.z - z) < 0.75);
    this.furniture.addSource(this.bathers);
    this.winterPark = new WinterPark(this, this.city.weather, this.people, this.multiDrawFallback.active);
    this.furniture.addSource(this.winterPark);
    this.weddings = new Weddings(this, this.people);
    this.stallSellers = new StallSellers(this, this.people, () => this.peds.dress, () => this.physics.stallsInPlace(),
      () => this.peds.list, () => this.settings.quality === 'ultra');
    this.queues = new CityQueues(this, this.people, () => this.peds.dress, this.landmarks.orlojPos, () => !!this.landmarks.market?.shown(), (x, z) => this.city.lamps.nearby(x, z, 8));
    this.castleGuard = new CastleGuardScene(this, this.people);
    this.beerGardens = new BeerGardens(this, this.city.weather, this.furniture);
    this.seated.beerGardens = this.beerGardens;
    this.people.prepare = (o) => this.renderer.compileAsync(o, this.camera, this.scene);
    this.readyPeople = registerUltraReady({ renderer: this.renderer, scene: this.scene, camera: this.camera, ready: () => this.view.ready,
      dress: () => this.peds.dress ?? { temp: this.city.weather.temp, month: this.time.date.getMonth() + 1 } });
    this.marketCollision = this.landmarks.market && new MarketCollision(this.collision, this.landmarks.market, () => { const { x, z } = this.landmarks.market!.tree; this.peds.rerouteSquare(x, z); });
    this.ultraLandmarks = registerUltraLandmarks({
      landmarks: this.landmarks, prepare: (o) => this.renderer.compileAsync(o, this.camera, this.scene),
      upload: (g) => uploadGeometry(this.renderer, g),
      view: () => ({ camera: this.camera.position, dir: this.camera.getWorldDirection(this.landmarkDir), hours: this.time.hours, day: this.time.today, wet: this.city.weather.wet, ice: pondIce(this.city.weather.temp, this.city.weather.snowCover) }),
    });
    this.updateUltraMarket = registerUltraMarket(this.landmarks.market, this.city.lamps, (o) => this.renderer.compileAsync(o, this.camera, this.scene), {
      people: this.people, dress: () => this.peds.dress, ground: (x, z) => this.collision.feetAt(x, z), outdoors: () => this.outdoors, player: () => this.player.pos, queue: MARKET_QUEUE, reserve: (n) => { this.peds.reserved = n; },
      time: () => ({ hours: this.time.hours, abs: this.time.abs, open: isOpenAt(christmasMarketHours(this.time.today), this.time.hours) }),
    }, () => this.camera.position);
    this.city.ambience.underground = () => !!this.metro.scene || this.transitSys.underground;
    this.city.sheltered = () => this.transitSys.underground;
    this.city.ambience.vehicleRoof = () => this.player.mode === 'transit' || (this.player.mode === 'vehicle' && hasRoof(this.vehicles.current?.kind));
    const market = this.landmarks.market;
    if (market) this.city.ambience.market = () => market.shown() && isOpenAt(christmasMarketHours(this.time.today), this.time.hours) ? market.tree : null;
    this.updateFarLamps = registerUltraFarLamps({ scene: this.scene, camera: this.camera, lamps: this.city.lamps, load: () => this.world.loadFarLamps(), tile: this.world.manifest.tileSize, tiles: this.world.manifest.tiles,
      heightAt: (x, z) => this.terrain.heightAt(x, z), deckAt: (x, z) => bridges.deckAt(x, z), outdoors: () => this.outdoors },
      (o) => this.renderer.compileAsync(o, this.camera, this.scene));
    registerUltraWater({ water: this.water, terrain: this.terrain, bridges, sky: this.sky, lamps: this.city.lamps, rain: () => this.city.weather.p.rain, hidden: [this.city.weather.group] },
      (o) => this.renderer.compileAsync(o, this.camera, this.scene));
    registerUltraGreen({ rings: this.treeRings, camera: this.camera, air: () => ({ temp: this.city.weather.temp, fog: this.city.weather.p.fog }),
      beds: { tiles: () => this.world.tiles.values(), heightAt: (x, z) => this.terrain.heightAt(x, z), day: () => dayOfYear(this.time.date), bloom: () => groundSeason(dayOfYear(this.time.date)).beds } },
      (o) => this.renderer.compileAsync(o, this.camera, this.scene));
    ultraMode.register({
      name: 'postavy', part: 'people',
      // nejčastější tělo předem; další si dav stáhne podle lidí kolem hráče
      load: () => loadLate(() => import('../people/ultra/ultraAssets')).then(async (m) => { await m.loadUltraBody('man'); return m; }),
      apply: () => setUltraPeople(true),
      remove: () => setUltraPeople(false),
      // po KEEP_MS bez Ultra: textury a sítě postav pryč z grafické karty, stažená data zůstávají
      unload: (m) => m.releaseUltraGpu(),
    });
    this.interiors.crowd = new InteriorCrowd(this.renderer, this.scene, () => ({ temp: 21, month: this.time.today.m, indoors: true }), this.multiDrawFallback.active);
    // Dokud se režim hry nevybírá, výchozí hra používá reálné hodiny.
    this.mall = new MallVisit(this, this.interiors, () => this.fading,
      () => modeRules[this.gameMode].documentedActivities, () => this.save(), () => this.trip.complete('treat'), () => this.settings.reducedMotion);
    this.phone = new Phone(this, this.photo, this.taxi, {
      sound: () => this.setSettings({ ...this.settings, muted: !this.settings.muted }),
      save: () => this.saveManual(),
      saveTask: () => this.onboarding.saveTask,
      tripTicket: () => this.activeRules.documentedActivities && this.trip.next?.id === 'ticket',
      map: (restore) => { this.phoneMapRestore = restore ?? null; this.toggleMap(true); },
      drone: () => this.openDrone(),
      // po smazání se automaticky neukládá (ani při zavření stránky), jinak by obnovení stránky save vrátilo
      reset: () => this.deleteSave(),
      settings: () => this.openSettings(),
    }, this.city, this.heroTrial);
    if (this.activeRules.terminal) this.phone.extraApps.push(phoneHacking(this, this.city.lamps, this.cameras, this.furniture,
      (x, z) => { this.city.peds.alertAt(x, z); this.roads.traffic.alertAt(x, z); }, this.landmarks.orlojPos, () => this.phone.refresh(), () => this.roads.traffic));
    this.faunaAtlas = new FaunaAtlas(this, this.city.waterfowl, this.phone, this.photo, () => this.save());
    this.floodScenario = new FloodScenario(this, terrainData, this.terrain.water, this.water,
      () => this.togglePhone(false), (visible) => { this.people.mesh.visible = visible; this.arrestPatrol.setVisible(visible); }, {
        capture: () => this.city.weather.serialize(),
        useAugustClimate: () => this.city.weather.jumpCalendar(CityWeather.absHour(this.time.day, this.time.seconds), null),
        restore: (saved, live) => {
          const hour = CityWeather.absHour(this.time.day, this.time.seconds);
          this.city.weather.restore(saved, hour, hour);
          if (live) this.city.weather.snapReal(hour, this.time.abs);
        },
      },
      () => !this.custody.hasPendingCase && !this.missions.busy() && !this.jobs.shift && !this.taxi.active && !this.roads.courier.order
        && !this.tramDriver.active && !this.busDriver.shift && !this.ferryDriver.active && !this.sport.active,
      () => { this.save(); this.beginFloodProgress(); },
      () => this.restoreFloodProgress());
    this.collision.floodAt = (x, z) => this.floodScenario.layer?.depthAt(x, z) ?? null;
    this.phone.extraApps.push(this.floodScenario.app);
    this.jobs = new Jobs(this, this.phone, this.maps, () => this.missions.refuseSecond());
    this.milestones = new Milestones(this, this.phone, !this.activeRules.godMode, () => ({ weather: this.city.weather.type }));
    this.milestones.setPhotoTaken(this.photo.taken);
    this.jobs.onStarted = job => this.milestones.onShiftStart(job);
    this.jobs.onCompleted = job => { this.gain(shiftGains(job)); this.milestones.onShiftComplete(job); };
    this.photo.onTaken = id => this.milestones.onPhoto(id);
    // Popeláři se hodnotí i po předčasném konci; odznak dává jen celá směna (waste.onCompleted).
    this.missions.onCompleted = (kind, r) => { if (this.touch) this.saveAfterEvent = true; this.gain(workGains(kind, r.stars)); if (kind !== 'waste') this.milestones.onCareerComplete(kind); };
    this.sport.onResult = () => this.milestones.onSportComplete('sport-run');
    this.vehicles.onImpact.push((vehicle, speed) => { if (vehicle === this.vehicles.current) this.rig.impact(speed); });
    this.vehicles.skydive.onLanding = () => this.milestones.onSportComplete('skydive');
    this.busDriver.onCompleted = (kind, r) => this.missions.record(kind, r);
    this.ferryDriver.onCompleted = r => this.missions.record('ferry', r);
    // ---- atrakce (src/attractions): vlastní interiéry, fotopas Zoo a aplikace v telefonu se registrují samy ----
    this.attractions = new Attractions(this, {
      recordRace: r => this.missions.record('race', r),
      flightWeather,
      clearSky: () => this.city.weather.p.cloud < 0.3 && this.city.weather.p.fog < 0.2,
      interiors: this.interiors, places: this.places, photo: this.photo, phone: this.phone, vehicles: this.vehicles, bridges, buildings: this.buildings,
      syncUi: () => this.syncUi(), night: () => this.sky.night, setWaypoint: (w) => this.setWaypoint(w),
      people: this.people, dress: () => this.peds.dress, crowdWeather: () => this.peds.weatherFactor, fewerVariants: this.multiDrawFallback.active,
      setEventParkingClosures: edges => this.city.eventParking.set(this.roads.graph, edges),
      setWalkClosure: (id, closure) => this.peds.closures.set(id, closure),
      roadGraph: () => this.roads.graph, setEventRoadClosures: (edges, initial) => this.roads.traffic.setEventClosures(edges, initial),
      setTransitClosure: (course) => this.transitSys.closure.set(course),
      lampsNear: (x, z, radius) => this.city.lamps.nearby(x, z, radius),
      lampPoleAt: (x, z, y, radius) => this.city.lamps.poleAt(x, z, y, radius),
      trafficBlocked: (x, z, radius) => this.roads.traffic.cars.some((c) => Math.hypot(c.x - x, c.z - z) < radius + Math.max(c.len, c.spec.width) * 0.5),
    });
    this.markerChoice = new MarkerChoice([this.places.doorMarkers, this.attractions.doorMarkers], (...ray) => this.collision.rayDistance3d(...ray));
    this.riverBeach = new RiverBeach(this, {
      furniture: this.furniture, isOpen: () => this.attractions.isOpen('riverBeach'), hasTicket: () => this.attractions.hasTicket('riverBeach'),
      onBuy: (key) => this.interiors.onBuy?.(key),
      weather: () => ({ temp: this.city.weather.temp, rain: this.city.weather.p.rain, snow: this.city.weather.p.snow }),
    });
    this.riverBeach.occupied = (key) => this.seated.occupied(key);
    this.seated.sources.push(this.riverBeach);
    this.inlineSkating = new InlineSkating(this, () => {
      const w = this.city.weather;
      return { temp: w.temp, rain: w.p.rain, snow: w.p.snow, wet: w.wet, snowCover: w.snowCover };
    });
    registerTransportMuseum(this.attractions, this.places);
    const { rinks, newYear, fair } = this.attractions;
    newYear.fx = {
      // na nízké a v režimu Auto méně jisker
      density: () => (this.settings.quality === 'low' ? 0.4 : this.settings.autoQuality ? 0.6 : 1),
      smoke: () => this.settings.quality === 'ultra',
      reflect: () => this.settings.quality !== 'low',
      cityDetail: () => !this.settings.autoQuality && (this.settings.quality === 'high' || this.settings.quality === 'ultra'),
      flash: (v) => { this.sky.flash = this.calmMotion.matches ? 0 : v; },
    };
    // stejná mez jako v shaderu země (Weather.ts), pod ní se odraz nezapisuje
    const { uWet } = this.city.weather.groundUniforms;
    this.view.reflective = () => uWet.value > 0.001 || rinks.some((rink) => rink.iceVisible);
    for (const rink of rinks) {
      this.furniture.addSource(rink);
      rink.onChange = () => this.peds.rerouteNear(rink.center.x, rink.center.z, 40);
      rink.onLights = (lamps) => {
        const key = `rink:${rink.id}`, lights = this.city.lamps;
        if (lamps) lights.addFixed(key, lamps.map(({ warm, ...l }) => ({ ...l, temporary: true as const, style: warm ? LampStyle.Historic : LampStyle.Modern })));
        else lights.removeChunk(key);
      };
    }
    fair.onLights = (lamps) => {
      if (lamps) this.city.lamps.addFixed('fair-carousel', lamps.map((l) => ({ ...l, temporary: true as const, style: LampStyle.Historic })));
      else this.city.lamps.removeChunk('fair-carousel');
    };
    this.peds.closed = (x, z) => rinks.some((rink) => rink.blocks(x, z));
    this.peds.occupied = (x, z) => newYear.occupies(x, z);
    // mobiliář z OSM se skryje jen tam, kde dočasná plocha právě stojí
    const standing: Record<TemporaryKind, () => boolean> = {
      rink: () => rinks.some((rink) => rink.built), fair: () => fair.built, market: () => !!this.landmarks.market?.shown(),
    };
    this.furniture.occupied = (x, z) => newYear.occupies(x, z) || !!temporarySiteAt(x, z, 0.3, (kind) => standing[kind]());
    this.furniture.occupiedActive = () => (newYear.crowd ? 1 : 0) | (standing.rink() ? 2 : 0) | (standing.fair() ? 4 : 0) | (standing.market() ? 8 : 0);
    // --- MHD (větev E): aplikace v telefonu ---
    let tramKey = '', tramLines: import('../activities/tripLogic').TripTransitLine[] = [];
    this.trip = new Trip({
      input: this.input,
      economy: this.economy, hud: this.hud, player: this.player, photo: this.photo,
      canTravel: () => this.canTravel,
      getWaypoint: () => this.maps.personalWaypoint, setWaypoint: (w) => this.maps.setTripWaypoint(w),
      guideShown: () => this.onboarding.active,
      stopTarget: (kind, origin) => this.transitSys.navigationStop(kind, origin,
        (line, i) => rideGoal(kind, line.variant.stops, i) === kind),
      transit: () => {
        const key = `${Math.floor(this.time.seconds / 60)}:${this.transitSys.lines.length}`;
        if (key !== tramKey) {
          tramKey = key;
          tramLines = this.transitSys.lines
            .filter((l) => l.route.mode === 'tram' && l.variant.stops.some((s) => s.name === 'Malostranské náměstí'))
            .map((l) => ({
              kind: l.route.mode, short: l.route.short, headsign: l.variant.headsign, night: !!l.route.night,
              stops: l.variant.stops, active: this.transitSys.lineActive(l),
            }));
        }
        return tramLines;
      },
    });
    const trip = this.trip;
    this.transitSys.onRide.push(car => {
      // záběr na vůz při nástupu, na hráče po výstupu; před Výletem, aby splněný krok nespustil druhý
      if (car) {
        const { x, y, z } = car.mesh.position;
        const door = this.transitSys.doorNear(car, this.player.pos.x, this.player.pos.z) ?? undefined;
        if (car.mesh.visible && car.kind !== 'ferry' && car.kind !== 'funicular' && this.rig.playShot('board', { x, y, z, heading: car.mesh.rotation.y, half: car.partLen / 2, door }) && door) this.boarding = { door, time: 0 };
      } else {
        this.boarding = null;
        this.playerShot('arrive');
      }
      trip.onRide(car);
    });
    trip.onStep = id => {
      this.playerShot('done', id);
      this.phone.refreshApp('trip');
    };
    this.guide = new GuideJob(this, this.people, () => this.peds.dress ?? { temp: 15 }, {
      getWaypoint: () => this.maps.waypoint, setWaypoint: w => this.setWaypoint(w),
      setMissionPoint: w => this.maps.setMissionPoint(this.guide.mission.id, w),
      sharedGeometry: this.multiDrawFallback.active,
      busy: () => this.tramDriver.active || this.ferryDriver.active || this.funicularDuty.active || this.missions.busy(this.guide),
      closePhone: () => this.togglePhone(false), save: () => { this.save(); },
      onCompleted: () => this.gain(shiftGains('guide')),
    });
    this.missions.registerResumable(this.guide);
    this.inspector = new InspectorJob(this, this.transitSys, this.cabinPeople, this.people, {
      busy: () => this.missions.busy(), rank: () => careerRank(this.missions.ratings.inspector),
      otherWork: () => this.tramDriver.active || !!this.busDriver.shift || this.ferryDriver.active || this.funicularDuty.active || !!this.jobs.shift,
      record: r => this.missions.record('inspector', r),
      closePhone: () => this.togglePhone(false), save: () => { this.save(); },
    });
    this.missions.registerResumable(this.inspector);
    this.employment = new EmploymentDesk(this, { ratings: () => this.missions.ratings, nearestStop: (x, z) => this.transitSys.nearestStop(x, z).stop, save: () => { this.save(); } });
    this.missions.registerResumable(this.employment);
    this.missions.registerResumable(this.taxi.duty);
    this.duty = new ServiceDuty(this, {
      held: () => this.custody.hasPendingCase,
      enabled: () => this.started && this.gameMode === 'real-life' && !this.heroTrial && !this.activeRules.godMode,
      sites: loadServices,
      street: ({ door: [x, z] }) => {
        const graph = this.roads.graph, road = graph?.nearest(x, z, null, 120, e => !!graph.nameOf(e));
        return road ? graph!.nameOf(road.edge) ?? '' : '';
      },
      slot: site => {
        const graph = this.roads.graph, body = BODY_SPECS[site.kind as DutyKind];
        const tile = (p: { x: number; z: number }) => this.world.tiles.get(`${Math.floor(p.x / 500)},${Math.floor(p.z / 500)}`)?.data;
        const { lot, hedged } = yardGround(site.door, tile);
        return graph && stationSpot(site, body, graph, this.collision, this.vehicles.freeParking(site.drive, 125), p => this.vehicles.clearOfVehicles(p),
          p => (this.world.tramClear?.railDistance(p.x, p.z) ?? Infinity) > 2.6 && !hedged(p), lot);
      },
      stand: slot => {
        const { player, collision, rig } = this, { x, z } = player.pos;
        if (this.vehicles.current || player.mode !== 'foot') return;
        const stanceAt = (gap: number) => signOnStance({ x, z }, slot, {
          stands: (p, near) => {
            const g = collision.streetAt(p.x, p.z), graph = this.roads.graph, road = graph?.nearest(p.x, p.z, null, 12, e => !!(graph.d.edges.flags[e] & (EDGE.CAR_F | EDGE.CAR_B)));
            return !g.water && Math.abs(g.y - collision.streetAt(near.x, near.z).y) < 1 && !(road && road.dist < graph!.d.ways.w[graph!.d.edges.way[road.edge]] / 2 + 0.3)
              && this.vehicles.clearOfVehicles(p) && (!gap || this.vehicles.clearOfParked(p, gap)) && !collision.inside(p.x, p.z, g.y + 0.5) && !collision.resolve(p.x, p.z, 0.45, g.y, 1.8).hit;
          },
          clear: (a, b, eye) => { const h = collision.streetAt(a.x, a.z).y + (eye ? 1.7 : 0.9); return collision.cameraClearFraction({ ...a, y: h }, { ...b, y: h }) === 1; },
        });
        const stance = stanceAt(1) ?? stanceAt(0);
        if (!stance) return;
        player.spawn(stance.x, stance.z, stance.yaw, collision.streetAt(stance.x, stance.z).y + 0.5);
        rig.yaw = stance.view;
        rig.target.copy(player.pos);
        rig.snap();
      },
      refuse: () => {
        if (this.missions.refuseSecond()) return true;
        const unfit = fitForWork(this.energy, this.alcohol),
          other = this.tramDriver.active || !!this.busDriver.shift || this.ferryDriver.active || this.funicularDuty.active || !!this.jobs.shift
            || this.taxi.active || !!this.roads.courier.order;
        if (unfit || other) this.hud.notify(t(unfit ?? 'mission.busy'), 'bad');
        return !!unfit || other;
      },
      interrupt: () => { if (this.rest.napping) this.hud.closeDialog(); },
      navigate: (at, kind) => { this.setWaypoint({ ...at, origin: 'player', pick: { kind: 'duty', id: kind }, get label() { return t(`duty.${kind}`); } }); this.togglePhone(false); },
      addPay: (kind, pay) => this.missions.addPay(kind, pay),
      closePhone: () => this.togglePhone(false), save: () => { this.save(); }, random: Math.random,
    });
    this.missions.registerDuty(this.duty);
    this.phone.extraApps.push(this.guide.app);
    this.player.onBridgeSplash = () => this.hud.notify(t('swim.bridgeWarning'), 'bad');
    this.player.onPractice = (skill, level) => this.hud.notify(t('skills.practiceUp', { skill: t(`skills.${skill}`), level }), 'good');
    this.vehicles.onImpact.push((v, speed) => { if (v === this.vehicles.current) this.driveLog.crash(speed); });
    this.player.onLevelUp = level => this.hud.notify(t('skills.levelUp', { level }), 'good');
    this.lodging = new Lodging(this, this.places, this.interiors, w => this.setWaypoint(w), () => {
      this.tickEnergy();
      if (this.energyActive) this.energy.level = Math.min(100, this.energy.level + GUEST_HOUSE_BREAKFAST.energy);
    });
    if (modeRules[this.gameMode].autoLife) this.phone.extraApps.push(new AutoLifeApp(
      () => this.autoState,
      () => !!this.lodging.serialize()?.paid || !!this.flats.property,
      enabled => this.setAutoModeEnabled(enabled),
      prefs => this.setAutoPrefs(prefs),
      () => this.toggleAutoWatch(),
      () => this.autoWatch.active,
    ));
    this.autoWatch = new AutoWatch({
      ctx: this, transit: this.transitSys, lodging: this.lodging,
      person: () => ({ employment: this.employment.saveJob().employment, flat: this.flats.serialize(), alcohol: this.alcohol }),
      snapshot: () => this.changeAuto({}) ? Game.loadSave() : null,
      world: () => this.autoWorld(),
      prefs: () => this.autoState?.prefs ?? DEFAULT_PREFS,
      busy: () => this.custody.hasPendingCase || this.wanted.state.level > 0 || !!this.vehicles.current || this.missions.busy() || !!this.jobs.shift || this.sport.active || this.fireCall.active || this.tow.isActive
        || this.technical.active || this.police.isActive || this.inspector.active || this.climbing.active || !!this.droneState || this.photo.cameraMode || this.rest.napping || this.sleeping
        || !!this.skateboard.motion || this.bmx.riding || !!this.sledding.motion || !!this.skiing?.motion || this.ballSports.active || this.ladders.active || !!this.tableTennis?.active,
      atHome: () => !!this.interiors.scene && this.inBedroom,
      enterHome: () => { if (this.flats.property) this.flats.restoreRoom(true); else this.lodging.enterHome(); },
      leaveRoom: () => this.interiors.exit(),
      onStop: (diary, memory) => {
        if (!this.autoState) return;
        this.autoState = { ...this.autoState, ...memory };
        if (diary) this.autoState = markAutoDiaryRead(appendAutoDiary(this.autoState, diary), diary.id);
        this.hud.notify(t('auto.watch.done'), 'info');
        this.save();
      },
    });
    this.waste = new WasteJob(this, this.vehicles, () => this.roads.graph, this.maps, this.missions,
      () => this.transitSys.roadBodies().filter(c => c.kind === 'tram').map(c => ({ kind: c.kind, x: c.x, z: c.z, heading: c.h,
        y: c.y, length: c.length, width: 2.45, speed: c.speed, dwell: c.dwell })),
      rating => this.missions.record('waste', rating), () => this.peds.dress ?? { temp: 15 });
    this.waste.onCompleted = () => this.milestones.onCareerComplete('waste');
    this.missions.registerService(this.waste);
    this.phone.extraApps.push(this.waste);
    this.fireCall = new FireCall(this, this.vehicles, this.fires, this.maps, this.missions, () => this.roads.graph, {
      close: edge => this.roads.traffic.tryCloseEdge(edge),
      reopen: edge => this.roads.traffic.reopenEdge(edge),
      parkedNear: (x, z, r) => this.parking.slotsNear(x, z, r),
    }, this.buildings, drawnStreet);
    this.missions.registerService(this.fireCall);
    this.fireCall.duty = this.duty;
    this.duty.register(this.fireCall);
    this.ambulance.duty = this.duty;
    this.duty.register(this.ambulance);
    this.phone.extraApps.push(this.fireCall);
    this.vehicles.parkingClosed = (x, z) => this.city.eventParking.blocked(x, z);
    this.vehicles.roadClosed = (x, z) => this.roads.traffic.eventClosed(this.city.eventParking.edgeAt(x, z));
    this.ownCar = new OwnCarApp(this, this.vehicles, this.maps, () => {
      if (!this.save() && this.autoSaveOff) this.hud.notify(t('ui.saveFailed'), 'bad');
    });
    this.phone.extraApps.push(this.ownCar, this.lodging);
    this.taxi.duty.own = this.ownCar;
    this.vehicles.taxiNote = () => this.taxi.duty.entryNote;
    this.taxi.duty.save = () => { this.save(); };
    this.phone.extraApps.push(phoneSkills(this.player), phoneCareer(() => this.missions.ratings));
    this.phone.extraApps.push(phoneAlbum());
    this.phone.extraApps.push(floodArchiveApp());
    this.flats = new Flats(this, this.interiors, w => this.setWaypoint(w), f => {
      this.vehicles.reserveSlot(f && slotKey(f.parking.x, f.parking.z));
    }, () => this.save(), () => this.openLook(), () => this.saveManual());
    this.phone.extraApps.push(this.flats);
    // na začátek: Výlet je první aplikace i mezi ostatními s `first` (atlas zvířat, Auto)
    this.phone.extraApps.unshift({
      id: 'trip', icon: '🧭', first: true,
      get label() { return t('phone.app.trip'); },
      open: () => { this.onboarding.openTrip(); return trip.page(); },
      refresh: () => trip.page(),
      act: (a) => {
        if (!trip.act(a)) return undefined;
        if (a === 'trip-nav') { this.togglePhone(false); return undefined; }
        return trip.page();
      },
    });
    // nákup v interiéru (hospoda, kavárna, obchod) = krok výletu
    this.interiors.onBuy = key => {
      if (this.energyActive) {
        this.energy.level = afterPurchase(this.energy.level, key, true);
        this.caffeine = drinkCaffeine(this.caffeine, this.time.abs, key);
      }
      this.drink(key);
      this.treat(key);
    };
    this.interiors.refuse = key => isAlcoholicDrink(key) && refuseDrink(advanceAlcohol(this.alcohol, Date.now())) ? 'condition.refused' : null;
    this.interiors.onDress = () => this.openLook('clothes');
    this.interiors.onExercise = (station, seconds) => {
      const p = this.player;
      if (p.godMode) return;
      if (this.energyActive) this.energy.level = exerciseEnergy(this.energy.level, seconds, fitnessLevel(p.skills.fitness));
      const previous = p.skills;
      p.skills = trainSet(previous, station === 'weights', seconds, false, Date.now());
      for (const skill of ['fitness', 'strength', 'boxing'] as const) {
        const level = fitnessLevel(p.skills[skill]);
        if (level > fitnessLevel(previous[skill]))
          this.hud.notify(t(skill === 'fitness' ? 'skills.levelUp' : `gym.${skill}`, { level }), 'good');
      }
    };
    this.interiors.onSleep = () => {
      if (!this.homeKey) { this.hud.notify(this.lodging.expiredText); return; }
      this.tickEnergy();
      this.sleeping = true;
      this.sleepReadyAt = this.time.abs + (this.energyActive ? caffeineSleepDelaySeconds(this.caffeine, this.time.abs) : 0);
      this.hud.dialog(t('energy.sleep'), t(this.inBedroom ? 'lodging.roomRest' : 'lodging.tentRest'), [{ label: t('energy.wake'), action: () => {} }]);
      if (!this.save() && this.autoSaveOff) this.hud.notify(t('ui.saveFailed'), 'bad');
    };
    this.phone.extraApps.push({ id: 'airport', icon: '✈️', get label() { return t('phone.app.airport'); }, open: () => this.openPhoneDialog((onClose) => this.airport.menu(onClose)) });
    this.phone.extraApps.push({ id: 'tramdriver', icon: '🚋', get label() { return t('phone.app.tramDriver'); }, open: () => this.openPhoneDialog((onClose) => this.tramDriver.openMenu(undefined, onClose)) });

    // --- silnice, navigace, doprava, kurýr (agent D) ---
    this.roads = new RoadSystem(this, {
      people: this.people, places: this.places,
      missions: this.missions, maps: this.maps, vehicles: this.vehicles, transit: this.transitSys, phone: this.phone, weather: () => this.city.weather.type, night: () => this.sky.night,
      maintenanceWeather: () => this.city.weather,
      groundWeather: (m, snow) => applyGroundWeather(m, this.city.weather.groundUniforms, snow),
      // střed a délka celé soupravy (u dvojice krátkých tramvají ne délka soupravy kolem středu prvního vozu, #83)
      trams: () => this.transitSys.roadBodies(),
    });
    this.groundPrints = new GroundPrints(this.renderer, {
      player: () => (!this.bird && this.player.mode === 'foot' && this.player.onGround && !this.player.swimming ? this.player.pos : null),
      skis: () => this.skiing?.skier ?? null,
      lanes: () => this.skiing?.lanes ?? null,
      sled: () => this.sledding.motion,
      driven: () => {
        const v = this.player.mode === 'vehicle' ? this.vehicles.current : null, c = v?.carSpec;
        if (!v || v.spec.water || v.kind === 'plane') return null;
        return { key: v, x: v.pos.x, y: v.pos.y, z: v.pos.z, h: v.heading, axle: c?.axleZ ?? v.spec.wheelbase / 2, track: c?.track ?? (v.kind === 'cargoBike' ? 0.8 : 0), width: c?.wheelWidth ?? 0.05, lit: !!c && this.vehicles.dark() > 0.3 };
      },
      people: () => this.people.slots, dogs: () => this.peds.dogs.threats, cars: () => this.roads.traffic.cars,
      height: (x, z) => this.terrain.heightAt(x, z),
      deck: (x, z) => this.collision.bridges.deckAt(x, z),
      roofed: (x, z, y) => this.city.weather.roofs.covered(x, z, y),
      // dokud se dlaždice města nenačtou, trasy tu ještě nejsou a pole se vyplní až s nimi
      trails: (x, z, r) => (this.world.travelReady(x, z, r) ? this.peds.trailsNear(x, z, r) : null),
      posts: (x, z, r) => [
        ...this.collision.vehicleObstaclesNear(x, z, r, -1e4, 2e4).map((o) => ({ x: o.x, z: o.z, r: o.radius })),
        // strany sloupků a košů; delší a vyšší úsečky jsou zdi
        ...this.collision.segmentsNear(x, z, r).filter((s) => Math.hypot(s.bx - s.ax, s.bz - s.az) < 0.6 && s.top - s.base < 2.5).map((s) => ({ x: (s.ax + s.bx) / 2, z: (s.az + s.bz) / 2, r: Math.hypot(s.bx - s.ax, s.bz - s.az) / 2 })),
      ],
      stalls: () => { const m = this.landmarks.market; return m?.shown() ? m.ultra ?? m.stalls : null; },
      weather: () => { const w = this.city.weather; return { wet: w.wet, snowCover: w.snowCover, snow: w.p.snow, rain: w.p.rain, temp: w.temp }; },
      umbrellas: () => { const v = this.peds.view; return { count: v.umbrellas.count, m: v.umbrellas.instanceMatrix.array, open: v.umbrellaOpen, tips: RIB_TIPS }; },
      facing: () => this.player.heading, size: () => bodySize(this.player.avatar.arch, this.player.avatar.scale),
      air: () => { const w = this.city.weather; return { windX: w.windDir.x * w.windSpeed, windZ: w.windDir.y * w.windSpeed, light: this.airLight(), sunY: this.sky.sunDir.y }; },
      ground: () => ({ painted: this.terrain.detail, litter: this.terrain.litter.x, litterAge: this.terrain.litter.z }),
    }, this.scene);
    this.roads.meshes.tread.stalls = () => { const m = this.landmarks.market; return m?.shown() ? m.ultra ?? m.stalls : null; };
    if (this.heroTrial) {
      const ray = new THREE.Raycaster(), direction = new THREE.Vector3();
      this.rig.cameraVisualFraction = (from, to) => {
        direction.subVectors(from, to);
        const length = direction.length();
        if (length < 0.05) return 1;
        ray.set(to, direction.multiplyScalar(1 / length));
        ray.near = 0.02; ray.far = length;
        const hits = ray.intersectObjects(this.buildings.group.children.filter(child => child.visible && !(child instanceof THREE.InstancedMesh)), true);
        return hits.length ? Math.max(0, (length - hits[0].distance - 0.15) / length) : 1;
      };
    }
    this.city.lamps.waitForPortals(this.roads.settled(), this.roads.ready);
    this.rig.cameraObstacles = (x, z, radius) => {
      const out = this.parking.cameraObstaclesNear(x, z, radius);
      const near = (px: number, pz: number, reach: number) => (px - x) ** 2 + (pz - z) ** 2 <= reach * reach;
      if (this.rig.avoidBuildingClip) for (const site of TOWERS) {
        if (!['hus', 'wenceslas', 'charles4'].includes(site.key) ||
            !near(site.c[0], site.c[1], radius + Math.hypot(site.w, site.d) / 2)) continue;
        const bottom = this.terrain.heightAt(site.c[0], site.c[1]);
        out.push({ x: site.c[0], y: bottom, z: site.c[1], heading: Math.PI / 2 - site.a,
          length: site.w, width: site.d, bottom, top: bottom + (site.key === 'hus' ? 8 : 10) });
      }
      for (const stall of this.landmarks.cameraStalls())
        if (near(stall.x, stall.z, radius + Math.hypot(stall.length, stall.width) / 2)) out.push(stall);
      for (const v of this.vehicles.vehicles) {
        if (v === this.vehicles.current) continue;
        const car = v.carSpec;
        const length = car?.length ?? (v.kind === 'cargoBike' ? 2.6 : v.kind === 'ebike' ? 2 : v.kind === 'escooter' ? 1.3 : v.kind === 'plane' ? 8 : 4);
        const width = car?.width ?? (v.kind === 'plane' ? 7 : v.kind === 'boat' ? 1.8 : v.kind === 'paddle' ? 1.6 : v.kind === 'cargoBike' ? 1 : v.kind === 'ebike' ? 0.9 : 0.65);
        if (!near(v.pos.x, v.pos.z, radius + Math.hypot(length, width) / 2)) continue;
        const bottom = Math.abs(v.pos.y) > 0.05 ? v.pos.y : this.collision.groundAt(v.pos.x, v.pos.z).y;
        const height = car?.height ?? (v.kind === 'plane' ? 2.5 : v.kind === 'boat' ? 1.5 : v.kind === 'paddle' ? 1.2 : 1.7);
        out.push({ x: v.pos.x, y: bottom, z: v.pos.z, heading: v.heading, length, width, bottom, top: bottom + height });
      }
      if (this.roads.traffic.enabled) for (const car of this.roads.traffic.cars) {
        const { spec } = car;
        if (!near(car.x, car.z, radius + Math.hypot(spec.length, spec.width) / 2)) continue;
        out.push({ x: car.x, y: car.y, z: car.z, heading: car.h, length: spec.length, width: spec.width,
          bottom: car.y, top: car.y + spec.height });
      }
      for (const car of this.transitSys.cameraBodiesNear(x, z, radius)) {
        if (car.driver || !near(car.x, car.z, radius + Math.hypot(car.length, 3) / 2)) continue;
        const bottom = this.collision.groundAt(car.x, car.z, car.y).y;
        const height = car.kind === 'tram' || car.kind === 'train' ? 3.7 : 3.2;
        const width = car.kind === 'tram' || car.kind === 'train' ? 2.65 : 2.5;
        out.push({ x: car.x, y: bottom, z: car.z, heading: car.h, length: car.length, width,
          bottom, top: bottom + height });
      }
      return out;
    };
    this.transitSys.policeControl = () => this.roads.traffic.manualControl;
    this.transitSys.terminalJunction = () => this.roads.traffic.terminalJunction();
    this.transitSys.terminalMayProceed = (heading, gap, speed, deceleration) =>
      this.roads.traffic.terminalTransitMayProceed(heading, gap, speed, deceleration);
    this.roads.offences.cameraObserved = (x, z, y) => this.cameras.observes(x, z, y, this.time.abs);
    if (this.gameMode === 'real-life' && !this.heroTrial && !this.activeRules.godMode) {
      this.races = new NightRaces(this, {
        vehicles: this.vehicles, maps: this.maps, people: this.people, traffic: this.roads.traffic,
        graph: () => this.roads.graph, trams: () => this.transitSys.roadBodies(), dress: () => this.peds.dress ?? { temp: 15 },
        surface: () => ({ wet: this.city.weather.wet, snow: this.city.weather.snowCover }),
        law: () => this.raceLaw, banned: () => this.vehicles.licenseBanActive(), limit: () => this.roads.offences.speedLimit,
        busy: () => this.working || this.taxi.active || this.floodScenario.active,
      });
      this.phone.extraApps.push(this.races);
    }
    this.phone.extraApps.push(phoneDriverPoints(this.roads.driverPoints, () => this.roads.finesEnabled(), () => this.time.abs));
    this.vehicles.nearbyActors = () => {
      const actors: SpawnObstacle[] = [
      ...this.roads.traffic.cars.map(c => ({
        x: c.x, z: c.z, y: c.y,
        radius: Math.hypot(c.spec.length / 2, c.spec.width / 2), height: c.spec.height,
      })),
      ...this.transitSys.roadBodies().map(c => ({ x: c.x, z: c.z, radius: c.length / 2 + 1, height: 4 })),
      ];
      const market = this.landmarks.group.getObjectByName('seasonal-market');
      if (this.activeRules.godMode && market?.visible) {
        const bounds = new THREE.Box3().setFromObject(market);
        const size = bounds.getSize(new THREE.Vector3());
        actors.push({
          x: (bounds.min.x + bounds.max.x) / 2, z: (bounds.min.z + bounds.max.z) / 2,
          y: bounds.min.y, radius: Math.hypot(size.x, size.z) / 2, height: size.y,
        });
      }
      return actors;
    };
    this.roads.maintenance.onCompleted = () => this.milestones.onCareerComplete('maintenance');
    this.running = new RunningRoutes(this, this.sport, this.maps, () => this.togglePhone(false));
    this.phone.extraApps.push(this.running.app);
    this.phone.extraApps.push(phoneJobs(this, this.missions, this.roads.courier, this.vehicles, this.maps, this.inspector, this.employment, this.taxi, this.duty, () => this.togglePhone(false)));
    this.tow = new TowJob(this, this.vehicles, this.parking, () => this.roads.graph, this.maps, this.missions);
    this.missions.registerResumable(this.tow);
    this.phone.extraApps.push(this.tow);
    this.skateboard = new Skateboard(this, this.roads.meshes.group, {
      snow: () => this.city.weather.snowCover,
      unpaved: (x, z) => {
        const graph = this.roads.graph, at = graph?.nearest(x, z, null, 6);
        return at ? SURFACES[graph!.d.ways.surf[graph!.d.edges.way[at.edge]]] === 'unpaved' : null;
      },
    });
    this.freestyle = new Freestyle(this, this.skateboard);
    this.bmx = new BMX(this, this.sport, () => {
      const w = this.city.weather;
      return { hour: this.time.hours, rain: w.p.rain, snow: w.p.snow, fog: w.p.fog, wet: w.wet, snowCover: w.snowCover };
    });
    this.player.onSpawn = () => {
      this.sport.cancel(true);
      this.streetChase?.cancel(true);
      this.ballSports.stop(false);
      this.ladders?.cancel();
      this.bmx.stop(true);
      // Přemístění opouští kokpit a znovu ukáže hráčův Avatar; pohled z očí při chůzi zůstává.
      if (!this.rig.firstPersonSeat) return;
      this.rig.firstPerson = false;
      this.rig.firstPersonSeat = false;
      this.player.avatar.firstPerson = false;
      this.player.setVisible(true);
    };
    this.parkour = new ParkourTrails(
      this, this.sport,
      (x, z, label) => this.setWaypoint({ x, z, label, walk: true }),
      (from, to) => this.roads.graph?.routeXZ(from.x, from.z, to.x, to.z, 'foot', 30)?.length ?? null,
      () => this.freestyle.page(),
    );
    this.phone.extraApps.push(this.parkour.app);
    this.waterSports = new WaterSports(this, this.sport, this.phone);
    this.sledding = new Sledding(this, this.city.weather, this.city.lamps, () => this.sky.night > 0.35);
    this.police = new PoliceCheck(this, this.roads.traffic, this.peds, this.maps, this.transitSys, this.missions, this.vehicles, this.people, () => this.roads.graph);
    this.missions.registerService(this.police);
    this.police.service = this.duty;
    this.duty.register(this.police);
    this.phone.extraApps.push({ id: 'police', icon: '🚓', get label() { return t('police.title'); }, open: () => this.openPhoneDialog((onClose) => this.police.menu(onClose)) });
    this.custody = new PoliceCustody(this, this.interiors, this.jobs, this.loadServices,
      () => this.roads.settled(), () => this.roads.graph, () => this.save(), edge => this.roads.traffic.eventClosed(edge), () => this.working);
    this.arrestPatrol = new ArrestPatrolScene(this, () => {
      const wanted = this.wanted.state;
      return this.custody.reportStreetFight({ wantedLevel: wanted.level, role: wanted.incidentRole, offence: wanted.kind, fled: this.arrestPatrol.fled,
        severity: wanted.level >= 4 ? 'serious' : wanted.level >= 2 ? 'ordinary' : 'minor' });
    }, () => this.custody.isDetained, incident => {
      this.wanted.report(evadeIncident(incident), this.time.abs);
      this.hud.notify(t('law.patrol.evaded'), 'bad', 6000);
      this.save();
    }, () => this.custody.isStreetHearing);
    this.peds.law = {
      repeatOffender: () => priorBrawls(this.custody.currentState, Date.now()) > 0,
      cameraSees: (x, z, y) => this.cameras.observes(x, z, y, this.time.abs),
    };
    this.wanted.onCooled = last => { if (this.activeRules.detentionCell && last.filmed && last.incidentRole === 'initiator' && last.kind && last.kind !== 'traffic') this.custody.identifyFromFootage(last.kind); };
    this.cellPastimes = new CellPastimes(this, () => this.custody.cellPlace, () => this.custody.currentState.active?.id ?? null,
      share => this.custody.shorten(share), () => this.cellExercise.active);
    this.phone.extraApps.push(phoneLaw(this.custody));
    this.raceLaw = new RaceLaw({ wanted: this.wanted, now: () => this.time.abs, held: () => this.custody.hasPendingCase,
      cameraSees: (x, z) => this.cameras.observes(x, z, this.terrain.heightAt(x, z) + 1.2, this.time.abs) });
    this.roads.offences.onDuty = v => v === this.police.dutyVehicle || v === this.fireCall.dutyVehicle || v === this.ambulance.dutyVehicle;
    this.cellExercise = new CellExerciseActivity({
      isDetained: () => this.custody.isDetained,
      isInCell: () => this.interiors.current?.type === 'prison' || this.interiors.current?.type === 'police-station' && this.player.pos.x >= 2.82 && this.player.pos.x <= 5.78 && this.player.pos.z >= -4.78 && this.player.pos.z <= -1.43,
      pressed: code => this.input.pressed(code),
      offerInteraction: interaction => this.offerInteraction(interaction),
      setExercise: text => this.hud.setExercise(text, true),
      setControlsLocked: locked => {
        if (locked) { this.player.mode = 'cutscene'; this.player.vel.set(0, 0, 0); }
        else {
          if (this.player.mode === 'cutscene') this.player.mode = 'foot';
          for (const key of ['KeyE', 'Escape', 'Space']) this.input.cancel(key);
        }
      },
      getSkills: () => this.player.skills,
      setSkills: skills => { this.player.skills = skills; },
      godMode: () => this.player.godMode,
      now: () => Date.now(),
    });
    this.roads.applyQuality(this.settings);
    this.technical = new TechnicalHelp(this, this.roads, this.city.weather, this.missions, () => this.fireCall.clearWreck(), this.vehicles);
    this.missions.registerService(this.technical);
    this.phone.extraApps.push(this.technical);
    // Fiktivní cvičení URNA je oddělené od skutečného režimu i ostatních rozpracovaných služeb.
    this.urnaExercise = this.activeRules.urna ? new UrnaExerciseJob(this, this.interiors, {
      closePhone: () => this.togglePhone(false),
      busy: () => this.missions.busy() || !!this.jobs.shift || this.fireCall.active || this.tow.isActive ||
        this.technical.active || this.police.isActive || this.sport.active,
    }) : null;
    if (this.urnaExercise) this.phone.extraApps.push(this.urnaExercise.app);
    // chodci: přechody a vozovky z grafu (dlaždice třídu crossing neznají), auta a MHD pro bezpečnou mezeru
    void this.roads.ready.then((g) => {
      this.running.setGraph(g);
      if (g) { this.furniture.streetNames.setGraph(g); this.cameras.setGraph(g); }
      if (g) this.parking.setGraph(g);
      const crossings = this.roads.traffic.crossings;
      if (!g || !crossings) return;
      this.signs.setGraph(g, crossings, this.roads.traffic.signalNodes);
      this.roads.traffic.pedPosts = (x, z, r) => this.signs.near(x, z, r).filter((s) => s.kind === 'pedSignal');
      this.peds.setRoads({ siren: () => this.roads.traffic.enabled ? this.roads.traffic.sirenCar : null,
        graph: g, crossings, signalTime: () => this.roads.traffic.t, policeControl: () => this.roads.traffic.manualControl,
        cars: () => this.roads.traffic.cars, transit: this.roads.deps.trams,
        tracks: () => this.transitSys.lines.filter((l) => ['tram', 'bus', 'trolleybus'].includes(l.route.mode)).map((l) => ({ pts: l.track.pts, length: l.route.mode === 'tram' ? 31 : l.route.mode === 'bus' ? 12 : 18 })),
      });
    });
    this.settingsChanged.push((st) => this.roads.applyQuality(st));
    const streetRange = (st: Settings): void => { this.furniture.setRange(st.streetRange); this.parking.setRange(st.streetRange); };
    streetRange(this.settings);
    this.settingsChanged.push(streetRange);
    // --- konec bloku silnic ---
    this.rest = new Rest(this, {
      furniture: this.furniture,
      taken: key => this.seated.has(key),
      active: () => this.energyActive,
      energy: () => this.energy.level,
      alcohol: () => this.alcohol,
      busy: () => this.autoWatch.active || this.missions.busy() || !!this.jobs.shift || this.sport.active || this.fireCall.active || this.tow.isActive
        || this.technical.active || this.police.isActive || this.inspector.active || this.climbing.active || this.ballSports.active || this.ladders.active || !!this.tableTennis?.active || !!this.droneState,
      setDetox: () => { this.alcohol = { ...this.alcohol, detox: true }; },
      settle: () => this.tickEnergy(),
      save: () => { this.save(); },
    });

    this.time.onHour.push((h) => this.onHour(h));
    this.time.onDay.push(() => this.updateSeason());
    this.updateSeason();
    this.economy.onChange.push(() => {
      this.hud.setMoney(this.economy.money);
      if (this.touch && this.started) this.saveAfterEvent = true;
    });
    this.hud.onDialogChange = (open) => {
      if (!open && this.sleeping) { this.tickEnergy(); this.sleeping = false; this.sleepReadyAt = 0; this.save(); }
      if (!open) this.rest.wake();
      if (!open && this.autoSummaryDialogId) {
        const id = this.autoSummaryDialogId;
        this.autoSummaryDialogId = null;
        if (this.autoState) { this.autoState = markAutoDiaryRead(this.autoState, id); this.save(); }
      }
      this.syncUi(open);
    };
    this.phone.onToggle = () => {
      // Zavření telefonu akcí (taxi, dron, start směny) nesmí nechat pauzu skrytou pod hrou.
      if (this.pauseAfterPhone && !this.phone.open && !this.phone.isSuspended) {
        this.pauseAfterPhone = false;
        if (this.pauseMenu.open) { this.pauseMenu.hide(); this.clockDelta(); }
      }
      this.syncUi();
      this.syncTouch();
    };
    const signal = this.startAbort.signal;
    this.renderer.domElement.addEventListener('mousedown', (e) => { if (e.button === 0 && this.photo.cameraMode && this.input.locked) this.photo.shoot(); }, { signal });
    this.viewW = window.innerWidth;
    this.viewH = window.innerHeight;
    window.addEventListener('resize', () => this.resize(), { signal });
    const surroundings = streamStatus(() => world.retryAround());
    let streamState: 'slow' | 'empty' | null = null;
    let streamTrouble = false;
    const updateSurroundings = () => {
      surroundings.update(streamState, this.outdoors);
      this.hud.setStreamLoading(this.outdoors && (streamTrouble || streamState !== null));
    };
    world.onStatus = state => { streamState = state; updateSurroundings(); };
    this.interiors.onChange = scene => {
      trail.add(scene ? 'interior' : 'outside');
      if (scene) {
        surroundings.update(streamState, false);
        this.hud.setStreamLoading(false);
      } else updateSurroundings();
    };
    world.onTrouble = failing => {
      streamTrouble = failing;
      surroundings.trouble(failing);
      updateSurroundings();
      if (failing) this.hud.notify(t('ui.tilesFailed'), 'bad', 8000, 'stream-trouble');
      else this.hud.notify(t('ui.tilesBack'), 'good');
    };
    world.onFatal = () => {
      this.worldWorkerCrash = true;
      this.crash('error');
    };
    window.addEventListener('vite:preloadError', () => this.assetFailed('module'), { signal });
    workerAssetFailures.addEventListener('failure', (e) => this.assetFailed((e as CustomEvent<string>).detail), { signal });
    // textury nahrané po částech by po obnovení kontextu chyběly, proto obnovit celou stránku
    this.renderer.domElement.addEventListener('webglcontextlost', (event) => {
      if (this.crashed && !this.gpuLoss) return;
      resetArrayUploads();
      this.noteGpuLoss(event);
      this.crash('gpu');
    }, { signal });
    window.addEventListener('beforeunload', (e) => {
      if (this.crashed || this.atTitle) return;
      this.save();
      // za letu by zavření nebo obnovení karty znamenalo ztracený let
      const v = this.vehicles.current;
      if (v?.kind === 'plane' && v.airborne) e.preventDefault();
    }, { signal });
    // mobilní prohlížeče beforeunload nevolají: uložit i při odchodu ze stránky a skrytí karty
    window.addEventListener('pagehide', () => { this.startGuard?.away(true); this.saveOnHide(); }, { signal });
    // návrat z mezipaměti prohlížeče (tlačítko Zpět): stránka běží dál a hlídá se zase
    window.addEventListener('pageshow', (e) => {
      if (!e.persisted) return;
      this.startGuard?.away(document.hidden || this.atTitle);
      if (!document.hidden) this.autoQuality.wake();
    }, { signal });

    this.telemetry = {
      frames: new FrameWindow(5000),
      snapshot: () => this.telemetrySnapshot(),
      reset: () => this.telemetry.frames.reset(),
    };
    this.settingsMenu = new SettingsMenu(() => this.settings, (s) => this.setSettings(s), this.defaultQuality, {
      visible: () => this.started && modeRules[this.gameMode].autoLife,
      enabled: () => this.autoState?.enabled === true,
      setEnabled: enabled => this.setAutoModeEnabled(enabled),
    }, recommended, mobile);
    this.photoMode = new PhotoMode(this);
    this.god = new GodMode(this);
    if (this.gameMode === 'ride') this.rideMode = new RideMode(this);
    this.peds.setSoftObstacles(this.god.characters.obstacles);
    this.roads.traffic.setSoftObstacles(this.god.characters.obstacles);
    this.settingsMenu.benchmark = () => { void this.runFlight(); };
    this.settingsMenu.godMode = this.activeRules.godMode;
    this.settingsMenu.switchMode = () => {
      if (this.atTitle) this.confirmTitleModeChange?.(() => this.god.switchSession(false));
      else this.god.switchSession(this.started);
    };
    this.pauseMenu = new PauseMenu({
      title: () => this.returnToTitle(),
      canPhoto: () => this.outdoors && !this.fading && !this.input.uiOpen && !this.photo.cameraMode && !this.god.camera && !this.spectatorReturn,
      photo: () => {
        this.input.unlock();
        this.pauseMenu.setVisible(false);
        this.photoMode.open(() => {
          this.pauseMenu.setVisible(true);
          this.clockDelta();
          document.querySelector<HTMLElement>('#pause [data-act="photo"]')?.focus();
        });
        this.clockDelta();
      },
      resume: () => {
        this.resumePaused();
        if (!this.spectatorReturn && !this.touch && !this.input.uiOpen) this.input.lock();
      },
      settings: () => this.openSettings(),
      perf: () => { this.setPaused(false); this.fps.toggle(true); },
      look: () => this.openLook(),
      save: () => this.saveManual(false),
      help: () => {
        if (this.god.camera) {
          this.resumePaused();
          this.god.camera.showHelp();
          return;
        }
        this.pauseAfterPhone = true;
        this.togglePhone(true);
        if (!this.phone.open) { this.pauseAfterPhone = false; return; }
        this.pauseMenu.setVisible(false);
        document.querySelector<HTMLElement>('#phone [data-a="help"]')?.click();
      },
      report: () => this.openReport(),
      onboarding: this.onboarding,
      autoVisible: () => !this.heroTrial && this.started && modeRules[this.gameMode].autoLife,
      autoEnabled: () => this.autoState?.enabled === true,
      toggleAuto: () => this.setAutoModeEnabled(this.autoState?.enabled !== true),
      watching: () => this.autoWatch.active,
      watch: () => this.toggleAutoWatch(),
      map: () => {
        this.pauseAfterMap = true;
        this.toggleMap(true);
        if (!this.maps.bigOpen) { this.pauseAfterMap = false; return; }
        this.pauseMenu.setVisible(false);
      },
      info: () => ({ time: this.time.format(), mode: modeEntry(sessionModeId(this.gameMode, godSession, this.heroTrial, !!this.floodScenario?.active)).title.labelKey, savedAt: lastSavedAt() }),
    }, this.heroTrial);
    keepAudio(this.audio, () => this.started && !this.crashed && !this.atTitle, signal);
    // skrytá karta: snímky stojí (requestAnimationFrame), siréna by zněla dál
    document.addEventListener('visibilitychange', () => {
      this.startGuard?.away(document.hidden || this.atTitle);
      trail.rest();
      trail.add(document.hidden ? 'hidden' : 'visible');
      if (document.hidden) {
        this.audio.stopSirens();
        this.audio.stopIncidentSounds();
        this.saveOnHide();
      } else this.autoQuality.wake();
      if (!document.hidden && this.touch && this.started) {
        clearMobileReturn();
        if (this.resumeAfterLoss) {
          this.resumeAfterLoss = false;
          // Do návratu mohla stejný postup přepsat jiná karta.
          if (markMobileReturn(checkSlot(), sessionMode(location.search), true)) location.reload();
        }
      }
    }, { signal });
    this.input.onLockLost = () => { if (this.started && !this.director && !this.paused && !this.photo.cameraMode && !this.cellExercise.active && !(this.custody.isDetained && this.outdoors)) this.setPaused(true); };
    if (isTouchDevice()) this.touch = new TouchControls(this.input);
    const sb = document.getElementById('settings-btn');
    if (sb) { sb.classList.remove('hidden'); sb.onclick = () => this.openSettings(); }
    this.lookMenu = new LookMenu(() => this.player.look, (l) => {
      const before = this.player.look;
      this.player.setLook(l);
      if (changedClothes(before, this.player.look) && this.wanted.disguise(this.time.abs)) this.hud.notify(t('law.disguise'), 'good');
    }, () => ({
      tram: careerRank(this.missions.ratings.tram), ambulance: careerRank(this.missions.ratings.ambulance),
      police: careerRank(this.missions.ratings.police),
    }), { get: () => this.settings.outfits, set: (outfits) => { this.settings = { ...this.settings, outfits }; this.storeSettings(); } }, () => this.player.worn, () => this.settingsStored);
    const lb = document.getElementById('look-btn');
    if (lb) { lb.classList.remove('hidden'); lb.onclick = () => this.openLook(); }
    this.applySettings();
    onLanguageChange.push(language => {
      if (language !== this.settings.language) {
        this.settings = { ...this.settings, language };
        this.storeSettings();
      }
      this.onLanguage();
    });

    this.debug.style.cssText = 'position:fixed;top:70px;left:16px;font:12px monospace;color:#9f9;background:rgba(0,0,0,.6);padding:6px 8px;border-radius:6px;display:none;white-space:pre;pointer-events:none;z-index:5';
    document.body.appendChild(this.debug);
  }

  private readonly spotMatrix = new THREE.Matrix4();
  private furnitureShade: FurnitureShade | null = null;
  /** měkká skvrna pod nohama hráče, lidí, psů a ptáků na zemi a stín hráče až od podrážek */
  private shadeFeet(): void {
    const { avatar, viewPos: at } = this.player, { wet, p } = this.city.weather;
    contactShade.beginFeet(!ultraPeople(), ...feetCast(this.sky.lightDir, p.cloud, this.sky.night));
    if (avatar.root.visible && this.player.mode === 'foot' && !this.player.swimming) { groundFigure(avatar.root); contactShade.addFeet(at.x, at.y, at.z, 0.52, 1); }
    // za povodně jsou lidé i zvířata skrytí a jejich polohy staré; bez lidí v okolí ptáci na zemi zůstávají
    if (this.people.mesh.visible) shadeFeet(contactShade, this.people.slots);
    if (!this.floodScenario.active) {
      const { pigeons } = this.city, cam = this.camera.position;
      shadeDogs(contactShade, this.peds.dogs.spots, cam);
      shadeBirds(contactShade, pigeons.mesh, pigeons.flight, pigeons.footprint, this.spotMatrix, cam);
    }
    // mobiliář poslední: tabulka skvrn má omezenou velikost a přednost mají lidé a zvířata
    if (!this.floodScenario.active) (this.furnitureShade ??= new FurnitureShade(this.furniture, this.city.lamps)).add(contactShade, this.camera.position);
    contactShade.endFeet(0.72 - 0.06 * this.sky.night - 0.1 * wet);
  }

  private updateMunicipalWear(): void {
    syncMunicipalWear(this.player.avatar, this.waste.active || this.tow.isActive || this.roads.maintenance.active);
  }

  /** světla vozidel v okolí kamery: auta provozu, hráčovo vozidlo, tramvaje, autobusy a vlaky */
  private updateBeams(dt: number): void {
    const B = this.beams, cam = this.camera.position, dark = this.vehicles.dark();
    cabinLight.value = THREE.MathUtils.smoothstep(dark, 0.15, 0.5);
    B.begin(dark, this.city.weather.wet);
    let own: HeadSource | null = null;
    if (B.lit) {
      const near = (x: number, z: number) => Math.hypot(x - cam.x, z - cam.z) < BEAM_DIST;
      // sklon terénu před vozem; na mostě a v zářezu by terén neodpovídal vozovce, tam rovně
      const slope = (x: number, y: number, z: number, h: number): number => {
        if (Math.abs(this.terrain.heightAt(x, z) - y) > 0.8) return 0;
        return (this.terrain.heightAt(x + Math.sin(h) * 12, z + Math.cos(h) * 12) - this.terrain.heightAt(x, z)) / 12;
      };
      const shells = ultraCars(), lamps = (s: CarSpec) => shells?.has(s.body) ? SHELL_LAMPS[s.body] : undefined, v = this.vehicles.current;
      const real = ultraMode.active && !!v?.carSpec && this.outdoors, smoothCone = this.settings.quality === 'medium';
      if (v?.carSpec) {
        const at = { ...beamOf(v.carSpec, v.externalModel || v.maintenance ? undefined : lamps(v.carSpec)), x: v.pos.x, y: v.pos.y + v.tilt.dy, z: v.pos.z, h: v.heading, slope: slope(v.pos.x, v.pos.y, v.pos.z, v.heading), rise: -Math.sin(v.tilt.pitch) };
        if (real) own = at;
        B.add({ ...at, noCone: real, smoothCone, brake: v.braking, blink: v.blink, reverse: v.speed < -0.05 });
      }
      for (const c of this.roads.traffic.cars) if (near(c.x, c.z)) B.add({ ...beamOf(c.spec, lamps(c.spec)), smoothCone, x: c.x, y: c.y + (c.lift ?? 0), z: c.z, h: c.h, slope: slope(c.x, c.y, c.z, c.h), rise: c.tilt ? -Math.sin(c.tilt.pitch) : 0, brake: c.brake > 0, blink: litIndicator(c.blink, this.roads.traffic.t, c.id) });
      for (const r of this.races?.lit ?? []) if (r.carSpec && near(r.pos.x, r.pos.z)) B.add({ ...beamOf(r.carSpec, lamps(r.carSpec)), smoothCone, x: r.pos.x, y: r.pos.y + r.tilt.dy, z: r.pos.z, h: r.heading, slope: slope(r.pos.x, r.pos.y, r.pos.z, r.heading), rise: -Math.sin(r.tilt.pitch), brake: r.braking });
      for (const c of this.transitSys.cars) {
        if (c.kind === 'ferry' || !c.mesh.visible || !near(c.mesh.position.x, c.mesh.position.z)) continue;
        this.transitSys.beams(c, slope, (b) => { b.smoothCone = smoothCone && b.wide; B.add(b); });
      }
    }
    // tramvaj, kterou řídí hráč
    const front = ultraMode.active && this.outdoors ? (this.transitSys.ghost?.mesh.userData.ultraCabin as UltraCabin | undefined)?.front : null;
    if (B.lit && !own && front) own = railHead(front.matrix, front.half);
    this.headlights.update(own, front && !this.vehicles.current ? B.strength * RAIL_HEAD : B.strength, !!this.vehicles.current?.highBeam, dt, (ax, az, bx, bz, y) => this.collision.rayDistance(ax, az, bx, bz, y));
    B.end();
  }

  // ---------- streaming světa ----------
  private readonly pendingIprTops = new Map<LoadedTile, Float32Array>();
  /** napojí vykreslovací a kolizní vrstvy na dlaždice (musí být první posluchač) */
  private bindWorld(): void {
    const w = this.world;
    /** zem pod dlaždicí se domaluje, když ji detailní textura zabírá */
    const repaint = (t: { rect: { minX: number; minZ: number; maxX: number; maxZ: number } }) => {
      const r = this.detailRect();
      if (r && t.rect.maxX > r.minX && t.rect.minX < r.maxX && t.rect.maxZ > r.minZ && t.rect.minZ < r.maxZ) this.detail.dirty = true;
    };
    w.onRequiredTileLoaded((t) => {
      this.buildings.addTile(t.key, t.tx, t.tz, t.infos, t.render?.geo ?? null, t.data.pois, t.shops);
      this.collision.addTile(t.key, t.infos, t.data.roads, t.roofFaces, t.roofIndex, t.awaitsIprTops);
      this.collision.syncWiehl(t.key, t.render?.geo);
      this.collision.setRaisedRoads(t.key, raisedOf(t.render?.roads), t.rect);
      this.collision.setFooting(t.key, footingOf(t.render?.roads));
      this.collision.setBanks(t.key, banksOf(t.render?.roads));
      // lampy sousedních dlaždic mohly stát dřív, než tu byl chodník
      this.city?.lamps.reseatIn(t.rect);
    });
    w.onTileLoaded.push((t) => {
      const tr = t.render?.trees;
      if (tr && dropTreesThroughDecks(tr, (x, z) => this.collision.bridges.deckAt(x, z), (x, z, h) => !!this.transitSys?.blocksFunicular(x, z, h))) {
        const g = createTreeTile(tr);
        g.name = 'trees:' + t.key;
        // hustota stromů z nastavení (viz applySettings)
        setTreeDensity(g, this.graphics.treeDensity);
        this.trees.add(g);
        this.treeTiles.set(t.key, g);
      }
      repaint(t);
    });
    w.onTileExtras.push(repaint);
    w.onTileIprTops = (tile, tops) => this.pendingIprTops.set(tile, tops);
    w.onTileRoads.push((t, roads) => {
      this.collision.setRaisedRoads(t.key, raisedOf(roads), t.rect);
      this.collision.setFooting(t.key, footingOf(roads));
      this.collision.setBanks(t.key, banksOf(roads));
      this.city?.lamps.reseatIn(t.rect);
    });
    w.onTileUnloaded.push((t) => {
      this.pendingIprTops.delete(t);
      this.buildings.removeTile(t.key);
      this.collision.removeTile(t.key);
      this.collision.setBanks(t.key);
      // chodník dlaždice zmizel i pod lampami sousedů těsně za hranou
      this.city?.lamps.reseatIn(t.rect);
      const g = this.treeTiles.get(t.key);
      if (g) { this.trees.remove(g); disposeTreeTile(g); this.treeTiles.delete(t.key); }
    });
    w.onLodInit.push((n, _v, _i, levels) => this.buildings.initLod(n, levels));
    w.onLodTile.push((tx, tz, geo, far, reserveIpr) => this.buildings.addLodTile(tx, tz, geo, far, reserveIpr));
    w.onIprUpgrade = (key, near, lod, mate) => {
      if (!this.buildings.upgradeIpr(key, near, lod, mate)) return;
      this.collision.syncWiehl(key, near);
      if (mate) this.collision.syncWiehl(`${mate.tx},${mate.tz}`, mate.near);
      this.cullTimer = 0;
    };
    w.onFarWoods.push((woods) => this.farTrees.set(woods));
    w.onTileLoaded.push(() => this.farTrees.stale());
    w.onOverview.push((tex, rect) => { this.terrain.setOverview(tex, rect); if (this.maps?.bigOpen) this.maps.drawBig(); });
    w.onOverviewPatch = (patch) => this.terrain.patchOverview(patch);
  }

  private seasonDay = -1;
  /** zeleň podle data hry (olistění, květ, barva trávy a lesa, spadané listí) */
  private updateSeason(): void {
    const day = dayOfYear(this.time.date);
    if (day === this.seasonDay) return;
    this.seasonDay = day;
    this.landmarks.setChristmas?.(this.time.christmasSeason);
    setTreeSeason(day);
    this.terrain.setSeason(groundSeason(day));
    this.treeRings.refresh();
  }

  private detailRect() {
    const d = this.detail, H = Game.DETAIL_SIZE / 2;
    return Number.isNaN(d.cx) ? null : { minX: d.cx - H, minZ: d.cz - H, maxX: d.cx + H, maxZ: d.cz + H };
  }

  /** překreslí detailní texturu země, když se hráč vzdálí od jejího středu nebo přibudou dlaždice */
  private updateDetail(x: number, z: number, force = false): Promise<void> | null {
    const d = this.detail;
    const far = Number.isNaN(d.cx) || Math.max(Math.abs(x - d.cx), Math.abs(z - d.cz)) > Game.DETAIL_SIZE / 4;
    // dluh se zapíše i během malování a nahrávání, hráč mezitím může vystoupat
    // mimo město (letiště) detail není, dluh tam nevzniká
    const city = force || this.airport.inCity(x, z);
    d.owed = city && detailOwed({ owed: d.owed, far, height: this.camera.position.y, moved: Math.hypot(x - d.x, z - d.z) });
    d.x = x; d.z = z;
    if (!city || d.busy || this.terrain.uploading) return null;
    const now = performance.now();
    const S = 64, H = Game.DETAIL_SIZE / 2;
    if (!force && !detailDue({ height: this.camera.position.y, far, owed: d.owed, dirty: d.dirty, sinceLast: now - d.last, loaded: () => this.world.isAreaLoaded(x, z, H * Math.SQRT2 + S) })) return null;
    const cx = Math.round(x / S) * S, cz = Math.round(z / S) * S;
    d.busy = true;
    d.dirty = d.owed = false;
    d.last = now;
    d.cx = cx; d.cz = cz;
    return this.world.paintDetail({ minX: cx - H, minZ: cz - H, maxX: cx + H, maxZ: cz + H }, Game.DETAIL_PX).then(({ tex, rect }) => {
      if (!tex) { d.busy = false; d.dirty = true; return; }
      return new Promise<void>((res) => this.terrain.setDetail(tex, rect, () => { d.busy = false; res(); }));
    });
  }

  private statueFigures: Promise<CharlesFigures | null> | null = null;
  /** data už mají památky; po chybě se zkouší znovu nejdřív v `statueRetryAt` */
  private statuesGiven = false;
  private statueFails = 0;
  private statueRetryAt = 0;
  /**
   * Sochy Karlova mostu pro běžné kvality; bez souboru zůstanou obecné postavy. Stahují se až u mostu.
   * `all` = vyměnit všechny hned (před startem a při přesunu), jinak jen nepozorovaně. Po startu už jen přesun (`travel`):
   * před startem přetažené stahování nesmí měnit sochy před očima.
   */
  private async loadStatues(all: boolean, travel = false): Promise<void> {
    const load = this.statueFigures ??= loadCharlesFigures(`${import.meta.env.BASE_URL}models/sochy-most.bin`).then(readCharlesFigures);
    const figures = await load;
    if (figures) {
      this.statuesGiven = true;
      this.landmarks.carveStatues(figures, all && (travel || !this.started));
      // po startu drží data jen památky, a to do výměny
      if (this.started) this.statueFigures = null;
    } else if (this.statueFigures === load) {
      this.statueFigures = null;
      this.statueRetryAt = performance.now() + retryDelay(++this.statueFails);
    }
  }

  /** volá se každý snímek venku: přiblížení k mostu pěšky, vozem, letadlem i dronem */
  private nearStatues(x: number, z: number): void {
    if (this.statuesGiven || this.statueFigures || performance.now() < this.statueRetryAt) return;
    if (statuesWithin(this.landmarks.charlesStatues, x, z, STATUES_LOAD_DIST)) void this.loadStatues(false);
  }

  /** načte dlaždice kolem bodu a detailní texturu země (před startem hry) */
  async preload(x: number, z: number, onProgress: (p: number, msg: () => string) => void, panorama = false): Promise<void> {
    const t0 = performance.now();
    // u mostu se sochy stahují souběžně s dlaždicemi, aby se neměnily před očima; jinde až po načtení
    const statuesNear = statuesWithin(this.landmarks.charlesStatues, x, z, 400);
    const statues = statuesNear ? this.loadStatues(true) : null;
    for (;;) {
      this.world.update(x, z, 30);
      const { missing, total } = this.world.missingAround(x, z);
      onProgress(0.75 * (total ? 1 - missing / total : 1), () => t('ui.load.tiles', { done: total - missing, total }));
      if ((!missing && !this.world.pendingApply) || performance.now() - t0 > 60000) break;
      await new Promise((r) => setTimeout(r, 16));
    }
    // před zobrazením nového místa musí stát všechny, i ty z front dlaždic načtených za hry
    this.landmarks.placePending(this.world, true);
    this.loadStats.tilesMs = performance.now() - t0;
    // lampy načtených dlaždic naráz (ve hře po krocích v rozpočtu snímku)
    this.city.lamps.pump(Infinity);
    this.fires.fromQuery(location.search);
    this.buildings.updateLod(new THREE.Vector3(x, 2, z));
    onProgress(0.75, () => t('ui.load.paint'));
    if (this.airport.inCity(x, z)) void this.updateDetail(x, z, true);
    // před startem nahrát texturu po dílech (smyčka ještě neběží)
    // Skončit dřív než 15s pojistka požadavku workeru; pozdní odpověď se může použít za hry.
    const deadline = performance.now() + 12000;
    while ((this.terrain.uploading || this.detail.busy) && performance.now() < deadline) {
      this.terrain.pumpUploads(this.renderer, TITLE_UPLOAD_BYTES);
      await new Promise((r) => setTimeout(r, 16));
    }
    if (this.terrain.uploading || this.detail.busy) console.warn('Čas pro načtení detailu okolí vypršel; hra pokračuje.');
    this.loadStats.detailMs = performance.now() - t0 - this.loadStats.tilesMs;
    // čte se jen při načtení: změna za běhu se projeví po obnovení stránky
    const farPx = this.airport.region.texturePx;
    // programy pro objekty, které se ukážou až později (vozidla, letadlo, světla, zástavba okolí)
    // Vzdálené bloky může worker stavět souběžně s přípravou programů.
    if (panorama) this.world.loadFar(farPx);
    onProgress(0.9, () => t('ui.load.warmup'));
    await this.view.ready;
    const tw = performance.now();
    const variants = [...lodWarmupMaterials(this.buildings), this.vineyards.warmupMaterial()];
    await warmupPrograms(this.renderer, this.scene, this.camera, [...this.airport.warmupMaterials, ...variants, this.buildings.shadowWarmup()]).catch(() => {});
    // Druhá (denní nebo noční) varianta domů, země, silnic a vinic.
    const variant = isNightVariant();
    setNightVariant(!variant);
    const other = warmupPrograms(this.renderer, this.scene, this.camera, variants).catch(() => {});
    setNightVariant(variant);
    await other;
    // až po obecné přípravě: ta by u týchž materiálů přepsala program, na jehož dokončení efekt čeká
    this.attractions.newYear.prepareShow();
    this.loadStats.warmupMs = performance.now() - tw;
    // textury a shadery podrobných postav; co se nestihne, doběhne na úvodní obrazovce
    const tp = performance.now();
    await this.readyPeople(500);
    this.loadStats.peopleMs = performance.now() - tp;
    // Připravit programy běžných interiérů dřív, než hráč otevře první dveře.
    onProgress(0.97, () => t('ui.load.interiors'));
    const ti = performance.now();
    await this.interiors.prewarm(this.camera).catch(() => {});
    this.loadStats.interiorWarmupMs = performance.now() - ti;
    // u mostu nezačínat se zjednodušenými sochami; na pomalé síti déle než 2 s nečekat
    if (statues) await Promise.race([statues, new Promise((r) => setTimeout(r, 2000))]);
    if (panorama) {
      onProgress(0.99, () => t('ui.load.panorama'));
      await prepareTitleBlocks(this.world, performance.now() - t0);
    } else this.world.loadFar(farPx);
    // Fyzika se stahuje až po všem ostatním a tlačítko „Hrát“ na ni nečeká: obvykle doběhne na úvodní obrazovce.
    // Přímý vstup do hry ji nemá, tam počká nejvýš půl vteřiny.
    const tf = performance.now(), physics = this.physics.warmUp(x, z);
    if (!panorama) await Promise.race([physics, new Promise((r) => setTimeout(r, 500))]);
    this.loadStats.physicsMs = performance.now() - tf;
    this.loadStats.preloadMs = performance.now() - t0;
    this.landmarks.batches.trim();
    this.bridges.reserveCoarse();
    this.bridges.landmarkBatch.trim();
    // vzdálené bloky skládat už na úvodní obrazovce (ve hře by stály čas snímků po startu)
    const idleLod = () => {
      if (this.started) return;
      this.world.pumpLod(12);
      if (!this.world.lodDone) setTimeout(idleLod, 16);
    };
    idleLod();
  }
  /**
   * Simulovaný čas (s): součet kroků snímku mimo pauzu. Krok je nejvýš 0,05 s, takže při nízkém FPS (softwarové
   * WebGL v CI) běží simulace pomaleji než skutečný čas; testy proto čekají na `waitSim`, ne na hodiny.
   */
  simTime = 0;
  private simWaits: { until: number; done: () => void }[] = [];
  /** počká `s` sekund simulovaného času (testy a ladění; v pauze stojí) */
  waitSim(s: number): Promise<void> {
    return new Promise((done) => { this.simWaits.push({ until: this.simTime + s, done }); });
  }
  private resolveSimWaits(): void {
    const due = this.simWaits.filter((w) => w.until <= this.simTime);
    if (!due.length) return;
    this.simWaits = this.simWaits.filter((w) => w.until > this.simTime);
    for (const w of due) w.done();
  }
  /** časy načítání (ms): preload celkem, z toho dlaždice a detailní textura země; boot = od startu stránky */
  readonly loadStats = { preloadMs: 0, tilesMs: 0, detailMs: 0, bootMs: 0, warmupMs: 0, peopleMs: 0, interiorWarmupMs: 0, physicsMs: 0 };

  private readonly calmMotion = matchMedia('(prefers-reduced-motion: reduce)');
  private alcohol = readAlcohol();
  private energy = readEnergy();
  private caffeine = readCaffeine();
  private floodProgressSnapshot: { alcohol: ReturnType<typeof readAlcohol>; energy: ReturnType<typeof readEnergy>; skills: Player['skills'] } | null = null;
  private get energyActive() { return energyDrainEnabled(this.gameMode, this.player.godMode); }
  private get visibleEnergy() { return this.energyActive ? usableEnergy(this.energy.level, this.alcohol) : 100; }
  /** občerstvení je krok Výletu po Praze, alkohol ne */
  private treat(key: string): void { if (!isAlcoholicDrink(key) && !this.activeRules.godMode) this.trip.complete('treat'); }

  /** díl porce z ruky: tytéž účinky jako nákup v interiéru, jen postupně */
  private tasteSnack(key: string, share: number): void {
    if (this.energyActive) this.energy.level = Math.min(100, this.energy.level + afterPurchase(0, key, true) * share);
    if (this.energyActive) this.caffeine = drinkCaffeine(this.caffeine, this.time.abs, key, share);
    this.drink(key, share);
    if (key === 'item.trdelnik' || key === 'item.sausage') this.player.stamina = Math.min(1, this.player.stamina + share);
  }

  /** napije se; s prvním alkoholem hned oznámí, že až do vystřízlivění nesmí řídit (`Vehicles.tooDrunk`) */
  private drink(key: string, share = 1): void {
    if (!isAlcoholicDrink(key)) return;
    const sober = !this.vehicles.tooDrunk();
    this.setAlcohol(drinkAlcohol(this.alcohol, key, this.player.look.body, Date.now(), share));
    if (sober) this.hud.notify(t('alcohol.noDriving'), 'info', 7000);
  }

  private setAlcohol(s: Alcohol): void {
    this.alcohol = s;
    this.player.drunk = s.level;
    this.player.drinkPending = s.doses.length > 0;
  }
  private get inBedroom() { return this.interiors.current?.type === 'flat' || this.lodging.inRoom; }
  private get homeKey() {
    // Mimo byt rozhoduje pobyt, včetně stanu pod širým nebem a apartmánu na kód.
    return this.interiors.current?.type === 'flat' ? !!this.flats.property : this.lodging.hasKey;
  }
  private get hungover() { return hangover(this.alcohol) > .1; }
  private sleeping = false;
  private expiredRoom: THREE.Scene | null = null;
  private sleepReadyAt = 0;
  private lowNoted = false;

  private readonly driveLog = new DriveLog();
  private gain(gains: readonly Gain[]): void { for (const [skill, points] of gains) this.player.practise(skill, points); }

  /** Kilometry a letové minuty jdou do dovedností jen z vozidla, které hráč sám řídí. */
  private logDriving(dt: number): void {
    const v = this.vehicles.current;
    const kind = v?.kind === 'plane' ? 'plane' : v?.carSpec ? 'road' : null;
    const gained = this.driveLog.step(v && kind ? { id: v, kind, x: v.pos.x, z: v.pos.z, airborne: v.airborne } : null, dt);
    if (gained) this.player.practise(...gained);
  }

  private beginFloodProgress(): void {
    this.floodProgressSnapshot = {
      alcohol: { ...this.alcohol },
      energy: { ...this.energy },
      skills: { ...this.player.skills },
    };
  }

  /** Historical sessions are observational: movement, swimming and time scrubbing do not train or drain the regular save. */
  private restoreFloodProgress(): void {
    const saved = this.floodProgressSnapshot;
    if (!saved) return;
    const now = Date.now();
    this.setAlcohol({ ...saved.alcohol, at: now });
    this.energy = { ...saved.energy, at: now };
    this.player.skills = { ...saved.skills };
    this.lowNoted = tired(this.energy.level);
    this.hud.setEnergy(this.visibleEnergy);
    this.floodProgressSnapshot = null;
  }

  private tickEnergy(now = Date.now()): void {
    const p = this.player;
    const energyActive = this.energyActive;
    const sleepingNow = this.sleeping && this.time.abs >= this.sleepReadyAt;
    const effort = !energyActive ? 'off' : sleepingNow ? 'sleep' : this.rest.napping ? 'nap'
      : this.paused || document.hidden || now - this.energy.at > 5000 ? 'awake'
      : movementEffort(p.mode === 'foot', p.swimming, p.speed,
          isBicycle(this.vehicles.current?.kind) && this.input.isDown('KeyW'));
    const drunk = p.drunk, hungover = this.hungover;
    this.setAlcohol(advanceAlcohol(this.alcohol, now));
    this.caffeine = compactCaffeine(this.caffeine, this.time.abs);
    if (drunk < .3 && p.drunk >= .3) this.hud.notify(t('alcohol.warning'));
    if (energyActive && !hungover && this.hungover) this.hud.notify(t('condition.hangover'), 'info', 7000);
    p.skills = restedFitness(p.skills, now);
    // při sledování účtuje energii samostatný život podle svých činností
    if (this.autoWatch.active) this.energy = { level: this.autoWatch.energy, at: now, rest: 'awake' };
    else if (energyActive) this.energy = fitnessEnergy(this.energy, now, effort, p.skills.fitness);
    const low = energyActive && tired(this.energy.level);
    if (low && !this.lowNoted) this.hud.notify(t('energy.low'));
    this.lowNoted = low;
  }

  /** Bez simulace ještě nejsou jednotlivé drobné objekty roztříděné podle dohledu.
   * Do úvodního panoramatu pustíme jen vrstvy s vykreslením z výšky. */
  titleLayers(): () => void {
    const layers = new Set<THREE.Object3D>([this.sky.dome, this.sky.sun, this.sky.sun.target,
      this.sky.hemi, this.terrain.mesh, this.water.mesh, this.landmarks.group,
      this.buildings.lodGroup, this.bridges.group, this.embankments.group, this.trees, this.roads.meshes.group,
      this.city.weather.group, this.city.skyBirds.mesh, this.city.geese.mesh,
      this.transitSys.group, this.roads.traffic.group]);
    this.view.setTitleLayers(true);
    const cascade = new Set<THREE.Object3D>(this.view.cascadeLights);
    const hidden = this.scene.children.filter(node => node.visible && !layers.has(node) && !cascade.has(node));
    hidden.forEach(node => { node.visible = false; });
    this.terrain.cutAtQuays(false);
    let restored = false;
    return () => {
      if (restored) return;
      restored = true;
      hidden.forEach(node => { node.visible = true; });
      this.terrain.cutAtQuays(true);
      this.view.setTitleLayers(false);
    };
  }

  /** Úvodní přehled používá existující vzdálené bloky, ne detail ulic. */
  titleLod(): void {
    // Přehled přijde až po načtení detailu. V nabídce neběží frame(), který jinak
    // nahrává textury země. Díly jsou stejné jako ve snímku hry, ať první úloha úvodu nenahraje desítky MB naráz.
    this.terrain.pumpUploads(this.renderer, TITLE_UPLOAD_BYTES);
    const p = this.camera.position;
    this.terrain.follow(p);
    this.terrain.setViewHeight(p.y);
    this.buildings.lodScale = 0.55;
    this.buildings.updateLod(p, 3000, 0);
    this.landmarks.updateLod(p, 0.65);
    this.bridges.updateVisibility(p, 0.65);
    this.embankments.updateLod(p);
    this.roads.updateCull(p);
    this.transitSys.updateStatics(p);
    distanceCull(this.trees, p, 600);
  }

  private titleStreamState: {
    loadRadius: number; unloadRadius: number; lastUpdate: number; onStatus: WorldStream['onStatus'];
  } | null = null;

  /** Připraví kolem panoramatu skutečné dlaždice silnic; už načtené místo hry zůstane do startu zachováno. */
  beginTitleStream(): void {
    if (this.titleStreamState) return;
    const world = this.world, loadRadius = Math.min(world.loadRadius, TITLE_TILE_RADIUS);
    let loadedExtent = 0;
    for (const tile of world.tiles.values()) {
      const { minX, minZ, maxX, maxZ } = tile.rect;
      loadedExtent = Math.max(loadedExtent,
        Math.hypot(minX - TITLE_FOCUS.x, minZ - TITLE_FOCUS.z),
        Math.hypot(minX - TITLE_FOCUS.x, maxZ - TITLE_FOCUS.z),
        Math.hypot(maxX - TITLE_FOCUS.x, minZ - TITLE_FOCUS.z),
        Math.hypot(maxX - TITLE_FOCUS.x, maxZ - TITLE_FOCUS.z));
    }
    const state = { loadRadius: world.loadRadius, unloadRadius: world.unloadRadius, lastUpdate: -Infinity, onStatus: world.onStatus };
    world.loadRadius = loadRadius;
    world.unloadRadius = titleUnloadRadius(world.unloadRadius, loadedExtent, loadRadius);
    // Doplňkové dlaždice pro panorama nesmějí ukazovat hráči hlášení streamingu ze skrytého startovního místa.
    world.onStatus = () => {};
    this.titleStreamState = state;
  }

  /** Proud dlaždic se během úvodní nabídky drží mimo kritickou cestu vykreslení. */
  updateTitleStream(now = performance.now()): void {
    const state = this.titleStreamState;
    if (!state || !titleStreamDue(now, state.lastUpdate)) return;
    state.lastUpdate = now;
    this.world.update(TITLE_FOCUS.x, TITLE_FOCUS.z, 1.5);
  }

  endTitleStream(): void {
    const state = this.titleStreamState;
    if (!state) return;
    this.world.loadRadius = state.loadRadius;
    this.world.unloadRadius = state.unloadRadius;
    this.world.onStatus = state.onStatus;
    this.titleStreamState = null;
  }

  /** Krok existující dopravy z pohledu místa, na které se dívá úvodní kamera. */
  updateTitleLife(dt: number): void {
    this.transitSys.updateTitle(dt, TITLE_FOCUS);
    this.roads.traffic.updateTitle(dt, TITLE_FOCUS);
  }

  private heroStartRoof(x: number, z: number): { x: number; z: number; y: number } | null {
    for (let radius = 44; radius <= 110; radius += 2) {
      for (let angle = 0; angle < Math.PI * 2; angle += 0.13) {
        const px = x + Math.cos(angle) * radius, pz = z + Math.sin(angle) * radius;
        const y = this.collision.buildingSurfaceAt(px, pz);
        if (y === undefined || y - this.terrain.heightAt(px, pz) < 12) continue;
        const stable = [[0, 0], [1.8, 0], [-1.8, 0], [0, 1.8], [0, -1.8]].every(([dx, dz]) =>
          Math.abs(this.collision.groundAt(px + dx, pz + dz, y + 0.1).y - y) < 0.25);
        if (stable && !this.collision.resolve(px, pz, 0.35, y + 0.05, 1.8, undefined, true).hit) return { x: px, z: pz, y };
      }
    }
    return null;
  }

  /** Po selhání startu odpojí posluchače, aby rozepsaná hra při obnovení stránky nepřepsala uložení ani polohu. */
  abortStart(): void {
    this.started = false;
    this.reveal();
    this.startAbort.abort();
    this.landmarks?.dropPartial();
    this.world.dispose();
  }

  start(save: SaveData | null, linkedStart?: LibraryPlace): void {
    useSaveTime(save); // Nová hra: pauza nesmí ukázat stáří předchozí pozice
    const start = save ? undefined : linkedStart;
    let [sx, sz] = start ? [start.x, start.z] : toLocal(SPAWN.lat, SPAWN.lon);
    let heading = start?.heading ?? startHeading(innerWidth, innerHeight);
    let spawnHeight = save?.height;
    let heroRoof: { x: number; z: number; y: number } | null = null;
    if (this.heroTrial) {
      const now = pragueClockAt(new Date());
      if (heroWatchWindow(now).active) this.time.seconds = now.hour * 3600 + now.minute * 60;
      else this.time.seconds = Math.min(23.95, sunTimes(now.year, now.month - 1, now.day).set + 0.6) * 3600;
      const roof = heroRoof = this.heroStartRoof(sx, sz);
      if (roof) {
        heading = Math.atan2(sx - roof.x, sz - roof.z);
        sx = roof.x;
        sz = roof.z;
        spawnHeight = roof.y + 0.1;
      }
    }
    // Let the title-screen appearance editor reflect the selected save, and clear it for a fresh game.
    this.missions.ratings = save?.jobs.ratings ?? {};
    this.player.setCareerRanks({ tram: careerRank(this.missions.ratings.tram),
      ambulance: careerRank(this.missions.ratings.ambulance), police: careerRank(this.missions.ratings.police) });
    this.god.start(save?.godClock);
    this.time.update(0); // úvodní obrazovka mohla zůstat otevřená dlouho
    const reportRestore = (message: string) => { console.error(message); errorLog.add(message); };
    const restore = <T>(part: string, run: () => T): T | undefined => restorePart(part, run, reportRestore);
    if (save) {
      [sx, sz] = save.pos;
      this.player.skills = restedFitness({ ...save.skills }, Date.now());
      heading = save.heading;
      this.roads.courier.stats = save.jobs.stats.courier;
      this.missions.taxiStats = save.jobs.stats.taxi;
      if (save.jobs.interrupted) this.hud.notify(t('mission.interrupted'), 'info', 9000);
      this.places.lucky = save.lucky;
      this.economy.money = save.money;
      this.economy.log.splice(0, this.economy.log.length, ...(save.wallet ?? []));
      this.roads.trafficFineWarningUsed = save.trafficFineWarningUsed;
      restore('driverPoints', () => this.roads.restoreDriverPoints(save.driverPoints));
      this.economy.tickets = save.tickets.map(tk => ({ ...tk, until: resumeUntil(tk.until, save.time, this.time.abs) }));
      this.skiRental = save.skiRental && { until: resumeUntil(save.skiRental.until, save.time, this.time.abs) };
      restore('skiing', () => this.skiing?.load(this.skiRental?.until));
      this.economy.euroCents = save.purchases.euroCents;
      this.places.museumDesk.pass = save.purchases.museumPass;
      for (const id of save.photos) this.photo.taken.add(id);
      restore('faunaAtlas', () => this.faunaAtlas.load(save.faunaAtlas));
      this.droneSave = save.drone;
    }
    restore('wanted', () => this.wanted.restore(save?.wanted, this.time.abs));
    this.setAlcohol(advanceAlcohol(readAlcohol(save?.alcohol), Date.now()));
    this.caffeine = readCaffeine(save?.caffeine);
    restore('snack', () => this.snack.load(save?.snack));
    const ownCar = restore('ownCar', () => this.ownCar.load(save?.ownCar));
    const parkedTunnel = save?.ownCar?.tunnelId;
    if (ownCar && parkedTunnel !== undefined) {
      void this.roads.ready.then(() => {
        if (!ownCar.wasDriven) this.vehicles.restoreParkedBore(ownCar, parkedTunnel);
      });
    }
    restore('lodging', () => this.lodging.load(save?.lodging));
    this.autoState = save?.auto;
    restore('ferry', () => this.ferryDriver.load(save?.ferry));
    restore('flats', () => this.flats.load(save?.flat));
    restore('tow', () => this.tow.load(save?.tow));
    restore('streetRace', () => this.races?.load(save?.streetRace));
    const previous = readEnergy(save?.energy);
    const now = Date.now(), checkout = save?.flat?.inside ? this.flats.checkoutMs : this.lodging.checkoutMs;
    const rested = previous.rest === 'sleep' && checkout !== undefined && checkout < now
      ? resumeEnergy(previous, Math.max(previous.at, checkout)) : previous;
    this.energy = this.energyActive ? resumeEnergy(rested, now) : previous;
    this.sleeping = false;
    this.city.start(save?.weather, save?.time);
    this.god.restoreWeather(save?.godClock);
    restore('attractions', () => this.attractions.load(save?.attractions, reportRestore));
    restore('skydive', () => this.vehicles.skydive.load(save?.skydive));
    // Po obnově odtahu už mapa vede k zaparkovanému vozu, pokud si hráč nezvolil vlastní cíl.
    // Neplatný uložený cíl se chová jako žádný: značka odtahu zůstane.
    this.maps.waypoint = waypointAfterLoad(
      save?.waypoint ? this.restoredWaypoint(save.waypoint) : null,
      this.tow.isActive,
      this.maps.personalWaypoint,
    );
    restore('walkingShift', () => this.jobs.load(save ? resumeWalkingShift(save.walkingShift, save.time, this.time.abs) : null));
    restore('trip', () => this.trip.load(save?.trip));
    restore('sportRecords', () => this.sport.load(save?.sportRecords));
    this.milestones.setPhotoTaken(this.photo.taken);
    const savedSports = [
      ...(Object.keys(this.sport.serialize().routeTimes).length ? ['sport-run'] : []),
      ...(this.attractions.serialize().raceBest !== null ? ['race'] : []),
      ...(this.vehicles.skydive.progress.tandemDone || this.vehicles.skydive.progress.best !== null ? ['skydive'] : []),
    ];
    restore('milestones', () => this.milestones.load(save?.milestones, {
      careers: [
        ...Object.entries(save?.jobs.ratings ?? {}).map(([kind, row]) => ({ kind, completed: row?.completed ?? 0 })),
        { kind: 'ferry', completed: this.ferryDriver.stats.trips },
        { kind: 'maintenance', completed: Number(!!save?.jobs.maintenance?.last) },
      ],
      sports: savedSports,
    }));
    // Zkušební režim ani hra bez ukládání nesmí číst ani přepsat trvalý záznam.
    if (this.activeRules.detentionCell) {
      restore('custody', () => this.custody.load(save?.law, save === null, !!checkSlot().problem));
      restore('arrestPatrol', () => this.arrestPatrol.load(save?.arrestPatrol));
    } else {
      this.inactiveLaw = { law: save?.law, arrestPatrol: save?.arrestPatrol };
    }
    // vzhled: volba v nastavení má přednost (změna v úvodní obrazovce nebo v interiéru, kde se hra neukládá),
    // save bez vzhledu (starší verze) = výchozí
    this.player.setLook(this.heroTrial ? HERO_LOOK : reconcileCareerUniform(
      resolveLook(this.activeRules.godMode ? save?.look : this.settings.look, this.activeRules.godMode ? this.settings.look : save?.look), {
        tram: careerRank(this.missions.ratings.tram), ambulance: careerRank(this.missions.ratings.ambulance),
        police: careerRank(this.missions.ratings.police),
      },
    ));
    if (this.heroTrial) {
      this.player.setHeroTrial(true);
      this.rig.avoidBuildingClip = true;
      this.hud.setHeroTrial(true, 0, false);
      this.hud.notify(t('hero.trial.started'), 'info', 9000);
    }
    // Sáně se neukládají: z uložené polohy hráč pokračuje pěšky.
    this.sledding.reset();
    // Starší uložená hra (nebo nová verze mapy) může hráče mít v domě či překážce; tunel si polohu obnoví sám.
    if (save && !heroRoof && !save.tunnel) {
      const at = loadedSpot(this.collision, sx, sz, spawnHeight);
      if (at.x !== sx || at.z !== sz) { sx = at.x; sz = at.z; spawnHeight = at.heightHint; }
    }
    this.player.spawn(sx, sz, heading, spawnHeight);
    if (heroRoof) {
      this.player.pos.set(heroRoof.x, heroRoof.y + 0.02, heroRoof.z);
      this.player.vel.set(0, 0, 0);
      this.player.onGround = true;
      this.player.sync();
    }
    this.god.afterLoad();
    this.rideMode?.start();
    this.missions.loadResumable(save?.jobs, reportRestore);
    this.updateMunicipalWear();
    const ride = save?.jobs.taxiRide;
    const missingTaxi = ride?.vehicle.own && (!ownCar || save?.ownCar?.stranded || save?.ownCar?.relocated);
    const resumeTaxi = (tunnel: boolean) => {
      if (ride && (missingTaxi || !restore('taxiRide', () => this.taxi.restoreRide(ride, tunnel)))) {
        this.hud.notify(t('mission.interrupted'), 'info', 9000);
      }
    };
    if (save?.tunnel) {
      const { id, vehicle } = save.tunnel;
      // Nástup do vlastního vozu může sám vyvolat zápis ještě před obnovou cestujících.
      this.restoringTaxi = !!ride;
      void this.roads.settled().then(() => {
        const atStart = this.outdoorsOnFoot && Math.hypot(this.player.pos.x - sx, this.player.pos.z - sz) < 0.6;
        const canBore = atStart &&
            (!ride?.vehicle.own || (!missingTaxi && vehicle === 'car' && ownCar?.bore?.id === id &&
              Math.hypot(ownCar.pos.x - sx, ownCar.pos.z - sz) < 0.1));
        const restored = canBore && !!restore('tunnel', () => this.vehicles.restoreBore(id, vehicle, sx, sz, heading));
        if (atStart && !restored) {
          const at = loadedSpot(this.collision, sx, sz, spawnHeight);
          if (at.x !== sx || at.z !== sz) {
            this.player.spawn(at.x, at.z, heading, at.heightHint);
            this.safeSpot = { x: at.x, y: this.player.pos.y, z: at.z, heading };
            this.rig.target.copy(this.player.pos);
            this.rig.snap();
          }
        }
        resumeTaxi(true);
      }).finally(() => { this.restoringTaxi = false; });
    } else resumeTaxi(false);
    this.safeSpot = { x: sx, y: this.player.pos.y, z: sz, heading };
    this.rig.yaw = heading;
    if (!save && !heroRoof) this.rig.pitch = start?.pitch ?? startPitch(innerWidth, innerHeight);
    this.rig.target.copy(this.player.pos);
    this.rig.snap();
    restore('balloon', () => this.airport.balloon.load(save?.balloon));
    this.hud.show();
    // Do prvního snímku je na plátně ještě záběr z úvodní obrazovky a HUD má jen náhradní hodnoty.
    document.body.classList.add('awaiting-frame');
    this.hud.setMoney(this.economy.money);
    this.audio.resume();
    this.audio.samples.enabled = true;
    this.onboarding.start(save, this.activeRules.onboarding && this.temporaryNote === null);
    if (this.ultraFell) {
      const { hold } = this.ultraFell, { to, own } = this.loweredStart!;
      this.perfPrompt.tellFall(() => ultraFallText(to, hold), to as Exclude<Quality, 'ultra'>, () => this.setSettings({ ...this.settings, ...own!, qualityChosen: true }));
    } else if (this.loweredStart && !this.loweredStart.own?.ultraEffects && this.settings.quality === this.loweredStart.to) {
      const { from, to } = this.loweredStart;
      this.hud.notify(t('fps.lowered', { from: t(`set.q.${from}`), to: t(`set.q.${to}`) }), 'info', 14_000);
    }
    if (!this.onboarding.active && !this.rideMode) this.hud.notify(t(this.gameMode === 'bird-view' ? 'bird.welcome' : save ? 'ui.welcomeBack' : this.touch ? 'ui.welcomeTouch' : 'ui.welcome'), 'info', 7000, save ? 'return' : undefined);
    // pozvánka je pro postavu na zemi: nad ptákem by kryla obraz a Jízda zprávy z města neukazuje
    if (this.time.christmasSeason && !save && this.gameMode !== 'bird-view' && !this.rideMode) this.onboarding.afterFirstCard(() => this.hud.notify(t('ui.xmasMarkets'), 'good', 7000, 'seasonal-invite'));
    this.clock.reset();
    // klávesy stisknuté na úvodní obrazovce (Esc) do hry nepatří
    this.input.endFrame();
    this.started = true;
    trail.add('simulation');
    if (this.gameMode === 'bird-view') this.loadBird();
    if (this.statuesGiven) this.statueFigures = null; // sochy po startu drží jen památky, a to do výměny
    this.world.travelExtra = (x, z) => this.statuesGiven || !statuesWithin(this.landmarks.charlesStatues, x, z, 220) ? undefined : this.loadStatues(true, true);
    this.world.loadGardens();
    this.audio.captions.enabled = this.settings.soundCaptions;
    const custodyRestored = this.activeRules.detentionCell && this.custody.restoreAfterLoad();
    if (!custodyRestored && !this.airport.balloon.active) {
      const touring = restore('municipal', () => this.interiors.municipal.restore(save?.municipal)) ?? false;
      if (!touring && save?.fantaHall) restore('fantaHall', () => this.places.restoreFanta(save.fantaHall!));
      else if (!touring && !save?.flat?.inside) restore('lodgingRoom', () => this.lodging.restoreRoom(save?.lodging));
      // Při obnově jiného interiéru počká zápis splátky na konec přechodu, aby neztratil polohu uvnitř.
      if (!this.fading) restore('flatRoom', () => this.flats.restoreRoom(!!save?.flat?.inside));
    }
    this.runFrames();
    const back = this.autoReturn;
    this.autoReturn = undefined;
    if (back?.note) this.hud.notify(t(back.note), 'info', 8000);
    if (this.autoState?.consentAgain) {
      this.hud.notify(t('auto.consentAgain'), 'info', 10000);
      this.autoState = { ...this.autoState, consentAgain: undefined };
    }
    // Souhrn až po zápisu: při plném úložišti se příště počítá znovu ze stejného uložení, nic se neproplatí dvakrát.
    if (back?.summary && !this.save()) this.hud.notify(t('auto.saveFailed'), 'bad', 8000);
    const unread = this.autoState?.diary.find(entry => entry.id === this.autoState?.unreadSummaryId);
    if (unread) this.showAutoSummary(unread);
  }

  /**
   * Život postavy od posledního uložení do teď (#259). Volá se před načtením okolí, vrací uložení s novou polohou,
   * penězi a energií. V úložišti zůstává původní, dokud simulace po startu neuloží nové.
   */
  async prepareReturn(save: SaveData, onStart: () => void = () => {}): Promise<SaveData> {
    if (!autoCatchUpAllowed(this.gameMode, this.heroTrial) || !save.auto?.enabled) return save;
    if (autoBlocked(save)) { this.autoReturn = { note: 'auto.busy' }; return save; }
    onStart();
    const world = await this.autoWorld();
    if (!world) { this.autoReturn = { note: 'auto.dataFailed' }; return save; }
    let back: Awaited<ReturnType<typeof returnFromAbsence>>;
    try { back = await returnFromAbsence(save, Date.now(), world, () => new Promise(r => setTimeout(r))); }
    catch (error) {
      // chyba dopočtu nesmí zavřít cestu k uložení
      console.error('samostatný život:', error);
      this.autoReturn = { note: 'auto.dataFailed' };
      return save;
    }
    if (!back) return save;
    this.autoReturn = { summary: back.summary };
    return back.save;
  }

  private async autoWorld(): Promise<AutoWorld | null> {
    const [graph, food] = await Promise.all([
      this.roads.settled(),
      fetchFoodPlaces(dataPath + 'food-places.json'),
    ]);
    return graph && food ? { graph, food, transit: this.transit } : null;
  }

  /** Sledování samostatného života: postava žije sama, člověk se dívá a kdykoli převezme řízení. */
  toggleAutoWatch(): void {
    if (this.autoWatch.active) { this.autoWatch.stop(); return; }
    if (!this.started || !modeRules[this.gameMode].autoLife || this.heroTrial) return;
    this.setPaused(false);
    if (this.phone.open) this.togglePhone(false);
    void this.autoWatch.begin();
  }

  private showAutoSummary(summary: AutoDiaryEntry): void {
    this.autoSummaryDialogId = summary.id;
    const { track } = summary;
    this.hud.dialog(t('auto.title'), autoDiaryHtml(summary), [
      { label: t('auto.summary.close'), action: () => {} },
      ...(track ? [{ label: t('auto.summary.map'), action: () => { this.autoTrack = track; this.toggleMap(true); } }] : []),
    ]);
  }

  private runFrames(): void {
    // Dotykové ovládání musí být na místě už před prvním snímkem: prst položený dřív by skončil na plátně.
    this.syncTouch();
    // První volání smyčky snímek vynechá: prohlížeč tak stihne vykreslit hlášku o příchodu, než ho první snímek zdrží.
    let held = false;
    this.renderer.setAnimationLoop((t) => { if (!held) { held = true; return; } if (this.limiter.skip(t)) return; if (this.crashIfContextLost()) return; if (this.guard.run(() => this.frame(t), (e) => { console.error('snímek:', e); errorLog.add(e); }) === 'crash') this.crash(crashKind(this.contextLost())); });
  }

  private saveForTitle(): boolean {
    try {
      if (this.autoSaveOff ? this.saveDeleted : this.save(true)) return true;
    } catch (error) {
      console.error('Uložení před návratem do nabídky:', error);
    }
    this.hud.notify(t('ui.saveFailed'), 'bad');
    return false;
  }

  /** Do hlavní nabídky: pokud to jde, bez nového načtení. */
  returnToTitle(): void {
    if (this.heroTrial) {
      location.assign(clearModeHref(location.href, modeEntry('hero'), true));
      return;
    }
    const url = new URL(location.href);
    url.searchParams.set('title', '1');
    if (this.onReturnToTitle) this.onReturnToTitle(url.href);
    else if (this.saveForTitle()) location.assign(url.href);
  }

  suspendAtTitle(): boolean {
    if (this.atTitle) return true;
    if (!this.started || this.crashed || this.director || this.fading || !this.saveForTitle()) return false;
    this.titleSuspended = true;
    this.landmarks.dropPartial();
    this.god.camera?.suspend();
    this.bird?.suspend(true);
    this.startGuard?.away(true);
    trail.rest();
    this.renderer.setAnimationLoop(null);
    this.input.clearHeld();
    this.rideMode?.suspend();
    this.input.uiOpen = true;
    this.input.unlock();
    this.setPaused(false);
    this.settingsMenu.benchmark = undefined;
    this.audio.stopEngine();
    this.audio.stopSirens();
    this.audio.stopIncidentSounds();
    this.audio.cancelSpeech();
    this.audio.suspend();
    this.city.suspendWeather(true);
    suspendUltraPeople(true);
    ultraMode.setIdle(true);
    if (this.titleVersionTimer) window.clearTimeout(this.titleVersionTimer);
    this.versionNotice?.setSuspended(true);
    this.onTitleSuspended?.(true);
    document.getElementById('hud')?.classList.add('hidden');
    this.syncTouch();
    return true;
  }

  resumeFromTitle(): boolean {
    if (!this.atTitle || this.crashed || this.crashIfContextLost()) return false;
    this.settingsMenu.close();
    this.lookMenu.close();
    this.time.resumeFromPause();
    this.energy = { ...this.energy, at: Date.now() };
    this.clockDelta();
    this.lastFrameAt = 0;
    this.limiter.now();
    this.autoQuality.wake();
    this.resolution.hold();
    this.titleSuspended = false;
    this.startGuard?.away(document.hidden);
    this.settingsMenu.benchmark = () => { void this.runFlight(); };
    this.input.clearHeld();
    this.syncUi();
    this.retrySpectatorStreet();
    this.god.camera?.resume();
    this.bird?.suspend(false);
    this.birdStart?.resume();
    this.city.suspendWeather(false);
    suspendUltraPeople(false);
    ultraMode.setIdle(false);
    this.versionNotice?.setSuspended(false);
    if (this.titleVersionTimer) this.scheduleVersionNotice();
    this.onTitleSuspended?.(false);
    document.getElementById('hud')?.classList.remove('hidden');
    this.syncTouch();
    if (!document.hidden) this.audio.resume();
    if (!this.manualFrames) this.runFrames();
    return true;
  }

  /**
   * Deterministic frame hook for showcase capture. The first call stops the real-time loop;
   * each call then advances the game by exactly `milliseconds` without changing normal play.
   */
  stepFrame(milliseconds = 1000 / 30): number {
    if (!Number.isFinite(milliseconds) || milliseconds <= 0 || milliseconds > 50)
      throw new RangeError(`neplatný krok snímku: ${milliseconds} ms`);
    if (!this.started || this.atTitle) throw new Error('hru je nutné spustit před krokem snímku');
    if (!this.manualFrames) {
      this.renderer.setAnimationLoop(null);
      this.clockDelta();
      this.manualFrameTime = performance.now();
      this.manualFrames = true;
      this.arrivalUntil = 0;
    } else this.clockDelta();
    this.manualFrameTime += milliseconds;
    if (this.crashIfContextLost()) return this.lastCpu;
    const result = this.guard.run(
      () => this.frame(this.manualFrameTime, milliseconds / 1000),
      (error) => { console.error('snímek:', error); errorLog.add(error); },
    );
    if (result === 'crash') this.crash(crashKind(this.contextLost()));
    return this.lastCpu;
  }

  private guard = new FrameGuard();
  private resumeAfterLoss = false;

  private saveOnHide(): void {
    if (this.crashed || this.atTitle) return;
    const saved = this.save();
    // během načítání se ještě nic neukládá: značku přímého návratu má spotřebovat až start
    if (this.touch && !this.temporary && this.started) this.markHiddenSave(saved === true);
  }

  private markHiddenSave(saved: boolean): void {
    if (saved) markMobileReturn(checkSlot(), sessionMode(location.search), false);
    else clearMobileReturn();
  }

  private crashed = false;
  private refreshCrashReport?: () => void;
  private gpuLoss?: ReturnType<typeof captureGpuLoss>;
  /** three.js `loseContext` ztratí kontext hned, `webglcontextlost` přijde až v další úloze. */
  private contextLost(): boolean {
    try { return this.renderer.getContext().isContextLost(); } catch { return false; }
  }
  private noteGpuLoss(event: Event): void {
    if (this.gpuLoss) {
      // Snímek mohl ztrátu zjistit dřív než prohlížeč doručil zprávu ovladače.
      if (this.gpuLoss.status) return;
      const status = cleanMessage((event as WebGLContextEvent).statusMessage ?? '');
      if (!status) return;
      this.gpuLoss = { ...this.gpuLoss, status };
      this.refreshCrashReport?.();
      return;
    }
    const { width, height } = this.renderer.domElement;
    this.gpuLoss = captureGpuLoss({
      started: this.started, interior: !!this.interiors.scene || !!this.metro.scene,
      flight: this.titleFlight, loadingStep: this.loadingStep, hidden: document.hidden,
      lastFrameAt: Math.max(this.titleFrameAt, this.lastCallbackAt), titleFrames: this.titleFrames,
      width, height, pixelRatio: this.renderer.getPixelRatio(), scale: this.fullForPhoto ? 1 : this.resolution.scale,
      fallback: this.loweredStart?.own ? isTemporary(this.settings, this.loweredStart)
        : this.loweredStart?.to === this.settings.quality,
    }, event, this.startGuard);
  }
  /** Nečekat na událost: jinak 30 chybných snímků ukáže obecnou chybu místo ztráty grafiky. */
  crashIfContextLost(): boolean {
    if (!this.contextLost()) return false;
    this.noteGpuLoss(new Event('webglcontextlost'));
    this.crash('gpu');
    return true;
  }
  private trailQuality = '';
  loadingStep: string | null = t('ui.load.build');
  titleFrameAt = 0;
  titleFrames = 0;
  titleFlight = false;
  /** Krátký záběr na stojícího chodce; při chůzi, ve vozidle a v interiéru nic, aby nebral řízení z ruky. */
  private playerShot(kind: 'arrive' | 'done', step?: TripStepId): void {
    const { player } = this;
    if (player.mode !== 'foot' || !player.onGround || player.swimming || this.input.axis('KeyA', 'KeyD') || this.input.axis('KeyS', 'KeyW') || !this.outdoors || this.fading || this.drone?.active) return;
    const { x, y, z } = player.pos;
    this.rig.playShot(kind, { x, y, z, heading: player.heading, half: 0, toward: (step && this.stepPlace(step)) ?? undefined });
  }

  /** Co má být za postavou po splněném kroku Výletu: cíl kroku, jinak nejbližší nezakryté místo (památka, vánoční strom). */
  private stepPlace(step: TripStepId): ShotPlace | null {
    const { x, y, z } = this.player.pos, own = TRIP_STEPS.find(s => s.id === step)?.target, { market } = this.landmarks;
    const places: (ShotPlace & { height?: number })[] = LANDMARKS.filter(l => l.kind === 'landmark' || l.kind === 'church').map(l => { const [px, pz] = toLocal(l.lat, l.lon); return { x: px, z: pz, height: l.photoHeight }; });
    if (own) places.push({ x: own[0], z: own[1], own: true });
    if (market?.shown()) places.push({ x: market.tree.x, z: market.tree.z });
    return shotPlace({ x, z }, places, (p: ShotPlace & { height?: number }) => {
      const top = this.collision.groundAt(p.x, p.z).y + (p.height ?? 12), hit = this.collision.rayDistance3d(x, y + 1.6, z, p.x, top, p.z);
      // paprsek smí narazit jen do samotného místa
      return hit === null || hit > Math.hypot(p.x - x, top - y - 1.6, p.z - z) - 20;
    });
  }

  /** Dlouhý vůz bez místa za zádí jede z pohledu řidiče jen při nástupu a rozjezdu; ruční volba hráče zůstane. */
  private chaseClear = 0;
  private holdLongChase(dt: number): void {
    const car = this.vehicles.current, length = car?.carSpec?.length ?? 0;
    const leave = () => {
      if (!this.vehicles.autoEyes) return;
      this.rig.softEyes = true;
      this.rig.firstPerson = false;
      this.vehicles.autoEyes = false;
      this.vehicles.chaseEyesUsed = true;
    };
    if (!this.rig.driving || !car || length < LONG_BODY) { this.chaseClear = 0; leave(); return; }
    // Po prvním rozjezdu už nejde o nástup: další zpomalení u zdi pohled samo nezapne.
    this.vehicles.chaseEyesUsed = chaseEyesSpent(this.vehicles.chaseEyesUsed, car.speed);
    if (!this.vehicles.autoEyes && (this.vehicles.chaseEyesUsed || this.vehicles.eyesChosen)) { this.chaseClear = 0; return; }
    const y = this.collision.groundAt(car.pos.x, car.pos.z, car.pos.y).y;
    const blocked = rearBlocked(car.pos.x, car.pos.z, car.heading, length, (px, pz) => this.collision.inside(px, pz, y + 0.5) || this.collision.resolve(px, pz, 0.3, y, 1.6).hit);
    if (blocked) this.chaseClear = 0; else this.chaseClear += dt;
    const act = longChaseAction({
      blocked, speed: car.speed, auto: this.vehicles.autoEyes, used: this.vehicles.chaseEyesUsed,
      chosen: this.vehicles.eyesChosen, driving: true, clearFor: this.chaseClear,
    });
    if (act === 'enter') {
      this.rig.softEyes = true;
      this.rig.firstPerson = true;
      this.rig.firstPersonSeat = true;
      this.vehicles.autoEyes = true;
      this.chaseClear = 0;
    } else if (act === 'leave') { leave(); this.chaseClear = 0; }
  }

  /** postava, která při krátkém záběru nastupuje do vozu */
  private boarding: { door: NonNullable<ShotSubject['door']>; time: number } | null = null;
  private stepBoarding(dt: number): void {
    const b = this.boarding;
    if (!b) return;
    b.time += dt;
    const at = this.rig.shotActive && this.player.mode === 'transit' ? boardingStep(b.door, b.time) : null, { avatar } = this.player;
    if (at) {
      avatar.root.position.set(at.x, b.door.y, at.z);
      avatar.root.rotation.set(0, Math.atan2(-b.door.outX, -b.door.outZ), 0);
      avatar.animate(dt, BOARD_STEP / BOARD_WALK);
    } else this.boarding = null;
    if (at || this.player.mode === 'transit') this.player.setVisible(!!at);
  }

  private readonly gpu: string;
  /** snímky ze simulace před pauzou nebo pádem; za pauzy už okno plní jen stojící obraz */
  private framesBeforeStop = new FrameWindow().stats();
  /** hra nemůže pokračovat: uložit, zastavit smyčku a nabídnout obnovení stránky */
  private crash(kind: 'error' | 'gpu'): void {
    if (this.crashed) return;
    this.crashed = true;
    this.rideMode?.suspend();
    this.landmarks?.dropPartial();
    if (this.atTitle) this.onTitleCrash?.();
    this.reveal();
    if (kind === 'error') this.startGuard?.fail(true);
    this.startGuard?.stop();
    errorLog.add(`crash: ${kind}`);
    this.framesBeforeStop = this.telemetry.frames.stats();
    this.renderer.setAnimationLoop(null);
    this.audio.stopEngine();
    this.audio.stopSirens();
    this.audio.stopIncidentSounds();
    if (this.started && !this.temporary && !this.atTitle) try { this.refundInterrupted(); } catch (e) { console.error('vrácení peněz při pádu:', e); }
    let saved: boolean | null = null;
    if (this.started && !this.temporary && !this.atTitle) try { saved = this.save(); } catch (e) { saved = false; console.error('uložení při pádu:', e); }
    this.input.uiOpen = true;
    this.input.unlock();
    if (kind === 'gpu' && this.touch && !this.temporary && !this.atTitle && document.hidden) {
      // Druhý zápis změnil savedAt. Po uvolnění karty přežije jen značka v sessionStorage.
      this.resumeAfterLoss = saved === true;
      this.markHiddenSave(this.resumeAfterLoss);
    }
    // obrazovka pádu se musí ukázat, i kdyby se hlášení nepodařilo sestavit
    let report: ReturnType<typeof bugReport>;
    try { report = this.makeReport(kind); }
    catch (e) { console.error('hlášení:', e); report = { text: `crash: ${kind}\n${links.bug}`, release: '', github: { url: links.bug, filled: false } }; }
    const failed = this.startGuard?.previousFailure() ?? null;
    const lowerTo = this.gpuLoss?.mayLower ? lowerAfterFailure(this.ownSettings, failed, this.recommendedQuality)?.to ?? null : null;
    const updateLink = showCrash(kind, saved, () => this.openReport(report), report, lowerTo);
    if (kind === 'gpu' && !this.gpuLoss?.status) this.refreshCrashReport = () => {
      try {
        report = this.makeReport(kind);
        updateLink(report);
      } catch (e) { console.error('hlášení:', e); }
    };
  }

  /** zaplacené a právě běžící věci se po obnovení stránky neobnoví: peníze vrátit před uložením */
  private refundInterrupted(): void {
    this.races?.refund();
    this.attractions.race.refund();
    this.attractions.fair.refund();
    this.attractions.zoo.refund();
    this.transitSys.cruises.sightseeing.refund();
  }

  private makeReport(kind?: 'error' | 'gpu') {
    const { calls, triangles, geometries, textures } = this.telemetrySnapshot();
    return bugReport({
      build: buildId(), release: releaseId(), device: deviceText(), trail: trail.items, browser: navigator.userAgent, gpu: this.gpu, quality: qualityLine(this.settings.quality, this.settings.autoQuality, this.autoQuality.taken, this.autoEconomy),
      screen: screenLine(this.renderer.domElement.width, this.renderer.domElement.height, this.renderer.getPixelRatio(), window.devicePixelRatio),
      loss: this.gpuLoss, frames: this.framesBeforeStop, render: { calls, triangles, geometries, textures }, errors: errorLog.items,
    }, kind);
  }

  /** náhled hlášení chyby nad pauzou nebo obrazovkou pádu; nic neodesílá */
  private openReport(report = this.makeReport()): void {
    const crash = this.crashed ? document.getElementById('crash') : null;
    const behind = (visible: boolean) => {
      if (crash) crash.classList.toggle('hidden', !visible);
      else this.pauseMenu.setVisible(visible);
    };
    behind(false);
    showReport(report.text, () => {
      behind(true);
      document.querySelector<HTMLElement>(crash ? '#crash-report' : '#pause [data-act="report"]')?.focus();
      this.clockDelta();
    }, report.github);
  }

  // ---------- GameCtx ----------
  offerInteraction(i: Interaction): void { this.offers.push(i); }

  get weather(): CityLife['weather'] { return this.city.weather; }

  /** Uvnitř stojí běžná venkovní smyčka. Po dobu čekání u dveří necháme
   * projet auta i MHD bez nástupu nebo kolizí s postavou uvnitř. */
  advanceDoorTraffic(dt: number, door: { x: number; z: number }): void {
    this.transitSys.updateTitle(dt, door);
    if (!this.floodScenario.active) this.roads.traffic.updateTitle(dt, door);
  }

  async fade(cb: () => void | Promise<void>, ready?: Promise<unknown>): Promise<void> {
    // Přechod mezi místy nesmí nechat doběhnout cíl v nových souřadnicích.
    this.attractions?.bungee.cancel();
    this.missions.interrupt();
    this.sport.cancel(true);
    this.streetChase?.cancel(true);
    this.ballSports.stop(false);
    const el = document.getElementById('fade')!;
    if (this.fading) return cb();
    this.fading = true;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!reduced) el.classList.add('on');
    // `ready` (např. předkompilace scény interiéru): obrazovka zůstane černá, dokud není hotovo (nejvýš 1,5 s)
    const wait = ready ? Promise.race([ready.catch(() => {}), new Promise((r) => setTimeout(r, 1500))]) : null;
    try {
      await new Promise((res) => setTimeout(res, reduced ? 0 : 360));
      if (wait) await wait;
      await cb();
      if (!reduced) await this.attractions?.settleCrowd(1200);
    } finally {
      await new Promise((res) => setTimeout(res, reduced ? 0 : 120));
      while (!reduced && this.outdoors && performance.now() < this.arrivalUntil) await new Promise((res) => setTimeout(res, 16));
      // v noci se obraz odkryje, až u hráče stojí lampy (nejvýš o 0,4 s později)
      const until = performance.now() + 400;
      while (this.sky.night > 0.02 && this.outdoors && this.city.lamps.missingNear(this.player.pos) && performance.now() < until) await new Promise((res) => setTimeout(res, 16));
      el.classList.remove('on');
      this.fading = false;
    }
  }

  setWaypoint(w: Waypoint | null): void { this.maps.waypoint = w; }

  offerLibraryPlace(place: LibraryPlace): void {
    const landmark = LANDMARKS.find(l => l.id === place.id);
    if (!landmark) return;
    const destination = this.maps.waypoint;
    if (destination || this.occupied || this.taxi.active || this.restoringTaxi) {
      this.hud.notify(t(destination ? 'ui.libraryPlaceKeepDestination' : 'ui.libraryPlaceOffer', { name: landmark.name }), 'info', 3500, 'return');
      return;
    }
    this.setWaypoint({ x: place.x, z: place.z, origin: 'player', pick: { kind: 'landmark', id: landmark.id },
      get label() { return landmark.name; } });
    this.hud.notify(t('ui.libraryPlaceMarked', { name: landmark.name }), 'info', 3500, 'return');
  }
  /** Do uložení jde jen osobní cíl; cíl mise se po načtení obnoví z jejího stavu. */
  private savedWaypoint(): SaveData['waypoint'] {
    return saveChosenWaypoint(this.maps.personalWaypoint);
  }
  private restoredWaypoint(saved: NonNullable<SaveData['waypoint']>): Waypoint | null {
    return restoreChosenWaypoint(
      saved,
      id => this.maps.services.targetById(id),
      id => {
        const stop = [...this.transit.metroStations, ...this.transit.railStations ?? []].find(item => item.id === id);
        return stop ? { x: stop.x, z: stop.z, name: stop.name } : null;
      },
    );
  }

  private streetX = NaN;
  private streetZ = NaN;
  private arrivalUntil = 0;
  private walkersReady = false;
  private carsReady = false;
  /** předchozí snímek se nevykreslil kvůli přípravě ulice (`preparingStreet`) — jeho čas do Auta nepatří */
  private waitingStreet = false;
  /** scéna vykreslená v předchozím snímku (měřený čas rAF a CPU patří právě jí) */
  private autoScene: 'city' | 'interior' | 'metro' | null = null;
  private lastAutoScene: 'city' | 'interior' | 'metro' | null = null;

  /** HUD a dotyk skryté od startu (ui/hud.css) se ukážou. */
  private reveal(): void {
    document.body.classList.remove('awaiting-frame');
  }

  /** První venkovní pohled po načtení, výstupu nebo skoku. Do té doby zůstává na plátně předchozí obraz. */
  private preparingStreet(now: number): boolean {
    if (!this.outdoors) {
      this.streetX = NaN;
      this.arrivalUntil = 0;
      return false;
    }
    const p = this.player.pos;
    if (this.spectatorReturn) {
      const cancel = this.input.pressed('Escape');
      this.input.clearHeld();
      if (!this.world.travelReady(p.x, p.z)) {
        this.world.update(p.x, p.z, 2);
        if (cancel || now >= this.spectatorReturn) {
          this.hud.notify(t('god.flyReturnBlocked'), 'bad', 8000);
          this.setPaused(true);
        }
        return true;
      }
      this.spectatorReturn = 0;
    }
    if (!Number.isFinite(this.streetX) || (p.x - this.streetX) ** 2 + (p.z - this.streetZ) ** 2 > 100 ** 2) {
      this.arrivalUntil = now + 1800;
      this.walkersReady = this.carsReady = false;
      this.city.pedestrianWeather();
    }
    this.streetX = p.x;
    this.streetZ = p.z;
    if (!this.arrivalUntil || now >= this.arrivalUntil || !this.world.has(p.x, p.z) || this.floodScenario.active) {
      this.arrivalUntil = 0;
      return false;
    }
    // Poslední dávku nepřičítat k prvnímu snímku s vykreslením.
    if (this.walkersReady && this.carsReady) {
      this.arrivalUntil = 0;
      return false;
    }
    if (!this.world.travelReady(p.x, p.z, 110)) {
      this.world.update(p.x, p.z, 2);
      return true;
    }
    const advance = () => {
      this.walkersReady ||= this.peds.prepareArrival();
      this.carsReady ||= this.roads.traffic.prepareArrival(p);
      return this.walkersReady && this.carsReady;
    };
    if (document.body.classList.contains('awaiting-frame')) {
      const cap = this.touch || this.settings.quality === 'low' ? 4 : 8;
      runBudgetedSteps(advance, now, Math.min(cap, this.arrivalUntil - now));
    } else advance();
    return true;
  }

  private landmarksStalled = true;

  // ---------- smyčka ----------
  /** rafTime = časové razítko snímku z requestAnimationFrame (začátek vsync intervalu) */
  private frame(rafTime = performance.now(), elapsedOverride?: number): void {
    const elapsed = elapsedOverride ?? this.clockDelta(), dt = Math.min(0.05, elapsed);
    const t0 = performance.now();
    trail.frame(t0);
    // doba snímku z razítek rAF (odpovídá skutečnému tempu snímků; start callbacku kolísá o ±1 ms podle
    // jiné práce hlavního vlákna, i když se žádný snímek nevynechá), CPU = práce tohoto callbacku
    if (this.lastFrameAt) {
      this.syncDeviceRatio();
      const waited = this.waitingStreet;
      this.waitingStreet = false;
      // Snímek pod velkou mapou nebo čekací snímek z `preparingStreet` nic nekreslil: do měření výkonu nepatří.
      if (this.covered || waited) { this.autoQuality.hold(); this.resolution.hold(); }
      else {
        this.telemetry.frames.push(rafTime - this.lastFrameAt, this.lastCpu, t0 - this.lastCallbackAt);
        this.perfPrompt.observe(rafTime - this.lastFrameAt, !this.started || this.fading || !!this.director || (this.settings.autoQuality && !this.perfPrompt.fromAuto));
        this.fps.frame(rafTime - this.lastFrameAt);
        this.adaptResolution(rafTime - this.lastFrameAt);
        this.adaptQuality(rafTime - this.lastFrameAt);
        // Ultra je ověřená až s nasazenými efekty a staženými daty (na pomalé lince přijdou až za běhu)
        if (this.started && !this.paused && !this.director && levelReady(isUltra(this.settings), !!this.view.ultra, ultraMode.loading)) this.startGuard?.frame(rafTime - this.lastFrameAt);
      }
      this.framePeriod = nextPeriod(this.framePeriod, rafTime - this.lastFrameAt);
    }
    this.lastFrameAt = rafTime;
    // každý snímek, ne jen ty s nahráváním: řídká hlášení by jinak vypadala jako dlouhé snímky a pustila 16 MB najednou
    uploadBudget.frame(rafTime);
    pumpArrayUploads();
    this.lastCallbackAt = t0;
    // I pohyb od poslední čekací dávky do odkrytí ulice patří ještě ke starému obrazu.
    if (this.arrivalUntil) this.input.discardLook();
    this.syncTouch();
    if (this.loretaBells.playing) this.loretaBells.update(this.audio, this.paused ? 0 : this.loretaVolume);
    if (!this.floodScenario.active && this.input.pressed('KeyO') && !this.drone?.active && !this.paused && !this.input.uiOpen && !this.photo.cameraMode && this.outdoors && !this.fading) this.photoMode.open();
    // Po snímcích, ve kterých se fronta památek nezpracovala (pauza, fotorežim, panel Boha, příprava ulice) nebo se
    // hrálo uvnitř, musí okolí hráče stát dřív, než se pohne fyzika a vykreslí město.
    const resumed = this.landmarksStalled && this.outdoors;
    if (resumed) this.landmarks.placeNear(this.player.pos.x, this.player.pos.z);
    this.landmarksStalled = true;
    if (this.god.frame()) { this.reveal(); this.peds.chat.hide(); this.input.endFrame(); return; }
    if (this.paused || this.photoMode.active) this.soundCaptionHud.hide();
    const freeCamera = this.god.camera;
    this.vehicles.setGuestView(this.photoMode.active || !!this.god.camera);
    if (this.photoMode.active) { this.reveal(); this.peds.chat.hide(); updateSeeThrough(this.camera, null, [], dt); this.shopSigns.seeThrough(this.camera.position, null, dt); this.photoMode.frame(dt); this.input.endFrame(); return; }
    if (this.paused) { this.reveal(); this.peds.chat.hide(); this.pausedFrame(); return; }
    if ((!this.manualFrames || this.spectatorReturn) && !this.spectator && this.preparingStreet(t0)) {
      // Simulace dosud stisky nečetla. E a F vyhodnotí až nová sada nabídek v cíli.
      this.input.discardLook();
      if (this.offerKeys.e || this.offerKeys.f) {
        this.offerKeys.e = this.offerKeys.f = false;
        this.syncTouch();
      }
      this.peds.chat.hide();
      this.waitingStreet = true;
      this.lastCpu = performance.now() - t0;
      return;
    }
    this.simTime += dt;
    if (this.simWaits.length) this.resolveSimWaits();
    if (!freeCamera) this.handleGlobalKeys();
    freeCamera?.update(dt);
    this.drone?.readInput();
    this.bird?.readInput();
    if (this.activeRules.godMode && !this.time.live) { this.time.stepCalendar(this.god.calendarStep(elapsed)); this.time.step = Math.min(MAX_STEP, elapsed); }
    else this.time.update(dt);
    if (!this.director && !freeCamera) this.wanted.update(this.time.abs, this.peds.watched() || (this.activeRules.detentionCell && this.arrestPatrol.sees));
    this.hud.holdWanted(this.custody.isDetained);
    this.locks.update(this.time);
    if (!this.director && !freeCamera) this.cameras.update(this.time.abs);
    this.offers = [];
    if (!this.floodScenario.active && !this.director && !freeCamera) { this.running.offer(); this.races?.offer(); }

    const inInterior = !!this.interiors.scene;
    const inMetro = !!this.metro.scene;
    if (inInterior || inMetro) { this.peds.stopFight(); headUniforms.uHeadPos.value.w = 0; }
    this.castleGuard.update();
    this.beerGardens.update();
    this.riverBeach.update(dt);
    if (!inInterior && !inMetro) {
      const ts = performance.now();
      const view = this.viewCenter ?? this.player.pos;
      this.world.keepAround = this.viewCenter ? this.player.pos : null;
      this.world.update(view.x, view.z, streamBudget(this.baseCpu, this.framePeriod));
      if (this.pendingIprTops.size) {
        const { x, z } = this.player.pos;
        const protectedAreas = [{ x, z, radius: 1 }];
        const drone = this.droneState?.position;
        if (drone) protectedAreas.push({ x: drone.x, z: drone.z, radius: DRONE_RADIUS });
        const vehicle = this.vehicles.current;
        if (vehicle) protectedAreas.push({ x: vehicle.pos.x, z: vehicle.pos.z, radius: vehicle.wallCollisionRadius });
        for (const [tile, tops] of this.pendingIprTops) {
          if (this.collision.updateIprTops(tile.key, tile.infos, tops, protectedAreas)) this.pendingIprTops.delete(tile);
        }
      }
      this.streamMs = performance.now() - ts;
      // streamování prvního snímku po návratu mohlo blízkou památku zařadit až teď, ještě před fyzikou
      if (resumed) this.landmarks.placeNear(this.player.pos.x, this.player.pos.z);
      void this.updateDetail(view.x, view.z);
      const { pos } = this.player, out = !freeCamera && this.marketCollision?.update(pos.x, pos.z, pos.y);
      if (out && this.player.mode === 'foot') {
        pos.set(out.x, this.collision.groundAt(out.x, out.z).y, out.z);
        this.player.sync();
      }
    }

    contactShade.beginMoving(!inInterior && !inMetro && this.camera.position.y - this.terrain.heightAt(this.camera.position.x, this.camera.position.z) <= 90);
    // aktualizace systémů
    const now = Date.now();
    const energyDue = !freeCamera && !this.director && !this.floodScenario.active && this.energyActive && (now - this.energy.at >= 500 || now < this.energy.at);
    const alcoholDue = !freeCamera && !this.director && !this.floodScenario.active && (now - this.alcohol.at >= 500 || now < this.alcohol.at);
    if (energyDue || alcoholDue) {
      if (!this.fading) this.flats.settle();
      if (!this.inBedroom || this.homeKey) this.expiredRoom = null;
      if (!this.fading && (this.inBedroom || this.sleeping) && !this.homeKey && (!this.inBedroom || this.expiredRoom !== this.interiors.scene)) {
        this.hud.closeDialog();
        if (this.interiors.current?.type !== 'flat') this.hud.notify(this.lodging.expiredText);
        if (this.inBedroom) {
          this.expiredRoom = this.interiors.scene;
          void this.interiors.exit();
        }
      }
      this.tickEnergy(now);
    }
    const inlineSkating = !freeCamera && this.inlineSkating.update(dt);
    this.player.inlineSkating = inlineSkating;
    this.player.skating = inlineSkating || this.attractions.rinks.some((rink) => rink.skating());
    // za průletu postava jen nese kameru: činnosti, zakázky a nabídky se nesmí pohnout
    const idle = this.floodScenario.active || !!this.director || !!freeCamera;
    if (!idle) this.jobs.update(this.time.step);
    const energy = this.visibleEnergy;
    const reduceMotion = this.settings.reducedMotion || this.calmMotion.matches;
    const calm = reduceMotion || this.settings.reduceFatigueEffects;
    const app = this.renderer.domElement.parentElement!;
    app.classList.toggle('fatigue-edges', this.energyActive && energy < 25);
    app.classList.toggle('alcohol-calm', reduceMotion && this.player.drunk >= .8);
    const sledding = !freeCamera && this.sledding.update(dt);
    const skiing = !freeCamera && !sledding && !!this.skiing?.update(dt);
    const skateboarding = !freeCamera && !sledding && !skiing && this.skateboard.update(dt);
    const bmxing = !freeCamera && !sledding && !skiing && !skateboarding && this.bmx.update(dt);
    const canMoveOnFoot = !freeCamera && !sledding && !skiing && !skateboarding && !bmxing && !this.tableTennis?.active;
    this.outdoorFitness.update(dt, canMoveOnFoot && !this.basketball.active && !this.ballSports.active);
    this.basketball.updateBeforePlayer(dt, sledding || skiing || skateboarding || bmxing || this.ballSports.active);
    this.ballSports.before(sledding || skiing || skateboarding || bmxing || this.basketball.active || !!this.tableTennis?.active);
    if (!freeCamera) { this.autoWatch.update(dt); this.snack.update(dt); }
    if (canMoveOnFoot && !this.director) this.player.update(dt, this.rig.yaw, energy, calm, this.time.date.getMonth() + 1,
      this.heroTrial ? { x: this.city.weather.windDir.x, z: this.city.weather.windDir.y, speed: this.city.weather.windNow } : undefined);
    if (!this.director && !freeCamera) this.fallRescue.update(dt);
    this.freestyle.update(dt, canMoveOnFoot && this.canTravel && this.player.mode === 'foot' && !this.basketball.active && !this.ballSports.active);
    if (this.activeRules.godMode && this.outdoors) this.god.characters.update(dt);
    if (!freeCamera) this.climbing.update(dt);
    if (!freeCamera && !this.floodScenario.active) this.ladders.update(dt);
    if (this.heroTrial) this.hud.setHeroTrial(true, this.player.heroCharge, this.player.heroGliding);
    this.vehicles.skydive.settle(dt, this.vehicles.current?.kind === 'plane'); // i uvnitř: postroj a přilba se tam nenosí
    if (!inInterior && !inMetro) {
      this.vehicles.update(dt, energy);
      if (!freeCamera) this.logDriving(dt);
      this.ferryDriver.update(dt, this.time.step);
      this.transitSys.update(dt);
      this.tramDriver.update(dt, this.time.step);
      this.busDriver.update(dt, this.time.step);
      this.funicularDuty.update(dt, this.time.step);
      if (!idle) {
        this.flats.offer();
        this.places.update(dt);
        this.lodging.updateOutdoor();
        this.rest.update(dt);
        this.ambulance.update(dt);
        this.taxi.update(dt);
      }
      this.peds.coarseGround = this.autoWeak;
      this.maps.coarseMini = this.autoWeak;
      // v ptačím režimu do skryté postavy chodci nenarážejí
      this.peds.update(dt, this.vehicles.roadHazard, this.vehicles.horn, !freeCamera && !this.bird);
      this.streetChase?.update(dt);
      this.cabinPeople.update(this.transitSys.cars, this.camera.position, this.time.hours, this.peds.dress, this.stopPeople.cabinLoad, !!this.attractions.newYear.crowd, isWeekendOrHoliday(this.time.date));
      if (!freeCamera) this.inspector.update(dt, this.time.step);
      this.stopPeople.update(dt, this.camera);
      this.seated.update(dt, this.camera);
      this.bathers.update(dt, this.camera);
      this.updateUltraMarket(dt);
      if (!freeCamera) offerMarketSale(this, this.landmarks.market, this.marketSale);
      if (!this.floodScenario.active) this.roads.update(dt);
      this.vehiclePeople.update(this.vehicles.vehicles, this.roads.traffic.cars, this.camera.position,
        this.peds.dress, this.vehicles.current);
      // krok stavby okolí (nedělitelný, ~3 ms) jen s rezervou ve snímku, nejpozději po HEAVY_MAX_WAIT_MS
      const now = performance.now();
      const heavyOk = heavyStepOk(this.baseCpu, this.streamMs, now - this.heavyAt);
      if (heavyOk) this.heavyAt = now;
      if (!this.firstRender && heavyOk) this.loadSportWhenReady(now);
      this.airport.update(dt, this.sky.night, heavyOk, buildBudget(this.baseCpu, this.streamMs, RB_BUILD_MS, this.framePeriod));
      if (!this.floodScenario.active) {
        this.physics.update(dt, workLeft(this.baseCpu, this.streamMs, 2));
        this.basketball.updateAfterPhysics(dt);
        this.ballSports.after(dt);
        this.attractions.update(dt);
      }
      this.updateBeams(dt);
    } else this.attractions.fountain.muffle();
    this.attractions.newYear.tickShow(this.outdoors);
    if (!idle) {
      this.mall.update(dt);
      this.missions.update(dt, this.time.step);
      this.duty.update(dt);
      this.technical.update(dt, this.time.step);
      this.buskers.update(dt, this.sky.night);
      this.waste.update(dt, this.time.step);
      this.fireCall.update(dt, this.time.step);
      if (!this.activeRules.godMode) this.trip.update(dt);
    }
    if (inInterior && !inMetro && this.player.mode === 'foot' && !this.fading) updateOpeningVisit(this, this.interiors, () => this.save());
    // siréna IZS: provoz se v interiéru a v metru nepočítá, takže ji nic jiného neutiší
    if (inInterior || inMetro) this.audio.stopSirens();
    this.physics.setVisible(!inInterior && !inMetro);
    this.embankments.update(this.camera.position);
    this.ships.update(this.camera.position, this.city.lamps.on.value);
    this.furniture.update(!inInterior && !inMetro, this.time.abs);
    updateFloodlightEffect(this.time.abs);
    updateShopShutter(this.time.abs);
    this.signs.update();
    if (!idle) this.tow.update(dt);
    this.updateMunicipalWear();
    const unseen = this.director ? null : this.city.eventParking.update(dt);
    if (unseen) {
      this.vehicles.clearClosedParking(unseen);
      this.ownCar.relocate(unseen);
    }
    this.parking.update(!inInterior && !inMetro);
    contactShade.end(0.76 - 0.28 * this.sky.night - 0.10 * this.city.weather.wet);
    this.metro.update(dt);
    this.interiors.municipal.update(this.fading);
    this.interiors.update(this.city.weather.p.cloud, this.city.sun.elevation, dt);
    if (!freeCamera && this.activeRules.detentionCell) {
      this.custody.update(dt);
      this.cellExercise.update(dt);
      this.cellPastimes.update(dt);
    }
    if (!this.director && !freeCamera) this.raceLaw.update();
    if (!freeCamera && this.activeRules.detentionCell && !this.director) this.arrestPatrol.update(dt);
    if (!freeCamera) this.urnaExercise?.update(dt);
    if (!this.vehicles.current) this.audio.stopEngine();

    // kamera
    if (this.player.mode === 'foot' || this.player.mode === 'climbing') {
      this.rig.target.copy(this.player.viewPos);
      if (sledding) this.rig.target.y -= 0.57;
      if (skiing) this.rig.target.y -= 0.12;
      if (this.heroTrial) {
        this.rig.heroAirborne = !this.player.onGround;
        this.rig.heroGliding = this.player.heroGliding;
        this.rig.heroAnticipating = this.player.onGround && this.player.heroCharge > 0;
        if (this.rig.heroAnticipating) {
          const velocity = springImpulse(this.player.heroCharge * HERO_CHARGE_SECONDS, this.rig.yaw);
          this.rig.heroVelocity.set(velocity.x, velocity.y, velocity.z);
        } else this.rig.heroVelocity.copy(this.player.vel);
      }
      this.rig.followYaw = this.player.heading;
    }
    else if (this.player.mode === 'vehicle' && this.vehicles.current?.kind !== 'plane') this.rig.target.copy(this.player.pos);
    this.basketball.aimCameraTarget(this.rig.target);
    this.rig.motionMode = this.player.mode === 'vehicle' ? 'vehicle'
      : this.player.mode === 'foot' && !sledding && !skateboarding && !bmxing && !this.basketball.active && !this.tableTennis?.active ? 'foot' : 'other';
    this.rig.driving = this.player.mode === 'vehicle' && !!this.vehicles.current && this.vehicles.current.kind !== 'plane';
    this.holdLongChase(dt);
    this.rig.reducedMotion = reduceMotion;
    if (this.photo.cameraMode) this.rig.photoEyes = this.player.mode === 'foot' && !this.drone?.active && !this.basketball.active && !this.tableTennis?.active;
    else this.rig.endPhoto();
    this.player.photographing = this.rig.photoEyes;
    this.rig.update(dt, reduceMotion ? 0 : this.player.drunk);
    this.vehicles.tiltPilotView(this.camera);
    this.stepBoarding(dt);
    // dron, volná kamera a režisér benchmarku řídí tutéž kameru; posun záběru pro postavu u zdi jim nepatří
    if (this.drone?.active || this.bird || this.god.camera || this.director) this.rig.clearLens();
    this.drone?.update(dt);
    this.bird?.update(dt);
    // dron fotí v témže snímku, kdy hráč stiskne spoušť; další snímek rozlišení vrátí adaptResolution
    if (this.drone?.photoPending && (this.autoScale || this.settings.autoQuality) && !this.fullForPhoto) this.applyResolution();
    this.droneSound.update(dt, this.droneFlight);
    freeCamera?.apply();
    this.waterSports.update(dt);
    // z první osoby (a přitisknutá ke zdi) je kamera uvnitř hlavy: hlavu postavy skrýt; krátký záběr ji ukazuje zvenku celou
    this.director?.camera();
    // až po umístění kamery, jinak by výška úvodního panoramatu načetla okolí
    if (!inInterior && !inMetro) this.airport.requestRegion();
    this.player.avatar.firstPerson = (this.rig.fromEyes || (this.rig.inHead && !this.god.camera && !this.director)) && !this.drone?.active && !this.bird;
    this.player.avatar.firstPersonArms = this.vehicles.ownHands || this.tramDriver.ownHands;
    this.snack.place();
    // stromy, lampy a štíty mezi kamerou a postavou zmizí; volná kamera, vozidlo a první osoba vidí vše
    const shown = this.rig.motionMode === 'foot' && !this.rig.fromEyes && !this.drone?.active && !this.bird && !this.god.camera ? this.player.viewPos : this.boarding ? this.player.avatar.root.position : null;
    updateSeeThrough(this.camera, shown, shown ? [...this.treeRings.obstacles, ...this.city.lamps.obstacles(this.camera.position)] : [], dt);
    this.shopSigns.seeThrough(this.camera.position, shown, dt);

    // interakce
    if (!idle) {
      this.parkour.update();
      this.favours.update(dt, this.photo.cameraMode, this.onboarding.awaitingFirstCard);
      this.guide.update(dt);
      this.police.update(dt);
      this.talk.update();
      this.tableTennis?.update(dt);
    }
    if (!freeCamera) this.resolveInteractions(this.floodScenario.active ? undefined : this.sledding.offer(skateboarding), this.floodScenario.active ? undefined : this.skiing?.offer());
    if (this.sport.active && !idle) {
      const result = this.sport.update();
      if (result?.discipline === 'bmx') {
        this.hud.notify(t('bmx.result', { seconds: fmtNum(result.seconds, 2), score: result.score }), 'good', 7000);
        this.bmx.nextLap();
      } else if (result?.discipline === 'parkour') {
        this.player.practise('agility', 600);
        this.hud.notify(t('parkour.result', { seconds: fmtNum(result.seconds, 2, 2) }), 'good', 6500);
      }
    }
    if (!this.director && !freeCamera) {
      this.running.update();
      this.races?.update(dt, !inInterior && !inMetro && !this.floodScenario.active);
    }

    // prostředí
    const focus = this.viewCenter ?? this.player.pos;
    this.sky.update(this.time.dayFraction, focus, this.camera.position, this.city.solar(), this.city.moon(), focus.y - this.terrain.heightAt(focus.x, focus.z));
    this.city.update(dt, inInterior || inMetro);
    if (!this.director && !freeCamera && !this.bird) this.milestones.update(dt, this.sky.night);
    this.winterPark.update(dt, this.city.sun.elevation > 0.035, !this.paused && !this.photo.cameraMode && !this.attractions.lennon.isOpen);
    this.applyViewLighting(this.camera, this.time.hours, dt);
    this.city.lamps.setShopLight(this.buildings.lit.value.y, this.buildings.shopGlow);
    this.audio.setListener(freeCamera ? this.camera.position : this.player.pos, freeCamera ? this.camera.rotation.y : this.rig.yaw);
    this.fires.update(dt, this.city.weather.windDir, this.city.weather.windNow, this.sky.night, this.outdoors ? this.player.pos : undefined);
    this.updateFarLamps();
    this.city.lamps.updateLight(this.renderer, this.camera.position, !inInterior && !inMetro, workLeft(this.baseCpu, this.streamMs, 2), this.fires.light, this.fires.work);
    this.water.wakes.update(dt, this.vehicles.current, this.ferries, this.camera.position,
      this.player.mode === 'foot' && this.player.wading > 0.03 ? this.player : null);
    this.floodScenario.update(dt);
    this.landmarks.update(dt, this.time.hours, this.time.date, this.player.pos);
    // uvnitř zůstane zapnuté: první snímek venku nejdřív dostaví okolí
    this.landmarksStalled = !this.outdoors;
    if (this.outdoors) this.nearStatues(this.camera.position.x, this.camera.position.z);
    this.vineyards.update(this.camera.position, this.lodBase);
    this.weddings.update(dt); this.queues.update(dt); this.stallSellers.update(dt);
    if (!inInterior && !inMetro && !this.floodScenario.active) { this.people.lens = this.rig.target; this.people.update(dt, this.camera); this.peds.view.followHands(); }
    this.shadeFeet();
    this.interiors.crowd?.update(dt, this.camera, inInterior);
    this.audio.setAmbient(inInterior || inMetro ? 0.02 : 0.05);

    this.camera.fov = this.drone?.fov ?? this.settings.fov + this.rig.fovBoost - (calm || !this.energyActive ? 0 : fovLoss(energy));
    this.camera.updateProjectionMatrix();

    // LOD: terén za kamerou, plný detail budov jen v okolí (dál bloky LOD1), vzdálené stromy skrýt
    this.terrain.follow(this.camera.position);
    const lampFocus = this.spectator?.position ?? this.player.pos;
    const lampRush = this.outdoors && this.lampRush.update(lampFocus, performance.now(), this.city.lamps);
    // dohled roste s výškou kamery (z letadla je vidět celé město) a zkracuje ho mlha, déšť a sněžení
    this.cullTimer -= dt;
    if (this.cullTimer > 0) this.farTrees.turn(this.camera);
    if (this.cullTimer <= 0) {
      this.cullTimer = 0.2;
      const high = this.camera.position.y > 120;
      const dd = this.graphics.drawDistance;
      // z výšky (letadlo) se dohled zkracuje podle kvality: high (dohled 1800 m) beze změny, medium ~78 %, low 60 %;
      // výška nad terénem (na Petříně je kamera i pěšky ~130 m nad hladinou Vltavy)
      const cp = this.camera.position;
      const aboveGround = cp.y - this.terrain.heightAt(cp.x, cp.z);
      const airFrac = viewFraction(dd, aboveGround);
      this.terrain.setViewHeight(aboveGround);
      this.locks.updateView(cp, this.lodBase * airFrac);
      distanceCull(this.trees, this.camera.position, dd * (high ? 0.9 * airFrac : 0.39));
      const flying = this.vehicles.current?.kind === 'plane' || !!this.drone?.active;
      this.treeRings.update(this.trees, this.camera.position, this.lodBase, flying ? aboveGround : 0);
      // kopce za dosahem stromů (Petřín z Karlova mostu); z letadla a na nízké kvalitě stačí barva země. V noci zůstávají: bez nich by kopec za soumraku skokem oholel
      this.farTrees.update(this.camera, (key) => this.treeTiles.get(key)?.visible ?? this.world.tiles.has(key), !flying && dd >= 1400,
        (x, y, z) => this.collision.viewBlocked(cp.x, cp.y, cp.z, x, y, z));
      // vstupy do metra (malé, celé město v jedné instanci) z výšky pod úrovní pixelu
      this.metro.group.visible = aboveGround < 300;
      // dosah plného detailu zohledňuje blízký dav; dál LOD1 bloky do dohledu mlhy, z výšky jen do části dohledu
      // mlhy (za ~75 % je blok ze 70 % v mlze, a plocha i trojúhelníky rostou s kvadrátem vzdálenosti)
      // LOD1 nejvýš do 10,3 km (dohled nad okolím Prahy sahá dál, ale bloky města by stály stovky tisíc trojúhelníků)
      const fogF = this.scene.fog as THREE.Fog;
      const lodFar = fogF.near - tunnelAhead.value + (fogF.far - fogF.near) * airFrac + 300;
      // Dokud se vzdálené bloky skládají, nezkracuj dosah načtených fasád.
      const crowd = this.world.lodDone ? this.attractions.newYear.crowd : null;
      const spectatorShare = (crowd?.liveCount ?? 0) / CROWD_LIVE.max;
      this.buildings.lodScale = this.lodBase * buildingBlockScale(airFrac, spectatorShare, dd);
      const detailRange = buildingDetailRange(dd, Buildings.LOD0_DIST, spectatorShare, this.world.lodDone ? airFrac : 1);
      this.buildings.updateLod(this.camera.position, Math.min(10300, lodFar), detailRange, dd, spectatorShare, aboveGround, this.camera.fov);
      this.shopSigns.update(this.world, this.camera.position);
      this.landmarks.updateLod(this.camera.position, this.lodBase * airFrac, this.camera.getWorldDirection(this.viewDir));
      this.transitSys.updateStatics(this.camera.position);
      this.bridges.updateVisibility(this.camera.position, airFrac, this.lodBase);
      this.roads.updateCull(this.camera.position);
      // lampy nově načtených dlaždic po krocích ve zbytku snímku (rozmístění dlaždice stálo ve Firefoxu až 9 ms)
      if (!lampRush) this.city.lamps.pump(workLeft(this.baseCpu, this.streamMs, 2), lampFocus);
    } else {
      this.buildings.updateDoors(this.camera.position);
      this.landmarks.batches.updateDoors(this.camera.position);
    }
    // po skoku každý snímek: 2 ms jednou za 0,2 s by nechaly ulici desítky sekund tmavou
    if (lampRush) this.city.lamps.pump(rushBudget(lampRush, workLeft(this.baseCpu, this.streamMs, 8), this.fading), lampFocus);
    // každý snímek, ne jen s LOD: jinak by prolnutí trvalo pětkrát déle a postavy orloje by se hýbaly trhaně
    this.ultraLandmarks.update(dt);

    // hrubé úrovně mostů: každý snímek, ne jen při výběru po 0,2 s, jinak by se skládaly desítky sekund
    if (!inMetro && !inInterior) this.bridges.buildCoarse(buildBudget(this.baseCpu, this.streamMs, 2, this.framePeriod));
    // první ovladatelné vteřiny patří základu, odložená data Ultra přijdou po nich
    if (this.started && this.simTime > 1) { ultraMode.release(); releaseLightPlayer(); }
    ultraMode.update();
    if (!inMetro && !inInterior) this.updateGroundPrints(this.paused ? 0 : dt, dt, this.camera);

    // nahrávání textur terénu: plný rozpočet (2 MB) jen s rezervou ve snímku, jinak čtvrtina až plný
    this.terrain.pumpUploads(this.renderer, Math.round(TERRAIN_UPLOAD_BYTES * Math.max(0.25, workLeft(this.baseCpu, this.streamMs, 3) / 3)));

    // render; pod velkou mapou se vynechá jen kreslení, svět běží dál
    const covered = this.covered = this.sceneHidden();
    if (!covered) {
      const leavingMetro = this.autoScene === 'metro' && !inMetro && !inInterior;
      if (inMetro) this.view.render(this.metro.scene!, this.metro.camera);
      else if (inInterior) {
        this.captureLodgingView();
        this.view.render(this.interiors.scene!, this.camera);
      }
      else this.renderCity();
      this.autoScene = inMetro ? 'metro' : inInterior ? 'interior' : 'city';
      if (leavingMetro) this.syncTouch();
      this.drone?.afterRender();
    }

    if (this.firstRender && !covered) {
      this.firstRender = false;
      requestAnimationFrame(() => { void this.physics.loadAfterFrame(); });
      if (!navigator.webdriver && !new URLSearchParams(location.search).has('benchmark'))
        this.scheduleVersionNotice();
      if ((this.droneSave as { parked?: unknown } | undefined)?.parked) void this.loadDrone().catch(() => { /* zkusí to telefon */ });
    }
    this.soundCaptionHud.update(this.camera, this.outdoors, performance.now());
    this.updateHud();
    // Až tady, ne po prvním volání: dokud se chystá ulice, snímek nic nekreslí a na plátně je starý záběr.
    if (!covered) this.reveal();
    this.peds.chat.render(this.outdoorsOnFoot && !this.paused && !this.input.uiOpen && !this.fading);
    this.input.endFrame();
    if (!freeCamera && this.outdoorsOnFoot && Number.isFinite(this.player.pos.x + this.player.pos.y + this.player.pos.z)) this.safeSpot = { x: this.player.pos.x, y: this.player.pos.y, z: this.player.pos.z, heading: this.player.heading };
    this.autosave += dt;
    // Až po dokončení celé operace (např. platba i vydání jízdenky), jeden zápis za snímek.
    if (this.touch) {
      const ride = this.vehicles.current ?? this.transitSys.riding ?? this.metro.scene;
      if (ride !== this.lastRide) { this.lastRide = ride; this.saveAfterEvent = true; }
    }
    if (this.autosave > 60 || this.saveAfterEvent) {
      this.saveAfterEvent = false;
      this.autosave = 0;
      this.save();
    }
    this.lastCpu = performance.now() - t0;
    // bez kreslení by základ vyšel nízký a po zavření mapy by se streaming rozjel nad snímek
    if (!covered) this.baseCpu = nextBaseCpu(this.baseCpu, this.lastCpu, this.streamMs);
    this.streamMs = 0;
    this.director?.frame(rafTime, this.lastCpu);
    if (this.debugOn) this.updateDebug(dt);
  }
  private loadSportWhenReady(now: number): void {
    if (this.sportLoading) return;
    const pending = !this.tableTennis && now >= this.sportRetryAt.tableTennis ? 'tableTennis' :
      !this.streetChase && now >= this.sportRetryAt.streetChase ? 'streetChase' :
      !this.skiing && now >= this.sportRetryAt.skiing && this.wantsSkis() ? 'skiing' : null;
    if (!pending) return;
    this.sportLoading = true;
    setTimeout(() => { void this.loadSport(pending); }, 0);
  }

  private wantsSkis(): boolean {
    const w = this.city.weather;
    return !!this.skiRental || this.outdoors && w.enabled && skiSnowReady(w.snowDepthCm, w.snowCover, this.settings.weather === 'real');
  }

  private async loadSport(sport: keyof Game['sportRetryAt']): Promise<void> {
    const SPORT_LOAD_MS = 15_000;
    const watch = networkDeadline(SPORT_LOAD_MS, () => new Error(`${sport}: vypršela lhůta ${SPORT_LOAD_MS} ms`));
    const wait = <T>(p: Promise<T>): Promise<T> => Promise.race([p, watch.timeout]);
    try {
      if (sport === 'tableTennis') {
        const { TableTennis } = await wait(loadLate(() => import('../sports/TableTennis')));
        this.tableTennis = new TableTennis(this);
      } else if (sport === 'skiing') {
        const { Skiing } = await wait(loadLate(() => import('../player/Skiing')));
        this.skiing = new Skiing(this, this.city.weather, () => !!this.skateboard.motion || this.bmx.riding || !!this.sledding.motion);
        this.skiing.load(this.skiRental?.until);
      } else {
        const { StreetChase } = await wait(loadLate(() => import('../sports/StreetChase')));
        this.streetChase = new StreetChase(this, () => !!this.tableTennis?.active || this.missions.busy() ||
          !!this.jobs.shift || this.taxi.active || this.fireCall.active || this.tow.isActive ||
          this.technical.active || this.police.isActive);
      }
    } catch {
      if (!this.sportRetryAt[sport]) this.hud.notify(t('ui.sportLoadRetry'), 'bad');
      this.sportRetryAt[sport] = performance.now() + 5000;
    } finally {
      watch.stop();
      this.sportLoading = false;
    }
  }

  private firstRender = true;
  private lastCpu = 0;
  private strained = false;
  /** CPU snímku bez streamingu (klouzavý průměr, core/workBudget.ts) a streaming tohoto snímku */
  private baseCpu = 6;
  private streamMs = 0;
  /** perioda snímku z razítek rAF (klouzavý průměr, workBudget.nextPeriod) */
  private framePeriod = 16.7;
  private heavyAt = 0;
  private lastCallbackAt = 0;
  /** průlet (benchmark/flight.ts): vede kameru, měří snímky a nastavení mění jen dočasně; postup se neukládá */
  director: { camera(): void; frame(rafTime: number, cpuMs: number): void } | null = null;
  /** násobek prahů LOD podle dohledu (viewLod.lodScale) */
  private lodBase = 1;

  /** Společné osvětlení města, odrazy a dohled pro herní i fotografickou kameru. */
  applyViewLighting(camera: THREE.PerspectiveCamera, hour: number, dt: number): void {
    this.buildings.night.value = this.sky.night;
    const concealed = this.photographing || !!this.director || this.hud.concealed;
    if (!concealed) this.markerChoice.update(camera.position, dt, !!this.touch, 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) / innerHeight);
    for (const { doorMarkers } of [this.places, this.attractions]) doorMarkers.view(concealed, this.sky.night, innerHeight);
    this.roads.nav.conceal(this.photographing);
    // metro jede v tunelu: obraz Ultra (záře) má ve dne i v noci stejný
    this.view.night = this.metro.scene ? 0 : this.sky.night;
    this.buildings.lit.value.set(windowLitShare(hour), shopLitShare(hour));
    this.buildings.setShopTime(hour, this.time.today);
    floodUniforms.uFloodNight.value = this.sky.night;
    setNightVariant(this.sky.night > 0 || this.city.lamps.on.value > 0);
    // Fotografické hodiny neřídí simulaci pouličních lamp ani lodí.
    const lamp = this.photoMode.active ? this.sky.night : this.city.lamps.on.value;
    this.water.uniforms.uRiverLamp.value = this.outdoors ? lamp : 0;
    if (this.outdoors && (this.sky.night > 0 || lamp > 0))
      this.water.lights.update(camera.position, this.terrain, this.city.lamps);
    this.water.cullShore(camera.position);
    this.water.uniforms.uTime.value += dt;
    (this.water.uniforms.uSun.value as THREE.Vector3).copy(this.sky.lightDir);
    (this.water.uniforms.uWave.value as THREE.Vector4).copy(this.city.weather.wave);
    (this.water.uniforms.uWaveDir.value as THREE.Vector2).copy(this.city.weather.windDir);
    this.water.uniforms.uSunVis.value = this.city.weather.sunVisible;
    (this.water.uniforms.uSunCol.value as THREE.Color).copy(this.sky.direct);
    (this.water.uniforms.uSky.value as THREE.Color).copy((this.scene.fog as THREE.Fog).color);
    (this.water.uniforms.uTop.value as THREE.Color).copy(this.sky.skyUniforms.uTop.value as THREE.Color);
    const alt = Math.max(0, camera.position.y - 40);
    const fog = this.scene.fog as THREE.Fog;
    fog.far = Math.min(10000, 3200 + alt * 14);
    fog.near = 300 + alt * 2;
    this.airport.adjustView(fog, camera);
    this.bird?.clipNear(camera);
    const clear = this.city.weather.viewScale;
    fog.far *= clear;
    fog.near *= clear * clear;
    // V silničním tunelu mlha ani opar nejsou, začínají až za ústím, na které kamera hledí.
    const look = camera.getWorldDirection(this.viewDir), bore = this.outdoors ? this.player.bore : undefined;
    tunnelAhead.value = bore?.ahead(camera.position.x, camera.position.y, camera.position.z, look.x, look.z) ?? 0;
    fog.far += tunnelAhead.value;
    fog.near += tunnelAhead.value;
  }

  /** slabý stroj: Auto běží a je v úsporném základu nebo už nemá co ubrat */
  private get autoWeak(): boolean { return this.settings.autoQuality && (this.autoEconomy || this.autoQuality.stuck); }

  /** minulý snímek se nekreslil, protože ho zakrývalo rozhraní */
  private covered = false;
  private sceneHidden(): boolean {
    return sceneCovered({ bigMap: this.maps.bigOpen, photoPending: !!this.drone?.photoPending, director: !!this.director });
  }

  private renderCity(): void {
    this.treeRings.cull(this.trees, this.camera);
    contactShade.flush();
    // slabý stroj, kterému Auto už nemá co ubrat: stíny venku jen každý druhý snímek (druhé kreslení scény)
    this.shadowOdd = !this.shadowOdd;
    this.shadowSkip = this.autoWeak && this.shadowOdd && !this.photographing;
    try { this.view.render(this.scene, this.camera); } finally { this.shadowSkip = false; }
    this.rideMode?.afterCityDraw();
  }

  /** pauza: svět stojí, jen se překreslí a obslouží menu */
  private pausedFrame(): void {
    const t0 = performance.now();
    // i pauza přes nastavení nebo vzhled postavy (bez setPaused): provoz stojí, siréna nesmí znít dál
    this.audio.stopSirens();
    // smyčky na místě (vrtule dronu) v pauze nikdo neobnovuje: tady doznějí
    this.audio.world.update();
    if (this.hud.dialogOpen) {
      for (const code of ['Escape', 'Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9']) if (this.input.pressed(code)) this.hud.dialogKey(code);
    } else if (this.maps.bigOpen) {
      if (this.input.pressed('Escape') || this.input.pressed('KeyM')) this.toggleMap(false);
    } else {
      const esc = this.input.pressed('Escape') && (t0 - this.pausedAt > 300 || this.phone.open);
      if (esc || (this.phone.open && this.input.pressed('KeyP'))) {
        if (closeReport()) { /* pod náhledem hlášení zůstává pauza */ }
        else if (this.phone.open && this.pauseAfterPhone) this.restorePauseFromPhone();
        else if (esc && this.phone.back()) { /* z aplikace na domovskou obrazovku telefonu */ }
        else if (this.phone.open) this.togglePhone(false);
        else if (this.settingsMenu.open) this.settingsMenu.close();
        else this.resumePaused();
      }
    }
    if ((this.covered = this.sceneHidden())) { /* velká mapa přes pauzu: plátno není vidět */ }
    else if (this.metro.scene) this.view.render(this.metro.scene, this.metro.camera);
    else if (this.interiors.scene) {
      this.captureLodgingView();
      this.view.render(this.interiors.scene, this.camera);
    }
    else {
      this.updateGroundPrints(0, Math.min(0.05, this.framePeriod / 1000), this.camera);
      this.renderCity();
    }
    this.input.endFrame();
    this.lastCpu = performance.now() - t0;
    if (this.debugOn) this.updateDebug(0);
  }

  /** světlo oblohy a Slunce na obláčky dechu a zrnka sněhu ve vzduchu: tolik, kolik ho dostane sníh pod nimi */
  private airLight(): THREE.Color {
    const { hemi, sun } = this.sky;
    this.airSky.copy(hemi.color).multiplyScalar(0.7).add(this.airSun.copy(hemi.groundColor).multiplyScalar(0.3)).multiplyScalar(0.9 * hemi.intensity / Math.PI);
    return this.airSky.add(this.airSun.copy(sun.color).multiplyScalar(sun.intensity * 0.45 / Math.PI));
  }

  /** stopy v záběru venku; v pauze a ve fotorežimu (`dt` 0) nové nevznikají, ale okno se dokreslí */
  updateGroundPrints(dt: number, real: number, camera: THREE.Camera): void {
    this.groundPrints.update(dt, real, camera.position, camera.getWorldDirection(this.viewDir));
  }

  /** Refresh the real exterior scene in the room window without changing the main outdoor pass. */
  private captureLodgingView(): void {
    this.interiors.captureCityView(this.renderer, this.scene, camera => {
      const dome = this.sky.dome.position.clone();
      const peopleCastShadow = this.people.mesh.castShadow;
      this.sky.dome.position.copy(camera.position);
      this.people.mesh.castShadow = false;
      this.city.weather.setViewCamera(camera.position);
      return () => {
        this.sky.dome.position.copy(dome);
        this.people.mesh.castShadow = peopleCastShadow;
        this.city.weather.setViewCamera(this.camera.position);
      };
    });
  }

  private zoomMini(step: 'in' | 'out' | 'cycle'): void {
    if (this.input.uiOpen || this.paused || this.photo.cameraMode || !this.outdoors) return;
    const miniZoom = stepMiniZoom(this.settings.miniZoom, step);
    if (miniZoom === this.settings.miniZoom) return;
    this.settings = { ...this.settings, miniZoom };
    this.maps.invalidateMini();
    this.storeSettings();
  }

  private handleGlobalKeys(): void {
    const inp = this.input;
    if (this.cellExercise.active && inp.pressed('Escape')) return;
    if (this.hud.dialogOpen) {
      for (const code of ['Escape', 'Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9']) if (inp.pressed(code)) this.hud.dialogKey(code);
      return;
    }
    if (this.attractions.lennon.isOpen) {
      if (inp.pressed('Escape')) this.attractions.onEscape();
      return;
    }
    if (inp.pressed('Escape')) {
      if (this.fps.open) { this.fps.toggle(false); return; }
      if (this.maps.bigOpen) this.toggleMap(false);
      else if (this.phone.open) { if (!this.phone.back()) this.togglePhone(false); }
      else if (this.photo.cameraMode) this.photo.toggle();
      else { this.setPaused(true); return; }
    }
    if (this.interiors.performance.active) return;
    if (inp.pressed('Equal') && !(inp.pressed('Digit1') && this.roads.traffic.manualControl)) this.zoomMini('in');
    if (inp.pressed('Minus')) this.zoomMini('out');
    if (inp.pressed('KeyM') && !this.phone.open) this.toggleMap();
    this.rideMode?.update();
    if (inp.pressed('KeyP') && !this.maps.bigOpen && !this.floodScenario.active) this.togglePhone();
    if (inp.pressed('KeyC') && !this.drone?.active && !this.bird && !inp.uiOpen && !this.floodScenario.active) {
      if (this.photo.cameraMode) this.photo.shoot();
      else this.photo.toggle(this.onboarding.photoTask ? null : undefined);
    }
    if (inp.pressed('KeyV') && !inp.uiOpen && !this.rig.photoEyes && !this.drone?.piloting && !this.bird && !(this.player.mode === 'vehicle' && this.vehicles.toggleEyes()) && (this.player.mode === 'foot' || this.funicularDuty.active)) this.rig.firstPerson = !this.rig.firstPerson;
    if (inp.pressed('KeyL') && !inp.uiOpen && !this.photo.cameraMode) this.fps.toggle(true);
    if (inp.pressed('F3')) { this.debugOn = !this.debugOn; this.debug.style.display = this.debugOn ? 'block' : 'none'; }
    if (inp.pressed('KeyH') && !inp.uiOpen && !this.drone?.piloting && !this.bird && !this.vehicles.canHorn && !this.floodScenario.active) { this.togglePhone(true); (document.querySelector('[data-a="help"]') as HTMLElement | null)?.click(); }
  }

  private toggleMap(force?: boolean): void {
    this.maps.toggleBig(force);
    // mapa otevřená z pauzy se zavře zpět do ní
    if (!this.maps.bigOpen && this.pauseAfterMap) {
      this.pauseAfterMap = false;
      this.pauseMenu.setVisible(true);
      document.querySelector<HTMLElement>('#pause [data-act="map"]')?.focus();
    }
    // trasa ze souhrnu zmizí se zavřením mapy
    if (!this.maps.bigOpen) { this.autoTrack = undefined; this.limiter.now(); }
    this.syncUi();
    this.syncTouch();
  }
  private togglePhone(force?: boolean): void {
    if (this.floodScenario?.active && force !== false) return;
    this.phone.toggle(force);
    // hledáček pod telefonem jen překáží: po fotce s průvodcem vede další krok rovnou do telefonu
    if (this.phone.open && this.photo.cameraMode) {
      this.photo.toggle();
      this.syncTouch();
    }
  }

  /** Esc/P v telefonu s nápovědou otevřeném z pauzy: zavře jen telefon a vrátí pauzu s fokusem na Nápovědu. */
  private restorePauseFromPhone(): void {
    this.pauseAfterPhone = false;
    this.phone.toggle(false);
    this.pauseMenu.setVisible(true);
    document.querySelector<HTMLElement>('#pause [data-act="help"]')?.focus();
    this.syncUi();
  }

  /** Dialog otevřený z telefonu: Esc vrátí telefon na původní místo, volba nebo Zavřít telefon zavřou. */
  private openPhoneDialog(open: (onClose?: (dismissed: boolean) => void) => void): void {
    if (!this.phone.open) { open(); return; }
    const suspended = this.phone.suspend();
    open((dismissed) => {
      if (!suspended) return;
      if (dismissed) this.phone.resume();
      else this.phone.discardSuspended();
    });
    if (suspended && !this.hud.dialogOpen) this.phone.discardSuspended();
  }

  private syncUi(dialog = this.hud.dialogOpen): void {
    const open = dialog || this.maps.bigOpen || this.phone.open || this.attractions.lennon.isOpen || this.fps.open;
    if (open) this.input.cancel('Space');
    this.input.uiOpen = open;
    if (open) this.input.unlock();
  }

  /** Dotyk hned podle mapy a UI, ať držená páčka po otevření mapy nevede postavu dál. */
  private syncTouch(): void {
    // Cvičení v cele zamyká hráče jako scénku; dotyk ale potřebuje tlačítko na rytmus (gamepad beze změny).
    const context = this.touchContext();
    // Při přípravě ulice se na plátně ještě drží poslední záběr metra.
    const ctx = context === 'foot' && this.autoScene === 'metro' ? 'hidden' : context;
    this.touch?.update({ ctx: ctx === 'ui' && this.cellExercise?.active && !this.input.uiOpen ? 'cell-exercise' : ctx, canE: this.offerKeys.e, canF: this.offerKeys.f, textE: this.offerButtons.e, textF: this.offerButtons.f, carAction: this.touchCarAction, canShoot: this.basketball.canShoot, canLand: this.airport.balloon.canRequestLanding,
      canSkipStop: this.transitSys.canSkipStop, canDecline: this.taxi.canDecline,
      camera: this.photo.cameraMode, canBoard: this.outdoors && !this.player.swimming && !this.player.skating && !this.player.godMode, skating: this.player.skating, skiing: !!this.skiing?.motion, bmxSite: this.bmx.atSite, holdE: this.holdsE, canView: this.canSwitchView(), mapOpen: this.maps.bigOpen,
      metroPause: !!this.metro.scene && this.player.mode === 'cutscene' && !this.input.uiOpen });
  }

  private resolveInteractions(sledOffer?: Interaction, skiOffer?: Interaction): void {
    if (this.cellExercise.active) { this.hud.setPrompt(null); this.offerKeys.e = this.offerKeys.f = false; return; }
    if (this.floodScenario?.active) { this.hud.setPrompt(null); this.offerKeys.e = this.offerKeys.f = false; return; }
    if (this.input.uiOpen || this.fading || this.drone?.piloting || this.bird || this.autoWatch.active) { this.hud.setPrompt(null); this.offerKeys.e = this.offerKeys.f = false; return; }
    const best: Partial<Record<'KeyE' | 'KeyF', Interaction>> = {};
    const better = (candidate: Interaction, current?: Interaction) => !current
      || (candidate.priority && !current.priority)
      || (candidate.priority === current.priority && candidate.dist < current.dist);
    // Během jízdy (i po zastavení) může hráč jen opustit sáně nebo běžky, ne např. nasednout na kolo.
    const riding = !!this.sledding.motion || !!this.skiing?.motion;
    if (sledOffer) best.KeyE = sledOffer;
    if (skiOffer) best.KeyE = skiOffer;
    const handsBusy = this.missions.handsBusy;
    if (!riding) for (const o of this.offers) if (!(handsBusy && o.key === 'KeyE') && better(o, best[o.key])) best[o.key] = o;
    this.offerKeys.e = !!best.KeyE;
    this.offerKeys.f = !!best.KeyF;
    const parts: string[] = [];
    const touch = this.input.touchMode;
    const footAction = touch && best.KeyE && this.touchContext() === 'foot';
    const text = (key: 'KeyE' | 'KeyF') => offerText(best[key], touch,
      touch ? (footAction && key === 'KeyE' ? t('touch.use') : key.slice(3)) : keyLabel(physical(this.input.bindings, key)));
    const e = text('KeyE'), f = text('KeyF');
    const car = this.touchCarAction = touch ? best.KeyF?.touchCar : undefined;
    this.offerButtons.e = e.button;
    this.offerButtons.f = f.button;
    if (e.prompt) parts.push(e.prompt);
    if (!this.photo.cameraMode && this.winterPark.showPrompt) parts.push(`<kbd>${keyLabel(this.winterPark.throwKey)}</kbd> ${t('winter.throw')}`);
    if (!car && f.prompt) parts.push(f.prompt);
    if (this.vehicles.canHorn && !this.input.touchMode) {
      // Jízda zmíní gamepad jen, když je připojený
      const pad = !this.rideMode || navigator.getGamepads?.().some(Boolean);
      parts.push(t(pad ? 'veh.horn.hint' : 'veh.horn.hintKey', { key: keyLabel(physical(this.input.bindings, 'KeyH')) }));
      if (this.vehicles.canHighBeam) parts.push(t('veh.beam.hint', { key: keyLabel(physical(this.input.bindings, 'KeyU')) }));
    }
    // Přes hledáček patří jen rozhodnutí při kontrole, ne zavřený obchod nebo trh za ním.
    const note = this.inspector.note ?? (this.photo.cameraMode || this.rideMode ? null : this.places.closedNote ?? nearbyMarketNotice(this, this.landmarks.market));
    // Výstup z auta nese jen ikona tlačítka (popisek pro čtečku), druhý nápis by ji opakoval.
    const prompts = car?.kind === 'enter' ? `<span class="offer offer-car-enter">${escapeHtml(car.prompt)}</span>`
      : parts.map(part => `<span class="offer">${part}</span>`).join(' ');
    this.hud.setPrompt(prompts || null, note);
    if (best.KeyE && this.input.pressed('KeyE')) best.KeyE.action();
    // E může zahájit přechod nebo změnit režim: F nesmí použít nabídku spočtenou před změnou.
    else if (best.KeyF && this.input.pressed('KeyF')) best.KeyF.action();
  }

  /** Mise, směna, závod nebo jiná činnost: průvodce prvním spuštěním při ní ustoupí. I ta, která v HUD zrovna nic neukazuje. */
  get occupied(): boolean {
    return this.hud.activity || this.working;
  }

  /** krok zakázky nebo cvičení, které hráč řídí držením E bez vlastní nabídky */
  private get holdsE(): boolean {
    const m = this.missions.current;
    return m?.objectives[m.step]?.kind === 'interactHold' || !!this.player.exercisePose || this.missions.handsBusy;
  }

  /** rozdělaná práce, mise nebo sport bez ohledu na to, co ukazuje HUD (závod aut má vlastní panel) */
  private get working(): boolean {
    return this.missions.busy() || !!this.jobs.shift || !!this.roads.courier.order || this.sport.active
      || this.fireCall.active || this.tow.isActive || this.technical.active || this.police.isActive || !!this.droneFlight
      || !!this.busDriver.shift || this.tramDriver.active || this.ferryDriver.active || this.funicularDuty.active || this.inspector.active;
  }

  private arrivedTripPoint: Waypoint | null = null;

  private updateHud(): void {
    if (!this.director) this.onboarding.update();
    this.hudContext.update();
    this.hud.setAlcohol(this.player.drunk, this.energyActive && this.hungover);
    this.hud.setEnergy(this.visibleEnergy);
    this.hud.setAlertness(this.energyActive ? caffeineAlertness(this.caffeine, this.time.abs) : 0);
    const minute = Math.floor(this.time.seconds / 60);
    if (minute !== this.lastMinute || this.time.date !== this.lastDate) {
      this.lastMinute = minute;
      this.lastDate = this.time.date;
      this.hud.setClock(this.time.format(), this.time.date);
      this.phone.setTime(this.time.format());
    }
    this.hud.setWeather(this.city.weather.icon, this.city.weather.label, Math.round(this.city.weather.temp));
    this.phone.syncHome();
    const duty = this.inspector.active, left = duty ? Infinity : this.economy.ticketMinutes;
    if (left !== this.lastTicketMinutes) {
      this.lastTicketMinutes = left;
      this.hud.setTicket(duty ? t('ticket.staff') : this.economy.ticketLabel());
    }
    const v = this.vehicles.current;
    this.hud.setSpeed(v || this.sledding.motion || this.skiing?.motion ? this.player.speed * 3.6 : null, this.roads.offences.speedLimit);
    if (!this.photo.cameraMode && !this.interiors.scene && !this.metro.scene) this.maps.drawMini();
    if (this.tableTennis?.active) {
      this.hud.setMission(this.tableTennis.panel());
      return;
    }
    this.hud.setBasketball(this.basketball.active ? this.basketball.panel() : this.ballSports.panel());
    const runningPanel = this.running.panel();
    this.hud.setRunning(runningPanel);
    if (runningPanel) { this.hud.setMission(''); return; }
    const racePanel = this.races?.panel();
    if (racePanel) { this.hud.setMission(racePanel); return; }
    if (this.vehicles.skydive.active) { this.hud.setMission(this.vehicles.skydive.status()); return; }
    if (this.streetChase?.active) { this.hud.setMission(this.streetChase.status()); return; }
    if (this.attractions.bungee.active) { this.hud.setMission(this.attractions.bungee.status()); return; }
    if (this.basketball.active || this.ballSports.active) { this.hud.setMission(''); return; } // stav zápasu ukazuje vlastní panel
    if (this.climbing.active) { this.hud.setMission(this.climbing.status()); return; }
    if (this.ladders.active) { this.hud.setMission(this.ladders.status()); return; }
    const panel = this.urnaExercise?.panel() ?? this.transitSys.cruises.sightseeing.panel() ?? this.missions.panel() ?? this.taxi.offerPanel();
    if (panel) {
      if (typeof panel === 'string') this.hud.setMission(panel);
      else this.hud.setOrder(panel);
      return;
    }
    const waterStatus = this.waterSports.status();
    if (waterStatus) { this.hud.setMission(waterStatus); return; }
    const wp = this.maps.waypoint;
    // vlastní řádek mise (taxi, směna tramvaje, závod lodí) nepřepisovat; uvnitř se vzdálenost k cíli nepočítá
    if (this.taxi.active || this.busDriver.shift || this.tramDriver.active || this.ferryDriver.active || this.funicularDuty.active || wp?.ownMission || !this.outdoors) return;
    if (wp) {
      const d = Math.hypot(wp.x - this.player.pos.x, wp.z - this.player.pos.z);
      // osobní cíl ukazuje panel navigace u minimapy; tady jen tam, kde trasa není, a cíl práce vždy
      if (this.maps.hideTripTarget(wp) || (!wp.quiet && !this.maps.missionPoint && this.roads.nav.panelActive)) this.hud.setMission('');
      else this.hud.setMission(wp.quiet ? wp.label : t('hud.mission', { label: wp.label, dist: fmtDist(d) }), true);
      const stopRadius = this.trip.stopArrivalRadius(wp);
      const tripTarget = this.maps.isTripTarget(wp);
      if (d < (wp.arrival ? DOOR_ARRIVAL : stopRadius ?? (tripTarget ? 10 : 15)) && (wp.arrival || !wp.keep) &&
          !this.maps.missionPoint && (!tripTarget || (wp !== this.arrivedTripPoint && this.player.mode !== 'transit'))) {
        const arrival = stopRadius !== undefined
          ? (this.onboarding.active ? t('trip.atStop') : t('trip.atStopDirections', { instruction: this.trip.instruction }))
          : t('hud.arrived', { label: wp.arrival ?? wp.label });
        this.hud.notify(arrival, 'good');
        if (tripTarget) this.arrivedTripPoint = wp;
        else this.maps.waypoint = null;
        this.hud.setMission('');
      }
    } else this.hud.setMission('');
  }

  private readonly loretaBells = new LoretaBells();
  private get loretaVolume(): number {
    const p = this.player.pos;
    const y = this.terrain.heightAt(...LORETA_CENTER) + 23;
    return this.outdoors ? loretaGain(Math.hypot(p.x - LORETA_CENTER[0], p.z - LORETA_CENTER[1], p.y - y)) : 0;
  }

  private onHour(h: number): void {
    if (this.director) return;
    if (loretaPlays(h) && this.time.minute === 0) this.loretaBells.strike(this.audio, this.loretaVolume);
    // orloj: průvod, zvonek a hláška jen v provozních hodinách (8–23 h, zdroj v orlojLogic.ORLOJ_HOURS)
    if (orlojShows(h)) {
      this.landmarks.strikeHour();
      if (this.outdoors && this.player.pos.distanceTo(this.landmarks.orlojPos) < 250) {
        this.hud.notify(t('ui.orloj', { hour: h }), 'info', 6000);
        this.audio.orlojChime(this.landmarks.orlojPos);
      }
    }
    const [hx, hz] = toLocal(50.0899, 14.3977);
    if (this.outdoors && !this.bird && Math.hypot(hx - this.player.pos.x, hz - this.player.pos.z) < 300 && h >= 7 && h <= 23) this.hud.notify(t('ui.guard'), 'info', 6000);
  }

  get outdoors(): boolean { return !this.interiors.scene && !this.metro.scene; }
  private get outdoorsOnFoot(): boolean { return this.player.mode === 'foot' && this.outdoors; }
  get awaitingFirstPhoto(): boolean { return this.onboarding.awaitingPhoto; }
  get canTravel(): boolean { return this.outdoorsOnFoot && !this.fading; }
  get canSwapRide(): boolean { return this.gameMode === 'ride' && this.outdoors && !this.fading; }
  refuseUnfit(): boolean {
    const reason = fitForWork({ level: this.energyActive ? this.energy.level : 100 }, this.alcohol);
    if (reason) this.hud.notify(t(reason), 'bad');
    return !!reason;
  }
  get cityPos(): { x: number; z: number } { return this.outdoors ? this.player.pos : this.safeSpot; }

  /** Pauza zobrazuje výsledek přímo v nabídce, ostatní volající používají HUD. */
  private saveManual(showHud = true): PauseSaveResult {
    if (this.temporary) {
      const message = this.temporaryNote ?? 'hero.trial.noSave';
      if (showHud) this.hud.notify(typeof message === 'function' ? message() : t(message), 'info');
      return message;
    }
    const ok = this.save(true);
    const key = ok ? 'ui.saved' : 'ui.saveFailed';
    if (showHud) this.hud.notify(t(key), ok ? 'good' : 'bad', ok ? undefined : 8000);
    if (ok && !showHud) {
      const time = savedClockText(lastSavedAt() ?? Date.now()); // skutečný pražský čas zápisu, ne hodiny simulace
      return () => t('ui.savedAt', { time });
    }
    return key;
  }
  private deleteSave(): void {
    if (this.temporary) return;
    this.saveDeleted = clearSave();
    this.autoSaveOff = true;
  }
  private restoringTaxi = false;
  private saveFailNoted = false;

  private worldWorkerCrash = false;
  private versionNotice?: VersionNotice;
  private readonly assetFailures = new Map<string, number>();

  private assetFailed(source: string): void {
    if (!this.started) return;
    const now = performance.now();
    const previous = this.assetFailures.get(source);
    this.assetFailures.set(source, now);
    if (previous !== undefined && now - previous <= 60_000) {
      if (this.versionNotice) this.versionNotice.checkAfterFailure();
      else this.startVersionNotice(undefined, true);
    }
  }

  private scheduleVersionNotice(): void {
    this.titleVersionTimer = window.setTimeout(() => {
      this.titleVersionTimer = 0;
      this.startVersionNotice();
    }, 15_000);
  }

  private startVersionNotice(intervalMs?: number, afterFailure = false): void {
    if (this.versionNotice || this.atTitle) return;
    const [, clientCommit] = buildId().split(' ');
    if (!clientCommit) return;
    this.versionNotice = new VersionNotice({
      clientCommit,
      intervalMs,
      afterFailure,
      placement: () => {
        if (this.crashed && this.worldWorkerCrash) {
          const parent = document.querySelector<HTMLElement>('#crash:not(.hidden) .menu-panel');
          return parent ? { parent, pause: true, canSave: this.canReloadWithSave() } : null;
        }
        const metroRide = !!this.metro.scene;
        if (!this.started || this.crashed || this.atTitle || this.director || this.fading || this.photoMode.active ||
            this.photo.cameraMode || this.onboarding.active || this.hud.dialogOpen || this.occupied ||
            this.autoWatch.active || (this.player.mode === 'cutscene' && !metroRide)) return null;
        const canSave = this.canReloadWithSave();
        const pause = document.querySelector<HTMLElement>('#pause:not(.hidden) .pause-panel');
        if (pause) {
          const riding = this.transitSys.riding;
          if (!this.temporary && !this.activeRules.flood && (riding || metroRide)) {
            return { parent: pause, pause: true, canSave,
              afterTransit: riding?.kind === 'tram' ? 'versionNotice.afterTram' : 'versionNotice.afterTransit' };
          }
          return { parent: pause, pause: true, canSave };
        }
        if (this.player.mode !== 'foot' || this.paused || this.input.uiOpen) return null;
        const hud = document.querySelector<HTMLElement>('#hud:not(.hidden)');
        return hud ? { parent: hud, pause: false, canSave } : null;
      },
      save: () => this.canReloadWithSave() && this.save(true),
    });
  }

  private canReloadWithSave(): boolean {
    return this.started && !this.atTitle && !this.temporary && !this.director && !this.restoringTaxi &&
      !this.activeRules.flood && !this.occupied && this.outdoorsOnFoot && this.player.onGround &&
      !this.player.swimming && !this.fading && !this.drone?.active;
  }

  /** uloží hru; mimo chůzi venku s polohou posledního místa pěšky venku pro načtení dlaždic */
  save(manual = false): boolean {
    // Pérákova zkušební relace a společná procházka jsou dočasné a nikdy nemění běžný slot.
    if (this.atTitle) return false;
    if (this.temporary || this.director) return true;
    if (!this.started || this.restoringTaxi || this.activeRules.flood || (this.autoSaveOff && !manual)) return false;
    const ok = manual && !this.activeRules.godMode ? this.trip.save((trip, money) => this.writeSave({ trip, money })) : this.writeSave();
    if (manual && ok) this.autoSaveOff = false;
    // automatické uložení selhalo (plné nebo vypnuté úložiště): upozornit jednou
    if (!ok && !manual && !this.saveFailNoted) { this.saveFailNoted = true; this.hud.notify(t('ui.saveFailed'), 'bad', 8000); }
    return ok;
  }

  private writeSave(reward?: { trip: ReturnType<Trip['serialize']>; money: number }): boolean {
    const fantaHall = this.places.saveFanta();
    const dock = this.ferryDriver.saveShore ?? this.transitSys.cruises.sightseeing.saveSpot;
    const taxiRide = this.taxi.saveRide();
    const courierSpot = this.roads.courier.saveSpot();
    const serviceSpot = this.roads.maintenance.saveSpot() ?? this.tow.saveSpot() ?? courierSpot;
    const balloon = this.airport.balloon.serialize();
    const bore = this.outdoors && !fantaHall && !dock ? this.player.bore : undefined;
    // Směna obnoví svůj vůz sama. Hráč pokračuje pěšky jako při výstupu F.
    const current = this.vehicles.current;
    const kind = current?.maintenance || current?.externalModel ? undefined : current?.kind;
    let s = this.safeSpot;
    const driven = this.outdoors && !bore ? drivenSaveSpot(this.collision, current) : undefined;
    if (balloon) {
      const { x, z } = balloon.state;
      s = { x, z, heading: balloon.heading, y: this.terrain.heightAt(x, z) };
    } else if (fantaHall) {
      const { x, z, heading } = FANTA_DOOR;
      s = { x, z, heading, y: this.collision.groundAt(x, z, s.y).y };
    } else if (dock) {
      s = dock;
    } else if (taxiRide) {
      const { x, y, z, h } = taxiRide.vehicle;
      s = { x, y, z, heading: h };
    } else if (serviceSpot) {
      s = serviceSpot;
    } else if (driven) {
      s = driven;
    } else if ((bore || this.outdoorsOnFoot) && Number.isFinite(this.player.pos.x + this.player.pos.y + this.player.pos.z)) {
      const { pos: { x, y, z }, heading } = this.player;
      s = { x, y, z, heading };
    }
    if (!bore && !balloon && !fantaHall && !taxiRide && !dock && !serviceSpot) s = bridgeSaveSpot(this.collision, s);
    this.tickEnergy();
    const savedEnergy = this.sleeping && this.time.abs < this.sleepReadyAt
      ? { ...this.energy, at: Math.max(this.energy.at, this.sleepReadyAt * 1000), rest: 'sleep' as const }
      : this.energy;
    const lodging = this.lodging.serialize();
    const auto = this.autoState ? { ...this.autoState, cursorMs: Math.max(this.autoState.cursorMs, this.energy.at || Date.now()) } : undefined;
    const data: Parameters<typeof writeSave>[0] = {
      godClock: this.god.snapshot(),
      energy: savedEnergy, alcohol: this.alcohol, caffeine: compactCaffeine(this.caffeine, this.time.abs), snack: this.snack.save(),
      skydive: this.vehicles.skydive.progress,
      jobs: { ...this.missions.saveJobs(this.roads.courier.stats), ...(taxiRide ? { taxiRide } : {}) },
      walkingShift: this.jobs.shift,
      skills: this.player.skills,
      tunnel: bore && !courierSpot ? { id: bore.id, vehicle: kind === 'car' || kind === 'van' || kind === 'taxi' ? kind : undefined } : undefined,
      ferry: this.ferryDriver.stats,
      pos: [s.x, s.z], height: s.y, lucky: this.places.lucky, heading: s.heading, money: this.economy.money,
      wallet: this.economy.walletForSave(reward?.money),
      purchases: { euroCents: this.economy.euroCents, museumPass: this.places.museumDesk.pass },
      tickets: this.economy.tickets, photos: [...this.photo.taken], time: { day: this.time.day, seconds: this.time.seconds },
      waypoint: this.savedWaypoint(),
      trafficFineWarningUsed: this.roads.trafficFineWarningUsed,
      faunaAtlas: this.faunaAtlas.serialize(),
      drone: this.drone?.serialize() ?? this.droneSave,
      driverPoints: this.roads.driverPoints.state,
      weather: this.city.weather.serialize(),
      attractions: this.attractions.serialize(),
      ownCar: this.ownCar.serialize(),
      streetRace: this.races?.serialize(),
      trip: this.trip.serialize(), onboarding: this.onboarding.serialize(), lodging,
      tow: this.tow.serialize(),
      municipal: this.interiors.municipal.serialize(),
      flat: this.flats.serialize(),
      fantaHall,
      look: this.player.look, sportRecords: this.sport.serialize(), skiRental: this.skiing ? this.skiing.serialize() : this.skiRental, auto,
      balloon,
      wanted: this.wanted.state,
      milestones: this.activeRules.godMode ? undefined : this.milestones.serialize(),
      law: this.activeRules.detentionCell ? this.custody.currentState : this.inactiveLaw.law,
      arrestPatrol: this.activeRules.detentionCell ? this.arrestPatrol.serialize() : this.inactiveLaw.arrestPatrol,
      ...reward,
    };
    const ok = writeSave(this.autoWatch?.active ? this.autoWatch.settle(data) : data);
    if (ok && auto) this.autoState = auto;
    return ok;
  }

  /** save z localStorage, zkontrolovaný (neplatná pole = začátek nové hry: Staroměstské nám., počáteční peníze) */
  static loadSave(): SaveData | null { return loadSave(); }

  /** automatické rozlišení; automatický prohlížeč ho nemá, snímky a měření by nebyly srovnatelné */
  private get autoScale(): boolean { return this.settings.autoResolution && !this.settings.autoQuality && !navigator.webdriver; }

  /** fotka vzniká z plátna, proto se při focení kreslí v plném rozlišení */
  private get photographing(): boolean { return this.photoMode?.active || !!this.photo?.cameraMode || !!this.drone?.photoPending; }
  private fullForPhoto = false;
  private applyResolution(): void {
    this.fullForPhoto = this.photographing;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, (this.fullForPhoto ? this.settings : this.graphics).pixelRatio) * (this.fullForPhoto ? 1 : this.resolution.scale));
  }

  /** Jednou za snímek: rozlišení se mění jen při běžném pohybu venku i uvnitř, ne při pauze, načítání a focení. */
  private adaptResolution(ms: number): void {
    if (!this.autoScale) return;
    // snímek na přelomu se kreslil v jiném rozlišení, do průměru nepatří
    if (this.photographing !== this.fullForPhoto) { this.applyResolution(); this.resolution.hold(); return; }
    if (!this.started || this.paused || this.fading || this.photographing || (isUltra(this.settings) && !this.view.ultra)) { this.resolution.hold(); return; }
    if (this.resolution.add(ms, 1000 / (this.settings.fpsLimit && this.settings.fpsLimit < 60 ? this.settings.fpsLimit : 60))) this.applyResolution();
  }

  /** nastavení, ze kterého Auto ubírá */
  private get autoBase(): Settings { return this.autoEconomy ? economyGraphics(this.settings) : this.settings; }

  /** co se právě kreslí: uložené nastavení, v režimu Auto bez ubraných detailů */
  get graphics(): Settings {
    const s = this.settings;
    return s.autoQuality ? { ...s, ...autoGraphics(this.autoBase, this.autoQuality.taken, window.devicePixelRatio) } : s;
  }

  /** Jednou za snímek v režimu Auto. Načítání, pauza, focení a první vteřiny po přesunu se neměří. */
  private adaptQuality(ms: number): void {
    // zapisuje se jen změna, ať si test může příznak vynutit
    const strained = this.settings.autoQuality && !this.photographing && this.autoQuality.strained;
    if (strained !== this.strained) slowFrame.active = this.strained = strained;
    if (!this.settings.autoQuality) return;
    if (this.autoUltra !== isUltra(this.settings)) { this.autoUltra = !this.autoUltra; this.autoQuality.forgetSpare(); }
    const photoChanged = this.photographing !== this.fullForPhoto;
    if (photoChanged) this.applyResolution();
    if (this.paused || document.hidden) { this.autoQuality.interrupt(); return; }
    if (photoChanged) { this.autoQuality.hold(); return; }
    const { x, z } = this.player.pos;
    if (Math.hypot(x - this.autoFrom.x, z - this.autoFrom.z) > 100) this.autoHeld = 3000;
    this.autoFrom = { x, z };
    this.autoHeld -= ms;
    // na stavbu vzdálených bloků se čeká jen chvíli: na slabém stroji trvá desítky sekund
    this.autoBuild = this.world.lodPending > 0 ? this.autoBuild + (this.started && !this.paused ? ms : 0) : 0;
    // na Ultru se čeká, jen dokud se opravdu připravuje, a nejvýš minutu (zaseknuté stahování)
    const loading = isUltra(this.settings) && (this.view.preparing || ultraMode.loading);
    this.autoWait = !loading ? 0 : this.started && !this.paused ? this.autoWait + ms : this.autoWait;
    if (this.autoHeld > 0 || !this.started || this.fading || this.photographing
      || (this.world.lodPending > 0 && this.autoBuild < AUTO_BUILD_MS) || (loading && this.autoWait < 60_000)) { this.autoQuality.hold(); return; }
    const scene = this.autoScene ?? 'city';
    if (this.lastAutoScene !== null && this.lastAutoScene !== scene) this.autoQuality.sceneChanged();
    this.lastAutoScene = scene;
    const outdoors = scene === 'city';
    // režim Boha drží vlastní posuvník chodců nad tím, co stupeň nastavil
    const changed = this.autoQuality.add(ms, this.lastCpu, this.autoBase, window.devicePixelRatio, outdoors);
    if (changed) { this.applyGraphics(); this.god.onSettingsChanged(); }
    this.rememberAuto(changed, outdoors);
  }

  /** co platí i pro příští spuštění: stupeň, úsporný základ; na dně nabídka Vysoké */
  private rememberAuto(changed: boolean, outdoors = true): void {
    let memory = rememberSteps(this.autoMemory, this.autoQuality.taken, changed, this.autoQuality.settled);
    if (this.autoQuality.stuck && isUltra(this.settings)) {
      if (!memory.economy || memory.good) memory = { ...memory, economy: true, good: 0 };
      // na dně nejdřív hned úsporný základ (jeden zásek), Vysokou nabídnout, až když nestačí ani ten
      if (this.autoLight) this.perfPrompt.offerHigh();
      else {
        // běh, ve kterém plný základ nestačil, se nepočítá mezi dobré
        this.autoLight = this.autoCounted = true;
        this.autoQuality.rebase();
        this.applyGraphics();
        this.god.onSettingsChanged();
      }
    } else if (outdoors && this.autoQuality.spare && this.autoEconomy && !this.autoCounted) {
      this.autoCounted = true;
      memory = goodRun(memory);
    }
    if (memory !== this.autoMemory) writeAutoMemory(safeStorage(), this.autoMemory = memory);
  }

  /** průlet benchmarku doporučil nový základ: stupně z dřívějška patří k jinému, Auto se učí znovu */
  relearnAuto(): void {
    this.autoLight = false;
    writeAutoMemory(safeStorage(), this.autoMemory = relearnSteps(this.autoQuality, this.autoMemory));
  }

  private deviceRatio = window.devicePixelRatio;
  /** Přesun mezi monitory nemusí změnit velikost okna v CSS pixelech. */
  private syncDeviceRatio(): void {
    const ratio = window.devicePixelRatio;
    if (ratio === this.deviceRatio) return;
    this.deviceRatio = ratio;
    this.applyResolution();
    this.autoQuality.wake();
  }

  private viewW = 0;
  private viewH = 0;
  private resize(): void {
    const w = window.innerWidth, h = window.innerHeight;
    // otočení (šířka a výška se prohodí) přestaví cíle vykreslování; lišta prohlížeče jen změní výšku
    if (this.viewW > 0 && (w > h) !== (this.viewW > this.viewH)) this.autoQuality.orient();
    this.viewW = w;
    this.viewH = h;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.metro.camera.aspect = this.camera.aspect;
    this.metro.camera.updateProjectionMatrix();
    this.syncDeviceRatio();
    this.renderer.setSize(w, h);
    if (this.maps.bigOpen) this.maps.drawBig();
  }

  private updateDebug(_dt: number): void {
    this.debugTimer -= 1;
    if (this.debugTimer > 0) return;
    this.debugTimer = 10;
    const q = this.settings.quality;
    this.debug.textContent = formatTelemetry(this.telemetrySnapshot(), `dlaždice ${this.world.tiles.size} (+${this.world.stats.loaded}/−${this.world.stats.unloaded})  LOD ${this.buildings.lodRegions}  kolize ${this.collision.segmentCount}  kvalita ${q}${this.paused ? '  ⏸' : ''}\npočasí ${this.city.weather.type} ${this.city.weather.temp.toFixed(0)} °C  lampy ${this.city.lamps.stats.historic + this.city.lamps.stats.modern}/${this.city.lamps.total}  chodci ${this.peds.count}`);
  }

  private telemetrySnapshot(): TelemetrySnapshot {
    const info = this.renderer.info;
    const p = this.player.pos;
    return {
      ...this.telemetry.frames.stats(),
      calls: info.render.calls - this.shadowRender.calls, triangles: info.render.triangles - this.shadowRender.triangles,
      geometries: info.memory.geometries, textures: info.memory.textures,
      pos: [p.x, p.y, p.z], mode: this.player.mode,
    };
  }

  // ---------- nastavení a pauza ----------
  get paused(): boolean { return this.atTitle || this.photoMode.active || this.pauseMenu.open || this.settingsMenu.open || this.lookMenu.open; }

  setPaused(on: boolean): void {
    if (on === this.pauseMenu.open) return;
    if (on) {
      this.god.camera?.suspend();
      if (this.heroTrial) this.input.cancel('Space');
      this.pausedAt = performance.now();
      this.framesBeforeStop = this.telemetry.frames.stats();
      this.input.unlock();
      this.pauseMenu.show();
      this.audio.stopEngine();
      this.audio.stopSirens();
      this.audio.stopIncidentSounds();
    } else {
      this.settingsMenu.close();
      this.lookMenu.close();
      this.pauseMenu.hide();
      if (!this.atTitle) this.god.camera?.resume();
    }
    this.clockDelta();
    this.syncTouch();
  }

  private retrySpectatorStreet(): void {
    if (!this.spectatorReturn) return;
    this.restoreSpectatorStreet();
    this.world.retryAround();
  }

  private resumePaused(): void {
    this.retrySpectatorStreet();
    this.setPaused(false);
  }

  /** otevře nastavení (z pauzy, z telefonu i z úvodní obrazovky) */
  openSettings(graphicsDetails = false): void {
    const opener = document.activeElement as HTMLElement | null;
    const fromPause = this.pauseMenu.open && !this.pauseAfterPhone;
    const fromPhone = this.phone.suspend();
    this.input.unlock();
    this.pauseMenu.setVisible(false);
    this.settingsMenu.show(() => {
      if (fromPause) this.pauseMenu.setVisible(true);
      if (fromPhone) this.phone.resume();
      else if (fromPause) document.querySelector<HTMLElement>('#pause [data-act="settings"]')?.focus();
      else opener?.focus();
      this.clockDelta();
    }, graphicsDetails);
  }

  /** otevře vzhled postavy (z pauzy, z telefonu i z úvodní obrazovky); Esc zavírá samo menu */
  openLook(tab?: 'clothes'): void {
    const opener = document.activeElement as HTMLElement | null;
    const fromPause = this.pauseMenu.open && !this.pauseAfterPhone;
    const fromPhone = this.phone.suspend();
    this.input.unlock();
    this.pauseMenu.setVisible(false);
    this.lookMenu.show(() => {
      if (fromPause) this.pauseMenu.setVisible(true);
      if (fromPhone) this.phone.resume();
      else opener?.focus();
      this.clockDelta();
    }, tab);
  }

  recovery?: { keep: () => void; lower: () => void; defer: () => void };

  /** Minulý běh se nepovedl nebo náhle skončil: tento start použije nižší úroveň (`nextStart`). */
  private lowerFailedStart(recommended: Quality, mobile: boolean): void {
    if (!this.startGuard) return;
    const store = safeStorage(), level = guardedLevel(this.settings);
    const deferred = mobile && takeDeferred(level);
    const ended = mobile && endedMobileRun(store, this.endedRuns, level, deferred);
    const failure = takeFailure(store, this.endedRuns);
    if (mobile && (failure?.state === 'running' || (!failure && deferred))) {
      if (store && level && ended && (!failure || (failure.level === level && !failure.own))) {
        const choice = recoveryChoice(store, level);
        if (choice) this.recovery = {
          keep: choice.keep,
          defer: () => deferRecovery(level),
          lower: () => {
            if (guardedLevel(this.settings) !== level) return;
            this.setSettings({ ...applyPreset(this.settings, choice.lower), qualityChosen: true, autoQuality: false });
          },
        };
      }
      return;
    }
    const { lowering: lowered, falls } = nextStart(this.settings, failure, readFalls(store), recommended, Date.now());
    saveFalls(store, falls);
    if (!lowered) return;
    if (failure && lowered.own?.ultraEffects) this.ultraFell = { hold: !!falls.hold };
    this.loweredStart = this.askQuality ? unsavedLowering(lowered, this.settings) : lowered;
    this.settings = lowered.settings;
    if (!this.loweredStart.own) this.storeSettings();
  }

  /** uloží nastavení; grafiku sníženou jen pro toto spuštění nahradí uloženou volbou hráče */
  private storeSettings(): void { if (!this.askQuality && !this.director) this.settingsStored = saveSettings(safeStorage(), this.ownSettings); }
  /** poslední zápis nastavení prošel; editor vzhledu jinak varuje, že se podoba ztratí */
  private settingsStored = true;
  /** nastavení hráče bez dočasného snížení */
  get ownSettings(): Settings { return settingsToSave(this.settings, this.loweredStart); }

  /** stejné pravidlo jako telefon a mapa: otevřený panel uvolní myš a zastaví pohyb postavy */
  panelChanged(): void { this.syncUi(); }

  /** průlet s doporučením grafiky přímo ve městě; postavu z auta ani z interiéru nepřenáší */
  async runFlight(): Promise<void> {
    if (this.director || !this.started) return;
    // i odmítnutý průlet ze startu: volba grafiky už proběhla a nastavení se má zase ukládat
    this.askQuality = false;
    // z rozdělané práce by kamera postavu odnesla a skok hodin by jí zkazil termíny
    if (!this.canTravel || this.custody.hasPendingCase || this.missions.busy() || this.jobs.shift || this.taxi.active || this.roads.courier.order
      || this.fireCall.active || this.tow.isActive || this.sport.active || this.autoWatch.active || this.droneState) { this.hud.notify(t('flight.unfit'), 'bad', 8000); return; }
    // z Telefon → Nastavení by se po zavření nastavení telefon vrátil a zůstal přes celý průlet;
    // zahodit ho před `setPaused`, které po Pauza → Nápověda zavírá nastavení samo
    this.phone.discardSuspended();
    this.setPaused(false);
    this.settingsMenu.close();
    // zavřená karta uprostřed letu nepřijde o postup: během něj se neukládá
    this.save();
    try {
      const { startFlight } = await loadLate(() => import('../benchmark/flight'));
      startFlight(this);
    } catch {
      this.hud.notify(t('ui.lateLoadFailed'), 'bad');
    }
  }

  /** stav před průletem; vrácená funkce obnoví polohu, čas, počasí i nastavení */
  beginFlight(): () => void {
    const p = this.player, time = this.time, settings = this.settings, weather = this.city.weather.snapshot();
    const { x, y, z } = p.pos, heading = p.heading, { yaw, pitch } = this.rig, { live, day, seconds } = time;
    this.input.unlock();
    return () => {
      weather();
      if (live) time.resumeLive(); else { time.day = day; time.seconds = seconds; }
      this.setSettings(settings);
      p.avatar.root.visible = true;
      p.spawn(x, z, heading, y);
      this.rig.yaw = yaw;
      this.rig.pitch = pitch;
    };
  }

  setSettings(s: Settings): void {
    // grafiku změnil člověk: pády Ultra se počítají znovu
    if (this.startGuard && !this.director && s.qualityChosen && JSON.stringify(graphicsOf(s)) !== JSON.stringify(graphicsOf(this.settings))) saveFalls(safeStorage(), NO_FALLS);
    const language = this.settings.language;
    this.settings = s.language === language ? s : { ...s, language };
    this.storeSettings();
    this.applySettings();
    if (s.language !== language) void requestLanguage(s.language);
  }

  /** Výslovný souhlas se samostatným životem; bez uložení se nic nezmění. */
  setAutoModeEnabled(enabled: boolean): boolean {
    if (!this.started || !modeRules[this.gameMode].autoLife) return false;
    if ((this.autoState?.enabled === true) === enabled) return true;
    return this.changeAuto({ enabled });
  }

  setAutoPrefs(prefs: AutoPrefs): boolean {
    return this.started && modeRules[this.gameMode].autoLife && this.changeAuto({ prefs });
  }

  private changeAuto(change: Partial<Pick<AutoSaveState, 'enabled' | 'prefs'>>): boolean {
    this.tickEnergy();
    const previous = this.autoState, now = Date.now();
    const base: AutoSaveState = previous ?? { version: 1, enabled: false, cursorMs: now, seed: autoSeed(now, this.player.pos.x, this.player.pos.z),
      decision: 0, spentCents: 0, usedOpportunityIds: [], active: null, diary: [] };
    this.autoState = { ...base, prefs: base.prefs ?? DEFAULT_PREFS, ...change, cursorMs: Math.max(base.cursorMs, now), active: null };
    if (this.save()) return true;
    this.autoState = previous;
    this.hud.notify(t('auto.saveFailed'), 'bad', 8000);
    return false;
  }

  /** promítne nastavení do rendereru, kamery, zvuku a systémů */
  applySettings(): void {
    const s = this.settings;
    if (s.quality !== this.trailQuality) trail.add('quality', this.trailQuality = s.quality);
    // se stropem 30 by Auto rezervu nepoznalo; od 60 ji pozná a strop šetří baterii
    this.limiter.limit = s.autoQuality && s.fpsLimit < 60 ? 0 : s.fpsLimit;
    if (!this.autoScale) this.resolution.reset();
    if (!s.autoQuality) {
      this.autoQuality.reset();
      this.autoLight = false;
      // průlet benchmarku vypíná Auto jen na svou dobu (director), naučené stupně zůstávají
      const memory = this.director ? this.autoMemory : forgetSteps(this.autoMemory);
      if (memory !== this.autoMemory) writeAutoMemory(safeStorage(), this.autoMemory = memory);
    } else if (this.director) {
      // Auto se vrací po průletu: relace pokračuje s naučenými stupni, jinak by je po ustálení přepsal prázdný seznam
      this.autoLight = this.autoMemory.economy;
      resumeSteps(this.autoQuality, this.autoMemory);
    }
    this.applyGraphics();
    // nízká kvalita zůstává u jednoduché postavy; vlastní nastavení se pozná podle stínů, které nízká nemá
    setLightPlayer(!isUltra(s) && (s.quality === 'medium' || s.quality === 'high' || (s.quality === 'custom' && s.shadows)));
    setPeopleShade(!isUltra(s));
    setCarShaped(!isUltra(s) && s.quality !== 'low');
    // před spuštěním naráz při načítání; za běhu ji po kouskách dopočítá `TrafficRender`
    if (!this.started) prepareCarShape(Infinity);
    setHeadlightShaders(isUltra(s));
    this.startGuard?.begin(guardedLevel(s), isTemporary(s, this.loweredStart) ? guardedLevel({ ...s, ...this.loweredStart.own }) : null);
    // stránka otevřená na pozadí: skrytou kartu smí prohlížeč ukončit, značka platí až od návratu
    if (document.hidden) this.startGuard?.away(true);
    this.camera.fov = s.fov;
    this.camera.updateProjectionMatrix();
    this.rig.sensitivity = s.mouseSensitivity;
    this.input.bindings = s.bindings;
    this.hud.setHelpKeys(this.input.bindings);
    this.rig.invertY = s.invertY;
    this.rig.reducedMotion = s.reducedMotion;
    this.rig.centered = s.cameraSide === 'center';
    this.rig.shotsAllowed = s.cameraShots;
    document.body.classList.toggle('calm-fatigue', s.reducedMotion || s.reduceFatigueEffects);
    document.body.classList.toggle('large-text', s.largeText);
    document.body.classList.toggle('calm-motion', s.reducedMotion);
    applyAccessibleColors(s);
    if (this.maps.bigOpen) this.maps.drawBig();
    this.audio.muted = s.muted;
    if (s.muted) { this.audio.stopEngine(); this.audio.stopSirens(); }
    this.audio.volumes = { effects: effectiveVolume(s.volume, 'effects'), ambient: effectiveVolume(s.volume, 'ambient'), voice: effectiveVolume(s.volume, 'voice') };
    this.audio.captions.enabled = this.started && s.soundCaptions;
    if (!s.soundCaptions) this.soundCaptionHud.hide();
    this.landmarks.market?.setFew(s.quality === 'low');
    this.city.realWeather = s.weather === 'real' && liveDataAllowed();
    this.god.onSettingsChanged();
    this.phone.refresh();
  }

  /** grafická část nastavení; v režimu Auto se volá i za běhu při každém stupni */
  private applyGraphics(): void {
    const s = this.settings, g = this.graphics;
    // Stíny, které vypnulo jen Auto, se schovají silou 0: stínový průchod odpadne a shadery se nepřekládají.
    const hidden = !g.shadows && s.shadows;
    this.renderer.shadowMap.enabled = g.shadows || hidden;
    this.sky.shadowsHidden = hidden;
    this.applyResolution();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.view.setUltra(isUltra(s), () => ({
      scene: this.scene, camera: this.camera, sky: this.sky, weather: this.city.weather,
      state: () => {
        const p = this.camera.position, ground = this.terrain.heightAt(p.x, p.z), w = this.city.weather;
        return { hour: this.time.hours, month: this.time.date.getMonth() + 1, day: this.time.date.getDate(), night: this.sky.night, lamps: this.city.lamps.on.value, sunVisible: w.sunVisible, height: p.y - ground, ground, gloom: Math.max(w.p.rain, w.p.cloud ** 3, w.p.fog), rain: w.p.rain, snowfall: w.p.snow, snow: w.snowCover, tunnel: tunnelAhead.value };
      },
    }), g.ultraOff);
    ultraMode.set(isUltra(s), g.ultraOff);
    const sun = this.sky.sun;
    sun.castShadow = g.shadows || hidden;
    this.sky.setShadowRange(g.shadowRange);
    this.sharpness.set(g.textureSharpness);
    // bez stínů mapu hned uvolníme, po zapnutí vznikne znovu
    if (!g.shadows || sun.shadow.mapSize.x !== g.shadowMapSize) {
      sun.shadow.mapSize.set(g.shadowMapSize, g.shadowMapSize);
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
    }
    this.peds.density = g.pedDensity;
    this.lodBase = lodScale(g.drawDistance);
    // střechy IPR podle nastavení (#886); worker přestaví jen dotčené dlaždice
    this.world.roofDetail = g.roofDetail;
    this.buildings.economy = !!g.houseEconomy;
    this.city.lamps.quality = g.lampDetail;
    this.city.weather.particleDensity = g.particles;
    // hustota stromů: zkrácení počtu instancí v každém chunku
    for (const ch of this.trees.children) setTreeDensity(ch, g.treeDensity);
    this.cullTimer = 0;
    for (const f of this.settingsChanged) f(g);
  }

  /** přepnutí jazyka za běhu: překreslí HUD, telefon, otevřená menu a mapu (bez reloadu) */
  private onLanguage(): void {
    this.lastMinute = this.lastTicketMinutes = -1;
    // HUD hned (i v pauze, kdy se snímek neaktualizuje)
    if (this.started) this.updateHud();
    this.drone?.refreshHud();
    this.hud.setMoney(this.economy.money);
    this.hud.setPrompt(null);
    this.phone.refresh();
    this.pauseMenu.refresh();
    this.settingsMenu.refresh();
    this.lookMenu.refresh();
    this.touch?.relabel();
    if (this.maps.bigOpen) this.maps.drawBig();
  }

  /** Nabídka tlačítka s okem: musí platit přesně tehdy, kdy pohled přepne klávesa V. */
  private canSwitchView(): boolean {
    if (this.drone?.piloting) return true; // dron si klávesou V přepíná vlastní pohledy
    const v = this.vehicles.current;
    return canSwitchView({
      mode: this.player.mode,
      performanceActive: this.interiors.performance.active,
      riding: !!this.transitSys.riding,
      funicularDutyActive: this.funicularDuty.active,
      eyeVehicle: !!v && (!!v.carSpec || hasEyeView(v.kind)),
    });
  }

  private touchContext(): TouchContext {
    // telefon otevřený z pauzy (nápověda) potřebuje na dotyku svůj křížek, jinak z něj nevede cesta zpět
    const paused = this.paused && !(this.phone?.open && this.pauseAfterPhone);
    if (!this.started || paused) return 'hidden';
    return resolveTouchContext({
      started: this.started,
      paused,
      dronePiloting: !!this.drone?.piloting,
      birdFlying: !!this.bird,
      uiOpen: !!this.input?.uiOpen,
      boxingControlsActive: !!this.interiors?.boxingControlsActive,
      bmxRiding: !!this.bmx?.riding,
      boardRiding: !!this.skateboard?.motion,
      tableTennisActive: !!this.tableTennis?.active,
      basketballActive: !!this.basketball?.active,
      ballSportsActive: !!this.ballSports?.active,
      ladderActive: !!this.ladders?.active,
      mode: this.player?.mode ?? 'foot',
      vehicleKind: this.vehicles?.current?.kind,
      tramDriverActive: !!this.tramDriver?.active,
      busDriverShift: !!this.busDriver?.shift,
      funicularDutyActive: !!this.funicularDuty?.active,
      ferryDriverActive: !!this.ferryDriver?.active,
      balloonActive: !!this.airport?.balloon?.active,
      bungeeActive: !!this.attractions?.bungee?.active,
      sightseeingVoyage: !!this.transitSys?.cruises?.sightseeing?.voyage,
      performanceActive: !!this.interiors?.performance?.active || !!this.riverBeach?.resting || !!this.attractions?.helicopter?.active,
    });
  }
}

/** Platný vlastní cíl má přednost. Neplatný nebo chybějící cíl nechá značku odtahu, jinak ji smaže. */
export function waypointAfterLoad(restored: Waypoint | null, towActive: boolean, current: Waypoint | null): Waypoint | null {
  if (restored) return restored;
  return towActive ? current : null;
}
