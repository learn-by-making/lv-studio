/** The recognition's data, made at build time by `packages/texterkennung/bundling/vite-daten.mjs` (PW15): gzip, then base64. */
declare module 'virtual:lvs-texterkennung-daten' {
  /** The worker's source: no-network prelude, tesseract.js-core (SIMD, LSTM), `TesseractCore` set, tesseract.js's worker. */
  export const WORKER: string;
  /** The German language data (`deu.traineddata`, tessdata_best integerised). */
  export const LANGUAGE: string;
}
