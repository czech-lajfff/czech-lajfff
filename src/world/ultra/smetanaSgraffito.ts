import { PASSAGE_PLASTER, passageGLSL } from '../passageShape';

// Vlastní zkratka motivů Staroměstské vodárny. Horní polovina je obrana mostu
// roku 1648, dolní jedno okenní pole s dvojicí zbrojnošů a rozvilinami.
// Maska v nevyužité alfě omítky sdílí její mipmapy i texturovou jednotku.
export function drawSgraffito(pixels: Uint8ClampedArray, size: number): void {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const c = canvas.getContext('2d')!;
  c.scale(size / 512, size / 512);
  c.fillStyle = '#fff';
  c.fillRect(0, 0, 512, 512);
  c.lineJoin = c.lineCap = 'round';
  function draw(path: string, fill: string, width = 3, stroke = '#393939') {
    const p = new Path2D(path);
    c.fillStyle = fill;
    c.fill(p);
    c.lineWidth = width;
    c.strokeStyle = stroke;
    c.stroke(p);
  }
  function guard(x: number, y: number, scale: number, facing: number, angle: number, cloak: string) {
    c.save();
    c.translate(x, y);
    c.scale(scale * facing, scale);
    c.save();
    c.translate(31, -88);
    c.rotate(angle);
    draw('M0 94V-88 M-6 -86L0 -110L6 -86Z', '#777');
    c.restore();
    draw('M-16 -66L-32 -19L-29 -6H-12L-19 -14L1 -56L12 -28L15 -6H34L23 -14L22 -37L16 -69Z', '#999');
    draw('M-14 -132Q-43 -115 -42 -75L-54 -38Q-22 -35 7 -70L13 -120Z', cloak);
    draw('M-31 -103L-37 -57M-22 -88L-29 -61', 'transparent', 3, '#eee');
    draw('M-19 -128L5 -132L22 -111L12 -90L23 -62L-20 -66L-12 -92Z', '#ddd');
    draw('M-13 -93L15 -88M-9 -125L14 -96M-17 -80L14 -76', 'transparent');
    draw('M-7 -130L-9 -148L9 -150L15 -138L11 -137L9 -128Z', '#eee');
    draw('M-23 -143L-13 -149Q-9 -171 7 -158L13 -150L24 -148Z', '#888');
    draw('M-8 -157Q-24 -182 -39 -158Q-25 -166 -8 -157Z', '#ddd');
    draw('M-16 -122Q-25 -112 -10 -104L8 -88L34 -92L33 -83L4 -78L-19 -98Z', '#bbb');
    c.restore();
  }
  function border(y: number) {
    c.save();
    c.translate(0, y);
    draw('M8 0H504V236H8Z M13 5V231H499V5Z', '#999', 2);
    for (let x = 25; x < 500; x += 22) {
      draw(`M${x} 12l8 5 -8 5 -8 -5Z M${x} 214l8 5 -8 5 -8 -5Z`, '#aaa', 1.5);
    }
    c.restore();
  }
  border(10);
  // Hradby, praporec, dvě skupiny s píkami a převrácené kolo barikády.
  draw('M18 146L18 90H49V75H80V89H128V69L143 41L158 69V99H302V86H394V69H430V86H494V162Z', '#ddd', 2, '#999');
  draw('M201 198L221 40Q243 31 261 48T320 43L296 67L310 82Q287 94 259 72T217 77', '#aaa');
  draw('M229 52Q249 42 261 59T293 68', 'transparent', 5, '#fff');
  for (const [x, s, a] of [[62, .83, .4], [124, 1, .95], [186, .81, .55], [443, .91, .2], [381, 1, .84], [320, .78, 1.04]]) {
    guard(x, 220, s, x < 256 ? 1 : -1, a, x % 3 ? '#777' : '#aaa');
  }
  draw('M187 214L302 155L309 165L210 221Z M202 173L308 205L306 216L197 184Z', '#999');
  draw('M283 183a31 31 0 1 1 -62 0a31 31 0 1 1 62 0 M252 152V214M221 183H283M230 161L274 205M230 205L274 161', '#ddd', 4);
  border(266);
  for (const side of [-1, 1]) {
    c.save();
    c.translate(side < 0 ? 512 : 0, 256);
    c.scale(side, 1);
    draw('M23 206Q18 148 46 159C76 173 35 191 38 169Q26 177 43 198Q56 213 76 212Q45 229 23 206Z', '#999');
    draw('M26 114Q9 42 77 40Q55 57 53 89Q43 60 26 114Z M28 89Q25 56 50 54', '#ccc');
    guard(106, 218, 1, 1, .08, side > 0 ? '#aaa' : '#888');
    c.restore();
  }
  const mask = c.getImageData(0, 0, size, size).data;
  for (let j = 0; j < mask.length; j += 4) pixels[j + 3] = mask[j];
}

export const museumPlaster = (layer: string) => /* glsl */ `
if ${passageGLSL(PASSAGE_PLASTER)} if (vFac.z < -0.05) {
  uPassage = true;
  vec3 wn = normalize(vNormal) * mat3(viewMatrix);
  vec2 q = vec2(dot(vFireWorldXZ, vec2(wn.z, -wn.x)), (-vViewPosition * mat3(viewMatrix)).y + cameraPosition.y);
  uGx = dFdx(q); uGy = dFdy(q);
  vec3 grain = usB(${layer}, q, 1.8);
  diffuseColor.rgb *= usTint(${layer}, q, 1.8) * (0.90 + 0.20 * unoise(q * 0.83));
  uRough = 0.8 + 0.16 * grain.z;
  uN = normalize(vec3((grain.xy - 0.5) * 1.2, 1.0));
  if (vFac.z < -0.15) {
    vec2 uv = vec2((-vFac.z - 0.2) * 25.0, vWal.z * 2.5);
    float ink = 1.0 - texture(uSurfA, vec3(uv, ${layer})).a;
    diffuseColor.rgb *= vec3(1.05, 1.04, 1.02) - ink * vec3(0.86, 0.90, 0.94);
  }
}
`;
