import { ShaderChunk } from 'three';

/**
 * Tabulka odrazivosti (DFG). Materiál s `PLAIN_DFG` ji v Ultra nahradí výpočtem a ušetří texturu: terén by jich se
 * třemi stínovými mapami potřeboval 17 a řada karet jich v shaderu má 16. Výpočet: B. Karis, Unreal Engine 4 Mobile.
 */
const CITY_DFG = /* glsl */ `uniform sampler2D dfgLUT;
vec2 cityDfg( vec2 p ) {
#if defined( PLAIN_DFG ) && defined( USE_ENVMAP )
  vec4 r = p.x * vec4( -1.0, -0.0275, -0.572, 0.022 ) + vec4( 1.0, 0.0425, 1.04, -0.04 );
  return vec2( -1.04, 1.04 ) * ( min( r.x * r.x, exp2( -9.28 * p.y ) ) * r.x + r.y ) + r.zw;
#else
  return textureLod( dfgLUT, p, 0.0 ).rg;
#endif
}`;

/**
 * Stín Slunce ze tří map: 0 = 90 m kolem hráče (nastavení `shadowRange`; její měřítko nese shadowRadius mapy 1), 1 = podrobná před kamerou, 2 = vzdálená. Okraj se rozšiřuje podle
 * toho, jak daleko nad plochou je to, co stíní (Slunce je kotouč, ne bod): u paty sloupu ostrý, pod střechou měkký.
 */
const CASCADES = /* glsl */ `
#if defined( USE_SHADOWMAP ) && defined( SHADOWMAP_TYPE_PCF ) && NUM_DIR_LIGHT_SHADOWS > 2
#define CASCADES
#if ( defined( USE_CLEARCOAT ) || defined( USE_SHEEN ) ) && ! defined( SHADOW_BACK )
#define SHADOW_BACK
#endif
// hloubka stínové kamery map 0 a 1 (UltraShadows, Sky): 1 až 600 m
#define CASCADE_DEPTH 599.0
float cascadeInside( vec3 c ) {
  vec2 e = abs( c.xy - 0.5 ) * 2.0;
  return c.z <= 1.0 ? 1.0 - smoothstep( 0.86, 0.98, max( e.x, e.y ) ) : 0.0;
}
float softShadow( sampler2DShadow map, vec3 c, float bias, float perMeter, float phi ) {
  c.z += bias;
  float close = 0.0, high = 0.0;
  for ( int i = 0; i < 4; i ++ ) {
    vec2 o = c.xy + vogelDiskSample( i, 4, phi ) * 0.24 * perMeter;
    close += textureLod( map, vec3( o, c.z - 3.0 / CASCADE_DEPTH ), 0.0 );
    high += textureLod( map, vec3( o, c.z - 11.0 / CASCADE_DEPTH ), 0.0 );
  }
  float radius = mix( mix( 0.24, 0.1, high * 0.25 ), 0.035, close * 0.25 ) * perMeter;
  float lit = 0.0;
  for ( int i = 0; i < 16; i ++ ) lit += textureLod( map, vec3( c.xy + vogelDiskSample( i, 16, phi ) * radius, c.z ), 0.0 );
  return lit / 16.0;
}
float getCascadeShadow() {
  // Úvodní panorama nechává kaskádová světla připojená kvůli shodnému klíči programů (NUM_DIR_LIGHT_SHADOWS = 3),
  // ale bez vlastních map a s nulovou silou: tehdy se kreslí přesně tentýž stín Slunce jako bez kaskád.
  if ( directionalLightShadows[ 1 ].shadowIntensity <= 0.0 ) {
    return getShadow( directionalShadowMap[ 0 ], directionalLightShadows[ 0 ].shadowMapSize, directionalLightShadows[ 0 ].shadowIntensity, directionalLightShadows[ 0 ].shadowBias, directionalLightShadows[ 0 ].shadowRadius, vDirectionalShadowCoord[ 0 ] );
  }
  float phi = interleavedGradientNoise( gl_FragCoord.xy ) * PI2;
  vec3 c0 = vDirectionalShadowCoord[ 0 ].xyz, c1 = vDirectionalShadowCoord[ 1 ].xyz, c2 = vDirectionalShadowCoord[ 2 ].xyz;
  float in0 = cascadeInside( c0 ), in1 = cascadeInside( c1 ), lit = 1.0;
  if ( in0 < 1.0 && in1 < 1.0 ) {
    float in2 = cascadeInside( c2 );
    if ( in2 > 0.0 ) {
      float far = getShadow( directionalShadowMap[ 2 ], directionalLightShadows[ 2 ].shadowMapSize, 1.0, directionalLightShadows[ 2 ].shadowBias, directionalLightShadows[ 2 ].shadowRadius, vDirectionalShadowCoord[ 2 ] );
      lit = mix( 1.0, far, in2 );
    }
  }
  if ( in0 > 0.0 && in1 < 1.0 ) lit = mix( lit, softShadow( directionalShadowMap[ 0 ], c0, directionalLightShadows[ 0 ].shadowBias, directionalLightShadows[ 1 ].shadowRadius, phi ), in0 );
  if ( in1 > 0.0 ) lit = mix( lit, softShadow( directionalShadowMap[ 1 ], c1, directionalLightShadows[ 1 ].shadowBias, 1.0 / 40.0, phi ), in1 );
  return mix( 1.0, lit, directionalLightShadows[ 0 ].shadowIntensity );
}
#endif
`;

/**
 * Syntetické světlo oblohy a ambientní světlo ve městě jsou kalibrované pro Lambertovu
 * odezvu r180. Odrazy z map prostředí nadále počítá fyzikální model r188.
 */
export function installCityLighting(): void {
  if (installed) return;
  const table = /textureLod\( dfgLUT, (vec2\( [\w.]+, \w+ \)), 0\.0 \)\.rg/;

  // Mapy prostředí k těmto hodnotám přičte lights_fragment_maps.
  const lighting = ShaderChunk.lights_fragment_begin.replace(
    /(#if defined\( RE_IndirectSpecular \))[\s\S]*$/,
    '$1\n\tvec3 radiance = vec3( 0.0 );\n\tvec3 clearcoatRadiance = vec3( 0.0 );\n#endif\n',
  ).replace(table, 'cityDfg( $1 )');
  const physical = ShaderChunk.lights_physical_pars_fragment
    .replace(table, 'cityDfg( $1 )')
    .replace('uniform sampler2D dfgLUT;', CITY_DFG)
    .replace(
      'reflectedLight.directSpecular += irradiance * specularBRDF * material.multiScatteringCompensation;',
      `#ifdef USE_ENVMAP
        reflectedLight.directSpecular += irradiance * specularBRDF * material.multiScatteringCompensation;
      #else
        reflectedLight.directSpecular += irradiance * specularBRDF;
      #endif`,
    )
    .replace(
      'reflectedLight.directDiffuse += irradiance * diffuseBRDF * ( 1.0 - F );',
      `#if defined( USE_ENVMAP ) || defined( USE_DIFFUSE_ROUGHNESS )
        reflectedLight.directDiffuse += irradiance * diffuseBRDF * ( 1.0 - F );
      #else
        reflectedLight.directDiffuse += irradiance * diffuseBRDF;
      #endif`,
    )
    .replace(
      'vec3 diffuse = irradiance * BRDF_Lambert( material.diffuseContribution ) * ( 1.0 - singleScattering - multiScattering );',
      `vec3 diffuse = irradiance * BRDF_Lambert( material.diffuseContribution );
      #ifdef USE_ENVMAP
        diffuse *= 1.0 - singleScattering - multiScattering;
      #endif`,
    );

  // Mapa odlesků (jen Ultra, render/SkyReflections.ts) dává jen lesk. Rozptýlené světlo oblohy už obsahuje
  // polokulové světlo, podruhé by zesvětlilo stíny.
  const maps = ShaderChunk.lights_fragment_maps.replace('irradiance += getIBLIrradiance( geometryNormal );', '')
    // Matné povrchy (asfalt, dlažba, omítka) vidí z ulice jen úzký pruh oblohy, zbytek jsou domy. Mapa odlesků má oblohu
    // celou a tmavý asfalt by jinak zmodral.
    .replace('radiance += iblRadiance;', `float matte = smoothstep( 0.35, 0.75, material.roughness );
	radiance += mix( iblRadiance, vec3( dot( iblRadiance, vec3( 0.2126, 0.7152, 0.0722 ) ) ) * vec3( 0.74, 0.7, 0.65 ), matte );`);

  // Kaskády stínů (jen Ultra, render/UltraShadows.ts): první světlo svítí, další dvě nesou jen své stínové mapy.
  // Plochu odvrácenou od Slunce násobí model povrchu nulou, stín (až 40 čtení map) se pro ni proto nehledá. `SHADOW_BACK` si
  // definuje materiál, který světlo pouští i zezadu vlastním RE_Direct; lak a samet mají v osvětlení další členy.
  const cascades = lighting
    .replace(/#if defined\( USE_SHADOWMAP \) && \( UNROLLED_LOOP_INDEX < NUM_DIR_LIGHT_SHADOWS \)\s+directionalLightShadow = /, `#ifdef CASCADES
      #if UNROLLED_LOOP_INDEX == 0
        #ifdef SHADOW_BACK
          directLight.color *= ( directLight.visible && receiveShadow ) ? getCascadeShadow() : 1.0;
        #else
          if ( directLight.visible && receiveShadow && dot( geometryNormal, directLight.direction ) > 0.0 ) directLight.color *= getCascadeShadow();
        #endif
      #endif
    #elif defined( USE_SHADOWMAP ) && ( UNROLLED_LOOP_INDEX < NUM_DIR_LIGHT_SHADOWS )
      directionalLightShadow = `)
    .replace(/(directionalLightShadow\.shadowRadius, vDirectionalShadowCoord\[ i \] \) : 1\.0;\s+#endif\s+)(RE_Direct\([^;]+;)/,
      '$1#if ! defined( CASCADES ) || UNROLLED_LOOP_INDEX == 0\n    $2\n    #endif');

  ShaderChunk.lights_fragment_maps = maps;
  ShaderChunk.lights_fragment_begin = cascades;
  ShaderChunk.shadowmap_pars_fragment += CASCADES;
  ShaderChunk.lights_physical_pars_fragment = physical;
  installed = true;
}

let installed = false;
