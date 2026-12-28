// Vedlejší renderer, který svůj kontext pouští a zase obnovuje (náhled v editoru): three.js si na každou geometrii,
// materiál a texturu pověsí posluchač `dispose` a po obnově kontextu přidá další. Na sdílených zdrojích, které se
// neuvolňují, by jich s každým otevřením přibývalo a držely by staré vnitřní tabulky rendereru.
import * as THREE from 'three';

export interface DisposeListeners {
  /** provede synchronní kreslení a zapamatuje si posluchače, které při něm přibyly */
  run<T>(draw: () => T): T;
  /** odebere je; volat po puštění kontextu, jeho paměť grafické karty už je pryč */
  release(): void;
}

type Listener = (event: object) => void;
/** tvar `THREE.EventDispatcher` bez typů událostí: posluchače tu jen přenášíme */
interface Dispatcher {
  addEventListener(type: string, listener: Listener): void;
  removeEventListener(type: string, listener: Listener): void;
  hasEventListener(type: string, listener: Listener): boolean;
}

export function trackDisposeListeners(): DisposeListeners {
  let added: [Dispatcher, Listener][] = [];
  return {
    run(draw) {
      const proto = THREE.EventDispatcher.prototype as unknown as Dispatcher, add = proto.addEventListener;
      proto.addEventListener = function (this: Dispatcher, type, listener) {
        if (type === 'dispose' && !this.hasEventListener(type, listener)) added.push([this, listener]);
        add.call(this, type, listener);
      };
      try { return draw(); } finally { proto.addEventListener = add; }
    },
    release() {
      for (const [target, listener] of added) target.removeEventListener('dispose', listener);
      added = [];
    },
  };
}
