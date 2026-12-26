import { CanvasTexture } from 'three';

/** Statická malba s vlastním plátnem. Při dalším nahrání (i po ztrátě
 * kontextu) si WebGLTextures r188 vyžádá image znovu. Malba musí být
 * opakovatelná a její podklady nesmějí obsahovat samotné plátno. */
export class RepaintTexture extends CanvasTexture {
  private readonly pixelWidth: number;
  private readonly pixelHeight: number;

  constructor(private readonly paint: (canvas: HTMLCanvasElement) => void) {
    const canvas = document.createElement('canvas');
    paint(canvas);
    super(canvas);
    this.pixelWidth = canvas.width;
    this.pixelHeight = canvas.height;
    this.onUpdate = () => { canvas.width = 0; };
  }

  override get width(): number { return this.pixelWidth; }
  override get height(): number { return this.pixelHeight; }

  override get image(): HTMLCanvasElement {
    const canvas = super.image;
    if (!canvas.width) this.paint(canvas);
    return canvas;
  }
}
