/**
 * The page's side of the tesseract.js worker (tesseract.js 7.0.0, its `worker.min.js` with the core built in), written
 * here instead of bundling the library's own `createWorker`: that module carries the library's download addresses as
 * defaults (the worker, the core and the language data from a CDN), which this tool must never hold, let alone use.
 * The worker speaks a small protocol (`worker-script/index.js` of tesseract.js 7.0.0, `dispatchHandlers`): a message
 * `{ workerId, jobId, action, payload }` starts a job; the worker answers `{ jobId, workerId, action, status, data }`
 * with `status` `progress`, `resolve` or `reject`.
 *
 * The three steps to a working engine are `load` (the core: already in the worker, so it is never fetched),
 * `loadLanguage` (the German data handed in as bytes, `cacheMethod: 'none'`: nothing is fetched or stored) and
 * `initialize`. `initialize` gets the language's code as a string: tesseract.js 7.0.0 joins `data` instead of `code` when
 * it is handed the `{ code, data }` object (it would hang); with a string there is no such path.
 *
 * Pure: the worker is injected (`WorkerPort`), so a test hands in a fake one. A failed start of the core does not
 * reject in tesseract.js (its promise has no catch): `start` therefore has a time limit of its own.
 */

/** The worker as the client needs it: a browser `Worker`, or a fake one in a test. */
export interface WorkerPort {
  postMessage(message: unknown): void;
  /** Called with each message's `data`. */
  onMessage(handler: (data: unknown) => void): void;
  /** Called when the worker fails as a whole (a script error); the reason in words. */
  onError(handler: (reason: string) => void): void;
  terminate(): void;
}

/** A word, line, paragraph and block as tesseract.js's `blocks` output has them (only what is read here). */
export interface TesseractWord {
  text: string;
  confidence: number;
  bbox: { x0: number; y0: number; x1: number; y1: number };
}
export interface TesseractLine {
  words: TesseractWord[];
}
export interface TesseractBlock {
  paragraphs: { lines: TesseractLine[] }[];
}
export interface TesseractPage {
  text?: string;
  confidence?: number;
  blocks?: TesseractBlock[] | null;
}

/** The language the tool reads (the German data of `@tesseract.js-data/deu`). */
export const LANGUAGE = 'deu';
/** LSTM only (tesseract's OEM 1): the core built without the legacy engine. */
const OEM_LSTM_ONLY = 1;
/** How long the engine may take to start before it is given up (it starts in well under a second). */
export const START_TIMEOUT_MS = 60_000;
/** How long one picture may take (an A4 page at 300 dpi takes a few seconds). */
export const READ_TIMEOUT_MS = 300_000;

interface Pending {
  resolve(data: unknown): void;
  reject(reason: Error): void;
}

/** A timer the client uses (the global one; a test may hand in its own). */
export interface Timer {
  after(ms: number, then: () => void): () => void;
}

const GLOBAL_TIMER: Timer = {
  after(ms, then) {
    const id = setTimeout(then, ms);
    return () => clearTimeout(id);
  },
};

/** The client of one worker: start it, read pictures, let it go. */
export class TesseractClient {
  private readonly port: WorkerPort;
  private readonly timer: Timer;
  private readonly pending = new Map<string, Pending>();
  private next = 0;
  private failed: string | null = null;

  constructor(port: WorkerPort, timer: Timer = GLOBAL_TIMER) {
    this.port = port;
    this.timer = timer;
    port.onMessage((data) => this.answer(data));
    port.onError((reason) => this.fail(reason));
  }

  private answer(data: unknown): void {
    const d = data as { jobId?: string; action?: string; status?: string; data?: unknown } | null;
    if (!d || typeof d.jobId !== 'string' || typeof d.action !== 'string') return;
    const key = `${d.action}-${d.jobId}`;
    const p = this.pending.get(key);
    if (!p) return;
    if (d.status === 'resolve') {
      this.pending.delete(key);
      p.resolve(d.data);
    } else if (d.status === 'reject') {
      this.pending.delete(key);
      p.reject(new Error(String(d.data)));
    }
  }

  private fail(reason: string): void {
    this.failed = reason;
    for (const p of this.pending.values()) p.reject(new Error(reason));
    this.pending.clear();
  }

  /** One job: its answer, or its refusal; no answer within `ms`: refused with `timeout`. */
  private job(action: string, payload: unknown, ms: number, timeout: string): Promise<unknown> {
    if (this.failed) return Promise.reject(new Error(this.failed));
    const jobId = `Job-${this.next++}`;
    const key = `${action}-${jobId}`;
    return new Promise((resolve, reject) => {
      const stop = this.timer.after(ms, () => {
        if (!this.pending.delete(key)) return;
        reject(new Error(timeout));
      });
      this.pending.set(key, {
        resolve: (v) => {
          stop();
          resolve(v);
        },
        reject: (e) => {
          stop();
          reject(e);
        },
      });
      this.port.postMessage({ workerId: 'Worker-lvs', jobId, action, payload });
    });
  }

  /**
   * Start the engine with the language data (gzip or plain: the worker unpacks gzip itself). Rejects when it does not
   * answer within `START_TIMEOUT_MS` altogether.
   */
  async start(language: Uint8Array, ms = START_TIMEOUT_MS): Promise<void> {
    const timeout = 'Die Texterkennung ist nicht angelaufen.';
    const began = Date.now();
    const left = () => Math.max(1, ms - (Date.now() - began));
    await this.job('load', { options: { lstmOnly: true, corePath: '', logging: false } }, left(), timeout);
    await this.job('loadLanguage', { langs: [{ code: LANGUAGE, data: language }], options: { langPath: '', dataPath: null, cachePath: null, cacheMethod: 'none', gzip: false, lstmOnly: true } }, left(), timeout);
    await this.job('initialize', { langs: LANGUAGE, oem: OEM_LSTM_ONLY, config: {} }, left(), timeout);
  }

  /** Read one picture (encoded: PGM, PNG, JPEG) with the words, lines and blocks. */
  async read(image: Uint8Array, ms = READ_TIMEOUT_MS): Promise<TesseractPage> {
    const data = await this.job('recognize', { image, options: {}, output: { text: true, blocks: true } }, ms, 'Die Texterkennung hat auf ein Bild nicht geantwortet.');
    return (data ?? {}) as TesseractPage;
  }

  /** Let the worker go; every job still open is refused. */
  stop(): void {
    this.fail('Die Texterkennung wurde beendet.');
    this.port.terminate();
  }
}
