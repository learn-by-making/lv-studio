import { type PictureReading, type PixelWord, type RecognitionProgress, RecognitionCancelled, RECOGNITION_TURNS, type RecognitionTurn, type TextRecognition } from '@lv-studio/plaene';
import { type Timer, TesseractClient, type WorkerPort } from './client.js';
import { cropGrey, type Grey, pgm, piecesFor, probeFactor, shrinkGrey, toGrey, turnGrey, unturnBox } from './picture.js';
import { chooseTurn, mergePieces, uprightEnough, wordsOf } from './reading.js';

/**
 * The text recognition as the capability the host hands to the plan view (`TextRecognition` of plaene). How a page is
 * read:
 *
 * 1. its picture in grey;
 * 2. the turn: the picture made small (`PROBE_SIDE`) is read upright; when that reading is weak, also turned by 90°,
 *    180° and 270°, and the most confident turn is kept (the engine reads text turned by 90° badly unless it is turned
 *    upright first);
 * 3. the picture at that turn, in one piece or, for a large sheet, in overlapping pieces (`piecesFor`);
 * 4. the words moved back onto the picture as it was handed in.
 *
 * The engine starts with the first reading and stays for the next; `cancel` lets it go (the reading under way is
 * refused with `RecognitionCancelled`), the next reading starts it again. Pure: the worker and the language data are
 * injected (`EngineDeps`); the browser's wiring is the PDF tool's (`apps/pdf-werkzeug/src/texterkennung.ts`).
 */

/** What the engine needs from its host. */
export interface EngineDeps {
  /** A new worker with the engine in it. */
  spawn(): Promise<WorkerPort>;
  /** The German language data (gzip or plain). */
  language(): Promise<Uint8Array>;
  /** Why the engine cannot run in this browser, in words, or `null`. */
  unavailable(): string | null;
  /** The engine and its version, in words. */
  engine: string;
  timer?: Timer;
  startTimeoutMs?: number;
}

export function createTextRecognition(deps: EngineDeps): TextRecognition {
  let client: Promise<TesseractClient> | null = null;
  let live: TesseractClient | null = null;
  let run = 0;
  /** Counts `cancel`: a worker made before the last one is let go. */
  let epoch = 0;

  const started = (): Promise<TesseractClient> => {
    if (client) return client;
    const at = epoch;
    const p = (async () => {
      const port = await deps.spawn();
      const c = new TesseractClient(port, deps.timer);
      // cancelled while the worker was made: let it go at once
      if (at !== epoch) {
        c.stop();
        throw new RecognitionCancelled();
      }
      live = c;
      try {
        await c.start(await deps.language(), deps.startTimeoutMs);
      } catch (e) {
        c.stop();
        if (live === c) live = null;
        throw e;
      }
      return c;
    })();
    client = p;
    p.catch(() => {
      if (client === p) client = null;
    });
    return p;
  };

  const cancel = (): void => {
    run += 1;
    epoch += 1;
    const c = live;
    live = null;
    client = null;
    c?.stop();
  };

  async function read(picture: Parameters<TextRecognition['read']>[0], opts: { onProgress?: (p: RecognitionProgress) => void } = {}): Promise<PictureReading> {
    const mine = ++run;
    const check = () => {
      if (mine !== run) throw new RecognitionCancelled();
    };
    const say = (p: RecognitionProgress) => {
      if (mine === run) opts.onProgress?.(p);
    };
    const why = deps.unavailable();
    if (why) throw new Error(why);
    say({ step: 'vorbereiten', done: 0, of: 1 });
    const grey = toGrey(picture);
    const c = await started().catch((e: unknown) => {
      check();
      throw e;
    });
    check();
    const readGrey = async (g: Grey): Promise<{ words: PixelWord[]; lines: number }> => {
      try {
        const answer = await c.read(pgm(g));
        check();
        return wordsOf(answer);
      } catch (e) {
        check();
        // the engine failed: let it go, the next reading starts it again
        if (live === c) {
          live = null;
          client = null;
          c.stop();
        }
        throw e;
      }
    };
    // the turn, tried on the smaller picture
    const probe = shrinkGrey(grey, probeFactor(grey));
    say({ step: 'drehung', done: 0, of: 1 });
    const upright = await readGrey(probe);
    let turn: RecognitionTurn = 0;
    if (!uprightEnough(upright.words)) {
      const tried: { turn: RecognitionTurn; words: PixelWord[] }[] = [{ turn: 0, words: upright.words }];
      const others = RECOGNITION_TURNS.filter((t) => t !== 0);
      for (const [i, t] of others.entries()) {
        say({ step: 'drehung', done: i + 1, of: others.length + 1 });
        tried.push({ turn: t, words: (await readGrey(turnGrey(probe, t))).words });
      }
      turn = chooseTurn(tried);
    }
    // the picture at that turn, in pieces
    const turned = turnGrey(grey, turn);
    const pieces = piecesFor(turned.width, turned.height);
    const parts: { piece: (typeof pieces)[number]; words: PixelWord[] }[] = [];
    for (const [i, piece] of pieces.entries()) {
      say({ step: 'lesen', done: i, of: pieces.length });
      const r = await readGrey(pieces.length === 1 ? turned : cropGrey(turned, piece.read));
      parts.push({ piece, words: r.words });
    }
    say({ step: 'lesen', done: pieces.length, of: pieces.length });
    const merged = mergePieces(parts);
    return { words: merged.words.map((w) => ({ ...w, box: unturnBox(w.box, turn, grey.width, grey.height) })), lines: merged.lines, turn };
  }

  return { engine: deps.engine, unavailable: deps.unavailable, read, cancel };
}
