// Ostrost textur za běhu: horní mez anizotropního filtru pro všechny textury, bez nového nahrávání na kartu.
import type { WebGLRenderer } from 'three';

/**
 * three.js nastaví filtr jednou při nahrání textury přes `texParameterf`. Tady se volání zachytí: textura dostane nejvýš
 * zvolenou mez, zapamatuje se, co chtěla, a po změně nastavení se u živých textur přepíše jen tenhle parametr.
 */
export class TextureSharpness {
  private limit = 16;
  /** živé textury a co chtěly; uvolněné (dlaždice země) se vyřadí hned při smazání */
  private readonly known = new Map<WebGLTexture, { target: number; wanted: number }>();
  private readonly pname: number | null;
  private readonly gl: WebGL2RenderingContext;
  private readonly write: WebGL2RenderingContext['texParameterf'];

  constructor(private readonly renderer: WebGLRenderer) {
    const gl = this.gl = renderer.getContext() as WebGL2RenderingContext, write = this.write = gl.texParameterf.bind(gl);
    this.pname = (gl.getExtension('EXT_texture_filter_anisotropic') as { TEXTURE_MAX_ANISOTROPY_EXT: number } | null)?.TEXTURE_MAX_ANISOTROPY_EXT ?? null;
    if (this.pname === null) return;
    gl.texParameterf = (target, pname, value) => {
      if (pname !== this.pname) { write(target, pname, value); return; }
      const texture = this.bound(target);
      if (texture && value > 1) this.known.set(texture, { target, wanted: value });
      write(target, pname, Math.min(value, this.limit));
    };
    const remove = gl.deleteTexture.bind(gl);
    gl.deleteTexture = (texture) => { if (texture) this.known.delete(texture); remove(texture); };
  }

  private bound(target: number): WebGLTexture | null {
    const { gl } = this;
    const query = target === gl.TEXTURE_2D ? gl.TEXTURE_BINDING_2D : target === gl.TEXTURE_2D_ARRAY ? gl.TEXTURE_BINDING_2D_ARRAY
      : target === gl.TEXTURE_CUBE_MAP ? gl.TEXTURE_BINDING_CUBE_MAP : target === gl.TEXTURE_3D ? gl.TEXTURE_BINDING_3D : 0;
    return query ? gl.getParameter(query) as WebGLTexture | null : null;
  }

  set(limit: number): void {
    if (limit === this.limit || this.pname === null) return;
    this.limit = limit;
    const { gl } = this;
    for (const [texture, { target, wanted }] of this.known) {
      gl.bindTexture(target, texture);
      this.write(target, this.pname, Math.min(wanted, limit));
    }
    // three.js si pamatuje, co je navázané
    this.renderer.resetState();
  }
}
