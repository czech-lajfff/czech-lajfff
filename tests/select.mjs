// Výběr prohlížečových kontrol podle změny (#260): oblasti zdrojů → skripty v tests/dev a tests/e2e.
// Použití: node tests/select.mjs [základ=origin/main]  → vypíše skripty pro rozdíl proti základu (po řádcích)
//          import { selectTests } from './select.mjs' → selectTests(['src/roads/Traffic.ts', …])
// Vybírá krátké kontroly (do pár minut na Mese). Dlouhé (roads, emergency, transit, golden) běží v nočních testech
// a ručně; tady jen u změny přímo jejich oblasti (pravidla s `long`).
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

/** smoke a dotyk jdou vždy: start hry, ovládání, chyby v konzoli */
export const ALWAYS = ['tests/e2e/smoke.mjs'];

/** [vzor cesty, skripty]; vzor = začátek cesty nebo RegExp */
export const RULES = [
  [/^src\/transit\/(FunicularDuty|funicularDutyLogic|funicularTrack|funicularHalls|funicularPlatforms)\.ts$/, ['tests/dev/funicular-duty.mjs']],
  [/^src\/transit\/TramDriver\.ts$/, ['tests/dev/tram-driver.mjs', 'tests/dev/tram-shift-rating.mjs']],
  [/^src\/transit\/(tram(Track|Seat|Sections)\.ts|tramShifts\.json)$/, ['tests/dev/tram-bend.mjs']],
  [/^src\/activities\/(TaxiDuty|taxiDutyLogic)\.ts$/, ['tests/dev/taxi-duty.mjs']],
  [/^src\/activities\/opening(Hours|Doors|Text)\.ts$/, ['tests/dev/opening-hours.mjs']],
  [/^src\/activities\/(groceryHours|openingDoors|openingText)\.ts$/, ['tests/dev/map-groceries.mjs']],
  [/^src\/ui\/((Maps|mapGrid|mapSymbols|mapLegend)\.ts|map\.css)$/, ['tests/dev/map-services.mjs', 'tests/dev/map-groceries.mjs']],
  [/^src\/ui\/mapServices\.ts$/, ['tests/dev/map-services.mjs']],
  [/^src\/(ui\/((LookMenu|LookPreview|lookView)\.ts|look\.css)|player\/(lookHistory|playerLook)\.ts)$/, ['tests/dev/look.mjs', 'tests/dev/look-editor.mjs', 'tests/dev/look-phone.mjs']],
  [/^src\/(main\.ts|core\/Game\.ts|ui\/(TitleScreen|titleModes|titleTransition)\.ts)$/, ['tests/dev/title.mjs', 'tests/dev/title-flight.mjs']],
  [/^src\/modes\/god/, ['tests/dev/godmode.mjs']],
  [/^src\/(modes\/god|roads\/(Traffic|trafficLogic|RoadSystem)|transit\/Transit|city\/Pedestrians)/, ['tests/dev/god-traffic.mjs']],
  [/^src\/(ui\/(TitleScreen|HeroBriefing)\.ts|ui\/heroBriefing\.css|modes\/heroSchedule\.ts|i18n\/strings\/hero\.ts)$|^docs\/visuals\/perak-1-silueta\.svg$/, ['tests/dev/title.mjs', 'tests/dev/hero-briefing.mjs']],
  // sdílené systémy: krátká zlatá cesta (interiér a zpět, aplikace v telefonu, mosty, jízda autem)
  [/^src\/(world\/(Collision|Bridges|bridge\w*|river\w*)|player\/CameraRig|core\/Game|ui\/(HUD|[Pp]hone\w*)|interiors\/\w+|roads\/\w+)\.m?ts$/, ['tests/dev/shared-path.mjs']],
  [/^src\/modes\/(GodCharacters|golemGeometry|manifestationLogic)\.ts$|^src\/(world\/(Landmarks|charlesStatues|monumentModels)|city\/Pedestrians|roads\/(Traffic|trafficLogic)|core\/Game|i18n\/strings\/god)\.ts$/, ['tests/dev/god-characters.mjs']],
  [/^src\/multiplayer\/|^server\/spolu\//, ['tests/dev/spolu.mjs']],
  [/^src\/physics\//, ['tests/dev/props2.mjs']],
  [/^src\/transit\/([Ii]nspector\w*|CabinPeople)\.ts$/, ['tests/dev/inspector.mjs']],
  [/^src\/activities\/waste/, ['tests/dev/waste.mjs', 'tests/dev/waste-traffic.mjs']],
  [/^src\/racing\//, ['tests/dev/night-race.mjs']],
  [/^src\/sports\/(StreetChase|chaseLogic)\.ts$/, ['tests/dev/street-chase.mjs']],
  [/^src\/world\/(josefovSynagogues|jewishTownHallClock)\.ts$/, ['tests/dev/josefov-models.mjs']],
  [/^src\/missions\/(PoliceCheck|pursuitLogic)\.ts$/, ['tests/dev/mission-police.mjs']],
  [/^src\/vehicles\/(Vehicles|roadPhysics|carSpecs)\.ts$/, ['tests/dev/vehicle-dynamics.mjs']],
  [/^src\/(attractions\/[Bb]ungee\w*|physics\/bungeeRope)\.ts$/, ['tests/dev/bungee.mjs']],
  [/^src\/law\//, ['tests/dev/brawl.mjs', 'tests/dev/law.mjs', 'tests/dev/law-patrol.mjs', 'tests/dev/law-patrol-escape.mjs', 'tests/dev/law-patrol-chase.mjs', 'tests/dev/law-custody-save.mjs', 'tests/dev/law-court.mjs']],
  [/^src\/(sports\/[Bb]asketball|data\/basketballCourts|city\/(PitchFurniture|pitchModels))/, ['tests/dev/basketball.mjs']],
  [/^src\/climb\//, ['tests/dev/ladders.mjs']],
  [/^src\/player\/(Skiing|skiMotion|skiModel|skiSurface|skiLane|skiFigure)\.ts$/, ['tests/dev/cross-country-skiing.mjs']],
  [/^src\/(sports\/[Cc]limbing|world\/ClimbingWall|data\/climbingSites)/, ['tests/dev/climbing.mjs']],
  [/^src\/(sports\/(RunningRoutes|runningLogic|SportSession)|missions\/sportRun|save\/sportRecords)\.ts$/, ['tests/dev/running-routes.mjs']],
  [/^src\/(missions\/(PoliceCheck|PoliceIntersection|policeIntersectionLogic)|roads\/(Traffic|TrafficRender|trafficLogic)|city\/Pedestrians|transit\/Transit|player\/(Avatar|avatarPose)|core\/Game|ui\/(HUD|style)|i18n\/strings\/(mobility|transit))\.ts$|^index\.html$/, ['tests/dev/police-intersection.mjs']],
  [/^src\/(activities\/(TaxiJob|TaxiStands|taxi)|data\/taxiStands)/, ['tests/dev/taxi-stands.mjs', 'tests/dev/taxi-dispatch.mjs']],
  [/^src\/(activities\/(Milestones|milestoneLogic|jobs\/Jobs)|i18n\/strings\/progression)\.ts$/, ['tests/dev/milestones.mjs']],
  [/^src\/(law\/|interiors\/(Interiors|policeStation)\.ts|save\/(Save|custodyLedger)\.ts|activities\/jobs\/(Jobs|shift)\.ts|core\/Game\.ts|i18n\/strings\/(city|mobility)\.ts)/, ['tests/dev/law.mjs']],
  [/^src\/ui\/(style\.css|a11yColors\.css|FlightHud\.ts)$|^src\/roads\/Navigation\.ts$/, ['tests/dev/hud-contrast.mjs']],
  [/^src\/(ui\/(a11y|Menus|Phone|HUD|LookMenu|style)|core\/Input|settings\/Settings)|^index\.html$/, ['tests/dev/a11y.mjs']],
  [/^src\/(attractions\/(holesovice\w*|RiverBeach|riverBeachLogic|HelicopterTour|helicopterLogic)|vehicles\/(helicopterModel|ultra\/helicopterShell)|world\/(grebovka|landmarkFloors|vineyards)|i18n\/strings\/leisure)\.ts$/, ['tests/dev/leisure.mjs']],
  [/^src\/attractions\/(TrojaSlalom|slalomLogic)\.ts$/, ['tests/dev/troja-slalom.mjs']],
  [/^src\/(ui\/(TouchControls|touchLogic)|vehicles\/boatView)\.ts$/, ['tests/dev/touch-view.mjs']],
  [/^src\/(core|ui|i18n|save)\//, ['tests/e2e/touch.mjs', 'tests/dev/state-guards.mjs', 'tests/dev/save.mjs']],
  [/^src\/(core\/Game|ui\/LookMenu|activities\/Economy|attractions\/(Zoo|Lennon)|physics\/PhysicsProps)\.ts$/, ['tests/dev/hrac-hud.mjs']],
  [/^src\/(core\/(Game|Input)|attractions\/(Zoo|Lennon)|physics\/PhysicsProps)\.ts$/, ['tests/dev/hrac-ovladani.mjs']],
  [/^src\/(audio\/|city\/([Aa]mbience\w*|soundscape)\.ts)|^public\/data\/audio\//, ['tests/dev/sound-captions.mjs', 'tests/dev/soundscape.mjs']],
  [/^src\/(ui\/(ReportScreen|CrashScreen|Menus)|core\/diagnostics)\.ts$/, ['tests/dev/report-bug.mjs']],
  [/^src\/(ui|settings)\/graphicsParts\.ts$/, ['tests/dev/graphics-menu.mjs']],
  [/^(src\/ui\/(QualityChoice\.ts|qualityChoice\.css)|src\/settings\/startChoice\.ts)$/, ['tests/dev/quality-choice.mjs']],
  [/^src\/benchmark\//, ['tests/dev/flight.mjs']],
  [/^src\/render\/textureSharpness\.ts$/, ['tests/dev/graphics-options.mjs']],
  [/^src\/i18n\//, ['tests/dev/i18n.mjs']],
  [/^src\/core\/GameTime\.ts$/, ['tests/dev/real-time.mjs']],
  [/^src\/(attractions\/(Marathon|marathonLogic)\.ts|data\/marathonRoute\.json)$/, ['tests/dev/marathon.mjs']],
  [/^src\/attractions\/marathonCrowd\.ts$/, ['tests/dev/marathon.mjs', 'tests/dev/marathon-crowd.mjs']],
  [/^src\/attractions\/marathonGate\.ts$/, ['tests/dev/marathon.mjs', 'tests/dev/marathon-gate.mjs']],
  [/^src\/city\/(Weather|realWeather|weatherFeed|weatherModel)\.ts$/, ['tests/dev/real-weather.mjs']],
  [/^src\/(interiors\/(cityView|lodgingRooms|hotelRoom)|city\/(PedRender|pedLogic))\.ts$/, ['tests/dev/lodging-travel.mjs']],
  [/^src\/city\/(Pedestrians|pedLogic|crowdPlaces)\.ts$/, ['tests/dev/squares.mjs', 'tests/dev/crowd-places.mjs']],
  [/^src\/(city\/(Talk|talkLogic|Pedestrians|TourWalkers|tourGroups)|activities\/Activities|i18n\/strings\/city)\.ts$/, ['tests/dev/talk.mjs']],
  [/^src\/people\/|^src\/(city\/(Pedestrians|PedRender|TourWalkers|tourGroups)|player\/(Avatar|avatarPose|avatarRig))\.ts$/, ['tests/dev/people.mjs']],
  [/^src\/(people\/(VehiclePeople|vehiclePeopleLogic)|vehicles\/cockpit)\.ts$/, ['tests/dev/vehicle-occupants.mjs']],
  [/^src\/(attractions\/(crowd|Fountain|NewYear|Zoo)|activities\/Activities|missions\/(RoadMissions|MissionRunner)|vehicles\/Vehicles)\.ts$/, ['tests/dev/people.mjs']],
  [/^src\/city\/(StreetFurniture|furnitureModels)\.ts$/, ['tests/dev/furniture.mjs']],
  [/^src\/(sports\/ball\/|data\/ballPitches|city\/PitchFurniture)/, ['tests/dev/ball-sports.mjs']],
  [/^src\/sports\/(TableTennis|tableTennisLogic)\.ts$/, ['tests/dev/table-tennis.mjs']],
  [/^src\/city\/(insects|nutriaSites)\.ts$/, ['tests/dev/fauna-insects.mjs']],
  [/^src\/city\/(SeatedPeople|seatLogic)\.ts$/, ['tests/dev/seated.mjs']],
  [/^src\/(city\/(StreetCameras|cameraHackLogic)|ui\/phoneHacking)\.ts$/, ['tests/dev/hacking-cameras.mjs']],
  [/^src\/roads\/(roadGeometry|RoadMeshes|workerRoads)\.ts$/, ['tests/dev/ground-spots.mjs']],
  [/^src\/roads\/(StreetSigns|signs|signModels)\.ts$/, ['tests/dev/signs.mjs']],
  [/^src\/missions\/(ServiceDuty|serviceDutyLogic|FireCall|AmbulanceJob|PoliceCheck)\.ts$/, ['tests/dev/service-duty.mjs']],
  [/^src\/(missions\/stationSpot|vehicles\/stationGates)\.ts$/, ['tests/dev/station-exit.mjs']],
  [/^src\/missions\/stationSpot\.ts$/, ['tests/dev/station-spots.mjs']],
  [/^src\/(effects\/(fire|hose|particles)|missions\/(FireCall|binModel|fireAim|fireWater|incidentSites))\.ts$/, ['tests/dev/mission-fire.mjs', 'tests/dev/mission-fire-bin.mjs', 'tests/dev/mission-fire-street.mjs']],
  [/^src\/roads\/(trafficStore|Traffic)\.ts$/, ['tests/dev/traffic-store.mjs']],
  [/^src\/roads\/(Traffic|TrafficRender|trafficStore|trafficLogic|RoadSystem|Navigation)\.ts$/, ['tests/dev/traffic-lanes.mjs', 'tests/dev/crossings.mjs']],
  [/^src\/roads\/(tunnels|tunnelMesh)\.ts$/, ['tests/dev/tunnels.mjs']],
  [/^src\/(transit\/(Metro|metroRoutes|metroClosures|ultra\/.*)|ui\/metroMenu|roads\/tunnelMesh)\.ts$/, ['tests/dev/metro-tunnel.mjs']],
  [/^src\/roads\/NightTraffic\.ts$/, ['tests/dev/night-traffic.mjs']],
  [/^src\/(drone\/|vehicles\/[Dd]rone|i18n\/strings\/drone)/, ['tests/dev/drone.mjs']],
  [/^src\/vehicles\/StreetParking\.ts$/, ['tests/dev/parking.mjs']],
  [/^src\/vehicles\/(vehicleCollision|Vehicles)\.ts$/, ['tests/dev/vehicle-collisions.mjs']],
  [/^src\/vehicles\/(vehicleCollision|Vehicles|carSpecs|roadPhysics|StreetParking)\.ts$|^public\/data\/roads\.bin$/, ['tests/dev/narrow-streets.mjs']],
  [/^src\/vehicles\//, ['tests/dev/scenarios.mjs']],
  [/^src\/(airport\/BalloonRide|vehicles\/balloon\w+)\.ts$/, ['tests/dev/balloon.mjs']],
  [/^src\/player\//, ['tests/dev/scenarios.mjs']],
  [/^src\/(player\/(Skateboard|skate\w*|stuntScooterModel)|world\/softGround|sports\/[Ff]reestyle\w*)\.ts$/, ['tests/dev/freestyle.mjs', 'tests/dev/skate.mjs']],
  [/^src\/(player\/(BMX|bmx\w*)|world\/bmx\w*)\.ts$/, ['tests/dev/bmx.mjs', 'tests/dev/bmx-controls.mjs']],
  [/^src\/city\/(OutdoorFitness|outdoorFitness\w*)\.ts$/, ['tests/dev/outdoor-fitness.mjs']],
  [/^src\/(sports\/[Pp]arkour|missions\/sportRun)/, ['tests/dev/parkour-routes.mjs']],
  [/^src\/transit\//, ['tests/dev/scenarios.mjs']],
  [/^src\/transit\/(historicTram\w*|Transit|models)\.ts$|^src\/attractions\/transportMuseum\w*\.ts$/, ['tests/dev/historic-tram.mjs']],
  [/^src\/world\/(charlesStatues|charlesLayout|Bridges)\.ts$|^src\/data\/charlesBridge\.ts$/, ['tests/dev/charles.mjs']],
  [/^src\/world\/(charlesFigures\w*|charlesStatues)\.ts$|^public\/models\/sochy-most\.bin$/, ['tests/dev/charles-start.mjs']],
  [/^src\/world\/(Bridges|bridgeEdges)\.ts$/, ['tests/dev/bridge-decks.mjs']],
  [/^src\/world\/(orlojModel|orlojLogic)\.ts$/, ['tests/dev/orloj.mjs']],
  [/^src\/world\/(Landmarks|towerModels|landmarkRules)\.ts$/, ['tests/dev/skyline.mjs']],
  [/^src\/world\/(lampLight|nightVariant)\.ts$|^src\/city\/lampLayout\.ts$/, ['tests/dev/night-light.mjs']],
  [/^src\/world\/floodlight\.ts$|^src\/data\/floodlit\.ts$/, ['tests/dev/floodlight.mjs']],
  [/^src\/(sim\/|world\/(FloodLayer|floodWorker)\.ts)/, ['tests/dev/flood.mjs']],
  [/^src\/world\/WorldStream\.ts$/, ['tests/dev/tile-failure.mjs', 'tests/dev/paid-starts.mjs']],
  [/^src\/world\/(tileRetry|worldWorker)\.ts$/, ['tests/dev/tile-failure.mjs']],
  [/^src\/(data\/(networkDeadline|ipr3d)|roads\/roadTimeout)\.ts$/, ['tests/dev/network-load.mjs']],
  [/^src\/world\/(roofDetail|worldWorker)\.ts$/, ['tests/dev/roof-detail.mjs']],
  [/^src\/activities\/jobs\//, ['tests/dev/jobs.mjs']],
  [/^src\/activities\/(Trip|tripLogic)\.ts$/, ['tests/dev/trip.mjs']],
  [/^src\/airport\/AirportSystem\.ts$|^src\/activities\/TaxiJob\.ts$/, ['tests/dev/paid-starts.mjs']],
  [/^src\/airport\//, ['tests/dev/airport.mjs']],
  [/^src\/attractions\//, ['tests/dev/attractions.mjs']],
  [/^src\/(attractions\/(Performance|performanceLogic|music)|interiors\/(concertEnsemble|municipalVisit))\.ts$/, ['tests/dev/concerts.mjs']],
  [/^src\/roads\/(driverPoints|Offences)\.ts$|^src\/ui\/phoneDriverPoints\.ts$/, ['tests/dev/driver-points.mjs']],
  [/^src\/interiors\/anezskyConvent\.ts$|^src\/attractions\/(anezsky|anezskySchedule)\.ts$|^src\/activities\/Places\.ts$/, ['tests/dev/anezsky-convent.mjs']],
  // vše, co kreslí: rozpočet scény (draw cally a trojúhelníky)
  [/^src\/(world|city|roads|vehicles|transit|attractions|player|core)\//, ['tests/e2e/budget.mjs']],
  [/^public\/data\//, ['tests/e2e/budget.mjs']],
  [/^tests\/e2e\/(budget|sceneBudget)\.mjs$/, ['tests/e2e/budget.mjs']],
  [/^tests\/lib\//, ['tests/e2e/touch.mjs', 'tests/e2e/budget.mjs', 'tests/dev/context-loss.mjs']],
];

/** změněný skript sám se spustí také */
const selfTest = (f) => /^tests\/(dev|e2e)\/[^/]+\.mjs$/.test(f) && !/(-shots|\/(gpu|perf|profile|vsync|gpu-ab|gpu-layers|stats|first-flight|draw-breakdown|roads-perf))\.mjs$/.test(f);

/** skripty pro seznam změněných souborů, v pořadí: vždy, pak podle pravidel; bez duplicit */
export function selectTests(files) {
  const out = new Set(ALWAYS);
  for (const f of files) {
    for (const [re, tests] of RULES) if (re.test(f)) tests.forEach((t) => out.add(t));
    if (selfTest(f)) out.add(f);
  }
  return [...out];
}

/** změněné soubory proti základu (včetně necommitnutých a nesledovaných) */
export function changedFiles(base = 'origin/main') {
  const git = (...a) => execFileSync('git', a, { encoding: 'utf8' }).split('\n').filter(Boolean);
  const mb = git('merge-base', base, 'HEAD')[0];
  return [...new Set([...git('diff', '--name-only', mb), ...git('ls-files', '--others', '--exclude-standard')])];
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  for (const t of selectTests(changedFiles(process.argv[2]))) console.log(t);
}
