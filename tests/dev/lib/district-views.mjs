// [název, odkud lat/lon, kam lat/lon, pitch, vzdálenost kamery]
// Pitch je přibližný: původní kamery míří na pevnou výšku, oko sleduje terén.
export const DISTRICT_VIEWS = [
  // tests/dev/ipr-nerudova.mjs: naproti-34
  ['p1-nerudova', 50.0838, 14.3953, 50.088542, 14.400876, 0.22, 0, 184],
  // tests/dev/ipr-parizska.mjs: parizska
  ['p1-parizska', 50.09393, 14.41625, 50.089361, 14.419707, 0.09, 0, 65],
  // tests/dev/ipr-havelska.mjs: havelska
  ['p1-havelska', 50.088, 14.416, 50.084991701, 14.421537544, 0.12, 0, 100],
  // tests/dev/ipr-p2-n09.mjs: den
  ['p2-n09', 50.065114104, 14.427755619, 50.065410784, 14.428146869, -0.1547, 0],
  // tests/dev/ipr-novy-svet.mjs: ulice82
  ['p1-novy-svet', 50.090466806, 14.397545556, 50.090897442, 14.391425294, 0.15, 0, 152.4],
  // tests/dev/ipr-petrin-strahov.mjs: stezka
  ['p1-petrin', 50.082555324, 14.406628138, 50.083733056, 14.398481761, 0.1, 0, 145],
  // tests/dev/ipr-palackeho.mjs: ulice
  ['p2-palackeho', 50.080869639, 14.423507766, 50.081008989, 14.423535712, -0.8027, 0],
  // tests/dev/barvy-osm-shots.mjs: zizkov
  ['p3-zizkov', 50.08351, 14.46013, 50.08377, 14.46015, -0.08, 0.3],
  // tests/dev/street-shots.mjs: parter-andel
  ['p5-andel', 50.072215, 14.403403, 50.07221, 14.40535, 0.02, 0.08],
  // tests/dev/street-shots.mjs: parter-dejvice
  ['p6-dejvice', 50.114732, 14.386083, 50.11582, 14.38735, 0.02, 0.08],
  // tests/dev/street-shots.mjs: parter-letna
  ['p7-letna', 50.099144, 14.417453, 50.09905, 14.4153, 0.02, 0.08],
  // tests/dev/street-shots.mjs: parter-karlin
  ['p8-karlin', 50.092161, 14.458896, 50.09235, 14.45795, 0.02, 0.08],
];
