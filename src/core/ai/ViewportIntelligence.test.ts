// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WorldIntelligence } from './WorldIntelligence';
import { WorldCriticResultSchema } from './intelligenceSchemas';
import { captureRenderedViewport } from './ViewportCapture';

const html2canvasMock = vi.hoisted(() => vi.fn());
vi.mock('html2canvas', () => ({ default: html2canvasMock }));

afterEach(() => vi.restoreAllMocks());

describe('rendered-world multimodal contract', () => {
  it('captures meaningful pixels from the composed WebGL and DOM viewport after committed frames', async () => {
    const root = document.createElement('div');
    root.dataset.worldmaticaViewport = '';
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 360;
    root.append(canvas);
    const composedCanvas = document.createElement('canvas');
    composedCanvas.width = 640;
    composedCanvas.height = 360;
    const encodedPixels = 'a'.repeat(4_096);
    const visiblePixels = new Uint8ClampedArray(composedCanvas.width * composedCanvas.height * 4);
    visiblePixels.set([255, 255, 255, 255], visiblePixels.length - 4);
    vi.spyOn(composedCanvas, 'toDataURL').mockReturnValue(`data:image/jpeg;base64,${encodedPixels}`);
    vi.spyOn(composedCanvas, 'getContext').mockReturnValue({
      getImageData: () => ({ data: visiblePixels })
    } as unknown as CanvasRenderingContext2D);
    html2canvasMock.mockResolvedValue(composedCanvas);
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      callback(performance.now());
      return 1;
    });

    const capture = await captureRenderedViewport(root);

    expect(capture).toMatchObject({
      mimeType: 'image/jpeg',
      width: 640,
      height: 360
    });
    expect(capture.base64Bytes).toBeGreaterThan(300);
    expect(html2canvasMock).toHaveBeenCalledWith(root, expect.objectContaining({
      foreignObjectRendering: true,
      logging: false,
      scale: 1,
      useCORS: true
    }));
    expect(composedCanvas.toDataURL).toHaveBeenCalledWith('image/jpeg', 0.82);
  });

  it('rejects a visually blank composed viewport', async () => {
    const root = document.createElement('div');
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 360;
    root.append(canvas);
    const composedCanvas = document.createElement('canvas');
    composedCanvas.width = 640;
    composedCanvas.height = 360;
    vi.spyOn(composedCanvas, 'getContext').mockReturnValue({
      getImageData: () => ({ data: new Uint8ClampedArray(composedCanvas.width * composedCanvas.height * 4) })
    } as unknown as CanvasRenderingContext2D);
    html2canvasMock.mockResolvedValue(composedCanvas);
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      callback(performance.now());
      return 1;
    });

    await expect(captureRenderedViewport(root)).rejects.toThrow('no meaningful visual contrast');
  });

  it('sends screenshot bytes to the Worldmatica backend without a browser credential', async () => {
    const critic = WorldCriticResultSchema.parse({
      scores: {
        conceptualCorrectness: 0.9,
        causalClarity: 0.8,
        manipulability: 0.8,
        observability: 0.8,
        experimentalValue: 0.8,
        misconceptionHandling: 0.75,
        visualLegibility: 0.9,
        generativity: 0.8,
        pedagogicalClosure: 0.85
      },
      issues: [],
      shouldRevise: false,
      convergenceReason: 'The rendered evidence is legible and supports the intended experiment.'
    });
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(JSON.stringify({
      requestId: 'critic-request',
      data: critic,
      trace: {
        operation: 'critiqueRenderedWorld',
        role: 'visual-critic',
        requestType: 'structured-multimodal',
        requestId: 'critic-request',
        model: 'gemini-3.7-flash',
        startedAt: '2026-08-17T00:00:00.000Z',
        latencyMs: 1,
        attempt: 1,
        status: 'success',
        responseReceived: true,
        imageInput: { present: true, mimeType: 'image/jpeg', encodedBytes: 20 },
        inputSummary: 'test'
      }
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await WorldIntelligence.critiqueRenderedWorld({
      intent: {} as never,
      document: {} as never,
      screenshotDataUrl: 'data:image/jpeg;base64,cGl4ZWwtZXZpZGVuY2U=',
      validationEvidence: ['projection parity passed']
    }, { model: 'gemini-3.7-flash' });

    expect(result).toEqual(critic);
    const requestBody = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
    expect(requestBody).toMatchObject({
      operation: 'critiqueRenderedWorld',
      input: {
        screenshotDataUrl: 'data:image/jpeg;base64,cGl4ZWwtZXZpZGVuY2U='
      }
    });
    expect(JSON.stringify(requestBody)).not.toContain('apiKey');
  });
});
