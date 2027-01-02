import { BONE, newPose, POINT_ARM_ANGLES, startledPose } from '../player/avatarPose';
const TAU = Math.PI * 2;
// Kostra postav pro animaci ve vertex shaderu (C0 #61, C1a #62): tabulka pivotů, chůze, CPU póza shodná se shaderem,
// výběr LOD s hysterezí a vrhačů stínu. Čistá logika bez three.js (unit testy v tests/unit/people.test.ts).
//
// Souřadnice postavy: počátek na zemi pod středem, y nahoru, obličej na +z, levá strana postavy na +x. Klouby se
// otáčejí kolem osy rovnoběžné s x (kývání vpřed a vzad v rovině yz). Dvouúrovňové končetiny: rameno → loket,
// kyčel → koleno. Vrchol nese kód `aRig.x = tělo * JOINT_STRIDE + kloub`; spodní článek (předloktí, holeň) se
// nejdřív otočí kolem loktu/kolena, pak celá končetina kolem ramene/kyčle. Pivoty jsou v tabulce po tělech
// (`pivotTable`), takže archetypy se stejným tělem a jiným střihem oblečení sdílejí řádek.

/**
 * Kloub vrcholu (0 = pevná část: trup, hlava, sukně, kabát). 1–8 dvouúrovňové končetiny (LOD0, LOD1), 9–12 celá
 * končetina jedním článkem (LOD2 a statická úroveň): otočí se o úhel kořene + `WHOLE_MID` × úhel středu, takže
 * směr celé končetiny zhruba odpovídá dvouúrovňové (sezení: noha šikmo dolů, chodidlo na zemi).
 */
export const JOINT = {
  NONE: 0,
  L_UPPER_ARM: 1, L_FOREARM: 2,
  R_UPPER_ARM: 3, R_FOREARM: 4,
  L_THIGH: 5, L_SHIN: 6,
  R_THIGH: 7, R_SHIN: 8,
  L_ARM: 9, R_ARM: 10, L_LEG: 11, R_LEG: 12,
} as const;
/** podíl úhlu středního kloubu, o který se otočí celá končetina jedním článkem */
export const WHOLE_MID = 0.35;

/**
 * Díl postavy = index barvy v paletě instance (12 barev = 3 texely RGBA). Rukáv a holeň mají vlastní barvu, takže
 * tričko proti košili (krátký a dlouhý rukáv) a kraťasy proti kalhotám rozliší jen paleta, bez další geometrie.
 */
export const PART = {
  SKIN: 0, HAIR: 1, TOP: 2, BOTTOM: 3, SHOES: 4, ACCENT: 5, SLEEVE: 6, SHIN: 7,
  FACE: 8, DETAIL: 9, SPARE: 10, SOLE: 11, // ACCENT čepice, SPARE šála; zaoblená geometrie Ultra je má prohozené (PeopleRenderer.writePalette)
} as const;
export const PALETTE_SIZE = 12;
/** ústa: barva očí se shodným dílem (`int(part + 0.5)`), zlomek shaderům řekne, že mají vzít tón rtů z kůže */
export const LIPS = PART.FACE + 0.25;
/** tón rtů: kůže krát tahle barva (lineárně) */
export const LIP_TINT = [0.72, 0.4, 0.4] as const;

export const JOINT_STRIDE = 16;
/** přídavek ke kódu kloubu nohy pod sukní (zaokrouhlení kódu ho nemění): vsedě a vleže jde koleno ke koleni */
export const SKIRT_LEG = 0.25;
/** přídavek ke kódu kloubu boty: při chůzi a běhu se ohýbá v kotníku (jinak zůstává v ose holeně) */
export const FOOT = 0.125;
/**
 * počet vec4 v tabulce pivotů na tělo: 4 končetiny (rameno/kyčel yz + loket/koleno yz) a pátý řádek
 * (x ramene pro natočení paže dovnitř, natočení paží při tlesknutí, x kyčle, natočení stehen, při kterém se kolena dotknou)
 */
export const PIVOTS_PER_ARCH = 5;
/** počet úhlů kloubů: 4 končetiny × [kořen, střed] */
export const POSE_ANGLES = 8;
/**
 * Parametry pózy: 0–7 úhly kloubů (končetina × [kořen, střed], jako `walkAngles`), 8–11 natočení končetiny
 * (paže dovnitř kolem svislé osy ramene, nohy bruslaře do strany), 12 sezení 0–1, 13 náklon, 14 otočení na bok a 15 snížení při pádu,
 * 16 předklon v podřepu 0–1, 17 předklon trupu, 18 náklon celého těla do strany (kladně vpravo), 19 zdvih ve výškách kyčle, 20 položení sukně a spodku kabátu na stehna 0–1, 21–22 ohyb levého a pravého kotníku, 23–24 rozevření nohou plavce a 25 záklon jeho hlavy, 26 otočení volných dlaní na stehna, 27 záklon opřeného trupu, 28 podíl chůze nebo běhu (lem sukně a kabátu jde za stehny),
 * 29–34 postoj stojícího: posun boků do strany (m), natočení trupu a hlavy a náklon ramen (rad), pokrčení kolene odlehčené nohy (rad) a její číslo.
 */
export const POSE_PARAMS = 35;

// Stejný pokyn levou paží jako ve fotorežimu. Dávková kostra nemá samostatný kloub hlavy.
const [pointShoulder, pointElbow] = POINT_ARM_ANGLES;
const startled = startledPose(newPose()).rot;
const startleShoulder = startled[BONE.L_UPPER_ARM * 3], startleElbow = startled[BONE.L_FOREARM * 3];

/**
 * Stav postavy (C1b #63). Chůze a běh mají fázi podle ujeté dráhy (`advancePhase`), ostatní stavy fázi posouvá
 * čas (`IDLE_RATE`: pohupování, posouvání po telefonu, tlesknutí). Sezení: počátek postavy na zemi pod pánví,
 * stehna míří vpřed, sedák je ve výšce kolena (`seatHeight`).
 * TALK stojí a gestikuluje, LISTEN poslouchá s vahou na levé noze, FOLDED má založené ruce. BEND je předklon v podřepu
 * k zemi a zpět; fázi 0–1 zapisuje volající (`setGait`): 0 a 1 stoj, 0,4–0,6 pravá ruka u země.
 * Sporty: KICK, SIDEFOOT, HEADER, THIGH a SAVE mají fázi 0–1 od volajícího (dotyk s míčem 0,5), `amp` je síla kopu
 * a hlavičky, výška vnitřního nártu (0–1 = 0,4–0,6 m) nebo `saveAmp`. DRIBBLE je běh s míčem (fáze podle dráhy), KEEPER,
 * DEFEND (`amp` 1 = drobné kroky), CHEER a DEJECTED běží samy.
 * SKATE bruslí: fáze podle dráhy (levá noha se veze v 0–π), `amp` je jistota 0 začátečník až 1 zkušený.
 * PHOTO drží fotoaparát oběma rukama: `amp` 0 u hrudi, 1 u oka.
 * RIDE sedí rozkročmo na kolotočovém koni a drží se tyče: počátek je vrchol sedla, paže dává volající (`ridePose`):
 * `amp` = předpažení a `phase` = ohnutí lokte (rad).
 * U vody: LIE leží nebo sedí s nataženýma nohama (počátek jako SIT, sklon podle `LIE_AMP`), SWIM plave prsa (pánev v hladině).
 */
export const STATE = { STAND: 0, WALK: 1, RUN: 2, WAIT: 3, SIT: 4, CLAP: 5, STARTLE: 6, POINT: 7, WAVE: 8, THROW: 9, STUMBLE: 10, DOWN: 11, PUNCH: 12, FALL: 13, GETUP: 14, DRIVE: 15, TALK: 16, LISTEN: 17, FOLDED: 18, BEND: 19, KICK: 20, SIDEFOOT: 21, HEADER: 22, THIGH: 23, KEEPER: 24, SAVE: 25, DRIBBLE: 26, DEFEND: 27, CHEER: 28, DEJECTED: 29, LIE: 30, SWIM: 31, SKATE: 32, PHOTO: 33, RIDE: 34 } as const;
export type PersonState = (typeof STATE)[keyof typeof STATE];
export const STATE_NAMES = ['stand', 'walk', 'run', 'wait', 'sit', 'clap', 'startle', 'point', 'wave', 'throw', 'stumble', 'down', 'punch', 'fall', 'getup', 'drive', 'talk', 'listen', 'folded', 'bend', 'kick', 'sidefoot', 'header', 'thigh', 'keeper', 'save', 'dribble', 'defend', 'cheer', 'dejected', 'lie', 'swim', 'skate', 'photo', 'ride'] as const;
export const STATE_COUNT = STATE_NAMES.length;
/** výška nože brusle s držákem: o tolik stojí podrobný bruslař nad ledem (m) */
export const BLADE = 0.055;
/** kód dvou stavů při prolnutí: předchozí × STATE_STRIDE + aktuální */
export const STATE_STRIDE = STATE_COUNT;
/** fáze podle dráhy (chůze, běh), jinak podle času */
export function isGait(state: number): boolean { return state === STATE.WALK || state === STATE.RUN || state === STATE.DRIBBLE || state === STATE.SKATE; }
/** rychlost fáze v klidových stavech, rad/s (tleskání ~2,2 Hz) */
export const IDLE_RATE: readonly number[] = [1.3, 0, 0, 1.6, 0.8, 13.8, 1.3, 1.3, 5, 0, 8.5, 0, 9, 0, 0, 0.8, 0.55, 0.5, 0.45, 0, 0, 0, 0, 0, 3.2, 0, 0, 9, 5.65, 2.4, 0, 3.4, 0, 0.9, 0];
/**
 * Pravá ruka drží předmět (deštník, C2a): pravá paže má v každém stavu pevnou pózu (nadloktí mírně vpřed,
 * předloktí vpřed a vzhůru, natočení dovnitř), ruka je tak před hrudí a nekývá se. Ve shaderu je příznak přičtený
 * ke kódu stavů (`HOLD_FLAG`), úhly [kořen, střed, natočení] jsou v `HOLD_ANGLES`.
 */
export const HOLD_FLAG = STATE_STRIDE * STATE_STRIDE;
export const HOLD_ANGLES = [-0.28, -1.5, 0.3] as const;
/** pravá ruka zasouvá složený deštník do tašky na boku (jen Ultra) */
export const STOW_ANGLES = [0.85, -1.3, 0.1] as const;
/** Předání zásilky: natažená paže před tělem a stočená ke středu, aby se ruce obou lidí potkaly; nikoli úchop deštníku. */
export const CARRY_ANGLES = [-1.0, -0.5, 0.25] as const;
/**
 * Držení za ruku (`PeopleSlots.link`): 0 nic, 1 levá dole, 2 levá nahoře, 3 pravá dole, 4 pravá nahoře. Dole drží
 * dospělý (paže podél těla, dlaň kousek před bokem), nahoře dítě. Ve shaderu je kód trojnásobkem přičtený k `hold`;
 * předmět v téže ruce má přednost.
 */
export const LINK = { NONE: 0, L_LOW: 1, L_HIGH: 2, R_LOW: 3, R_HIGH: 4 } as const;
export const LINK_LOW = [-0.1, -0.28, -0.25] as const;
export const LINK_HIGH = [-0.38, -1.15, -0.8] as const;
/** úhel paže `limb` držené za ruku; `null` = paže není držená */
export function linkAngle(link: number, limb: number, k: number): number | null {
  if (!link || limb !== (link > 2 ? 1 : 0)) return null;
  return (link % 2 ? LINK_LOW : LINK_HIGH)[k];
}
/** předklon v podřepu: stehno, koleno, trup, pravé rameno, levé rameno, levý loket a spodní okraj sukně (rad) */
export const BEND_ANGLES = { thigh: 1.45, knee: 1.75, lean: 1.2, right: 1.3, left: 0.12, elbow: 2, hem: 1.1 } as const;
const smooth01 = (x: number) => { const c = Math.min(1, Math.max(0, x)); return c * c * (3 - 2 * c); };
/**
 * Sukně a spodek kabátu vsedě a vleže: okraj se kolem kyčle otočí dopředu se stehny (`turn`, rad), plně od `from`
 * délky stehna pod kyčlí, a zploští na `flat` hloubky, aby neprošel sedákem. Předek je aspoň `over` délky stehna
 * nad osou stehen, i v záhybu v klíně (`edge` nad kyčlí začíná trup; plně vpředu od hloubky `front`).
 */
const LAP = { turn: 1.5, from: 0.7, flat: 0.45, over: 0.23, edge: 0.1, front: 0.3 } as const;
/** lem sukně vsedě (kód kloubu s `SKIRT_LEG`): o `slim` užší, o `flat` hloubky plošší, o `drop` délky stehna níž a mezi koleny ještě o `dip` prověšený; `mid` je šířka průvěsu */
const HEM = { slim: 0.4, flat: 0.25, drop: 0.09, dip: 0.11, mid: 0.2 } as const;
/**
 * Sukně a spodek kabátu za chůze a běhu: lem jde za stehnem na své straně, jinak by z něj noha vystoupila. Váha roste
 * od `from` délky stehna pod kyčlí (pas, pánev ani bunda se nehýbou) a je plná o `span` níž. Za běhu jde lem jen
 * z podílu `run`: s plným by před kolenem vyběhl do špičatého jazyka.
 */
const STRIDE_HEM = { from: 0.25, span: 0.45, run: 0.75 } as const;
/** hloubka předklonu 0–1 z fáze: dolů do 0,4, u země do 0,6, zpět do 1 */
export function bendDepth(phase: number): number { return smooth01(phase / 0.4) * smooth01((1 - phase) / 0.4); }
/** zdvih ruky při řeči: `cos` vůči středu gesta, plynulý náběh i doběh */
export function talkLift(phase: number, right: boolean): number { return smooth01((Math.cos(phase - (right ? 1.4 : 4.1)) + 0.05) / 0.55); }

/** strana −1 (vpravo) … 1 (vlevo) a výška zákroku 0,2–2 m v jednom čísle 0–1, které snese i prolnutí s chůzí */
export function saveAmp(side: number, height: number): number {
  const h = Math.round(Math.min(1, Math.max(0, (height - 0.2) / 1.8)) * 15);
  return (h + 0.98 * (Math.min(1, Math.max(-1, side)) * 0.5 + 0.5)) / 16;
}
/** opak `saveAmp`: strana */
export function saveSide(amp: number): number { return ((amp * 16 - Math.floor(amp * 16)) / 0.98) * 2 - 1; }
/** opak `saveAmp`: výška 0–1 (0,2–2 m) */
export function saveHeight(amp: number): number { return Math.min(1, Math.floor(amp * 16) / 15); }

/** hodnota jednorázového pohybu: 0 na začátku a na konci, `u`, `v`, `w` ve fázích 0,28, 0,5 a 0,74 */
function key3(q: number, u: number, v: number, w: number): number {
  if (q < 0.28) return u * smooth01(q / 0.28);
  if (q < 0.5) return u + (v - u) * smooth01((q - 0.28) / 0.22);
  if (q < 0.74) return v + (w - v) * smooth01((q - 0.5) / 0.24);
  return w * (1 - smooth01((q - 0.74) / 0.26));
}
/** pohyb zákroku: odraz do 0,5, výdrž do 0,8 a zpět */
function saveGo(q: number): number { return smooth01(q / 0.5) * (1 - smooth01((q - 0.8) / 0.2)); }
/** fáze nohy na bruslích 0–1 od došlápnutí: do 0,5 se na ní veze, kolem 0,55 se odráží, pak se vrací vzduchem */
export function skateFoot(phase: number, right: boolean): number { const u = phase / 6.28318530717959 + (right ? 0.5 : 0); return u - Math.floor(u); }
/** odraz do strany 0–1 a zdvih vracející se nohy 0–1 */
export function skatePush(u: number): number { return smooth01((u - 0.3) / 0.22) * (1 - smooth01((u - 0.58) / 0.3)); }
export function skateLift(u: number): number { return smooth01((u - 0.55) / 0.1) * (1 - smooth01((u - 0.84) / 0.14)); }
/** úhel kloubu bruslaře, u nohou `k` = 2 roztažení do strany; shodné s `peopleSkate` v POSE_GLSL */
function skateAngle(limb: number, k: number, ph: number, amp: number): number {
  const u = skateFoot(ph, limb === 1 || limb === 3), skill = 0.3 + 0.7 * amp;
  if (limb >= 2) {
    const push = skatePush(u), go = push * skill, air = skateLift(u) * (1 - push) * skill, c = 0.2 + 0.1 * amp;
    if (k > 1.5) return 0.4 * go - 0.05;
    return k > 0.5 ? 2 * c * (1 - go) + 0.1 * go + 0.75 * air : -c * (1 - go) + 0.24 * go + 0.2 * air;
  }
  // paže proti sobě: vpřed jde ta na straně odrazové nohy; začátečník je drží od těla
  const swing = Math.cos(6.28318530717959 * (u - 0.57)) * amp;
  return k > 1.5 ? -0.8 + 0.6 * amp : k > 0.5 ? -0.3 - 0.3 * amp - 0.15 * swing : -0.6 + 0.45 * amp - 0.45 * swing;
}
/** jezdec na kolotočovém koni: pánev nad sedlem ve výškách kyčle, stehno, koleno, natočení paží k tyči a roztažení nohou */
const RIDE = { seat: 0.11, thigh: 0.77, knee: 1.3, yaw: 0.16, wide: 2.95, splay: 0.33, small: 0.9, more: 0.9 } as const;
/** roztažení nohou kolem koně: menší postava má kratší stehna, musí je dát víc od sebe */
function rideSplay(hipY: number): number { return RIDE.splay + RIDE.more * Math.max(0, RIDE.small - hipY); }
/** paže jezdce na tyč ve vzdálenosti `pole` před sedlem a ve výšce `hand` nad ním (m): fáze a amplituda stavu RIDE pro postavu v měřítku `scale` */
export function ridePose(table: ArrayLike<number>, body: number, scale: number, pole: number, hand: number): { phase: number; amp: number } {
  const o = body * PIVOTS_PER_ARCH * 4, hipY = table[o + 8], shoulder = table[o], upper = (shoulder - table[o + 2]) * scale;
  // předloktí i s polovinou dlaně je zhruba stejně dlouhé jako nadloktí
  const reach = Math.hypot(table[o + 16] * scale, pole) - 0.004, down = (shoulder - hipY * (1 - RIDE.seat)) * scale - hand;
  const d = Math.min(1.98 * upper, Math.hypot(reach, down)), half = Math.acos(d / (2 * upper));
  return { phase: 2 * half, amp: Math.atan2(reach, down) - half };
}
/** pokrčení nohou sportovní pózy (úhel stehna), koleno je dvojnásobek; chodidla zůstávají pod kyčlí */
function sportCrouch(state: number, ph: number, amp: number): number {
  if (state === STATE.KEEPER) return 0.55;
  if (state === STATE.DEFEND) return 0.5;
  if (state === STATE.CHEER) return 0.3 * (1 - Math.abs(Math.sin(ph)));
  if (state === STATE.DEJECTED) return 0.22;
  if (state === STATE.HEADER) return key3(ph, 0.6, 0, 0.15);
  if (state === STATE.SKATE) return 0.2 + 0.1 * amp;
  if (state === STATE.SAVE) return 0.55 + (0.95 * (1 - Math.abs(saveSide(amp))) * (1 - smooth01(saveHeight(amp) * 1.8)) - 0.45) * saveGo(ph);
  return 0;
}
/** pokles pánve při pokrčení (ve výškách kyčle); chodidlo se naklání s holení, špička proto smí jen mírně pod zem */
function sportSink(c: number): number { return 1 - Math.cos(c) - 0.09 * Math.sin(c); }
/**
 * Odpočinek vleže (`STATE.LIE`): pánev je na podložce jako při sezení, nohy natažené. Sklon trupu určuje `amp`:
 * 0 opěradlo lehátka (0,72 rad nad vodorovnou), 1 naznak na dece, záporné hodnoty sed s rukama opřenýma vzadu.
 */
export const LIE_AMP = { lie: 0, flat: 1, rest: -0.85 } as const;
const LIE_TIP = -0.85, LIE_FLAT = 0.7;
/**
 * Prsa (`STATE.SWIM`): úseky jednoho tempa v podílech cyklu. Fáze 0 = splývání s nataženýma rukama. Paže se rozevřou do stran (`out`), stáhnou
 * pod hruď (`pull`) a vytáhnou zpět před hlavu (`reach`); nohy se skrčí (`draw`), kopnou do stran (`kick`) a srazí se k sobě (`close`).
 * Při záběru se zvedne hrudník a hlava k nádechu (`rise`, `sink`). Od konce kopu do konce cyklu tělo splývá.
 */
export const STROKE = { out: [0.03, 0.26], pull: [0.2, 0.44], reach: [0.45, 0.7], draw: [0.4, 0.61], kick: [0.61, 0.75], close: [0.67, 0.84], rise: [0.18, 0.42], sink: [0.46, 0.68] } as const;
/** jak daleko už úsek tempa došel (0–1); shodné s `peopleStroke` v POSE_GLSL */
export function stroke(ph: number, [from, to]: readonly [number, number]): number { const u = ph / 6.28318530717959; return smooth01((u - Math.floor(u) - from) / (to - from)); }
/**
 * Sklon trupu při splývání, o kolik se při nádechu zvedne, a záklon hlavy vůči trupu (při splývání, při nádechu navíc).
 * `amp` plavce je styl: 0 = obličej se mezi nádechy noří, 1 = rekreační prsa s bradou stále nad hladinou (o kolik se co změní; `glide` skloní natažené paže pod hladinu a `turn` je srovná, aby se před hlavou nekřížily, obojí jen při splývání).
 */
const SWIM = { tip: 1.33, rise: 0.22, head: 0.66, breath: 0.28, arm: -2.68, close: 0.75 } as const, SWIM_HIGH = { tip: -0.05, rise: -0.17, head: 0.42, breath: -0.19, arm: 0.17, glide: 0.135, close: -0.08, turn: -0.2 } as const;
/** nádech při záběru 0–1 */
export const swimBreath = (ph: number): number => stroke(ph, STROKE.rise) - stroke(ph, STROKE.sink);
/** záklon hlavy plavce vůči trupu (rad) */
export const swimHead = (ph: number, amp: number): number => SWIM.head + SWIM_HIGH.head * amp + (SWIM.breath + SWIM_HIGH.breath * amp) * swimBreath(ph);
/** ohyb krku začíná v téhle výšce a je hotový o `SWIM_BEND` výš (násobky výšky ramene) */
const SWIM_NECK = 1.03, SWIM_BEND = 0.06;
/** úhel kloubu plavce; u nohou `k` = 2 roztažení do stran a 3 propnutí chodidla. Shodné s `peopleSwim` v POSE_GLSL. */
function swimAngle(limb: number, k: number, ph: number, amp: number): number {
  if (limb >= 2) {
    const draw = stroke(ph, STROKE.draw), bent = draw - stroke(ph, STROKE.kick);
    if (k > 2.5) return 1.1 - 0.95 * bent;
    if (k > 1.5) return 0.02 + 0.6 * (draw - stroke(ph, STROKE.close));
    return k > 0.5 ? 0.08 + 1.36 * bent : 1.5 - 0.68 * bent;
  }
  const out = stroke(ph, STROKE.out), pull = stroke(ph, STROKE.pull), reach = stroke(ph, STROKE.reach);
  if (k > 2.5) return 0;
  if (k > 1.5) return SWIM.close + (SWIM_HIGH.close + SWIM_HIGH.turn * (1 - out + reach)) * amp - 1.85 * out + 1.5 * pull + 0.35 * reach;
  return k > 0.5 ? -0.08 - 0.25 * out - 1.5 * pull + 1.75 * reach : SWIM.arm + (SWIM_HIGH.arm + SWIM_HIGH.glide * (1 - out + reach)) * amp + 0.55 * out + pull - 1.55 * reach;
}
/** předklon trupu sportovní pózy */
function sportTip(state: number, ph: number, amp: number): number {
  if (state === STATE.KICK) return key3(ph, 0.14, 0.05, -0.12);
  if (state === STATE.HEADER) return key3(ph, 0.25, 0.1, 0.2) - 0.35 * smooth01((ph - 0.28) / 0.12) * smooth01((0.52 - ph) / 0.12);
  if (state === STATE.KEEPER) return 0.42;
  if (state === STATE.SAVE) return 0.42 + (0.7 * (1 - Math.abs(saveSide(amp))) * (1 - smooth01(saveHeight(amp) * 1.8)) - 0.4) * saveGo(ph);
  if (state === STATE.DRIBBLE) return 0.16;
  if (state === STATE.DEFEND) return 0.4;
  if (state === STATE.CHEER) return -0.14;
  if (state === STATE.DEJECTED) return 0.9 + 0.02 * Math.sin(ph);
  if (state === STATE.LIE) return LIE_TIP - LIE_FLAT * amp;
  if (state === STATE.SWIM) return SWIM.tip + SWIM_HIGH.tip * amp - (SWIM.rise + SWIM_HIGH.rise * amp) * swimBreath(ph);
  if (state === STATE.SKATE) return 0.12 + 0.2 * amp;
  return 0;
}
/** předklon trupu (rad, záporný dozadu) ve stavu; pro kostru postavy Ultra */
export const bodyTip = (state: number, phase: number, amp: number): number => state > 19.5 ? sportTip(state, phase, amp) : 0;
/** náklon celého těla při zákroku */
function sportRoll(state: number, ph: number, amp: number): number {
  if (state === STATE.SKATE) return -0.07 * Math.sin(ph - 0.3);
  return state === STATE.SAVE ? -saveSide(amp) * (0.9 + 0.55 * (1 - smooth01(saveHeight(amp) * 1.8))) * saveGo(ph) : 0;
}
/** zdvih těla nad zemí ve výškách kyčle (výskok, pád brankáře k zemi) */
function sportLift(state: number, ph: number, amp: number): number {
  if (state === STATE.RIDE) return RIDE.seat - 1;
  if (state === STATE.HEADER) return 0.26 * amp * Math.max(0, Math.sin(3.14159265358979 * Math.min(1, Math.max(0, (ph - 0.3) / 0.5))));
  if (state === STATE.CHEER) return 0.15 * Math.abs(Math.sin(ph));
  if (state === STATE.SAVE) return Math.abs(saveSide(amp)) * (0.2 - 0.86 * (1 - smooth01(saveHeight(amp) * 1.8)) * saveGo(ph)) * saveGo(ph);
  return 0;
}
/** paže s fotoaparátem [rameno, loket, natočení dovnitř]: u hrudi a u oka */
const PHOTO_LOW = [0.08, -2.2, 0.66] as const, PHOTO_EYE = [-1.23, -2.08, 0.7] as const;
/** úhel kloubu sportovní pózy; shodné s `peopleSport` v POSE_GLSL */
function sportAngle(state: number, limb: number, k: number, ph: number, amp: number): number {
  if (state === STATE.SKATE) return skateAngle(limb, k, ph, amp);
  if (state === STATE.SWIM) return swimAngle(limb, k, ph, amp);
  if (state === STATE.RIDE) return limb >= 2 ? (k > 1.5 ? 0 : k > 0.5 ? RIDE.knee : -RIDE.thigh) : k > 1.5 ? 0 : k > 0.5 ? -ph : -amp;
  const lie = state === STATE.SAVE ? Math.abs(saveSide(amp)) * saveGo(ph) : 0;
  if (limb >= 2) {
    if (k > 1.5) return 0;
    if (limb === 3) {
      if (state === STATE.KICK) return k > 0.5 ? key3(ph, 0.7 + 0.5 * amp, 0.12, 0.2) : key3(ph, 0.25 + 0.3 * amp, -0.38, -0.5 - 0.5 * amp);
      if (state === STATE.SIDEFOOT) return k > 0.5 ? key3(ph, 0.9, 1.2, 0.7) : key3(ph, -0.7, -1.35 - 0.35 * amp, -0.7);
      if (state === STATE.THIGH) return k > 0.5 ? key3(ph, 0.9, 1.45, 0.8) : key3(ph, -0.7, -1.42, -0.8);
    }
    if (state === STATE.LIE) {
      const up = limb === 3 ? Math.max(0, -amp) : 0;
      return k > 0.5 ? 0.05 + 1.05 * up : -1.5 - 0.68 * up;
    }
    const c = sportCrouch(state, ph, amp);
    if (state === STATE.DEFEND) {
      const lift = amp * Math.max(0, Math.sin(ph + (limb === 3 ? 3.14159265358979 : 0)));
      return k > 0.5 ? 2 * c + 0.35 * lift : -c - 0.18 * lift + (limb === 3 ? 0.12 : -0.12);
    }
    if (state === STATE.HEADER) { const air = sportLift(state, ph, 1) * 3; return k > 0.5 ? 2 * c + 0.7 * air : 0.12 * air - c; }
    if (state === STATE.CHEER) { const air = Math.abs(Math.sin(ph)); return k > 0.5 ? 2 * c + 0.7 * air : 0.1 * air - c; }
    if (state === STATE.SAVE) {
      // bližší noha se při skoku krčí
      const near = (limb === 2 ? 1 : -1) * saveSide(amp) > 0 ? lie : 0;
      return k > 0.5 ? 2 * c + 0.8 * near : -c - 0.5 * near;
    }
    return k > 0.5 ? 2 * c : -c;
  }
  if (state === STATE.PHOTO) { const j = k > 1.5 ? 2 : k > 0.5 ? 1 : 0; return PHOTO_LOW[j] + (PHOTO_EYE[j] - PHOTO_LOW[j]) * amp; }
  if (state === STATE.LIE) {
    // vleže naplocho leží paže na zemi podél těla, vsedě s nataženýma nohama se o ni opírají za zády
    const back = Math.max(0, -amp), flat = Math.max(0, amp);
    return k > 1.5 ? 0.1 - 0.25 * back - 0.1 * flat : k > 0.5 ? -0.3 + 0.25 * flat + 0.25 * back : -0.05 + 0.75 * back + 0.24 * flat;
  }
  if (state === STATE.KICK) {
    // paže proti kopající noze jde dopředu, druhá dozadu; obě od těla
    if (k > 1.5) return -0.3 * Math.min(1, 4 * ph) * Math.min(1, 4 * (1 - ph));
    if (k > 0.5) return -0.14 + key3(ph, -0.4, -0.35, -0.3);
    return limb === 0 ? -0.03 + key3(ph, 0.4, -0.35, -0.95) * (0.5 + 0.5 * amp) : -0.03 + key3(ph, -0.5, 0.1, 0.6) * (0.5 + 0.5 * amp);
  }
  if (state === STATE.SIDEFOOT || state === STATE.THIGH) {
    const up = key3(ph, 0.6, 1, 0.6);
    return k > 1.5 ? -0.9 * up : k > 0.5 ? -0.14 - 0.4 * up : -0.03 - 0.55 * up;
  }
  if (state === STATE.HEADER) {
    const up = sportLift(state, ph, 1) * 3.8;
    return k > 1.5 ? -0.5 * up : k > 0.5 ? -0.14 - 1.1 * up : -0.03 - 0.9 * up + 0.5 * sportCrouch(state, ph, amp);
  }
  if (state === STATE.KEEPER) return k > 1.5 ? -0.12 + 0.04 * Math.sin(ph) : k > 0.5 ? -0.75 : -0.8;
  if (state === STATE.SAVE) {
    // stranou nad hlavu, uprostřed přímo k výšce míče
    const go = saveGo(ph), h = saveHeight(amp), low = 1 - smooth01(h * 1.8);
    const reach = -Math.min(2.8, Math.max(0.55, 0.45 + 2 * h)) - 0.3 * low, target = reach + (-2.8 - reach) * Math.abs(saveSide(amp));
    return k > 1.5 ? -0.12 * (1 - go) : k > 0.5 ? -0.75 + 0.6 * go : -0.8 + (target + 0.8) * go;
  }
  if (state === STATE.DEFEND) return k > 1.5 ? -0.75 : k > 0.5 ? -0.7 : -0.95;
  if (state === STATE.CHEER) return k > 1.5 ? 0.12 : k > 0.5 ? -0.35 : -2.7 + 0.16 * Math.sin(ph * 2 + limb);
  return k > 1.5 ? 0 : k > 0.5 ? -0.25 : -1.02;
}

/** pivoty jednoho těla: výšky (a hloubky z) ramene, loktu, kyčle a kolena; rozměry paže pro tleskání */
export interface Pivots {
  shoulderY: number; shoulderZ: number; elbowY: number; elbowZ: number; hipY: number; kneeY: number;
  shoulderX: number; armTilt: number; armR: number; upperArm: number; forearm: number; handLen: number;
  hipX: number; legR: number;
}

/**
 * Tabulka pivotů: na tělo 5 × vec4 (levá paže, pravá paže, levá noha, pravá noha: (kořen y, kořen z, střed y,
 * střed z) = rameno/kyčel a loket/koleno; pátý = (x ramene, natočení paží při tlesknutí, x kyčle, natočení stehen ke kolenům u sebe)). Uniform
 * `uPeoplePivots` ve shaderu.
 */
export function pivotTable(bodies: readonly Pivots[]): Float32Array {
  const t = new Float32Array(bodies.length * PIVOTS_PER_ARCH * 4);
  bodies.forEach((p, i) => {
    const arm = [p.shoulderY, p.shoulderZ, p.elbowY, p.elbowZ], leg = [p.hipY, 0, p.kneeY, 0];
    t.set([...arm, ...arm, ...leg, ...leg, p.shoulderX, clapYaw(p), p.hipX, kneesYaw(p)], i * PIVOTS_PER_ARCH * 4);
  });
  return t;
}

/** natočení stehen k sobě, při kterém se kolena sedící v sukni dotknou (rad); stehno je u kolene o něco tenčí než u kyčle */
export const kneesYaw = (p: Pivots): number => Math.asin(Math.max(0, p.hipX - 0.72 * p.legR) / (p.hipY - p.kneeY));

/**
 * Natočení paží dovnitř, při kterém se v póze tleskání dotknou konečky prstů (v polovině tloušťky dlaně od osy
 * těla; dlaně svírají úhel, zápěstí se neotáčí). Ruka visí v ose paže odtažené o `armTilt`; po otočení loktu
 * a ramene jsou konečky vpředu o dz a venku o dx od svislé osy ramene, natočení o úhel y je posune na
 * x = ramenoX + dx·cos y − dz·sin y.
 */
export function clapYaw(p: Pivots): number {
  const reach = p.upperArm + p.forearm + p.handLen - p.armR * 0.1;
  const v = [0, p.shoulderY - reach * Math.cos(p.armTilt), p.shoulderZ];
  rot(v, p.elbowY, p.elbowZ, stateAngle(STATE.CLAP, 0, 1, 0, 1, 0));
  rot(v, p.shoulderY, p.shoulderZ, stateAngle(STATE.CLAP, 0, 0, 0, 1, 0));
  const dx = reach * Math.sin(p.armTilt), dz = v[2] - p.shoulderZ;
  const target = p.armR * 0.45;
  const r = Math.hypot(dx, dz);
  return Math.acos(Math.min(1, Math.max(-1, (target - p.shoulderX) / r))) - Math.atan2(dz, dx);
}

/** kód kloubu → tělo, kloub, končetina 0–3 (−1 pro pevnou část), zda jde o spodní článek a o celou končetinu */
export function decodeJoint(code: number): { arch: number; joint: number; limb: number; lower: boolean; whole: boolean } {
  const c = Math.round(code);
  const arch = Math.floor(c / JOINT_STRIDE), joint = c - arch * JOINT_STRIDE;
  const whole = joint > 8;
  const limb = joint === 0 ? -1 : whole ? joint - 9 : (joint - 1) >> 1;
  return { arch, joint, limb, lower: joint > 0 && !whole && ((joint - 1) & 1) === 1, whole };
}

/** poměry nohy ve výškách kyčle (průměr dospělého a dítěte, odchylka milimetry): stehno, holeň, kotník nad podrážkou, špička a pata od kotníku */
const LEG = { thigh: 0.448, shin: 0.467, ankle: 0.085, toe: 0.232, heel: -0.076 } as const;
/**
 * Krok ve výškách kyčle: `half` podíl čtvrtiny cyklu, po který je noha na zemi před tělem i za ním, `shift` posun opory dozadu, `strike` zvednutá špička
 * při došlapu a `push` zvednutá pata při odrazu (rad) od části opory `pushAt`; pánev klesne o `low` a mezi oporami ještě o `bob`,
 * noha se ve švihu zvedne nad zem o `lift` a pata k hýždím o `kick`.
 */
interface Gait { half: number; shift: number; strike: number; push: number; pushAt: number; low: number; bob: number; lift: number; kick: number }
const WALK_GAIT: Gait = { half: 1, shift: -0.075, strike: 0.28, push: 0.62, pushAt: 0.25, low: 0.006, bob: 0.05, lift: 0.02, kick: 0 };
const RUN_GAIT: Gait = { half: 0.55, shift: -0.06, strike: 0.12, push: 0.85, pushAt: 0, low: 0.06, bob: -0.035, lift: 0.04, kick: 0.34 };
/** kolikrát je dvojkrok běhu delší než dvojkrok chůze */
const RUN_STRIDE = 1.5;
/** násobek délky dvojkroku (`strideFromHip`) ve stavu; fáze posunutá podle něj drží stojnou botu na místě */
export const gaitStride = (state: number): number => (state === STATE.RUN || state === STATE.DRIBBLE ? RUN_STRIDE : 1);
const hemShare = (state: number): number => (state === STATE.WALK ? 1 : state === STATE.RUN || state === STATE.DRIBBLE ? STRIDE_HEM.run : 0);
const gaitOf = (state: number): Gait | null => (state === STATE.WALK ? WALK_GAIT : state === STATE.RUN || state === STATE.DRIBBLE ? RUN_GAIT : null);
/** svislý pohyb pánve při chůzi a běhu ve výškách kyčle (0 nebo dolů); shodné s `peopleDip` v POSE_GLSL */
export function gaitDip(state: number, phase: number, amp: number): number {
  const g = gaitOf(state), s = Math.sin(phase);
  return g ? -amp * amp * (g.low + g.bob * s * s) : 0;
}
/**
 * Úhel nohy při chůzi a běhu: `k` 0 kyčel, 1 koleno, 3 kotník. Stojná bota se vůči tělu posouvá rovnoměrně (fáze podle dráhy, `strideFromHip`), takže na
 * zemi neklouže: dosedne na patu, položí celou podrážku a odrazí se ze špičky. Kyčel a koleno k ní nohu dovedou. Shodné s `peopleStep` v POSE_GLSL.
 */
function stepAngle(state: number, right: number, k: number, phase: number, amp: number): number {
  const g = gaitOf(state)!, p = phase + right * Math.PI, u = p - 6.28318530717959 * Math.floor((p + 3.14159265358979) / 6.28318530717959);
  const edge = 1.5707963267949 * g.half, reach = Math.sin(WALK_HIP * amp) * g.half * gaitStride(state), t = u / edge;
  const ankleZ = (tilt: number, at: number) => { const pivot = tilt > 0 ? LEG.toe : LEG.heel; return g.shift * amp + at + pivot + LEG.ankle * Math.sin(tilt) - pivot * Math.cos(tilt); };
  let tilt: number, z: number, up = 0;
  if (Math.abs(t) <= 1) {
    tilt = amp * (g.push * smooth01((t - g.pushAt) / (1 - g.pushAt)) - g.strike * (1 - smooth01((t + 1) / 0.5)));
    z = ankleZ(tilt, -reach * t);
  } else {
    const q = ((u > 0 ? u : u + 6.28318530717959) - edge) / (6.28318530717959 - 2 * edge), w = Math.sin(3.14159265358979 * q);
    tilt = amp * (g.push * (1 - smooth01(q / 0.5)) - g.strike * smooth01((q - 0.45) / 0.55));
    const from = ankleZ(amp * g.push, -reach);
    z = from + (ankleZ(-amp * g.strike, reach) - from) * smooth01(q);
    up = amp * (g.lift * w + g.kick * w * w * (1 - q));
  }
  const y = 1 + gaitDip(state, phase, amp) - up - LEG.ankle * Math.cos(tilt) - (tilt > 0 ? LEG.toe : LEG.heel) * Math.sin(tilt);
  const r = Math.min(LEG.thigh + LEG.shin, Math.sqrt(y * y + z * z));
  const c = Math.min(1, Math.max(-1, (r * r - LEG.thigh * LEG.thigh - LEG.shin * LEG.shin) / (2 * LEG.thigh * LEG.shin))), knee = Math.acos(c);
  if (k === 1) return knee;
  const hip = Math.atan2(0 - z, y) - Math.atan2(LEG.shin * Math.sqrt(1 - c * c), LEG.thigh + LEG.shin * c);
  return k > 1.5 ? tilt - hip - knee : hip;
}

/**
 * Úhel kloubu při chůzi v radiánech. `limb` 0/1 = levá/pravá paže, 2/3 = levá/pravá noha; `lower` = loket/koleno.
 * `phase` = fáze kroku (2π = dvojkrok), `amp` = 0 stání, 1 chůze. Kladný úhel kyčle = noha vzad, kladný úhel kolena
 * = ohnutí; záporný úhel ramene = paže vpřed, záporný úhel loktu = předloktí vpřed. Pravá strana je posunutá o π,
 * paže jdou proti noze téže strany. Shodné se `stateAngle(STATE.WALK, …)`.
 */
export function limbAngle(limb: number, lower: boolean, phase: number, amp: number): number {
  return stateAngle(STATE.WALK, limb, lower ? 1 : 0, phase, amp, 0);
}

const clampThrow = (p: number) => Math.min(1, Math.max(0, p));

/**
 * Úhel kloubu `k` (0 kořen, 1 střed, 2 natočení dovnitř, 3 kotník) končetiny `limb` ve stavu `state`. `phase` = fáze kroku
 * (chůze, běh) nebo čas stavu (ostatní), `amp` = amplituda chůze a běhu 0–1, `clap` = natočení paží při tlesknutí
 * (pátý řádek tabulky pivotů). Musí odpovídat `peopleStateAngle` v POSE_GLSL (test to ověřuje překladem GLSL).
 */
export function stateAngle(state: number, limb: number, k: number, phase: number, amp: number, clap: number): number {
  if (k > 2.5 && !gaitOf(state) && state !== STATE.SWIM) return 0;
  if (state > 19.5 && state !== STATE.DRIBBLE) return sportAngle(state, limb, k, phase, amp);
  const right = limb === 1 || limb === 3 ? 1 : 0;
  const p = phase + right * Math.PI;
  const s = Math.sin(p);
  const c = Math.cos(p);
  if (state === STATE.FALL || state === STATE.GETUP) {
    const w = Math.min(1, Math.max(0, Math.abs(phase)));
    const bend = Math.sin(Math.PI * w) * (state === STATE.GETUP ? 0.94 : 0.62);
    if (limb < 2) {
      if (k > 1.5) return (limb === 0 ? -1 : 1) * 0.32 * w;
      return k > 0.5 ? -0.46 * w - 0.58 * bend : -0.38 * w - 0.82 * bend;
    }
    const curl = bend * (limb === 2 ? 1 : 0.72);
    return k > 0.5 ? 0.42 * w + 1.08 * curl : -0.19 * w - 0.98 * curl;
  }
  if (limb >= 2) {
    if (gaitOf(state) && k !== 2) return stepAngle(state, right, k, phase, amp);
    if (k > 1.5) return 0;
    if (state === STATE.STUMBLE) {
      if (k > 0.5) return 0.2 + 0.26 * Math.max(0, Math.sin(p * 1.4));
      return 0.28 * Math.sin(p * 1.4);
    }
    if (state === STATE.SIT || state === STATE.DRIVE) {
      const legs = state === STATE.SIT && amp < -1 && amp > -5 ? amp + SIT_LEGS : 0;
      if (k > 0.5) return 1.5 - legs;
      return legs - 1.5;
    }
    if (state === STATE.DOWN) {
      if (k > 0.5) return 0.72;
      return limb === 2 ? -0.38 : -0.18;
    }
    if (state === STATE.BEND) return bendDepth(phase) * (k > 0.5 ? BEND_ANGLES.knee : -BEND_ANGLES.thigh);
    if (state === STATE.LISTEN && limb === 3) return k > 0.5 ? 0.3 : -0.2;
    if (state === STATE.WAIT && limb === 3) {
      if (k > 0.5) return 0.16;
      return -0.08;
    }
    if (k > 0.5) return 0.03;
    return 0;
  }
  if (state === STATE.WALK) {
    if (k > 1.5) return 0;
    if (k > 0.5) return -(0.12 + 0.3 * amp * Math.max(0, s));
    return -0.35 * amp * s;
  }
  if (state === STATE.RUN) {
    if (k > 1.5) return 0.1 * amp;
    if (k > 0.5) return -(0.25 + amp * (1.05 + 0.2 * Math.max(0, s)));
    return -0.55 * amp * s - 0.12 * amp;
  }
  if (state === STATE.DRIBBLE) {
    if (k > 1.5) return -0.5;
    if (k > 0.5) return -(0.55 + 0.2 * amp * Math.max(0, s));
    return -0.4 * amp * s - 0.35;
  }
  if (state === STATE.STUMBLE) {
    if (k > 1.5) return 0;
    if (k > 0.5) return -1.05 - 0.15 * Math.sin(p * 1.7);
    const side = limb === 0 ? -1 : 1;
    return side * (0.62 + 0.24 * Math.sin(p * 1.5));
  }
  if (state === STATE.DRIVE) {
    if (k > 1.5) return 0.32;
    if (k > 0.5) return -1.05;
    return -0.78;
  }
  if (state === STATE.SIT) {
    if (k > 1.5) return 0.35;
    if (k > 0.5) return -0.89 + (amp < -1 && amp > -5 ? amp + SIT_LEGS : 0);
    return -0.21 - 0.01 * Math.sin(phase);
  }
  if (state === STATE.DOWN) {
    if (k > 1.5) return limb === 0 ? 0.15 : -0.15;
    if (k > 0.5) return -0.95;
    return -0.52;
  }
  if (state === STATE.PUNCH) {
    if (limb === 0) return k > 1.5 ? 0.1 : k > 0.5 ? -1.05 : -0.5;
    if (limb === 1) {
      const c = (((phase % TAU) + TAU) % TAU) / TAU;
      if (c < 0.22) {
        const t = c / 0.22;
        return k > 1.5 ? -0.04 : k > 0.5 ? -1.05 - 0.4 * t : -0.5 + 0.38 * t;
      }
      if (c < 0.48) {
        const t = (c - 0.22) / 0.26;
        return k > 1.5 ? -0.04 : k > 0.5 ? -1.45 + 1.35 * t : -0.12 - 1.25 * t;
      }
      const t = Math.min(1, (c - 0.48) / 0.3);
      return k > 1.5 ? -0.04 : k > 0.5 ? -0.1 - 0.95 * t : -1.37 + 0.87 * t;
    }
  }
  if (state === STATE.STARTLE) return k > 1.5 ? 0 : k > 0.5 ? startleElbow : startleShoulder;
  if (state === STATE.WAVE && limb === 1) return k > 1.5 ? 0.32 * Math.sin(phase) : k > 0.5 ? -0.75 : -2.05;
  if (state === STATE.THROW && limb === 1) {
    // Fázi 0–1 určuje hra podle odhodu (0,55 = koule opouští ruku).
    const flick = clampThrow((phase - 0.30) / 0.25);
    return k > 1.5 ? -0.24 + 0.21 * flick : k > 0.5 ? -1.60 + 1.40 * flick : -2.95 + 1.55 * flick;
  }
  if (state === STATE.POINT && limb === 0) return k > 1.5 ? 0 : k > 0.5 ? pointElbow : pointShoulder;
  if (state === STATE.CLAP) {
    if (k > 1.5) return clap * (0.55 + 0.45 * Math.cos(phase));
    if (k > 0.5) return -1.2;
    return -0.62;
  }
  if (state === STATE.TALK) {
    const lift = talkLift(phase, limb === 1);
    if (k > 1.5) return lift * (0.1 + 0.3 * Math.sin(phase * 5));
    if (k > 0.5) return -0.14 - lift * (1.3 + 0.24 * Math.sin(phase * 13));
    return -0.03 - lift * (0.3 + 0.1 * Math.sin(phase * 8));
  }
  if (state === STATE.FOLDED) {
    if (k > 1.5) return limb === 0 ? 1.0 : 0.9;
    if (k > 0.5) return -1.6 - 0.02 * Math.sin(phase);
    return limb === 0 ? -0.36 : -0.24;
  }
  if (state === STATE.BEND) {
    const w = bendDepth(phase);
    if (k > 1.5) return 0;
    if (k > 0.5) return -0.14 - w * (limb === 0 ? BEND_ANGLES.elbow : 0.05);
    return -0.03 - w * (limb === 0 ? BEND_ANGLES.left : BEND_ANGLES.right);
  }
  if (k > 1.5) return 0;
  if (k > 0.5) return -0.14;
  return -0.03 - 0.025 * Math.sin(phase);
}

/** úhel při prolnutí dvou stavů (`t` = 0 předchozí, 1 aktuální); shodné s `peopleBlend` v POSE_GLSL */
export function blendAngle(prev: number, cur: number, t: number, limb: number, k: number, phase: number, amp: number, clap: number): number {
  if (t > 0.999) return stateAngle(cur, limb, k, phase, amp, clap);
  const a = stateAngle(prev, limb, k, phase, amp, clap);
  const b = stateAngle(cur, limb, k, phase, amp, clap);
  return a + (b - a) * t;
}

/** míra sezení při prolnutí (0 stojí, 1 sedí) */
export function blendSit(prev: number, cur: number, t: number): number {
  const seated = (state: number) => state === STATE.SIT || state === STATE.DRIVE || state === STATE.LIE;
  return (seated(prev) ? 1 - t : 0) + (seated(cur) ? t : 0);
}

/** Předklon celého těla během krátkého zakolísání; stejný vzorec se používá v CPU póze i vertex shaderu. */
export function stumbleLean(prev: number, cur: number, t: number, phase: number): number {
  const blend = (prev === STATE.STUMBLE ? 1 - t : 0) + (cur === STATE.STUMBLE ? t : 0);
  return blend * (0.26 + 0.08 * Math.sin(phase * 1.1));
}

/** Natočení celého těla kolem pánve: pády se sklápějí na bok a při vstávání plynule narovnají. */
export function bodyLean(prev: number, cur: number, t: number, phase: number): number {
  const leanFor = (state: number) => state === STATE.FALL || state === STATE.GETUP
    ? Math.max(-1, Math.min(1, phase)) * Math.PI / 2
    : state === STATE.STUMBLE ? 0.26 + 0.08 * Math.sin(phase * 1.1) : 0;
  if (t > 0.999) return leanFor(cur);
  return leanFor(prev) * (1 - t) + leanFor(cur) * t;
}

/** míra předklonu BEND při prolnutí stavů */
export function bendWeight(prev: number, cur: number, t: number, phase: number): number {
  return ((prev === STATE.BEND ? 1 - t : 0) + (cur === STATE.BEND ? t : 0)) * bendDepth(phase);
}

/** Pod trupem při lehu posune těžiště dolů k zemi; návrat tuto změnu vrací ve stejné míře. */
export function bodyDrop(prev: number, cur: number, t: number, phase: number): number {
  const weight = (state: number) => state === STATE.FALL || state === STATE.GETUP
    ? Math.min(1, Math.max(0, Math.abs(phase))) : 0;
  return weight(prev) * (1 - t) + weight(cur) * t;
}

/** úhly chůze všech kloubů (pořadí končetina × [kořen, střed]) do `out` */
export function walkAngles(phase: number, amp: number, out: Float64Array | Float32Array | number[] = new Float64Array(POSE_ANGLES)): Float64Array | Float32Array | number[] {
  for (let limb = 0; limb < 4; limb++) {
    out[limb * 2] = limbAngle(limb, false, phase, amp);
    out[limb * 2 + 1] = limbAngle(limb, true, phase, amp);
  }
  return out;
}

/** úhly [kořen, střed] jedné končetiny (kompatibilita s prototypem C0) */
export function limbAngles(limb: number, phase: number, amp: number, out: number[] = [0, 0]): number[] {
  out[0] = limbAngle(limb, false, phase, amp);
  out[1] = limbAngle(limb, true, phase, amp);
  return out;
}

/**
 * Póza postavy pro CPU: chůze (`phase`, `amp`), stav s volitelným prolnutím z předchozího stavu (shodně se shaderem),
 * nebo pevné parametry (sochy, diváci s rukama nahoře): `angles` = 8 úhlů kloubů (končetina × [kořen, střed]),
 * volitelně až `POSE_PARAMS` parametrů.
 */
export type Pose =
  | { phase: number; amp: number }
  | { state: number; phase?: number; amp?: number; prev?: number; blend?: number; hold?: boolean; carry?: boolean; link?: number; stance?: Stance }
  | { angles: ArrayLike<number> };

/**
 * Postoje stojících: [posun boků k levé noze (m), natočení trupu, natočení hlavy, náklon ramen proti bokům (rad)].
 * Chodidla zůstávají na místě, posun roste od země ke kyčli. Varianta 0 je rovný stoj.
 */
export const STANCES: readonly (readonly [shift: number, turn: number, head: number, roll: number])[] = [[0, 0, 0, 0], [0.05, -0.16, 0.43, 0.06], [-0.045, 0.14, -0.3, -0.055], [0.035, 0.2, 0.15, 0.045]];
/** klidová paže: [zdvih v rameni (kladně dozadu), natočení dovnitř, ohnutí lokte (záporně vpřed)] (rad) */
type Arm = readonly [pitch: number, yaw: number, elbow: number];
/** polohy paží stojících [levá, pravá]; `null` = paže visí jako dřív */
export const ARMS: readonly (readonly [Arm | null, Arm | null])[] = [
  [null, null],
  [null, [-0.12, 0.12, -0.85]], // jedna paže víc ohnutá
  [[-0.08, 0.6, -0.4], [-0.08, 0.6, -0.4]], // ruce před tělem
  [[0.13, 1.03, -1.2], null], // předloktí přes břicho
  [[-0.06, 0, -0.5], [0.24, -0.08, -0.22]], // volně, každá jinak
];
/** nejslabší síla postoje dospělého; pod ní (děti a senioři) jdou paže do polohy jen zčásti */
const FULL_ARMS = 0.65;
/** ohnutí kolene odlehčené nohy (rad) při plné síle postoje */
export const KNEE_BEND = 0.3;
/** postoj jedné postavy: [varianta `STANCES`, varianta `ARMS`, síla 0–1, síla pokrčení kolene 0–1] */
export type Stance = ArrayLike<number>;
export const NO_STANCE: Stance = [0, 0, 0, 0];
/**
 * Postoj z neměnných rysů postavy (barva kůže a vlasů, výška): při každém načtení stejný. Děti a senioři stojí mírněji
 * (`gain`), pod dlouhým kabátem nebo sukní se koleno krčí jen málo (`knee`), aby z nich nevystoupilo.
 */
export function stanceVariant(skin: number, hair: number, scale: number, gain = 1, knee = 1, out: number[] = [0, 0, 0, 0]): number[] {
  const h = Math.imul(Math.imul(Math.imul(skin ^ 0x811c9dc5, 0x01000193) ^ hair, 0x01000193) ^ Math.round(scale * 1e4), 0x5bd1e995) >>> 0;
  out[0] = (h >>> 16) % STANCES.length;
  out[1] = (h >>> 5) % ARMS.length;
  // jen část lidí naplno
  out[2] = gain * (0.65 + 0.175 * ((h >>> 11) % 3));
  out[3] = knee;
  return out;
}
/** váha stavů, ve kterých se natáčí trup a mění paže a kolena: stoj, čekání a založené ruce (paže jen bez nich) */
const turning = (state: number) => state === STATE.STAND || state === STATE.WAIT || state === STATE.FOLDED;
/**
 * Postoj při prolnutí stavů: [posun, trup, hlava, ramena, koleno (rad), číslo pokrčené nohy, váha paží]. Boky přenese
 * každý, kdo stojí na místě; trup a hlavu natočí jen stoj, čekání a založené ruce, aby se u řeči a poslechu neuhnul
 * pohled. Při čekání a poslechu je volná pravá noha, váha je vlevo.
 */
export function stancePose(stance: Stance, prev: number, cur: number, t: number, out: number[] = [0, 0, 0, 0, 0, 3, 0]): number[] {
  const [shift, turn, head, roll] = STANCES[stance[0]] ?? STANCES[0], gain = stance[2];
  let turns = 0;
  for (let i = 0; i < 7; i++) out[i] = 0;
  for (let i = 0; i < 2; i++) {
    const state = i ? cur : prev, w = i ? t : 1 - t;
    if (!turning(state) && state !== STATE.TALK && state !== STATE.LISTEN) continue;
    const side = state === STATE.WAIT || state === STATE.LISTEN ? Math.abs(shift) : shift;
    out[0] += w * side * gain;
    if (turning(state)) { turns += w; out[1] += w * turn * gain; out[2] += w * head * gain; out[3] += w * roll * gain * (side < 0 === shift < 0 ? 1 : -1); }
    if (state === STATE.STAND || state === STATE.WAIT) out[6] += w;
  }
  out[6] *= Math.min(1, gain / FULL_ARMS);
  out[4] = KNEE_BEND * turns * stance[3] * Math.min(1, Math.abs(out[0]) / 0.03);
  out[5] = out[0] < 0 ? 2 : 3;
  return out;
}
const _stance = [0, 0, 0, 0, 0, 3, 0];
/** krk, od kterého se natáčí hlava: začátek a délka přechodu v násobcích výšky ramene */
const NECK = { from: 1.03, span: 0.04 } as const;

/** postoj (`stancePose`) na bodu už postavené pózy těla `body`: stejně pro vrchol i pro úchop ruky; shodné s `peopleStance` v POSE_GLSL */
export function stancePoint(table: ArrayLike<number>, body: number, shift: number, turn: number, head: number, roll: number, p: number[], n?: number[]): void {
  const hip = table[(body * PIVOTS_PER_ARCH + 2) * 4], shoulder = table[body * PIVOTS_PER_ARCH * 4], up = smooth01((p[1] - hip) / (shoulder - hip));
  const angle = turn * up + head * smooth01((p[1] - shoulder * NECK.from) / (shoulder * NECK.span)), tilt = roll * up;
  // ramena se nakloní proti bokům (kolem kyčle), pak se celé posune a natočí
  const x = p[0], y = p[1] - hip, c = Math.cos(tilt), s = Math.sin(tilt);
  p[0] = x * c - y * s + shift * Math.min(1, Math.max(0, p[1] / hip));
  p[1] = hip + x * s + y * c;
  rotXZ(p, shift, 0, angle);
  if (n) { rotXY(n, 0, tilt); rotXZ(n, 0, 0, angle); }
}

/** parametry pózy těla `body` (natočení paží při tleskání je z tabulky) do `out` */
export function poseParams(table: ArrayLike<number>, body: number, pose: Pose, out: Float64Array | number[] = new Float64Array(POSE_PARAMS)): Float64Array | number[] {
  if ('angles' in pose) {
    for (let i = 0; i < POSE_PARAMS; i++) out[i] = i < pose.angles.length ? pose.angles[i] : 0;
    return out;
  }
  const st = 'state' in pose ? pose : { state: STATE.WALK as number, phase: pose.phase, amp: pose.amp };
  const cur = st.state, prev = st.prev ?? cur, t = st.blend ?? 1, ph = st.phase ?? 0, amp = st.amp ?? 0;
  const clap = table[(body * PIVOTS_PER_ARCH + 4) * 4 + 1], splay = rideSplay(table[(body * PIVOTS_PER_ARCH + 2) * 4]);
  const ride = (prev === STATE.RIDE ? 1 - t : 0) + (cur === STATE.RIDE ? t : 0), inward = RIDE.yaw + RIDE.wide * table[(body * PIVOTS_PER_ARCH + 4) * 4];
  for (let limb = 0; limb < 4; limb++) {
    out[limb * 2] = blendAngle(prev, cur, t, limb, 0, ph, amp, clap);
    out[limb * 2 + 1] = blendAngle(prev, cur, t, limb, 1, ph, amp, clap);
    out[8 + limb] = limb < 2 ? blendAngle(prev, cur, t, limb, 2, ph, amp, clap) + ride * inward
      : (prev === STATE.SKATE ? (1 - t) * skateAngle(limb, 2, ph, amp) : 0) + (cur === STATE.SKATE ? t * skateAngle(limb, 2, ph, amp) : 0) + ride * splay;
  }
  if ('carry' in st && st.carry) { out[2] = CARRY_ANGLES[0]; out[3] = CARRY_ANGLES[1]; out[9] = CARRY_ANGLES[2]; }
  else if ('hold' in st && st.hold) { out[2] = HOLD_ANGLES[0]; out[3] = HOLD_ANGLES[1]; out[9] = HOLD_ANGLES[2]; }
  const link = 'link' in st ? st.link ?? 0 : 0, limb = link > 2 ? 1 : 0;
  if (link && !(limb === 1 && (('carry' in st && st.carry) || ('hold' in st && st.hold)))) {
    out[limb * 2] = linkAngle(link, limb, 0)!; out[limb * 2 + 1] = linkAngle(link, limb, 1)!; out[8 + limb] = linkAngle(link, limb, 2)!;
  }
  out[12] = blendSit(prev, cur, t);
  out[27] = cur === STATE.SIT && amp > -1 ? Math.min(amp, 0) : 0;
  out[26] = link || st.hold || st.carry ? 0 : (prev === STATE.SIT ? 1 - t : 0) + (cur === STATE.SIT ? t : 0);
  out[13] = bodyLean(prev, cur, t, ph);
  const drop = bodyDrop(prev, cur, t, ph);
  out[14] = (prev === STATE.DOWN ? 1 - t : 0) + (cur === STATE.DOWN ? t : 0);
  out[15] = drop;
  out[16] = bendWeight(prev, cur, t, ph);
  out[17] = 0; out[18] = 0; out[19] = 0;
  out[20] = out[12];
  for (const [state, w] of [[prev, 1 - t], [cur, t]]) {
    if (state < 19.5 || w <= 0) continue;
    out[17] += w * sportTip(state, ph, amp); out[18] += w * sportRoll(state, ph, amp);
    // pokrčené nohy stáhnou pánev dolů o tolik, aby chodidla zůstala na zemi
    out[19] += w * (sportLift(state, ph, amp) - sportSink(sportCrouch(state, ph, amp)));
  }
  out[19] += (1 - t) * gaitDip(prev, ph, amp) + t * gaitDip(cur, ph, amp);
  const swim = (prev === STATE.SWIM ? 1 - t : 0) + (cur === STATE.SWIM ? t : 0);
  out[23] = swim && swim * swimAngle(2, 2, ph, amp); out[24] = swim && swim * swimAngle(3, 2, ph, amp); out[25] = swim && swim * swimHead(ph, amp);
  for (const limb of [2, 3]) out[19 + limb] = blendAngle(prev, cur, t, limb, 3, ph, amp, clap);
  out[28] = hemShare(prev) * (1 - t) + hemShare(cur) * t;
  const stance = 'stance' in st ? st.stance ?? NO_STANCE : NO_STANCE;
  const [shift, turn, head, roll, bend, free, arms] = stancePose(stance, prev, cur, t, _stance);
  out[29] = shift; out[30] = turn; out[31] = head; out[32] = roll;
  // kdo něco drží nebo někoho vede za ruku, má paže beze změny
  if (arms && !link && !('hold' in st && st.hold) && !('carry' in st && st.carry)) for (let side = 0; side < 2; side++) {
    const to = ARMS[stance[1]]?.[side];
    if (!to) continue;
    // natočení kvůli jízdě se k postoji přičítá, stejně jako v shaderu
    out[side * 2] += (to[0] - out[side * 2]) * arms; out[8 + side] += (to[1] - (out[8 + side] - ride * inward)) * arms; out[side * 2 + 1] += (to[2] - out[side * 2 + 1]) * arms;
  }
  out[33] = bend; out[34] = free;
  return out;
}

/**
 * CPU póza jednoho vrcholu z parametrů pózy (`POSE_PARAMS`; kratší pole = chybějící parametry 0): `p` a `n` se
 * přepíší. Pro sochy, statické diváky a testy; shodné s `peoplePose` v POSE_GLSL.
 */
export function poseVertexAngles(table: ArrayLike<number>, code: number, params: ArrayLike<number>, p: number[], n: number[]): void {
  const { arch, joint, limb, lower, whole } = decodeJoint(code);
  const at = (i: number) => (i < params.length ? params[i] : 0);
  const lg = (arch * PIVOTS_PER_ARCH + 2) * 4;
  const drop = at(12) * (table[lg] - table[lg + 2]);
  // odlehčená noha: koleno vpřed, kyčel a kotník o polovinu, takže chodidlo zůstane pod kyčlí
  const knee = limb === at(34) ? at(33) : 0;
  if (joint !== 0) {
    const o = (arch * PIVOTS_PER_ARCH + limb) * 4;
    if (lower) {
      const extra = code - Math.round(code);
      if (limb > 1 && (extra > 0.3 || (extra > 0.1 && extra < 0.2))) {
        const foot = at(19 + limb) - knee / 2;
        rot(p, LEG.ankle * table[o], 0, foot);
        rot(n, 0, 0, foot);
      }
      let b = at(limb * 2 + 1) + knee;
      if (limb < 2 && at(26)) {
        // Otočení předloktí kolem loktu před ohnutím. V klidu se paže odklání od trupu o 0,10 až 0,13 rad.
        const side = limb === 0 ? 1 : -1, twist = -side * 1.35 * at(26);
        const elbow = table[(arch * PIVOTS_PER_ARCH + 4) * 4] + 0.115 * (table[o] - table[o + 2]);
        rotXZ(p, side * elbow, 0, twist);
        rotXZ(n, 0, 0, twist);
        // U kratších paží je loket dál nad klínem, předloktí musí mířit strměji dolů.
        b += at(26) * 0.9 * ((table[o + 2] - table[lg]) / (table[o] - table[o + 2]) - 0.63);
      }
      rot(p, table[o + 2], table[o + 3], b);
      rot(n, 0, 0, b);
    }
    let a = at(limb * 2) - knee / 2;
    if (whole) a = a + WHOLE_MID * (at(limb * 2 + 1) + knee);
    rot(p, table[o], table[o + 1], a);
    rot(n, 0, 0, a);
    if (limb < 2) {
      const side = limb === 0 ? -1 : 1;
      const y = at(8 + limb);
      const ex = (arch * PIVOTS_PER_ARCH + 4) * 4;
      rotXZ(p, -side * table[ex], 0, side * y);
      rotXZ(n, 0, 0, side * y);
    } else if (at(8 + limb)) {
      const splay = limb === 2 ? at(8 + limb) : -at(8 + limb);
      rotXY(p, table[lg], splay);
      rotXY(n, 0, splay);
    }
    if (limb > 1 && at(21 + limb)) {
      // plavec leží: nohy se rozevírají kolem svislé osy těla
      const side = limb === 2 ? 1 : -1, open = -side * at(21 + limb);
      rotXZ(p, side * table[(arch * PIVOTS_PER_ARCH + 4) * 4 + 2], 0, open);
      rotXZ(n, 0, 0, open);
    }
    if (code - Math.round(code) > 0.2 && at(12)) {
      // v sukni kolena u sebe: stehno se stočí, holeň s ním jen popojede, aby chodidla mířila rovně
      const ex = (arch * PIVOTS_PER_ARCH + 4) * 4, side = limb === 2 ? 1 : -1, yaw = at(12) * table[ex + 3];
      if (lower) {
        const knee = -(table[lg] - table[lg + 2]) * Math.sin(at(limb * 2));
        p[0] -= side * knee * Math.sin(yaw);
        p[2] -= knee * (1 - Math.cos(yaw));
      } else {
        rotXZ(p, side * table[ex + 2], 0, -side * yaw);
        rotXZ(n, 0, 0, -side * yaw);
      }
    }
  }
  // o zkrácení nohy klesne celá, chodidlo tak zůstane na zemi
  if (knee && !whole) {
    const thigh = at(limb * 2), shin = thigh + at(limb * 2 + 1);
    p[1] -= (table[lg] - table[lg + 2]) * (Math.cos(thigh) - Math.cos(thigh - knee / 2)) + table[lg + 2] * (Math.cos(shin) - Math.cos(shin + knee / 2));
  }
  const bend = at(16);
  if (bend) {
    const thigh = BEND_ANGLES.thigh * bend, shin = (BEND_ANGLES.knee - BEND_ANGLES.thigh) * bend;
    const T = table[lg] - table[lg + 2], S = table[lg + 2];
    if (limb < 2) {
      // sukně a spodek kabátu jdou pod pánví dopředu se stehny
      const hem = joint === 0 ? Math.min(1, Math.max(0, (table[lg] - p[1]) / (0.9 * T))) : 0;
      const lean = bend * (BEND_ANGLES.lean - hem * (BEND_ANGLES.lean + BEND_ANGLES.hem));
      rot(p, table[lg], 0, lean);
      rot(n, 0, 0, lean);
    }
    // pánev klesne a couvne tak, aby špičky zůstaly na místě
    p[1] -= T * (1 - Math.cos(thigh)) + S * (1 - Math.cos(shin)) - 0.35 * S * Math.sin(shin);
    p[2] -= T * Math.sin(thigh) - S * Math.sin(shin);
  }
  if (joint === 0 && at(28)) {
    const depth = (table[lg] - p[1]) / (table[lg] - table[lg + 2]);
    const w = at(28) * Math.min(1, Math.max(0, (depth - STRIDE_HEM.from) / STRIDE_HEM.span));
    if (w) {
      // levé stehno (končetina 2) je na straně +x; uprostřed průměr obou
      const side = Math.min(1, Math.max(-1, p[0] / table[(arch * PIVOTS_PER_ARCH + 4) * 4 + 2]));
      const left = at(4), right = at(6), swing = w * (right + (left - right) * (0.5 + 0.5 * side));
      rot(p, table[lg], 0, swing);
      rot(n, 0, 0, swing);
    }
  }
  const under = joint === 0 && at(20) ? (table[lg] - p[1]) / (table[lg] - table[lg + 2]) : -1;
  const lap = at(20) * Math.min(1, Math.max(0, under / LAP.from)), fold = at(20) * Math.min(1, Math.max(0, under / LAP.edge + 1));
  const front = fold ? Math.min(1, Math.max(0, p[2] / (LAP.front * (table[lg] - table[lg + 2])))) : 0;
  const tip = at(17);
  if (at(25) && joint === 0) {
    // hlava plavce se zaklání proti trupu, krk se ohne plynule
    const neck = SWIM_NECK * table[lg - 8], up = -at(25) * smooth01((p[1] - neck) / (SWIM_BEND * table[lg - 8]));
    rot(p, neck, 0, up);
    rot(n, 0, 0, up);
  }
  if (tip && limb < 2) {
    // sukně a spodek kabátu se s trupem nepředklání
    const lean = joint === 0 ? tip * (1 - Math.min(1, Math.max(0, (table[lg] - p[1]) / (0.9 * (table[lg] - table[lg + 2]))))) : tip;
    rot(p, table[lg], 0, lean);
    rot(n, 0, 0, lean);
  }
  if (fold) {
    const T = table[lg] - table[lg + 2];
    const skirt = code - Math.round(code) > 0.2 ? lap : 0;
    const over = LAP.over - skirt * (HEM.drop + HEM.dip * Math.max(0, 1 - Math.abs(p[0]) / (HEM.mid * T)));
    p[0] *= 1 - HEM.slim * skirt;
    p[2] *= 1 - (1 - LAP.flat) * lap - HEM.flat * skirt;
    rot(p, table[lg], 0, -LAP.turn * lap);
    rot(n, 0, 0, -LAP.turn * lap);
    p[1] += fold * Math.max(0, table[lg] + over * T * front - p[1]);
  }
  p[1] = p[1] - drop;
  // Záklon končí u lopatek, hlava zůstane vzpřímená a nohy na místě.
  if (at(27)) p[2] += at(27) * Math.max(0, Math.min(p[1] - table[lg + 2], 0.44 * table[lg]));
  const roll = at(18);
  if (roll) {
    rotXY(p, table[lg], roll);
    rotXY(n, 0, roll);
  }
  p[1] += at(19) * table[lg];
  rot(p, table[lg], 0, at(13));
  rot(n, 0, 0, at(13));
  const down = at(14);
  if (down) {
    rot(p, 0, 0, 1.42 * down);
    rot(n, 0, 0, 1.42 * down);
    p[1] += 0.17 * down;
  }
  const fall = at(15);
  if (fall) {
    rotXY(p, table[lg], 0.40 * fall);
    rotXY(n, 0, 0.40 * fall);
    p[1] -= fall * table[lg];
  }
  if (at(29) || at(30) || at(31) || at(32)) stancePoint(table, arch, at(29), at(30), at(31), at(32), p, n);
}

/**
 * CPU póza vrcholu ve stavu (s prolnutím z `prev`; `hold` = pravá ruka drží předmět), shodná se shaderem
 * `peoplePose`
 */
export function poseVertexState(table: ArrayLike<number>, code: number, prev: number, cur: number, blend: number, phase: number, amp: number, p: number[], n: number[], hold = false, carry = false, link = 0, stance: Stance = NO_STANCE): void {
  poseParams(table, decodeJoint(code).arch, { state: cur, prev, blend, phase, amp, hold, carry, link, stance }, _par);
  poseVertexAngles(table, code, _par, p, n);
}

/** CPU póza vrcholu při chůzi (shodná se shaderem `peoplePose` ve stavu chůze) */
export function poseVertex(table: ArrayLike<number>, code: number, phase: number, amp: number, p: number[], n: number[]): void {
  poseVertexState(table, code, STATE.WALK, STATE.WALK, 1, phase, amp, p, n);
}
const _par = new Float64Array(POSE_PARAMS);

function rot(v: number[], cy: number, cz: number, a: number): void {
  const c = Math.cos(a), s = Math.sin(a);
  const y = v[1] - cy, z = v[2] - cz;
  v[1] = cy + y * c - z * s;
  v[2] = cz + y * s + z * c;
}

/** otočení v čelní rovině kolem bodu (0, cy) */
function rotXY(v: number[], cy: number, a: number): void {
  const x = v[0], y = v[1] - cy, c = Math.cos(a), s = Math.sin(a);
  v[0] = x * c - y * s;
  v[1] = cy + x * s + y * c;
}

/** otočení kolem svislé osy (x, z) = (cx, cz): x' = cx + dx·cos a + dz·sin a, z' = cz − dx·sin a + dz·cos a */
function rotXZ(v: number[], cx: number, cz: number, a: number): void {
  const c = Math.cos(a), s = Math.sin(a);
  const x = v[0] - cx, z = v[2] - cz;
  v[0] = cx + x * c + z * s;
  v[2] = cz - x * s + z * c;
}

/**
 * Výška sedáku pro tělo `body` v měřítku `scale`. Při sezení klesne kyčel do výšky kolena (chodidla na zemi), spodek
 * stehen je o tloušťku stehna níž (~0,15 výšky kolena).
 */
export function seatHeight(table: ArrayLike<number>, body: number, scale = 1): number {
  return table[(body * PIVOTS_PER_ARCH + 2) * 4 + 2] * 0.85 * scale;
}

/**
 * Sezení ve voze (STATE.SIT) nese v amplitudě kroku buď záklon trupu (−1 až 0), nebo sklon stehen t (rad) jako t − SIT_LEGS:
 * holeně zůstanou svislé, ruce klesnou se stehny a chodidla se dostanou na podlahu i na sedadle vyšším nebo nižším, než je sed postavy.
 */
export const SIT_LEGS = 2;

/** amplituda kyčle při chůzi (rad; `stateAngle`, STATE.WALK) */
export const WALK_HIP = 0.45;

/**
 * Délka dvojkroku (2π fáze), při které chodidlo v opoře stojí: za opěrnou polovinu cyklu se chodidlo vůči kyčli
 * posune o 2 · výška kyčle · sin(WALK_HIP) (úhel kyčle v opoře lineárně od −WALK_HIP do WALK_HIP).
 */
export function strideFromHip(hipY: number, amp = 1): number {
  return 4 * Math.sin(WALK_HIP * amp) * hipY;
}

/** délka dvojkroku podle výšky postavy (kyčel dospělého v 0,51 výšky): dospělý 1,75 m ≈ 1,55 m */
export function strideLength(height: number): number {
  return strideFromHip(0.51 * height);
}

/**
 * Posun fáze po ujeté dráze (fáze podle dráhy, ne času: bez klouzání). `stride` = délka dvojkroku konkrétního těla
 * (`strideFromHip`), jinak odhad z výšky.
 */
export function advancePhase(phase: number, distance: number, height: number, stride = strideLength(height)): number {
  const p = phase + (distance / stride) * Math.PI * 2;
  return p > 1e4 ? p % (Math.PI * 2) : p;
}

/** kdo byl před výběrem v LOD0 (pracovní pole `selectLod`, ať se nealokuje každý snímek) */
let held = new Uint8Array(0);
/**
 * LOD podle 3D vzdálenosti s hysterezí: přechod na hrubší úroveň až za prahem + `hyst`, zpět až pod prahem − `hyst`.
 * Nejvýš `maxLod0` nejbližších postav v LOD0, ostatní z LOD0 spadnou do LOD1. `lod` = předchozí úrovně (255 = nová
 * postava, bez hystereze), přepíše se. Vrací počet postav v LOD0.
 */
export function selectLod(dist: ArrayLike<number>, n: number, lod: Uint8Array, thresholds: readonly number[], hyst: number, maxLod0: number): number {
  const top = thresholds.length;
  let n0 = 0;
  if (held.length < n) held = new Uint8Array(lod.length);
  for (let i = 0; i < n; i++) {
    const d = dist[i];
    let l = lod[i];
    held[i] = l === 0 ? 1 : 0;
    if (l === 255) { l = 0; while (l < top && d >= thresholds[l]) l++; }
    else {
      while (l < top && d > thresholds[l] + hyst) l++;
      while (l > 0 && d < thresholds[l - 1] - hyst) l--;
    }
    lod[i] = l;
    if (l === 0) n0++;
  }
  if (n0 > maxLod0) {
    const near: number[] = [];
    for (let i = 0; i < n; i++) if (lod[i] === 0) near.push(i);
    // kdo už je podrobný, počítá se o `hyst` blíž: dvě postavy na hraně stropu se jinak po snímcích střídají
    const rank = (i: number) => dist[i] - held[i] * hyst;
    near.sort((a, b) => rank(a) - rank(b));
    for (let k = maxLod0; k < near.length; k++) lod[near[k]] = 1;
    n0 = maxLod0;
  }
  return n0;
}

/**
 * Vrhače stínu: nejvýš `maxCount` nejbližších postav do `maxDist` (stínový průchod kreslí i postavy mimo výhled,
 * a v davu by LOD0/LOD1 do 60 m přetáhly strop stínového průchodu). `out[i]` = 1 pro vrhače; vrací jejich počet.
 */
export function selectShadowCasters(dist: ArrayLike<number>, n: number, maxDist: number, maxCount: number, out: Uint8Array): number {
  let c = 0;
  for (let i = 0; i < n; i++) { out[i] = dist[i] < maxDist ? 1 : 0; c += out[i]; }
  if (c > maxCount) {
    const near: number[] = [];
    for (let i = 0; i < n; i++) if (out[i]) near.push(i);
    near.sort((a, b) => dist[a] - dist[b]);
    for (let k = maxCount; k < near.length; k++) out[near[k]] = 0;
    c = maxCount;
  }
  return c;
}

/** sRGB barva 0xRRGGBB → celé číslo přesně uložitelné ve float32 (< 2^24) */
export function packRGB(hex: number): number {
  return hex & 0xffffff;
}

export function unpackRGB(f: number): [number, number, number] {
  const r = Math.floor(f / 65536), g = Math.floor((f - r * 65536) / 256);
  return [r, g, f - r * 65536 - g * 256];
}

/**
 * GLSL shodný se `stateAngle`, `blendAngle` a `poseVertexAngles` (pozice i normála). Potřebuje
 * `uniform vec4 uPeoplePivots[N]`. Psáno ve skalární podmnožině GLSL (jen float, složky vektorů, jedna deklarace
 * na řádek, `int()` jen v indexu), kterou unit test mechanicky přeloží do JS a porovná s CPU pózou; při úpravách ji
 * dodržujte. `sc` = předchozí × STATE_STRIDE + aktuální stav, `t` = prolnutí 0–1.
 */
/** číslo jako literál GLSL float (vždy s desetinnou tečkou) */
function glslNum(x: number): string { const t = String(x); return /[.e]/.test(t) ? t : t + '.0'; }

export const POSE_GLSL = /* glsl */ `
float peopleSmooth(float x) {
  float c = min(1.0, max(0.0, x));
  return c * c * (3.0 - 2.0 * c);
}
float peopleBend(float ph) {
  return peopleSmooth(ph / 0.4) * peopleSmooth((1.0 - ph) / 0.4);
}
float peopleSaveSide(float amp) { return ((amp * 16.0 - floor(amp * 16.0)) / 0.98) * 2.0 - 1.0; }
float peopleSaveHeight(float amp) { return min(1.0, floor(amp * 16.0) / 15.0); }
float peopleKey(float q, float u, float v, float w) {
  if (q < 0.28) return u * peopleSmooth(q / 0.28);
  if (q < 0.5) return u + (v - u) * peopleSmooth((q - 0.28) / 0.22);
  if (q < 0.74) return v + (w - v) * peopleSmooth((q - 0.5) / 0.24);
  return w * (1.0 - peopleSmooth((q - 0.74) / 0.26));
}
float peopleSaveGo(float q) { return peopleSmooth(q / 0.5) * (1.0 - peopleSmooth((q - 0.8) / 0.2)); }
float peopleCrouch(float state, float ph, float amp) {
  if (state == ${glslNum(STATE.KEEPER)}) return 0.55;
  if (state == ${glslNum(STATE.DEFEND)}) return 0.5;
  if (state == ${glslNum(STATE.CHEER)}) return 0.3 * (1.0 - abs(sin(ph)));
  if (state == ${glslNum(STATE.DEJECTED)}) return 0.22;
  if (state == ${glslNum(STATE.HEADER)}) return peopleKey(ph, 0.6, 0.0, 0.15);
  if (state == ${glslNum(STATE.SKATE)}) return 0.2 + 0.1 * amp;
  if (state == ${glslNum(STATE.SAVE)}) return 0.55 + (0.95 * (1.0 - abs(peopleSaveSide(amp))) * (1.0 - peopleSmooth(peopleSaveHeight(amp) * 1.8)) - 0.45) * peopleSaveGo(ph);
  return 0.0;
}
float peopleSink(float c) { return 1.0 - cos(c) - 0.09 * sin(c); }
float peopleStroke(float ph, float a, float b) {
  float u = ph / 6.28318530717959;
  return peopleSmooth((u - floor(u) - a) / (b - a));
}
float peopleBreath(float ph) { return peopleStroke(ph, ${glslNum(STROKE.rise[0])}, ${glslNum(STROKE.rise[1])}) - peopleStroke(ph, ${glslNum(STROKE.sink[0])}, ${glslNum(STROKE.sink[1])}); }
float peopleSwim(float limb, float k, float ph, float amp) {
  if (limb >= 2.0) {
    float draw = peopleStroke(ph, ${glslNum(STROKE.draw[0])}, ${glslNum(STROKE.draw[1])});
    float bent = draw - peopleStroke(ph, ${glslNum(STROKE.kick[0])}, ${glslNum(STROKE.kick[1])});
    if (k > 2.5) return 1.1 - 0.95 * bent;
    if (k > 1.5) return 0.02 + 0.6 * (draw - peopleStroke(ph, ${glslNum(STROKE.close[0])}, ${glslNum(STROKE.close[1])}));
    return k > 0.5 ? 0.08 + 1.36 * bent : 1.5 - 0.68 * bent;
  }
  if (k > 2.5) return 0.0;
  float apart = peopleStroke(ph, ${glslNum(STROKE.out[0])}, ${glslNum(STROKE.out[1])});
  float pull = peopleStroke(ph, ${glslNum(STROKE.pull[0])}, ${glslNum(STROKE.pull[1])});
  float reach = peopleStroke(ph, ${glslNum(STROKE.reach[0])}, ${glslNum(STROKE.reach[1])});
  if (k > 1.5) return ${glslNum(SWIM.close)} + (${glslNum(SWIM_HIGH.close)} + ${glslNum(SWIM_HIGH.turn)} * (1.0 - apart + reach)) * amp - 1.85 * apart + 1.5 * pull + 0.35 * reach;
  return k > 0.5 ? -0.08 - 0.25 * apart - 1.5 * pull + 1.75 * reach : ${glslNum(SWIM.arm)} + (${glslNum(SWIM_HIGH.arm)} + ${glslNum(SWIM_HIGH.glide)} * (1.0 - apart + reach)) * amp + 0.55 * apart + pull - 1.55 * reach;
}
float peopleTip(float state, float ph, float amp) {
  if (state == ${glslNum(STATE.KICK)}) return peopleKey(ph, 0.14, 0.05, -0.12);
  if (state == ${glslNum(STATE.HEADER)}) return peopleKey(ph, 0.25, 0.1, 0.2) - 0.35 * peopleSmooth((ph - 0.28) / 0.12) * peopleSmooth((0.52 - ph) / 0.12);
  if (state == ${glslNum(STATE.KEEPER)}) return 0.42;
  if (state == ${glslNum(STATE.SAVE)}) return 0.42 + (0.7 * (1.0 - abs(peopleSaveSide(amp))) * (1.0 - peopleSmooth(peopleSaveHeight(amp) * 1.8)) - 0.4) * peopleSaveGo(ph);
  if (state == ${glslNum(STATE.DRIBBLE)}) return 0.16;
  if (state == ${glslNum(STATE.DEFEND)}) return 0.4;
  if (state == ${glslNum(STATE.CHEER)}) return -0.14;
  if (state == ${glslNum(STATE.DEJECTED)}) return 0.9 + 0.02 * sin(ph);
  if (state == ${glslNum(STATE.LIE)}) return ${glslNum(LIE_TIP)} - ${glslNum(LIE_FLAT)} * amp;
  if (state == ${glslNum(STATE.SWIM)}) return ${glslNum(SWIM.tip)} + ${glslNum(SWIM_HIGH.tip)} * amp - (${glslNum(SWIM.rise)} + ${glslNum(SWIM_HIGH.rise)} * amp) * peopleBreath(ph);
  if (state == ${glslNum(STATE.SKATE)}) return 0.12 + 0.2 * amp;
  return 0.0;
}
float peopleRoll(float state, float ph, float amp) {
  if (state == ${glslNum(STATE.SKATE)}) return -0.07 * sin(ph - 0.3);
  return state == ${glslNum(STATE.SAVE)} ? -peopleSaveSide(amp) * (0.9 + 0.55 * (1.0 - peopleSmooth(peopleSaveHeight(amp) * 1.8))) * peopleSaveGo(ph) : 0.0;
}
float peopleLift(float state, float ph, float amp) {
  if (state == ${glslNum(STATE.RIDE)}) return ${glslNum(RIDE.seat - 1)};
  if (state == ${glslNum(STATE.HEADER)}) return 0.26 * amp * max(0.0, sin(3.14159265358979 * min(1.0, max(0.0, (ph - 0.3) / 0.5))));
  if (state == ${glslNum(STATE.CHEER)}) return 0.15 * abs(sin(ph));
  if (state == ${glslNum(STATE.SAVE)}) return abs(peopleSaveSide(amp)) * (0.2 - 0.86 * (1.0 - peopleSmooth(peopleSaveHeight(amp) * 1.8)) * peopleSaveGo(ph)) * peopleSaveGo(ph);
  return 0.0;
}
float peopleSkate(float limb, float k, float ph, float amp) {
  float u = ph / 6.28318530717959 + ((limb == 1.0 || limb == 3.0) ? 0.5 : 0.0);
  u = u - floor(u);
  if (limb >= 2.0) {
    float skill = 0.3 + 0.7 * amp;
    float push = peopleSmooth((u - 0.3) / 0.22) * (1.0 - peopleSmooth((u - 0.58) / 0.3));
    float go = push * skill;
    float air = peopleSmooth((u - 0.55) / 0.1) * (1.0 - peopleSmooth((u - 0.84) / 0.14)) * (1.0 - push) * skill;
    float c = 0.2 + 0.1 * amp;
    if (k > 1.5) return 0.4 * go - 0.05;
    return k > 0.5 ? 2.0 * c * (1.0 - go) + 0.1 * go + 0.75 * air : -c * (1.0 - go) + 0.24 * go + 0.2 * air;
  }
  float swing = cos(6.28318530717959 * (u - 0.57)) * amp;
  return k > 1.5 ? -0.8 + 0.6 * amp : k > 0.5 ? -0.3 - 0.3 * amp - 0.15 * swing : -0.6 + 0.45 * amp - 0.45 * swing;
}
float peopleSport(float state, float limb, float k, float ph, float amp) {
  if (state == ${glslNum(STATE.SKATE)}) return peopleSkate(limb, k, ph, amp);
  if (state == ${glslNum(STATE.SWIM)}) return peopleSwim(limb, k, ph, amp);
  if (state == ${glslNum(STATE.RIDE)}) return limb >= 2.0 ? (k > 1.5 ? 0.0 : k > 0.5 ? ${glslNum(RIDE.knee)} : ${glslNum(-RIDE.thigh)}) : k > 1.5 ? 0.0 : k > 0.5 ? -ph : -amp;
  float lie = state == ${glslNum(STATE.SAVE)} ? abs(peopleSaveSide(amp)) * peopleSaveGo(ph) : 0.0;
  if (limb >= 2.0) {
    if (k > 1.5) return 0.0;
    if (limb == 3.0) {
      if (state == ${glslNum(STATE.KICK)}) return k > 0.5 ? peopleKey(ph, 0.7 + 0.5 * amp, 0.12, 0.2) : peopleKey(ph, 0.25 + 0.3 * amp, -0.38, -0.5 - 0.5 * amp);
      if (state == ${glslNum(STATE.SIDEFOOT)}) return k > 0.5 ? peopleKey(ph, 0.9, 1.2, 0.7) : peopleKey(ph, -0.7, -1.35 - 0.35 * amp, -0.7);
      if (state == ${glslNum(STATE.THIGH)}) return k > 0.5 ? peopleKey(ph, 0.9, 1.45, 0.8) : peopleKey(ph, -0.7, -1.42, -0.8);
    }
    if (state == ${glslNum(STATE.LIE)}) {
      float up = limb == 3.0 ? max(0.0, -amp) : 0.0;
      return k > 0.5 ? 0.05 + 1.05 * up : -1.5 - 0.68 * up;
    }
    float c = peopleCrouch(state, ph, amp);
    if (state == ${glslNum(STATE.DEFEND)}) {
      float lift = amp * max(0.0, sin(ph + (limb == 3.0 ? 3.14159265358979 : 0.0)));
      return k > 0.5 ? 2.0 * c + 0.35 * lift : -c - 0.18 * lift + (limb == 3.0 ? 0.12 : -0.12);
    }
    if (state == ${glslNum(STATE.HEADER)}) { float air = peopleLift(state, ph, 1.0) * 3.0; return k > 0.5 ? 2.0 * c + 0.7 * air : 0.12 * air - c; }
    if (state == ${glslNum(STATE.CHEER)}) { float air = abs(sin(ph)); return k > 0.5 ? 2.0 * c + 0.7 * air : 0.1 * air - c; }
    if (state == ${glslNum(STATE.SAVE)}) {
      float near = (limb == 2.0 ? 1.0 : -1.0) * peopleSaveSide(amp) > 0.0 ? lie : 0.0;
      return k > 0.5 ? 2.0 * c + 0.8 * near : -c - 0.5 * near;
    }
    return k > 0.5 ? 2.0 * c : -c;
  }
  if (state == ${glslNum(STATE.PHOTO)}) return k > 1.5 ? ${glslNum(PHOTO_LOW[2])} + ${glslNum(PHOTO_EYE[2] - PHOTO_LOW[2])} * amp
    : k > 0.5 ? ${glslNum(PHOTO_LOW[1])} + ${glslNum(PHOTO_EYE[1] - PHOTO_LOW[1])} * amp : ${glslNum(PHOTO_LOW[0])} + ${glslNum(PHOTO_EYE[0] - PHOTO_LOW[0])} * amp;
  if (state == ${glslNum(STATE.LIE)}) {
    float back = max(0.0, -amp), flat1 = max(0.0, amp);
    return k > 1.5 ? 0.1 - 0.25 * back - 0.1 * flat1 : k > 0.5 ? -0.3 + 0.25 * flat1 + 0.25 * back : -0.05 + 0.75 * back + 0.24 * flat1;
  }
  if (state == ${glslNum(STATE.KICK)}) {
    if (k > 1.5) return -0.3 * min(1.0, 4.0 * ph) * min(1.0, 4.0 * (1.0 - ph));
    if (k > 0.5) return -0.14 + peopleKey(ph, -0.4, -0.35, -0.3);
    return limb == 0.0 ? -0.03 + peopleKey(ph, 0.4, -0.35, -0.95) * (0.5 + 0.5 * amp) : -0.03 + peopleKey(ph, -0.5, 0.1, 0.6) * (0.5 + 0.5 * amp);
  }
  if (state == ${glslNum(STATE.SIDEFOOT)} || state == ${glslNum(STATE.THIGH)}) {
    float up = peopleKey(ph, 0.6, 1.0, 0.6);
    return k > 1.5 ? -0.9 * up : k > 0.5 ? -0.14 - 0.4 * up : -0.03 - 0.55 * up;
  }
  if (state == ${glslNum(STATE.HEADER)}) {
    float up = peopleLift(state, ph, 1.0) * 3.8;
    return k > 1.5 ? -0.5 * up : k > 0.5 ? -0.14 - 1.1 * up : -0.03 - 0.9 * up + 0.5 * peopleCrouch(state, ph, amp);
  }
  if (state == ${glslNum(STATE.KEEPER)}) return k > 1.5 ? -0.12 + 0.04 * sin(ph) : k > 0.5 ? -0.75 : -0.8;
  if (state == ${glslNum(STATE.SAVE)}) {
    float go = peopleSaveGo(ph);
    float h = peopleSaveHeight(amp);
    float low = 1.0 - peopleSmooth(h * 1.8);
    float reach = -min(2.8, max(0.55, 0.45 + 2.0 * h)) - 0.3 * low;
    float target = reach + (-2.8 - reach) * abs(peopleSaveSide(amp));
    return k > 1.5 ? -0.12 * (1.0 - go) : k > 0.5 ? -0.75 + 0.6 * go : -0.8 + (target + 0.8) * go;
  }
  if (state == ${glslNum(STATE.DEFEND)}) return k > 1.5 ? -0.75 : k > 0.5 ? -0.7 : -0.95;
  if (state == ${glslNum(STATE.CHEER)}) return k > 1.5 ? 0.12 : k > 0.5 ? -0.35 : -2.7 + 0.16 * sin(ph * 2.0 + limb);
  return k > 1.5 ? 0.0 : k > 0.5 ? -0.25 : -1.02;
}
float peopleDip(float st, float ph, float amp) {
  float s = sin(ph);
  if (st == 1.0) return -amp * amp * (${glslNum(WALK_GAIT.low)} + ${glslNum(WALK_GAIT.bob)} * s * s);
  if (st == 2.0 || st == ${glslNum(STATE.DRIBBLE)}) return -amp * amp * (${glslNum(RUN_GAIT.low)} + ${glslNum(RUN_GAIT.bob)} * s * s);
  return 0.0;
}
float peopleAnkle(float tilt, float at) {
  float pivot = tilt > 0.0 ? ${glslNum(LEG.toe)} : ${glslNum(LEG.heel)};
  return at + pivot + ${glslNum(LEG.ankle)} * sin(tilt) - pivot * cos(tilt);
}
float peopleStep(bool walk, float right, float k, float ph, float amp) {
  float p = ph + right * 3.14159265358979;
  float u = p - 6.28318530717959 * floor((p + 3.14159265358979) / 6.28318530717959);
  float edge = 1.5707963267949 * (walk ? ${glslNum(WALK_GAIT.half)} : ${glslNum(RUN_GAIT.half)});
  float reach = sin(${glslNum(WALK_HIP)} * amp) * (walk ? ${glslNum(WALK_GAIT.half)} : ${glslNum(RUN_GAIT.half * RUN_STRIDE)});
  float back = (walk ? ${glslNum(WALK_GAIT.shift)} : ${glslNum(RUN_GAIT.shift)}) * amp;
  float push = (walk ? ${glslNum(WALK_GAIT.push)} : ${glslNum(RUN_GAIT.push)});
  float strike = (walk ? ${glslNum(WALK_GAIT.strike)} : ${glslNum(RUN_GAIT.strike)});
  float t = u / edge;
  float tilt = 0.0;
  float z = 0.0;
  float up = 0.0;
  if (abs(t) <= 1.0) {
    float from = (walk ? ${glslNum(WALK_GAIT.pushAt)} : ${glslNum(RUN_GAIT.pushAt)});
    tilt = amp * (push * peopleSmooth((t - from) / (1.0 - from)) - strike * (1.0 - peopleSmooth((t + 1.0) / 0.5)));
    z = peopleAnkle(tilt, back - reach * t);
  } else {
    float q = ((u > 0.0 ? u : u + 6.28318530717959) - edge) / (6.28318530717959 - 2.0 * edge);
    float w = sin(3.14159265358979 * q);
    tilt = amp * (push * (1.0 - peopleSmooth(q / 0.5)) - strike * peopleSmooth((q - 0.45) / 0.55));
    float from = peopleAnkle(amp * push, back - reach);
    z = from + (peopleAnkle(-amp * strike, back + reach) - from) * peopleSmooth(q);
    up = amp * ((walk ? ${glslNum(WALK_GAIT.lift)} : ${glslNum(RUN_GAIT.lift)}) * w + (walk ? ${glslNum(WALK_GAIT.kick)} : ${glslNum(RUN_GAIT.kick)}) * w * w * (1.0 - q));
  }
  float y = 1.0 + peopleDip(walk ? 1.0 : 2.0, ph, amp) - up - ${glslNum(LEG.ankle)} * cos(tilt) - (tilt > 0.0 ? ${glslNum(LEG.toe)} : ${glslNum(LEG.heel)}) * sin(tilt);
  float r = min(${glslNum(LEG.thigh + LEG.shin)}, sqrt(y * y + z * z));
  float c = min(1.0, max(-1.0, (r * r - ${glslNum(LEG.thigh ** 2 + LEG.shin ** 2)}) / ${glslNum(2 * LEG.thigh * LEG.shin)}));
  float knee = acos(c);
  if (k == 1.0) return knee;
  float hip = atan(0.0 - z, y) - atan(${glslNum(LEG.shin)} * sqrt(1.0 - c * c), ${glslNum(LEG.thigh)} + ${glslNum(LEG.shin)} * c);
  return k > 1.5 ? tilt - hip - knee : hip;
}
float peopleStateAngle(float st, float limb, float k, float ph, float amp, float clap) {
  if (k > 2.5 && st != 1.0 && st != 2.0 && st != ${glslNum(STATE.DRIBBLE)} && st != ${glslNum(STATE.SWIM)}) return 0.0;
  if (st > 19.5 && st != ${glslNum(STATE.DRIBBLE)}) return peopleSport(st, limb, k, ph, amp);
  float right = (limb == 1.0 || limb == 3.0) ? 1.0 : 0.0;
  float p = ph + right * 3.14159265358979;
  float s = sin(p);
  float c = cos(p);
  if (st == ${glslNum(STATE.FALL)} || st == ${glslNum(STATE.GETUP)}) {
    float w = min(1.0, max(0.0, abs(ph)));
    float bend = sin(3.14159265358979 * w) * (st == ${glslNum(STATE.GETUP)} ? 0.94 : 0.62);
    if (limb < 2.0) {
      if (k > 1.5) return (limb == 0.0 ? -1.0 : 1.0) * 0.32 * w;
      return k > 0.5 ? -0.46 * w - 0.58 * bend : -0.38 * w - 0.82 * bend;
    }
    float curl = bend * (limb == 2.0 ? 1.0 : 0.72);
    return k > 0.5 ? 0.42 * w + 1.08 * curl : -0.19 * w - 0.98 * curl;
  }
  if (limb >= 2.0) {
    if ((st == 1.0 || st == 2.0 || st == ${glslNum(STATE.DRIBBLE)}) && k != 2.0) return peopleStep(st == 1.0, right, k, ph, amp);
    if (k > 1.5) return 0.0;
    if (st == ${glslNum(STATE.STUMBLE)}) {
      if (k > 0.5) return 0.2 + 0.26 * max(0.0, sin(p * 1.4));
      return 0.28 * sin(p * 1.4);
    }
    if (st == ${glslNum(STATE.SIT)} || st == ${glslNum(STATE.DRIVE)}) {
      float legs = (st == ${glslNum(STATE.SIT)} && amp < -1.0 && amp > -5.0) ? amp + ${glslNum(SIT_LEGS)} : 0.0;
      if (k > 0.5) return 1.5 - legs;
      return legs - 1.5;
    }
    if (st == ${glslNum(STATE.DOWN)}) {
      if (k > 0.5) return 0.72;
      return limb == 2.0 ? -0.38 : -0.18;
    }
    if (st == ${glslNum(STATE.BEND)}) return peopleBend(ph) * (k > 0.5 ? ${glslNum(BEND_ANGLES.knee)} : ${glslNum(-BEND_ANGLES.thigh)});
    if (st == ${glslNum(STATE.LISTEN)} && limb == 3.0) return k > 0.5 ? 0.3 : -0.2;
    if (st == 3.0 && limb == 3.0) {
      if (k > 0.5) return 0.16;
      return -0.08;
    }
    if (k > 0.5) return 0.03;
    return 0.0;
  }
  if (st == 1.0) {
    if (k > 1.5) return 0.0;
    if (k > 0.5) return -(0.12 + 0.3 * amp * max(0.0, s));
    return -0.35 * amp * s;
  }
  if (st == 2.0) {
    if (k > 1.5) return 0.1 * amp;
    if (k > 0.5) return -(0.25 + amp * (1.05 + 0.2 * max(0.0, s)));
    return -0.55 * amp * s - 0.12 * amp;
  }
  if (st == ${glslNum(STATE.DRIBBLE)}) {
    if (k > 1.5) return -0.5;
    if (k > 0.5) return -(0.55 + 0.2 * amp * max(0.0, s));
    return -0.4 * amp * s - 0.35;
  }
  if (st == ${glslNum(STATE.STUMBLE)}) {
    if (k > 1.5) return 0.0;
    if (k > 0.5) return -1.05 - 0.15 * sin(p * 1.7);
    float side = limb == 0.0 ? -1.0 : 1.0;
    return side * (0.62 + 0.24 * sin(p * 1.5));
  }
  if (st == ${glslNum(STATE.DRIVE)}) {
    if (k > 1.5) return 0.32;
    if (k > 0.5) return -1.05;
    return -0.78;
  }
  if (st == ${glslNum(STATE.SIT)}) {
    if (k > 1.5) return 0.35;
    if (k > 0.5) return -0.89 + (amp < -1.0 && amp > -5.0 ? amp + ${glslNum(SIT_LEGS)} : 0.0);
    return -0.21 - 0.01 * sin(ph);
  }
  if (st == ${glslNum(STATE.DOWN)}) {
    if (k > 1.5) return limb == 0.0 ? 0.15 : -0.15;
    if (k > 0.5) return -0.95;
    return -0.52;
  }
  if (st == ${glslNum(STATE.PUNCH)}) {
    if (limb == 0.0) return k > 1.5 ? 0.1 : k > 0.5 ? -1.05 : -0.5;
    if (limb == 1.0) {
      float c = ph / 6.28318530717959 - floor(ph / 6.28318530717959);
      if (c < 0.22) {
        float t = c / 0.22;
        return k > 1.5 ? -0.04 : k > 0.5 ? -1.05 - 0.4 * t : -0.5 + 0.38 * t;
      }
      if (c < 0.48) {
        float t = (c - 0.22) / 0.26;
        return k > 1.5 ? -0.04 : k > 0.5 ? -1.45 + 1.35 * t : -0.12 - 1.25 * t;
      }
      float t = min(1.0, (c - 0.48) / 0.3);
      return k > 1.5 ? -0.04 : k > 0.5 ? -0.1 - 0.95 * t : -1.37 + 0.87 * t;
    }
  }
  if (st == ${glslNum(STATE.STARTLE)}) return k > 1.5 ? 0.0 : k > 0.5 ? ${glslNum(startleElbow)} : ${glslNum(startleShoulder)};
  if (st == ${glslNum(STATE.WAVE)} && limb == 1.0) return k > 1.5 ? 0.32 * sin(ph) : k > 0.5 ? -0.75 : -2.05;
  if (st == ${glslNum(STATE.THROW)} && limb == 1.0) {
    float flick = min(1.0, max(0.0, (ph - 0.30) / 0.25));
    return k > 1.5 ? -0.24 + 0.21 * flick : k > 0.5 ? -1.60 + 1.40 * flick : -2.95 + 1.55 * flick;
  }
  if (st == ${glslNum(STATE.POINT)} && limb == 0.0) return k > 1.5 ? 0.0 : k > 0.5 ? ${glslNum(pointElbow)} : ${glslNum(pointShoulder)};
  if (st == 5.0) {
    if (k > 1.5) return clap * (0.55 + 0.45 * cos(ph));
    if (k > 0.5) return -1.2;
    return -0.62;
  }
  if (st == ${glslNum(STATE.TALK)}) {
    float lift = peopleSmooth((cos(ph - (limb == 1.0 ? 1.4 : 4.1)) + 0.05) / 0.55);
    if (k > 1.5) return lift * (0.1 + 0.3 * sin(ph * 5.0));
    if (k > 0.5) return -0.14 - lift * (1.3 + 0.24 * sin(ph * 13.0));
    return -0.03 - lift * (0.3 + 0.1 * sin(ph * 8.0));
  }
  if (st == ${glslNum(STATE.FOLDED)}) {
    if (k > 1.5) return limb == 0.0 ? 1.0 : 0.9;
    if (k > 0.5) return -1.6 - 0.02 * sin(ph);
    return limb == 0.0 ? -0.36 : -0.24;
  }
  if (st == ${glslNum(STATE.BEND)}) {
    float w = peopleBend(ph);
    if (k > 1.5) return 0.0;
    if (k > 0.5) return -0.14 - w * (limb == 0.0 ? ${glslNum(BEND_ANGLES.elbow)} : 0.05);
    return -0.03 - w * (limb == 0.0 ? ${glslNum(BEND_ANGLES.left)} : ${glslNum(BEND_ANGLES.right)});
  }
  if (k > 1.5) return 0.0;
  if (k > 0.5) return -0.14;
  return -0.03 - 0.025 * sin(ph);
}
float peopleBlend(float sa, float sb, float t, float limb, float k, float ph, float amp, float clap) {
  if (t > 0.999) return peopleStateAngle(sb, limb, k, ph, amp, clap);
  float a = peopleStateAngle(sa, limb, k, ph, amp, clap);
  float b = peopleStateAngle(sb, limb, k, ph, amp, clap);
  return a + (b - a) * t;
}
float peopleLimb(float held, float sa, float sb, float t, float limb, float k, float ph, float amp, float clap) {
  float link = floor((held + 0.5) / 3.0);
  float hold = held - link * 3.0;
  if (hold > 1.5 && limb == 1.0) {
    if (k > 1.5) return ${glslNum(CARRY_ANGLES[2])};
    if (k > 0.5) return ${glslNum(CARRY_ANGLES[1])};
    return ${glslNum(CARRY_ANGLES[0])};
  }
  if (hold > 0.5 && limb == 1.0) {
    if (k > 1.5) return ${glslNum(HOLD_ANGLES[2])};
    if (k > 0.5) return ${glslNum(HOLD_ANGLES[1])};
    return ${glslNum(HOLD_ANGLES[0])};
  }
  if (link > 0.5 && limb == (link > 2.5 ? 1.0 : 0.0)) {
    if (link == 1.0 || link == 3.0) return k > 1.5 ? ${glslNum(LINK_LOW[2])} : k > 0.5 ? ${glslNum(LINK_LOW[1])} : ${glslNum(LINK_LOW[0])};
    return k > 1.5 ? ${glslNum(LINK_HIGH[2])} : k > 0.5 ? ${glslNum(LINK_HIGH[1])} : ${glslNum(LINK_HIGH[0])};
  }
  return peopleBlend(sa, sb, t, limb, k, ph, amp, clap);
}
void peopleRotYZ(inout vec3 v, float cy, float cz, float a) {
  float c = cos(a);
  float s = sin(a);
  float y = v.y - cy;
  float z = v.z - cz;
  v.y = cy + y * c - z * s;
  v.z = cz + y * s + z * c;
}
void peopleRotXY(inout vec3 v, float cy, float a) {
  float x = v.x;
  float y = v.y - cy;
  float c = cos(a);
  float s = sin(a);
  v.x = x * c - y * s;
  v.y = cy + x * s + y * c;
}
void peopleRotXZ(inout vec3 v, float cx, float cz, float a) {
  float c = cos(a);
  float s = sin(a);
  float x = v.x - cx;
  float z = v.z - cz;
  v.x = cx + x * c + z * s;
  v.z = cz - x * s + z * c;
}
float peopleStanceKind = 0.0;
float peopleStanceArms = 0.0;
float peopleStanceGain = 0.0;
float peopleStanceKnee = 0.0;
void peopleSetStance(float kind, float arms, float gain, float knee) {
  peopleStanceKind = kind;
  peopleStanceArms = arms;
  peopleStanceGain = gain;
  peopleStanceKnee = knee;
}
float peopleStanceValue(float i) {
  if (i == 0.0) return peopleStanceKind < 0.5 ? 0.0 : peopleStanceKind < 1.5 ? ${glslNum(STANCES[1][0])} : peopleStanceKind < 2.5 ? ${glslNum(STANCES[2][0])} : ${glslNum(STANCES[3][0])};
  if (i == 1.0) return peopleStanceKind < 0.5 ? 0.0 : peopleStanceKind < 1.5 ? ${glslNum(STANCES[1][1])} : peopleStanceKind < 2.5 ? ${glslNum(STANCES[2][1])} : ${glslNum(STANCES[3][1])};
  if (i == 2.0) return peopleStanceKind < 0.5 ? 0.0 : peopleStanceKind < 1.5 ? ${glslNum(STANCES[1][2])} : peopleStanceKind < 2.5 ? ${glslNum(STANCES[2][2])} : ${glslNum(STANCES[3][2])};
  if (i == 3.0) return peopleStanceKind < 0.5 ? 0.0 : peopleStanceKind < 1.5 ? ${glslNum(STANCES[1][3])} : peopleStanceKind < 2.5 ? ${glslNum(STANCES[2][3])} : ${glslNum(STANCES[3][3])};
  return 0.0;
}
float peopleTurns(float st) { return (st == ${glslNum(STATE.STAND)} || st == ${glslNum(STATE.WAIT)} || st == ${glslNum(STATE.FOLDED)}) ? 1.0 : 0.0; }
float peopleHips(float st) {
  float shift = peopleStanceValue(0.0) * peopleStanceGain;
  if (st == ${glslNum(STATE.WAIT)} || st == ${glslNum(STATE.LISTEN)}) return abs(shift);
  return (peopleTurns(st) > 0.5 || st == ${glslNum(STATE.TALK)}) ? shift : 0.0;
}
float peopleKnee(float sa, float sb, float t) {
  float side = (1.0 - t) * peopleHips(sa) + t * peopleHips(sb);
  float turns = (1.0 - t) * peopleTurns(sa) + t * peopleTurns(sb);
  return ${glslNum(KNEE_BEND)} * turns * peopleStanceKnee * min(1.0, abs(side) / 0.03);
}
float peopleArms(float sa, float sb, float t) {
  float a = (sa == ${glslNum(STATE.STAND)} || sa == ${glslNum(STATE.WAIT)}) ? 1.0 - t : 0.0;
  float b = (sb == ${glslNum(STATE.STAND)} || sb == ${glslNum(STATE.WAIT)}) ? t : 0.0;
  return (a + b) * min(1.0, peopleStanceGain / ${glslNum(FULL_ARMS)});
}
float peopleArm(float limb, float k, float keep) {
  float set = peopleStanceArms;
${ARMS.map((pair, set) => pair.map((arm, limb) => (arm ? `  if (set == ${glslNum(set)} && limb == ${glslNum(limb)}) return k == 0.0 ? ${glslNum(arm[0])} : k == 1.0 ? ${glslNum(arm[2])} : ${glslNum(arm[1])};\n` : '')).join('')).join('')}  return keep;
}
void peopleStance(float arch, float sa, float sb, float t, float hip, inout vec3 p, inout vec3 n) {
  if (peopleStanceGain == 0.0) return;
  float shift = peopleStanceValue(0.0);
  float side = (1.0 - t) * peopleHips(sa) + t * peopleHips(sb);
  float aTurn = (1.0 - t) * peopleTurns(sa);
  float bTurn = t * peopleTurns(sb);
  float twist = (aTurn + bTurn) * peopleStanceGain;
  if (side == 0.0 && twist == 0.0) return;
  float aSign = ((peopleHips(sa) < 0.0) == (shift < 0.0)) ? 1.0 : -1.0;
  float bSign = ((peopleHips(sb) < 0.0) == (shift < 0.0)) ? 1.0 : -1.0;
  float roll = (aTurn * aSign + bTurn * bSign) * peopleStanceValue(3.0) * peopleStanceGain;
  float shoulder = uPeoplePivots[int(arch * ${PIVOTS_PER_ARCH}.0 + 0.5)].x;
  float up = peopleSmooth((p.y - hip) / (shoulder - hip));
  float angle = twist * (peopleStanceValue(1.0) * up + peopleStanceValue(2.0) * peopleSmooth((p.y - shoulder * ${glslNum(NECK.from)}) / (shoulder * ${glslNum(NECK.span)})));
  float tilt = roll * up;
  float low = min(1.0, max(0.0, p.y / hip));
  peopleRotXY(p, hip, tilt);
  peopleRotXY(n, 0.0, tilt);
  p.x += side * low;
  peopleRotXZ(p, side, 0.0, angle);
  peopleRotXZ(n, 0.0, 0.0, angle);
}
void peoplePose(float code, float sc, float t, float ph, float amp, inout vec3 p, inout vec3 n) {
  float arch = floor((code + 0.5) / ${JOINT_STRIDE}.0);
  float joint = floor(code + 0.5) - arch * ${JOINT_STRIDE}.0;
  float hold = floor((sc + 0.5) / ${HOLD_FLAG}.0);
  float sab = sc - hold * ${HOLD_FLAG}.0;
  float sa = floor((sab + 0.5) / ${STATE_STRIDE}.0);
  float sb = floor(sab + 0.5) - sa * ${STATE_STRIDE}.0;
  vec4 lg = uPeoplePivots[int(arch * ${PIVOTS_PER_ARCH}.0 + 2.5)];
  vec4 ex = uPeoplePivots[int(arch * ${PIVOTS_PER_ARCH}.0 + 4.5)];
  float sit = ((sa == ${glslNum(STATE.SIT)} || sa == ${glslNum(STATE.DRIVE)} || sa == ${glslNum(STATE.LIE)}) ? 1.0 - t : 0.0)
    + ((sb == ${glslNum(STATE.SIT)} || sb == ${glslNum(STATE.DRIVE)} || sb == ${glslNum(STATE.LIE)}) ? t : 0.0);
  float ride = (sa == ${glslNum(STATE.RIDE)} ? 1.0 - t : 0.0) + (sb == ${glslNum(STATE.RIDE)} ? t : 0.0);
  float down = (sa == ${glslNum(STATE.DOWN)} ? 1.0 - t : 0.0) + (sb == ${glslNum(STATE.DOWN)} ? t : 0.0);
  float swim = (sa == ${glslNum(STATE.SWIM)} ? 1.0 - t : 0.0) + (sb == ${glslNum(STATE.SWIM)} ? t : 0.0);
  if (joint > 0.5) {
    float whole = joint > 8.5 ? 1.0 : 0.0;
    float limb = whole > 0.5 ? joint - 9.0 : floor((joint - 1.0) / 2.0);
    float lower = whole > 0.5 ? 0.0 : joint - 1.0 - limb * 2.0;
    vec4 pv = uPeoplePivots[int(arch * ${PIVOTS_PER_ARCH}.0 + limb + 0.5)];
    if (lower > 0.5) {
      float extra = code - floor(code + 0.5);
      if (limb > 1.5 && (extra > 0.3 || (extra > 0.1 && extra < 0.2))) {
        float foot = peopleLimb(hold, sa, sb, t, limb, 3.0, ph, amp, ex.y);
        if (limb == (((1.0 - t) * peopleHips(sa) + t * peopleHips(sb)) < 0.0 ? 2.0 : 3.0)) foot -= 0.5 * peopleKnee(sa, sb, t);
        peopleRotYZ(p, ${glslNum(LEG.ankle)} * pv.x, 0.0, foot);
        peopleRotYZ(n, 0.0, 0.0, foot);
      }
      float b = peopleLimb(hold, sa, sb, t, limb, 1.0, ph, amp, ex.y);
      if (limb < 1.5 && hold == 0.0) b += (peopleArm(limb, 1.0, b) - b) * peopleArms(sa, sb, t);
      if (limb == (((1.0 - t) * peopleHips(sa) + t * peopleHips(sb)) < 0.0 ? 2.0 : 3.0)) b += peopleKnee(sa, sb, t);
      if (limb < 1.5 && hold == 0.0 && (sa == ${glslNum(STATE.SIT)} || sb == ${glslNum(STATE.SIT)})) {
        float dir = limb == 0.0 ? 1.0 : -1.0;
        float lap = ((sa == ${glslNum(STATE.SIT)} ? 1.0 - t : 0.0) + (sb == ${glslNum(STATE.SIT)} ? t : 0.0));
        float twist = -dir * 1.35 * lap;
        b += lap * 0.9 * ((pv.z - lg.x) / (pv.x - pv.z) - 0.63);
        peopleRotXZ(p, dir * (ex.x + 0.115 * (pv.x - pv.z)), 0.0, twist);
        peopleRotXZ(n, 0.0, 0.0, twist);
      }
      peopleRotYZ(p, pv.z, pv.w, b);
      peopleRotYZ(n, 0.0, 0.0, b);
    }
    float a = peopleLimb(hold, sa, sb, t, limb, 0.0, ph, amp, ex.y);
    if (limb < 1.5 && hold == 0.0) a += (peopleArm(limb, 0.0, a) - a) * peopleArms(sa, sb, t);
    float free = ((1.0 - t) * peopleHips(sa) + t * peopleHips(sb)) < 0.0 ? 2.0 : 3.0;
    float bent = limb == free ? peopleKnee(sa, sb, t) : 0.0;
    a -= 0.5 * bent;
    if (whole > 0.5) {
      float mid = peopleLimb(hold, sa, sb, t, limb, 1.0, ph, amp, ex.y);
      if (limb < 1.5 && hold == 0.0) mid += (peopleArm(limb, 1.0, mid) - mid) * peopleArms(sa, sb, t);
      a = a + ${WHOLE_MID} * (mid + bent);
    }
    peopleRotYZ(p, pv.x, pv.y, a);
    peopleRotYZ(n, 0.0, 0.0, a);
    if (limb < 1.5) {
      float side = limb < 0.5 ? -1.0 : 1.0;
      float inner = peopleLimb(hold, sa, sb, t, limb, 2.0, ph, amp, ex.y);
      if (hold == 0.0) inner += (peopleArm(limb, 2.0, inner) - inner) * peopleArms(sa, sb, t);
      float yaw = side * (inner + ride * (${glslNum(RIDE.yaw)} + ${glslNum(RIDE.wide)} * ex.x));
      peopleRotXZ(p, -side * ex.x, 0.0, yaw);
      peopleRotXZ(n, 0.0, 0.0, yaw);
    } else if (ride > 0.0 || sa == ${glslNum(STATE.SKATE)} || sb == ${glslNum(STATE.SKATE)}) {
      float on = (sa == ${glslNum(STATE.SKATE)} ? 1.0 - t : 0.0) + (sb == ${glslNum(STATE.SKATE)} ? t : 0.0);
      float open = on * peopleSkate(limb, 2.0, ph, amp) + ride * (${glslNum(RIDE.splay)} + ${glslNum(RIDE.more)} * max(0.0, ${glslNum(RIDE.small)} - lg.x));
      float splay = limb < 2.5 ? open : -open;
      peopleRotXY(p, lg.x, splay);
      peopleRotXY(n, 0.0, splay);
    }
    if (limb > 1.5 && swim > 0.0) {
      float turn = limb < 2.5 ? 1.0 : -1.0;
      float open = -turn * swim * peopleSwim(limb, 2.0, ph, amp);
      peopleRotXZ(p, turn * ex.z, 0.0, open);
      peopleRotXZ(n, 0.0, 0.0, open);
    }
    if (code - floor(code + 0.5) > 0.2 && sit > 0.0) {
      float inward = limb < 2.5 ? 1.0 : -1.0;
      float together = sit * ex.w;
      if (lower > 0.5) {
        float knee = -(lg.x - lg.z) * sin(a);
        p.x -= inward * knee * sin(together);
        p.z -= knee * (1.0 - cos(together));
      } else {
        peopleRotXZ(p, inward * ex.z, 0.0, -inward * together);
        peopleRotXZ(n, 0.0, 0.0, -inward * together);
      }
    }
  }
  if (joint > 0.5 && joint < 8.5) {
    float limb = floor((joint - 1.0) / 2.0);
    float free = ((1.0 - t) * peopleHips(sa) + t * peopleHips(sb)) < 0.0 ? 2.0 : 3.0;
    float k = peopleKnee(sa, sb, t);
    if (limb == free && k > 0.0) {
      float thigh = peopleLimb(hold, sa, sb, t, limb, 0.0, ph, amp, ex.y);
      float shin = thigh + peopleLimb(hold, sa, sb, t, limb, 1.0, ph, amp, ex.y);
      p.y -= (lg.x - lg.z) * (cos(thigh) - cos(thigh - 0.5 * k)) + lg.z * (cos(shin) - cos(shin + 0.5 * k));
    }
  }
  float bend = ((sa == ${glslNum(STATE.BEND)} ? 1.0 - t : 0.0) + (sb == ${glslNum(STATE.BEND)} ? t : 0.0)) * peopleBend(ph);
  if (bend > 0.0) {
    float thigh = ${glslNum(BEND_ANGLES.thigh)} * bend;
    float shin = ${glslNum(BEND_ANGLES.knee - BEND_ANGLES.thigh)} * bend;
    float up = lg.x - lg.z;
    if (joint < 4.5 || (joint > 8.5 && joint < 10.5)) {
      float hem = joint < 0.5 ? min(1.0, max(0.0, (lg.x - p.y) / (0.9 * up))) : 0.0;
      float tip = bend * (${glslNum(BEND_ANGLES.lean)} - hem * ${glslNum(BEND_ANGLES.lean + BEND_ANGLES.hem)});
      peopleRotYZ(p, lg.x, 0.0, tip);
      peopleRotYZ(n, 0.0, 0.0, tip);
    }
    p.y -= up * (1.0 - cos(thigh)) + lg.z * (1.0 - cos(shin)) - 0.35 * lg.z * sin(shin);
    p.z -= up * sin(thigh) - lg.z * sin(shin);
  }
  float gait = (sa == 1.0 ? 1.0 : sa == 2.0 || sa == ${glslNum(STATE.DRIBBLE)} ? ${glslNum(STRIDE_HEM.run)} : 0.0) * (1.0 - t)
    + (sb == 1.0 ? 1.0 : sb == 2.0 || sb == ${glslNum(STATE.DRIBBLE)} ? ${glslNum(STRIDE_HEM.run)} : 0.0) * t;
  if (joint < 0.5 && gait > 0.0) {
    float depth = (lg.x - p.y) / (lg.x - lg.z);
    float w = gait * min(1.0, max(0.0, (depth - ${glslNum(STRIDE_HEM.from)}) / ${glslNum(STRIDE_HEM.span)}));
    if (w > 0.0) {
      float side = min(1.0, max(-1.0, p.x / ex.z));
      float left = peopleLimb(hold, sa, sb, t, 2.0, 0.0, ph, amp, ex.y);
      float right = peopleLimb(hold, sa, sb, t, 3.0, 0.0, ph, amp, ex.y);
      float swing = w * (right + (left - right) * (0.5 + 0.5 * side));
      peopleRotYZ(p, lg.x, 0.0, swing);
      peopleRotYZ(n, 0.0, 0.0, swing);
    }
  }
  float under = joint < 0.5 ? (lg.x - p.y) / (lg.x - lg.z) : -1.0;
  float lap = sit * min(1.0, max(0.0, under / ${glslNum(LAP.from)}));
  float fold = sit * min(1.0, max(0.0, under / ${glslNum(LAP.edge)} + 1.0));
  float front = min(1.0, max(0.0, p.z / (${glslNum(LAP.front)} * (lg.x - lg.z))));
  float wa = sa > 19.5 ? 1.0 - t : 0.0;
  float wb = sb > 19.5 ? t : 0.0;
  float sport = wa + wb;
  if (swim > 0.0 && joint < 0.5) {
    float high = uPeoplePivots[int(arch * ${PIVOTS_PER_ARCH}.0 + 0.5)].x;
    float up = -swim * (${glslNum(SWIM.head)} + ${glslNum(SWIM_HIGH.head)} * amp + (${glslNum(SWIM.breath)} + ${glslNum(SWIM_HIGH.breath)} * amp) * peopleBreath(ph)) * peopleSmooth((p.y - ${glslNum(SWIM_NECK)} * high) / (${glslNum(SWIM_BEND)} * high));
    peopleRotYZ(p, ${glslNum(SWIM_NECK)} * high, 0.0, up);
    peopleRotYZ(n, 0.0, 0.0, up);
  }
  if (sport > 0.0 && (joint < 4.5 || (joint > 8.5 && joint < 10.5))) {
    float tilt = wa * peopleTip(sa, ph, amp) + wb * peopleTip(sb, ph, amp);
    if (joint < 0.5) tilt = tilt * (1.0 - min(1.0, max(0.0, (lg.x - p.y) / (0.9 * (lg.x - lg.z)))));
    peopleRotYZ(p, lg.x, 0.0, tilt);
    peopleRotYZ(n, 0.0, 0.0, tilt);
  }
  if (fold > 0.0) {
    float skirt = code - floor(code + 0.5) > 0.2 ? lap : 0.0;
    float over = ${glslNum(LAP.over)} - skirt * (${glslNum(HEM.drop)} + ${glslNum(HEM.dip)} * max(0.0, 1.0 - abs(p.x) / (${glslNum(HEM.mid)} * (lg.x - lg.z))));
    p.x = p.x * (1.0 - ${glslNum(HEM.slim)} * skirt);
    p.z = p.z * (1.0 - ${glslNum(1 - LAP.flat)} * lap - ${glslNum(HEM.flat)} * skirt);
    peopleRotYZ(p, lg.x, 0.0, -${glslNum(LAP.turn)} * lap);
    peopleRotYZ(n, 0.0, 0.0, -${glslNum(LAP.turn)} * lap);
    p.y += fold * max(0.0, lg.x + over * (lg.x - lg.z) * front - p.y);
  }
  p.y = p.y - sit * (lg.x - lg.z);
  if (sb == ${glslNum(STATE.SIT)} && amp < 0.0 && amp > -1.0) p.z += amp * clamp(p.y - lg.z, 0.0, 0.44 * lg.x);
  if (sport > 0.0) {
    float roll = wa * peopleRoll(sa, ph, amp) + wb * peopleRoll(sb, ph, amp);
    peopleRotXY(p, lg.x, roll);
    peopleRotXY(n, 0.0, roll);
    p.y += lg.x * (wa * (peopleLift(sa, ph, amp) - peopleSink(peopleCrouch(sa, ph, amp))) + wb * (peopleLift(sb, ph, amp) - peopleSink(peopleCrouch(sb, ph, amp))));
  }
  p.y += lg.x * ((1.0 - t) * peopleDip(sa, ph, amp) + t * peopleDip(sb, ph, amp));
  float leanA = (sa == ${glslNum(STATE.FALL)} || sa == ${glslNum(STATE.GETUP)}) ? min(1.0, max(-1.0, ph)) * 1.5707963267949
    : sa == ${glslNum(STATE.STUMBLE)} ? 0.26 + 0.08 * sin(ph * 1.1) : 0.0;
  float leanB = (sb == ${glslNum(STATE.FALL)} || sb == ${glslNum(STATE.GETUP)}) ? min(1.0, max(-1.0, ph)) * 1.5707963267949
    : sb == ${glslNum(STATE.STUMBLE)} ? 0.26 + 0.08 * sin(ph * 1.1) : 0.0;
  float lean = leanA * (1.0 - t) + leanB * t;
  peopleRotYZ(p, lg.x, 0.0, lean);
  peopleRotYZ(n, 0.0, 0.0, lean);
  float fallA = (sa == ${glslNum(STATE.FALL)} || sa == ${glslNum(STATE.GETUP)}) ? min(1.0, abs(ph)) : 0.0;
  float fallB = (sb == ${glslNum(STATE.FALL)} || sb == ${glslNum(STATE.GETUP)}) ? min(1.0, abs(ph)) : 0.0;
  float fallDrop = fallA * (1.0 - t) + fallB * t;
  if (down > 0.0) {
    peopleRotYZ(p, 0.0, 0.0, 1.42 * down);
    peopleRotYZ(n, 0.0, 0.0, 1.42 * down);
    p.y = p.y + 0.17 * down;
  }
  if (fallDrop > 0.0) {
    peopleRotXY(p, lg.x, 0.40 * fallDrop);
    peopleRotXY(n, 0.0, 0.40 * fallDrop);
    p.y -= fallDrop * lg.x;
  }
  peopleStance(arch, sa, sb, t, lg.x, p, n);
}
`;

/** GLSL: barva palety (sRGB zabalené do float32, `packRGB`) → lineární RGB */
export const UNPACK_GLSL = /* glsl */ `
vec3 peopleUnpack(float f) {
  float r = floor(f / 65536.0), g = floor((f - r * 65536.0) / 256.0);
  vec3 c = vec3(r, g, f - r * 65536.0 - g * 256.0) / 255.0;
  return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c));
}
`;
