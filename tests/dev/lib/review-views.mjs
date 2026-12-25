// Kamery grafické revize z 7. 12. 2026. Souřadnice jsou [šířka, délka].
// Výchozí stav: 15. 6. 2026 ve 13:00, jasno, hráč na nejbližší silnici.
const miru = [[50.0751, 14.4355], [50.0754, 14.4382]];
export const manesova = [[50.0779, 14.4400], [50.0779, 14.4460]];
const vaclavak = [[50.0826, 14.4253], [50.0790, 14.4307]];
export const karlak = [[50.0764, 14.4190], [50.0738, 14.4196]];
const narodni = [[50.0817, 14.4190], [50.0814, 14.4140]];
const smetanovo = [[50.0822, 14.4136], [50.0850, 14.4060]];
const svitani = [smetanovo[0], [50.0890, 14.4010]];
const letna = [[50.0944, 14.4158], [50.0875, 14.4200]];
const riegrovy = [[50.0806, 14.4410], [50.0800, 14.4440]];
const centrum = [[50.0850, 14.4180], [50.0900, 14.4050]];
export const staromak = [[50.0872, 14.4205], [50.0876, 14.4226]];

const park = { snapRoad: false };
const air = { ...park, sim: 5 };
const snow = { weather: 'snow', snow: 1 };

export const summerViews = [
  ['st-vinohrady-namesti-miru', miru],
  ['st-vinohrady-manesova', manesova],
  ['st-zizkov-husitska', [[50.0853, 14.4465], [50.0860, 14.4520]]],
  ['st-holesovice-dukelskych', [[50.0985, 14.4328], [50.1035, 14.4330]]],
  ['st-smichov-andel', [[50.0722, 14.4040], [50.0698, 14.4036]]],
  ['st-vaclavak', vaclavak],
  ['st-karlak', karlak, { sim: 14 }],
  ['st-narodni', narodni, { sim: 10 }],
  ['st-pankrac', [[50.0520, 14.4368], [50.0503, 14.4402]]],
  ['st-hlavni-nadrazi', [[50.0840, 14.4322], [50.0830, 14.4357]]],
  ['st-dejvice-vitezne', [[50.0995, 14.3960], [50.1003, 14.3905]]],
  ['st-karlin-krizikova', [[50.0925, 14.4470], [50.0930, 14.4540]]],
  ['det-vozovka-nizko', karlak, { pitch: 0.28, dist: 3, sim: 2 }],
  ['det-chodnik-vinohrady', manesova, { pitch: 0.35, dist: 2.5, sim: 2 }],

  ['riv-smetanovo-nabrezi', smetanovo, { pitch: -0.02 }],
  ['riv-jez', [[50.0853, 14.4131], [50.0832, 14.4100]], { pitch: 0.05 }],
  ['riv-voda-zblizka', [smetanovo[0], [50.0827, 14.4100]], { pitch: 0.3, dist: 3 }],
  ['park-letna-vyhled', letna, { ...park, pitch: -0.02 }],
  ['park-stromovka', [[50.1056, 14.4205], [50.1066, 14.4150]], park],
  ['park-riegrovy-sady', riegrovy, park],
  ['park-strom-zblizka', riegrovy, { ...park, pitch: -0.25, dist: 2.5 }],
  ['lm-vysehrad', [[50.0652, 14.4195], [50.0644, 14.4178]], { ...park, pitch: -0.15 }],
  ['lm-hradcanske-nam', [[50.0897, 14.3955], [50.0899, 14.3990]], { ...park, pitch: -0.08 }],
  ['lm-narodni-divadlo', [[50.0817, 14.4160], [50.0811, 14.4135]], { pitch: -0.12 }],
  ['lm-rudolfinum', [[50.0893, 14.4165], [50.0900, 14.4153]], { pitch: -0.1 }],

  ['air-centrum-600', centrum, { ...air, pitch: 0.6, dist: 600 }],
  ['air-vinohrady-250', [[50.0770, 14.4420], [50.0790, 14.4480]], { ...air, pitch: 0.55, dist: 250 }],
  ['air-holesovice-250', [[50.1010, 14.4400], [50.1040, 14.4480]], { ...air, pitch: 0.5, dist: 250 }],
  ['air-obzor-120', [[50.0870, 14.4100], [50.0700, 14.4400]], { ...air, pitch: 0.12, dist: 120 }],

  ['time-svitani-nabrezi', svitani, { hour: 5.2, pitch: -0.04 }],
  ['time-zlata-hodina-vaclavak', vaclavak, { hour: 20.3 }],
  ['time-soumrak-letna', letna, { ...park, hour: 21.3, pitch: -0.02 }],
  ['night-vaclavak', vaclavak, { hour: 23, sim: 10 }],
  ['night-vinohrady', manesova, { hour: 23 }],
  ['night-hrad-z-nabrezi', [smetanovo[0], [50.0905, 14.4005]], { hour: 23, pitch: -0.05 }],
  ['night-air-centrum', centrum, { ...air, hour: 23, pitch: 0.55, dist: 450 }],
  ['night-karlak-doprava', karlak, { hour: 22.5, sim: 14 }],

  ['wx-zatazeno-vaclavak', vaclavak, { weather: 'cloudy', sim: 6 }],
  ['wx-zatazeno-obloha', letna, { ...park, weather: 'cloudy', pitch: -0.35, sim: 4 }],
  ['wx-dest-narodni', narodni, { weather: 'rain', wet: 1, sim: 10 }],
  ['wx-dest-noc-vaclavak', vaclavak, { weather: 'rain', wet: 1, hour: 22.5, sim: 8 }],
  ['wx-mlha-nabrezi', smetanovo, { weather: 'fog', sim: 6 }],

  ['ppl-staromak-zblizka', [[50.0873, 14.4208], staromak[1]], { ...park, dist: 3, pitch: -0.02, sim: 8 }],
  ['ppl-vaclavak-chodci', [[50.0822, 14.4259], [50.0810, 14.4278]], { dist: 4, pitch: 0.05, sim: 10 }],
];

// Zimní svět se musí založit už s prosincovým datem (vánoční trh vzniká při startu).
export const winterViews = [
  ['wx-snih-staromak', staromak, { ...park, ...snow, sim: 8, dist: 10, pitch: 0.05 }],
  ['wx-snih-vinohrady', manesova, { ...snow, sim: 6 }],
  ['wx-snih-air', centrum, { ...air, ...snow, pitch: 0.55, dist: 350 }],
  ['zima-staromak-trh', staromak, { ...park, dist: 12, pitch: 0.1, sim: 6 }],
  ['zima-park-stromy', riegrovy, park],
  ['zima-odpoledne-nabrezi', svitani, { hour: 15.2, pitch: -0.04 }],
];
