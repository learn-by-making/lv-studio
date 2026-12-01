/**
 * A node of the Baukasten graph, in every layout:
 *
 * - `NodeSign`: ⊗ for an error, ! for a warning, top right on the node. A button with its
 *   state in words (`aria-label`, `title`): the sign is never the only carrier, nor the colour.
 *   Clicking it opens the node's parameter window on „i".
 * - `NodeParameter`: the window that opens over the graph, top right, when a node is clicked.
 *   Head in the family colour with the block's name and the node's own name; tabs
 *   „Einstellungen" (files, the block's page) and „Allgemein" (name, family, ports, remove); head
 *   signs „?" (what the block does — the long text the Übersicht no longer shows) and „i" (state:
 *   last run, results, error, warnings). Escape and × close it.
 *
 * What state a node is in comes from `knotenZustand()` in `@lv-studio/app-state` — never derived
 * here. The parts draw with the layout's `Design`; colours come from the layout's CSS through
 * `data-bk-farbe` (`familieFarbe`) and `data-zustand`.
 */
import { type BlockFile, fingerprintFilesNow, type RunBase, type NodeState, nodeState, readingReportOf, useGraphLock, useStack, useStore } from '@lv-studio/app-state';
import { readXlsx } from '@lv-studio/import';
import { asBlockFile } from './block-file.js';
import {
  blockById,
  blockRetirement,
  definitionOf,
  classificationOf,
  familyColour,
  familyInfo,
  instanceLabel,
  INPUT_NODE_ID,
  OUTPUT_NODE_ID,
  portSlots,
  PORT_NAME,
  portFamily,
  WORKFLOW_NODE_ID,
  workflowAtPath,
  reportId,
} from '@lv-studio/workflow';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { isLvTrack } from '@lv-studio/stapel';
import { useDesign } from './design.js';
import { navigate } from './frame.js';
import { select, selectionNow } from './selection.js';
import { importFile, loadIntoBlock, removeNode, renameNode, type SourceKind } from './motor.js';
import { NodeRefreshSettings, useRunMarks } from './refresh.js';
import { ResultFormatChoice } from './result-tile.js';
import { PlugSettings } from './plug-settings.js';
import { SettingGroup, type SettingsView } from './setting-lock.js';

/** The state of node `id` on the level the Baukasten shows. */
export function useNodeState(id: string): NodeState {
  const workflow = useStore((s) => s.workflow);
  const path = useStore((s) => s.kitPath);
  const report = useStore((s) => s.runReport);
  const state = useRunBase();
  // Prüfpunkte, „ungeprüft“ and what changed on other levels.
  const marks = useRunMarks();
  return nodeState({ workflow: workflowAtPath(workflow, path), report, path: path, state: state, marks }, id);
}

/** What the blocks looked like at the last run, to tell an out-of-date node (↻). */
export function useRunBase(): RunBase | undefined {
  const run = useStore((s) => s.runFingerprints);
  // The block files with the active Stände' checksums: what the run's fingerprints were made with.
  const files = useStore(fingerprintFilesNow);
  return useMemo(() => (run ? { run: run, files: (id: string) => files[id] ?? [] } : undefined), [run, files]);
}

/** The words of a state: its reason first, else its warnings. For the sign's label and the „i" view. */
function reasonOf(z: NodeState, t: ReturnType<typeof useDesign>['texts']['node']): string {
  if (z.error) return z.error.kind === 'eingangFehlt' ? t.inputMissing : z.error.text;
  return z.warnings.map((w) => t.warning[w.kind]?.(w.count) ?? w.kind).join(' · ');
}

/** The states that want attention: ⊗ fehlt, ↻ aktualisieren, ! prüfen, ◌ wartet. */
const WITH_SIGN = new Set(['fehler', 'veraltet', 'warnung', 'wartet']);

/** ⊗, ↻, ! or ◌ on a node; nothing for the other states (planned keeps its own mark). */
export function NodeSign({ id, onOpen }: { id: string; onOpen: () => void }) {
  const { texts } = useDesign();
  const t = texts.node;
  const z = useNodeState(id);
  const block = useStore((s) => workflowAtPath(s.workflow, s.kitPath).blocks.find((b) => b.id === id));
  const path = useStore((s) => s.kitPath);
  // A Workflow node whose LV is current, with only Bausteine behind it not (`RunMarks.behind`).
  const behind = useRunMarks().behind.has(reportId(path, id));
  if (!block || !WITH_SIGN.has(z.stage)) return null;
  const label = t.signLabel(instanceLabel(block), t.tier[z.stage] ?? z.stage, reasonOf(z, t));
  return (
    <button
      type="button"
      data-knoten-zeichen={z.stage}
      aria-label={label}
      title={label}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        onOpen();
        // After the layout opened the node (which may show „Einstellungen“ first): „i“.
        showNodeView('info');
      }}
    >
      {t.sign[z.stage]}
      {/* Status is never a sign alone: „nicht aktuell“ stands beside ↻ on the node. */}
      {z.stage === 'veraltet' ? <span data-knoten-wort={behind ? 'behind' : ''}>{` ${behind ? texts.refresh.staleBehind : t.tier[z.stage]}`}</span> : null}
    </button>
  );
}

/* ---------- which view the window shows (the sign opens „i") ---------- */

export type NodeView = 'einstellungen' | 'allgemein' | 'hilfe' | 'info';

let view: NodeView = 'einstellungen';
const listener = new Set<() => void>();

/** Open the parameter window on this view next (the ⊗ opens „i"). */
export function showNodeView(a: NodeView): void {
  view = a;
  for (const h of listener) h();
}

function useView(): NodeView {
  return useSyncExternalStore(
    (h) => {
      listener.add(h);
      return () => listener.delete(h);
    },
    () => view,
  );
}

/* ---------- where a block's settings live ---------- */

/** The shared page that holds a block's values, by catalogue id (`PAGES` in seiten.tsx). */
const BLOCK_PAGE: Readonly<Record<string, string>> = {
  raumliste: 'quellen',
  tuerliste: 'quellen',
  einbauten: 'quellen',
  bim: 'quellen',
  // The blocks of the workflow kinds whose values have a shared page (`stationPage`).
  'modell-lesen': 'quellen',
  'tabelle-gaeb': 'export',
  'pdf-schreiben': 'export',
  baustelleneinrichtung: 'titel',
  geruest: 'titel',
  stundenlohn: 'titel',
  flaechengewerke: 'vorgaben',
  mengencheck: 'pruefregeln',
  lv: 'export',
  vorbemerkungen: 'vorbemerkungen',
  projektbeschreibung: 'projekt',
  mengenfaecher: 'faecher',
  leistungsfaecher: 'faecher',
  bauteilvorgaben: 'bauteile',
  'leitfabrikat-liste': 'bauteile',
  'bim-pruefung': 'bim',
  preisspiegel: 'preisspiegel',
  'preisdatenbank-uebernehmen': 'preisdatenbank',
  schaetzpreise: 'auffaecherung',
  kostenabgleich: 'kennwerte',
  'ava-austausch': 'ava',
  'ava-rueckimport': 'ava',
  vergabeterminplan: 'termine',
  wandler: 'wandler',
  'plan-ansicht-pdf': 'pdf-plan',
  'mengen-aus-pdf': 'pdf-plan',
  'pdf-kommentare': 'punkte',
  hinweistabelle: 'punkte',
  einarbeiten: 'punkte',
  vorlagenbibliothek: 'bibliothek',
  grundlagenregister: 'register',
  'assign-quantities': 'mengen-zuordnen',
  list2lv: 'liste',
};

/** The page of a block's values, or `null` (its values are only on a per-layout page, or it has none). */
export function pageForBlock(definition: string): string | null {
  return BLOCK_PAGE[definition] ?? null;
}

/**
 * Blocks that read a file directly at the node: the sources through the one import
 * (`importFile`), the others into the block (`bausteinDateiLaden`). File types as their pages
 * offer them. A block whose file needs more (a bidder for an offer) is loaded on its page.
 */
const FILE_LOAD: Readonly<Record<string, { accept: string; source?: SourceKind; replace?: boolean }>> = {
  raumliste: { accept: '.xlsx,.xls,.csv', source: 'raumliste' },
  tuerliste: { accept: '.xlsx,.xls,.csv', source: 'tuerliste' },
  einbauten: { accept: '.xlsx,.xls,.csv', source: 'einbauten' },
  bim: { accept: '.ifc', source: 'bim' },
  herstellertexte: { accept: '.txt,.md', replace: false },
  'leitfabrikat-liste': { accept: '.xlsx' },
  schaetzpreise: { accept: '.xlsx,.csv,.x82,.X82' },
  'kostenberechnung-lesen': { accept: '.xlsx' },
  'ava-rueckimport': { accept: '.x82,.X82,.x84,.X84,.x86,.X86' },
  'pdf-kommentare': { accept: '.pdf,.csv,.xlsx' },
  // The two reading blocks hold one file each; a new one replaces the old.
  'excel-tabelle': { accept: '.xlsx,.xlsm,.csv', replace: true },
  'gaeb-tabelle': { accept: '.x81,.X81,.x82,.X82,.x83,.X83,.x84,.X84,.x86,.X86,.xml,.XML', replace: true },
};

/** The sheet names of an Excel file a block holds; `null` for CSV, text or an unreadable file. */
function sheetsOf(file: BlockFile | undefined): { names: string[]; first: string } | null | 'unreadable' {
  if (!file || typeof file.inhalt === 'string' || !/\.xls[xm]$/i.test(file.name)) return null;
  try {
    const sheets = readXlsx(file.inhalt).sheets;
    // The block's own default (`excelToTable`): the first sheet with rows.
    const first = (sheets.find((x) => x.rows.length > 1) ?? sheets[0])?.name ?? '';
    return { names: sheets.map((x) => x.name), first };
  } catch {
    return 'unreadable';
  }
}

/**
 * „Excel → Tabelle“: the sheet to read (block config `blatt`), offered only when the file has more
 * than one. A choice recalculates at once, as every setting does.
 */
function SheetChoice({ id, editable }: { id: string; editable: boolean }) {
  const { ui, texts, services, classes } = useDesign();
  const file = useStore((s) => s.blockFiles[id]?.at(-1));
  const chosen = useStore((s) => workflowAtPath(s.workflow, s.kitPath).blocks.find((b) => b.id === id)?.config.blatt);
  const sheets = useMemo(() => sheetsOf(file), [file]);
  if (sheets === 'unreadable') return <p className={classes.quiet}>{texts.node.sheetUnread}</p>;
  if (!sheets || sheets.names.length < 2) return null;
  const value = typeof chosen === 'string' && sheets.names.includes(chosen) ? chosen : typeof chosen === 'number' ? (sheets.names[chosen] ?? sheets.first) : sheets.first;
  if (!editable) {
    return (
      <p data-setting-value="blatt">
        <span className={classes.strong}>{texts.node.sheet}</span> {value}
      </p>
    );
  }
  return (
    <div data-kp-blatt={value}>
      <ui.Choice
        label={texts.node.sheet}
        name={`blatt-${id}`}
        value={value}
        list={sheets.names.length > 4}
        options={sheets.names.map((n) => ({ value: n, label: n }))}
        onChoice={(n) => {
          useStore.getState().setBlockConfig(id, { blatt: n });
          void services.recalculate();
        }}
      />
    </div>
  );
}


/* ---------- the parts of the window (also in „Eigenschaften“, 3b-1) ---------- */

/** The block at `id` on the level the Baukasten stands on, and its definition. */
function useKitBlock(id: string) {
  const block = useStore((s) => workflowAtPath(s.workflow, s.kitPath).blocks.find((b) => b.id === id));
  return { block, def: block ? definitionOf(block) : undefined };
}

/**
 * What a block on the Baukasten's level can be set to: its files, the way to its page (`onPage`), the
 * plugs of IN and OUT, the result formats and „einfrieren“ / Prüfpunkt (and ↻ in the normal view). Keyed by the plain id
 * on that level, like every Baustein part. `view` says where it is drawn (3b-2): in the Baukasten
 * (`kit`) every group is editable and has its lock tick; in the window „Eigenschaften“ (`normal`) a
 * locked group is read only. The plugs are workflow editing and cannot be locked. `fileNames: false`
 * leaves out the list of the block's file names where the caller names each file already („Datei“ in
 * „Eigenschaften“: each name once).
 */
export function NodeSettings({
  id,
  onPage,
  view,
  fileNames = true,
}: {
  id: string;
  onPage?: (page: string) => void;
  view: SettingsView;
  fileNames?: boolean;
}) {
  const { ui, texts, services, classes } = useDesign();
  const t = texts.node;
  const files = useStore((s) => s.blockFiles[id]);
  const { block, def } = useKitBlock(id);
  // Why ↻ cannot run this block (the node's own reason), for „Eigenschaften“.
  const z = useNodeState(id);
  if (!block || !def) return null;
  const cannotRun = z.stage === 'fehler' ? reasonOf(z, t) : z.stage === 'geplant' ? t.plannedSentence : null;
  const boundary = block.definition === INPUT_NODE_ID || block.definition === OUTPUT_NODE_ID;
  const load = FILE_LOAD[def.id];
  const page = pageForBlock(def.id);
  const fileKinds = (def.files?.inputs ?? []).map((f) => f.label).join(', ') || load?.accept || '';
  const fetch = () => {
    if (!load) return;
    services.chooseFile(load.accept, (f) => {
      void (async () => {
        if (load.source) await importFile(f, load.source);
        else {
          // Loading does not recalculate: the block shows the file, the rest is „nicht aktuell“.
          await loadIntoBlock(def.id, await asBlockFile(f), { instanceId: id, ...(load.replace === undefined ? {} : { replace: load.replace }) });
        }
        services.reportMessage(t.fileLoaded(f.name));
      })();
    });
  };
  return (
    <>
      {load ? (
        <SettingGroup id={id} setting="files" view={view}>
          {(editable) => (
            <div data-kp-dateien="">
              <p className={classes.strong}>{t.files}</p>
              {files && files.length > 0 && fileNames ? (
                <ul>
                  {files.map((d) => (
                    <li key={d.name}>{d.name}</li>
                  ))}
                </ul>
              ) : load.source || (files && files.length > 0) ? null : (
                <p className={classes.quiet}>{t.noFile}</p>
              )}
              {editable ? (
                <ui.Button kind="haupt" onClick={fetch} data={{ 'data-kp-datei-laden': def.id }}>
                  {t.loadFile(fileKinds)}
                </ui.Button>
              ) : null}
              {def.id === 'excel-tabelle' ? <SheetChoice id={id} editable={editable} /> : null}
            </div>
          )}
        </SettingGroup>
      ) : null}
      {page && onPage ? (
        <div data-kp-seite={page}>
          <p className={classes.quiet}>{t.pageSentence}</p>
          <ui.Button onClick={() => onPage(page)} data={{ 'data-kp-seite-oeffnen': page }}>
            {t.openPage}
          </ui.Button>
        </div>
      ) : null}
      {boundary ? <PlugSettings id={id} /> : null}
      {!load && !(page && onPage) && !boundary ? (
        <p className={classes.quiet}>{page ? t.pageSentence : def.inputs.length > 0 ? t.noSettings : t.noAtNode}</p>
      ) : null}
      <ResultFormatChoice id={id} view={view} />
      <NodeRefreshSettings id={id} view={view} cannotRun={cannotRun} />
    </>
  );
}

/**
 * The node's own name, saved when typed out (Enter or leaving the field). A caller showing another
 * node gives it a new `key`, so a draft never moves to another node. `view` as for `NodeSettings`:
 * locked in the normal view, the name is shown and not offered for typing (3b-2).
 */
export function NodeName({ id, view }: { id: string; view: SettingsView }) {
  const { ui, texts, classes } = useDesign();
  const { block } = useKitBlock(id);
  const [draft, setDraft] = useState<string | null>(null);
  if (!block) return null;
  return (
    <SettingGroup id={id} setting="name" view={view}>
      {(editable) =>
        editable ? (
          <ui.Input
            key={id}
            label={texts.node.name}
            value={draft ?? instanceLabel(block)}
            onChange={setDraft}
            onDone={() => {
              if (draft !== null) renameNode(id, draft);
              setDraft(null);
            }}
          />
        ) : (
          <p data-setting-value="name">
            <span className={classes.strong}>{texts.node.name}</span> {instanceLabel(block)}
          </p>
        )
      }
    </SettingGroup>
  );
}

/** What the block does („?“): the catalogue's long text, planned or replaced. */
export function NodeHelp({ id, retiredNote = true }: { id: string; /** False where the note stands already (Eigenschaften). */ retiredNote?: boolean }) {
  const { texts, classes } = useDesign();
  const t = texts.node;
  const { def } = useKitBlock(id);
  if (!def) return null;
  const replaced = def.replacedBy ? blockById(def.replacedBy)?.name ?? def.replacedBy : null;
  return (
    <div data-kp-hilfe-text="">
      <p>{def.description}</p>
      {!def.available ? <p className={classes.strong}>{t.plannedSentence}</p> : null}
      {replaced ? <p>{t.replacedBy(replaced)}</p> : null}
      {retiredNote ? <RetiredNote definition={def.id} /> : null}
    </div>
  );
}

/**
 * The sentence for a retired block: „wird nicht mehr angeboten“ with the catalogue's
 * reason, and that it stays and runs in this project. Shown in a node's help and info, the station
 * view and „Eigenschaften“; nothing for any other block. A sign and words, never colour alone.
 */
export function RetiredNote({ definition }: { definition: string | undefined }) {
  const { texts, classes } = useDesign();
  const r = definition ? blockRetirement(definition) : null;
  if (!r) return null;
  return (
    <p data-retired="" className={classes.strong}>
      {texts.node.retiredSign} {texts.node.retired(r.reason)}
    </p>
  );
}

/** ⊘ „nicht mehr angeboten“ on the node of a retired block; the reason as its title. */
export function NodeRetired({ id }: { id: string }) {
  const { texts, classes } = useDesign();
  const { def } = useKitBlock(id);
  const r = def?.retired;
  if (!r) return null;
  return (
    <span data-node-retired="" className={classes.small} title={texts.node.retired(r.reason)}>
      {texts.node.retiredSign} {texts.node.retiredWord}
    </span>
  );
}

/** The node's state („i“): its stage, its results, its error and its warnings. */
export function NodeInfo({ id }: { id: string }) {
  const { texts, classes } = useDesign();
  const t = texts.node;
  const z = useNodeState(id);
  // What a reading block wrote about its file: the sheet, the header row, merged cells, the GAEB phase.
  const bundle = useStore((s) => s.runReport?.outputs.get(reportId(s.kitPath, id)));
  const reading = useMemo(() => readingReportOf(bundle), [bundle]);
  const more = (lines: string[]) => (
    <ul>
      {/* Two lines may read the same: the position keeps them apart. */}
      {lines.slice(0, 5).map((x, i) => (
        <li key={`${i}:${x}`}>{x}</li>
      ))}
      {lines.length > 5 ? <li className={classes.quiet}>{t.andFurther(lines.length - 5)}</li> : null}
    </ul>
  );
  return (
    <div data-kp-info-text="">
      <dl data-kp-angaben="">
        <dt>{t.state}</dt>
        <dd data-kp-stufe={z.stage}>
          {t.sign[z.stage] ? `${t.sign[z.stage]} ` : ''}
          {t.tier[z.stage]}
        </dd>
        <dt>{t.results}</dt>
        <dd>{z.results.length > 0 ? z.results.map((e) => t.result(PORT_NAME[e.port] ?? e.port, e.count)).join(' · ') : t.noResults}</dd>
      </dl>
      {z.error ? (
        <div data-kp-fehler="">
          <p className={`${classes.strong} ${classes.warning}`}>
            {t.sign.fehler} {t.error}
          </p>
          <p>{z.error.kind === 'eingangFehlt' ? t.inputMissing : z.error.text}</p>
        </div>
      ) : null}
      {z.warnings.length > 0 ? (
        <details data-kp-warnungen="">
          <summary className={classes.strong}>
            {t.sign.warnung} {t.warnings} ({z.warnings.length})
          </summary>
          <ul>
            {z.warnings.map((w, i) => (
              <li key={`${i}:${w.kind}`} data-kp-warnung={w.kind}>
                {t.warning[w.kind]?.(w.count) ?? w.kind}
                {w.texts.length > 0 ? more(w.texts) : null}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      {reading.length > 0 ? (
        <div data-kp-bericht={reading.length}>
          <p className={classes.strong}>{t.report}</p>
          {more(reading)}
        </div>
      ) : null}
    </div>
  );
}

/* ---------- the general part (the window's „Allgemein“, and „Eigenschaften“ in the frame) ---------- */

/**
 * The node's general part: its own name (unless `name` is false, where the caller names it already),
 * the block, its family, its ports (a plug by its own name; a free one as „frei“), and the
 * actions „hineinsteigen“ (a Workflow node) and „Aus dem Workflow nehmen“ (not while the graph is
 * locked, 732). `onDone` runs before an action (the window closes). Keyed by the plain id on the
 * Baukasten's level, like every node part.
 */
export function NodeGeneral({ id, onDone, name: withName = true }: { id: string; onDone?: () => void; name?: boolean }) {
  const { ui, texts } = useDesign();
  const t = texts.node;
  // „Graph gesperrt“: no „Aus dem Workflow nehmen“ here either.
  const locked = useGraphLock((g) => g.locked);
  const { block, def } = useKitBlock(id);
  if (!block || !def) return null;
  const family = classificationOf(def.id)?.family ?? null;
  const portWords = (side: 'in' | 'out') =>
    portSlots(block, side)
      .map((s) => (s.kind ? `${s.label ?? PORT_NAME[s.kind]} (${portFamily(s.kind)})` : `${s.label ?? t.plugFree} (${t.plugFree})`))
      .join(', ');
  return (
    <>
      {/* Another node starts with a fresh draft (the key). */}
      {withName ? <NodeName key={id} id={id} view="kit" /> : null}
      <dl data-kp-angaben="">
        <dt>{t.block}</dt>
        <dd>{def.name}</dd>
        <dt>{t.family}</dt>
        <dd>{family ? `${family} ${familyInfo(family).name}` : '—'}</dd>
        <dt>{t.inputs}</dt>
        <dd>{portWords('in') || t.no}</dd>
        <dt>{t.outputs}</dt>
        <dd>{portWords('out') || t.no}</dd>
      </dl>
      <ui.Row kind="aktionen">
        {block.definition === WORKFLOW_NODE_ID ? (
          <ui.Button
            onClick={() => {
              onDone?.();
              openWorkflowNode(id);
            }}
          >
            {t.into}
          </ui.Button>
        ) : null}
        {locked ? null : (
          <ui.Button
            data={{ 'data-kp-entfernen': id }}
            onClick={() => {
              onDone?.();
              void removeNode(id);
            }}
          >
            {t.remove}
          </ui.Button>
        )}
      </ui.Row>
    </>
  );
}

/* ---------- the window ---------- */

export function NodeParameter({
  id,
  onClose,
  onPage,
}: {
  id: string;
  onClose: () => void;
  /** Opens a shared page (`pageForBlock`); without it, the window says where the values are. */
  onPage?: (page: string) => void;
}) {
  const { texts } = useDesign();
  const t = texts.node;
  const a = useView();
  const panel = useRef<HTMLDivElement>(null);
  const level = useStore((s) => workflowAtPath(s.workflow, s.kitPath));
  const z = useNodeState(id);
  const block = level.blocks.find((b) => b.id === id);
  const def = block ? definitionOf(block) : undefined;
  // Focus the window when it opens on a node, so Escape closes it right away.
  // biome-ignore lint/correctness/useExhaustiveDependencies: on another node only
  useEffect(() => {
    panel.current?.focus();
  }, [id]);
  if (!block || !def) return null;
  const name = instanceLabel(block);
  const family = classificationOf(def.id)?.family ?? null;
  const colour = family ? familyColour(family) : undefined;
  const tab = a === 'einstellungen' || a === 'allgemein' ? a : null;

  const headerButton = (on: NodeView, sign: string, label: string) => (
    <button type="button" data-kp-kopfknopf={on} aria-pressed={a === on} aria-label={label} title={label} onClick={() => showNodeView(a === on ? 'einstellungen' : on)}>
      {sign}
    </button>
  );

  return (
    <div
      ref={panel}
      role="dialog"
      aria-label={t.window(name)}
      tabIndex={-1}
      data-knoten-parameter={id}
      data-bk-farbe={colour}
      data-bk-family={family ?? undefined}
      data-zustand={z.stage}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          onClose();
        }
      }}
    >
      <div data-kp-kopf="">
        <span data-kp-titel="">
          <span data-kp-art="">{def.name}</span>
          {/* A node not renamed says its name once („OUT“, not „OUT OUT“). */}
          {name !== def.name ? <span data-kp-name="">{name}</span> : null}
        </span>
        <span data-kp-knoepfe="">
          {headerButton('hilfe', t.helpSign, t.help)}
          {headerButton('info', t.infoSign, `${t.info}: ${t.tier[z.stage] ?? z.stage}`)}
          {z.stage === 'fehler' || z.stage === 'warnung' ? (
            <span data-kp-stufe={z.stage} aria-hidden="true">
              {t.sign[z.stage]}
            </span>
          ) : null}
          <button type="button" data-kp-schliessen="" aria-label={t.close} title={t.close} onClick={onClose}>
            {t.closeSign}
          </button>
        </span>
      </div>
      <div data-kp-reiter="" role="tablist" aria-label={t.window(name)}>
        {(['einstellungen', 'allgemein'] as const).map((r) => (
          <button key={r} type="button" role="tab" aria-selected={tab === r} data-kp-tab={r} onClick={() => showNodeView(r)}>
            {t[r]}
          </button>
        ))}
      </div>
      {tab ? (
        <div data-kp-inhalt={a} role="tabpanel" aria-label={t[tab]}>
          {tab === 'einstellungen' ? <NodeSettings id={id} view="kit" {...(onPage ? { onPage } : {})} /> : <NodeGeneral id={id} onDone={onClose} />}
        </div>
      ) : (
        <section data-kp-inhalt={a} aria-label={a === 'hilfe' ? t.help : t.info}>
          {a === 'hilfe' ? <NodeHelp id={id} /> : <NodeInfo id={id} />}
        </section>
      )}
    </div>
  );
}

/**
 * Opening a Workflow node, by a double-click on it or by „hinein“: on the top of the LV track it opens that Workflow as its
 * tab does (the Baukasten steps in with it), deeper it steps in. The node was chosen
 * first for „Eigenschaften“, and after stepping in it is no longer on the level shown — that
 * selection is dropped, or the window said „Dieser Baustein ist im offenen Workflow nicht zu finden.“
 */
export function openWorkflowNode(id: string): void {
  const sel = selectionNow();
  if (sel?.kind === 'block' && sel.id === id) select(null);
  const sp = useStack.getState();
  const track = sp.stack?.tracks.find((t) => t.id === sp.activeTrack);
  // The same target as the Workflow's tab (`navigationModel`).
  if (track && isLvTrack(track) && useStore.getState().kitPath.length === 0) navigate({ kind: 'workflow', phase: track.phase, track: track.id, trade: track.trade ?? null, station: null, node: id });
  else useStore.getState().kitIn(id);
}
