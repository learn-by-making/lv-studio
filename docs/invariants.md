# Invariants and domain rules

The ground rules of LV-Studio's code. Every change, by a person or an assistant, keeps them.
`CONTRIBUTING.md` has the short German version.

## Invariants

### Architecture

- **No runtime network requests.** No CDN, web font, analytics or telemetry; fonts come via
  `@fontsource`. Check after dependency changes:
  `grep -roh "https\?://[^\"']*" apps/<app>/dist | sort -u` — only XML namespaces and library
  error links may appear.
- **Everything outside `apps/` and `packages/app-state` is pure**: no React, no DOM, unit-tested.
  The browser storage adapter belongs in the app. The compiler (no DOM lib in
  `tsconfig.base.json`) and a lint override in `biome.jsonc` enforce it.
- **Modules never write the LV.** A module returns `PositionProposal[]`; `packages/core` merges and
  owns locks, manual values, conflicts and the log. Core modules take the same path
  (guard: `packages/tests/src/bim-bridge.test.ts`).
- **A regeneration keeps the manual layer.** `carryManual()` (`packages/core/src/merge.ts`) puts
  overrides, unlocked fields and hand-written positions back onto a new LV; a moved source value
  becomes a `Conflict`, never a silent overwrite.
- **Relations live in the shared model.** An opening has `rooms` (one entry if the other side is
  unknown). Never infer the second room.
- **Project format is versioned.** A change bumps `SCHEMA_VERSION`
  (`packages/lv-model/src/schema.ts`) and adds a migration plus a test in
  `packages/core/src/project.ts`. Stored field names are English, stored values German.
- **A file this app wrote is read back without guessing.** Templates for others to fill in carry
  the `# lv-studio-Vorlage gbn-vorlage/1` marker; `recogniseTemplate()` (`packages/template`) is
  the only reader. A new outbound-and-back format gets a marker too.
- **German UI, English code.** Only what the user reads is German: UI strings in one `strings.ts`
  per app, de-DE number formatting. Names in code (functions, types, variables) and comments are
  English. Status is never carried by colour alone — icon, label, weight or border as well. An
  English UI will come as `const en: typeof de` plus a test that every key the code uses exists.
- **The PDF embeds no font.** Helvetica only; text is measured against
  `packages/pdf/src/metrics.ts` before it is written.
- **Fictional data only** in tests, examples and screenshots.
- **Dependencies** only under licences compatible with AGPL-3.0-or-later (MIT, BSD, ISC,
  Apache-2.0 and the like). Then run `node scripts/lizenzen.mjs` (CI checks with `--pruefen`).
- **A workspace declares the `@lv-studio/*` workspaces it imports, and only those** (imported only by
  tests: `devDependencies` is enough), with a matching tsconfig `references` entry; CI checks with
  `node scripts/abhaengigkeiten.mjs --pruefen`.
- **The info view keeps its notice.** `apps/gemeinsam/src/controls/about.tsx` holds the legal notice of
  every app: copyright „© 2026 die Mitwirkenden von learnbymaking.com“, licence without warranty,
  source, and „Beruht auf LV-Studio von learnbymaking (learnbymaking.com)“ (§ 7 AGPL, `NOTICE`).
  Its wording is fixed.

### Values and quantities

- **Missing is never zero.** A room without a clear height is skipped with a reason; a missing
  price stays `null`; an empty cell stays empty into the position.
- **A value says where it came from.** `ConfirmableValue.source` is `vorbelegt` (our placeholder),
  `atv` (only with `clause`), `eigene` or `planer`. Never set `atv` without the clause in hand.
- **Rule values have three states**: set + confirmed, set + unconfirmed, `null` = not applied.
  `0` is not neutral. `confirmAllRules` leaves empty values empty. Never set `confirmed: true` in
  `modules/flaechen/src/rules.ts`.
- **Traceability.** Every quantity keeps its rooms and a formula in words. Every manual value keeps
  its original, timestamp and (if given) reason. The log is append-only.
- **Measured beats flat.** Use the model's dimension (e.g. the door's own width); the flat figure
  is only the fallback, and the formula says which path was taken.
- **The unit is the calculation rule.** `measures` lists only what the data can yield. Changing a
  measure recalculates the quantity, sets the unit price to `null` and is logged.
  `isLumpSumOverRooms()` is the one place that answers whether a quantity is a sum of rows.
- **A breakdown row says what it is about**: `Contribution.subjectKind` (`raum`, `tuer`,
  `einbau`), answered by `subjectOf()`.
- **A fixture belongs to one room and one component.** An unmappable component leaves the row out
  with a reason. Fixture thresholds (`floorFixtureMinArea`, `paintFixtureMinArea`) ship empty.
- **A derived quantity needs the planner's factor.** `thicknessFrom()` reads it from the
  designation and says what it understood; proposed once per designation, `vorbelegt`. No factor,
  no quantity — reported by name.
- **A division between parts is a placeholder until confirmed** (e.g. „÷ 2 (gleichmäßig, vom
  Planer zu bestätigen)“), with a warning until then.
- **Grouping is a decision.** `ComponentMapping.groupBy` and `ListSettings.groupBy` start so that
  nothing is merged that nobody chose to merge. A value that differs within one position is
  reported, not written into its text.
- **A unit comes from the heading, never from the values** (`unitOf()`, anchored to the end).
- **`packages/mengenfaecher` stays separate from Listen → LV**: one component, several billable
  quantities.

### Lists and BIM

- **Listen → LV takes any list; a kind is only a preset.** Columns without a field are free
  columns (`listColumns()`); product columns never are. The quantity is the row count or one
  column's sum; rows without it are left out and named.
- **Selection in one place only**: `selectElements()` (`modules/bim/src/elements.ts`). Listen → LV
  never filters.
- **A missing value is not a „no".** `judge()` returns `unklar` for it; such elements are counted
  and left out unless the planner ticks „mitnehmen“ (guard: `modules/bim/src/selection.test.ts`).
- **A takeoff offers only what the model has.** `elementFields()` shows coverage; partly filled
  fields are not ticked by default.
- **Geometry is read, never approximated.** `modules/bim/src/plan.ts` builds a polygon only from a
  polyline or rectangle with a vertical z axis; anything else stays out with a reason. The derived
  area (`Geometrie`) ranks last in `defaultMapping()`.
- **A column is never named from a guess.** `TYPE_ATTRIBUTES` (`modules/bim/src/elements.ts`)
  holds only attributes verified for IFC2x3 and IFC4.
- **Two documents that disagree are reported, never merged.** „Not covered“ is one coverage line,
  not one warning per room.

### Texts and checks

- **A product name reaches a position only when ticked.** `packages/lv-model/src/product.ts`:
  neutral criteria go in, the name per field only by tick, the equivalence phrase added once.
  `looksLikeProduct()` excludes „Typ“ and „Bauart“.
- **No standard wording, no preliminary notes.** Rule sets carry numbers and citations (clause
  **and edition**), never text (guard: `packages/tests/src/ruleset.test.ts`). Confirmation does not
  travel with a rule set; an entry with another unit is not applied. `TopicCatalogue` ships with
  empty references.
- **LV-Studio writes only blocks about its own work** (sources, applied/empty rule values,
  calculation paths, skipped items), regenerated and marked `origin: 'erzeugt'`.
- **A placeholder without a value drops its whole line**, and the dropped lines are reported.
- **`ProjectField.usedIn` names this app's outputs**, not legal requirements. Only `bauvorhaben`
  claims `gaeb`.
- **A check reports, it never changes.** `packages/check` returns `Finding[]`; every finding has
  `evidence`. Thresholds are plausibility bands, `vorbelegt`, „auffällig“ not „falsch“;
  `CheckResult.ran` / `.notRun` keep „nichts gefunden“ and „nicht geprüft“ apart.
- **Ask the numbers, not the prose.** `perimeterBased()` decides from perimeter, height and area,
  never from a regex on the formula text.

## Domain rules: ask, don't guess

VOB/C (ATV) rules and GAEB element names, order and attributes are not recalled from memory.
The GAEB export is **checked against the official XSD 3.3** (`docs/was-geprueft-ist.md`) and
**imported into an AVA program without errors** (X81–X83); X82 and X84 exported from that AVA are
read back and matched by OZ. That is one AVA program, not all. Change the structure only against
the XSD (`scripts/gaeb-xsd-pruefen.py`) or a real AVA import, with a golden test; never commit XSD
files. X84/X86: `exportGaebPriced` (`packages/gaeb/src/priced.ts`). Every written GAEB file passes
`checkGaebStructure` in `gaeb-files.test.ts` and `ava-round-trip.test.ts`; with
`GAEB_XSD_DIR=<unpacked GAEB ZIPs>` they also run the official XSD 3.3/3.2. New uncertainties go
into `docs/open-questions-gaeb.md`.
