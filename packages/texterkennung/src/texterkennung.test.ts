import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { RecognitionCancelled } from '@lv-studio/plaene';
import { describe, expect, it } from 'vitest';
import { datenModul, datenModulUngecacht, texterkennungDateien, workerQuelle } from '../bundling/vite-daten.mjs';
import { TesseractClient, type TesseractPage, type Timer, type WorkerPort } from './client.js';
import { createTextRecognition } from './engine.js';
import { cropGrey, type Grey, pgm, piecesFor, probeFactor, shrinkGrey, toGrey, turnGrey, unturnBox } from './picture.js';
import { chooseTurn, mergePieces, wordsOf } from './reading.js';
import { VERSIONS } from './version.js';

const here = dirname(fileURLToPath(import.meta.url));

/** A grey picture from rows of numbers. */
const grey = (rows: number[][]): Grey => ({ data: Uint8Array.from(rows.flat()), width: rows[0]?.length ?? 0, height: rows.length });
const rowsOf = (g: Grey): number[][] => Array.from({ length: g.height }, (_, y) => Array.from(g.data.subarray(y * g.width, (y + 1) * g.width)));

/** The size in a PGM's head. */
function pgmSize(bytes: Uint8Array): { width: number; height: number; data: Uint8Array } {
  const text = new TextDecoder().decode(bytes.subarray(0, 40));
  const m = /^P5\n(\d+) (\d+)\n255\n/.exec(text);
  if (!m) throw new Error('kein PGM');
  return { width: Number(m[1]), height: Number(m[2]), data: bytes.subarray(m[0].length) };
}

interface Sent {
  jobId: string;
  action: string;
  payload: Record<string, unknown>;
}

/**
 * A fake worker that speaks tesseract.js's protocol: it answers `load`, `loadLanguage`, `initialize` and reads a PGM by
 * `read` (its size and bytes → the words it „sees“). `silent` actions are never answered.
 */
function fakeWorker(read: (img: { width: number; height: number; data: Uint8Array }) => TesseractPage, silent: string[] = []) {
  const sent: Sent[] = [];
  let onMessage: (d: unknown) => void = () => undefined;
  let onError: (r: string) => void = () => undefined;
  let terminated = false;
  const port: WorkerPort = {
    postMessage(m) {
      const msg = m as Sent & { workerId: string };
      sent.push(msg);
      if (silent.includes(msg.action) || terminated) return;
      queueMicrotask(() => {
        const reply = (status: string, data: unknown) => onMessage({ jobId: msg.jobId, workerId: msg.workerId, action: msg.action, status, data });
        if (msg.action === 'recognize') {
          reply('progress', { status: 'recognizing text', progress: 0.5 });
          reply('resolve', read(pgmSize(msg.payload.image as Uint8Array)));
        } else reply('resolve', { ok: true });
      });
    },
    onMessage(h) {
      onMessage = h;
    },
    onError(h) {
      onError = h;
    },
    terminate() {
      terminated = true;
    },
  };
  return { port, sent, crash: (r: string) => onError(r), get terminated() {
    return terminated;
  } };
}

/** A word of an answer. */
const tw = (text: string, x0: number, y0: number, x1: number, y1: number, confidence = 95) => ({ text, confidence, bbox: { x0, y0, x1, y1 } });
const answer = (lines: ReturnType<typeof tw>[][]): TesseractPage => ({ blocks: [{ paragraphs: [{ lines: lines.map((words) => ({ words })) }] }] });

/** A timer whose time a test moves by hand. */
function handTimer() {
  const waits: { at: number; then: () => void; off: boolean }[] = [];
  let now = 0;
  const timer: Timer = {
    after(ms, then) {
      const w = { at: now + ms, then, off: false };
      waits.push(w);
      return () => {
        w.off = true;
      };
    },
  };
  return {
    timer,
    pass(ms: number) {
      now += ms;
      for (const w of waits) if (!w.off && w.at <= now) {
        w.off = true;
        w.then();
      }
    },
  };
}

describe('der Client des Workers (tesseract.js 7.0.0, ohne die Bibliothek der Seite)', () => {
  it('startet mit load, loadLanguage (die Daten als Bytes, nichts geladen) und initialize mit dem Kürzel als Text', async () => {
    const w = fakeWorker(() => answer([]));
    const c = new TesseractClient(w.port);
    await c.start(Uint8Array.of(31, 139, 1));
    expect(w.sent.map((s) => s.action)).toEqual(['load', 'loadLanguage', 'initialize']);
    expect(w.sent[0]?.payload).toEqual({ options: { lstmOnly: true, corePath: '', logging: false } });
    const lang = w.sent[1]?.payload as { langs: { code: string; data: Uint8Array }[]; options: Record<string, unknown> };
    expect(lang.langs[0]?.code).toBe('deu');
    expect(lang.langs[0]?.data).toEqual(Uint8Array.of(31, 139, 1));
    expect(lang.options).toMatchObject({ cacheMethod: 'none', langPath: '' });
    // the work-around of tesseract.js 7.0.0's bug: `initialize` gets the code, never the `{ code, data }` object
    expect(w.sent[2]?.payload).toEqual({ langs: 'deu', oem: 1, config: {} });
    const page = await c.read(pgm(grey([[0, 255]])));
    expect(page.blocks).toEqual([{ paragraphs: [{ lines: [] }] }]);
    expect(w.sent[3]).toMatchObject({ action: 'recognize', payload: { output: { text: true, blocks: true } } });
  });

  it('ein Start, der hängt, wird nach der Frist aufgegeben; ein Fehler des Workers verwirft alles Offene', async () => {
    const t = handTimer();
    const w = fakeWorker(() => answer([]), ['initialize']);
    const c = new TesseractClient(w.port, t.timer);
    const started = c.start(new Uint8Array(1), 60_000);
    await new Promise((r) => setTimeout(r, 0));
    t.pass(60_001);
    await expect(started).rejects.toThrow('Die Texterkennung ist nicht angelaufen.');
    const w2 = fakeWorker(() => answer([]), ['recognize']);
    const c2 = new TesseractClient(w2.port);
    await c2.start(new Uint8Array(1));
    const reading = c2.read(new Uint8Array(1));
    w2.crash('Skriptfehler im Worker');
    await expect(reading).rejects.toThrow('Skriptfehler im Worker');
    await expect(c2.read(new Uint8Array(1))).rejects.toThrow('Skriptfehler im Worker');
  });

  it('eine Ablehnung des Workers wird ein Fehler mit seinem Grund', async () => {
    let handler: (d: unknown) => void = () => undefined;
    // a worker that refuses `recognize`
    const port: WorkerPort = {
      postMessage(m) {
        const s = m as Sent & { workerId: string };
        queueMicrotask(() => handler({ jobId: s.jobId, action: s.action, status: s.action === 'recognize' ? 'reject' : 'resolve', data: 'Error attempting to read image.' }));
      },
      onMessage(h) {
        handler = h;
      },
      onError() {},
      terminate() {},
    };
    const c = new TesseractClient(port);
    await c.start(new Uint8Array(1));
    await expect(c.read(new Uint8Array(1))).rejects.toThrow('Error attempting to read image.');
  });
});

describe('das Bild für die Erkennung', () => {
  const g = grey([
    [1, 2, 3],
    [4, 5, 6],
  ]);

  it('grau aus RGBA, halb Gedecktes auf Weiß', () => {
    const rgba = Uint8ClampedArray.from([0, 0, 0, 255, 255, 255, 255, 255, 0, 0, 0, 0, 255, 0, 0, 255]);
    expect(Array.from(toGrey({ data: rgba, width: 4, height: 1 }).data)).toEqual([0, 255, 255, 76]);
  });

  it('gedreht im Uhrzeigersinn um 90°, 180°, 270°, und ein Rechteck zurück auf das Bild vor der Drehung', () => {
    expect(rowsOf(turnGrey(g, 90))).toEqual([
      [4, 1],
      [5, 2],
      [6, 3],
    ]);
    expect(rowsOf(turnGrey(g, 180))).toEqual([
      [6, 5, 4],
      [3, 2, 1],
    ]);
    expect(rowsOf(turnGrey(g, 270))).toEqual([
      [3, 6],
      [2, 5],
      [1, 4],
    ]);
    // the pixel „1“ (0..1, 0..1) stands after 90° at (1..2, 0..1); back it comes to where it was
    expect(unturnBox({ x0: 1, y0: 0, x1: 2, y1: 1 }, 90, 3, 2)).toEqual({ x0: 0, y0: 0, x1: 1, y1: 1 });
    expect(unturnBox({ x0: 2, y0: 1, x1: 3, y1: 2 }, 180, 3, 2)).toEqual({ x0: 0, y0: 0, x1: 1, y1: 1 });
    expect(unturnBox({ x0: 0, y0: 2, x1: 1, y1: 3 }, 270, 3, 2)).toEqual({ x0: 0, y0: 0, x1: 1, y1: 1 });
  });

  it('ausgeschnitten, verkleinert, als PGM', () => {
    expect(rowsOf(cropGrey(g, { x0: 1, y0: 0, x1: 3, y1: 2 }))).toEqual([
      [2, 3],
      [5, 6],
    ]);
    expect(rowsOf(shrinkGrey(grey([[0, 100, 200, 0], [100, 200, 0, 0]]), 2))).toEqual([[100, 50]]);
    expect(probeFactor({ width: 2481, height: 3508 })).toBe(3);
    const bytes = pgm(g);
    expect(new TextDecoder().decode(bytes.subarray(0, 11))).toBe('P5\n3 2\n255\n');
    expect(Array.from(bytes.subarray(11))).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('ein A4 bei 300 dpi in einem Stück, ein großes Blatt in überlappenden Stücken, deren Kerne es genau decken', () => {
    expect(piecesFor(2481, 3508)).toHaveLength(1);
    const big = piecesFor(6800, 4800);
    expect(big.length).toBe(3 * 2);
    const area = big.reduce((n, p) => n + (p.core.x1 - p.core.x0) * (p.core.y1 - p.core.y0), 0);
    expect(area).toBe(6800 * 4800);
    expect(big.every((p) => p.read.x0 <= p.core.x0 && p.read.x1 >= p.core.x1 && p.read.x1 - p.read.x0 <= 3000 + 400)).toBe(true);
  });
});

describe('die Antwort als Daten', () => {
  it('Wörter mit ihrer Zeile, Leeres fällt weg', () => {
    const r = wordsOf(answer([[tw('Raum', 0, 0, 40, 10), tw(' ', 45, 0, 50, 10)], [], [tw('0.01', 0, 20, 30, 30, 88)]]));
    expect(r.lines).toBe(2);
    expect(r.words.map((w) => [w.text, w.line, w.confidence])).toEqual([
      ['Raum', 0, 95],
      ['0.01', 1, 88],
    ]);
  });

  it('die Drehung mit der sichersten Lesung gewinnt; wenig Lesbares zählt weniger', () => {
    const w = (text: string, confidence: number) => ({ text, confidence, box: { x0: 0, y0: 0, x1: 1, y1: 1 }, line: 0 });
    expect(chooseTurn([{ turn: 0, words: [w('x?', 40)] }, { turn: 90, words: [w('Grundriss Erdgeschoss', 93)] }, { turn: 180, words: [] }, { turn: 270, words: [w('ab', 99)] }])).toBe(90);
    expect(chooseTurn([{ turn: 0, words: [] }, { turn: 90, words: [] }])).toBe(0);
  });

  it('Stücke: ein Wort im Überlapp zählt einmal, die Zeilen über alle Stücke neu in Lesefolge', () => {
    const pieces = piecesFor(6000, 3000);
    expect(pieces).toHaveLength(2);
    const [a, b] = pieces as [(typeof pieces)[number], (typeof pieces)[number]];
    const word = (text: string, x0: number, y0: number, line: number) => ({ text, confidence: 90, box: { x0, y0, x1: x0 + 100, y1: y0 + 30 }, line });
    // the word at x 2950..3050 on the whole picture lies in both pieces' readings; its middle (3000) in b's core
    const merged = mergePieces([
      { piece: a, words: [word('oben', 10, 10, 0), word('Mitte', 2950, 500, 1)] },
      { piece: b, words: [word('Mitte', 2950 - b.read.x0, 500, 0), word('rechts', 4000 - b.read.x0, 10, 1)] },
    ]);
    expect(merged.words.map((w) => [w.text, w.line, w.box.x0])).toEqual([
      ['oben', 0, 10],
      ['rechts', 1, 4000],
      ['Mitte', 2, 2950],
    ]);
    expect(merged.lines).toBe(3);
  });
});

/** A picture of `w` × `h` whose dark corner marks where its top left is: the fake engine reads well only when it stands at the top left. */
function markedPicture(w: number, h: number): { data: Uint8ClampedArray; width: number; height: number } {
  const data = new Uint8ClampedArray(w * h * 4).fill(255);
  for (let y = 0; y < Math.ceil(h / 4); y += 1) for (let x = 0; x < Math.ceil(w / 4); x += 1) data.fill(0, (y * w + x) * 4, (y * w + x) * 4 + 3);
  return { data, width: w, height: h };
}
/** Whether the dark corner of a read picture is at its top left. */
const upright = (img: { width: number; data: Uint8Array }): boolean => img.data[0] === 0;

describe('die Erkennung als Fähigkeit (mit einem falschen Worker)', () => {
  const deps = (w: ReturnType<typeof fakeWorker>, more: Partial<Parameters<typeof createTextRecognition>[0]> = {}) => ({
    spawn: async () => w.port,
    language: async () => new Uint8Array(1),
    unavailable: () => null,
    engine: 'Testverfahren',
    ...more,
  });

  it('aufrecht: einmal klein zur Probe, dann das Bild; die Wörter auf dem Bild, wie es kam', async () => {
    const w = fakeWorker((img) => (upright(img) ? answer([[tw('Grundriss', 1, 1, 9, 4), tw('Erdgeschoss', 10, 1, 19, 4)]]) : answer([])));
    const r = createTextRecognition(deps(w));
    const steps: string[] = [];
    const reading = await r.read(markedPicture(40, 20), { onProgress: (p) => steps.push(`${p.step} ${p.done}/${p.of}`) });
    expect(reading.turn).toBe(0);
    expect(reading.words.map((x) => x.text)).toEqual(['Grundriss', 'Erdgeschoss']);
    expect(reading.words[0]?.box).toEqual({ x0: 1, y0: 1, x1: 9, y1: 4 });
    expect(w.sent.filter((s) => s.action === 'recognize')).toHaveLength(2);
    expect(steps).toEqual(['vorbereiten 0/1', 'drehung 0/1', 'lesen 0/1', 'lesen 1/1']);
    // the engine stays for the next page
    await r.read(markedPicture(40, 20));
    expect(w.sent.filter((s) => s.action === 'load')).toHaveLength(1);
  });

  it('um 90° gedrehter Text: vier Drehungen probiert, die beste gelesen, die Wörter zurück auf das Bild, wie es kam', async () => {
    // the picture's mark stands at the top right: upright after a turn of 270°
    const pic = markedPicture(40, 20);
    const turned = { ...pic, data: new Uint8ClampedArray(40 * 20 * 4).fill(255) };
    for (let y = 0; y < 5; y += 1) for (let x = 30; x < 40; x += 1) turned.data.fill(0, (y * 40 + x) * 4, (y * 40 + x) * 4 + 3);
    const w = fakeWorker((img) => (upright(img) ? answer([[tw('Raumbuch', 0, 0, 5, 2, 96), tw('Grünwiese', 6, 0, 12, 2, 96)]]) : answer([[tw('w<', 0, 0, 1, 1, 30)]])));
    const reading = await createTextRecognition(deps(w)).read(turned);
    expect(reading.turn).toBe(270);
    expect(w.sent.filter((s) => s.action === 'recognize')).toHaveLength(5);
    // on the picture turned by 270° (20 × 40) the word stood at 0..5 × 0..2; on the picture as it came at 35..40, 0..5 → x = 40 − y
    expect(reading.words[0]?.box).toEqual({ x0: 38, y0: 0, x1: 40, y1: 5 });
  });

  it('nicht verfügbar: der Grund in Worten, kein Worker', async () => {
    const w = fakeWorker(() => answer([]));
    let spawned = 0;
    const r = createTextRecognition(deps(w, { unavailable: () => 'Dieser Browser kann kein WebAssembly SIMD.', spawn: async () => {
      spawned += 1;
      return w.port;
    } }));
    expect(r.unavailable()).toBe('Dieser Browser kann kein WebAssembly SIMD.');
    await expect(r.read(markedPicture(4, 4))).rejects.toThrow('Dieser Browser kann kein WebAssembly SIMD.');
    expect(spawned).toBe(0);
  });

  it('abbrechen: die Lesung wird verworfen, der Worker beendet; die nächste startet ihn neu', async () => {
    const w = fakeWorker(() => answer([]), ['recognize']);
    let spawned = 0;
    const r = createTextRecognition(deps(w, { spawn: async () => {
      spawned += 1;
      return w.port;
    } }));
    const reading = r.read(markedPicture(8, 8));
    await new Promise((res) => setTimeout(res, 0));
    r.cancel();
    await expect(reading).rejects.toBeInstanceOf(RecognitionCancelled);
    expect(w.terminated).toBe(true);
    const w2 = fakeWorker(() => answer([[tw('Neu', 0, 0, 2, 2), tw('Seite', 3, 0, 6, 2), tw('Probe', 7, 0, 8, 2)]]));
    const r2 = createTextRecognition(deps(w2));
    expect((await r2.read(markedPicture(8, 8))).words.length).toBe(3);
    expect(spawned).toBe(1);
  });

  it('ein Start, der hängt, gibt nach der Frist einen Fehler; die nächste Lesung startet neu', async () => {
    const t = handTimer();
    const w = fakeWorker(() => answer([]), ['initialize']);
    let spawned = 0;
    const r = createTextRecognition(deps(w, { timer: t.timer, spawn: async () => {
      spawned += 1;
      return w.port;
    } }));
    const reading = r.read(markedPicture(8, 8));
    for (let i = 0; i < 5; i += 1) await new Promise((res) => setTimeout(res, 0));
    t.pass(60_001);
    await expect(reading).rejects.toThrow('Die Texterkennung ist nicht angelaufen.');
    expect(w.terminated).toBe(true);
    void r.read(markedPicture(8, 8)).catch(() => undefined);
    await new Promise((res) => setTimeout(res, 0));
    expect(spawned).toBe(2);
  });
});

describe('was in die Datei mit Texterkennung kommt', () => {
  it('die festen Versionen stimmen mit package.json und den Paketen überein', () => {
    const pkg = JSON.parse(readFileSync(join(here, '..', 'package.json'), 'utf8')) as { dependencies: Record<string, string> };
    expect(pkg.dependencies).toMatchObject({ 'tesseract.js': VERSIONS.tesseractJs, 'tesseract.js-core': VERSIONS.tesseractCore, '@tesseract.js-data/deu': VERSIONS.deu });
    const f = texterkennungDateien();
    for (const [file, v] of [[f.worker, VERSIONS.tesseractJs], [f.core, VERSIONS.tesseractCore], [f.language, VERSIONS.deu]] as const) {
      const pj = JSON.parse(readFileSync(join(file, '..', file === f.worker || file === f.language ? '..' : '.', 'package.json'), 'utf8')) as { version: string };
      expect(pj.version).toBe(v);
    }
  });
});

/**
 * The packing itself (gzip of the 4 MB worker source, the 1.3 MB language data as base64, both unpacked again) runs only
 * with the heavy checks of the text recognition: `LVS_TEXTERKENNUNG=1` (the same variable makes
 * `scripts/einzeldatei-probe.mjs` require the OCR file; run as `LVS_TEXTERKENNUNG=1 npx vitest run packages/texterkennung`). Without it the block shows
 * as skipped.
 */
describe.runIf(process.env.LVS_TEXTERKENNUNG === '1')('das Packen für die Datei mit Texterkennung (nur mit LVS_TEXTERKENNUNG=1)', () => {
  it('der Worker beginnt mit dem Vorspann ohne Netz und setzt den Kern; im Modul steht keine Adresse lesbar', () => {
    const src = workerQuelle();
    expect(src.startsWith('// Runs first in the recognition')).toBe(true);
    expect(src).toContain(';self.TesseractCore=TesseractCore;');
    // the library's defaults are in its worker script (the reason it is packed, never shown as text)
    expect(src).toMatch(/https:\/\/cdn\.jsdelivr\.net/);
    const mod = datenModulUngecacht();
    // the cached module (memoised, from node_modules/.cache when current) is the packed one, byte for byte
    expect(datenModul()).toBe(mod);
    expect(mod).not.toMatch(/https?:\/\//);
    const worker = /export const WORKER = "([^"]+)"/.exec(mod)?.[1] ?? '';
    expect(gunzipSync(Buffer.from(worker, 'base64')).toString('utf8')).toBe(src);
    const language = /export const LANGUAGE = "([^"]+)"/.exec(mod)?.[1] ?? '';
    expect(gunzipSync(Buffer.from(language, 'base64')).length).toBeGreaterThan(1_000_000);
  });
});
