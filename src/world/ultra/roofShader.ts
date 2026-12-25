// Střechy Ultra (docs/ULTRA-POVRCHY.md): bobrovky, břidlice, falcovaný plech a měď s hloubkou, v ploše střechy stejné sítě.
// Kód běží v téže větvi materiálu domů jako fasády a používá jejich pomocné funkce a pole textur (facadeShader.ts).
import { COVER } from '../roofDetails';

const f1 = (n: number): string => n.toFixed(1);

export const roofCommon = /* glsl */ `
const vec3 CLAY = vec3(0.305, 0.118, 0.072); // průměrná pražská pálená taška
bool gRoof = false; int gCover; vec2 gTile; // druh krytiny a rozměr tašky (šířka, viditelná část řady)
/** výška krytiny nad podkladem (m); id = číslo tašky */
float uRoofH(vec2 p, out vec2 id) {
  if (gCover >= 2) {
    // pásy plechu s dvojitou stojatou drážkou, příčné ležaté drážky na vazbu
    float x = p.x / gTile.x, k = floor(x), d = abs(x - k - 0.5) * gTile.x, y = p.y / 2.1 + 0.5 * mod(k, 2.0), r = floor(y), c = (y - r) * 2.1;
    id = vec2(k, r);
    float seam = clamp((gTile.x * 0.5 - d) / 0.011, 0.0, 1.0);
    return 0.030 * (1.0 - seam * seam * (3.0 - 2.0 * seam)) + 0.005 * (1.0 - clamp(c / 0.02, 0.0, 1.0));
  }
  float y = p.y / gTile.y, row = floor(y), f = y - row, x, k, s;
  x = p.x / gTile.x + 0.5 * mod(row, 2.0); k = floor(x); s = 2.0 * (x - k) - 1.0;
  // spodní hrana tašky: bobrovka oblá, břidlice skoro rovná; pod ní je vidět taška nižší řady
  float lip = (gCover == 0 ? 0.42 : 0.10) * s * s;
  if (f < lip) { row -= 1.0; f += 1.0; x = p.x / gTile.x + 0.5 * mod(row, 2.0); k = floor(x); s = 2.0 * (x - k) - 1.0; lip = (gCover == 0 ? 0.42 : 0.10) * s * s; }
  id = vec2(k, row);
  float a = uh2(id + 3.0), t = gCover == 0 ? 0.017 : 0.008, w = 0.5 * gTile.x * (1.0 - abs(s));
  float h = t * (1.05 - 0.55 * f) + t * 0.35 * (a - 0.5) * (1.0 - f);
  return h * clamp(w / 0.004, 0.15, 1.0) * clamp((f - lip) * gTile.y / 0.003 + 0.55, 0.0, 1.0);
}
/** odstín jedné tašky: každá jiný, občas přepálená nebo nově vyměněná */
vec3 uTileTone(vec2 id) {
  float a = uh2(id + 11.0), b = uh2(id * 1.7 + 5.0);
  if (gCover == 1) return mix(vec3(0.74, 0.76, 0.82), vec3(1.22, 1.20, 1.16), a);
  return b > 0.96 ? vec3(0.66, 0.63, 0.64) : b < 0.04 ? vec3(1.22, 1.14, 1.04) : mix(vec3(0.85, 0.82, 0.80), vec3(1.12, 1.08, 1.02), a);
}
`;

/** nahrazuje kresbu krytiny z běžného shaderu; `grain` = vrstva pole se zrnem */
export const roofBranch = (grain: string): string => /* glsl */ `
  gRoof = true;
  float cover = floor(vFac.z - ${f1(COVER.tile)} + 0.5);
  gCover = int(cover);
  vec3 base = diffuseColor.rgb, nv = normalize(vNormal), nw = nv * mat3(viewMatrix), rel = -vViewPosition * mat3(viewMatrix);
  float hs = uh2(floor(base.rg * 255.0 + 0.5) + floor(base.b * 255.0 + 0.5) * 0.37);
  // Krytinu určují jen data domu: šedý plech se nikdy nedomýšlí ze sklonu. Vodorovná plocha s taškou bývá náhradní střecha
  // domu, kterému se šikmá nevešla do obrysu, a svislá je štít nebo bok vikýře zaměřené střechy
  bool flatTop = nw.y > 0.982;
  gTile = gCover == 0 ? vec2(0.180, 0.150) : gCover == 1 ? vec2(0.260, 0.190) : vec2(0.56, 2.1);
  // rovina střechy: x podél okapu, y po spádu vzhůru. Zaměřené střechy mají trojúhelníky pootočené o zlomky stupně,
  // proto má kresba směr a sklon po krocích: sousední trojúhelníky jedné plochy na sebe navazují.
  // Vodorovná plocha má řady podél nejdelší hrany domu (roofRidges.ts)
  float ang = flatTop && vGabK.x < -0.5 && vGabK.y > 0.0 ? vGabK.y * 3.14159 : length(nw.xz) < 0.05 ? 0.0 : floor(atan(-nw.x, nw.z) / 0.0524 + 0.5) * 0.0524;
  vec2 dir = vec2(cos(ang), sin(ang)), alt = flatTop ? vec2(dir.y, -dir.x) : vec2(0.0);
  float rise = flatTop ? 0.0 : floor(12.0 / max(length(nw.xz), 0.15) + 0.5) / 12.0;
  vec3 T = flatTop ? viewMatrix[0].xyz * dir.x + viewMatrix[2].xyz * dir.y : cross(viewMatrix[1].xyz, nv);
  T = normalize(T - nv * dot(nv, T)); vec3 U = cross(nv, T); uT = T; uUp = U;
  vec2 pr = vec2(dot(rel.xz, dir), rel.y * rise + dot(rel.xz, alt)), p = pr + vec2(dot(cameraPosition.xz, dir), cameraPosition.y * rise + dot(cameraPosition.xz, alt));
  float eaveY = flatTop ? 9.0 : -vFac.y - 1.0; // od okapu po spádu; jen u střech z obrysu, u zaměřených je velké
  uGx = vec2(dFdx(pr.x), dFdx(pr.y)); uGy = vec2(dFdy(pr.x), dFdy(pr.y));
  float px = max(length(uGx), length(uGy)), pm = min(length(uGx), length(uGy)), size = gCover >= 2 ? 0.10 : gTile.y, top = gCover >= 2 ? 0.035 : 0.02;
  float near = 1.0 - smoothstep(0.22, 0.62, px / size);
  // Šikmo viděná strana má stopu pixelu protáhlou a reliéf na ní končí dřív než na straně ke kameře. Kresba tašek
  // (odstíny a spáry) proto pokračuje průměrem čtyř vzorků podél delší osy a hladká plocha má stejný průměrný jas
  float drawn = gCover >= 2 ? near : 1.0 - smoothstep(0.22, 0.62, max(pm, px * 0.25) / size);
  float meanCrease = gCover == 0 ? 0.12 : gCover == 1 ? 0.05 : 0.0, meanShade = gCover == 0 ? 0.035 : 0.0;
  vec3 V = vec3(dot(vViewPosition, T), dot(vViewPosition, U), dot(vViewPosition, nv)), S = vec3(0.0, 0.0, -1.0);
  #if NUM_DIR_LIGHTS > 0
  S = vec3(dot(directionalLights[0].direction, T), dot(directionalLights[0].direction, U), dot(directionalLights[0].direction, nv));
  #endif
  vec2 q = p, id, slope = vec2(0.0); float h = 0.0, crease = 0.0;
  if (near > 0.0) {
    vec2 vt = V.xy / max(V.z, 0.12 * length(V)); float prev = top;
    for (int i = 1; i <= 8; i++) {
      float hi = top * (1.0 - float(i) / 8.0); vec2 k = p + vt * hi * near;
      if (uRoofH(k, id) >= hi) {
        float lo = hi, up = prev;
        for (int j = 0; j < 3; j++) { float m = 0.5 * (lo + up); if (uRoofH(p + vt * m * near, id) > m) lo = m; else up = m; }
        q = p + vt * lo * near; break;
      }
      prev = hi;
    }
    float w = max(0.002, pm * 0.6); vec2 o;
    h = uRoofH(q, id);
    slope = vec2(uRoofH(q + vec2(w, 0.0), o) - uRoofH(q - vec2(w, 0.0), o), uRoofH(q + vec2(0.0, w), o) - uRoofH(q - vec2(0.0, w), o)) / (2.0 * w);
    slope = clamp(slope, -1.6, 1.6) * near;
    if (S.z > 0.0) {
      vec2 st = S.xy / max(S.z, 0.08); float occ = 0.0;
      for (int i = 1; i <= 4; i++) { float hi = h + (top - h) * float(i) * 0.25 + 0.001; occ = max(occ, smoothstep(0.0, 0.003, uRoofH(q + st * (hi - h), o) - hi)); }
      uSun = uSpec = 1.0 - occ * near;
    }
    crease = clamp((max(uRoofH(q + vec2(0.0, 0.018), o), uRoofH(q + vec2(0.012, 0.0), o)) - h) / top * 2.2, 0.0, 1.0) * near;
  }
  uRoofH(q, id);
  float a = uh2(id + 11.0), b = uh2(id * 1.7 + 5.0);
  vec3 tone = vec3(1.0);
  if (gCover < 2) {
    vec3 far = gCover == 0 ? vec3(0.981, 0.945, 0.904) : vec3(0.985); float farCrease = meanCrease;
    if (drawn > near) {
      vec2 axis = dot(uGx, uGx) > dot(uGy, uGy) ? uGx : uGy, o, n; vec3 sum = vec3(0.0); float dark = 0.0;
      for (int i = 0; i < 4; i++) {
        vec2 k = p + axis * (float(i) * 0.25 - 0.375); float at = uRoofH(k, o);
        sum += uTileTone(o); dark += clamp((uRoofH(k + vec2(0.0, 0.018), n) - at) / top * 2.2, 0.0, 1.0);
      }
      float on = (drawn - near) / (1.0 - near);
      far = mix(far, sum * 0.25, on); farCrease = mix(farCrease, dark * 0.25, on);
    }
    tone = mix(far, uTileTone(id), near); crease += farCrease * (1.0 - near);
    uSun *= 1.0 - meanShade * (1.0 - near); uSpec *= 1.0 - meanShade * (1.0 - near);
  }
  // skvrny ve více měřítkách: z dálky je střecha živá, ale nic se neopakuje
  vec2 wp = vFireWorldXZ + (rel.y + cameraPosition.y) * 0.31;
  float big = unoise(wp * 0.17 + hs * 40.0), mid = unoise(p * vec2(0.9, flatTop ? 0.8 : 0.35) + hs * 90.0), small = unoise(p * vec2(4.1, 2.3));
  float cell = near, wet = uWallWet, north = 0.5 - 0.5 * nw.z;
  vec3 col = base, grain = usTint(${grain}, q + vec2(a, b) * 3.0 * cell, 1.3);
  if (gCover == 0) {
    // sytá barva z dat se drží odstínu pálené hlíny: díly jedné střechy s různou barvou z OSM si zůstanou blízké
    col = mix(CLAY, col, 0.42);
    // pálená taška; starší střechy tmavší
    col *= tone * mix(vec3(1.0), grain, 0.55 * cell);
    col *= mix(1.10, 0.80, hs * 0.35 + 0.65 * smoothstep(0.35, 0.8, big)) * (0.90 + 0.22 * mid);
    // mech a lišejník: víc na severní straně, u okapu a ve spárách
    float moss = smoothstep(0.60, 0.84, 0.50 * big + 0.36 * small + 0.24 * north + 0.16 * (1.0 - smoothstep(0.0, 2.5, eaveY)) + 0.16 * crease * cell);
    col = mix(col, vec3(0.125, 0.110, 0.062) * (0.7 + 0.6 * small), moss * 0.50);
    float lichen = smoothstep(0.80, 0.86, unoise(q * 13.0 + 7.0)) * smoothstep(0.5, 0.7, mid) * (1.0 - smoothstep(0.010, 0.030, px));
    col = mix(col, vec3(0.42, 0.41, 0.33), lichen * 0.6);
    uRough = 0.86 - 0.42 * wet;
  } else if (gCover == 1) {
    col *= tone * mix(vec3(1.0), grain, 0.35 * cell) * (0.86 + 0.28 * mid);
    slope += (vec2(a, b) - 0.5) * 0.10 * cell;
    uRough = mix(0.52, 0.66, b) - 0.30 * wet;
  } else {
    // plech: pásy mírně jiné, lehce zvlněné; stékance po spádu, měď se zelenou patinou
    float run = unoise(vec2(p.x * 3.1, p.y * 0.16 + hs * 20.0));
    col *= (0.90 + 0.20 * a * (1.0 - smoothstep(0.10, 0.30, px))) * (0.96 + 0.07 * run) * (0.95 + 0.10 * mid);
    // stojaté drážky z dálky: čára s průměrem přes pixel, takže slábne a neblikají její hrany
    float sx = (0.5 - abs(fract(p.x / gTile.x) - 0.5)) * gTile.x, pw = abs(uGx.x) + abs(uGy.x) + 1e-4;
    col *= 1.0 - 0.62 * (1.0 - near) * clamp((0.5 * (0.045 + pw) - sx) / min(pw, 0.045), 0.0, 1.0) * min(1.0, 0.045 / pw) * (1.0 - smoothstep(0.16, 0.34, pw));
    if (gCover == 3) col = mix(col, vec3(0.135, 0.105, 0.075), smoothstep(0.62, 0.86, run * 0.6 + big * 0.5) * 0.55);
    else col = mix(col, col * vec3(0.80, 0.62, 0.50), smoothstep(0.66, 0.84, unoise(p * vec2(1.7, 0.4) + 30.0 + hs * 9.0)) * 0.14);
    slope += (vec2(unoise(p * vec2(2.3, 0.9) + a * 9.0), unoise(p * vec2(1.9, 1.3) + 17.0)) - 0.5) * 0.09 * cell;
    uRough = mix(gCover == 3 ? 0.62 : 0.42, 0.24, wet * 0.8);
  }
  // spáry a kouty pod přesahem řady
  uCav = 1.0 - 0.55 * crease; col *= 1.0 - 0.30 * crease;
  col *= 1.0 - (gCover == 0 ? 0.20 : 0.26) * wet;
  // plechový žlab podél okapu
  float gut = 1.0 - smoothstep(0.125, 0.13 + pm, eaveY);
  if (gut > 0.0 && eaveY > -0.05 && !flatTop) {
    float r = (eaveY - 0.06) / 0.065; col = mix(col, vec3(0.20, 0.205, 0.20) * (0.8 + 0.4 * mid), gut);
    slope = mix(slope, vec2(0.0, -r * 0.9), gut * near); uRough = mix(uRough, 0.42, gut); uCav = mix(uCav, 1.0 - 0.6 * smoothstep(0.5, 1.0, r), gut);
  }
  // hřebenáče a nárožní tašky (u plechu drážka): oblý pás podél hrany, po dílech s přesahem; vodorovnou plochu lemuje na kraji
  if (vGabK.x < -0.5) {
    vec3 e3 = vec3(vGab, vGabEnds.x); float rd = min(e3.x, min(e3.y, e3.z)), rw = gCover >= 2 ? 0.045 : 0.125, cap = 1.0 - smoothstep(rw - pm * 0.5, rw + pm * 0.5 + 0.003, rd);
    vec2 g = vec2(dFdx(rd), dFdy(rd)); float det = uGx.x * uGy.y - uGx.y * uGy.x;
    vec2 away = abs(det) > 1e-12 ? vec2(g.x * uGy.y - g.y * uGx.y, g.y * uGx.x - g.x * uGy.x) / det : vec2(0.0, -1.0);
    away /= max(length(away), 1e-3);
    float along = abs(away.y) > 0.8 ? p.x : p.y, k = along / 0.34, kf = k - floor(k), piece = uh2(vec2(floor(k), hs * 77.0)), fine = 1.0 - smoothstep(0.03, 0.12, pm);
    vec3 rc = gCover == 0 ? mix(CLAY, base, 0.42) * mix(0.70, 1.05, piece) : gCover == 1 ? vec3(0.20, 0.205, 0.205) : col * 0.85;
    rc *= (0.86 + 0.24 * small) * (gCover < 2 ? 1.0 - 0.45 * fine * (1.0 - smoothstep(0.02, 0.09, kf)) : 1.0) * (1.0 - 0.26 * wet);
    col = mix(col, rc, cap); slope = mix(slope, -away * rd / rw * 1.1, cap * fine);
    uCav = mix(uCav, 1.0, cap); uSun = mix(uSun, 1.0, cap); uSpec = mix(uSpec, 1.0, cap);
    // stín a malta těsně pod hřebenáčem
    float lip = (1.0 - smoothstep(0.0, 0.05 + pm, rd - rw)) * (1.0 - cap); uCav *= 1.0 - 0.45 * lip; col *= 1.0 - 0.25 * lip;
  }
  // sníh na strmé krytině: rovné a mírné plochy zasněží applySnow, od asi 52° jen poprašek ve spárách, u hřebene a okapu.
  // Na svislém štítu a boku vikýře (stand = 0) nedrží: jen tenký lem u horní hrany a slabě ve spárách tašek
  // pokrývka odtává stejně jako v applySnow (sklon, orientace, okraj od okapu): kde sníh sjel, je taška i reliéf
  float snowed = uSnowTop > 0.0 && uSnowTop < 1.0 ? roofSnowCoverage(vFireWorldXZ, nv, vRoofRise, uSnowTop) : uSnowTop;
  float bare = snowed * (1.0 - smoothstep(0.3, 0.62, nw.y));
  if (bare > 0.0) {
    float ridge = vGabK.x < -0.5 ? 1.0 - smoothstep(0.1, 1.1, min(vGab.x, min(vGab.y, vGabEnds.x))) : 0.0, drip = eaveY > -0.05 ? 1.0 - smoothstep(0.1, 1.3, eaveY) : 0.0;
    float drift = 0.55 * unoise(p * vec2(1.3, 0.8) + hs * 50.0) + 0.45 * unoise(p * vec2(6.5, 4.1)), row = gCover < 2 ? smoothstep(0.35, 1.0, fract(q.y / gTile.y)) * cell : 0.0;
    float dust = smoothstep(0.24, 0.72, drift + 0.34 * smoothstep(0.0, 0.5, nw.y) + 0.38 * max(ridge, drip) + 0.22 * row + 0.25 * crease);
    float stand = smoothstep(0.12, 0.30, nw.y), rim = vGabK.x < -0.5 ? 1.0 - smoothstep(0.10, 0.26 + 0.16 * drift, min(vGab.x, min(vGab.y, vGabEnds.x))) : 0.0;
    float lie = mix(max(0.75 * rim, 0.22 * row), 0.30 + 0.60 * dust, stand);
    col = mix(col, vec3(0.80, 0.83, 0.88), bare * lie); uRough = mix(uRough, 0.9, bare * mix(lie, dust, stand));
  }
  // pod sněhem se reliéf krytiny a hřebenáčů zarovná
  slope *= 1.0 - 0.8 * snowed * smoothstep(0.3, 0.62, nw.y);
  diffuseColor.rgb = col;
  uN = normalize(vec3(-slope, 1.0));
`;
