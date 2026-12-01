// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

// A PDF that does not open says so, and a second attempt really loads again.
const pdf = vi.hoisted(() => ({
  getDocument: vi.fn(),
  GlobalWorkerOptions: { workerSrc: '' },
}));
vi.mock('pdfjs-dist', () => pdf);
vi.mock('pdfjs-dist/build/pdf.worker.min.mjs?raw', () => ({ default: '/* worker */' }));

// jsdom has no URL.createObjectURL; pdf-display needs it for the worker blob
const blob = vi.fn((_b: Blob) => 'blob:worker');
Object.defineProperty(URL, 'createObjectURL', { value: blob, configurable: true, writable: true });

const task = (promise: Promise<unknown>) => ({ promise, destroy: vi.fn(async () => undefined) });

afterEach(() => {
  vi.useRealTimers();
  blob.mockReset();
  blob.mockImplementation(() => 'blob:worker');
  pdf.getDocument.mockReset();
});

describe('pdf-display: Fehler und neuer Versuch', () => {
  it('ein gescheitertes Laden von pdf.js wird nicht gemerkt: der nächste Versuch lädt neu', async () => {
    vi.resetModules();
    blob.mockImplementationOnce(() => {
      throw new Error('kein Blob');
    });
    const { openPdf } = await import('./pdf-display.js');
    await expect(openPdf(new Uint8Array([1]))).rejects.toThrow('kein Blob');
    pdf.getDocument.mockReturnValue(task(Promise.resolve({ numPages: 1 })));
    await expect(openPdf(new Uint8Array([1]))).resolves.toEqual({ numPages: 1 });
    expect(blob).toHaveBeenCalledTimes(2);
  });

  it('ein kaputtes PDF lehnt ab; das nächste, gute PDF öffnet', async () => {
    vi.resetModules();
    const { openPdf } = await import('./pdf-display.js');
    pdf.getDocument.mockReturnValueOnce(task(Promise.reject(new Error('Invalid PDF structure.'))));
    await expect(openPdf(new Uint8Array([1]))).rejects.toThrow('Invalid PDF structure.');
    pdf.getDocument.mockReturnValueOnce(task(Promise.resolve({ numPages: 3 })));
    await expect(openPdf(new Uint8Array([1]))).resolves.toEqual({ numPages: 3 });
  });

  it('nach der Zeitgrenze kommt PdfTimeout statt ewigem Warten, und das Laden wird abgebrochen', async () => {
    vi.resetModules();
    const { openPdf } = await import('./pdf-display.js');
    vi.useFakeTimers();
    const hangs = task(new Promise(() => undefined));
    pdf.getDocument.mockReturnValueOnce(hangs);
    const opening = openPdf(new Uint8Array([1]), undefined, 5000);
    const seen = expect(opening).rejects.toMatchObject({ name: 'PdfTimeout', seconds: 5 });
    await vi.advanceTimersByTimeAsync(5000);
    await seen;
    expect(hangs.destroy).toHaveBeenCalled();
  });
});
