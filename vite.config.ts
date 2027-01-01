/// <reference types="vitest/config" />
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { defineConfig, type Plugin } from 'vite';
import { releaseTag } from './src/core/release';
import { bootCs, bootEn } from './src/i18n/bootStrings';
import { packIprRegistry } from './src/data/iprRegistryPack.mjs';
import { packTramSupports } from './src/transit/tramSupportsPack';
import { retryLateImports } from './tools/lib/retryLateImports';

const rootDir = dirname(fileURLToPath(import.meta.url));
const stringsDir = resolve(rootDir, 'src/i18n/strings');
const dictLoaderPath = resolve(rootDir, 'src/i18n/dictLoader.ts').replaceAll('\\', '/');
const parkingZonesLoaderPath = resolve(rootDir, 'src/vehicles/parkingZonesLoader.ts').replaceAll('\\', '/');
const tramSupportsLoaderPath = resolve(rootDir, 'src/transit/tramSupportsLoader.ts').replaceAll('\\', '/');
const tramSupportsJsonPath = resolve(rootDir, 'src/transit/tramSupports.json').replaceAll('\\', '/');
const idleFetchPath = resolve(rootDir, 'src/data/idleFetch.ts').replaceAll('\\', '/');
const iprRegistryPath = resolve(rootDir, 'src/data/iprBuildingTiles.json').replaceAll('\\', '/');
const terrainZlibBrowser = fileURLToPath(new URL('./src/data/terrainZlibBrowser.mjs', import.meta.url));

function terrainZlibBrowserPlugin(): Plugin {
  return {
    name: 'terrain-zlib-browser',
    enforce: 'pre',
    resolveId(source, importer, options) {
      if (options?.ssr) return null;
      const norm = importer?.replace(/\\/g, '/') ?? '';
      if (source === './terrainZlib.mjs' && /\/src\/data\/(worldCodec|worldPack|roadPack|gardenCodec|fenceCodec|gardenTreeCodec)\.mjs$/.test(norm)) {
        return terrainZlibBrowser;
      }
      return null;
    },
  };
}

const lateModules = [
  '/birds/BirdMode.ts',
  '/vehicles/tireMarks.ts',
  '/airport/regionGraphics.ts',
  '/attractions/interiorsExtra.ts',
  '/attractions/casemates.ts',
  '/city/ultra/christmasMarket.ts',
  '/city/ultra/streetDetail.ts',
  '/city/ultra/ultraTextures.ts',
  '/drone/DroneMode.ts',
  '/interiors/missionRooms.ts',
  '/city/chatTexts.ts',
  '/interiors/ultra/ultraRoom.ts',
  '/missions/AmbulanceScene.ts',
  '/people/ultra/UltraFigure.ts',
  '/player/Skiing.ts',
  '/people/ultra/UltraCrowd.ts',
  '/people/ultra/ultraCrew.ts',
  '/racing/raceNight.ts',
  '/render/UltraPipeline.ts',
  '/render/UltraWorld.ts',
  '/sports/TableTennis.ts',
  '/sports/ball/BallMatch.ts',
  '/transit/UltraTransit.ts',
  '/transit/ultra/UltraStation.ts',
  '/vehicles/helicopterModel.ts',
  '/vehicles/ultra/UltraCars.ts',
  '/world/ultra/bridgeSurface.ts',
  '/world/ultra/landmarks/landmarkField.ts',
  '/world/ultra/ultraFacades.ts',
  '/world/ultra/ultraGround.ts',
  '/sports/StreetChase.ts',
  '/world/ultra/water/UltraRiver.ts',
  '/world/ultra/green/UltraTrees.ts',
  '/benchmark/flight.ts',
  '/city/ultraDogs.ts',
  '/missions/technical/ultraTree.ts',
  '/people/ultra/ultraAssets.ts',
  '/people/ultra/ultraReadyPeople.ts',
  '/physics/ultra/ultraStall.ts',
  '/vehicles/ultra/metroCar.ts',
  '/world/ultra/grass.ts',
  '/world/ultra/printMap.ts',
  '/world/ultra/puffs.ts',
  '/world/ultra/quay.ts',
  // Velké JSONy a parkovací chunk: neúspěšný import si prohlížeč pamatuje,
  // stejně jako u pozdních modulů výše dostane druhý pokus s čerstvou adresou.
  'marathonRoute.json',
  'parking-zones',
  '\0i18n-cs',
  '\0i18n-en',
  '/@dimforge/rapier3d-compat/dist/rapier.mjs',
];

/** Verze a commit do hlavičky stránky pro hlášení chyb (#1218). V index.html, ne v kódu: commit by jinak při každém
 * sestavení změnil otisk velkých souborů a prohlížeč by je stahoval znovu. */
function buildMetaPlugin(): Plugin {
  return {
    name: 'build-meta',
    transformIndexHtml(html) {
      const { version, release } = JSON.parse(readFileSync(resolve(rootDir, 'package.json'), 'utf8')) as { version: string; release?: unknown };
      const tag = releaseTag(release);
      let sha = process.env.VITE_BUILD_SHA || process.env.GITHUB_SHA || '';
      // obraz Dockeru nemá git; bez předaného commitu zůstane jen verze
      if (!sha) try { sha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: rootDir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch { /* bez gitu */ }
      const commit = /^[0-9a-f]{7,40}/.exec(sha)?.[0].slice(0, 12) ?? '';
      // Náhradní obrazovka musí fungovat i bez jediného načteného modulu.
      const keys = ['ui.loading', 'ui.tagline', 'ui.load.place', 'ui.load.fact', 'ui.load.percent', 'ui.load.retry', 'ui.load.moduleFailed', 'ui.load.moduleReload'] as const;
      const subset = (dict: typeof bootCs) => Object.fromEntries(keys.map(k => {
        const value = dict[k];
        if (typeof value !== 'string' || !value.trim()) throw new Error(`Chybí text pro první obrazovku: ${k}`);
        return [k, value];
      }));
      const messages = JSON.stringify({ cs: subset(bootCs), en: subset(bootEn) }).replace(/</g, '\\u003c');
      // Odkazy připravíme z vlastních slovníků už při sestavení. Při změně jazyka se jen zkopírují uzly.
      const credits = Object.entries({ cs: bootCs, en: bootEn }).flatMap(([lang, dict]) =>
        ['ui.credits', 'ui.outdoorFitnessCredits', 'ui.creditsShort', 'ui.creditsAll'].map(key =>
          `<template id="failure-${lang}-${key}">${dict[key]}</template>`)).join('\n');
      return {
        html: html.replace(/(<script id="failure-texts" type="application\/json">)null/i, (_, tag) => credits + '\n' + tag + messages),
        tags: [
          { tag: 'meta', attrs: { name: 'build', content: `${version} ${commit}`.trim() }, injectTo: 'head' },
          ...(tag ? [{ tag: 'meta', attrs: { name: 'release', content: tag }, injectTo: 'head' as const }] : []),
        ],
      };
    },
  };
}

/** Z modulu v src/i18n/strings/*.ts nechá pro produkční build jen požadovaný jazyk (cs nebo en). */
function extractLangModule(fileName: string, lang: 'cs' | 'en'): string {
  const other = lang === 'cs' ? 'en' : 'cs';
  const source = readFileSync(resolve(stringsDir, fileName), 'utf8');
  const js = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  }).outputText;
  const sf = ts.createSourceFile(fileName, js, ts.ScriptTarget.ES2022, true);
  let hasLang = false;
  let removeRange: [number, number] | null = null;
  for (const stmt of sf.statements) {
    if (!ts.isVariableStatement(stmt) || stmt.declarationList.declarations.length !== 1) continue;
    const decl = stmt.declarationList.declarations[0];
    if (!ts.isIdentifier(decl.name)) continue;
    if (decl.name.text === lang) hasLang = true;
    else if (decl.name.text === other) removeRange = [stmt.getFullStart(), stmt.getEnd()];
  }
  if (!hasLang || !removeRange) {
    throw new Error(`i18n-split: ${fileName} musí exportovat oba slovníky cs a en.`);
  }
  return js.slice(0, removeRange[0]) + js.slice(removeRange[1]);
}

/** Oddělí slovníky cs a en do samostatných líných chunků (stáhne se jen aktivní jazyk). */
function i18nSplitPlugin(): Plugin {
  return {
    name: 'i18n-split',
    apply: 'build',
    resolveId(id) {
      if (id === 'virtual:i18n-cs') return '\0i18n-cs';
      if (id === 'virtual:i18n-en') return '\0i18n-en';
      if (id.startsWith('virtual:i18n-part:')) return `\0${id.slice('virtual:'.length)}`;
      return null;
    },
    load(id) {
      if (id.replaceAll('\\', '/') === dictLoaderPath) {
        return {
          code: [
            'export const initialDicts = {};',
            'export async function loadLangDict(lang) {',
            '  return lang === "en"',
            '    ? (await import("virtual:i18n-en")).default',
            '    : (await import("virtual:i18n-cs")).default;',
            '}',
          ].join('\n'),
          map: null,
        };
      }
      if (id === '\0i18n-cs' || id === '\0i18n-en') {
        const lang = id === '\0i18n-en' ? 'en' : 'cs';
        const files = readdirSync(stringsDir).filter(f => f.endsWith('.ts')).sort();
        const imports = files.map((f, i) => `import { ${lang} as a${i} } from "virtual:i18n-part:${lang}:${f}";`);
        const spreads = files.map((_, i) => `...a${i}`).join(', ');
        return { code: `${imports.join('\n')}\nexport default { ${spreads} };\n`, map: null };
      }
      if (id.startsWith('\0i18n-part:')) {
        const [, lang, fileName] = id.split(':');
        if ((lang !== 'cs' && lang !== 'en') || !fileName) return null;
        return { code: extractLangModule(fileName, lang), map: null };
      }
      return null;
    },
  };
}

let packedIprRegistryCode: string | null = null;
/** Při produkčním buildu zkomprimuje src/data/iprBuildingTiles.json do kompaktního base64 řetězce. */
function iprRegistryPackPlugin(): Plugin {
  const virtualId = '\0ipr-building-tiles.js';
  return {
    name: 'ipr-registry-pack',
    enforce: 'pre',
    apply: 'build',
    async resolveId(source, importer, options) {
      if (!source.endsWith('iprBuildingTiles.json')) return null;
      const resolved = await this.resolve(source, importer, { ...options, skipSelf: true });
      if (resolved && resolved.id.replaceAll('\\', '/') === iprRegistryPath) return virtualId;
      return null;
    },
    load(id) {
      if (id !== virtualId) return null;
      if (!packedIprRegistryCode) {
        const raw = JSON.parse(readFileSync(iprRegistryPath, 'utf8'));
        packedIprRegistryCode = `export default ${JSON.stringify(packIprRegistry(raw))};\n`;
      }
      return { code: packedIprRegistryCode, map: null };
    },
  };
}

/** Vyjme 4,1 MB base64 WASM z @dimforge/rapier3d-compat do samostatného .wasm assetu
 * (bez parsování a base64 dekódování na hlavním vlákně). Čekání bez dat zruší síťový požadavek. */
function rapierWasmExternalPlugin(): Plugin {
  let wasmRefId: string | null = null;
  return {
    name: 'rapier-wasm-external',
    apply: 'build',
    buildStart() {
      wasmRefId = null;
    },
    transform(code, id) {
      if (!id.replaceAll('\\', '/').endsWith('/@dimforge/rapier3d-compat/dist/rapier.mjs')) return null;
      const match = /(\w+)\.toByteArray\("([A-Za-z0-9+/=]{100000,})"\)\.buffer/.exec(code);
      if (!match) {
        throw new Error('rapier-wasm-external: v rapier.mjs chybí vložený base64 WASM.');
      }
      const wasmBytes = Buffer.from(match[2], 'base64');
      if (wasmBytes.length < 4 || wasmBytes[0] !== 0x00 || wasmBytes[1] !== 0x61 || wasmBytes[2] !== 0x73 || wasmBytes[3] !== 0x6d) {
        throw new Error('rapier-wasm-external: dekódovaný WASM nemá platnou hlavičku.');
      }
      if (!wasmRefId) {
        wasmRefId = this.emitFile({
          type: 'asset',
          name: 'rapier_wasm3d_bg.wasm',
          source: wasmBytes,
        });
      }
      // Volání Rapieru je v generátoru řízeném jeho async zavaděčem.
      const replaced = `import { requireIdleBytes as __rapierWasm } from ${JSON.stringify(idleFetchPath)};\n`
        + code.slice(0, match.index)
        + `(yield __rapierWasm(import.meta.ROLLUP_FILE_URL_${wasmRefId}, { idleMs: 10000, label: "Rapier WASM" }))`
        + code.slice(match.index + match[0].length);
      return { code: replaced, map: null };
    },
  };
}

/** Oddělí parkovací zóny P1 (101 kB JSON) z Game.js do líného chunku načteného až při vlastním autě. */
function parkingZonesSplitPlugin(): Plugin {
  const virtualId = '\0parking-zones';
  return {
    name: 'parking-zones-split',
    apply: 'build',
    resolveId(id) {
      if (id === 'virtual:parking-zones') return virtualId;
      return null;
    },
    load(id) {
      const norm = id.replaceAll('\\', '/');
      if (norm === parkingZonesLoaderPath) {
        return {
          code: [
            'export const initialParkingZones = null;',
            'export async function loadParkingZones() {',
            '  return (await import("virtual:parking-zones")).default;',
            '}',
          ].join('\n'),
          map: null,
        };
      }
      if (id === virtualId) {
        const blue = JSON.stringify(resolve(rootDir, 'src/data/parking-blue-p1.json').replaceAll('\\', '/'));
        const mixed = JSON.stringify(resolve(rootDir, 'src/data/parking-mixed-p1.json').replaceAll('\\', '/'));
        return {
          code: `import rings from ${blue};\nimport mixed from ${mixed};\nexport default { rings, mixed };\n`,
          map: null,
        };
      }
      return null;
    },
  };
}

/** Zabalí tramSupports.json (168 kB JSON) do kompaktního binárního assetu (~65 kB) načítaného mimo Game.js. */
function tramSupportsPackPlugin(): Plugin {
  let assetRefId: string | null = null;
  return {
    name: 'tram-supports-pack',
    apply: 'build',
    buildStart() {
      assetRefId = null;
    },
    load(id) {
      if (id.replaceAll('\\', '/') !== tramSupportsLoaderPath) return null;
      if (!assetRefId) {
        const raw = JSON.parse(readFileSync(tramSupportsJsonPath, 'utf8')) as Record<string, number[]>;
        assetRefId = this.emitFile({
          type: 'asset',
          name: 'tramSupports.bin',
          source: packTramSupports(raw),
        });
      }
      return {
        code: [
          'import { unpackTramSupports } from "./tramSupportsPack";',
          'import { requireIdleBytes } from "../data/idleFetch";',
          'export const initialTramSupports = null;',
          'export async function loadTramSupports() {',
          `  const bytes = await requireIdleBytes(import.meta.ROLLUP_FILE_URL_${assetRefId}, { idleMs: 10000, label: "tramSupports" });`,
          '  return unpackTramSupports(new Uint8Array(bytes));',
          '}',
        ].join('\n'),
        map: null,
      };
    },
  };
}

const samostatnyTest = 'tests/unit/bridgeLod.test.ts';

// base './' kvůli GitHub Pages (repo podcesta)
export default defineConfig({
  base: './',
  plugins: [
    terrainZlibBrowserPlugin(),
    retryLateImports(lateModules),
    buildMetaPlugin(),
    i18nSplitPlugin(),
    iprRegistryPackPlugin(),
    rapierWasmExternalPlugin(),
    parkingZonesSplitPlugin(),
    tramSupportsPackPlugin(),
  ],
  // Rolldown si u workerů drží i nepoužité slovníky a velkou část three.js, protože čtení vlastnosti bere jako vedlejší
  // účinek. Ve workerech není DOM, kde by na takovém čtení záleželo (vynucené přepočítání stránky).
  worker: {
    plugins: () => [terrainZlibBrowserPlugin(), iprRegistryPackPlugin()],
    rolldownOptions: { treeshake: { propertyReadSideEffects: false } },
  },
  // Balíček má `browser` pole s UMD; Vite 8 ho na rozdíl od Vite 6 upřednostní. Zůstaneme u ESM.
  resolve: { alias: [{ find: /^polygon-clipping$/, replacement: 'polygon-clipping/dist/polygon-clipping.esm.js' }] },
  // Vitest 5 by jinak mazal zaznamenaná volání před každým testem, i ta ze společné přípravy.
  // Stavba všech mostů v bridgeLod.test.ts má v beforeAll limit 5 s. Souběžně s ostatními workery trvá v CI několikrát déle,
  // proto tento soubor běží až po nich, sám (#1383).
  test: {
    setupFiles: ['tests/lib/yieldBetweenTests.ts'],
    clearMocks: false,
    projects: [
      { extends: true, test: { name: 'soubezne', exclude: ['**/node_modules/**', '**/.git/**', samostatnyTest], sequence: { groupOrder: 0 } } },
      { extends: true, test: { name: 'samostatne', include: [samostatnyTest], sequence: { groupOrder: 1 } } },
    ],
  },
  // Jen vývojový server. Závislost nalezená až za běhu (worker, odložený modul) by uprostřed testu znovu načetla hru.
  // Vstupy jsou vyjmenované: bez nich Vite prochází všechna HTML v repu a na stránce, kterou neumí přeložit
  // (tools/physics-lab), přípravu vzdá celou. Úplnost seznamu hlídá tests/unit/viteOptimizeDeps.test.ts.
  optimizeDeps: {
    entries: ['index.html', 'tests/dev/**/*.html'],
    include: [
      'three',
      'three/addons/utils/BufferGeometryUtils.js',
      'three/addons/utils/SkeletonUtils.js',
      'three/examples/jsm/environments/RoomEnvironment.js',
      'three/examples/jsm/geometries/RoundedBoxGeometry.js',
      'three/examples/jsm/loaders/GLTFLoader.js',
      'three/examples/jsm/postprocessing/Pass.js',
      'three/examples/jsm/postprocessing/UnrealBloomPass.js',
      'three/examples/jsm/utils/BufferGeometryUtils.js',
      '@dimforge/rapier3d-compat',
      'earcut',
      'polygon-clipping',
    ],
  },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1500,
    // Sdílené moduly, které se stejně stahují se vstupem, v jednom souboru. Bez toho jich Rolldown od startu žádá
    // skoro dvakrát tolik než Rollup.
    rolldownOptions: { output: { codeSplitting: { groups: [
      { name: 'three', test: /[\\/]node_modules[\\/]three[\\/]build[\\/]/, priority: 2 },
      { name: 'shared', tags: ['$initial'], minShareCount: 1, priority: 1 },
    ] } } },
  },
  server: {
    host: true,
    // Jednotkové testy sleduje Vitest. Vite je pro obnovení simulace nepotřebuje.
    watch: process.env.VITEST ? undefined : { ignored: [resolve(rootDir, 'tests/unit')] },
  },
});
