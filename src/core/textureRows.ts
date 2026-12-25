// Firefox při nahrání části textury (`updateRanges` v three.js) předá procesu GPU celé pole a potřebný řádek z něj vybere
// podle UNPACK_SKIP_ROWS: jeden řádek mřížky 256 × 256 pak stojí 0,21 ms místo 0,014 ms. Tady se předá jen ten řádek.

/** složky na texel; 0 = neznámý formát, volání zůstane beze změny */
const parts = (gl: WebGL2RenderingContext, format: number): number =>
  format === gl.RGBA || format === gl.RGBA_INTEGER ? 4 : format === gl.RGB || format === gl.RGB_INTEGER ? 3
    : format === gl.RG || format === gl.RG_INTEGER ? 2 : format === gl.RED || format === gl.RED_INTEGER ? 1 : 0;

type Upload = (target: number, level: number, x: number, y: number, w: number, h: number, format: number, type: number, data: unknown) => void;

export function installRowUploads(gl: WebGL2RenderingContext): void {
  const store = gl.pixelStorei.bind(gl), upload = gl.texSubImage2D.bind(gl) as (...a: unknown[]) => void;
  let row = 0, pixels = 0, rows = 0;
  gl.pixelStorei = (name, value) => {
    if (name === gl.UNPACK_ROW_LENGTH) row = Number(value);
    else if (name === gl.UNPACK_SKIP_PIXELS) pixels = Number(value);
    else if (name === gl.UNPACK_SKIP_ROWS) rows = Number(value);
    store(name, value);
  };
  (gl as unknown as { texSubImage2D: Upload }).texSubImage2D = (...a: Parameters<Upload>) => {
    const [, , , , w, h, format, , data] = a, n = a.length === 9 && h === 1 && row > 0 && (pixels > 0 || rows > 0) && ArrayBuffer.isView(data) ? parts(gl, format) : 0;
    if (!n) { upload(...a); return; }
    const from = (rows * row + pixels) * n;
    store(gl.UNPACK_SKIP_PIXELS, 0); store(gl.UNPACK_SKIP_ROWS, 0);
    a[8] = (data as Float32Array).subarray(from, from + w * n);
    upload(...a);
    store(gl.UNPACK_SKIP_PIXELS, pixels); store(gl.UNPACK_SKIP_ROWS, rows);
  };
  gl.canvas.addEventListener('webglcontextrestored', () => { row = pixels = rows = 0; });
}
