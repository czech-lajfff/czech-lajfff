import type { Camera, Object3D } from 'three';

/**
 * Země čte stínovou mapu o `normalBias` nad sebou, aby se nezastínila sama. Stín by proto začínal až kus za botami
 * (při nízkém Slunci i půl metru) a postava by vypadala, že se vznáší. Postava se do stínové mapy kreslí o tentýž kousek
 * výš, obě posunutí se vyruší a stín začne pod podrážkou. Volá se z `onBeforeShadow`, hlavní průchod si matici spočítá sám.
 */
export function groundShadow(object: Object3D, shadowCamera: Camera): void {
  const lift = shadowCamera.userData.lift as number | undefined;
  if (!lift) return;
  const m = object.modelViewMatrix.elements, v = shadowCamera.matrixWorldInverse.elements;
  for (let i = 0; i < 3; i++) m[12 + i] += v[4 + i] * lift;
}

const done = new WeakSet<Object3D>();
/** totéž pro díly jedné postavy, i ty, které přibudou později (nová výbava) */
export function groundFigure(root: Object3D): void {
  root.traverse((o) => {
    // nejdřív `done`: na `castShadow` se síť kreslená jen do stínové mapy smí každý snímek zeptat jen stínový průchod
    if (done.has(o) || !o.castShadow) return;
    done.add(o);
    const own = o.onBeforeShadow;
    o.onBeforeShadow = function (...a) { groundShadow(this as Object3D, a[3]); own.apply(this, a); };
  });
}
