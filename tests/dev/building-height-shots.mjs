// Výšky budov z IPR (#1419): stejné záběry na mainu a ve větvi. Uliční pohledy z očí na nejvíc opravené
// domy v centru, panorama Hradu, centrum shora a dvě čtvrti s mnoha opravenými domy (Dejvice, Spořilov). Kamera má pevnou výšku ve světě.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/building-height-shots.mjs [výstupní složka] [filtr míst] [--quality=medium]
import { pos, shootViews } from './lib/fixed-views.mjs';

await shootViews({
  out: pos[0] ?? 'test-results/building-heights', only: pos[1]?.split(','),
  states: [{ label: 'den', date: '2026-06-15', hour: 13 }],
  cols: 2,
  views: [
    ['prikope', 50.08423, 14.42388, 50.08454, 14.4234, -0.25, 0.5, 12.7], // Na Příkopě / Můstek, dům 173673076
    ['vaclavske', 50.08361, 14.42442, 50.08404, 14.42522, -0.25, 0.5, 13], // hotel 31776845
    ['maiselova', 50.08937, 14.41954, 50.08901, 14.41938, -0.25, 0.5, 6.4], // Josefov, dům 30825361
    ['karmelitska', 50.08534, 14.40535, 50.08489, 14.40482, -0.2, 0.5, 7.1], // muzeum hudby 28921026
    ['hrad-panorama', 50.0855, 14.4118, 50.0893, 14.4015, -0.06, 0.5, 6], // z hladiny u Karlova mostu
    ['centrum-shora', 50.0812, 14.4165, 50.0855, 14.4245, 0.3, 0.5, 110],
    ['dejvice', 50.10998, 14.37589, 50.10773, 14.37589, 0.3, 0.5, 160],
    ['boc-sporilov', 50.04385, 14.48277, 50.04432, 14.4818, 0, 0.5, 79.2], // ulice řadových domů 61582767 a sousedů
    ['vavrinec', 50.08429, 14.40332, 50.0846, 14.40376, -0.1, 0.5, 13.7], // bývalý kostel sv. Vavřince 30325943
    ['pyramida', 50.0849, 14.3786, 50.0862, 14.3797, 0.25, 0.5, 158], // hotel 30029791: kusy se společnou kótou
    ['sporilov', 50.0421, 14.48069, 50.0448, 14.48069, 0.3, 0.5, 130],
  ],
});
