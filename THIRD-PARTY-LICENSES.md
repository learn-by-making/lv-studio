# Lizenzen der Abhängigkeiten

LV-Studio steht unter der GNU Affero General Public License, Version 3 oder später (AGPL-3.0-or-later;
siehe `LICENSE` und `NOTICE`). In die App-Dateien (`lv-studio.html`, `lv-studio-texterkennung.html`,
`wandler.html`, `pdf-werkzeug.html`, `pdf-werkzeug-texterkennung.html`) gehen außerdem diese Pakete ein — die
Laufzeit-Abhängigkeiten aller Workspaces und deren Abhängigkeiten. Werkzeuge, die nur zum
Bauen und Testen dienen (Vite, TypeScript, Biome, vitest, Testing Library), sind nicht dabei;
sie liefern nichts aus.

Erzeugt mit `node scripts/lizenzen.mjs` aus `node_modules`; nicht von Hand ändern.

| Paket | Version | Lizenz | mit AGPL-3.0-or-later verträglich | gebraucht von |
|---|---|---|---|---|
| @cantoo/pdf-lib | 2.11.1 | MIT | ja (permissiv) | @lv-studio/pdf-aendern |
| @fontsource/ibm-plex-mono | 5.3.2 | OFL-1.1 | ja (Schriftlizenz; Mitliefern in Software erlaubt, Schrift nicht allein verkaufen) | @lv-studio/layout-frame, @lv-studio/pdf-werkzeug, @lv-studio/studio, @lv-studio/wandler-werkzeug |
| @fontsource/ibm-plex-sans-condensed | 5.3.1 | OFL-1.1 | ja (Schriftlizenz; Mitliefern in Software erlaubt, Schrift nicht allein verkaufen) | @lv-studio/layout-frame, @lv-studio/pdf-werkzeug, @lv-studio/studio, @lv-studio/wandler-werkzeug |
| @fontsource/inter | 5.3.0 | OFL-1.1 | ja (Schriftlizenz; Mitliefern in Software erlaubt, Schrift nicht allein verkaufen) | @lv-studio/layout-frame, @lv-studio/pdf-werkzeug, @lv-studio/studio, @lv-studio/wandler-werkzeug |
| @nodable/entities | 3.1.0 | MIT | ja (permissiv) | fast-xml-parser |
| @tesseract.js-data/deu | 1.0.0 | MIT | ja (permissiv) | @lv-studio/texterkennung |
| anynum | 1.0.1 | MIT | ja (permissiv) | strnum |
| bmp-js | 0.1.0 | MIT | ja (permissiv) | tesseract.js |
| culori | 4.0.2 | MIT | ja (permissiv) | @cantoo/pdf-lib |
| fast-xml-builder | 1.3.1 | MIT | ja (permissiv) | fast-xml-parser |
| fast-xml-parser | 5.11.2 | MIT | ja (permissiv) | @lv-studio/gaeb, @lv-studio/import |
| fflate | 0.8.3 | MIT | ja (permissiv) | @cantoo/pdf-lib, @lv-studio/import |
| html-entities | 2.6.0 | MIT | ja (permissiv) | node-html-better-parser |
| idb-keyval | 6.3.0 | Apache-2.0 | ja (permissiv, mit (A)GPL-3.0 verträglich) | tesseract.js |
| is-unsafe | 2.0.2 | MIT | ja (permissiv) | fast-xml-parser |
| is-url | 1.2.4 | MIT | ja (permissiv) | tesseract.js |
| node-fetch | 2.7.0 | MIT | ja (permissiv) | tesseract.js |
| node-html-better-parser | 1.5.9 | MIT | ja (permissiv) | @cantoo/pdf-lib |
| opencollective-postinstall | 2.0.3 | MIT | ja (permissiv) | tesseract.js |
| path-expression-matcher | 1.6.2 | MIT | ja (permissiv) | fast-xml-builder, fast-xml-parser |
| pdfjs-dist | 6.5.438 | Apache-2.0 | ja (permissiv, mit (A)GPL-3.0 verträglich) | @lv-studio/gemeinsam |
| react | 19.3.0 | MIT | ja (permissiv) | @lv-studio/gemeinsam, @lv-studio/layout-frame, @lv-studio/pdf-werkzeug, @lv-studio/studio, @lv-studio/wandler-werkzeug |
| react-dom | 19.3.0 | MIT | ja (permissiv) | @lv-studio/layout-frame, @lv-studio/pdf-werkzeug, @lv-studio/studio, @lv-studio/wandler-werkzeug |
| regenerator-runtime | 0.13.11 | MIT | ja (permissiv) | tesseract.js |
| scheduler | 0.28.0 | MIT | ja (permissiv) | react-dom |
| strnum | 2.4.2 | MIT | ja (permissiv) | fast-xml-parser |
| tesseract.js | 7.0.0 | Apache-2.0 | ja (permissiv, mit (A)GPL-3.0 verträglich) | @lv-studio/texterkennung |
| tesseract.js-core | 7.0.0 | Apache-2.0 | ja (permissiv, mit (A)GPL-3.0 verträglich) | @lv-studio/texterkennung, tesseract.js |
| tr46 | 0.0.3 | MIT | ja (permissiv) | whatwg-url |
| tslib | 2.9.1 | 0BSD | ja (permissiv) | @cantoo/pdf-lib |
| wasm-feature-detect | 1.10.1 | Apache-2.0 | ja (permissiv, mit (A)GPL-3.0 verträglich) | tesseract.js |
| webidl-conversions | 3.0.1 | BSD-2-Clause | ja (permissiv) | whatwg-url |
| whatwg-url | 5.0.0 | MIT | ja (permissiv) | node-fetch |
| xml-naming | 0.3.0 | MIT | ja (permissiv) | fast-xml-builder, fast-xml-parser |
| zlibjs | 0.3.1 | MIT | ja (permissiv) | tesseract.js |
| zod | 4.6.7 | MIT | ja (permissiv) | @lv-studio/bim, @lv-studio/core, @lv-studio/lv-model, @lv-studio/module-api |
| zustand | 5.0.15 | MIT | ja (permissiv) | @lv-studio/app-state, @lv-studio/layout-frame, @lv-studio/studio |

37 Pakete, alle mit einer Lizenz, die mit AGPL-3.0-or-later verträglich ist.

Die Schriften Inter, IBM Plex Sans Condensed und IBM Plex Mono (`@fontsource/inter`,
`@fontsource/ibm-plex-sans-condensed`, `@fontsource/ibm-plex-mono`) stehen
unter der SIL Open Font License 1.1. Sie werden in die App-Datei eingebettet; die OFL erlaubt das,
solange die Schriften nicht allein verkauft werden und Copyright-Hinweis und Lizenztext jeder
Kopie beiliegen.

MIT und Apache-2.0 verlangen ebenso, dass Copyright-Hinweis und Lizenztext mit dem Programm
weitergegeben werden. Die vollständigen Texte aller Pakete stehen in `THIRD-PARTY-NOTICES.txt`;
die Datei liegt in jedem Release-ZIP und steht in der App unter „Über“.
