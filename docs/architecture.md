# Architecture

A map of the code for a developer who opens this repository for the first time. The ground rules
are in `docs/invariants.md`. How to build a block step by step is in `docs/module-bauen.md`
(German). How to set up and send a change is in `CONTRIBUTING.md`.

## What the program does

LV-Studio is an extensible, modular app that automates HOAI work stages 6 to 8 (Leistungsphasen
6–8). Its first function makes German bills of quantities (Leistungsverzeichnis, LV) from room
lists, door and window lists, tables and existing LVs; more functions follow as new blocks. Every
quantity names the rooms it comes from and a formula in words. The app is one HTML file that runs
in the browser, sends nothing and writes GAEB DA XML, PDF and Excel.

## The layers

```
apps/studio          the app: hosts the frame, one single-file build
  │
apps/frame           the layout: arrangement, skin, the frame's own words
  │
apps/gemeinsam       shared screen parts in controls/ dock/ lv/ pages/
  │
packages/app-state   state, actions, procedures
  │
packages/, modules/  the engine: pure and unit-tested
```

A layer imports from the layers below it, never from a layer above. Every workspace is named
`@lv-studio/<folder>`. The frame is the exception: it is `@lv-studio/layout-frame`.

**The engine** (`packages/` and `modules/`) is plain TypeScript. It uses no React, no DOM and no
Node import. Tests and a few command-line entry points are the exception. Tests sit beside the
code as `src/*.test.ts`. A few packages to start with:
`packages/lv-model` (the LV and the project format), `packages/workflow` (blocks, wires and the
run), `packages/core` (merges proposals into the LV), `packages/gaeb` (GAEB DA XML),
`packages/check` (the quantity check) and `modules/flaechen` (surface trades). A module never
writes the LV. It returns proposals, and `packages/core` merges them. The merge keeps the
planner's manual values (`carryManual()` in `packages/core/src/merge.ts`).

**State** lives in `packages/app-state`. The store (`packages/app-state/src/store.ts`) holds the
app's state and its actions. The screen reads it through `useStore`. The larger steps of an
action are procedures in `packages/app-state/src/procedures/`. A procedure is a set of plain
functions over a snapshot of the state. It does not import the store or zustand at run time.
The store action is its adapter: it reads the state, calls the procedure, applies the writes and
shows the messages. So a procedure is tested without a store.

**Shared screen parts** live in `apps/gemeinsam` („gemeinsam“ means shared). A part writes no
class name, no colour and no word. It draws with the layout's `Design`, which it gets from
`useDesign()` (`apps/gemeinsam/src/controls/design-core.tsx`). The layout styles a part through
its `data-*` attributes. The parts sit in four folders:

| Folder | What is in it | May import from |
|---|---|---|
| `apps/gemeinsam/src/controls/` | the Design, controls, the info view | none of the other three |
| `apps/gemeinsam/src/dock/` | dock, windows, graph, Baukasten, Fahrplan, results, tabs | `controls/` |
| `apps/gemeinsam/src/lv/` | LV grid, table, position view, structure | `controls/` |
| `apps/gemeinsam/src/pages/` | the workflow pages | `controls/`, `dock/`, `lv/` |

Files that every folder needs stay at the top: `session.ts`, `pages.tsx` (the page catalogue
`PAGES`), `texts.ts` (the German words of the parts), `motor.ts` (the actions behind the pages)
and the folder `blocks/`. Each folder has an `index.ts` with named exports. A layout imports them
as `@lv-studio/gemeinsam/controls`, `/dock`, `/lv` and `/pages`, and the top files through
`@lv-studio/gemeinsam/app` (`apps/gemeinsam/src/app.ts`).

**The frame** (`apps/frame`) is the layout. It arranges the shared parts: a top bar with the LV
list and one tab per Workflow, a dock with windows, and the LV grid. `apps/frame/src/layout.tsx`
is its root. Its stylesheet has two layers. `apps/frame/src/frame.css` holds every rule and reads
only tokens. `apps/frame/src/skin-standard.css` is the skin „Standard“: it sets the tokens (colours,
shadows, corners, fonts and type sizes) for the day and the evening theme. The frame's own words are in
`apps/frame/src/strings.ts`.

**The studio** (`apps/studio`) is the app. It hosts the frame and nothing else.
`npm run build:single --workspace @lv-studio/studio` builds it into one file, `lv-studio.html`.

## The one path from rooms to an LV

The planner composes blocks into a workflow. The workflow is executed, not drawn.
`runWorkflow()` in `packages/workflow/src/run.ts` walks the blocks in `executionOrder()` and
carries values along the wires. Each block runs through its runner. `buildRunners()` in
`packages/app-state/src/runners.ts` collects the runners from the blocks' behaviours.

```
store action generateLv
  └─ procedures/generate-lv.ts   what the run needs, what to write after it
       └─ runWorkflow()          walks the blocks, carries values on the wires
            └─ runner per block  calls the engine; proposals go to packages/core
```

This is the only way to an LV: opening the example and the button that makes the LV both take it.
Do not add a second path. `runWorkflow()` never throws: a block that cannot run is reported with
its reason, and the rest of the chain runs. Loading a file does not recalculate the LV.

## A block is three files

Each file is named by the block's id:

| Part | File | Registered in |
|---|---|---|
| Definition: what the block is, its plugs, its help | `packages/workflow/src/blocks/<id>.ts` | `packages/workflow/src/blocks/index.ts` |
| Behaviour: its runner and how the app treats it | `packages/app-state/src/blocks/<id>.ts` | `packages/app-state/src/blocks/index.ts` |
| Surface: the page it opens, its stations, a file at the node | `apps/gemeinsam/src/blocks/<id>.ts` | `apps/gemeinsam/src/blocks/index.ts` |

A new fact about a block goes into one of these three files, never into a new table keyed by
block id. Stored projects may name blocks this version does not know. Ask `shippedBlock(id)`,
`behaviourOf(id)` or `surfaceOf(id)`; each answers `undefined` for an unknown id.

## Where a new thing goes

- **A block:** the three files above, each registered in its `index.ts`. Its domain logic goes
  into a package. `docs/module-bauen.md` walks through it.
- **A page:** its parts go into `apps/gemeinsam/src/pages/`, its words into a `texts-<name>.ts`
  beside them. It gets an entry in `PAGES` and a case in `contentOf()` in
  `apps/gemeinsam/src/pages.tsx`. A block opens it through the `page` of its surface.
- **A skin:** one file of tokens in `apps/frame/src`. It sets the token names of Standard's day
  block under `:root[data-skin='<name>']` and the evening ones under
  `:root[data-skin='<name>'][data-frame-theme='dunkel']`. Its name goes into `FrameSkin` in
  `apps/frame/src/design.tsx`, and `apps/frame/src/layout.tsx` imports it after
  `skin-standard.css`. A skin changes the look only: no arrangement, no feature, no word.
- **A procedure:** one file in `packages/app-state/src/procedures/` with its test beside it.
  The store action stays the adapter, with the same name and signature.
- **Engine behaviour** that a screen needs goes into a package, pure and tested. A component
  calls the function that answers a question, for example `connectionProblem()` or
  `nodeState()`. It never works the answer out again.

## What the tools enforce

- `npm run lint` (Biome). An override in `biome.jsonc` refuses React, Node and zustand imports
  and DOM and Node globals in the engine.
- `npm run typecheck`. The engine compiles against `tsconfig.base.json`, which has no DOM. The
  apps compile against `tsconfig.apps.json`.
- `npm run abhaengigkeiten` (`scripts/abhaengigkeiten.mjs`). A workspace declares exactly the
  `@lv-studio/*` workspaces it imports.
- `npm test` (Vitest). Besides the unit tests, guard tests keep the structure honest:
  - `apps/frame/src/skin.test.ts`: `frame.css` writes no colour and no font family, every token
    it reads is defined, and the test skin `apps/frame/src/test/skin-probe.css` sets exactly
    Standard's token names.
  - `apps/frame/src/style-attributes.test.ts`: every `data-*` attribute the stylesheets select is
    written by a part, and every listed attribute is still selected.
  - `apps/gemeinsam/src/folders.test.ts`: the four folders import only in the allowed direction.
    The few exceptions are listed by file, and the list may only shrink.
  - `apps/frame/src/imports.test.ts`: the frame imports the shared parts only from the folder
    entries, never from the package root.
  - A test in `apps/gemeinsam/src/blocks/`: every `page` of a surface is a page in `PAGES`.
  - The `files.test.ts` beside each `blocks/index.ts`: one file per block, named by its id.
- `scripts/skin-probe.mjs`, the browser probe. It photographs fixed places of the built
  `lv-studio.html` by day and in the evening. `--write <folder>` takes the pictures.
  `--compare <folder>` fails on any pixel or token that differs. With `--skin <css file>`, the
  pictures show the frame in a skin that is not built in. Run it when a change to the frame
  must not show.
