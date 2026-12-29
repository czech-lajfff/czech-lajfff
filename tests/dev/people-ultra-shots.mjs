// Snímky postav Ultra a dnešních postav ze stejných kamer v kontrolní scéně (people-ultra-fixture.html).
// Samostatná scéna bez Game a jejích nastavení: `dnes` = jednoduché postavy, společné pro nízkou až vysokou kvalitu.
// Použití: GAME_URL=http://localhost:5174/ PW_GL=swiftshader node tests/dev/people-ultra-shots.mjs [--out=složka] [--only=oblicej,…] [--mode=ultra|dnes|light|oba|vse]
import { mkdirSync } from 'node:fs';
import { launchBrowser } from '../lib/browser.mjs';

const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const out = arg('out') ?? 'test-results/people-ultra', only = arg('only')?.split(','), mode = arg('mode') ?? 'ultra';
mkdirSync(out, { recursive: true });
const W = { body: 'woman', hair: 'long', cut: 'casual', top: 0x3a8a4a, hairColor: 0x6b4a2c, skin: 0xf3d2b8 };
const LOOKS = [
  { }, W, { body: 'man-broad', hair: 'crop', top: 0x2f6fb0, sleeves: 'short', skin: 0xd9a47c }, { body: 'woman-bob', hair: 'bob', cut: 'skirt', top: 0xf2f2f0, bottom: 0x7a1e22 },
  { body: 'senior-man', hair: 'short', cut: 'jacket', top: 0x5a6470, hairColor: 0xb8b8b4 }, { body: 'senior-woman', hair: 'bun', cut: 'coat', top: 0x8a6a48, hairColor: 0xb8b8b4 },
];
const full = (look, yaw = 0.35) => ({ size: [560, 900], eye: [0, 1.15, 4.3], at: [0, 0.9, 0], fov: 27, people: [{ look, yaw }] });
const face = (look, yaw = 0.35, y = 1.66) => ({ size: [800, 900], eye: [0, y, 0.95], at: [0, y - 0.03, 0], fov: 24, people: [{ look, yaw }] });
const HEADS = { size: [1800, 620], eye: [0, 1.64, 4.2], at: [0, 1.58, 0], fov: 14 };
const EMS = { wear: 'ems-duty', time: 1 }, BED = [[0.6, 0.12, 2, 0, 0.59, 0.03, '#d9dde2'], [0.5, 0.05, 1.7, 0, 0.3, 0.03, '#8a9099']], HANDLE = [0.52, 0.03, 0.03, 0, 0.95, 0, '#30343a'];
const BENCH = (w) => [[w, 0.04, 0.14, 0, 0.48, 0.1, '#7a5a3a'], [w, 0.04, 0.14, 0, 0.48, -0.06, '#7a5a3a'], [w, 0.1, 0.03, 0, 0.62, -0.14, '#7a5a3a'], [w, 0.1, 0.03, 0, 0.78, -0.175, '#7a5a3a']];
const TALKS = [['man', 'talk', 1.4], ['woman', 'listen', 1], ['senior-man', 'folded', 1], ['woman-bob', 'talk', 4.1], ['man-broad', 'listen', 3]];
const SHOTS = {
  'mise-leh': { size: [1500, 800], eye: [2.6, 1.7, 1.6], at: [0, 0.7, 0], fov: 30, props: BED, people: [{ look: W, state: 'lie', time: 1 }] },
  'mise-leh-bricho': { size: [1500, 800], eye: [2.6, 1.7, 1.6], at: [0, 0.7, 0], fov: 30, props: BED, people: [{ state: 'lie', work: { handsOn: 'belly' }, time: 1 }] },
  'mise-klek': { size: [1500, 900], eye: [2.7, 1.3, 2.4], at: [0.1, 0.45, 0.1], fov: 30, people: [{ look: W, state: 'lie', work: { surface: 0 }, yaw: Math.PI / 2, x: 0.45, z: 0.62, time: 1 }, { ...EMS, state: 'kneel' }] },
  'mise-klek-jedno': { size: [1500, 900], eye: [-2.7, 1.2, 2.2], at: [-0.1, 0.45, 0.1], fov: 30, people: [{ look: {}, state: 'lie', work: { surface: 0 }, yaw: Math.PI / 2, x: 0.45, z: 0.62, time: 1 }, { ...EMS, look: W, state: 'kneel', work: { knees: 1, leftHand: [0.12, 0.2, 0.55], rightHand: [-0.1, 0.22, 0.5] } }] },
  'mise-nositka': { size: [1700, 800], eye: [5.2, 1.4, 1.2], at: [0, 0.8, 0], fov: 32, props: [...BED, [...HANDLE.slice(0, 5), -1.2, '#30343a'], [...HANDLE.slice(0, 5), 1.25, '#30343a']], people: [{ look: W, state: 'lie', yaw: Math.PI, time: 1 }, { ...EMS, state: 'push', speed: 1.1, z: -1.65, time: 1.2 }, { ...EMS, look: W, state: 'push', work: { reverse: true }, speed: 1.1, z: 1.7, yaw: Math.PI, time: 1.2 }] },
  'mise-ostatni': { size: [1800, 800], eye: [2.2, 1.4, 5.6], at: [0, 0.75, 0], fov: 32, props: [[0.9, 1.3, 0.12, -1.7, 0.65, -0.26, '#9b8f80'], [0.05, 0.05, 0.6, -0.62, 1.1, 0.42, '#c0392b'], [0.12, 0.14, 0.75, 0.47, 0.96, 0.4, '#c9a227'], [1.1, 1.2, 0.9, 1.7, 0.62, 0.95, '#3f6b45']], people: [
    { look: W, x: -1.7, state: 'sitSupport', time: 1 }, { ...EMS, x: -0.52, state: 'hose' }, { ...EMS, x: 0.55, state: 'tool' }, { ...EMS, x: 1.7, state: 'push', work: { leftHand: [0.4, 0.95, 0.45], rightHand: [-0.4, 0.95, 0.45] }, speed: 0.8 }] },
  'sport-mic': { size: [1800, 900], eye: [0, 1.4, 6.2], at: [0, 0.95, 0], fov: 22, people: [['kick', 0.28], ['kick', 0.5], ['kick', 0.74], ['sideFoot', 0.5], ['thighTouch', 0.5], ['header', 0.55]].map(([state, phase], i) => ({ state, phase, sport: { power: 1 }, x: -2.1 + i * 0.84, yaw: 1.2 })) },
  'sport-hrac': { size: [1800, 900], eye: [0, 1.4, 6.6], at: [0, 1, 0], fov: 25, props: [[0.1, 0.9, 1.4, -2.1, 0.45, 0.15, '#7a6a58']], people: [{ state: 'vault', phase: 0.45, x: -2.44, sport: { edge: 0.9, hand: [0.34, 0.1] } }, { state: 'keeper', x: -1.1, yaw: 0.4 }, { state: 'keeperSave', phase: 0.6, sport: { side: 1, saveHeight: 1.6 }, x: -0.2 }, { state: 'skateboard', x: 1.6, yaw: 1.2 }, { state: 'skateboard', sport: { crouch: 1 }, x: 2.5, yaw: 1.2 }] },
  'sport-dav': { size: [1800, 900], eye: [0, 1.4, 6.6], at: [0, 1, 0], fov: 25, people: [], crowd: [['kick', 0.5, 1], ['dribble', 0.8, 0.7], ['defend', 0.8, 1], ['keeper', 0, 1], ['cheer', 1.4, 1], ['dejected', 0, 1]].map(([state, phase, amp], i) => ({ body: i % 2 ? 'woman' : 'man', seed: i + 1, temp: 22, state, phase, amp, x: -2.3 + i * 0.92, yaw: i < 4 ? 1 : 0.3 })) },
  'dav-rozhovor': { size: [1800, 900], eye: [0, 1.4, 6.2], at: [0, 0.9, 0], fov: 21, people: [], crowd: TALKS.map(([body, state, phase], i) => ({ body, state, phase, x: -1.8 + i * 0.9, yaw: i % 2 ? -0.5 : 0.4 })) },
  // osobní rysy lidí z davu a uvolněná ruka za chůze
  ...Object.fromEntries([['muzi', ['man', 'man-broad']], ['zeny', ['woman', 'woman-bob']], ['seniori', ['senior-man', 'senior-woman']]].map(([n, bodies]) => [`dav-tvare-${n}`, { size: [1900, 620], eye: [0, 1.6, 4.4], at: [0, n === 'muzi' ? 1.62 : 1.54, 0], fov: 12.5, people: [], crowd: Array.from({ length: 7 }, (_, i) => ({ body: bodies[i % 2], seed: 1 + (i >> 1), state: i % 3 === 1 ? 'listen' : 'stand', phase: 1, x: -1.26 + i * 0.42, yaw: [0.3, -0.25, 0, 0.45, -0.4, 0.15, -0.3][i] })) }])),
  'dav-chuze': { size: [1800, 900], eye: [0, 1.2, 6.2], at: [0, 0.85, 0], fov: 21, people: [], crowd: [0, 0.8, 1.6, 3.1, 4.7].map((phase, i) => ({ body: ['man', 'woman', 'man-broad', 'woman-bob', 'man'][i], seed: i + 2, state: 'walk', phase, x: -1.8 + i * 0.9, yaw: [0.4, 0.9, -0.5, -1.1, 0.1][i] })) },
  'ruka-chuze': { size: [1800, 700], eye: [0, 1.05, 5.2], at: [0, 0.98, 0], fov: 9.5, people: [], crowd: [[0, 0.8], [1.57, 0.8], [1.57, 3.9], [-0.7, 0.8]].map(([yaw, phase], i) => ({ body: i % 2 ? 'woman' : 'man', seed: 3, state: 'walk', phase, x: -0.95 + i * 0.6, yaw })) },
  'dav-zblizka': { size: [1900, 760], eye: [0, 1.62, 3], at: [0, 1.6, 0], fov: 8.6, people: [], crowd: [['man', 2, 0.15], ['woman-bob', 2, -0.2], ['man', 3, 0.25], ['woman-bob', 1, -0.1]].map(([body, seed, yaw], i) => ({ body, seed, yaw, state: 'listen', phase: 1, x: -0.42 + i * 0.28 })) },
  'vlasy-dlouhe': { ...HEADS, people: [['woman', 'long', 0x6b4a2c, 0], ['woman', 'long', 0xe0c890, 0.8], ['woman', 'long', 0x2e2018, 2.4], ['woman-bob', 'bob', 0x7a3a22, 0.2], ['woman-bob', 'bob', 0x4a3020, -0.9], ['woman-bob', 'bob', 0xc9a66b, 2.6]].map(([body, hair, hairColor, yaw], i) => ({ look: { ...W, body, hair, hairColor }, x: -1.25 + i * 0.5, yaw })) },
  'dav-gesta': { size: [1800, 900], eye: [0, 1.4, 6.2], at: [0, 0.9, 0], fov: 21, people: [], crowd: [0.6, 1.4, 2.4, 3.6, 4.4].map((phase, i) => ({ body: i % 2 ? 'woman' : 'man', seed: i + 1, state: 'talk', phase, x: -1.8 + i * 0.9, yaw: 0.35 })) },
  'dav-pohled': { size: [1800, 900], eye: [0.3, 1.75, 3.6], at: [0, 1.15, 0], fov: 32, people: [], crowd: [{ body: 'man', state: 'talk', phase: 1.2, x: -0.75, z: -0.1, yaw: 0.9, look: 1 }, { body: 'woman', state: 'listen', phase: 1, x: 0, z: -0.45, yaw: 0, look: 0 }, { body: 'boy', x: 0.55, z: 0.1, yaw: -0.5, look: 1 }, { body: 'senior-man', state: 'folded', phase: 1, x: 1.15, z: -0.25, yaw: -0.5, look: 0 }] },
  'dav-dvojice': { size: [1500, 900], eye: [1.6, 1.5, 4.2], at: [0, 0.85, 0], fov: 25, people: [], crowd: [{ body: 'man', state: 'talk', phase: 1.2, x: -0.45, yaw: Math.PI / 2 }, { body: 'woman', state: 'listen', phase: 1, x: 0.45, yaw: -Math.PI / 2 }] },
  'dav-zalozene': { size: [1800, 900], eye: [0, 1.4, 4.6], at: [0, 1.1, 0], fov: 22, people: [], crowd: ['man', 'woman', 'man-broad', 'senior-woman', 'boy'].map((body, i) => ({ body, seed: i + 1, state: 'folded', phase: 1, x: -1.4 + i * 0.7, yaw: i % 2 ? -0.6 : 0.3 })) },
  'dav-predklon': { size: [1800, 900], eye: [0, 1.2, 6.2], at: [0, 0.75, 0], fov: 21, people: [], crowd: [0.12, 0.2, 0.28, 0.5, 0.5].map((phase, i) => ({ body: i === 4 ? 'woman' : i % 2 ? 'woman-bob' : 'man', seed: i + 1, state: 'bend', phase, x: -1.9 + i * 0.95, yaw: i === 4 ? 0.5 : 1.3 })) },
  'dav-za-ruku': { size: [1800, 900], eye: [0, 1.3, 6.2], at: [0, 0.85, 0], fov: 21, people: [], crowd: [{ body: 'man', state: 'walk', phase: 1, x: -1.7 }, { body: 'woman', state: 'walk', phase: 1, hand: 'left' }, { body: 'woman-bob', seed: 2, x: -0.1 }, { body: 'girl', hand: 'left' }, { body: 'man-broad', state: 'walk', phase: 2.2, x: 1.6 }, { body: 'boy', state: 'walk', phase: 3, hand: 'right' }] },
  'oblicej-muz': face({}), 'oblicej-muz-zepredu': face({}, 0), 'oblicej-zena': face(W, 0.35, 1.55), 'oblicej-zena-profil': face(W, 1.4, 1.55),
  'cela-muz': full({}), 'cela-muz-zada': full({}, Math.PI + 0.4), 'cela-zena': full(W), 'cela-tricko': full({ sleeves: 'short' }), 'cela-bunda': full({ cut: 'jacket', top: 0x5a6470 }),
  'cela-sukne': full({ ...W, cut: 'skirt', bottom: 0x7a1e22 }),
  'cela-kabat': full({ body: 'senior-man', hair: 'short', cut: 'coat-winter', top: 0x4a4238, accent: 0x6a2a2a, hairColor: 0xb8b8b4 }), 'cela-kabat-zena': full({ ...W, cut: 'coat-winter', top: 0x8a6a48, accent: 0xb02a2a }),
  'cela-zima-muz': full({ cut: 'jacket-winter', top: 0x2a3a5a, accent: 0xc87a2a }), 'cela-kratasy': full({ sleeves: 'short', legs: 'bare', bottom: 0x8a7a5a, top: 0x2f6fb0 }),
  'plavky-muz': { ...full({}), people: [{ yaw: 0.35, swim: true }] }, 'plavky-zena': { ...full(W), people: [{ look: W, yaw: 0.35, swim: true }] },
  'oblicej-cepice': face({ ...W, cut: 'jacket-winter', top: 0x2a3a5a, accent: 0xc87a2a }, 0.35, 1.55), 'oblicej-stari': face({ body: 'senior-woman', hair: 'bun', hairColor: 0xb8b8b4 }, 0.35, 1.48), 'oblicej-stary-muz': face({ body: 'senior-man', hair: 'short', hairColor: 0xb8b8b4 }, 0.35, 1.6), 'oblicej-drdol': face({ body: 'senior-woman', hair: 'bun', hairColor: 0xb8b8b4 }, 2.2, 1.48), 'oblicej-bob': face({ body: 'woman-bob', hair: 'bob', hairColor: 0x7a3a22 }, 0.6, 1.58), 'oblicej-culik': face({ ...W, hair: 'ponytail', hairColor: 0xc9a66b }, 1.2, 1.55), 'oblicej-tmavy': face({ skin: 0x6e4a32, hair: 'crop', hairColor: 0x1f1610 }),
  'oblicej-vyraz': { ...face(W, 0.2, 1.55), people: [{ look: W, yaw: 0.2, face: [0, 1, 0.1, 0.4] }] },
  'kosile': { size: [1500, 900], eye: [0, 1.35, 3.4], at: [0, 1.17, 0], fov: 15, people: [{ x: -0.5, yaw: 0.25 }, { look: W, x: 0, yaw: 0.25 }, { look: { body: 'man-broad', top: 0xe8e4da }, x: 0.5, yaw: -0.5 }] },
  'kosile-dav-2': { size: [1800, 900], eye: [0, 1.4, 6.2], at: [0, 0.9, 0], fov: 21, people: [], crowd: [7, 9, 12, 15, 18].map((seed, i) => ({ body: ['man', 'woman', 'senior-man', 'man-broad', 'boy'][i], seed, temp: 17, x: -1.8 + i * 0.9, yaw: 0.3 })) },
  'kosile-dav': { size: [1800, 900], eye: [0, 1.4, 6.2], at: [0, 0.9, 0], fov: 21, people: [], crowd: [1, 2, 3, 4, 5].map((seed, i) => ({ body: i % 2 ? 'woman' : 'man', seed, temp: 21, x: -1.8 + i * 0.9, yaw: 0.3 })) },
  'ruka': { size: [800, 800], eye: [0.75, 0.95, 0.85], at: [0.24, 0.85, 0], fov: 22, people: [{ }] },
  'boty': { size: [900, 600], eye: [0.9, 0.5, 1.3], at: [0, 0.1, 0.05], fov: 24, people: [{ }] },
  'chuze': { size: [1500, 620], eye: [0, 1.0, 7], at: [0, 0.92, 0], fov: 18, people: [0, 1, 2, 3, 4].map((i) => ({ look: i % 2 ? W : {}, x: -1.9 + i * 0.95, yaw: Math.PI / 2, speed: 1.5, time: 1 + i * 0.13 })) },
  'beh': { size: [1500, 620], eye: [0, 1.0, 7], at: [0, 0.92, 0], fov: 18, people: [0, 1, 2, 3].map((i) => ({ look: i % 2 ? W : {}, x: -1.8 + i * 1.2, yaw: Math.PI / 2, speed: 5.5, time: 1 + i * 0.1 })) },
  'schody': { size: [1500, 900], stairs: true, eye: [0.2, 1.3, 8], at: [0.2, 1.25, 0], fov: 20, people: [0, 1, 2, 3].map((i) => ({ look: i % 2 ? W : {}, x: -1.75 + i * 0.95, yaw: Math.PI / 2, speed: 1.3, time: 1 + i * 0.17 })) },
  'schody-stoj': { size: [900, 700], stairs: true, eye: [-1.4, 1.9, 3.2], at: [0.05, 0.95, 0], fov: 20, people: [{ yaw: Math.PI / 2, x: 0.02, time: 2 }] },
  'stoj': { size: [1500, 760], eye: [0, 1.2, 6.4], at: [0, 0.92, 0], fov: 21, people: [0, 1, 2, 3, 4].map((i) => ({ look: i % 2 ? W : {}, x: -1.8 + i * 0.9, yaw: 0.2, time: 2 + i * 4 })) },
  'otaceni': { size: [1500, 760], eye: [0, 1.4, 6.4], at: [0, 0.85, 0], fov: 21, people: [0, 1, 2, 3].map((i) => ({ x: -1.5 + i, yaw: 0, turn: 0.4 + i * 0.4, time: 2 })) },
  'kolo-ruce': { size: [900, 800], eye: [2.2, 1.3, 2.4], at: [0, 0.6, 0.2], fov: 24, people: [{ state: 'bike', speed: 3, time: 1 }] },
  'uniformy': { size: [1700, 900], eye: [0, 1.25, 6], at: [0, 0.93, 0], fov: 21, people: [
    { wear: 'police-duty', x: -1.95 }, { wear: 'ems-duty', look: W, x: -1.17 }, { gear: 'traffic', wear: 'police-duty', x: -0.39, state: 'policeStop', time: 1 }, { wear: 'tram-summer', x: 0.39 }, { wear: 'tram-winter', look: W, x: 1.17 }, { gear: 'boxing', state: 'guard', time: 1, x: 1.95 }].map((p) => ({ yaw: 0.25, ...p })) },
  // služební oděv rolí v misích
  'sluzba': { size: [1900, 900], eye: [0, 1.3, 7], at: [0, 0.95, 0], fov: 18, people: [{ duty: 'ems' }, { duty: 'ems', look: W }, { duty: 'firefighter' }, { duty: 'firefighter-ba' }, { duty: 'firefighter-ba', look: W, yaw: 2.6 }, { duty: 'nurse', look: W }, { duty: 'nurse' }].map((p, i) => ({ yaw: 0.35, x: -2.1 + i * 0.7, ...p })) },
  'sluzba-zblizka': { size: [1900, 800], eye: [0, 1.6, 3.4], at: [0, 1.42, 0], fov: 25, people: [{ duty: 'ems' }, { duty: 'firefighter' }, { duty: 'firefighter-ba' }, { duty: 'firefighter-ba', yaw: 1.9 }].map((p, i) => ({ yaw: 0.35, x: -1.05 + i * 0.7, ...p })) },
  'sluzba-prace': { size: [1700, 850], eye: [2.4, 1.4, 5], at: [0, 0.8, 0], fov: 28, props: [[0.05, 0.05, 0.6, 0.02, 1.1, 0.42, '#c0392b']], people: [{ duty: 'ems', x: -1.1, state: 'kneel', time: 1 }, { duty: 'firefighter', x: 0.1, state: 'hose', time: 1 }, { duty: 'firefighter-ba', x: 1.2, speed: 1.5, time: 1.2 }] },
  'uniformy-zblizka': { size: [1500, 800], eye: [0, 1.6, 2.6], at: [0, 1.42, 0], fov: 26, people: [{ wear: 'police-duty', x: -0.75 }, { wear: 'ems-duty', look: W, x: 0 }, { gear: 'traffic', wear: 'police-duty', x: 0.75 }].map((p) => ({ yaw: 0.25, ...p })) },
  'uniformy-noc': { size: [1500, 900], night: true, eye: [0, 1.3, 5], at: [0, 0.95, 0], fov: 22, people: [{ wear: 'police-duty', look: W, x: -1 }, { wear: 'ems-duty', x: 0 }, { gear: 'traffic', wear: 'police-duty', look: W, x: 1, state: 'policeCaution', time: 1 }].map((p) => ({ yaw: 0.25, ...p })) },
  'vystroj-zblizka': { size: [1500, 800], eye: [0, 1.6, 2.6], at: [0, 1.4, 0], fov: 26, people: [{ gear: 'hero', x: -0.75 }, { gear: 'boxing', state: 'guard', time: 1, x: 0 }, { gear: 'traffic', wear: 'police-duty', look: W, x: 0.75, yaw: 2.6 }].map((p) => ({ yaw: 0.3, ...p })) },
  ...Object.fromEntries(['light', 'dark', 'coat'].flatMap((uniform) => [
    [`straz-${uniform}`, { size: [1800, 1000], eye: [0, 1.15, 5], at: [0, 1.02, 0], fov: 25, people: [], guards: [{ uniform, x: -1.2, yaw: 0.2 }, { uniform, x: -0.4, yaw: 3.0 }, { uniform, x: 0.45, yaw: -0.9, march: 0.05 }, { uniform, x: 1.25, yaw: 0.6, march: 0.3 }] }],
    [`straz-${uniform}-zblizka`, { size: [1500, 900], eye: [0, 1.55, 2.6], at: [0, 1.38, 0], fov: 25, people: [], guards: [{ uniform, x: -0.42, yaw: 0.3 }, { uniform, x: 0.42, yaw: -0.5, march: 0.1 }] }],
  ])),
  'straz-krk': { size: [1800, 700], eye: [0, 1.6, 6], at: [0, 1.5, 0], fov: 9, people: [], guards: ['light', 'dark', 'coat'].flatMap((uniform, i) => [{ uniform, x: -1 + i * 0.8, yaw: 0 }, { uniform, x: -0.6 + i * 0.8, yaw: i === 1 ? -0.7 : 0.7 }]) },
  'straz-krk-detail': { size: [1800, 900], eye: [0, 1.62, 6], at: [0, 1.5, 0], fov: 4.6, people: [], guards: ['light', 'dark', 'coat'].map((uniform, i) => ({ uniform, x: -0.32 + i * 0.32, yaw: 0.35 })) },
  'vystroj': { size: [1500, 900], eye: [0, 1.3, 5], at: [0, 0.95, 0], fov: 22, people: [{ gear: 'hero', x: -1 }, { gear: 'boxing', state: 'guard', time: 1, x: 0 }, { state: 'kayak', x: 1, time: 1 }].map((p) => ({ yaw: 0.3, ...p })) },
  'sukne-pohyb': { size: [1600, 900], eye: [0, 1.1, 6.2], at: [0, 0.8, 0], fov: 21, people: [{ x: -1.5, yaw: 0.6, state: 'sit', time: 1 }, { x: -0.5, yaw: 1.4, state: 'sit', time: 1 }, { x: 0.5, yaw: 0.6, speed: 1.4, time: 1.2 }, { x: 1.4, yaw: 1.4, speed: 1.4, time: 1.3 }].map((p) => ({ look: { ...W, cut: 'skirt', bottom: 0x7a1e22 }, ...p })) },
  ...Object.fromEntries([['rovne', 0], ['vlevo', 0.7], ['vpravo', -2]].flatMap(([n, turn]) => [
    [`volant-oci-${n}`, { size: [1100, 700], eye: [0, 0.68, 0.08], at: [0, 0.36, 1], fov: 68, wheel: { rim: { radius: 0.164, tilt: 0.38, turn }, at: [0.37, 0.48], own: true }, people: [{ state: 'sit', time: 1 }] }],
    [`volant-bok-${n}`, { size: [1100, 800], eye: [1.5, 0.9, 1.1], at: [0, 0.4, 0.25], fov: 34, wheel: { rim: { radius: 0.164, tilt: 0.38, turn }, at: [0.37, 0.48] }, people: [{ state: 'sit', time: 1 }] }],
  ])),
  ...Object.fromEntries([['oci', [0.02, 0.6, 0.12]], ['zepredu', [0.35, 0.55, 0.95]], ['bok', [0.62, 0.42, 0.45]]].map(([n, eye]) => [`volant-ruka-${n}`, { size: [900, 800], eye, at: [0.17, 0.38, 0.47], fov: 24, wheel: { rim: { radius: 0.164, tilt: 0.38, turn: 0 }, at: [0.37, 0.48] }, people: [{ state: 'sit', time: 1 }] }])),
  ...Object.fromEntries(['casual', 'jacket', 'coat-winter'].map((cut) => [`volant-${cut}`, { size: [1100, 700], eye: [0, 0.68, 0.08], at: [0, 0.2, 0.7], fov: 68, wheel: { rim: { radius: 0.164, tilt: 0.38, turn: 0.4 }, at: [0.37, 0.48], own: true }, people: [{ look: { cut, top: cut === 'casual' ? 0x9fb6cc : 0x4a4f58 }, state: 'sit', time: 1 }] }])),
  // prudké otočení volantu: levá a pravá ruka uprostřed přehmatu
  ...Object.fromEntries([['prehmat-1', 0.15], ['prehmat-2', 0.45]].map(([n, time]) => [`volant-${n}`, { size: [1100, 700], eye: [0, 0.68, 0.08], at: [0, 0.36, 1], fov: 68, wheel: { rim: { radius: 0.164, tilt: 0.38, turn: 1.9 }, at: [0.37, 0.48], own: true }, people: [{ state: 'sit', time }] }])),
  // pult řidiče tramvaje: madlo páky v krajních polohách a deska v 0,17 m nad sedákem
  ...Object.fromEntries([['brzda', -0.42], ['jizda', 0.42]].flatMap(([n, tilt]) => [['oci', [0, 0.75, 0.08], [0.05, 0.1, 0.6], 68, true], ['bok', [1.5, 0.7, 0.9], [0.1, 0.25, 0.35], 30, false]].map(([v, eye, at, fov, own]) => [`paka-${n}-${v}`, { size: [1100, 700], eye, at, fov, desk: { tilt, own },
    props: [[1.4, 0.1, 0.42, 0, 0.12, 0.65, '#24262a'], [0.105, 0.032, 0.036, 0.36, 0.16 + Math.cos(tilt) * 0.143, 0.47 + Math.sin(tilt) * 0.143, '#3a3d42']], people: [{ state: 'sit', time: 1 }] }]))),
  // lidé na lavičce (sedák 0,5 m, zakloněné opěradlo) s věcí v ruce, z odstupu i zblízka
  ...Object.fromEntries([['lavicka', [0, 1.35, 4.6], 32], ['lavicka-bok', [3.4, 1.5, 2.6], 30], ['lavicka-zada', [-2.6, 1.7, -2.9], 34]].map(([n, eye, fov]) => [n, { size: [1700, 850], eye, at: [0, 0.72, 0], fov, props: BENCH(3.8), people: [],
    crowd: [['woman', 'book', 'crossed'], ['man', 'snack', 'back'], ['senior-man', 'book'], ['woman-bob', 'thighs', 'crossedLeft'], ['man-broad', 'phone', 'back'], ['boy', 'snack']].map(([body, habit, sit], i) => ({ body, habit, sit, seat: 0.5, seed: 2, state: 'sit', x: -1.55 + i * 0.62, z: -0.02 })) }])),
  ...Object.fromEntries([['kniha', 'book'], ['jidlo', 'snack'], ['telefon', 'phone'], ['klin', 'lap'], ['taska', 'bag']].map(([n, habit]) => [`lavicka-${n}`, { size: [1500, 900], eye: [1.1, 1.35, 2.3], at: [0, 0.72, 0.1], fov: 36, props: BENCH(2.2), people: [],
    crowd: [['woman', 'crossed'], ['man', 'back'], ['man-broad', 'crossedLeft']].map(([body, sit], i) => ({ body, habit, sit, seat: 0.5, seed: 3, state: 'sit', x: -0.66 + i * 0.66, z: -0.02 })) }])),
  // kousnutí na půl cesty a u úst: paže nesmí procházet trupem
  ...Object.fromEntries([['pul', 0.5, [-1.3, 1.45, 2.6]], ['usta', 1, [-1.3, 1.45, 2.6]], ['usta-bok', 1, [-2.9, 1.4, 0.9]]].map(([n, bite, eye]) => [`kousnuti-${n}`, { size: [1500, 900], eye, at: [0, 0.8, 0.1], fov: 38, props: BENCH(2.9), people: [],
    crowd: [['woman'], ['man', 'back'], ['man-broad', 'back'], ['boy']].map(([body, sit], i) => ({ body, habit: 'snack', bite, sit, seat: 0.5, seed: 3, state: 'sit', x: -0.98 + i * 0.65, z: -0.02 })) }])),
  'volant-oci-dolu': { size: [1100, 700], eye: [0, 0.68, 0.08], at: [0, 0, 0.5], fov: 68, wheel: { rim: { radius: 0.164, tilt: 0.38, turn: 0 }, at: [0.37, 0.48], own: true }, people: [{ look: W, state: 'sit', time: 1 }] },
  ...Object.fromEntries([['zada', [0.9, 1.5, -3.4]], ['bok', [3.5, 1.4, 0.2]]].map(([n, eye]) => [`okap-${n}`, { size: [900, 1000], eye, at: [0, 0.95, 0.1], fov: 34, props: [[0.1, 2.6, 0.1, 0, 1.3, 0.36, '#6d7478']], people: [{ state: 'climb', time: 1, climb: { leftHand: [1.65, 0.32], rightHand: [1.35, 0.32], leftFoot: [0.3, 0.28], rightFoot: [0.6, 0.28], width: 0 } }] }])),
  // límec roláku: samotný, pod bundou, se šálou a při otočené a skloněné hlavě
  ...Object.fromEntries([['rolak', 0.3], ['rolak-zada', 2.7]].map(([n, yaw]) => [n, { size: [1900, 760], eye: [0, 1.56, 3], at: [0, 1.46, 0], fov: 15, people: [
    { look: { top: 0x3b4a5c }, collar: 0x3b4a5c }, { look: { ...W, top: 0x7a3a3a }, collar: 0x7a3a3a }, { look: { body: 'man-broad', cut: 'jacket', top: 0x4a4f45 }, collar: 0xcfc4b0 }, { look: { ...W, body: 'woman-bob', hair: 'bob', cut: 'coat', top: 0x8a6a48 }, collar: 0x2b2d33 },
    { look: { cut: 'jacket-winter', top: 0x2a3a5a, accent: 0x8a7440 }, collar: 0xe2dccf }, { look: { ...W, cut: 'coat', top: 0x43464e, hair: 'bun' }, collar: 0x9a4a3a }].map((p, i) => ({ yaw, x: -0.95 + i * 0.38, ...p })) }])),
  'rolak-hlava': { size: [1900, 760], eye: [0, 1.56, 3], at: [0, 1.46, 0], fov: 15, people: [[0, 1], [0, -1], [0.45, 0], [-0.35, 0.3], [0.35, -0.7], [0, 0.6]].map((head, i) => ({ head, look: i % 2 ? { ...W, top: 0x7a3a3a } : { cut: i === 4 ? 'jacket' : 'casual', top: 0x3b4a5c }, collar: i % 2 ? 0x7a3a3a : 0xb4a58c, x: -0.95 + i * 0.38, yaw: 0.2 })) },
  'rolak-tela': { size: [1900, 760], eye: [0, 1.5, 4], at: [0, 1.3, 0], fov: 18, people: ['man', 'man-broad', 'woman', 'woman-bob', 'senior-man', 'senior-woman'].map((body, i) => ({ look: { body, top: 0x5d6f7f }, collar: 0x5d6f7f, x: -1.1 + i * 0.44, yaw: 0.25 })) },
  'sed': { size: [900, 800], eye: [2.2, 1.0, 3.0], at: [0, 0.55, 0], fov: 26, people: [{ state: 'sit', time: 1 }] },
  // vlasy zblízka: pod čepicí, krátké střihy ze všech stran a barvy blízké kůži
  'vlasy-cepice': { ...HEADS, people: [['man', 'crop', 0xe0c890, 0xeac0a0], ['man', 'short', 0xc9a66b, 0xd9a47c], ['woman', 'long', 0xe0c890, 0xf3d2b8], ['woman-bob', 'bob', 0x8a6a42, 0xeac0a0], ['woman', 'ponytail', 0x7a3a22, 0xf3d2b8], ['senior-woman', 'bun', 0xc8c2b8, 0xeac0a0]].map(([body, hair, hairColor, skin], i) => ({ look: { body, hair, hairColor, skin, cut: 'jacket-winter', top: 0x2a3a5a, accent: 0x7a1f22 }, x: -1.25 + i * 0.5, yaw: i % 2 ? -0.9 : 0.9 })) },
  'vlasy-cepice-zezadu': { ...HEADS, people: [['man', 'crop', 0xe0c890, 0xeac0a0], ['man', 'short', 0xe0c890, 0xeac0a0], ['man', 'short', 0x3a2a1c, 0xd9a47c], ['woman-bob', 'bob', 0x8a6a42, 0xeac0a0], ['woman', 'ponytail', 0xe0c890, 0xf3d2b8], ['senior', 'short', 0xc8c2b8, 0xeac0a0]].map(([body, hair, hairColor, skin], i) => ({ look: { body, hair, hairColor, skin, cut: 'jacket-winter', top: 0x2a3a5a, accent: 0xb8b09a }, x: -1.25 + i * 0.5, yaw: i % 2 ? 2.5 : -2.5 })) },
  // obličeje zblízka: v čepici a bez ní, světlá i tmavší pleť, ve dne a v noci
  ...Object.fromEntries([['tvare-den', false], ['tvare-noc', true]].map(([name, night]) => [name, { size: [1800, 760], night, eye: [0, 1.56, 3], at: [0, 1.53, 0], fov: 14.5, people: [
    { ...W, hair: 'ponytail', cut: 'jacket-winter', top: 0x1e3a2a, accent: 0x2f6fb0 }, { ...W, hair: 'long', hairColor: 0xe0c890, skin: 0xeac0a0, cut: 'jacket-winter', top: 0x5a1e26, accent: 0xb8b09a }, { ...W, skin: 0xf3d2b8 },
    { cut: 'jacket-winter', top: 0x2a3a5a, accent: 0x3a3a3e, skin: 0xf3d2b8, hairColor: 0x8a6a42 }, { ...W, body: 'woman-bob', hair: 'bob', skin: 0xc08a62, hairColor: 0x2e2018 }].map((look, i) => ({ look, x: -0.84 + i * 0.42, yaw: [0.35, -0.3, 0.1, -0.35, 0.3][i] })) }])),
  'vlasy-kratke': { ...HEADS, people: [['crop', 0.2], ['crop', 1.5], ['crop', 2.7], ['short', 0.2], ['short', 1.5], ['short', 2.7]].map(([hair, yaw], i) => ({ look: { hair, hairColor: 0x8a6a42, skin: 0xeac0a0 }, x: -1.25 + i * 0.5, yaw })) },
  'vlasy-barvy': { ...HEADS, people: [[0xc9a66b, 0xd9a47c], [0xe0c890, 0xf3d2b8], [0xc9a66b, 0xc08a62], [0x8a6a42, 0x9a6845], [0x6b4a2c, 0x6e4a32], [0x7a3a22, 0x6e4a32]].map(([hairColor, skin], i) => ({ look: { hair: i % 2 ? 'short' : 'crop', hairColor, skin }, x: -1.25 + i * 0.5, yaw: 0.5 })) },
  'skupina': { size: [1500, 760], eye: [0, 1.55, 6.2], at: [0, 0.95, 0], fov: 30, people: LOOKS.map((look, i) => ({ look, x: -2 + i * 0.8, z: i % 2 ? -0.3 : 0.2, yaw: (i - 2.5) * -0.15 })) },
  'skupina-noc': { size: [1500, 760], night: true, eye: [0, 1.55, 6.2], at: [0, 0.95, 0], fov: 30, people: LOOKS.map((look, i) => ({ look, x: -2 + i * 0.8, z: i % 2 ? -0.3 : 0.2, yaw: (i - 2.5) * -0.15 })) },
};
// stejných 24 lidí v lednu, dubnu, červenci, říjnu a dešti (po osmi) a příležitosti: kancelář, turisté, park, divadlo, běh
const MONTHS = { leden: { temp: 0, month: 1 }, duben: { temp: 13, month: 4 }, cervenec: { temp: 27, month: 7 }, rijen: { temp: 10, month: 10 }, prosinec: { temp: -1, month: 12, snowCover: 1 }, dest: { temp: 11, month: 10, rain: 0.7 }, vuz: { temp: 0, month: 12, sheltered: true }, mraz: { temp: -12, month: 1 } };
const WHY = ['everyday', 'everyday', 'office', 'everyday', 'tourist', 'everyday', 'park', 'everyday'];
const line = (weather, first, occasion) => ({ size: [1920, 900], eye: [0, 1.25, 9.5], at: [0, 0.9, 0], fov: 12.4, people: [],
  lineup: Array.from({ length: 8 }, (_, i) => ({ seed: 41_000 + (first + i) * 7919, weather, occasion: occasion ?? WHY[i], x: -1.79 + i * 0.51, yaw: [0.25, -0.2, 0.4, -0.35, 0.1, -0.1, 0.3, -0.3][i], phase: i })) });
for (const [name, weather] of Object.entries(MONTHS)) for (let k = 0; k < 3; k++) SHOTS[`lide-${name}-${k + 1}`] = line(weather, k * 8);
// ruce v silném mrazu: stejní lidé zepředu a z boku, ať jsou rukavice vidět
SHOTS['ruce-mraz'] = { ...line(MONTHS.mraz, 0), size: [1920, 700], eye: [0, 1.05, 7.2], at: [0, 0.85, 0], fov: 11 };
SHOTS['ruce-mraz-bok'] = { ...SHOTS['ruce-mraz'], lineup: SHOTS['ruce-mraz'].lineup.map((p) => ({ ...p, yaw: p.yaw + 1.2 })) };
for (const [name, why] of [['kancelar', 'office'], ['turiste', 'tourist'], ['divadlo', 'evening'], ['beh', 'run']]) for (const m of ['duben', 'cervenec']) SHOTS[`lide-${name}-${m}`] = line(MONTHS[m], 60, why);
// roláky pod bundou a kabátem, poslední tři se šálou nebo bez
SHOTS['lide-rolak'] = { ...line(MONTHS.leden, 0), eye: [0, 1.5, 9.5], at: [0, 1.35, 0], fov: 9 };
SHOTS['lide-rolak'].lineup = [1086_308, 1149_660, 1529_772, 1862_370, 1949_479, 2044_507, 2068_264, 2084_102].map((seed, i) => ({ ...SHOTS['lide-rolak'].lineup[i], seed, occasion: undefined }));
// detaily: nohy v létě a v dešti, hlavy bez čepic, zapnuté svršky
for (const [name, first] of [['cervenec', 0], ['cervenec', 8], ['cervenec', 16], ['dest', 0], ['dest', 8]]) SHOTS[`nohy-${name}-${first}`] = { ...line(MONTHS[name], first), size: [1920, 620], eye: [0, 0.9, 9.5], at: [0, 0.3, 0], fov: 8 };
for (const first of [0, 8, 16, 24, 32]) SHOTS[`hlavy-${first}`] = { ...line(MONTHS.duben, first), size: [1920, 620], eye: [0, 1.55, 9.5], at: [0, 1.55, 0], fov: 8 };
// okraj řídnoucích vlasů zblízka
SHOTS['kouty-zblizka'] = { ...line({ temp: 14, month: 10 }, 0), size: [1800, 700], eye: [0, 1.75, 9.5], at: [0, 1.7, 0], fov: 4.2, lineup: [13, 52, 13, 52, 56].map((seed, i) => ({ seed, weather: { temp: 14, month: 10 }, x: -0.8 + i * 0.4, yaw: [0.3, -0.5, 1.4, 2.4, -0.9][i], phase: 0 })) };
// tvary zimních čepic a kapucí po dvou, řídnoucí vlasy a pletené rukávy; `-bok` zprofilu
const CLOSE = { size: [1920, 620], eye: [0, 1.55, 9.5], at: [0, 1.55, 0], fov: 8 }, DEC = { temp: 1, month: 12 };
// sukně a kabáty vsedě a vleže: látka leží na stehnech, nevisí pod sedák ani lehátko
for (const [name, state, seats] of [['sukne-leh', 'lie', [[4, 25], [18, 25], [38, 25], [55, 25], [18, 6]]], ['sukne-sed', 'sit', [[4, 25], [18, 25], [38, 25], [55, 25], [18, 6], [36, 6]]]]) {
  const x = (i) => (i - (seats.length - 1) / 2) * 0.85, lie = state === 'lie';
  SHOTS[name] = { size: [1800, 800], eye: [3.2, 1.7, 4.4], at: [0, 0.5, 0.2], fov: 32, people: [], props: seats.map((_, i) => lie ? [0.62, 0.05, 1.5, x(i), 0.425, 0.5, '#c9a23a'] : [0.5, 0.05, 0.45, x(i), 0.425, -0.05, '#7a6a58']),
    lineup: seats.map(([seed, temp], i) => ({ seed, weather: { temp, month: temp > 20 ? 7 : 11 }, x: x(i), state, seat: 0.45, amp: 0 })) };
}
for (const [name, weather, seeds, view] of [['pokryvky-1', DEC, [67, 8, 55, 72, 6, 167, 134, 56], CLOSE], ['pokryvky-2', DEC, [20, 104, 66, 29, 51, 112, 4, 15], CLOSE],
  ['kouty', { temp: 14, month: 10 }, [13, 25, 39, 46, 49, 52, 53, 56], CLOSE], ['svetry', { temp: 14, month: 10 }, [2, 9, 11, 12, 13, 20, 21, 22], { ...CLOSE, size: [1920, 900], eye: [0, 1.25, 9.5], at: [0, 1.2, 0], fov: 9 }]])
  for (const side of [0, 1]) SHOTS[`${name}${side ? '-bok' : ''}`] = { ...line(weather, 0), ...view, lineup: line(weather, 0).lineup.map((p, i) => ({ ...p, seed: seeds[i], occasion: undefined, yaw: p.yaw + side * 1.35 })) };
for (const first of [0, 8]) SHOTS[`svrsky-${first}`] = { ...line(MONTHS.leden, first), size: [1920, 700], eye: [0, 1.4, 9.5], at: [0, 1.2, 0], fov: 9 };
// šála přes bundu, kabát a rolák, zapnuté i rozepnuté: límec jí nesmí prorážet a kolem zipu nesmí nic prosvítat
const WRAPPED = [21, 79, 89, 94, 54, 103, 197, 82], FROST = { temp: -1, month: 1 };
for (const [name, turn] of [['saly', 0], ['saly-bok', 1.35], ['saly-zezadu', Math.PI]]) SHOTS[name] = { ...line(FROST, 0), size: [1920, 860], eye: [0, 1.4, 9.5], at: [0, 1.22, 0], fov: 9, lineup: WRAPPED.map((seed, i) => ({ ...line(FROST, 0).lineup[i], seed, occasion: undefined, yaw: [0.25, -0.2, 0.3, -0.25][i % 4] + turn })) };
SHOTS['saly-zblizka'] = { ...SHOTS.saly, size: [1920, 900], eye: [0.5, 1.65, 3.2], at: [0, 1.4, 0], fov: 21, lineup: [89, 54, 79, 197].map((seed, i) => ({ seed, weather: FROST, x: -0.9 + i * 0.6, yaw: [0.5, -0.4, 0.9, 0][i], phase: 0 })) };
// zvednutá paže: podpaží bundy
SHOTS['saly-paze'] = { ...SHOTS['saly-zblizka'], lineup: SHOTS['saly-zblizka'].lineup.map((p, i) => ({ ...p, state: i % 2 ? 'point' : 'wave', yaw: [-0.6, 0.5, -0.9, 0.7][i], phase: 0.5 })) };
// bunda, kabát a kalhoty vsedě
SHOTS['bundy-sed'] = { ...SHOTS['sukne-sed'], lineup: SHOTS['sukne-sed'].lineup.map((p, i) => ({ ...p, seed: [21, 79, 54, 82, 40, 103][i], weather: FROST })) };
// věci v ruce: taška s dárky v adventu (i s deštníkem v druhé ruce), pomlázka na Velikonoční pondělí
SHOTS['vanocni-tasky'] = { size: [1920, 900], eye: [0, 1.3, 7], at: [0, 0.9, 0], fov: 17, people: [], walkers: [2, 5, 8, 11, 14, 17, 20].map((seed, i) => ({ seed, weather: DEC, carried: 'gift', x: -1.8 + i * 0.6, yaw: [0.4, -0.3, 1.3, 0.1, -1.2, 0.3, -0.4][i], state: i % 3 === 2 ? 'stand' : 'walk', umbrella: i === 3 })) };
SHOTS.pomlazky = { ...SHOTS['vanocni-tasky'], walkers: SHOTS['vanocni-tasky'].walkers.map((w, i) => ({ ...w, weather: { temp: 12, month: 4 }, carried: 'willow', seed: 40 + i, umbrella: false })) };
SHOTS['lide-prace-brezen'] = line({ temp: 9, month: 3 }, 0, 'work');
SHOTS['lide-prace-cervenec'] = line(MONTHS.cervenec, 0, 'work');
// masky: semínka vybraná podle těla, které masku nese
const MASKS = [[3, 'mikulas'], [4, 'angel'], [8, 'devil'], [12, 'witch'], [7, 'witch'], [11, 'witch'], [22, 'school'], [23, 'school']];
for (const back of [0, 1]) SHOTS[`lide-masky${back ? '-zezadu' : ''}`] = { ...line({ temp: 6, month: 4 }, 0), at: [0, 1, 0], lineup: MASKS.map(([seed, occasion], i) => ({ seed, weather: { temp: 6, month: 4 }, occasion, x: -1.79 + i * 0.51, yaw: [0.25, -0.2, 0.3, -0.25, 0.1, -0.1, 0.3, -0.3][i] + back * Math.PI, phase: i })) };
SHOTS['lide-masky-zblizka'] = { ...SHOTS['lide-masky'], eye: [0, 1.6, 6], at: [0, 1.62, 0], fov: 9, lineup: SHOTS['lide-masky'].lineup.slice(0, 5).map((p, i) => ({ ...p, x: -0.9 + i * 0.45 })) };
SHOTS['lide-zezadu'] = { ...line(MONTHS.rijen, 24, 'tourist') };
SHOTS['lide-zezadu'].lineup = SHOTS['lide-zezadu'].lineup.map((p) => ({ ...p, yaw: p.yaw + Math.PI }));
// u vody: plavky jen dospělí, děti v tričku a kraťasech
const HOT = { temp: 30, month: 7 };
SHOTS['lide-plavky'] = { ...line(HOT, 208, 'bathe'), eye: [0, 1.2, 6], at: [0, 1.0, 0], fov: 19 };
for (const k of [0, 1]) SHOTS[`lide-plaz-${k + 1}`] = line(HOT, 200 + k * 8, 'beach');
const LOUNGER = (x) => [[0.62, 0.05, 1.25, x, 0.31, 0.36, '#e9c23c']], REST = [[0, 0.34], [0, 0.34], [1, 0.05], [1, 0.05], [-0.85, 0.05], [-0.85, 0.05]];
SHOTS['lide-lezi'] = { size: [1900, 900], eye: [3.4, 2.1, 5.4], at: [0, 0.35, 0.1], fov: 34, people: [], props: [...LOUNGER(-2.5), ...LOUNGER(-1.5)], lineup: REST.map(([amp, seat], i) => ({ seed: 201 + i, weather: HOT, occasion: 'bathe', state: 'lie', amp, seat, x: -2.5 + i })) };
SHOTS['lide-plave'] = { size: [1900, 700], eye: [4.5, 1.6, 4.5], at: [0, 0.8, 0], fov: 32, people: [], lineup: [0.2, 1.6, 3.1, 4.7].map((phase, i) => ({ seed: 201 + i, weather: HOT, occasion: 'bathe', state: 'swim', phase, x: -1.8 + i * 1.2 })) };
SHOTS['hrac-lehatko'] = { size: [1300, 800], eye: [2.6, 1.6, 2.6], at: [0, 0.3, 0], fov: 30, props: [[0.62, 0.05, 1.25, 0, -0.03, 0.36, '#e9c23c']], people: [{ state: 'lounge', time: 1, swim: true }] };
SHOTS['lide-zblizka'] = { ...line(MONTHS.rijen, 0), eye: [0, 1.5, 4], at: [0, 1.35, 0], fov: 20 };
// vousy zblízka ze tří stran a ramena sedících zezadu (kůže nesmí prosvítat látkou)
const BEARDS = [['man', 1], ['man', 8], ['man', 14], ['man', 18], ['man-broad', 22], ['senior-man', 10], ['man', 12]];
for (const [name, turn] of [['zepredu', 0.25], ['bok', 1.3], ['zezadu', 2.2]]) SHOTS[`vousy-${name}`] = { size: [1900, 560], eye: [0, 1.62, 3], at: [0, 1.6, 0], fov: 9.4, people: [], crowd: BEARDS.map(([body, seed], i) => ({ body, seed, yaw: turn, state: 'stand', x: -0.84 + i * 0.28 })) };
SHOTS['vousy-detail'] = { size: [1200, 900], eye: [0, 1.6, 1.1], at: [0, 1.58, 0], fov: 17, people: [], crowd: [{ body: 'man', seed: 14, yaw: 0.7, state: 'stand' }] };
SHOTS['vousy-chloupky'] = { ...SHOTS['vousy-detail'], crowd: [{ body: 'man', seed: 10, yaw: 0.9, state: 'stand' }] };
SHOTS['bryle-bok'] = { ...SHOTS['vousy-detail'], crowd: [{ body: 'man', seed: 10, yaw: 1.5, state: 'stand' }] };
for (const [name, look] of [['klobouk', { ...LOOKS[4], cut: 'jacket-winter' }], ['cepice', { cut: 'coat-winter', hairColor: 0x6b4a2c }], ['cepice-zena', { ...W, hair: 'short', cut: 'coat-winter' }]]) SHOTS[`${name}-zezadu`] = face(look, 2.6);
// spánek a ucho pod kloboukem: krátké šedivé vlasy přecházejí do kůže postupně
for (const [name, yaw] of [['levy', -1.7], ['pravy', 1.7]]) SHOTS[`klobouk-${name}`] = face({ ...LOOKS[4], cut: 'jacket-winter', hairColor: 0xc8c2b8 }, yaw);
// dlouhé vlasy běžné postavy zepředu a z boku (--mode=dnes)
SHOTS['dlouhe-vlasy'] = { size: [1200, 800], eye: [0, 1.6, 3], at: [0, 1.35, 0], fov: 26, people: [], crowd: [0, 0.8, 2.4].map((yaw, i) => ({ body: 'woman', seed: 3, temp: 2, state: 'stand', x: -0.7 + i * 0.7, z: 0, yaw })) };
// klín zblízka: šos kabátu leží na stehnech
SHOTS['kabat-klin'] = { ...SHOTS['kousnuti-usta'], size: [1400, 900], eye: [-0.75, 1.5, 1.75], at: [0, 0.6, 0.2], fov: 30 };
SHOTS['kabat-zada'] = { ...SHOTS['kousnuti-usta'], size: [1400, 900], eye: [0.9, 1.05, -2.6], at: [0, 0.55, 0], fov: 32 };
SHOTS['kabat-sedak'] = { ...SHOTS['kousnuti-usta'], size: [1400, 900], eye: [-2.2, 0.62, 1.5], at: [0, 0.52, 0], fov: 34 };
// šedivé a světlé vlasy zezadu a z boku: zátylek a místo za uchem mají barvu kůže
for (const [name, yaw] of [['zezadu', 2.6], ['bok', 1.9]]) SHOTS[`zatylek-${name}`] = { ...HEADS, people: [['senior-man', 'short', 0xc8c2b8, 0xeac0a0, 'coat'], ['senior-man', 'crop', 0xd8d6d0, 0xd9a47c, 'coat'], ['man', 'crop', 0xe0c890, 0xf3d2b8, 'casual'], ['man', 'short', 0x9a9a9a, 0xc08a62, 'casual'], ['senior-woman', 'bun', 0xc8c2b8, 0xeac0a0, 'casual'], ['man', 'crop', 0x3a2a1c, 0xd9a47c, 'casual']].map(([body, hair, hairColor, skin, cut], i) => ({ look: { body, hair, hairColor, skin, cut }, x: -1.25 + i * 0.5, yaw })) };
SHOTS['kabat-klin-vlevo'] = { ...SHOTS['kabat-klin'], eye: [1.5, 1.35, 1.6] };
for (const [name, weather] of [['rijen', MONTHS.rijen], ['duben', MONTHS.duben], ['leden', MONTHS.leden]]) for (const [side, yaw] of [['zezadu', 2.6], ['bok', -1.2]]) SHOTS[`ramena-${name}-${side}`] = { ...line(weather, 40), size: [1920, 620], eye: [0, 1.5, 6], at: [0, 0.98, 0], fov: 9, lineup: line(weather, 40).lineup.map((p) => ({ ...p, yaw, state: 'sit', seat: 0.46 })) };
// kamera hry (blízká rovina 0,3 m): chodec prochází kolem ní ve třech krocích, soused sedí na vedlejším sedadle
const GAME = { size: [1600, 900], fov: 62, near: 0.3, people: [] };
for (const [i, z] of [0.45, 0.83, 1.2].entries()) SHOTS[`u-kamery-${i + 1}`] = { ...GAME, eye: [0, 1.62, 1.5], at: [0, 1.4, 0], crowd: [{ body: 'man', seed: 2, temp: 2, state: 'walk', phase: 1 + i * 1.2, x: 0.2, z }, { body: 'woman', seed: 3, temp: 2, state: 'walk', phase: 2, x: -0.8, z: -1.2 }] };
SHOTS['u-kamery-sedadlo'] = { ...GAME, eye: [0, 1.2, 0], at: [-0.31, 1.05, 1], props: [[0.45, 0.08, 0.43, 0.46, 0.46, 0, '#40617f'], [0.45, 0.6, 0.07, 0.46, 0.8, -0.26, '#40617f'], [2.4, 0.9, 0.05, 0, 0.45, 1.1, '#8a8f94']], crowd: [{ body: 'man', seed: 2, temp: 2, state: 'sit', aboard: true, seat: 0.5, x: 0.46, z: 0, habit: 'thighs' }] };
SHOTS['u-kamery-sedadlo-k-nemu'] = { ...SHOTS['u-kamery-sedadlo'], at: [0.31, 1.05, 1] };
SHOTS['u-kamery-sedadlo-45'] = { ...SHOTS['u-kamery-sedadlo'], near: 0.1, at: [0.75, 1.05, 0.75] };
// pihy a hustota obočí na čtyřech tvářích: neutrální stav, střed a krajní hodnoty
for (const [name, traits] of [['bez', {}], ['pul', { freckles: 0.5, glasses: null }], ['plne', { freckles: 1, glasses: null }], ['ridke', { browDensity: -1, glasses: null }], ['stredni', { browDensity: 0, glasses: null }], ['huste', { browDensity: 1, glasses: null }], ...['round', 'square', 'wire', 'sun'].map((glasses) => [`bryle-${glasses}`, { glasses }]), ['bryle-nos', { glasses: 'square', nose: 1, noseWidth: 1, noseLength: 1, cheeks: 1 }], ['kouty', { recede: 0.36, crown: 0 }], ['ples', { recede: 0.85, crown: 0.9, volume: 0.6 }]]) SHOTS[`rysy-${name}`] = { size: [1800, 620], eye: [0, 1.6, 2.4], at: [0, 1.6, 0], fov: 14, people: [], traits,
  crowd: [['woman', 2], ['man', 3], ['woman-bob', 4], ['man-broad', 2]].map(([body, seed], i) => ({ body, seed, temp: 20, state: 'stand', x: -0.62 + i * 0.41, z: 0, yaw: 0.15 })) };
// hlava zblízka: ucho, okraj vlasů na spánku, kouty, pleš, drdol a proužky ve švu ramene
for (const [name, look, yaw, traits] of [
  ['kouty-zepredu', { hair: 'short' }, 0, { recede: 0.36, volume: 0.6 }], ['kouty-profil', { hair: 'short' }, 1.57, { recede: 0.36, volume: 0.6 }], ['kouty-shora', { hair: 'short' }, 0.7, { recede: 0.36, volume: 1 }],
  ['ples-jezek', { body: 'senior-man', hair: 'crop' }, 1.57, { recede: 0.85, crown: 0.9 }], ['ples-kratke', { body: 'senior-man', hair: 'short', hairColor: 0xb8b8b4 }, 0.8, { recede: 0.6, crown: 0.85, volume: 0.6 }],
  ['ucho-kratke', { hair: 'short' }, 1.45], ['ucho-jezek', { hair: 'crop', hairColor: 0x2a1c14 }, 1.45], ['ucho-jezek-svetly', { hair: 'crop', hairColor: 0xc8a060 }, 1.1], ['drdol-bok', { ...W, hair: 'bun' }, 1.57], ['drdol-sikmo', { ...W, hair: 'bun' }, 2.3],
  ['strniste-035', { hair: 'short', skin: 0xf3d2b8 }, 0.5, { beard: 0.35, beardCut: 'full' }],
]) SHOTS[`hlava-${name}`] = { ...face(look, yaw), traits };
// totéž na nejtmavší pleti
for (const [name, look, yaw, traits] of [
  ['kouty', { hair: 'short' }, 0.5, { recede: 0.36, volume: 0.6 }], ['ples', { body: 'senior-man', hair: 'crop' }, 1.57, { recede: 0.85, crown: 0.9 }],
  ['ucho', { hair: 'crop' }, 1.45], ['strniste', { hair: 'short' }, 0.5, { beard: 0.35, beardCut: 'full' }],
]) SHOTS[`hlava-tmava-${name}`] = { ...face({ skin: 0x6e4a32, hairColor: 0x1f1610, ...look }, yaw), traits };
SHOTS['hlava-pihy-tmava'] = { ...face({ hair: 'crop', skin: 0x6e4a32 }, 0.3), traits: { freckles: 1, browDensity: 1 } };
SHOTS['kosile-rameno'] = { ...SHOTS['vousy-detail'], at: [0.1, 1.44, 0], fov: 22 };
// proužkovaná košile zepředu a zezadu: pruhy běží rovnoběžně a ve švu ramene navazují do rukávu
SHOTS['kosile-pruhy'] = { ...line({ temp: 18, month: 5 }, 0), size: [1920, 900], eye: [0, 1.5, 5], at: [0, 1.35, 0], fov: 13, lineup: [1, 1, 65, 65, 32, 32].map((seed, i) => ({ seed, weather: { temp: 18, month: 5 }, x: -1.25 + i * 0.5, yaw: i % 2 ? 2.7 : 0.5, phase: 0 })) };
// knír, bradka, plnovous a strniště na všech mužských tělech: ret pod nosem je zarostlý, rty a nos holé
for (const [name, beard, beardCut] of [['knir', 0.95, 'moustache'], ['bradka', 0.95, 'goatee'], ['plnovous', 0.95, 'full'], ['strniste', 0.4, 'full']]) SHOTS[`strih-${name}`] = { ...SHOTS['rysy-bez'], traits: { beard, beardCut, lips: 0 }, crowd: [['man', 3], ['man-broad', 2], ['senior-man', 10], ['senior-man', 4]].map(([body, seed], i) => ({ body, seed, temp: 20, state: 'stand', x: -0.62 + i * 0.41, z: 0, yaw: i % 2 ? 0.8 : 0.15 })) };
// rozpuštěné vlasy zezadu na slunci a ve stínu: stejná barva po celé délce, konce k lopatkám nerovné
for (const [name, rim] of [['den', false], ['stin', true]]) SHOTS[`vlasy-delka-${name}`] = { size: [1700, 800], eye: [0, 1.45, 4.2], at: [0, 1.32, 0], fov: 15, rim, people: [['casual', 0xaa9370, 0x2f5f8a, Math.PI], ['casual', 0x83694a, 0xd8d2c4, Math.PI - 0.5], ['coat', 0x6b4a2c, 0x3a4a3a, Math.PI + 0.2], ['jacket', 0x2e2018, 0x9a3a3a, 1.8], ['casual', 0xc2b294, 0x2a3040, Math.PI]].map(([cut, hairColor, top, yaw], i) => ({ look: { ...W, hair: 'long', cut, hairColor, top }, x: -1 + i * 0.5, yaw })) };
// vlasy proti světlu: nesmějí zbělet ani působit průsvitně
SHOTS['vlasy-protisvetlo'] = { ...HEADS, rim: true, people: [['woman', 'ponytail', 0x7a3a22, 0xeac0a0], ['woman', 'long', 0x3a2a1c, 0xd9a47c], ['woman-bob', 'bob', 0xe0c890, 0xf3d2b8], ['man', 'short', 0x241a14, 0xd9a47c], ['man', 'crop', 0x9a9a9a, 0xc08a62]].map(([body, hair, hairColor, skin], i) => ({ look: { body, hair, hairColor, skin, cut: 'casual' }, x: -0.84 + i * 0.42, yaw: 0.8 })) };
// dlouhé vlasy přes kabát, límec, šálu a popruhy: zezadu a z boku
for (const [name, yaw, eye] of [['zezadu', Math.PI, [0, 1.5, 4]], ['bok', -1.9, [0, 1.5, 4]], ['zepredu', 0.4, [0, 1.5, 4]]]) SHOTS[`vlasy-oblek-${name}`] = { size: [1900, 860], eye, at: [0, 1.25, 0], fov: 19, people: [],
  crowd: [['woman', 2, { bag: null, scarf: null }], ['woman', 3, { bag: 'backpack', scarf: null }], ['woman', 4, { bag: 'crossbody', scarf: 0x884422 }], ['woman', 5, { bag: 'backpack', scarf: 0x2f5f8a }], ['woman-bob', 2, { bag: 'crossbody', scarf: null }], ['woman-bob', 3, { bag: null, scarf: 0x9a3a3a }]].map(([body, seed, dress], i) => ({ body, seed, temp: 2, dress: { ...dress, head: null }, state: 'stand', x: -1.25 + i * 0.5, yaw: yaw + (i % 2 ? 0.15 : -0.15) })) };
// dlouhé vlasy s batohem a s brašnou: zezadu, z boku a zepředu, s jednoduchými postavami i v Ultra (`--mode=oba`)
SHOTS['vlasy-tasky'] = { size: [1900, 860], eye: [0, 1.5, 4], at: [0, 1.2, 0], fov: 19, people: [],
  crowd: [['backpack', Math.PI - 0.3], ['backpack', -1.6], ['backpack', 0.5], ['crossbody', Math.PI + 0.3], ['crossbody', 1.6], ['crossbody', -0.4]].map(([bag, yaw], i) => ({ body: 'woman', seed: 4, temp: 14, dress: { bag, scarf: null, head: null }, state: 'stand', x: -1.25 + i * 0.5, yaw })) };
// zboží ve stánku na tržišti: leží na pultu, nebo ho prodavač drží nad pultem a podává
for (const [name, eye] of [['zepredu', [-1.4, 1.65, 3.6]], ['bok', [-3.4, 1.35, 1.2]]]) for (const [beat, t] of [['pult', 0.5], ['podani', 6.4]]) SHOTS[`stanek-${beat}-${name}`] = { size: [1800, 900], eye, at: [0, 1.12, 0.3], fov: 32, people: [],
  props: [[4.6, 0.04, 0.72, 0, 0.925, 0.57, '#8a6a48']], crowd: ['fruit', 'bouquet', 'toy'].map((item, i) => ({ body: ['woman', 'man', 'senior-woman'][i], seed: i + 2, temp: 18, x: -1.2 + i * 1.2, beat: t, counter: { top: 0.945, edge: 0.21, item, home: [-0.17, 0.4], place: [-0.33, 0.6], lift: 0.2, serve: true } })) };
// běžecké oblečení v chladu (legíny samotné i pod šortkami, tepláky, čelenky) a v teple (šortky, tílka); mikina přes hlavu a na zip, i s batohem a taškou
for (const [name, weather, occasion, seeds] of [['beh-chlad', { temp: 3, month: 4 }, 'run', [0, 1, 2, 8, 12, 29, 41, 60]], ['beh-teplo', { temp: 24, month: 7 }, 'run', [0, 1, 3, 15, 16, 18, 32, 41]], ['mikiny', { temp: 12, month: 4 }, undefined, [75, 78, 97, 129, 152, 416, 423, 542]]])
  for (const [side, turn] of [['', 0], ['-zezadu', Math.PI]]) SHOTS[`${name}${side}`] = { ...line(weather, 0), lineup: line(weather, 0).lineup.map((p, i) => ({ ...p, seed: seeds[i], occasion, yaw: p.yaw + turn })) };
SHOTS['mikiny-zblizka'] = { ...SHOTS.mikiny, eye: [0, 1.45, 5], at: [0, 1.2, 0], fov: 15, lineup: [75, 78, 542, 97].map((seed, i) => ({ seed, weather: { temp: 12, month: 4 }, x: -0.9 + i * 0.6, yaw: [0.4, -0.3, 0.3, -1.4][i], phase: 0 })) };
// tílka zezadu vestoje i v běhu, mikina a košile z profilu, běh z boku
const RUNNING = { ...SHOTS.mikiny, eye: [0, 1.4, 6], at: [0, 1.1, 0], fov: 17 }, summer = { temp: 24, month: 7 };
SHOTS['tilka-zezadu'] = { ...RUNNING, lineup: [1, 15, 16, 32, 41, 41, 32].map((seed, i) => ({ seed, weather: summer, occasion: 'run', x: -1.65 + i * 0.55, yaw: Math.PI + [0.2, 0, -0.2, 0, 0.1, -0.2, 0.2][i], phase: i, ...(i > 4 && { state: 'run', amp: 1 }) })) };
SHOTS.profil = { ...RUNNING, lineup: [[97, 12], [542, 12], [78, 12], [65, 18], [1, 18], [32, 18]].map(([seed, temp], i) => ({ seed, weather: { temp, month: temp > 15 ? 5 : 4 }, x: -1.5 + i * 0.6, yaw: i % 2 ? 1.5 : -1.5, phase: 0 })) };
SHOTS['beh-bok'] = { ...RUNNING, eye: [0, 1.2, 9], at: [0, 0.9, 0], fov: 15, lineup: [[41, summer], [32, summer], [1, summer], [0, { temp: 3, month: 4 }], [12, { temp: 3, month: 4 }]].map(([seed, weather], i) => ({ seed, weather, occasion: 'run', x: -1.8 + i * 0.9, yaw: 1.5, state: 'run', phase: i * 1.25, amp: 1 })) };
// dlouhé vlasy při běhu v culíku: zezadu a z boku, v teple i v chladu
SHOTS['beh-culik'] = { ...RUNNING, lineup: [[0, summer], [27, summer], [32, summer], [0, { temp: 3, month: 4 }], [31, { temp: 3, month: 4 }], [32, { temp: 3, month: 4 }]].map(([seed, weather], i) => ({ seed, weather, occasion: 'run', x: -1.5 + i * 0.6, yaw: i % 2 ? 1.6 : Math.PI + 0.3, state: 'run', phase: i * 1.1, amp: 1 })) };
// skupiny dvou po sobě jdoucích prohlídek průvodce (semínka z `touristSeeds`, guideLogic.ts): vlevo první, vpravo druhá
SHOTS['prohlidky'] = { ...RUNNING, size: [2000, 900], eye: [0, 1.4, 8], at: [0, 0.95, 0], fov: 16, lineup: [8087, 8221, 8288, 8489, 16006, 16073, 16140, 16274].map((seed, i) => ({ seed, weather: summer, origin: 'centre', x: -2.15 + i * 0.55 + (i > 3 ? 0.45 : 0), yaw: 0.2, phase: 0 })) };
// tíž lidé jako jednoduché postavy i v Ultra (`--mode=oba`): účes musí být stejný
SHOTS['vlasy-uroven'] = { ...RUNNING, lineup: [0, 19, 24, 27, 31, 67, 71].map((seed, i) => ({ seed, weather: { temp: 17, month: 5 }, x: -1.65 + i * 0.55, yaw: i % 2 ? Math.PI + 0.3 : 0.3, phase: 0 })) };
// zjednodušená podrobná postava hráče vedle Ultra a dnešní (`--only=hrac-* --mode=vse`): letní oblečení a kamera hráče ve městě
const SUMMER_HERO = { muz: { sleeves: 'short' }, 'muz-kratasy': { hair: 'crop', sleeves: 'short', legs: 'bare', top: 0x2f6fb0 }, zena: { ...W, sleeves: 'short' }, 'zena-culik': { ...W, hair: 'ponytail', sleeves: 'short', top: 0x7a1e22 }, 'zena-sukne': { ...W, hair: 'bob', cut: 'skirt', sleeves: 'short', legs: 'bare' } };
for (const [name, look] of Object.entries(SUMMER_HERO)) Object.assign(SHOTS, {
  [`hrac-${name}`]: full(look), [`hrac-${name}-hra`]: { ...full(look, Math.PI + 0.3), eye: [0.5, 1.9, 3.6], at: [0, 1.2, 0], fov: 50 }, [`hrac-${name}-tvar`]: face(look), [`hrac-${name}-bok`]: face(look, 1.4),
  [`hrac-${name}-beh`]: { ...full(look, 1.2), people: [{ look, yaw: 1.2, state: 'ground', speed: 3.5, time: 0.9 }] }, [`hrac-${name}-usmev`]: { ...face(look, 0.2), people: [{ look, yaw: 0.2, face: [0.6, 1, 0.4, 0.5] }] }, [`hrac-${name}-ruka`]: { ...face(look, 0.9, 0.86), fov: 20 },
});
SHOTS['hrac-rysy'] = { ...HEADS, people: [], ...full({ sleeves: 'short' }), size: [800, 900], eye: [0, 1.66, 0.95], at: [0, 1.63, 0], fov: 24, traits: { jaw: 1, chin: 0.8, nose: 1, noseWidth: 0.8, lips: 0.8, cheeks: 1, beard: 1, beardCut: 'full' } };
// sukně ve čtyřech fázích kroku, kabát v pase, ramínka v běhu, čelenky a klobouk; jen z výšky očí, z boku a zezadu
const STEPS = [1, 1.27, 1.54, 1.81], WALK = { size: [1700, 900], eye: [0, 1.2, 6.2], at: [0, 0.85, 0], fov: 19 }, HEAD_ROW = { ...RUNNING, size: [2000, 900], eye: [0, 1.5, 5], at: [0, 1.45, 0], fov: 11 };
for (const [name, yaw, eye] of [['bok', 1.57, 1.2], ['oci', 0.5, 1.6], ['zezadu', 2.7, 1.6]]) SHOTS[`detail-sukne-${name}`] = { ...WALK, eye: [0, eye, 6.2], people: STEPS.map((time, i) => ({ look: { ...W, ...(i % 2 ? { body: 'woman-bob', hair: 'bob' } : {}), cut: 'skirt', bottom: 0x7a1e22 }, x: -1.2 + i * 0.8, yaw, speed: 1.4, time })) };
for (const [name, yaw] of [['zezadu', 3.0], ['bok', 1.7]]) SHOTS[`detail-kabat-${name}`] = { ...WALK, at: [0, 0.95, 0], fov: 13, people: [['woman', 'long', 0], ['man', 'short', 0], ['senior-woman', 'bun', 0], ['woman', 'short', 1.4], ['man', 'crop', 1.4]].map(([body, hair, speed], i) => ({ look: { body, hair, cut: 'coat', top: 0x8a6a48, hairColor: 0x6b4a2c }, x: -1.1 + i * 0.55, yaw, speed, time: speed ? 1.27 : 1 })) };
SHOTS['detail-klobouk'] = { ...HEAD_ROW, lineup: [0.2, 1.5, 2.6, -1.2].map((yaw, i) => ({ seed: 8288, weather: summer, origin: 'centre', x: -0.75 + i * 0.5, yaw, phase: 0 })) };
SHOTS['detail-celenka'] = { ...HEAD_ROW, lineup: [[32, 0.4], [43, 1.5], [45, 0.4], [32, 1.8], [127, 2.7]].map(([seed, yaw], i) => ({ seed, weather: summer, occasion: 'run', x: -0.9 + i * 0.45, yaw, phase: 0 })) };
SHOTS['detail-raminka'] = { ...HEAD_ROW, eye: [0, 1.4, 5], at: [0, 1.3, 0], fov: 9, lineup: [[41, 1.5], [41, 0.6], [1, 1.5], [32, 1.5]].map(([seed, yaw], i) => ({ seed, weather: summer, occasion: 'run', x: -0.68 + i * 0.45, yaw, state: 'run', phase: i === 2 ? 2.5 : 0, amp: 1 })) };
SHOTS['detail-raminka-zezadu'] = { ...SHOTS['detail-raminka'], lineup: [1, 41, 15, 16].map((seed, i) => ({ seed, weather: summer, occasion: 'run', x: -0.75 + i * 0.5, yaw: 3.1, phase: 0 })) };
const browser = await launchBrowser();
let bad = 0;
for (const kind of mode === 'oba' ? ['dnes', 'ultra'] : mode === 'vse' ? ['ultra', 'light', 'dnes'] : [mode]) {
  const page = await browser.newPage({ viewport: { width: 1500, height: 900 } });
  page.on('pageerror', (e) => { bad++; console.log('chyba stránky:', e.message); });
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) { console.log(m.type(), m.text().slice(0, 1500)); if (m.type() === 'error') bad++; } });
  await page.goto(new URL('tests/dev/people-ultra-fixture.html' + ({ ultra: '?postavy=ultra', light: '?postavy=ultra&light' }[kind] ?? ''), process.env.GAME_URL ?? 'http://localhost:5173/').href);
  await page.waitForFunction(() => window.shots, null, { timeout: 120_000 });
  for (const [name, s] of Object.entries(SHOTS)) {
    if (only && !only.some((o) => o === name || o.endsWith('*') && name.startsWith(o.slice(0, -1)))) continue;
    const r = await page.evaluate(([s, u]) => window.shots.shot(s, u), [s, kind !== 'dnes']);
    if (kind !== 'dnes' && r.ready.includes(false)) { bad++; console.log('✗ postava se nenačetla:', name); }
    await page.locator('canvas').screenshot({ path: `${out}/${name}-${kind}.png` });
    console.log(name, kind, JSON.stringify(r));
  }
  await page.close();
}
await browser.close();
process.exit(bad ? 1 : 0);
