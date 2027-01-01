// Pouze pro vite-node při exportu. Vstupy simulace zůstávají nedotčené.
// Vybíráme celé stavební prvky před spojením geometrií. Při změně hranic
// musí sestavení selhat, i kdyby se změna neprojevila v kontrolních součtech.
import assert from 'node:assert/strict';

function replaceOnce(code, start, end, replacement = '') {
  const a = code.indexOf(start);
  const b = code.indexOf(end, a + start.length);
  assert(a >= 0 && a === code.lastIndexOf(start) && b > a, 'Zkontroluj část modelu od ' + start);
  return code.slice(0, a) + replacement + code.slice(b);
}

const tower = '  for (const v of [STAGE, ...VENTS]) {';
const omit = {
  // Samostatný pavilon přiléhá k hotové východní fasádě. Podlaha nádvoří je samostatná.
  'schwarzenberg.ts': code => {
    const palace = replaceOnce(code, '  // vstupní budova:', '\n}');
    // Na západě chybí pod valbou krátký úsek krytiny spojovacího traktu.
    const slope = '  m.quad(v(l.x1, l.eaves, l.z0 - 0.3),';
    return replaceOnce(palace, slope, ' v(s.x1, l.eaves, l.z0 - 0.3),',
      '  m.quad(v(s.x0, l.eaves, l.z0 - 0.3), v(s.x0, l.ridge, l.rz), v(s.rx, l.ridge, l.rz), v(s.x1, l.eaves, l.z0 - 0.3), SLATE);\n' + slope);
  },
  'staronova.ts': code => replaceOnce(code, '  // vikýře jižní střechy přístavku:', '\n}'),
  'fanta.ts': code => replaceOnce(code, '  // prosklená nástavba uprostřed střechy', '  endTower(m, st, e);'),
  // Pod nástavbami už je celá střecha. Odstranit stěny i krytinu nástaveb.
  'estatesPlan.ts': code => replaceOnce(code, tower, '  return out;'),
  'estates.ts': code => replaceOnce(replaceOnce(code, tower, '\n}'), '  // nízký přístavek na východním boku', '\n}'),
  'rudolfinum.ts': code => {
    // Místo světlíku uzavřít čtyřúhelník po obvodu dolní části střechy.
    const capped = replaceOnce(code, ' skirt(m, R.curb, Y.curb,', '  m.prism(R.link,',
      '\n  m.prism(R.curb, Y.curb - 0.1, Y.curb, LEAD);\n');
    // Ateliér i zadní mansarda stojí na uzavřeném stropu celého půdorysu.
    const gallery = replaceOnce(capped, ' m.prism(R.studio,', '  for (const p of ATTICS)', '\n');
    // Pod menším světlíkem Dvořákovy síně je plná plošina s mříží.
    return replaceOnce(gallery, '  m.prism(ring(-4.3, 22.6,', '\n');
  },
};

export default {
  plugins: [{
    name: 'historicke-exteriery',
    enforce: 'pre',
    transform(code, id) {
      const match = /\/src\/world\/(?:ultra\/landmarks\/)?([^/]+\.ts)$/.exec(id);
      if (match && Object.hasOwn(omit, match[1])) return omit[match[1]](code);
    },
  }],
  define: { __HISTORICAL_EXPORT__: 'true' },
};
