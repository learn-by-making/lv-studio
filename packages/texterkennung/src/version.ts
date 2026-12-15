/** The versions packed into the file (exact in `package.json`; `texterkennung.test.ts` checks they agree). */
export const VERSIONS = { tesseractJs: '7.0.0', tesseractCore: '7.0.0', deu: '1.0.0' } as const;

/** The engine in words, kept with each recognised page. */
export const ENGINE_WORDS = `Tesseract (tesseract.js ${VERSIONS.tesseractJs}), Deutsch (tessdata_best, ganzzahlig)`;
