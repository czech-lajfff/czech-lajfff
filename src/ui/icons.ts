/**
 * Vlastní sada jednobarevných ikon (#1348): mřížka 24 × 24, tah 1,9 bez výplně, oblé konce, barva podle textu.
 * Ostatní systémy dál píšou do textů emoji; rozhraní je při zobrazení nahradí ikonou (`iconize`, `iconizeDom`),
 * takže se kvůli vzhledu nemusí měnit slovníky ani herní logika. Původní znak zůstává v `textContent` pro čtečky.
 */
const PATHS = {
  // počasí
  sun: 'M12 7.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9ZM12 2.5v1.8M12 19.7v1.8M2.5 12h1.8M19.7 12h1.8M5.3 5.3l1.3 1.3M17.4 17.4l1.3 1.3M18.7 5.3l-1.3 1.3M6.6 17.4l-1.3 1.3',
  moon: 'M19.5 14.2A8 8 0 0 1 9.8 4.5a8 8 0 1 0 9.7 9.7Z',
  cloudSun: 'M7.5 9.2a3.8 3.8 0 0 1 7-1.9M9.5 2.5v1.2M3.6 5.4l.9.9M2.6 11.3h1.2M8.5 20h8.3a3.7 3.7 0 0 0 .5-7.4 5.2 5.2 0 0 0-9.9 1A3.3 3.3 0 0 0 8.5 20Z',
  cloud: 'M7.2 18.5h9.9a4.2 4.2 0 0 0 .6-8.3 6 6 0 0 0-11.4 1.2 3.6 3.6 0 0 0 .9 7.1Z',
  fog: 'M5.5 11.5a6.6 6.6 0 0 1 13 0M3.5 15h17M6 18.5h12M9 22h6',
  rain: 'M7.2 14.5h9.9a4 4 0 0 0 .6-7.9A6 6 0 0 0 6.3 7.7a3.5 3.5 0 0 0 .9 6.8ZM8.5 17.5l-1 3M12.5 17.5l-1 3M16.5 17.5l-1 3',
  snow: 'M7.2 14h9.9a4 4 0 0 0 .6-7.9A6 6 0 0 0 6.3 7.2 3.5 3.5 0 0 0 7.2 14ZM8 18h.01M12 17.5h.01M16 18h.01M10 21h.01M14 21h.01',
  storm: 'M7.2 14.5h1.3M16 14.5h1.1a4 4 0 0 0 .6-7.9A6 6 0 0 0 6.3 7.7a3.5 3.5 0 0 0 .9 6.8M13 11l-3 5h4l-3 5',
  wind: 'M3 9h10.5a2.7 2.7 0 1 0-2.6-3.5M3 13h15a2.8 2.8 0 1 1-2.7 3.6M3 17h7.5a2.2 2.2 0 1 1-2.1 2.8',
  // stav hráče
  bolt: 'M13 2.5 5.5 13.5H11l-1 8 8-11.5h-5.5Z',
  cup: 'M4.5 9h12v6a5 5 0 0 1-5 5h-2a5 5 0 0 1-5-5ZM16.5 10.5h1.2a2.6 2.6 0 0 1 0 5.2h-1.3M8.5 3v2.5M12.5 3v2.5',
  glass: 'M6.5 4h9v14.5a1.8 1.8 0 0 1-1.8 1.8H8.3a1.8 1.8 0 0 1-1.8-1.8ZM15.5 8h1.7a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-1.7M6.5 8.5h9',
  ticket: 'M3.5 8a1.5 1.5 0 0 1 1.5-1.5h14A1.5 1.5 0 0 1 20.5 8v1.8a2.2 2.2 0 0 0 0 4.4V16a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 16v-1.8a2.2 2.2 0 0 0 0-4.4ZM14.5 6.5v2M14.5 11v2M14.5 15.5v2',
  card: 'M4.5 5.5h15A1.5 1.5 0 0 1 21 7v10a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17V7a1.5 1.5 0 0 1 1.5-1.5ZM3 10h18M6.5 14.5h4',
  // telefon a ovládání
  camera: 'M4.5 7.5H8L9.7 5h4.6L16 7.5h3.5A1.5 1.5 0 0 1 21 9v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18V9a1.5 1.5 0 0 1 1.5-1.5ZM12 9.7a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Z',
  phone: 'M8 2.5h8A1.5 1.5 0 0 1 17.5 4v16a1.5 1.5 0 0 1-1.5 1.5H8A1.5 1.5 0 0 1 6.5 20V4A1.5 1.5 0 0 1 8 2.5ZM10.5 18.5h3',
  map: 'M3.5 6.5 9 4l6 2.5L20.5 4v13.5L15 20l-6-2.5L3.5 20ZM9 4v13.5M15 6.5V20',
  fullscreen: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  eye: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12ZM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z',
  pause: 'M8.5 5v14M15.5 5v14',
  close: 'M6 6l12 12M18 6 6 18',
  signal: 'M4 20v-3M9 20v-7M14 20V9M19 20V4', battery: 'M4 8h14a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1zM21.5 11v2M6 11v2M9 11v2M12 11v2M15 11v2',
  back: 'M15 5l-7 7 7 7', plus: 'M12 5v14M5 12h14', minus: 'M5 12h14', locate: 'M12 2v4M12 18v4M2 12h4M18 12h4M18 12a6 6 0 1 1-12 0 6 6 0 0 1 12 0zM12 11.9v.2',
  more: 'M3.8 12a1.2 1.2 0 1 0 2.4 0a1.2 1.2 0 1 0-2.4 0M10.8 12a1.2 1.2 0 1 0 2.4 0a1.2 1.2 0 1 0-2.4 0M17.8 12a1.2 1.2 0 1 0 2.4 0a1.2 1.2 0 1 0-2.4 0',
  help: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM9.5 9.5a2.6 2.6 0 1 1 3.6 2.4c-.8.4-1.1.9-1.1 1.8M12 16.8h.01',
  info: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM12 11v5.5M12 7.7h.01',
  save: 'M12 3.5v10.5M8 10l4 4 4-4M4.5 15.5V18A2.5 2.5 0 0 0 7 20.5h10a2.5 2.5 0 0 0 2.5-2.5v-2.5',
  soundOn: 'M4 9.5h3.5L12 5.5v13l-4.5-4H4ZM15.5 9a4.2 4.2 0 0 1 0 6M18.2 6.5a8 8 0 0 1 0 11',
  soundOff: 'M4 9.5h3.5L12 5.5v13l-4.5-4H4ZM16 9.5l5 5M21 9.5l-5 5',
  settings: 'M4 7h9M17 7h3M4 12h3M11 12h9M4 17h7M15 17h5M15 5a2 2 0 1 0 0 4 2 2 0 0 0 0-4ZM9 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4ZM13 15a2 2 0 1 0 0 4 2 2 0 0 0 0-4Z',
  compass: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM15.8 8.2l-2.3 5.3-5.3 2.3 2.3-5.3Z',
  feather: 'M4.5 19.5 14 10M19 5c-4-1.5-9 0-11 4.5-.9 2-1 4.5-.8 6.5 2 .2 4.5.1 6.5-.8C18.2 13.2 20.5 9 19 5ZM11.5 12.5h5',
  wave: 'M2.5 9c2 0 2.5-1.8 4.7-1.8S9.9 9 12 9s2.5-1.8 4.8-1.8S19.5 9 21.5 9M2.5 13.5c2 0 2.5-1.8 4.7-1.8s2.7 1.8 4.8 1.8 2.5-1.8 4.8-1.8 2.7 1.8 4.7 1.8M2.5 18c2 0 2.5-1.8 4.7-1.8S9.9 18 12 18s2.5-1.8 4.8-1.8S19.5 18 21.5 18',
  wheel: 'M12 3a7.5 7.5 0 1 0 0 15 7.5 7.5 0 0 0 0-15ZM12 3v15M4.5 10.5h15M6.7 5.2l10.6 10.6M17.3 5.2 6.7 15.8M12 10.5l-4 11M12 10.5l4 11M6 21.5h12',
  runner: 'M14.5 3a1.7 1.7 0 1 0 0 3.4 1.7 1.7 0 0 0 0-3.4ZM6 10.5l3.5-2.7 4 .7-2.5 5 3.5 2.5-1 5M13.5 8.5l2 3H19M10 14.5l-1.5 3.5H5',
  walker: 'M12.5 2.5a1.7 1.7 0 1 0 0 3.4 1.7 1.7 0 0 0 0-3.4ZM8.5 12l1-3.5 3-.8 1 6-2.7 2.3-1.3 5.5M13 13.5l2.5 3 1 5M13 8.5l1.5 2.5 2.5 1',
  swimmer: 'M17.5 6.5a2 2 0 1 0 0 4 2 2 0 0 0 0-4ZM4 13l7-4-2.5-3L13 4M11 9l3.5 4M2.5 16.5c2 0 2.5-1.5 4.7-1.5s2.7 1.5 4.8 1.5 2.5-1.5 4.8-1.5 2.7 1.5 4.7 1.5M2.5 20.5c2 0 2.5-1.5 4.7-1.5s2.7 1.5 4.8 1.5 2.5-1.5 4.8-1.5 2.7 1.5 4.7 1.5',
  person: 'M12 3a2 2 0 1 0 0 4 2 2 0 0 0 0-4ZM6.5 13V11A2.5 2.5 0 0 1 9 8.5h6a2.5 2.5 0 0 1 2.5 2.5v2M9.5 11.5V21M14.5 11.5V21M9.5 15.5h5',
  vault: 'M14.5 2.5a1.7 1.7 0 1 0 0 3.4 1.7 1.7 0 0 0 0-3.4ZM4.5 7.5l5-.5 3.5 3h5M13 10l-3.5 3-5-.5M9.5 13l3.5 2M14 20.5V15h6v5.5M3 20.5h18',
  archive: 'M3.5 4.5h17v4h-17ZM5 8.5v11h14v-11M9.5 12.5h5',
  document: 'M7 3h7l4.5 4.5v12A1.5 1.5 0 0 1 17 21H7a1.5 1.5 0 0 1-1.5-1.5v-15A1.5 1.5 0 0 1 7 3ZM14 3v4.5h4.5M8.5 12h7M8.5 16h7',
  tools: 'M14.5 4a5 5 0 0 0-4.3 7L4 17.2 6.8 20l6.2-6.2a5 5 0 0 0 7-5.8l-3.3 3.3-3.5-.8-.8-3.5L15.7 3.7Z',
  briefcase: 'M4.5 7.5h15A1.5 1.5 0 0 1 21 9v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18V9a1.5 1.5 0 0 1 1.5-1.5ZM8.5 7.5V6A1.5 1.5 0 0 1 10 4.5h4A1.5 1.5 0 0 1 15.5 6v1.5M3 12.5h18M12 11.5v2.5',
  clipboard: 'M8 5H6.5A1.5 1.5 0 0 0 5 6.5V19a1.5 1.5 0 0 0 1.5 1.5h11A1.5 1.5 0 0 0 19 19V6.5A1.5 1.5 0 0 0 17.5 5H16M9 3.5h6v3H9ZM8.5 11h7M8.5 15h5',
  parcel: 'M12 3l8 4.2v9.6L12 21l-8-4.2V7.2ZM4 7.2l8 4.3 8-4.3M12 11.5V21M8 5.1l8 4.3',
  image: 'M4.5 4.5h15A1.5 1.5 0 0 1 21 6v12a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18V6a1.5 1.5 0 0 1 1.5-1.5ZM3 16l5-5 4.5 4.5 3-3L21 18M15.5 8.5h.01',
  shield: 'M12 3l7.5 2.5V12c0 4.5-3 7.5-7.5 9-4.5-1.5-7.5-4.5-7.5-9V5.5ZM9 12l2.2 2.2L15.2 10',
  lights: 'M9 2.5h6A1.5 1.5 0 0 1 16.5 4v13A1.5 1.5 0 0 1 15 18.5H9A1.5 1.5 0 0 1 7.5 17V4A1.5 1.5 0 0 1 9 2.5ZM12 6.2h.01M12 10.5h.01M12 14.8h.01M12 18.5v3',
  cone: 'M10.5 3.5h3L18 20H6ZM9 9h6M7.5 14.5h9M3.5 20h17',
  terminal: 'M4.5 4.5h15A1.5 1.5 0 0 1 21 6v12a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18V6a1.5 1.5 0 0 1 1.5-1.5ZM7 9l3 3-3 3M12.5 15.5H17',
  broom: 'M19.5 3.5 12 11M8.5 9.5l6 6M8.5 9.5c-1 3-3 4.5-5 5.5l5.5 5.5c1.5-1 4-2.5 5.5-5M7 14.5l-1.5 2.5M10 17l-1.5 2.5',
  recycle: 'M9 7.5 12 3l3 4.5M4.5 19.5 2.5 15l4.8-1.5M19.5 19.5h-5.3l2-4.2M12 3l4.7 8M2.5 15l4-6.5M19.5 19.5 21.5 15l-2-3.5M4.5 19.5H11',
  bed: 'M3 5v14M3 15.5h18M21 19v-6a2.5 2.5 0 0 0-2.5-2.5H10.5v5M6.7 9a1.7 1.7 0 1 0 0 3.4 1.7 1.7 0 0 0 0-3.4Z',
  medal: 'M12 9.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11ZM8.7 10.5 6 3h4l2 4.5L14 3h4l-2.7 7.5M12 13v4M10.7 13.7 12 13',
  home: 'M3.5 11.5 12 4l8.5 7.5M5.8 9.8V20h12.4V9.8M10 20v-5.5h4V20',
  folder: 'M3 7a1.5 1.5 0 0 1 1.5-1.5H9L11 8h8.5A1.5 1.5 0 0 1 21 9.5V18a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18ZM3 11h18',
  flame: 'M12 21a6.5 6.5 0 0 0 6.5-6.5c0-4.5-4.5-6-4-11.5-4 1.5-6 5-5.5 8-1-.5-1.8-1.5-2-2.5C5.8 10.3 5.5 12.5 5.5 14.5A6.5 6.5 0 0 0 12 21ZM12 21a2.8 2.8 0 0 0 2.8-2.8c0-1.8-1.5-2.5-2.3-4.2-1.5 1-3.3 2.4-3.3 4.2A2.8 2.8 0 0 0 12 21Z',
  bell: 'M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 1.5h-15ZM10 20.5a2.2 2.2 0 0 0 4 0M12 5V3.5',
  // doprava
  car: 'M4 12.5 6 7.3A2 2 0 0 1 7.9 6h8.2A2 2 0 0 1 18 7.3l2 5.2M3.5 12.5h17V18h-17ZM5.5 18v2M18.5 18v2M7 15.2h.01M17 15.2h.01',
  taxi: 'M9.5 6V3.5h5V6M4 12.5 6 7.3A2 2 0 0 1 7.9 6h8.2A2 2 0 0 1 18 7.3l2 5.2M3.5 12.5h17V18h-17ZM5.5 18v2M18.5 18v2M7 15.2h.01M17 15.2h.01',
  truck: 'M3 6.5h10.5v10H3ZM13.5 10H17l4 3.5v3h-7.5M7 15a2.2 2.2 0 1 0 0 4.4A2.2 2.2 0 0 0 7 15ZM17 15a2.2 2.2 0 1 0 0 4.4 2.2 2.2 0 0 0 0-4.4Z',
  tram: 'M7.5 6.5h9A1.5 1.5 0 0 1 18 8v8.5a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V8a1.5 1.5 0 0 1 1.5-1.5ZM6 13h12M9 3h6M12 3v3.5M9 15.8h.01M15 15.8h.01M8.5 18.5 7 21.5M15.5 18.5l1.5 3',
  bus: 'M6.5 4h11A1.5 1.5 0 0 1 19 5.5V17a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V5.5A1.5 1.5 0 0 1 6.5 4ZM5 12.5h14M8 15.3h.01M16 15.3h.01M7.5 18v2.5M16.5 18v2.5M10 6.7h4',
  train: 'M8 3h8a3 3 0 0 1 3 3v9.5a2.5 2.5 0 0 1-2.5 2.5h-9A2.5 2.5 0 0 1 5 15.5V6a3 3 0 0 1 3-3ZM5 11h14M8.5 14.5h.01M15.5 14.5h.01M8 18l-2 3.5M16 18l2 3.5M12 3v8',
  cable: 'M3 6.5 21 3M12 4.8v4M7 8.8h10a1.5 1.5 0 0 1 1.5 1.5V18A2.5 2.5 0 0 1 16 20.5H8A2.5 2.5 0 0 1 5.5 18v-7.7A1.5 1.5 0 0 1 7 8.8ZM5.5 14.5h13M12 8.8v5.7',
  ferry: 'M4 14.5h16L18 19H6ZM7 14.5V10h10v4.5M10 10V6.5h3V10M2.5 21.5c1.8 0 2.2-1 4-1s2.6 1 4.5 1 2.7-1 4.5-1 2.2 1 4 1',
  boat: 'M3 14.5h18L18.5 19H6ZM11.5 14.5V3.5l6.5 8h-6.5M11.5 6 7 11.5h4.5',
  bike: 'M6 12.5a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM18 12.5a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM6 16.5l3.5-7h6L18 16.5M9.5 9.5l3.5 7H6M13 16.5l2.5-7M8 7h3M15.5 9.5 14.5 6H17',
  skateboard: 'M2.5 9.5c1 1.8 2 2.5 3.5 2.5h12c1.5 0 2.5-.7 3.5-2.5M7.5 14a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3ZM16.5 14a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3Z',
  plane: 'M12 2.5c1 0 1.5 1.2 1.5 2.5v4l7.5 4.5v2L13.5 13v4.5l2.5 2v1.5l-4-1-4 1v-1.5l2.5-2V13L3 15.5v-2L10.5 9V5c0-1.3.5-2.5 1.5-2.5Z',
  drone: 'M9.5 10h5v4.5h-5ZM9.5 10 6 7M14.5 10 18 7M9.5 14.5 6 17.5M14.5 14.5l3.5 3M3 7h6M15 7h6M3 17.5h6M15 17.5h6',
  ball: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM3 12h18M12 3v18M5.5 5.7c3 3.5 3 9 0 12.6M18.5 5.7c-3 3.5-3 9 0 12.6',
  // místa a události
  pin: 'M12 21.5c4.5-5 6.8-8.5 6.8-11.7a6.8 6.8 0 0 0-13.6 0c0 3.2 2.3 6.7 6.8 11.7ZM12 7.3a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5Z',
  flag: 'M5.5 21.5V3.5M5.5 4.5c4.5-2.5 8 2.5 13 0v9c-5 2.5-8.5-2.5-13 0',
  tree: 'M12 2.5 7.5 9H10l-4 5.5h3L5 19.5h14l-4-5h3L14 9h2.5ZM12 19.5v2.5',
  guard: 'M8 12V6a4 4 0 0 1 8 0v6M6.5 12h11M8.5 12v2a3.5 3.5 0 0 0 7 0v-2M4.5 21.5a7.5 7.5 0 0 1 15 0M12 17.5v4',
  fountain: 'M12 21V9M12 9C12 5 7 4 6 8.5M12 9c0-4 5-5 6-.5M12 6.5V3M3.5 14.5h17l-2 6.5h-13Z',
  star: 'M12 3l2.7 5.7 6.3.8-4.6 4.3 1.2 6.2L12 17l-5.6 3 1.2-6.2L3 9.5l6.3-.8Z',
  alert: 'M12 4 2.8 20h18.4ZM12 10v4.5M12 17.3h.01',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  box: 'M5 5h14v14H5Z',
  // manévry navigace
  straight: 'M12 20.5V4M6 10l6-6 6 6',
  slight_left: 'M16 20.5V14L6.5 5M6.5 11.5V5H13',
  slight_right: 'M8 20.5V14l9.5-9M17.5 11.5V5H11',
  left: 'M18 20.5V12a2.5 2.5 0 0 0-2.5-2.5h-11M10 4 4.5 9.5 10 15',
  right: 'M6 20.5V12a2.5 2.5 0 0 1 2.5-2.5h11M14 4l5.5 5.5L14 15',
  sharp_left: 'M17 20.5V5L6 16M6 9.5V16h6.5',
  sharp_right: 'M7 20.5V5l11 11M18 9.5V16h-6.5',
  uturn: 'M17.5 20.5v-11a5 5 0 0 0-10 0V17M3 12.5 7.5 17l4.5-4.5',
  basket: 'M3.5 10h17l-1.9 9.5H5.4ZM8 10l3-5.5M16 10l-3-5.5M9.7 13.3v3M14.3 13.3v3',
  arrive: 'M12 21.5c4.5-5 6.8-8.5 6.8-11.7a6.8 6.8 0 0 0-13.6 0c0 3.2 2.3 6.7 6.8 11.7ZM12 7.3a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5Z',
  // editor postavy
  undo: 'M8.5 4.5 4 9l4.5 4.5M4 9h10.2a5.3 5.3 0 0 1 0 10.6H10',
  redo: 'M15.5 4.5 20 9l-4.5 4.5M20 9H9.8a5.3 5.3 0 0 0 0 10.6H14',
  // otočení postavy: oběh kolem svislé osy, ať se neplete se zpět a znovu
  // ukazatel dalšího kroku ve Výletu
  next: 'M4.5 12h14.5M13 6l6 6-6 6',
  carEnter: 'M10 5h8l2 14H10v-4M10 5v4M2 12h12m-4-4 4 4-4 4',
  carExit: 'M14 5H6L4 19h10v-4M14 5v4M10 12h12m-4-4 4 4-4 4',
  turnLeft: 'M4 12a8 8 0 1 0 8-8c-2.3 0-4.4.9-6 2.4l-2 2M4 3.5v5h5',
  turnRight: 'M20 12a8 8 0 1 1-8-8c2.3 0 4.4.9 6 2.4l2 2M20 3.5v5h-5',
} as const;
export type IconName = keyof typeof PATHS;
export const ICON_NAMES = Object.keys(PATHS) as IconName[];

/** Emoji z textů a katalogů → ikona. Varianty s výběrem emoji (U+FE0F) se hledají bez něj. */
const EMOJI: Record<string, IconName> = {
  '☀': 'sun', '🌞': 'sun', '🌙': 'moon', '⛅': 'cloudSun', '🌤': 'cloudSun', '🌥': 'cloudSun', '☁': 'cloud', '🌫': 'fog',
  '🌧': 'rain', '🌦': 'rain', '☔': 'rain', '❄': 'snow', '🌨': 'snow', '⛈': 'storm', '🌩': 'storm', '💨': 'wind', '🌬': 'wind',
  '⚡': 'bolt', '☕': 'cup', '🍺': 'glass', '🍻': 'glass', '🥂': 'glass', '🎫': 'ticket', '🎟': 'ticket', '💳': 'card', '💰': 'card',
  '📷': 'camera', '📸': 'camera', '📱': 'phone', '🗺': 'map', '👁': 'eye', '⏸': 'pause', '❓': 'help', '💾': 'save',
  '🔊': 'soundOn', '🔇': 'soundOff', '⚙': 'settings', '🧭': 'compass', '🪶': 'feather', '🌊': 'wave', '🎡': 'wheel', '🎠': 'wheel',
  '🏃': 'runner', '🚶': 'walker', '🏊': 'swimmer', '🧍': 'person', '🤸': 'vault', '🗄': 'archive', '📄': 'document', '🛠': 'tools', '💼': 'briefcase', '📋': 'clipboard', '📦': 'parcel', '🖼': 'image',
  '🚓': 'shield', '👮': 'shield', '🚦': 'lights', '🚧': 'cone', '⌘': 'terminal', '🧹': 'broom', '♻': 'recycle', '🏅': 'medal', '🏆': 'medal',
  '🏠': 'home', '🗂': 'folder', '🚒': 'flame', '🔥': 'flame', '🔔': 'bell', '🛎': 'bell', '🚘': 'car', '🚗': 'car', '🚕': 'taxi', '🚖': 'taxi',
  '🛻': 'truck', '🚚': 'truck', '🚋': 'tram', '🚊': 'tram', '🚌': 'bus', '🚎': 'bus', '🚆': 'train', '🚉': 'train', '🚇': 'train',
  '🚠': 'cable', '🚡': 'cable', '⛴': 'ferry', '🚤': 'boat', '🛶': 'boat', '⛵': 'boat', '🚲': 'bike', '🛹': 'skateboard', '✈': 'plane',
  '🚁': 'drone', '🏀': 'ball', '🏁': 'flag', '🎄': 'tree', '💂': 'guard', '⛲': 'fountain', '✅': 'check', '⬜': 'box', '👉': 'next', '📍': 'pin', '🛏': 'bed',
};
const VS = /\uFE0F/g;
const PICTO = /\p{Extended_Pictographic}\uFE0F?(?:\u200D\p{Extended_Pictographic}\uFE0F?)*|⌘/gu;
const COLOUR = /\p{Emoji_Presentation}|\uFE0F/u;

export const iconFor = (emoji: string): IconName | null => EMOJI[emoji.replace(VS, '')] ?? null;

/** Tvar ikony pro kreslení na plátno mapy, mřížka 24 × 24. */
export const iconPath = (name: IconName): string => PATHS[name];

/** SVG ikony jako HTML; velikost 1em, barva podle textu. */
export const iconSvg = (name: IconName): string =>
  `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${PATHS[name]}"/></svg>`;

export interface IconPart { text: string; icon: IconName | null }
/** Rozdělí text na úseky; barevný znak bez vlastní ikony se vynechá, typografické značky (✓ ◆ ★ ↗) zůstanou textem. */
export function iconParts(text: string): IconPart[] {
  const out: IconPart[] = [];
  let at = 0;
  const plain = (s: string) => { if (s) out.push({ text: s, icon: null }); };
  for (const m of text.matchAll(PICTO)) {
    const icon = iconFor(m[0]);
    if (!icon && !COLOUR.test(m[0])) continue;
    plain(text.slice(at, m.index));
    at = m.index + m[0].length;
    if (icon) out.push({ text: m[0], icon });
    else if (text[at] === ' ') at++;
  }
  plain(text.slice(at));
  return out;
}

const template = typeof document === 'undefined' ? null : document.createElement('template');
function iconNode(name: IconName, original: string): HTMLElement {
  const span = document.createElement('span');
  span.className = 'ico-box';
  template!.innerHTML = iconSvg(name);
  const text = document.createElement('span');
  text.className = 'ico-text';
  text.textContent = original;
  span.append(text, template!.content.firstChild!);
  return span;
}

/** Nastaví prvku text s ikonami místo emoji. */
export function setIconText(el: HTMLElement, text: string): void {
  const parts = iconParts(text);
  if (parts.length === 1 && !parts[0].icon) { el.textContent = parts[0].text; return; }
  el.replaceChildren(...parts.map(p => p.icon ? iconNode(p.icon, p.text) : p.text));
}

/** Nahradí emoji v už sestaveném HTML (telefon, dialog); prochází jen textové uzly, atributy a pole nechá být. */
export function iconizeDom(root: HTMLElement): void {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  while (walker.nextNode()) {
    const node = walker.currentNode as Text, parent = node.parentElement;
    if (!parent || parent.closest('.ico-text, textarea, option, svg')) continue;
    // search() na rozdíl od test() neposouvá lastIndex sdíleného výrazu
    if (node.data.search(PICTO) >= 0) nodes.push(node);
  }
  for (const node of nodes) node.replaceWith(...iconParts(node.data).map(p => p.icon ? iconNode(p.icon, p.text) : p.text));
}
