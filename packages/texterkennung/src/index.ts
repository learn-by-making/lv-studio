/**
PDF-Werkzeug„PDF-Werkzeug mit
 * Texterkennung“ (`pdf-werkzeug-texterkennung.html`). The engine is tesseract.js 7.0.0 with its WebAssembly core
 * (tesseract.js-core 7.0.0, SIMD, LSTM only) and the German data of `@tesseract.js-data/deu` 1.0.0 (tessdata_best,
 * integerised); they are packed into the file at build time (`build/vite-daten.mjs`) and unpacked only when the first
 * page is read. Pure: the worker is injected; the browser's wiring is `@lv-studio/gemeinsam/texterkennung`.
 */
export { createTextRecognition, type EngineDeps } from './engine.js';
export { LANGUAGE, READ_TIMEOUT_MS, START_TIMEOUT_MS, TesseractClient, type TesseractPage, type Timer, type WorkerPort } from './client.js';
export { cropGrey, type Grey, pgm, piecesFor, probeFactor, shrinkGrey, toGrey, turnGrey, unturnBox } from './picture.js';
export { chooseTurn, mergePieces, readingScore, uprightEnough, wordsOf } from './reading.js';
export { ENGINE_WORDS, VERSIONS } from './version.js';
