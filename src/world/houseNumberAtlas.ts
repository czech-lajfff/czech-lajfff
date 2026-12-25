// Vlastní tahy číslic a dodatků v mřížce 5×7. Nejde o rastr systémového písma.
const patterns = [
  '0e11131519110e', '040c040404040e', '0e11010204081f', '1e01010601011e', '02060a121f0202',
  '1f10101e01011e', '0608101e11110e', '1f010204080808', '0e11110e11110e', '0e11110f01020c',
  '00000e010f110f', '1010161911111e', '00000e1110110e', '01010d1311110f', '00000e111f100e',
  '0609081c080808', '00000f11110f011e', '10101619111111', '04000c0404040e', '0200060202120c',
  '10101214181412', '0c04040404040e', '00001a15151515', '00001619111111', '00000e1111110e',
  '00001e11111e1010', '00000f11110f0101', '00001619101010', '00000f100e011e', '08081e08080906',
  '0000111111130d', '00001111110a04', '0000111515150a', '0000110a040a11', '00001111110f011e',
  '00001f0204081f',
];

const CELL = 24, COLS = 20;
const bg = ['#9c242a', '#174b84'];
type Rect = [number, number, number, number];

export function houseNumberAtlas(ctx: CanvasRenderingContext2D, top: number) {
  const face = (blue: boolean): Rect => [Number(blue) * 72, top, 64, 48];
  const cell = (blue: boolean, glyph: number): Rect =>
    [(glyph % COLS) * CELL, top + 56 + (Math.floor(glyph / COLS) + 2 * Number(blue)) * CELL, CELL, CELL];

  for (const blue of [false, true]) {
    const color = bg[Number(blue)], [x, y, w, h] = face(blue);
    ctx.fillStyle = color; ctx.fillRect(x, y, w, h);
    ctx.lineWidth = 1.6; ctx.strokeStyle = '#fff5e3';
    ctx.beginPath(); ctx.roundRect(x + 4, y + 4, w - 8, h - 8, 3); ctx.stroke();
    ctx.fillStyle = '#d7c7b9';
    for (const dx of [7, w - 7]) ctx.fillRect(x + dx - 1, y + h / 2 - 1, 2, 2);
    patterns.forEach((g, i) => {
      const [x, y] = cell(blue, i);
      ctx.fillStyle = color; ctx.fillRect(x, y, CELL, CELL);
      ctx.fillStyle = '#fff5e3';
      for (let r = 0; r < g.length / 2; r++) {
        const bits = parseInt(g.slice(r * 2, r * 2 + 2), 16);
        for (let c = 0; c < 5; c++) if (bits & (16 >> c)) {
          ctx.fillRect(x + 4 + 3 * c, y + 4 + 2 * r, 3, 2);
        }
      }
    });
  }
  return {
    face,
    digit(blue: boolean, glyph: number): Rect {
      const [x, y] = cell(blue, glyph);
      return [x + 3, y + 3, 17, 18];
    },
  };
}
