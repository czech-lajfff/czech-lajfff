import { describe, expect, it } from 'vitest';
import {
  browserSupport, identifyBrowser, isSoftwareRenderer, type BrowserFacts, type SupportReason, type SupportState,
} from '../../src/settings/browserSupport';

const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const EDGE = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0';
const FIREFOX = 'Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0';
const SAFARI = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15';
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
const HARDWARE = 'ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 Direct3D11 vs_5_0 ps_5_0, D3D11)';

const facts = (over: Partial<BrowserFacts> = {}): BrowserFacts => ({
  userAgent: CHROME, webgl2: true, touch: false, renderer: HARDWARE, ...over,
});
const expectState = (over: Partial<BrowserFacts>, state: SupportState, reason: SupportReason) => {
  expect(browserSupport(facts(over))).toEqual({ state, reason });
};

describe('podpora prohlížeče: rozhoduje schopnost, ne jméno ani verze', () => {
  it('hardwarové WebGL2 je podporované u známých, neznámých i starších prohlížečů', () => {
    expectState({ userAgent: CHROME }, 'supported', 'ok');
    expectState({ userAgent: EDGE }, 'supported', 'ok');
    expectState({ userAgent: FIREFOX }, 'supported', 'ok');
    expectState({ userAgent: SAFARI }, 'supported', 'ok');
    // Regresní: neznámý/starý prohlížeč, Opera, prázdný i poškozený user-agent se odmítat nesmí.
    expectState({ userAgent: 'curl/8.7.1' }, 'supported', 'ok');
    expectState({ userAgent: '' }, 'supported', 'ok');
    expectState({ userAgent: 'Mozilla/5.0 (Windows NT 10.0) Gecko/20100101 Firefox/' }, 'supported', 'ok');
    expectState({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 OPR/115.0.0.0' }, 'supported', 'ok');
    expectState({ userAgent: CHROME.replace('Chrome/131', 'Chrome/90') }, 'supported', 'ok');
    expectState({ userAgent: SAFARI.replace('Version/18.1', 'Version/17.3') }, 'supported', 'ok');
    expectState({ userAgent: CHROME, renderer: 'ANGLE (Intel, Intel(R) UHD Graphics 630, OpenGL 4.6)' }, 'supported', 'ok');
  });

  it('dotykový desktop není mobil a zůstane podporovaný', () => {
    expectState({ touch: true }, 'supported', 'ok');
    expectState({ userAgent: CHROME, touch: true, renderer: 'ANGLE (AMD, Radeon RX 6800, OpenGL 4.6)' }, 'supported', 'ok');
    // Dotykový desktop se softwarovým WebGL je omezený kvůli vykreslovači, ne kvůli dotyku.
    expectState({ touch: true, renderer: 'SwiftShader' }, 'limited', 'softwareRenderer');
    // Explicitní mobilní příznak naopak mobilní omezení uplatní.
    expectState({ touch: true, mobile: true }, 'limited', 'mobile');
  });

  it('bez WebGL2 je stav nepodporovaný bez ohledu na prohlížeč, dotyk i vykreslovač', () => {
    expectState({ webgl2: false }, 'unsupported', 'noWebgl2');
    expectState({ webgl2: false, userAgent: 'unknown', renderer: 'SwiftShader', touch: true, mobile: true }, 'unsupported', 'noWebgl2');
  });

  it('mobil má omezenou podporu podle příznaku mobile; dotyk ani user-agent sám o rozhodnutí nerozhoduje', () => {
    expectState({ mobile: true }, 'limited', 'mobile');
    expectState({ mobile: true, renderer: 'SwiftShader' }, 'limited', 'mobile');
    // Identifikace mobilu z UA je jen v informativní tabulce; rozhodnutí přebírá výslovný příznak.
    expect(browserSupport(facts({ userAgent: ANDROID, mobile: identifyBrowser(ANDROID).mobile }))).toEqual({ state: 'limited', reason: 'mobile' });
    expect(browserSupport(facts({ userAgent: IPHONE, mobile: identifyBrowser(IPHONE).mobile }))).toEqual({ state: 'limited', reason: 'mobile' });
    expectState({ userAgent: ANDROID }, 'supported', 'ok');
  });

  it('softwarový vykreslovač je omezení i u neznámého prohlížeče', () => {
    for (const renderer of [
      'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)',
      'llvmpipe (LLVM 20.1.2, 256 bits)',
      'Microsoft Basic Render Driver',
      'Software Rasterizer',
    ]) {
      expect(isSoftwareRenderer(renderer)).toBe(true);
      expectState({ renderer }, 'limited', 'softwareRenderer');
    }
    expect(isSoftwareRenderer(undefined)).toBe(false);
    expect(isSoftwareRenderer('')).toBe(false);
    expect(isSoftwareRenderer(HARDWARE)).toBe(false);
    expectState({ userAgent: FIREFOX, renderer: 'llvmpipe (LLVM 20.1.2, 256 bits)' }, 'limited', 'softwareRenderer');
    expectState({ userAgent: '', renderer: 'SwiftShader' }, 'limited', 'softwareRenderer');
  });
});

describe('informativní tabulka ověřených prohlížečů', () => {
  it('Chrome, Edge a Firefox od minimální verze jsou verified, starší outdated', () => {
    expect(identifyBrowser(CHROME)).toMatchObject({ name: 'chrome', major: 131, mobile: false, category: 'verified' });
    expect(identifyBrowser(EDGE)).toMatchObject({ name: 'edge', major: 131, mobile: false, category: 'verified' });
    expect(identifyBrowser(FIREFOX)).toMatchObject({ name: 'firefox', major: 133, mobile: false, category: 'verified' });
    expect(identifyBrowser(CHROME.replace('Chrome/131', 'Chrome/120'))).toMatchObject({ name: 'chrome', major: 120, category: 'verified' });
    expect(identifyBrowser(CHROME.replace('Chrome/131', 'Chrome/119'))).toMatchObject({ name: 'chrome', major: 119, category: 'outdated' });
    expect(identifyBrowser(EDGE.replace('Edg/131', 'Edg/119'))).toMatchObject({ name: 'edge', major: 119, category: 'outdated' });
    expect(identifyBrowser(FIREFOX.replace('Firefox/133', 'Firefox/127'))).toMatchObject({ name: 'firefox', major: 127, category: 'outdated' });
    expect(identifyBrowser('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/141.0.0.0 Safari/537.36'))
      .toMatchObject({ name: 'chrome', major: 141, category: 'verified' });
  });

  it('Safari na počítači je limited, starší outdated; Chrome i Edge se se Safari nespletou', () => {
    expect(identifyBrowser(SAFARI)).toMatchObject({ name: 'safari', major: 18, minor: 1, category: 'limited' });
    expect(identifyBrowser(SAFARI.replace('Version/18.1', 'Version/17.4'))).toMatchObject({ name: 'safari', major: 17, minor: 4, category: 'limited' });
    expect(identifyBrowser(SAFARI.replace('Version/18.1', 'Version/17.3'))).toMatchObject({ name: 'safari', major: 17, minor: 3, category: 'outdated' });
    expect(identifyBrowser(CHROME).name).toBe('chrome');
    expect(identifyBrowser(EDGE).name).toBe('edge');
    // Dotykový desktop zůstane v tabulce počítačovým prohlížečem.
    expect(identifyBrowser(CHROME)).toMatchObject({ name: 'chrome', category: 'verified' });
  });

  it('mobilní user-agenty jsou mobile, neznámé a neúplné unverified', () => {
    expect(identifyBrowser(ANDROID)).toMatchObject({ name: 'chrome', mobile: true, category: 'mobile' });
    expect(identifyBrowser(IPHONE)).toMatchObject({ name: 'safari', mobile: true, category: 'mobile' });
    expect(identifyBrowser('Mozilla/5.0 (iPad; CPU OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1'))
      .toMatchObject({ name: 'safari', mobile: true, category: 'mobile' });
    expect(identifyBrowser('curl/8.7.1')).toMatchObject({ name: 'other', version: null, category: 'unverified' });
    expect(identifyBrowser('')).toMatchObject({ name: 'other', category: 'unverified' });
    expect(identifyBrowser('Mozilla/5.0 (Windows NT 10.0) Gecko/20100101 Firefox/')).toMatchObject({ name: 'other', category: 'unverified' });
    expect(identifyBrowser('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 OPR/115.0.0.0'))
      .toMatchObject({ name: 'other', category: 'unverified' });
  });
});
