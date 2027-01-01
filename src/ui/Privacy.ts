import { t } from '../i18n';

const controller = import.meta.env.VITE_PRIVACY_CONTROLLER?.trim();
const contact = import.meta.env.VITE_PRIVACY_CONTACT?.trim();

export function showPrivacy(parent: HTMLElement = document.body): void {
  const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const dialog = document.createElement('dialog');
  dialog.className = 'privacy';
  dialog.setAttribute('aria-labelledby', 'privacy-heading');
  const header = dialog.appendChild(document.createElement('header'));
  const title = header.appendChild(document.createElement('h2'));
  title.id = 'privacy-heading';
  title.textContent = t('privacy.title');
  const close = header.appendChild(document.createElement('button'));
  close.textContent = t('report.close');
  close.onclick = () => dialog.close();
  const paragraph = (text: string) => { dialog.appendChild(document.createElement('p')).textContent = text; };
  paragraph(t('privacy.intro'));
  if (controller) paragraph(t('privacy.controller', { controller }));
  if (contact) paragraph(t('privacy.contact', { contact }));
  for (const section of ['weather', 'local', 'hosting', 'analytics', 'voice', 'rights'] as const) {
    dialog.appendChild(document.createElement('h3')).textContent = t(`privacy.${section}.title`);
    paragraph(t(`privacy.${section}.body`));
  }
  dialog.onkeydown = e => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      e.preventDefault();
      dialog.close();
    }
  };
  dialog.onclose = () => {
    dialog.remove();
    if (opener?.isConnected) opener.focus();
  };
  parent.append(dialog);
  dialog.showModal();
}
