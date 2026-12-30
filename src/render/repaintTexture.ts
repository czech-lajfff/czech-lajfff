import { CanvasTexture } from 'three';

/** Statická malba s vlastním plátnem. Při dalším nahrání (i po ztrátě
 * kontextu) si WebGLTextures r188 vyžádá image znovu. Malba musí být
 * opakovatelná a její podklady nesmějí obsahovat samotné plátno. */
export class RepaintTexture extends CanvasTexture {
  private readonly pixelWidth: number;
  private readonly pixelHeight: number;

  constructor(private readonly paint: (canvas: HTMLCanvasElement) => void, size?: { width: number; height: number }) {
    const canvas = document.createElement('canvas');
    // Nové plátno v prohlížeči má výchozí rozměr 300×150: v líném režimu ho musíme vynulovat hned,
    // jinak by se při prvním čtení `image` nahrálo prázdné plátno místo zavolání `paint`.
    if (size) canvas.width = canvas.height = 0;
    else paint(canvas);
    super(canvas);
    this.pixelWidth = size ? size.width : canvas.width;
    this.pixelHeight = size ? size.height : canvas.height;
    this.onUpdate = () => { canvas.width = canvas.height = 0; };
  }

  override get width(): number { return this.pixelWidth; }
  override get height(): number { return this.pixelHeight; }

  override get image(): HTMLCanvasElement {
    const canvas = super.image;
    if (!canvas.width || !canvas.height) this.paint(canvas);
    return canvas;
  }
}
