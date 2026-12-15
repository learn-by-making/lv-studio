/**
 * The window „Werkzeugkasten“ of the PDF tool (PW5): sets of tools, each tool a marking set up once. A click on
 * a tool chooses it with all its presets: the drawing tool of its kind, and the next markings drawn get its
 * Betreff, Ebene, OZ, height, symbol, colour, line and column values (the session applies them,
 * `applyTool` in plaene, and says what it could not). „Als Werkzeug speichern“ puts the chosen marking into the
 * set shown; a set is created, renamed, deleted, its tools renamed, ordered, removed; a set goes out as a file
 * `*.werkzeuge.json` and comes in from one (a name the chest has already: the loaded set stands beside it under
 * the next free name, and the window says so).
 *
 * The chest is this browser's (`toolbox-store.ts`), the same in the standalone tool and in LV-Studio. A shared
 * part: no class, no colour, no word of its own. A tool's sign carries its colour and line as names
 * (`data-plan-colour`, `data-plan-line`), drawn by the layout; the chosen tool is pressed and says „gewählt“.
 */
import { addTool, colourOnlyApart, KIND_WORD, type MarkupTool, moveTool, readToolFile, removeSet, removeTool, renameSet, renameTool, setNameProblem, takeToolSet, toolFileName, toolFromMarkup, writeToolFile } from '@lv-studio/plaene';
import { useEffect, useState } from 'react';
import { useDesign } from '../../controls/design-core.js';
import { download } from '../../controls/download.js';
import { Bar, Button, Note } from '../../controls/kit.js';
import { Explain } from './explain.js';
import { type PlanSession, usePlan } from './session.js';
import { sharedToolChest, type ToolChestStore, toolId, toolSetId, useChest } from './toolbox-store.js';

/** A tool's sign: its symbol for a count, else a short stroke (an area a small box) in its colour and line. */
export function ToolSign({ tool }: { tool: Pick<MarkupTool, 'art' | 'symbol' | 'farbe' | 'linie'> }) {
  const look = { ...(tool.farbe ? { 'data-plan-colour': tool.farbe } : {}), ...(tool.linie ? { 'data-plan-line': tool.linie } : {}) };
  if (tool.art === 'zaehlen') {
    return (
      <span data-plan-tool-sign="zaehlen" aria-hidden="true" {...look}>
        {tool.symbol ?? '○'}
      </span>
    );
  }
  const closed = tool.art === 'flaeche' || tool.art === 'umfang' || tool.art === 'wolke';
  return (
    <svg data-plan-tool-sign={tool.art} width={16} height={16} viewBox="0 0 16 16" aria-hidden="true" {...look}>
      <path d={closed ? 'M 2.5 3.5 H 13.5 V 12.5 H 2.5 Z' : 'M 1.5 8 H 14.5'} fill="none" stroke="currentColor" strokeWidth={2} />
    </svg>
  );
}

export interface PlanToolboxProps {
  /** The PDF the tools draw on (and whose chosen marking „Als Werkzeug speichern“ takes); `null`: none open. */
  session: PlanSession | null;
  /** The chest; this browser's by default. */
  store?: ToolChestStore;
}

export function PlanToolbox({ session, store = sharedToolChest() }: PlanToolboxProps) {
  const { texts, services } = useDesign();
  const t = texts.planviewer;
  const chest = useChest(store, (s) => s.chest);
  const problem = useChest(store, (s) => s.problem);
  // the set shown follows the choice
  useChest(store, (s) => s.chosenSet);
  const set = store.shownSet();
  const active = usePlan(session, (s) => s.activeTool) ?? null;
  const selected = usePlan(session, (s) => s.selected) ?? null;
  const [said, setSaid] = useState<string | null>(null);
  // the set's name as typed: a name that cannot be yet (empty, taken) stays in the field with its reason
  const [name, setName] = useState(set?.name ?? '');
  const shownId = set?.id ?? null;
  const shownName = set?.name ?? '';
  // biome-ignore lint/correctness/useExhaustiveDependencies: only another set shown puts its name into the field
  useEffect(() => setName(shownName), [shownId]);
  const tell = (s: string) => {
    setSaid(s);
    services.reportMessage(s);
  };

  const saveMarking = () => {
    const m = session?.selectedMarking();
    if (!session || !m) {
      setSaid(t.chooseMarkingFirst);
      return;
    }
    const target = set ?? null;
    const setId = target?.id ?? store.newSet(t.newToolSetName);
    const tool = toolFromMarkup(m, session.columns, toolId());
    store.change((c) => addTool(c, setId, tool));
    tell(t.toolSaved(tool.name, store.shownSet()?.name ?? ''));
  };

  const load = () =>
    services.chooseFile('.json,application/json', (f) => {
      void f.text().then((raw) => {
        const r = readToolFile(raw);
        if (!r.ok) {
          tell(t.toolSetRefused(r.reason));
          return;
        }
        const taken = takeToolSet(store.get().chest, r.set, toolSetId(), toolId);
        store.change(() => taken.chest);
        store.choose(taken.set.id);
        const count = taken.set.werkzeuge.length;
        tell(taken.renamed ? t.toolSetLoadedRenamed(r.set.name, taken.set.name, count) : t.toolSetLoaded(taken.set.name, count));
      });
    });

  const save = () => {
    if (!set) return;
    const file = toolFileName(set.name);
    download(file, writeToolFile(set), 'application/json');
    tell(t.toolSetSaved(file));
  };

  const ask = (q: string) => (services.confirm ? services.confirm(q) : globalThis.confirm?.(q) === true);
  const removeShown = () => {
    if (!set || (set.werkzeuge.length > 0 && !ask(t.removeToolSetAsk(set.name, set.werkzeuge.length)))) return;
    if (set.werkzeuge.some((w) => w.id === active?.id)) session?.chooseTool(null);
    store.change((c) => removeSet(c, set.id));
    store.choose(null);
  };

  const nameProblem = set ? setNameProblem(chest, name, set.id) : null;
  const apart = set ? colourOnlyApart(set) : [];

  return (
    <div data-plan-toolbox="">
      <Bar data={{ 'data-plan-toolbox-bar': '' }}>
        {chest.saetze.length > 0 ? (
          <label data-plan-input="">
            <span>{t.toolSets}</span>
            <select aria-label={t.toolSets} value={set?.id ?? ''} onChange={(e) => store.choose(e.target.value)} data-plan-tool-set="">
              {chest.saetze.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <Button small label={t.newToolSetTip} onClick={() => store.newSet(t.newToolSetName)} data={{ 'data-plan-tool-set-new': '' }}>
          {t.newToolSet}
        </Button>
        <Button small kind="primary" disabled={!session || !selected} label={t.saveAsToolTip} onClick={saveMarking} data={{ 'data-plan-save-as-tool': '', 'data-tip-anchor': 'werkzeugkasten' }}>
          {t.saveAsTool}
        </Button>
        <span data-plan-exports-label="" />
        <Button small disabled={!set} label={t.saveToolSetTip} onClick={save} data={{ 'data-plan-tool-set-save': '' }}>
          {t.saveToolSet}
        </Button>
        <Button small kind="link" label={t.loadToolSetTip} onClick={load} data={{ 'data-plan-tool-set-load': '' }}>
          {t.loadToolSet}
        </Button>
        {/* where the chest is kept: a tip, not a sentence on the surface (PF) */}
        <Explain text={t.chestKept} />
      </Bar>
      {problem ? <Note data={{ 'data-plan-toolbox-problem': '' }}>{t.chestProblem(problem)}</Note> : null}
      {!session ? <Note>{t.toolNoSession}</Note> : null}
      {!set ? (
        <Note>
          {t.noToolSets}
          <Explain text={t.noToolSetsTip} />
        </Note>
      ) : (
        <>
          <Bar data={{ 'data-plan-toolbox-set': '' }}>
            <label data-plan-input="">
              <span>{t.toolSetName}</span>
              <input
                aria-label={t.toolSetName}
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  store.change((c) => renameSet(c, set.id, e.target.value));
                }}
                data-plan-tool-set-name=""
              />
            </label>
            <Button small kind="link" onClick={removeShown} data={{ 'data-plan-tool-set-remove': '' }}>
              {t.removeToolSet}
            </Button>
          </Bar>
          {nameProblem ? <Note data={{ 'data-plan-tool-problem': '' }}>{nameProblem}</Note> : null}
          {set.werkzeuge.length === 0 ? (
            <Note>{t.noTools}</Note>
          ) : (
            <ul data-plan-tools="" aria-label={t.toolList}>
              {set.werkzeuge.map((w, i) => (
                <ToolRow key={w.id} store={store} session={session} setId={set.id} tool={w} chosen={active?.id === w.id} first={i === 0} last={i === set.werkzeuge.length - 1} />
              ))}
            </ul>
          )}
          {apart.map((s) => (
            <Note key={s} data={{ 'data-plan-tool-problem': 'farbe' }}>
              {s}
            </Note>
          ))}
        </>
      )}
      {said ? <Note data={{ 'data-plan-said': '' }}>{said}</Note> : null}
    </div>
  );
}

function ToolRow({ store, session, setId, tool, chosen, first, last }: { store: ToolChestStore; session: PlanSession | null; setId: string; tool: MarkupTool; chosen: boolean; first: boolean; last: boolean }) {
  const { texts } = useDesign();
  const t = texts.planviewer;
  const [name, setName] = useState(tool.name);
  useEffect(() => setName((now) => (now.trim() === '' ? now : tool.name)), [tool.name]);
  return (
    <li data-plan-tool-item={tool.id} data-plan-selected={chosen ? '' : undefined}>
      <button
        type="button"
        data-plan-tool-choose=""
        aria-pressed={chosen}
        disabled={!session}
        aria-label={t.chooseToolTip(tool.name)}
        title={t.chooseToolTip(tool.name)}
        onClick={() => session?.chooseTool(chosen ? null : tool)}
      >
        <ToolSign tool={tool} />
        <span data-plan-tool-kind="">{KIND_WORD[tool.art]}</span>
        {chosen ? <span data-plan-tool-chosen="">{t.toolChosen}</span> : null}
      </button>
      <input
        aria-label={t.toolName(tool.name)}
        value={name}
        onChange={(e) => {
          setName(e.target.value);
          store.change((c) => renameTool(c, setId, tool.id, e.target.value));
        }}
        data-plan-tool-name=""
      />
      <Button small kind="link" disabled={first} label={t.moveToolUp(tool.name)} onClick={() => store.change((c) => moveTool(c, setId, tool.id, -1))} data={{ 'data-plan-tool-move': 'hoch' }}>
        {t.upSign}
      </Button>
      <Button small kind="link" disabled={last} label={t.moveToolDown(tool.name)} onClick={() => store.change((c) => moveTool(c, setId, tool.id, 1))} data={{ 'data-plan-tool-move': 'runter' }}>
        {t.downSign}
      </Button>
      <Button
        small
        kind="link"
        label={t.removeToolTip(tool.name)}
        onClick={() => {
          if (chosen) session?.chooseTool(null);
          store.change((c) => removeTool(c, setId, tool.id));
        }}
        data={{ 'data-plan-tool-remove': '' }}
      >
        {t.removeTool}
      </Button>
    </li>
  );
}
