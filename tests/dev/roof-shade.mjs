// Obrazový test samotného materiálu bez vlivu počasí, tonemappingu nebo světel:
// při minifikaci nesmí zůstat ani jediná tmavá spára.
import assert from 'node:assert/strict';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';

const browser = await launchBrowser();
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  const url = new URL('/roof-shade-test', process.env.GAME_URL ?? 'http://localhost:5173/');
  await page.route(url.href, r => r.fulfill({ contentType: 'text/html', body: '<link rel="icon" href="data:,">' }));
  await page.goto(url.href);
  await checkRenderer(page);
  const samples = await page.evaluate(async () => {
    const { roofFragment } = await import('/src/world/roofShade.ts');
    const { COVER } = await import('/src/world/roofDetails.ts');
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    const gl = canvas.getContext('webgl2');
    const program = gl.createProgram();
    function attach(type, source) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, '#version 300 es\n' + source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
      gl.attachShader(program, shader);
    }
    attach(gl.VERTEX_SHADER, 'void main(){ vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position=vec4(p*2.-1.,0.,1.); }');
    attach(gl.FRAGMENT_SHADER, `precision highp float; uniform float scale, mark; out vec4 result;
      void main() {
        vec4 vFac=vec4(gl_FragCoord.x*scale,-1.-gl_FragCoord.y*scale,mark,0.);
        float glass=0.; vec4 diffuseColor=vec4(0.5);
        ${roofFragment}
        result=vec4(diffuseColor.rgb,1.);
      }`);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    gl.disable(gl.DITHER);
    const pixels = new Uint8Array(64 * 64 * 4);
    function range(scale, mark) {
      gl.uniform1f(gl.getUniformLocation(program, 'scale'), scale);
      gl.uniform1f(gl.getUniformLocation(program, 'mark'), mark);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.readPixels(0, 0, 64, 64, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      const red = pixels.filter((_, i) => i % 4 === 0);
      return [Math.min(...red), Math.max(...red)];
    }
    return Object.entries(COVER).map(([name, mark]) => [name, range(0.008, mark), range(1, mark)]);
  });
  for (const [name, near, far] of samples) {
    assert.ok(near[1] - near[0] > 15, name + ': chybí struktura zblízka');
    assert.equal(far[0], far[1], name + ': spáry zůstaly v dálce');
    assert.ok(Math.abs(far[0] - 127.5) <= 0.5, name + ': změnila se průměrná barva');
  }
  assert.deepEqual(errors, []);
  console.log('Rozsahy odstínů zblízka a v dálce:', samples);
} finally { await browser.close(); }
