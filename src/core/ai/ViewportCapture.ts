import html2canvas from 'html2canvas';

export type ViewportCapture = Readonly<{
  dataUrl: string;
  mimeType: 'image/jpeg';
  base64Bytes: number;
  width: number;
  height: number;
  capturedAt: string;
}>;

function nextAnimationFrame(): Promise<void> {
  return new Promise(resolve => requestAnimationFrame(() => resolve()));
}

function resolveCaptureTarget(root: ParentNode): HTMLElement {
  const markedViewport = root.querySelector('[data-worldmatica-viewport]');
  if (markedViewport instanceof HTMLElement) return markedViewport;
  if (root instanceof Document && root.body) return root.body;
  if (root instanceof HTMLElement) return root;
  throw new Error('Rendered viewport container was not found');
}

function assertMeaningfulPixels(canvas: HTMLCanvasElement): void {
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('Rendered viewport pixels could not be inspected');

  const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
  let minimumLuminance = 255;
  let maximumLuminance = 0;
  const sampleColumns = Math.min(32, canvas.width);
  const sampleRows = Math.min(18, canvas.height);
  for (let row = 0; row < sampleRows; row++) {
    const y = Math.round(row * (canvas.height - 1) / Math.max(1, sampleRows - 1));
    for (let column = 0; column < sampleColumns; column++) {
      const x = Math.round(column * (canvas.width - 1) / Math.max(1, sampleColumns - 1));
      const index = (y * canvas.width + x) * 4;
      const luminance = 0.2126 * pixels[index] + 0.7152 * pixels[index + 1] + 0.0722 * pixels[index + 2];
      minimumLuminance = Math.min(minimumLuminance, luminance);
      maximumLuminance = Math.max(maximumLuminance, luminance);
    }
  }
  if (maximumLuminance - minimumLuminance < 8) {
    throw new Error('Rendered viewport capture contained no meaningful visual contrast');
  }
}

/** Captures the composed WebGL and DOM learning viewport after two committed frames. */
export async function captureRenderedViewport(
  root: ParentNode = document,
  quality = 0.82
): Promise<ViewportCapture> {
  await nextAnimationFrame();
  await nextAnimationFrame();
  const canvas = root.querySelector('canvas');
  if (!(canvas instanceof HTMLCanvasElement)) {
    throw new Error('Rendered viewport canvas was not found');
  }
  if (canvas.width < 2 || canvas.height < 2) {
    throw new Error(`Rendered viewport has invalid dimensions ${canvas.width}×${canvas.height}`);
  }
  const captureTarget = resolveCaptureTarget(root);
  const composedCanvas = await html2canvas(captureTarget, {
    backgroundColor: '#07111f',
    foreignObjectRendering: true,
    logging: false,
    scale: 1,
    useCORS: true
  });
  if (composedCanvas.width < 2 || composedCanvas.height < 2) {
    throw new Error(`Composed viewport has invalid dimensions ${composedCanvas.width}×${composedCanvas.height}`);
  }
  assertMeaningfulPixels(composedCanvas);
  const dataUrl = composedCanvas.toDataURL('image/jpeg', quality);
  if (!dataUrl.startsWith('data:image/jpeg;base64,') || dataUrl.length < 2_048) {
    throw new Error('Rendered viewport capture did not contain image pixels');
  }
  return {
    dataUrl,
    mimeType: 'image/jpeg',
    base64Bytes: Math.floor((dataUrl.length - 'data:image/jpeg;base64,'.length) * 3 / 4),
    width: composedCanvas.width,
    height: composedCanvas.height,
    capturedAt: new Date().toISOString()
  };
}
