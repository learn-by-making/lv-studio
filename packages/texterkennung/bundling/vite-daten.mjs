/**
PDF-Werkzeug„PDF-Werkzeug mit Texterkennung“ (PW15), made at build time and never
 * committed: a Vite plugin that serves the module `virtual:lvs-texterkennung-daten` with two strings, gzip and then
 * base64 (about 3.8 MB together):
 *
 * - `WORKER`: the worker's source — `worker-prelude.js` (no network in the worker), tesseract.js-core's
 *   `tesseract-core-simd-lstm.wasm.js` (the WebAssembly core with its binary inside; SIMD, LSTM only), the line that
 *   makes it the worker's `TesseractCore` (so tesseract.js never loads a core), and tesseract.js's `dist/worker.min.js`;
 * - `LANGUAGE`: the German data `deu.traineddata.gz` of `@tesseract.js-data/deu` (`4.0.0_best_int`), as it is (gzip).
 *
 * Packed this way the library's addresses inside the worker's source stand compressed in the page, never as text, and
 * only the OCR entries of the PDF tool and of LV-Studio import the module. The normal files never do (`tool-frame.test.ts`).
 *
 * The packing is cached (14 Dec 2026): once per process, and across processes in
 * `node_modules/.cache/lv-studio-texterkennung/` (ignored by git, safe to delete), one file named by its key. The key is the
 * sha256 of everything that goes in: the four input files, the versions of the three packages, Node's zlib version and
 * the gzip options. A cache file carries the sha256 of its module text in its first line; a stale, broken or
 * unreadable one is not used and the module is packed again and written anew. The module text is the same, byte for
 * byte, with or without the cache.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(here, '..', 'package.json'));
const ID = 'virtual:lvs-texterkennung-daten';
const RESOLVED = `\0${ID}`;
/** The gzip options of the worker's source: part of the cache key, never changed without it. */
const GZIP = { level: 9 };
/** Bumped when the module's text or the cache file's layout changes. */
const CACHE_FORMAT = 1;
/** The repository's `node_modules/.cache` (`node_modules/` is ignored by git). */
export const CACHE_DIR = join(here, '..', '..', '..', 'node_modules', '.cache', 'lv-studio-texterkennung');

/** The files of the three packages, found from this package. */
export function texterkennungDateien() {
  const pkgDir = (name) => dirname(require.resolve(`${name}/package.json`));
  return {
    prelude: join(here, 'worker-prelude.js'),
    core: join(pkgDir('tesseract.js-core'), 'tesseract-core-simd-lstm.wasm.js'),
    worker: join(pkgDir('tesseract.js'), 'dist', 'worker.min.js'),
    language: join(pkgDir('@tesseract.js-data/deu'), '4.0.0_best_int', 'deu.traineddata.gz'),
  };
}

/** The worker's source as one text: prelude, core, `TesseractCore` set, tesseract.js's worker script. */
export function workerQuelle() {
  const f = texterkennungDateien();
  const read = (p) => readFileSync(p, 'utf8');
  return `${read(f.prelude)}\n;${read(f.core)}\n;self.TesseractCore=TesseractCore;\n${read(f.worker)}`;
}

/** The module's text, packed without any cache: the two strings. */
export function datenModulUngecacht() {
  const worker = gzipSync(workerQuelle(), GZIP).toString('base64');
  const language = readFileSync(texterkennungDateien().language).toString('base64');
  return `export const WORKER = ${JSON.stringify(worker)};\nexport const LANGUAGE = ${JSON.stringify(language)};\n`;
}

const sha256 = (data) => createHash('sha256').update(data).digest('hex');

/** The cache key: a hash of every input of `datenModulUngecacht()`. */
export function cacheSchluessel() {
  const f = texterkennungDateien();
  const version = (file) => JSON.parse(readFileSync(file, 'utf8')).version;
  const h = createHash('sha256');
  h.update(JSON.stringify({ format: CACHE_FORMAT, gzip: GZIP, zlib: process.versions.zlib }));
  for (const name of ['tesseract.js-core', 'tesseract.js', '@tesseract.js-data/deu']) {
    h.update(`\n${name}@${version(require.resolve(`${name}/package.json`))}`);
  }
  for (const key of ['prelude', 'core', 'worker', 'language']) h.update(`\n${key}:`).update(readFileSync(f[key]));
  return h.digest('hex');
}

/** The cached module text, or null when there is none or it does not check out. */
function ausDemCache(file) {
  try {
    const text = readFileSync(file, 'utf8');
    const nl = text.indexOf('\n');
    const body = text.slice(nl + 1);
    return nl === 64 && text.slice(0, 64) === sha256(body) ? body : null;
  } catch {
    return null;
  }
}

/**
 * Writes the cache file through a temporary one and removes the files of other keys (inputs that changed); a cache that
 * cannot be written is left out, never an error.
 */
function inDenCache(file, body) {
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    mkdirSync(CACHE_DIR, { recursive: true });
    writeFileSync(tmp, `${sha256(body)}\n${body}`, 'utf8');
    renameSync(tmp, file);
    for (const old of readdirSync(CACHE_DIR)) {
      if (old.endsWith('.mjs') && join(CACHE_DIR, old) !== file) rmSync(join(CACHE_DIR, old), { force: true });
    }
  } catch {
    rmSync(tmp, { force: true });
  }
}

let modul = null;
/** Where the module text of this process came from: 'gepackt' or 'cache' (null before the first call). */
export let datenModulHerkunft = null;

/** The module's text: the two strings (once per process, from the cache file when it is current). */
export function datenModul() {
  if (modul !== null) return modul;
  const file = join(CACHE_DIR, `${cacheSchluessel()}.mjs`);
  const cached = ausDemCache(file);
  if (cached !== null) {
    datenModulHerkunft = 'cache';
    modul = cached;
  } else {
    datenModulHerkunft = 'gepackt';
    modul = datenModulUngecacht();
    inDenCache(file, modul);
  }
  return modul;
}

/**
 * Traces of the recognition that the normal file must never hold (its build and `scripts/einzeldatei-probe.mjs` look for
 * them): a piece from inside each packed string (past the gzip head, which every gzip shares), and the engine's words.
 * The worker's piece lies in its gzip and needs the packed module (cached); the language's piece is the base64 of bytes
 * 3000 to 3060 of the data file as it is, read without packing anything.
 */
export function texterkennungSpuren() {
  const worker = /export const WORKER = "([^"]+)"/.exec(datenModul())?.[1] ?? '';
  const language = readFileSync(texterkennungDateien().language).subarray(3000, 3060).toString('base64');
  // the end of `ENGINE_WORDS` (`src/version.ts`), as the minified file keeps it
  return [worker.slice(4000, 4080), language, 'Deutsch (tessdata_best, ganzzahlig)'];
}

/** The Vite plugin. */
export function texterkennungDaten() {
  return {
    name: 'lvs-texterkennung-daten',
    resolveId(id) {
      return id === ID ? RESOLVED : null;
    },
    load(id) {
      return id === RESOLVED ? datenModul() : null;
    },
  };
}
