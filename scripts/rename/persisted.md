# Stored names that stay German

These names are written to files or browser storage. Renaming one changes the format: it needs a
new version, a migration and a test. Field names are English; what is listed here is not.

- Every stored **string value**: position kinds, alternative roles, output purposes, provenance
  words, status and state words, `PhaseKey`, `OutputName`, template keys, block ids, `'alle'`,
  `ItemKind`, `TaskGroup`.
- The own-block format `lvstudio-baustein/1` and the library `lvstudio-bausteinbibliothek/1`.
- The inner shapes of `workState.m3`, `formSheets`, `billing`, `contract`, `ownBlocks`; `SumRule`
  keys; block `config` keys (`workflow`, `nachlaesse`, `anzeige`, `auswahl` …).
- The tools' data in `ProjectStack.tools` (`dates`, `bimCheck`, `filing`, `mailbox` =
  `lvstudio-post/1` with its log `am`/`wer`/`was`, `constructionPlan`, `priceIndex`, `ava`) and the
  filing log `protokoll.jsonl` (`am`, `wer`, `was`, `spur`).
- Exchange formats: `lvstudio-positionen/1`, `lvstudio-lv/1`, the proposal file, the internal
  clipboard JSON.
- Browser storage: pinned slips, the position view choice, references, window frames, the palette.
- `data-` attributes and CSS classes.
- Placeholders in result file names (`{datum}`, `{projekt}`, `{spur}`, `{baustein}`, `{art}`): the
  planner reads and writes them.
