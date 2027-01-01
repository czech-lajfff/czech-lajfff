/** Ovládání režimu Jízda během jízdy: výměna prostředku a návrat na cestu (myš, dotyk i klávesy). */
import './ridePicker.css';
import { onLanguageChange, t } from '../i18n';

export class RideBar {
  private root = document.createElement('div');
  private swapButton = document.createElement('button');
  private backButton = document.createElement('button');
  private stamp = '';
  private touch = false;

  constructor(swap: () => void, back: () => void) {
    this.root.id = 'ride-bar';
    this.root.hidden = true;
    for (const [button, action] of [[this.swapButton, swap], [this.backButton, back]] as const) {
      button.type = 'button';
      button.onclick = () => { button.blur(); action(); };
      this.root.append(button);
    }
    (document.getElementById('hud') ?? document.body).append(this.root);
    onLanguageChange.push(() => this.label());
  }

  show(visible: boolean, touch: boolean): void {
    const stamp = `${visible}|${touch}`;
    if (stamp === this.stamp) return;
    this.stamp = stamp;
    this.touch = touch;
    this.root.hidden = !visible;
    this.label();
  }

  private label(): void {
    const key = (name: string) => this.touch ? '' : ` <kbd>${name}</kbd>`;
    this.swapButton.innerHTML = t('ride.swap') + key('Enter');
    this.backButton.innerHTML = t('ride.back') + key('⌫');
  }
}
