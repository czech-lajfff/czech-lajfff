import { captureScreenshot } from '../lib/screenshot.mjs';
// Kontrolní snímky památek z OSM building:part a vlastních modelů (#40, #43, #45): sv. Mikuláš na Malé Straně (dřív
// měděný válec od země uvnitř kostela a zdvojená zvonice), Staroměstská radniční věž (ochoz visel ve vzduchu),
// západní věže sv. Víta, mostecké věže Karlova mostu, Prašná brána a Petřínská rozhledna. Gotické věže (#45) mají
// vlastní model místo OSM bloků. Pevná kamera, poledne
// a jasno, simulace stojí (snímek se kreslí ručně), A/B jen podle scény. Skupina s `rel` má výšky kamery a cíle
// nad terénem (Petřín je o 130 m výš než řeka).
// Kontroly:
// - vlastní modely památek v okolí: žádný nestojí do 20 m od OSM věže (≥ 40 m) ani přímo v OSM budově vyšší než
//   15 m (vlastní model se přidává jen tam, kde věž v OSM chybí, posunutý model by ji zdvojil),
// - `towers`: věž z OSM (podle jména) stojí na místě a vlastní model u ní není, u `custom` je naopak vlastní model
//   a OSM části jsou skryté: u gotických věží (landmarkRules.TOWERS, #45) všechny nahrazené části a ve středu věže
//   nestojí žádná viditelná OSM budova vyšší než 15 m (zdvojení; radniční věž stojí na OSM těle `on`), u Petřínské
//   rozhledny OSM části vyšší než 20 m; místo vlastního modelu (`landmarks.sites`) leží do 10 m od OSM věže,
// - `passes`: průchod branou je průchozí pro chodce i auto (kolize po krocích 0,25 m) a je vidět skrz (paprsek ve
//   výšce 2,5 m nad terénem nenarazí na geometrii budov ani vlastních modelů; Staroměstská mostecká věž byla
//   zazděná),
// - `routes`: chodec a auto (window.game, simulace po snímcích 1/60 s) dojdou a dojedou z bodu do bodu bez pádu do
//   vody (Karlův most z Křižovnického náměstí branou Staroměstské věže, z Malé Strany, Mánesův most),
// - `blocked`: úsečka narazí do kolize (nohy a šachta Petřínské rozhledny),
// - konce mostů nad vodou: deska na volném konci nejvýš 0,65 m nad ulicí (krok chodce), jinak se na most nedá vyjít;
//   jen vypíše (⚠) zbylé konce, kde se deska hlavního mostu kříží s koncem chodníku nebo cyklostezky.
// - Týnský chrám (F5 B1, #56): obě věže jako vlastní model (`tyn-near`, `tyn-northwest`, `tyn-flight`, `tyn-roof`),
// - Velká jižní věž sv. Víta a věže Vyšehradské baziliky (F5 B3, #58): vlastní modely (`vitus-main-*`, `vysehrad-*`),
// - výchozí snímky pro F5 B1–B4 (#55): Týnský chrám, hlavní věž sv. Víta, Vyšehradská bazilika, orloj, pomník Jana
//   Husa a socha sv. Václava (dnes z OSM building:part a provizorních modelů),
// - LOD vlastních modelů (#55, `--lod`, jen když hra má `landmarks.batches`): každá památka s úrovněmi detailu
//   z kamery ve vzdálenosti prahu LOD_DIST.landmarks (500 a 1 400 m od obalové koule, pohled z 15° nad obzorem),
//   vykreslená s vynucenou jemnější a hrubší úrovní; výřez kolem památky (`lod-<místo>-<vzdálenost>-l<úroveň>.png`)
//   a počet pixelů, které se přepnutím změní (silueta bez skoku: změna jen v rámci drobností). Vypíše i úroveň, kterou
//   zvolí hra sama (updateLod) ve 300, 700 a 2 000 m, a trojúhelníky dávek památek na každé úrovni.
// - Čechův most a most Legií: panorama s vlastní konstrukcí pod mostovkou (--only=historic-bridges).
// Použití: GAME_URL=http://localhost:5173/ node tests/dev/landmarks.mjs --out=test-results/landmarks [--quality=medium] [--lod] [--only=lod|exhibition|historic-bridges] [--group=N]
import { startGame } from '../lib/start-game.mjs';
import { mkdirSync } from 'node:fs';
import { launchBrowser, T } from '../lib/browser.mjs';

const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=')[1];
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
url.searchParams.set('quality', arg('quality') ?? 'medium');
const out = arg('out') ?? 'test-results/landmarks';
const lodShots = process.argv.includes('--lod');
const only = arg('only');
// --group=1: jen skupina s daným indexem (rychlé A/B jedné památky)
const groupIx = arg('group');
mkdirSync(out, { recursive: true });
// skupina = místo, kde se počká na dlaždice; [jméno, kamera x, y, z, cíl x, y, z] v metrech (lokální ENU)
const GROUPS = [
  { at: [-1217, -89], towers: [['Svatomikulášská městská zvonice', -1264.85, -37.55, 'custom']], shots: [
    ['mala-inside', -1272.4, 14, -55, -1272, 20, -75], // bývalý bod kontrol (lod-shots, budget) uvnitř kostela
    ['mala-east', -1205, 20, -55, -1285, 40, -52],
    ['mala-belfry', -1215, 22, 10, -1265, 45, -40],
    ['mala-north', -1215, 30, -130, -1280, 40, -50],
  ] },
  { at: [-10, 20], towers: [['Radniční věž', -45.16, 50.47, 'custom'], ['Matka Boží před Týnem', 77.21, -27.19, 'custom'], ['Matka Boží před Týnem', 83.7, -7.9, 'custom']], shots: [
    ['townhall-east', 25, 12, 40, -38, 35, 53],
    ['townhall-orloj', -40, 8, 85, -44, 25, 55],
    // výchozí snímky F5 (#55): orloj zblízka, Týnský chrám z náměstí a z dálky, pomník Jana Husa
    ['orloj-near', -41, 11, 72, -44.5, 13, 57],
    ['tyn-square', -25, 14, -5, 70, 45, -30],
    ['tyn-far', -330, 60, -20, 77, 45, -31],
    // F5 B1 (#56): Týnský chrám zblízka z náměstí, ze severozápadu, z výšky letadla (250 m) a ze střechy lodi
    ['tyn-near', 20, 6, -12, 80, 55, -18],
    ['tyn-northwest', 0, 40, -110, 80, 55, -18],
    ['tyn-flight', -150, 250, 150, 80, 50, -18],
    ['tyn-roof', 150, 70, -40, 80, 55, -18],
    ['hus-monument', 32, 9, -8, 6, 5, -30],
  ],
  // kolize věží Týna podle modelu (#56): ze severu ke středu severní věže (stěna 4,4 m od osy) a z jihovýchodu
  // k jižní věži (pod stěnou lodi)
  blocked: [[74.2, -36, 77.21, -27.19], [93, -12, 83.7, -7.9]] },
  // socha sv. Václava (výchozí snímky #55: provizorní kvádry a OSM pomník o 13,5 m jinde; F5 B4, #59: vlastní model
  // v rámci OSM podstavce 462522672, jezdec čelem k SZ dolů po náměstí): zepředu, zblízka, z boku a z dálky
  { at: [570, 820], rel: true, shots: [
    ['wenceslas-statue', 588, 5, 842, 606, 6, 872],
    ['wenceslas-statue-museum', 640, 6, 910, 603, 5, 862],
    ['wenceslas-front', 589.7, 3, 843.95, 603.03, 7, 858.83],
    ['wenceslas-near', 600.7, 2, 850.2, 603.03, 4.5, 858.83],
    ['wenceslas-side', 612.1, 4, 848, 603.03, 6, 858.83],
    ['wenceslas-far', 436, 25, 672.8, 603.03, 6, 858.83],
  ], towers: [['Pomník svatého Václava', 603.03, 858.83, 'custom']],
  // kolize podstavce: zepředu a z boku ke středu
  blocked: [[597, 852.1, 603.03, 858.83], [608.2, 854.15, 603.03, 858.83]] },
  // pomník mistra Jana Husa (F5 B4, #59): poloha podle OSM uzlu 8798184462, Hus čelem k jihu-jihovýchodu do náměstí
  // (osa schodů za pomníkem v OSM); zepředu, zblízka, z obou boků a z dálky; kolize podstavce zepředu a z východu
  { at: [-12, -10], rel: true, shots: [
    ['hus-front', -4.8, 3.5, -2.4, -12.52, 4, -25.15],
    ['hus-near', -6.15, 2.5, -15.7, -12.52, 6.5, -25.15],
    ['hus-east', 10.2, 4, -26.5, -12.52, 4, -25.15],
    ['hus-west', -31.4, 4, -12.4, -12.52, 4, -25.15],
    ['hus-far', -150, 45, 120, -12.52, 5, -25.15],
  ], blocked: [[-8, -11.9, -12.52, -25.15], [2.6, -30.3, -12.52, -25.15]] },
  // pomník Karla IV. na Křižovnickém náměstí: poloha podle OSM uzlu 1239562332, Karel čelem k západu ke Karlovu mostu;
  // zepředu od mostecké věže, z jihu a z náměstí; kolize mříže zepředu a z náměstí
  { at: [-505, 150], rel: true, shots: [
    ['charles4-front', -545, 3, 134, -529.38, 6, 133.12],
    ['charles4-south', -528, 3, 117, -529.38, 6, 133.12],
    ['charles4-square', -505, 6, 150, -529.38, 6, 133.12],
  ], blocked: [[-540, 133.12, -529.38, 133.12], [-520, 140, -529.38, 133.12]] },
  // Vyšehradská bazilika (výchozí snímky #55: dva kvádry z OSM; F5 B3, #58: vlastní model věží s prolamovanými
  // helmicemi): od jihovýchodu, z dálky, západní průčelí z ulice, helmice zblízka a z letu (250 m)
  { at: [-250, 2540], rel: true, shots: [
    ['vysehrad-basilica', -200, 15, 2510, -278, 35, 2568],
    ['vysehrad-far', -60, 80, 2350, -278, 40, 2568],
    ['vysehrad-west', -330, 3, 2563, -268, 32, 2566],
    ['vysehrad-spire', -292, 46, 2538, -267, 47, 2558],
    ['vysehrad-flight', -60, 250, 2420, -268, 30, 2566],
  ], towers: [['svatý Petr a Pavel', -267.1, 2557.75, 'custom'], ['svatý Petr a Pavel', -268.1, 2574.75, 'custom']],
  // kolize věží podle modelu: ze západu ke středu severní a jižní věže
  blocked: [[-290, 2557.75, -267.1, 2557.75], [-290, 2574.75, -268.1, 2574.75]] },
  { at: [-1500, -300], shots: [['vitus-west', -1620, 150, -300, -1530, 110, -360], ['vitus-west-near', -1600, 115, -330, -1536, 125, -356],
    // hlavní jižní věž (výchozí snímek #55: OSM building:part do 99 m; F5 B3, #58: vlastní model), z III. nádvoří,
    // helmice zblízka a z letu (250 m nad nádvořím)
    ['vitus-main-south', -1460, 120, -230, -1495, 130, -352], ['vitus-main-far', -1100, 200, 100, -1495, 130, -352],
    ['vitus-main-courtyard', -1468, 71, -290, -1493.5, 118, -353.6], ['vitus-main-helmet', -1466, 158, -318, -1493.5, 150, -353.6],
    ['vitus-main-flight', -1300, 320, -150, -1493.5, 130, -353.6]],
    towers: [['Katedrála svatého Víta, Václava a Vojtěcha', -1539.95, -365.6, 'custom'], ['Katedrála svatého Víta, Václava a Vojtěcha', -1532.47, -345.51, 'custom'],
      ['Katedrála svatého Víta, Václava a Vojtěcha', -1493.53, -353.57, 'custom']],
    // kolize hlavní věže podle modelu: z nádvoří ke středu věže
    blocked: [[-1471.6, -297.7, -1493.53, -353.57]] },
  // Staroměstská mostecká věž a Prašná brána: průchod branou z obou stran
  { at: [-530, 150], rel: true, shots: [
    ['oldtown-bridge-tower-east', -505, 4, 158, -550, 20, 148],
    ['oldtown-bridge-tower-west', -610, 5, 128, -550, 20, 148],
    ['oldtown-bridge-tower-gate', -566, 1.7, 143.5, -550, 4.5, 148],
  ], towers: [['Staroměstská mostecká věž', -550.6, 147.9, 'custom']], passes: [[-560.4, 144.8, -538.2, 150.4]],
  routes: [[-525, 153, -640, 125.7], [-640, 125.7, -525, 153], [-500, -195, -600, -222]] },
  { at: [440, 40], rel: true, shots: [
    ['powder-tower-west', 415, 3, 26, 462, 25, 28],
    ['powder-tower-east', 505, 4, 40, 462, 25, 28],
  ], towers: [['Prašná brána', 462.0, 28.4, 'custom']], passes: [[446.8, 24.9, 476.0, 33.4]] },
  // Malostranské mostecké věže (dřív vlastní věž o 90 m vedle mezi věžemi kostela Panny Marie pod řetězem)
  { at: [-1010, 50], rel: true, shots: [
    ['lesser-bridge-towers-east', -975, 6, 52, -1034, 18, 30],
    ['lesser-bridge-towers-gate', -1014, 1.7, 34, -1034, 4, 30],
    ['lesser-bridge-towers-west', -1075, 4, 22, -1034, 18, 28],
    ['chain-church-towers', -1040, 18, 140, -1100, 25, 110],
  ], towers: [['Malostranská mostecká věž', -1033.9, 23.8, 'custom'], ['Juditina věž', -1034.0, 39.85, 'custom']], passes: [[-1045, 28.3, -1018.5, 33.6]],
  routes: [[-1060, 25, -960, 54.8, [[-1045, 28.3], [-1018.5, 33.6]]], [-960, 54.8, -1060, 25, [[-1018.5, 33.6], [-1045, 28.3]]]] },
  // Petřínská rozhledna: vlastní příhradový model místo plných OSM jehlanů
  { at: [-1840, 470], rel: true, shots: [
    ['petrin-near', -1810, 3, 485, -1876, 30, 444],
    ['petrin-far', -1640, 40, 600, -1876, 35, 444],
  ], towers: [['Petřínská rozhledna', -1876.0, 444.1, 'custom']], blocked: [[-1856, 444.1, -1876, 444.1], [-1869.5, 446.8, -1876, 444.1]] }, // noha (9 m od osy) a šachta mezi nohama
  { at: [-506, -175], rel: true, shots: [
    ['rudolfinum-nabrezi', -506, 3, -175, -415, 12, -258],
  ], towers: [['Rudolfinum', -417.96, -269.80, 'custom']] },
  { at: [577, 833], rel: true, shots: [
    ['muzeum-pruceli', 577, 3, 833, 686, 26, 950],
  ], towers: [['Historická budova Národního muzea', 689.94, 955.75, 'custom']] },
  { at: [-595, 690], rel: true, shots: [
    ['divadlo-nabrezi', -610, 3, 680, -557, 19, 719],
  ], towers: [['Národní divadlo', -555.46, 741.16, 'custom']], blocked: [[-560, 680, -560, 702]] },
  { tag: 'exhibition', at: [680, -2002], rel: true, shots: [
    ['prumyslovy-palac', 680, 5, -2002, 622, 17, -2103],
  ], towers: [['Průmyslový palác', 611.05, -2121.55, 'custom']],
  blocked: [[538, -2047, 545, -2066], [685, -2105, 671, -2131], [648, -2040, 627, -2090]] },
  { tag: 'exhibition', at: [-592, -697], rel: true, shots: [
    ['hanavsky-pavilon', -634, 2.8, -713, -621, 6, -685],
  // #448: komerční budova v dlaždici nemá vlastní název; OSM díl ověřujeme podle ID.
  ], towers: [['Hanavský pavilon', -621, -685, 'custom', 28701169]],
  blocked: [[-616, -696, -622.5, -688.5]] },
  { at: [-59, -319], rel: true, photo: { id: 'spanelska-synagoga', name: 'Španělská synagoga', reward: 200 }, shots: [
    ['spanelska-dušní', -59, 2, -319, -36, 9, -317],
  ], towers: [['Španělská synagoga', -32.365, -317.945, 'custom']], blocked: [[-56, -321, -32.365, -317.945]] },
  { tag: 'historic-bridges', at: [-210, -694], shots: [
    ['cechuv-most', -204, 7.6, -700, -307, 10.2, -618],
  ] },
  { tag: 'historic-bridges', at: [-941, 782], shots: [
    ['most-legii', -935, 5.3, 784, -796, 4.1, 686],
  ] },
  // Strahov: volná místa uvnitř obou dvorů (v rajském dvoře mezi nádrží OSM 428978218 a východní zdí) a pevná východní stěna ambitu.
  { at: [-2340, 107], rel: true, shots: [
    ['strahov-pruceli', -2340, 4, 107, -2319, 12, 118],
  ], passes: [[-2264.83, 138.07, -2262.56, 149.85], [-2315.8, 147.5, -2313.9, 157.3]],
    blocked: [[-2266.3, 140, -2254.5, 137.8]] },
];
GROUPS.push({ at: [-211, -268.7], rel: true, shots: [
    ['staronova-siroka', -211, 2, -268.7, -193.6, 9.5, -285.3],
  ], towers: [['Staronová synagoga', -193.6, -285.3, 'custom']], blocked: [[-195, -272.8, -195, -278]] });
const browser = await launchBrowser();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto(url.href);
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 });
await startGame(page);
await page.waitForTimeout(1500);
await page.evaluate(() => {
  const g = window.game; g.time.seconds = 12 * 3600; g.city.weather.force('clear', 48, true);
  document.querySelectorAll('#hud, #minimap, .hud').forEach((e) => { e.style.visibility = 'hidden'; });
});
let bad = 0;
for (const { at: [x, z], shots, rel, photo, towers = [], passes = [], routes = [], blocked = [] } of only === 'lod' ? GROUPS.filter((gr) => gr.towers?.length).map((gr) => ({ at: gr.at })) : GROUPS.filter((gr, i) => (groupIx === undefined || String(i) === groupIx) && (!['exhibition', 'historic-bridges'].includes(only) || gr.tag === only))) {
  await page.evaluate(({ x, z }) => {
    const g = window.game;
    g.renderer.setAnimationLoop((t) => g.frame(t));
    if (g.vehicles.current) throw new Error('Před přesunem hráč zůstal ve vozidle');
    g.player.spawn(x, z, 0);
    if (Math.hypot(g.player.pos.x - x, g.player.pos.z - z) > 3) throw new Error('Přesun hráče minul cílové místo');
    g.rig.target.copy(g.player.pos); g.rig.snap();
  }, { x, z });
  await page.waitForFunction(({ x, z }) => { const g = window.game; return Math.hypot(g.player.pos.x - x, g.player.pos.z - z) <= 3 && g.world.travelReady(x, z, 600) && g.world.lodPending === 0; }, { x, z }, { timeout: 60_000 * T }).catch(async (error) => {
    if (error.name !== 'TimeoutError') throw error;
    const status = await page.evaluate(({ x, z }) => window.game.world.measurementStatus(x, z, 600), { x, z });
    throw new Error(`Okolí [${x}, ${z}] není připraveno: ${JSON.stringify(status)}`, { cause: error });
  });
  await page.waitForTimeout(3500);
  await page.evaluate(() => { const w = window.game.city.weather; w.snowCover = 0; w.wet = 0; });
  await page.waitForTimeout(400);
  await page.evaluate(() => { const g = window.game; const w = g.city.weather; w.snowCover = 0; w.wet = 0; g.renderer.setAnimationLoop(null); });
  for (const [name, px, py, pz, tx, ty, tz] of shots ?? []) {
    await page.evaluate(({ px, py, pz, tx, ty, tz, rel }) => {
      const g = window.game;
      const gy = (x, z) => (rel ? g.collision.groundAt(x, z).y : 0);
      g.camera.position.set(px, py + gy(px, pz), pz); g.camera.lookAt(tx, ty + gy(tx, tz), tz); g.camera.updateMatrixWorld();
      g.renderer.render(g.scene, g.camera);
    }, { px, py, pz, tx, ty, tz, rel });
    await captureScreenshot(page, { path: `${out}/${name}.png` });
    console.log(`${name}.png`);
  }
  // Fotopas z posledního kontrolního pohledu: správná památka a odměna jen za první fotku.
  if (photo) {
    const r = await page.evaluate((id) => {
      const g = window.game;
      const prev = g.settings;
      const result = ['cs', 'en'].map((lang) => {
        g.setSettings({ ...prev, language: lang });
        g.photo.taken.delete(id);
        const before = g.economy.money;
        g.photo.shoot();
        const first = g.economy.money - before;
        const label = g.economy.log[0]?.label;
        g.photo.shoot();
        return { lang: document.documentElement.lang, label, taken: g.photo.taken.has(id),
          first, second: g.economy.money - before - first };
      });
      g.setSettings(prev);
      return result;
    }, photo.id);
    const ok = r.every((v) => v.taken && v.first === photo.reward && v.second === 0)
      && r[0].lang === 'cs' && r[0].label === `fotopas: ${photo.name}`
      && r[1].lang === 'en' && r[1].label === `photo pass: ${photo.name}`;
    console.log(`  fotopas ${photo.id} (cs/en): ${ok ? '✓ zápis a jednorázová odměna' : '✗ ' + JSON.stringify(r)}`);
    if (!ok) bad++;
  }
  // vlastní modely památek (instance dávky landmarks:matte) v okolí: do 20 m od nich nesmí být OSM věž
  const near = await page.evaluate(async ({ x, z, towers, passes, blocked }) => {
    const g = window.game, res = [], problems = [], log = [];
    const { isHiddenBuilding, TOWERS = [] } = await import('/src/world/landmarkRules.ts');
    const { TOWER_X, TOWERS_Z } = await import('/src/world/vysehradPlan.ts');
    const onTop = new Set(TOWERS.map((t) => t.on).filter((id) => id !== undefined));
    const THREE = await import('/node_modules/.vite/deps/three.js');
    /** vzdálenost bodu od obrysu (0 uvnitř) */
    const ringDist = (px, pz, p) => {
      let c = false, d = Infinity;
      for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
        const xi = p[i], zi = p[i + 1], xj = p[j], zj = p[j + 1];
        if ((zi > pz) !== (zj > pz) && px < ((xj - xi) * (pz - zi)) / (zj - zi) + xi) c = !c;
        const dx = xj - xi, dz = zj - zi, l = dx * dx + dz * dz, t = l ? Math.max(0, Math.min(1, ((px - xi) * dx + (pz - zi) * dz) / l)) : 0;
        d = Math.min(d, Math.hypot(px - xi - t * dx, pz - zi - t * dz));
      }
      return c ? 0 : d;
    };
    for (const m of g.landmarks.group.children) {
      if (!m.isBatchedMesh || m.name !== 'landmarks:matte') continue;
      const mat = new THREE.Matrix4();
      for (const [i, info] of m._instanceInfo.entries()) {
        // instance po úrovních detailu, viditelná je jen aktuální; obálka ve světě přes matici instance (#119: statické
        // díly mají geometrii ve světě a jednotkovou matici)
        if (!info.active || !info.visible) continue;
        const b = m.getBoundingBoxAt(m.getGeometryIdAt(i), new THREE.Box3()).applyMatrix4(m.getMatrixAt(i, mat));
        const cx = (b.min.x + b.max.x) / 2, cz = (b.min.z + b.max.z) / 2;
        // Široké společné dávky mostu nejsou samostatná památka; palác má ale až 105 m.
        const atSite = TOWERS.some(t => Math.hypot(cx - t.c[0], cz - t.c[1]) < 6);
        if (Math.hypot(cx - x, cz - z) > 300 || (b.max.x - b.min.x > 60 && !atSite)) continue;
        const osm = g.buildings.infosNear(cx, cz, 40).filter((info) => !isHiddenBuilding(info.rec));
        // gotické věže (#45) stojí v OSM rámci (kontrola zdvojení níže u `towers`), sousední vysoké části (kopule sv.
        // Mikuláše, katedrála) nejsou zdvojení
        // (obálka modelu obsahuje střed rámce: severní věž Týna nese i štít průčelí, střed obálky je mimo osu věže)
        const gothic = TOWERS.some((t) => Math.hypot(t.c[0] - cx, t.c[1] - cz) < 6 || (t.c[0] > b.min.x && t.c[0] < b.max.x && t.c[1] > b.min.z && t.c[1] < b.max.z && b.max.x - b.min.x < 40));
        const tower = !gothic && osm.find((info) => info.top - info.base >= 40 && !onTop.has(info.rec.id) && ringDist(cx, cz, info.rec.p) <= 20);
        // model postavený od země přímo v OSM budově (posunutá věž v jiné stavbě, zdvojení)
        const inside = !gothic && b.min.y < g.collision.groundAt(cx, cz).y + 1 && osm.find((info) => info.top - info.base >= 15 && (info.rec.minH ?? 0) < 2.5 && ringDist(cx, cz, info.rec.p) <= 2);
        const label = (info) => info.rec.name ?? info.rec.id;
        res.push({ at: [Math.round(cx), Math.round(cz)], y: [Math.round(b.min.y), Math.round(b.max.y)],
          bad: tower ? `do 20 m od OSM věže ${label(tower)}` : inside ? `stojí v OSM budově ${label(inside)} (${Math.round(inside.top - inside.base)} m)` : null });
      }
    }
    // věže podle jména: OSM věž na místě a bez vlastního modelu, nebo (custom) vlastní model a skryté OSM části
    for (const [name, tx, tz, custom, osmId] of towers) {
      const named = g.buildings.infosNear(tx, tz, 40).filter((info) => (osmId === undefined ? info.rec.name === name : info.rec.id === osmId) && ringDist(tx, tz, info.rec.p) <= 10);
      const shown = named.filter((info) => !isHiddenBuilding(info.rec));
      const h = Math.max(0, ...shown.map((info) => info.top - info.base));
      const own = res.filter((r) => Math.hypot(r.at[0] - tx, r.at[1] - tz) <= 25);
      // místo vlastního modelu (Landmarks.sites) musí ležet u OSM věže, jinak by se model při chybějící OSM věži
      // postavil jinde (Malostranská věž stála o 90 m vedle mezi věžemi kostela Panny Marie pod řetězem)
      const vysehrad = TOWERS.find((t) => t.key === 'vysehradChurch' && t.name === name);
      const offOf = (st) => {
        if (!vysehrad) return Math.hypot(st.x - tx, st.z - tz);
        const c = Math.cos(vysehrad.a), s = Math.sin(vysehrad.a);
        return Math.min(...TOWERS_Z.map((lz) => Math.hypot(st.x + TOWER_X * c - lz * s - tx, st.z + TOWER_X * s + lz * c - tz)));
      };
      const site = (g.landmarks.sites ?? []).filter((st) => st.name === name).sort((a, b) => offOf(a) - offOf(b))[0];
      const off = site ? offOf(site) : Infinity;
      // gotická věž (#45): všechny nahrazené OSM části skryté, ve středu věže žádná jiná viditelná OSM budova ≥ 15 m
      const gothic = TOWERS.find((t) => t.name === name && Math.hypot(t.c[0] - tx, t.c[1] - tz) < 10);
      let extra = '';
      if (gothic) {
        const all = g.buildings.infosNear(tx, tz, 40);
        const missing = gothic.ids.filter((id) => !all.some((info) => info.rec.id === id));
        const visible = all.filter((info) => gothic.ids.includes(info.rec.id) && !isHiddenBuilding(info.rec));
        const twin = all.filter((info) => !isHiddenBuilding(info.rec) && info.rec.id !== gothic.on && info.top - info.base >= 15 && ringDist(tx, tz, info.rec.p) === 0);
        extra = `, nahrazené části ${gothic.ids.length - missing.length}/${gothic.ids.length} skryté ${visible.length ? `✗ ${visible.length} viditelné` : '✓'}${twin.length ? `, ✗ zdvojení s OSM ${twin.map((i) => i.rec.id).join(', ')}` : ''}`;
        if (missing.length) problems.push(`${name}: v OSM chybí části ${missing.join(', ')}`);
        if (visible.length) problems.push(`${name}: viditelné OSM části ${visible.map((i) => i.rec.id).join(', ')}`);
        if (twin.length) problems.push(`${name}: zdvojení s OSM budovou ${twin.map((i) => i.rec.id).join(', ')}`);
      }
      log.push(`  ${name}: OSM ${named.length} částí, viditelné do ${Math.round(h)} m, vlastní model ${own.length}, místo ${site ? `${off.toFixed(1)} m od OSM, ${site.placed ? 'postaven' : site.placed === false ? 'vynechán' : 'čeká'}` : 'chybí'}${extra}`);
      if (custom !== 'osm-only' && (!site || off > 10 || site.placed !== (custom === 'custom'))) problems.push(`${name}: místo vlastního modelu ${site ? `${off.toFixed(1)} m od OSM věže, placed = ${site.placed}` : 'chybí v landmarks.sites'}`);
      if (!named.length) problems.push(`${name}: v OSM chybí`);
      else if (custom === 'custom' ? !own.length || (!gothic && h > 20) : own.length || h < 25) problems.push(`${name}: ${custom === 'custom' ? 'čekám vlastní model a skryté OSM části' : 'čekám jen OSM věž ≥ 25 m bez vlastního modelu'}`);
    }
    // průchod branou: chodec (r 0,35 m) i auto (r 1 m) projde po krocích 0,25 m bez nárazu do stěny
    for (const [ax, az, bx, bz] of passes) {
      for (const [who, r] of [['chodec', 0.35], ['auto', 1.0]]) {
        const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 0.25);
        let hits = 0;
        for (let i = 0; i <= n; i++) {
          const px = ax + ((bx - ax) * i) / n, pz = az + ((bz - az) * i) / n;
          if (g.collision.resolve(px, pz, r, g.collision.groundAt(px, pz).y + 0.3, 1.5).hit) hits++;
        }
        log.push(`  průchod [${ax}, ${az}] → [${bx}, ${bz}] ${who}: ${hits ? `✗ ${hits} nárazů` : 'volno'}`);
        if (hits) problems.push(`průchod [${ax}, ${az}] ${who}: ${hits} nárazů`);
      }
      const len = Math.hypot(bx - ax, bz - az), y = Math.max(g.collision.groundAt(ax, az).y, g.collision.groundAt(bx, bz).y) + 2.5;
      const ray = new THREE.Raycaster(new THREE.Vector3(ax, y, az), new THREE.Vector3((bx - ax) / len, 0, (bz - az) / len), 0, len);
      const hit = ray.intersectObjects([g.buildings.group, g.landmarks.group], true)[0];
      log.push(`  průchod [${ax}, ${az}] → [${bx}, ${bz}] pohled ve výšce 2,5 m: ${hit ? `✗ stěna po ${hit.distance.toFixed(1)} m` : 'volno'}`);
      if (hit) problems.push(`průchod [${ax}, ${az}] zazděný (stěna po ${hit.distance.toFixed(1)} m)`);
    }
    for (const [ax, az, bx, bz] of blocked) {
      const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 0.25);
      let hit = -1;
      for (let i = 0; i <= n && hit < 0; i++) {
        const px = ax + ((bx - ax) * i) / n, pz = az + ((bz - az) * i) / n;
        if (g.collision.resolve(px, pz, 0.35, g.collision.groundAt(px, pz).y + 0.3, 1.5).hit) hit = Math.hypot(px - ax, pz - az);
      }
      log.push(`  kolize [${ax}, ${az}] → [${bx}, ${bz}]: ${hit >= 0 ? `náraz po ${hit.toFixed(1)} m` : '✗ volno'}`);
      if (hit < 0) problems.push(`kolize [${ax}, ${az}] → [${bx}, ${bz}] chybí`);
    }
    return { res, problems, log };
  }, { x, z, towers, passes, blocked });
  for (const n of near.res) {
    console.log(`  vlastní model [${n.at}] y ${n.y[0]}–${n.y[1]} m${n.bad ? ` ✗ ${n.bad}` : ''}`);
    if (n.bad) bad++;
  }
  for (const l of near.log) console.log(l);
  // trasy chůzí a autem (simulace hry po snímcích, cíl do 1,5 m, bez vody a bez zaseknutí)
  for (const [ax, az, bx, bz, via = []] of routes) {
    const r = await page.evaluate(({ ax, az, bx, bz, via }) => {
      const g = window.game, p = g.player, res = [];
      const dist = (o) => Math.hypot(bx - o.x, bz - o.z);
      // pěšky
      p.mode = 'foot'; p.spawn(ax, az, 0); p.pos.y = g.collision.groundAt(ax, az).y; p.vel.set(0, 0, 0); p.onGround = true;
      g.input.setVirtual('KeyW', 1);
      let wet = false, i = 0;
      for (; i < 60 * 90 && dist(p.pos) > 1.5; i++) { p.update(1 / 60, Math.atan2(bx - p.pos.x, bz - p.pos.z)); wet ||= p.swimming; }
      res.push({ who: 'chodec', ok: dist(p.pos) <= 1.5 && !wet, at: [p.pos.x, p.pos.z, p.pos.y], wet, s: i / 60 });
      // autem: řízení míří na cíl (úhel nastavujeme přímo), plyn KeyW
      const V = g.vehicles.vehicles[0].constructor;
      const car = new V('car', ax, az, Math.atan2(bx - ax, bz - az), '#c03030');
      car.pos.y = g.collision.groundAt(ax, az).y; car.paid = true;
      g.vehicles.addVehicle(car); g.vehicles.enter(car);
      if (g.vehicles.current !== car) throw new Error('Zkušební auto se nepodařilo nastoupit');
      // Úzkou bránu projížděj po její ose a ověř oba body mezi pilíři.
      let waypoint = 0;
      for (i = 0; i < 60 * 60 && g.vehicles.current === car && (waypoint < via.length || dist(car.pos) > 2.5); i++) {
        while (waypoint < via.length && Math.hypot(via[waypoint][0] - car.pos.x, via[waypoint][1] - car.pos.z) < 3) waypoint++;
        const [tx, tz] = via[waypoint] ?? [bx, bz];
        car.heading = Math.atan2(tx - car.pos.x, tz - car.pos.z);
        car.speed = Math.min(car.speed, 8);
        g.vehicles.update(1 / 60);
      }
      const sank = g.vehicles.current !== car;
      res.push({ who: 'auto', ok: !sank && waypoint === via.length && dist(car.pos) <= 2.5, at: [car.pos.x, car.pos.z, car.pos.y], wet: sank, s: i / 60 });
      if (!sank) {
        car.vel.set(0, 0, 0); car.speed = 0; car.airborne = false;
        g.vehicles.tryExit();
        if (g.vehicles.current) throw new Error('Ze zkušebního auta nelze vystoupit');
      }
      g.vehicles.removeVehicle(car);
      g.input.setVirtual('KeyW', 0);
      p.mode = 'foot';
      return res;
    }, { ax, az, bx, bz, via });
    for (const t of r) {
      console.log(`  trasa [${ax}, ${az}] → [${bx}, ${bz}] ${t.who}: ${t.ok ? `✓ ${t.s.toFixed(0)} s` : `✗ skončil v [${t.at.map((v) => v.toFixed(1))}]${t.wet ? ' ve vodě' : ''}`}`);
      if (!t.ok) bad++;
    }
  }
  for (const p of near.problems) { console.log(`  ✗ ${p}`); bad++; }
}
// LOD vlastních modelů (#55): výřezy na prazích s vynucenou jemnější a hrubší úrovní, počet změněných pixelů
if (lodShots || only === 'lod') {
  const info = await page.evaluate(() => {
    const g = window.game, b = g.landmarks.batches;
    if (!b?.withLod) return null;
    const tri = (batch, geo) => batch.mesh.getGeometryRangeAt(geo).count / 3;
    return b.withLod.map((e, i) => {
      const site = g.landmarks.sites.filter((s) => s.placed).sort((p, q) => Math.hypot(p.x - e.center.x, p.z - e.center.z) - Math.hypot(q.x - e.center.x, q.z - e.center.z))[0];
      const tris = [0, 1, 2].slice(0, e.levels).map((l) => [...e.slots, ...[...e.parts.values()].flatMap((p) => p.slots)].reduce((n, s) => n + (s.inst[l] ? tri(s.inst[l].batch, s.inst[l].geo) : 0), 0));
      return { i, name: site?.name ?? `#${i}`, c: e.center.toArray(), r: e.radius, tris };
    });
  });
  if (!info) console.log('LOD památek: hra nemá landmarks.batches (main před #55), přeskakuji');
  else {
    const slug = (n) => n.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const seen = new Map();
    let total = [0, 0, 0];
    for (const e of info) {
      let key = slug(e.name);
      seen.set(key, (seen.get(key) ?? 0) + 1);
      if (seen.get(key) > 1) key += `-${seen.get(key)}`;
      e.tris.forEach((t, l) => { total[l] += t; });
      // úroveň, kterou zvolí hra (medium, u země: scale 1)
      const auto = await page.evaluate(({ i, ds }) => {
        const g = window.game, b = g.landmarks.batches, e = b.withLod[i];
        return ds.map((d) => { const cam = e.center.clone().add({ x: 0, y: 0, z: d + e.radius, isVector3: true }); b.updateLod(cam, 1, null); return e.level; });
      }, { i: e.i, ds: [300, 700, 2000] });
      console.log(`LOD ${e.name} (${key}): trojúhelníky ${e.tris.join(' / ')}, hra volí ve 300 / 700 / 2 000 m úroveň ${auto.join(' / ')}`);
      for (const [d, la, lb] of [[500, 0, 1], [1400, 1, 2]]) {
        const res = await page.evaluate(({ i, d, la, lb }) => {
          const g = window.game, b = g.landmarks.batches, e = b.withLod[i], cam = g.camera, r = g.renderer;
          // pohled z jihovýchodu, 15° nad obzorem, vzdálenost d od obalové koule
          const dist = d + e.radius, el = (15 * Math.PI) / 180, az = Math.PI * 0.25;
          cam.position.set(e.center.x + Math.cos(az) * Math.cos(el) * dist, e.center.y + Math.sin(el) * dist, e.center.z + Math.sin(az) * Math.cos(el) * dist);
          cam.lookAt(e.center); cam.updateMatrixWorld();
          const p = e.center.clone().project(cam), W = r.domElement.width, H = r.domElement.height, dpr = W / innerWidth;
          const half = Math.max(48, Math.ceil((e.radius / (dist * Math.tan((cam.fov * Math.PI) / 360))) * (innerHeight / 2) * 1.25));
          const cx = Math.round(((p.x + 1) / 2) * innerWidth), cy = Math.round(((1 - p.y) / 2) * innerHeight);
          const clip = { x: Math.max(0, cx - half), y: Math.max(0, cy - half), width: Math.min(innerWidth, cx + half) - Math.max(0, cx - half), height: Math.min(innerHeight, cy + half) - Math.max(0, cy - half) };
          const gl = r.getContext(), px = [];
          for (const l of [la, lb]) {
            b.updateLod(cam.position, 1, l);
            r.render(g.scene, cam);
            const buf = new Uint8Array(Math.round(clip.width * dpr) * Math.round(clip.height * dpr) * 4);
            gl.readPixels(Math.round(clip.x * dpr), Math.round(H - (clip.y + clip.height) * dpr), Math.round(clip.width * dpr), Math.round(clip.height * dpr), gl.RGBA, gl.UNSIGNED_BYTE, buf);
            px.push(buf);
          }
          let changed = 0, strong = 0;
          for (let k = 0; k < px[0].length; k += 4) {
            const dd = Math.max(Math.abs(px[0][k] - px[1][k]), Math.abs(px[0][k + 1] - px[1][k + 1]), Math.abs(px[0][k + 2] - px[1][k + 2]));
            if (dd > 12) changed++;
            if (dd > 48) strong++;
          }
          b.updateLod(cam.position, 1, la); r.render(g.scene, cam);
          return { clip, changed, strong, n: px[0].length / 4 };
        }, { i: e.i, d, la, lb });
        await captureScreenshot(page, { path: `${out}/lod-${key}-${d}-l${la}.png`, clip: res.clip });
        await page.evaluate(({ lb }) => { const g = window.game, b = g.landmarks.batches; b.updateLod(g.camera.position, 1, lb); g.renderer.render(g.scene, g.camera); }, { i: e.i, lb });
        await captureScreenshot(page, { path: `${out}/lod-${key}-${d}-l${lb}.png`, clip: res.clip });
        console.log(`  ${d} m, úroveň ${la} → ${lb}: změněno ${res.changed} px (výrazně ${res.strong}) z ${res.n} ve výřezu ${res.clip.width}×${res.clip.height}`);
      }
      await page.evaluate(() => { const g = window.game; g.landmarks.batches.updateLod(g.camera.position, 1, null); });
    }
    console.log(`LOD památek celkem: trojúhelníky ${total.join(' / ')}`);
  }
}
// konce mostů nad vodou: deska na volném konci nejvýš 0,65 m nad ulicí 6 m za koncem (krok chodce v Player.update)
const ends = await page.evaluate(() => {
  const g = window.game, T = g.terrain, out = [];
  const all = [...g.world.base.bridges.filter((r) => r.bridge && !r.tunnel), ...g.world.base.bridgeRails.filter((r) => r.bridge && (r.t === 'tram' || r.t === 'rail'))];
  const key = (x, z) => `${Math.round(x * 2)},${Math.round(z * 2)}`, cnt = new Map();
  for (const r of all) for (const i of [0, r.p.length / 2 - 1]) cnt.set(key(r.p[i * 2], r.p[i * 2 + 1]), (cnt.get(key(r.p[i * 2], r.p[i * 2 + 1])) ?? 0) + 1);
  let n = 0;
  for (const r of all) {
    const p = r.p, m = p.length / 2;
    let water = false;
    for (let i = 0; i < m - 1; i++) water ||= T.isWater((p[i * 2] + p[i * 2 + 2]) / 2, (p[i * 2 + 1] + p[i * 2 + 3]) / 2);
    if (!water) continue;
    for (const [e, f] of [[0, 1], [m - 1, m - 2]]) {
      const x = p[e * 2], z = p[e * 2 + 1];
      if (T.isWater(x, z) || cnt.get(key(x, z)) !== 1) continue;
      const dx = x - p[f * 2], dz = z - p[f * 2 + 1], l = Math.hypot(dx, dz) || 1;
      const bx = x + (dx / l) * 6, bz = z + (dz / l) * 6;
      if (T.isWater(bx, bz)) continue;
      n++;
      const step = (g.bridges.deckAt(x, z) ?? -Infinity) - Math.max(T.heightAt(x, z), T.heightAt(bx, bz));
      if (step > 0.65) out.push(`${r.name ?? r.t} [${x.toFixed(0)}, ${z.toFixed(0)}] ${step.toFixed(1)} m`);
    }
  }
  return { n, out };
});
console.log(`konce mostů nad vodou: ${ends.n}, deska výš než 0,65 m nad ulicí: ${ends.out.length}${ends.out.length ? '\n  ⚠ ' + ends.out.join('\n  ⚠ ') : ''}`);
if (errors.length) console.log('chyby v konzoli:\n  ' + errors.join('\n  '));
await browser.close();
process.exit(errors.length || bad ? 1 : 0);
