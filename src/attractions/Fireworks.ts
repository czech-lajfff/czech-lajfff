// Kreslení novoročního ohňostroje: všechno počítá shader z času a z parametrů pum, které jsou právě na obloze.
// Jiskry i jejich odraz ve Vltavě jsou jedno volání kreslení, kouř (jen Ultra) druhé; za snímek se nic nealokuje.
import * as THREE from 'three';
import { CITY_LIFE, CITY_SPARKS, citySparks } from './cityFireworkShow';
import { MAX_SHELLS, SHELL_LIFE, activeShells, showFlash, type Shell } from './fireworkShow';

/** jisker na pumu; každá je jeden plochý dílek (2 trojúhelníky) natažený v obraze podle směru letu */
const SPARKS = 260, PUFFS = 6;

const COMMON = `
  uniform vec4 uA[${MAX_SHELLS}], uB[${MAX_SHELLS}], uC[${MAX_SHELLS}];
  uniform float uTime, uScale;
  const float SPARKS = ${SPARKS}.0;
  float hash(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
  vec3 palette(float c) {
    if (c < 0.5) return vec3(1.0, 0.54, 0.12);
    if (c < 1.5) return vec3(1.0, 0.16, 0.12);
    if (c < 2.5) return vec3(0.2, 1.0, 0.32);
    if (c < 3.5) return vec3(0.22, 0.42, 1.0);
    if (c < 4.5) return vec3(0.85, 0.25, 1.0);
    if (c < 5.5) return vec3(0.2, 0.92, 1.0);
    if (c < 6.5) return vec3(1.0, 0.36, 0.62);
    return vec3(0.95, 0.95, 1.0);
  }
  float lifeOf(int type) { return ${SHELL_LIFE.map((l, i) => (i < SHELL_LIFE.length - 1 ? `type == ${i} ? ${l.toFixed(1)} : ` : l.toFixed(1))).join('')}; }
`;

const SPARK_VERTEX = `
  ${COMMON}
  uniform float uCount, uWater, uMirrorGain;
  uniform int uMirrored;
  uniform vec2 uViewport;
  #ifdef CITY_SPARKS
    attribute vec2 aSpark;
  #endif
  varying vec4 vC;
  /** poloha v dílku v pixelech: x od hlavy k ocasu, y napříč */
  varying vec2 vQ;
  /** délka stopy a poloměr záře v pixelech, odraz */
  varying vec3 vShape;
  void main() {
    // jedna instance = všechny dílky jedné pumy, s odrazem dvě za sebou
    #ifdef CITY_SPARKS
      int i = int(aSpark.x);
      float id = aSpark.y;
    #else
      int i = uMirrored == 1 ? gl_InstanceID / 2 : gl_InstanceID;
      float id = position.y;
    #endif
    vec4 A = uA[i], B = uB[i], C = uC[i];
    float tailEnd = position.z > 0.5 && position.z < 2.5 ? 1.0 : 0.0, side = position.z > 1.5 ? 1.0 : -1.0;
    int type = int(C.x);
    float h1 = hash(id + C.y * 311.0), h2 = hash(id * 1.7 + C.y * 97.0 + 3.1), h3 = hash(id * 2.3 + C.y * 53.0 + 7.7), h4 = hash(id * 3.9 + C.y * 29.0 + 1.3);
    vec3 c1 = palette(mod(C.w, 8.0)), c2 = palette(floor(C.w / 8.0));
    vec3 head = B.xyz, tail = B.xyz, color = vec3(1.0);
    float alpha = 1.0, size = 3.6, glow = 0.0;
    if (uTime < B.w) {
      // raketa: jediný dílek se stopou
      float t = uTime - A.w, whole = B.w - A.w;
      if (id > 0.5 || t < 0.0) alpha = 0.0;
      for (int k = 0; k < 2; k++) {
        float s = clamp((t - float(k) * 0.45) / whole, 0.0, 1.0);
        vec3 p = vec3(mix(A.x, B.x, s), mix(A.y, B.y, 1.0 - (1.0 - s) * (1.0 - s)), mix(A.z, B.z, s));
        p.x += sin(s * 23.0 + C.y * 40.0) * 1.2 * s;
        if (k == 0) head = p; else tail = p;
      }
      color = vec3(1.0, 0.64, 0.28);
      size = 3.2;
    } else {
      float age = uTime - B.w;
      #ifdef CITY_SPARKS
        float life = ${CITY_LIFE};
      #else
        float life = lifeOf(type);
      #endif
      if (id < 0.5) {
        // krátký záblesk uprostřed výbuchu
        size = C.z * 0.5;
        color = mix(vec3(1.0, 0.92, 0.78), c1, 0.5);
        alpha = 0.55 * (1.0 - smoothstep(0.02, 0.28, age));
        #ifdef CITY_SPARKS
          size = C.z * 0.34;
          alpha = 0.4 * (1.0 - smoothstep(0.08, 0.56, age));
        #endif
        glow = 1.0;
      } else {
        float th = h2 * 6.2831853, u = h1 * 2.0 - 1.0, q = sqrt(max(0.0, 1.0 - u * u));
        vec3 dir = vec3(q * cos(th), u, q * sin(th));
        // část jisker letí pomaleji, takže je koule plná i uvnitř
        float speed = h4 < 0.34 ? 0.25 + 0.55 * h3 : 0.86 + 0.14 * h3;
        float trail = 0.36, k = 2.3, gravity = 8.0, keep = 1.0;
        if (type == 1) { trail = 0.7; keep = 0.45; speed = h4 < 0.2 ? 0.5 : 0.8 + 0.2 * h3; }
        if (type == 2) { trail = 1.7; keep = 0.55; k = 1.5; gravity = 19.0; speed = 0.3 + 0.7 * h3; }
        if (type == 3) {
          float tilt = C.y * 6.2831853;
          vec3 n = normalize(vec3(sin(tilt) * 0.5, cos(tilt * 3.0) * 0.6, 0.8));
          vec3 e1 = normalize(cross(n, vec3(0.0, 1.0, 0.0))), e2 = cross(n, e1);
          dir = e1 * cos(th) + e2 * sin(th);
          speed = 0.9 + 0.16 * h4;
          trail = 0.1; keep = 0.5;
        }
        if (type == 5) trail = 0.1;
        // nižší kvalita kreslí jen prvních uCount jisker; praskání níž je nesmí znovu rozsvítit
        #ifdef CITY_SPARKS
          float shown = 1.0;
        #else
          float shown = id < uCount * keep ? 1.0 : 0.0;
        #endif
        alpha *= shown;
        for (int e = 0; e < 2; e++) {
          float a = max(age - float(e) * trail, 0.0), reach = 1.0 - exp(-k * a);
          vec3 p = B.xyz + dir * C.z * speed * reach;
          p.y -= gravity * (a - reach / k);
          if (e == 0) head = p; else tail = p;
        }
        color = type == 4 && dir.y < 0.0 ? c2 : c1;
        color = mix(vec3(1.0, 0.95, 0.85), color, smoothstep(0.0, 0.14, age));
        size = (type == 2 ? 3.3 : 3.8) * (0.6 + 0.8 * h4 * h4 + 0.2 * h1);
        alpha *= 1.0 - smoothstep(life * 0.45, life, age);
        // hned po výbuchu leží jiskry přes sebe; slabší, ať z koule není bílá skvrna
        alpha *= mix(0.08, 1.0, smoothstep(0.0, 0.55, age));
        // ke konci jiskry blikají, každá jinak
        float late = smoothstep(life * 0.35, life * 0.75, age);
        alpha *= mix(1.0, 0.35 + 0.95 * step(0.45, hash(id + floor(uTime * 14.0) * 7.13)), late);
        if (type == 3) alpha *= 0.3 + 0.5 * step(0.4, hash(id * 5.0 + floor(uTime * 18.0) * 3.7));
        if (type == 5 && age > 0.75) {
          float on = step(0.7, hash(id + floor(uTime * 16.0) * 7.13));
          alpha = shown * on * (1.0 - smoothstep(life * 0.7, life, age));
          color = vec3(1.0, 0.9, 0.66);
          size = 3.4 * (0.6 + 0.8 * h4);
          tail = head;
        }
      }
    }
    float mirror = uMirrored == 1 ? float(gl_InstanceID - i * 2) : 0.0;
    if (mirror > 0.5) {
      // odraz: body hladiny, přes které je z kamery vidět zrcadlový obraz jiskry, rozmazaný svisle. Oba konce leží na
      // hladině, takže mají správnou hloubku a domy i mosty před nimi i za nimi je zakryjí
      vec3 d = vec3(head.x, 2.0 * uWater - head.y, head.z) - cameraPosition;
      if (cameraPosition.y < uWater + 0.4 || d.y > -0.01) alpha = 0.0;
      float drop = uWater + 0.15 - cameraPosition.y, spread = 0.028 * length(d);
      head = cameraPosition + d * (drop / min(d.y + spread, -0.01 - 0.3 * abs(d.y)));
      tail = cameraPosition + d * (drop / min(d.y - spread, -0.01));
      head = vec3(head.x, uWater + 0.15, head.z);
      tail = vec3(tail.x, uWater + 0.15, tail.z);
      alpha *= uMirrorGain * (0.8 + 0.2 * sin(uTime * 7.0 + id * 2.4));
    }
    vec4 ch = projectionMatrix * viewMatrix * vec4(head, 1.0), ct = projectionMatrix * viewMatrix * vec4(tail, 1.0);
    if (alpha <= 0.0 || ch.w < 1.0 || ct.w < 1.0) { vC = vec4(0.0); vQ = vec2(0.0); vShape = vec3(0.0); gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }
    vec2 half_ = uViewport * 0.5;
    vec2 ph = ch.xy / ch.w * half_, pt = ct.xy / ct.w * half_;
    // velikost v metrech převedená na pixely; poloměr dílku zahrnuje i záři kolem jádra
    float r = clamp(size * uScale / ch.w, 2.2, (glow > 0.5 ? 140.0 : mirror > 0.5 ? 20.0 : 10.0) * max(1.0, uViewport.y / 1080.0));
    float len = length(pt - ph);
    vec2 along = len > 0.5 ? (pt - ph) / len : vec2(1.0, 0.0);
    if (mirror > 0.5) r *= 1.15;
    vec2 across = vec2(-along.y, along.x);
    float x = tailEnd > 0.5 ? len + r : -r;
    vec2 px = ph + along * x + across * side * r;
    // odraz má na každém konci hloubku svého bodu hladiny
    vec4 end = mirror > 0.5 && tailEnd > 0.5 ? ct : ch;
    gl_Position = vec4(px / half_ * end.w, end.z, end.w);
    vQ = vec2(x, side * r);
    vShape = vec3(len, r, glow > 0.5 ? -1.0 : mirror);
    vC = vec4(color, clamp(alpha, 0.0, 1.0));
  }
`;

const SPARK_FRAGMENT = `
  uniform float uTime;
  varying vec4 vC;
  varying vec2 vQ;
  varying vec3 vShape;
  void main() {
    float len = vShape.x, r = vShape.y;
    float back = len > 0.5 ? clamp(vQ.x / len, 0.0, 1.0) : 0.0;
    // ocas se zužuje a slábne
    float d = length(vec2(vQ.x - clamp(vQ.x, 0.0, len), vQ.y)) / (r * (1.0 - 0.85 * back));
    if (d >= 1.0) discard;
    float edge = 1.0 - smoothstep(0.6, 1.0, d);
    float core = exp(-d * d * 14.0), halo = exp(-d * d * 3.0) * 0.42 * edge;
    float light = max(core, halo) * (1.0 - back) * (1.0 - 0.4 * back);
    vec3 color = mix(vC.rgb * 1.35, vec3(1.0, 0.98, 0.94), core * (1.0 - back) * 0.85);
    // zlaté stopy chladnou do oranžova; slabší, aby se jejich překryv nesčítal do žlutozelena
    if (vC.r > 0.99 && vC.b < 0.4 && vC.g > 0.4 && vC.g < 0.8) {
      color = mix(vC.rgb + vec3(0.0, 0.14, 0.08) * core, vec3(0.9, 0.22, 0.02), back);
      light *= 0.75;
    }
    if (vShape.z < -0.5) { light = exp(-d * d * 9.0) * edge; color = vC.rgb; }
    gl_FragColor = vec4(color, vC.a * light);
    #include <display_color>
  }
`;

const SMOKE_VERTEX = `
  ${COMMON}
  varying vec4 vC;
  void main() {
    int i = int(position.x);
    vec4 B = uB[i], C = uC[i];
    float k = position.y, age = uTime - B.w, life = lifeOf(int(C.x));
    float h1 = hash(k + C.y * 71.0), h2 = hash(k * 3.1 + C.y * 19.0), h3 = hash(k * 5.7 + C.y * 43.0);
    vec3 p = B.xyz + (vec3(h1, h2, h3) - 0.5) * C.z * 0.9 + vec3(5.0, -1.2, 2.0) * max(age, 0.0);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    float alpha = 0.085 * smoothstep(0.25, 1.1, age) * (1.0 - smoothstep(life * 0.55, life, age));
    gl_PointSize = min(220.0, C.z * (0.55 + 0.14 * max(age, 0.0)) * uScale / max(length(mv.xyz), 1.0));
    vC = vec4(mix(vec3(0.3, 0.3, 0.34), palette(mod(C.w, 8.0)), 0.3 * exp(-age)), alpha);
    if (alpha <= 0.001) { gl_PointSize = 0.0; gl_Position = vec4(0.0, 0.0, 2.0, 1.0); }
  }
`;

const SMOKE_FRAGMENT = `
  varying vec4 vC;
  void main() {
    vec2 d = gl_PointCoord - 0.5;
    float r = dot(d, d);
    if (r > 0.25) discard;
    float lumps = 0.75 + 0.25 * sin(d.x * 17.0) * sin(d.y * 13.0 + 1.0);
    gl_FragColor = vec4(vC.rgb, vC.a * lumps * (1.0 - smoothstep(0.02, 0.25, r)));
    #include <display_color>
  }
`;

/** dílky jedné pumy: (0, jiskra, roh); rohy jdou hlava−, ocas−, ocas+, hlava+. Pumy jsou instance. */
function sparkGeometry(count = SPARKS): THREE.InstancedBufferGeometry {
  const data = new Float32Array(count * 12), index = new Uint16Array(count * 6);
  for (let q = 0; q < count; q++) {
    for (let c = 0; c < 4; c++) data.set([0, q, c], (q * 4 + c) * 3);
    index.set([q * 4, q * 4 + 1, q * 4 + 2, q * 4, q * 4 + 2, q * 4 + 3], q * 6);
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(data, 3));
  g.setIndex(new THREE.BufferAttribute(index, 1));
  g.setDrawRange(0, 0);
  return g;
}

function puffGeometry(): THREE.InstancedBufferGeometry {
  const data = new Float32Array(MAX_SHELLS * PUFFS * 3);
  for (let s = 0; s < MAX_SHELLS; s++) for (let i = 0; i < PUFFS; i++) data.set([s, i, 0], (s * PUFFS + i) * 3);
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(data, 3));
  g.setDrawRange(0, 0);
  return g;
}

export class Fireworks {
  readonly group = new THREE.Group();
  /** přisvícení okolí od výbuchů (`showFlash`) */
  flash = 0;
  /** počet pum právě na obloze (testy) */
  live = 0;
  private readonly uniforms = {
    uA: { value: Array.from({ length: MAX_SHELLS }, () => new THREE.Vector4()) },
    uB: { value: Array.from({ length: MAX_SHELLS }, () => new THREE.Vector4()) },
    uC: { value: Array.from({ length: MAX_SHELLS }, () => new THREE.Vector4()) },
    uTime: { value: -100 }, uScale: { value: 900 }, uViewport: { value: new THREE.Vector2(1920, 1080) }, uCount: { value: SPARKS }, uMirrorGain: { value: 0.11 }, uMirrored: { value: 1 }, uWater: { value: 0 },
  };
  private readonly indexes = new Int16Array(MAX_SHELLS);
  private readonly viewport = new THREE.Vector4();
  private readonly sparks: THREE.Mesh;
  city: Fireworks | null = null;
  cityExtra: Fireworks | null = null;
  private readonly smoke: THREE.Points | null;
  private readonly citySpark: THREE.InstancedBufferAttribute | null;

  /** U vedlejší dávky je výška výbuchu relativní k terénu a každá instance je jediná jiskra. */
  constructor(private readonly shells: readonly Shell[], private readonly ground: (x: number, z: number) => number,
    private readonly water: number, private readonly cameraPosition?: THREE.Vector3) {
    const city = cameraPosition !== undefined;
    const spark = sparkGeometry(city ? 1 : SPARKS);
    spark.instanceCount = 0;
    this.citySpark = city ? new THREE.InstancedBufferAttribute(new Float32Array(MAX_SHELLS * CITY_SPARKS * 2), 2).setUsage(THREE.DynamicDrawUsage) : null;
    if (this.citySpark) spark.setAttribute('aSpark', this.citySpark);
    this.sparks = new THREE.Mesh(spark, new THREE.ShaderMaterial({
      name: city ? 'newyear-city-sparks' : 'newyear-fireworks', uniforms: this.uniforms,
      defines: city ? { CITY_SPARKS: 1 } : {}, vertexShader: SPARK_VERTEX, fragmentShader: SPARK_FRAGMENT,
      transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, blending: THREE.AdditiveBlending,
    }));
    this.sparks.name = city ? 'newyear-city-sparks' : 'newyear-fireworks';
    this.smoke = city ? null : new THREE.Points(puffGeometry(), new THREE.ShaderMaterial({
      name: 'newyear-smoke', uniforms: this.uniforms, vertexShader: SMOKE_VERTEX, fragmentShader: SMOKE_FRAGMENT,
      transparent: true, depthWrite: false,
    }));
    if (this.smoke) {
      (this.smoke.geometry as THREE.InstancedBufferGeometry).instanceCount = 1;
      this.smoke.name = 'newyear-smoke';
      this.smoke.renderOrder = 1;
    }
    for (const p of [this.smoke, this.sparks]) {
      if (!p) continue;
      p.frustumCulled = false;
      // velikost bodu v pixelech podle právě kresleného cíle (Ultra kreslí v jiném rozlišení)
      p.onBeforeRender = (renderer, _, camera) => {
        renderer.getCurrentViewport(this.viewport);
        this.uniforms.uScale.value = this.viewport.w * 0.5 * camera.projectionMatrix.elements[5];
        this.uniforms.uViewport.value.set(this.viewport.z, this.viewport.w);
      };
      this.group.add(p);
    }
    this.sparks.renderOrder = 2;
    this.uniforms.uWater.value = water;
  }

  /** `t` = sekundy od půlnoci; `density` je podíl kreslených jisker, `reflect` odraz ve Vltavě */
  update(t: number, density: number, smoke: boolean, reflect: boolean, cityDetail = false): void {
    this.city?.update(t, density, false, false, cityDetail);
    if (this.cityExtra) {
      this.cityExtra.group.visible = cityDetail;
      if (cityDetail) this.cityExtra.update(t, density, false, false, true);
    }
    const u = this.uniforms, n = activeShells(this.shells, t, this.indexes, !!this.citySpark);
    for (let i = 0; i < n; i++) {
      const s = this.shells[this.indexes[i]];
      const ground = this.ground(s.from[0], s.from[1]);
      u.uA.value[i].set(s.from[0], ground, s.from[1], s.launch);
      const detail = cityDetail ? s.cityDetail : undefined;
      u.uB.value[i].set(s.at[0], (this.citySpark ? ground : this.water) + (detail?.height ?? s.at[1]), s.at[2], s.burst);
      u.uC.value[i].set(s.type, s.seed, detail?.radius ?? s.radius, s.colors[0] + s.colors[1] * 8);
    }
    u.uTime.value = t;
    const sparks = Math.max(1, Math.round(SPARKS * density));
    u.uCount.value = sparks;
    // Ultra (ta s kouřem) má jasnější obraz se září, odraz by tam přebil oblohu
    u.uMirrorGain.value = smoke ? 0.045 : 0.11;
    u.uMirrored.value = reflect ? 1 : 0;
    this.live = n;
    const spark = this.sparks.geometry as THREE.InstancedBufferGeometry;
    if (this.citySpark && this.cameraPosition) {
      let count = 0;
      for (let i = 0; i < n; i++) {
        const s = this.shells[this.indexes[i]];
        const distance = Math.hypot(s.at[0] - this.cameraPosition.x, s.at[2] - this.cameraPosition.z);
        // Slabé profily si pro blízké okolí ponechají všechny rakety, vzdálené jen z každé druhé vlny.
        if (distance > 2200 && density < 1 && s.seed > density) continue;
        const limit = t < s.burst ? 1 : citySparks(density, distance);
        for (let j = 0; j < limit; j++) this.citySpark.setXY(count++, i, j);
      }
      this.citySpark.clearUpdateRanges();
      if (count) {
        this.citySpark.addUpdateRange(0, count * 2);
        this.citySpark.needsUpdate = true;
      }
      u.uMirrored.value = 0;
      spark.setDrawRange(0, 6);
      spark.instanceCount = count;
      return;
    }
    this.flash = showFlash(this.shells, t, this.indexes, n);
    spark.setDrawRange(0, sparks * 6);
    spark.instanceCount = n * (reflect ? 2 : 1);
    // kouř zůstává ve scéně i s prázdným rozsahem, aby se program při přepnutí do Ultra nepřekládal uprostřed představení
    this.smoke?.geometry.setDrawRange(0, smoke ? n * PUFFS : 0);
  }

  dispose(): void {
    // bez odebrání by renderer uvolněné objekty dál kreslil a nahrál i přeložil je znovu
    this.group.removeFromParent();
    this.cityExtra?.dispose();
    this.city?.dispose();
    for (const p of [this.sparks, this.smoke]) if (p) { p.geometry.dispose(); (p.material as THREE.Material).dispose(); }
  }
}
