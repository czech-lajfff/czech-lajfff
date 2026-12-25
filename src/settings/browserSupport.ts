// Čistá logika podpory prohlížeče (#1224): rozhodnutí o spuštění závisí jen na schopnostech
// (WebGL2 a vykreslovači), nikoli na jménu či verzi prohlížeče v user-agentu.
// Tabulka ověřených prohlížečů je vedena zvlášť jen pro informaci.
// Nespouští WebGL ani nemění nastavení.

export type SupportState = 'supported' | 'limited' | 'unsupported';

export type SupportReason = 'ok' | 'noWebgl2' | 'mobile' | 'softwareRenderer';

export interface BrowserFacts {
  /** navigator.userAgent; zde se nepoužívá, slouží jen samostatné tabulce identifyBrowser */
  userAgent?: string;
  /** canvas.getContext('webgl2') je k dispozici */
  webgl2: boolean;
  /** dotykové zařízení; samo o sobě nerozhoduje o mobilním omezení (dotykový desktop) */
  touch?: boolean;
  /** známý mobil/tablet; jen tento příznak (ne dotyk ani samotný UA) rozhoduje o mobilním omezení */
  mobile?: boolean;
  /** řetězec vykreslovače z WEBGL_debug_renderer_info / RENDERER */
  renderer?: string;
}

export interface BrowserSupport {
  state: SupportState;
  reason: SupportReason;
}

export type BrowserName = 'chrome' | 'edge' | 'firefox' | 'safari' | 'other';
/** Informativní zařazení do tabulky ověřených prohlížečů; o browserSupport nerozhoduje. */
export type BrowserCategory = 'verified' | 'limited' | 'outdated' | 'unverified' | 'mobile';

export interface BrowserInfo {
  name: BrowserName;
  version: string | null;
  major: number | null;
  minor: number | null;
  mobile: boolean;
  category: BrowserCategory;
}

type SupportedBrowser = Exclude<BrowserName, 'other'>;
interface ParsedBrowser { name: SupportedBrowser | null; version: string | null; mobile: boolean; }

/** Minimální verze podle informativní tabulky v docs/perf/podporovane-prohlizece-1224.md. */
const MIN_VERSION: Record<SupportedBrowser, readonly [number, number]> = {
  chrome: [120, 0],
  edge: [120, 0],
  firefox: [128, 0],
  safari: [17, 4],
};
const MOBILE_UA = /Android|iPhone|iPad|iPod|Mobile|Windows Phone|IEMobile|Opera Mini|BlackBerry|webOS/i;
/** Stejný seznam jako `detectQuality` v Settings.ts; tady jen rozlišuje omezený stav. */
const SOFTWARE_RENDERER = /swiftshader|llvmpipe|softpipe|software|microsoft basic/i;

function numericVersion(raw: string | null): readonly [number, number] | null {
  if (!raw) return null;
  const m = /^(\d+)(?:\.(\d+))?/.exec(raw);
  return m ? [Number(m[1]), Number(m[2] ?? 0)] : null;
}

function parseUserAgent(ua: string): ParsedBrowser {
  const mobile = MOBILE_UA.test(ua);
  const edge = /\bEdg(?:A|iOS)?\/(\d+(?:\.\d+)?)/.exec(ua);
  if (edge) return { name: 'edge', version: edge[1], mobile };
  const firefox = /\b(?:Firefox|FxiOS)\/(\d+(?:\.\d+)?)/.exec(ua);
  if (firefox) return { name: 'firefox', version: firefox[1], mobile };
  // Desktop Opera má v UA Chrome i Safari, ale v tabulce podpory není.
  if (/\b(?:OPR|Opera)\//.test(ua)) return { name: null, version: null, mobile };
  const chrome = /\b(?:HeadlessChrome|Chromium|Chrome|CriOS)\/(\d+(?:\.\d+)?)/.exec(ua);
  if (chrome) return { name: 'chrome', version: chrome[1], mobile };
  // Safari na počítači má Version/… Safari/…; samotné Safari/… je WebKitová komponenta Chromia.
  const safari = /\bVersion\/(\d+(?:\.\d+)?).*\bSafari\//.exec(ua);
  if (safari) return { name: 'safari', version: safari[1], mobile };
  return { name: null, version: null, mobile };
}

/** Softwarový vykreslovač (SwiftShader, llvmpipe, Microsoft Basic…), případně prázdný řetězec. */
export function isSoftwareRenderer(renderer: string | undefined): boolean {
  return SOFTWARE_RENDERER.test(renderer ?? '');
}

/**
 * Informativní tabulka ověřených prohlížečů (Chrome, Edge, Firefox plně; Safari s omezením;
 * starší verze outdated; mobilní zařízení mobile; ostatní unverified). O spuštění nerozhoduje.
 */
export function identifyBrowser(userAgent = ''): BrowserInfo {
  const parsed = parseUserAgent(userAgent);
  const v = numericVersion(parsed.version);
  let category: BrowserCategory;
  if (parsed.mobile) category = 'mobile';
  else if (!parsed.name || !v) category = 'unverified';
  else {
    const [minMajor, minMinor] = MIN_VERSION[parsed.name];
    if (v[0] < minMajor || (v[0] === minMajor && v[1] < minMinor)) category = 'outdated';
    else category = parsed.name === 'safari' ? 'limited' : 'verified';
  }
  return {
    name: parsed.name ?? 'other',
    version: parsed.version,
    major: v ? v[0] : null,
    minor: v ? v[1] : null,
    mobile: parsed.mobile,
    category,
  };
}

/**
 * Podpora rozhodnutá podle schopností a zařízení: chybějící WebGL2 → nepodporováno, výslovný
 * mobil/tablet → omezeně (dotyk ani user-agent sám o sobě ne; dotykový desktop je počítač),
 * softwarový vykreslovač → omezeně, jinak plná podpora bez ohledu na prohlížeč a jeho verzi.
 * Mobilní příznak může volající vzít z `identifyBrowser(userAgent).mobile`.
 */
export function browserSupport(facts: BrowserFacts): BrowserSupport {
  if (!facts.webgl2) return { state: 'unsupported', reason: 'noWebgl2' };
  if (facts.mobile === true) return { state: 'limited', reason: 'mobile' };
  if (isSoftwareRenderer(facts.renderer)) return { state: 'limited', reason: 'softwareRenderer' };
  return { state: 'supported', reason: 'ok' };
}
