// The second file `pdf-werkzeug-texterkennung.html` („PDF-Werkzeug mit Texterkennung“, PW15): the same tool, with the
// text recognition handed to its desk. The engine and the German data are packed into this file only
// (`virtual:lvs-texterkennung-daten`, made by `packages/texterkennung/bundling/vite-daten.mjs` at build time); the
// browser's wiring is shared with `lv-studio-texterkennung.html` (`@lv-studio/gemeinsam/texterkennung`).
import { browserRecognition } from '@lv-studio/gemeinsam/texterkennung';
import { start } from './start.js';

start(browserRecognition());
