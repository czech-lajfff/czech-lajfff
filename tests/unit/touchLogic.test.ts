import { describe, expect, it } from 'vitest';
import { canSwitchView, offerText, resolveTouchContext, touchPlayActive, type TouchContext, type TouchContextState } from '../../src/ui/touchLogic';

const base: TouchContextState = {
  started: true,
  paused: false,
  uiOpen: false,
  boxingControlsActive: false,
  bmxRiding: false,
  tableTennisActive: false,
  basketballActive: false,
  ballSportsActive: false,
  mode: 'foot',
  vehicleKind: undefined,
  tramDriverActive: false,
  busDriverShift: false,
  funicularDutyActive: false,
  ferryDriverActive: false,
  balloonActive: false,
  bungeeActive: false,
  sightseeingVoyage: false,
  performanceActive: false,
};

const cases: { name: string; state: Partial<TouchContextState>; expected: TouchContext }[] = [
  {
    name: 'nezačatá hra skryje ovládání i při pauze, UI a všech sportech',
    state: { started: false, paused: true, uiOpen: true, boxingControlsActive: true, bmxRiding: true, tableTennisActive: true, basketballActive: true, mode: 'vehicle', vehicleKind: 'plane' },
    expected: 'hidden',
  },
  {
    name: 'pauza skryje ovládání před otevřeným UI i sportem',
    state: { paused: true, uiOpen: true, boxingControlsActive: true, bmxRiding: true, tableTennisActive: true, basketballActive: true, mode: 'vehicle', vehicleKind: 'plane' },
    expected: 'hidden',
  },
  {
    name: 'otevřené UI má přednost před boxem a ostatními sporty',
    state: { uiOpen: true, boxingControlsActive: true, bmxRiding: true, tableTennisActive: true, basketballActive: true, mode: 'vehicle', vehicleKind: 'plane' },
    expected: 'ui',
  },
  {
    name: 'box má přednost před BMX, stolním tenisem a basketbalem',
    state: { boxingControlsActive: true, bmxRiding: true, tableTennisActive: true, basketballActive: true, mode: 'vehicle', vehicleKind: 'plane' },
    expected: 'boxing',
  },
  {
    name: 'BMX má přednost před stolním tenisem a basketbalem',
    state: { bmxRiding: true, tableTennisActive: true, basketballActive: true, mode: 'vehicle', vehicleKind: 'plane' },
    expected: 'bmx',
  },
  {
    name: 'prkno a koloběžka mají vlastní tlačítka triků',
    state: { boardRiding: true, mode: 'foot' },
    expected: 'board',
  },
  {
    name: 'stolní tenis má přednost před basketbalem a režimem vozidla',
    state: { tableTennisActive: true, basketballActive: true, mode: 'vehicle', vehicleKind: 'plane' },
    expected: 'table-tennis',
  },
  {
    name: 'žebřík a okap se ovládají páčkou, ne chyty lezecké stěny',
    state: { mode: 'climbing', ladderActive: true },
    expected: 'ladder',
  },
  {
    name: 'malá kopaná a nohejbal mají vlastní ovládání s kopem',
    state: { ballSportsActive: true },
    expected: 'ball',
  },
  {
    name: 'basketbal má přednost před režimem vozidla',
    state: { basketballActive: true, mode: 'vehicle', vehicleKind: 'plane' },
    expected: 'basketball',
  },
  { name: 'letadlo', state: { mode: 'vehicle', vehicleKind: 'plane' }, expected: 'plane' },
  { name: 'kajak', state: { mode: 'vehicle', vehicleKind: 'kayak' }, expected: 'kayak' },
  { name: 'paddleboard', state: { mode: 'vehicle', vehicleKind: 'paddleboard' }, expected: 'paddleboard' },
  { name: 'loďka', state: { mode: 'vehicle', vehicleKind: 'rowboat' }, expected: 'rowboat' },
  { name: 'běžné vozidlo', state: { mode: 'vehicle', vehicleKind: 'car' }, expected: 'vehicle' },
  { name: 'vozidlo bez druhu', state: { mode: 'vehicle', vehicleKind: undefined }, expected: 'vehicle' },
  { name: 'seskok', state: { mode: 'skydive' }, expected: 'skydive' },
  { name: 'lezení', state: { mode: 'climbing' }, expected: 'climbing' },
  {
    name: 'řidič tramvaje má přednost před přívozem i ostatními směnami',
    state: { mode: 'transit', tramDriverActive: true, busDriverShift: true, funicularDutyActive: true, ferryDriverActive: true },
    expected: 'tram',
  },
  { name: 'směna autobusu', state: { mode: 'transit', busDriverShift: true, ferryDriverActive: true }, expected: 'tram' },
  { name: 'směna lanovky', state: { mode: 'transit', funicularDutyActive: true, ferryDriverActive: true }, expected: 'tram' },
  { name: 'přívoz', state: { mode: 'transit', ferryDriverActive: true }, expected: 'ferry' },
  { name: 'běžná MHD', state: { mode: 'transit' }, expected: 'transit' },
  {
    name: 'balón má v cutscéně přednost před bungee, plavbou a představením',
    state: { mode: 'cutscene', balloonActive: true, bungeeActive: true, sightseeingVoyage: true, performanceActive: true },
    expected: 'balloon',
  },
  { name: 'bungee cutscéna', state: { mode: 'cutscene', bungeeActive: true, sightseeingVoyage: true, performanceActive: true }, expected: 'foot' },
  { name: 'plavba cutscény', state: { mode: 'cutscene', sightseeingVoyage: true, performanceActive: true }, expected: 'foot' },
  { name: 'představení v cutscéně', state: { mode: 'cutscene', performanceActive: true }, expected: 'foot' },
  { name: 'cutscéna bez aktivity vrací UI', state: { mode: 'cutscene' }, expected: 'ui' },
  { name: 'chůze', state: { mode: 'foot' }, expected: 'foot' },
  { name: 'interiér mimo speciální sporty je chůze', state: { mode: 'interior' }, expected: 'foot' },
];

describe('páčka a akční tlačítka při mapě', () => {
  it('otevřená mapa schová ovládání chůze, auta i MHD', () => {
    for (const ctx of ['foot', 'vehicle', 'transit', 'tram'] as const) {
      expect(touchPlayActive(ctx, false)).toBe(true);
      expect(touchPlayActive(ctx, true)).toBe(false);
    }
  });
  it('UI a skrytý stav nechají páčku vypnutou i po zavření mapy', () => {
    expect(touchPlayActive('ui', false)).toBe(false);
    expect(touchPlayActive('hidden', false)).toBe(false);
  });
});

describe('resolveTouchContext', () => {
  it.each(cases)('$name', ({ state, expected }) => {
    expect(resolveTouchContext({ ...base, ...state })).toBe(expected);
  });
});

describe('text nabídky na E a F', () => {
  it('název místa zůstane textem ve výzvě i na tlačítku', () => {
    const offer = { label: 'Sál A & B <rozcestí>', onButton: true };
    expect(offerText(offer, false, 'E').prompt).toBe('<kbd>E</kbd> Sál A &#38; B &#60;rozcestí&#62;');
    expect(offerText(offer, true, 'E').button).toBe(offer.label);
  });
  const ok = { label: 'V pořádku', onButton: true };
  it('na dotyku stojí rozhodnutí na tlačítku, u klávesnice ve výzvě', () => {
    expect(offerText(ok, true, 'E')).toEqual({ prompt: '', button: 'V pořádku' });
    expect(offerText(ok, false, 'E')).toEqual({ prompt: '<kbd>E</kbd> V pořádku', button: '' });
  });
  it('delší nabídka má na tlačítku kratší text', () => {
    const off = { label: 'Vystoupit: Malostranská', onButton: 'Vystoupit' };
    expect(offerText(off, true, 'E')).toEqual({ prompt: '', button: 'Vystoupit' });
    expect(offerText(off, false, 'E')).toEqual({ prompt: '<kbd>E</kbd> Vystoupit: Malostranská', button: '' });
  });
  it('běžná nabídka zůstává ve výzvě i na dotyku, bez nabídky je tlačítko jen písmeno', () => {
    expect(offerText({ label: 'Nastoupit' }, true, 'F')).toEqual({ prompt: '<kbd>F</kbd> Nastoupit', button: '' });
    expect(offerText(undefined, true, 'F')).toEqual({ prompt: '', button: '' });
  });
});

describe('kde klávesa V přepíná pohled', () => {
  const off = { mode: 'foot' as const, performanceActive: false, riding: false, funicularDutyActive: false, eyeVehicle: false };
  it.each([
    ['pěšky', {}, true],
    ['auto s kabinou nebo loďka', { mode: 'vehicle', eyeVehicle: true }, true],
    ['letadlo, motorový člun, paddleboard, kolo', { mode: 'vehicle' }, false],
    ['cestující MHD', { mode: 'transit', riding: true }, true],
    ['řidič tramvaje, autobusu a přívozu', { mode: 'transit' }, false],
    ['obsluha lanovky', { mode: 'transit', funicularDutyActive: true }, true],
    ['představení', { performanceActive: true }, false],
    ['vyhlídka a jiné záběry', { mode: 'cutscene' }, false],
  ] as const)('%s', (_, state, expected) => expect(canSwitchView({ ...off, ...state })).toBe(expected));
});
