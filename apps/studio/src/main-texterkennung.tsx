// The second file `lv-studio-texterkennung.html` („LV-Studio mit Texterkennung“, 15 Dec 2026): the same LV-Studio, with
// the text recognition handed to the desk of its PDF-Werkzeug, as `pdf-werkzeug-texterkennung.html` has it. The engine
// and the German data are packed into this file only (`virtual:lvs-texterkennung-daten`, made by
// `packages/texterkennung/bundling/vite-daten.mjs` at build time); the browser's wiring is the PDF tool's
// (`@lv-studio/gemeinsam/texterkennung`).
import { browserRecognition } from '@lv-studio/gemeinsam/texterkennung';
import { start } from './start.js';

start(browserRecognition());
