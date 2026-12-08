# Lizenzen der Abhängigkeiten

LV-Studio steht unter der GNU Affero General Public License, Version 3 oder später (AGPL-3.0-or-later;
siehe `LICENSE` und `NOTICE`). In die App-Dateien (`lv-studio.html`, `lv-studio-wandler.html`,
`lv-studio-pdf.html`) gehen außerdem diese Pakete ein — die
Laufzeit-Abhängigkeiten aller Workspaces und deren Abhängigkeiten. Werkzeuge, die nur zum
Bauen und Testen dienen (Vite, TypeScript, Biome, vitest, Testing Library), sind nicht dabei;
sie liefern nichts aus.

Erzeugt mit `node scripts/lizenzen.mjs` aus `node_modules`; nicht von Hand ändern.

| Paket | Version | Lizenz | mit AGPL-3.0-or-later verträglich | gebraucht von |
|---|---|---|---|---|
| @fontsource/ibm-plex-mono | 5.3.2 | OFL-1.1 | ja (Schriftlizenz; Mitliefern in Software erlaubt, Schrift nicht allein verkaufen) | @lv-studio/layout-frame, @lv-studio/studio |
| @fontsource/ibm-plex-sans-condensed | 5.3.1 | OFL-1.1 | ja (Schriftlizenz; Mitliefern in Software erlaubt, Schrift nicht allein verkaufen) | @lv-studio/layout-frame, @lv-studio/studio |
| @fontsource/inter | 5.3.0 | OFL-1.1 | ja (Schriftlizenz; Mitliefern in Software erlaubt, Schrift nicht allein verkaufen) | @lv-studio/layout-frame, @lv-studio/pdf-werkzeug, @lv-studio/studio, @lv-studio/wandler-werkzeug |
| @fontsource/inter-tight | 5.3.0 | OFL-1.1 | ja (Schriftlizenz; Mitliefern in Software erlaubt, Schrift nicht allein verkaufen) | @lv-studio/pdf-werkzeug, @lv-studio/wandler-werkzeug |
| @nodable/entities | 3.1.0 | MIT | ja (permissiv) | fast-xml-parser |
| anynum | 1.0.1 | MIT | ja (permissiv) | strnum |
| fast-xml-builder | 1.3.1 | MIT | ja (permissiv) | fast-xml-parser |
| fast-xml-parser | 5.11.2 | MIT | ja (permissiv) | @lv-studio/gaeb, @lv-studio/import |
| fflate | 0.8.3 | MIT | ja (permissiv) | @lv-studio/import |
| is-unsafe | 2.0.2 | MIT | ja (permissiv) | fast-xml-parser |
| path-expression-matcher | 1.6.2 | MIT | ja (permissiv) | fast-xml-builder, fast-xml-parser |
| pdfjs-dist | 6.5.438 | Apache-2.0 | ja (permissiv, mit (A)GPL-3.0 verträglich) | @lv-studio/gemeinsam |
| react | 19.3.0 | MIT | ja (permissiv) | @lv-studio/gemeinsam, @lv-studio/layout-frame, @lv-studio/pdf-werkzeug, @lv-studio/studio, @lv-studio/wandler-werkzeug |
| react-dom | 19.3.0 | MIT | ja (permissiv) | @lv-studio/layout-frame, @lv-studio/pdf-werkzeug, @lv-studio/studio, @lv-studio/wandler-werkzeug |
| scheduler | 0.28.0 | MIT | ja (permissiv) | react-dom |
| strnum | 2.4.2 | MIT | ja (permissiv) | fast-xml-parser |
| xml-naming | 0.3.0 | MIT | ja (permissiv) | fast-xml-builder, fast-xml-parser |
| zod | 4.6.7 | MIT | ja (permissiv) | @lv-studio/bim, @lv-studio/core, @lv-studio/lv-model, @lv-studio/module-api |
| zustand | 5.0.15 | MIT | ja (permissiv) | @lv-studio/app-state, @lv-studio/layout-frame, @lv-studio/studio |

19 Pakete, alle mit einer Lizenz, die mit AGPL-3.0-or-later verträglich ist.

Die Schriften Inter, Inter Tight, IBM Plex Sans Condensed und IBM Plex Mono (`@fontsource/inter`,
`@fontsource/inter-tight`, `@fontsource/ibm-plex-sans-condensed`, `@fontsource/ibm-plex-mono`) stehen
unter der SIL Open Font License 1.1. Sie werden in die App-Datei eingebettet; die OFL erlaubt das,
solange die Schriften nicht allein verkauft werden und Copyright-Hinweis und Lizenztext jeder
Kopie beiliegen.

MIT und Apache-2.0 verlangen ebenso, dass Copyright-Hinweis und Lizenztext mit dem Programm
weitergegeben werden. Die vollständigen Texte aller Pakete stehen in `THIRD-PARTY-NOTICES.txt`;
die Datei liegt in jedem Release-ZIP und steht in der App unter „Über“.
