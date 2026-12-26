import { cellularData } from '../core/slowNetwork';
import { t } from '../i18n';
import { browserSupport, identifyBrowser, type BrowserSupport } from '../settings/browserSupport';
import { deviceInfo } from '../settings/device';

export function getBrowserSupport(gl: WebGL2RenderingContext | null): BrowserSupport {
  const nav = navigator as Navigator & { userAgentData?: { mobile?: boolean } };
  const iPadDesktop = nav.platform === 'MacIntel' && nav.maxTouchPoints > 1;
  const mobile = nav.userAgentData?.mobile === true || identifyBrowser(nav.userAgent).mobile || iPadDesktop;
  return browserSupport({ webgl2: gl !== null, mobile, renderer: deviceInfo(gl).gpu });
}

export function showBrowserSupport(support: BrowserSupport): void {
  if (support.reason === 'ok') return;
  const notice = document.getElementById('browser-support')!;
  notice.dataset.state = support.state;
  const title = notice.querySelector('h2')!;
  const body = notice.querySelector('p')!;
  const heading = `ui.compat.${support.reason}.title` as const;
  const detail = `ui.compat.${support.reason}.body` as const;
  title.dataset.i18n = heading;
  title.textContent = t(heading);
  body.dataset.i18n = detail;
  body.textContent = t(detail);
  if (support.reason === 'mobile') {
    const network = (navigator as Navigator & { connection?: EventTarget }).connection;
    const note = document.createElement('p');
    note.dataset.i18n = 'ui.compat.cellular';
    note.textContent = t('ui.compat.cellular');
    notice.append(note);
    const update = () => {
      if (!note.isConnected) network?.removeEventListener?.('change', update);
      else note.hidden = !cellularData();
    };
    update();
    network?.addEventListener?.('change', update);
  }
  notice.hidden = false;
  if (support.state === 'unsupported') {
    document.getElementById('loading-bar')!.hidden = true;
    document.getElementById('loading-text')!.hidden = true;
  }
}
