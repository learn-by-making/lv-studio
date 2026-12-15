// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { OLDER_PROJECT_REFUSAL, serializeProject } from '@lv-studio/core';
import { emptyProject } from '@lv-studio/lv-model';
import { addNote, addTrack, fileKind, isProjectFileName, lastRunStates, catchUp, OLDER_FORMAT_REFUSAL, parse, publish, trackById } from '@lv-studio/stapel';
import { allBlocks } from '@lv-studio/workflow';
import { beforeEach, describe, expect, it } from 'vitest';
import { useStack, trackLastRun, followSteps } from './stack-store.js';
import { useStore } from './store.js';

let clock = 0;
beforeEach(() => {
  clock = 0;
  useStack.setState({
    stack: null,
    activeTrack: null,
    loaded: null,
    message: null,
    now: () => `2026-10-21T10:00:${String(clock++).padStart(2, '0')}.000Z`,
  });
  useStore.getState().newProject();
});

const engine = () => useStore.getState();
const st = () => useStack.getState();

describe('useStapel', () => {
  it('a new project opens its first LV-Erstellung in the engine, its workflows as nodes (lvprojekt/4)', () => {
    st().newProject('2d', 'Bürohaus Lindenhof', ['Bodenbelag', 'Maler']);
    expect(st().activeTrack).toBe('bodenbelag/lv-erstellung');
    expect(st().activeTrade).toBe('bodenbelag');
    expect(engine().workflow.blocks.map((b) => b.id)).toEqual([
      'wf-planning',
      'wf-positions',
      'wf-quantities',
      'wf-texts',
      'wf-lv-assembly',
      'wf-prices',
      'wf-output',
    ]);
    expect(allBlocks(engine().workflow).map((f) => f.block.definition)).toEqual(expect.arrayContaining(['liste', 'flaechengewerke', 'lv']));
    expect(engine().project?.name).toBe('Bürohaus Lindenhof');
  });

  it('switching A → B → A keeps A’s manual edit', () => {
    st().newProject('2d', 'Bürohaus Lindenhof', ['Bodenbelag', 'Maler']);
    engine().addManualPosition();
    const key = engine().project?.positions[0]?.key;
    expect(key).toBeDefined();
    engine().setProjectField('bauherr', 'Lindenhof Grundstücks GmbH');
    const before = serializeProject(engine().project!);

    expect(st().openTrack('maler/lv-erstellung')).toBe(true);
    expect(engine().project?.positions).toEqual([]);
    expect(trackById(st().stack!, 'bodenbelag/lv-erstellung').content).toBeDefined();

    expect(st().openTrack('bodenbelag/lv-erstellung')).toBe(true);
    expect(engine().project?.positions.map((p) => p.key)).toEqual([key]);
    expect(engine().project?.info.bauherr).toBe('Lindenhof Grundstücks GmbH');
    // The project comes back as it was; its working state is folded in (gbn/7).
    const { workState, ...back } = JSON.parse(serializeProject(engine().project!));
    const { workState: _leer, ...then } = JSON.parse(before);
    expect(back).toEqual(then);
    expect(workState.workflow).toBeDefined();
    expect(engine().project?.sourceFile).toBeUndefined();
  });

  it('a visit is not an edit: an untouched Spur gets no content', () => {
    st().newProject('2d', 'Lindenhof', ['Maler']);
    st().openTrack('grundlagen');
    st().openTrack('maler/lv-erstellung');
    const s = st().stack!;
    expect(trackById(s, 'grundlagen').content).toBeUndefined();
    expect(trackById(s, 'maler/lv-erstellung').content).toBeUndefined();
  });

  it('a switch of the Spur is no save: unsaved work stays unsaved, a clean project stays clean', () => {
    st().newProject('2d', 'Lindenhof', ['Bodenbelag', 'Maler']);
    expect(engine().dirty).toBe(false);
    st().openTrack('maler/lv-erstellung');
    expect(engine().dirty).toBe(false);
    engine().addManualPosition();
    expect(engine().dirty).toBe(true);
    st().openTrack('bodenbelag/lv-erstellung');
    expect(engine().dirty).toBe(true);
    expect(engine().saved).toBe(false);
  });

  it('the workflow edited in the Baukasten travels with its Spur', () => {
    st().newProject('2d', 'Lindenhof', ['Maler']);
    engine().addBlockToWorkflow('mengencheck');
    st().openTrack('grundlagen');
    expect(allBlocks(engine().workflow).map((f) => f.block.definition)).not.toContain('mengencheck');
    st().openTrack('maler/lv-erstellung');
    // Inside the open tab's workflow, not beside the Workflow nodes.
    expect(allBlocks(engine().workflow).map((f) => f.block.definition)).toContain('mengencheck');
  });

  it('save and load round-trip, and the open Spur is written back before saving', () => {
    st().newProject('2d', 'Lindenhof', ['Maler']);
    engine().addManualPosition();
    const text = st().saveStack();
    expect(trackById(parse(text), 'maler/lv-erstellung').content).toBeDefined();
    engine().newProject();
    expect(st().loadStack(text).ok).toBe(true);
    expect(st().activeTrack).toBe('maler/lv-erstellung');
    expect(engine().project?.positions).toHaveLength(1);
  });

  it('saves lvstudio/8; a file of lvprojekt/4 (a .lvprojekt) is refused with the German reason (KA2)', () => {
    st().newProject('2d', 'Lindenhof', ['Maler']);
    const text = st().saveStack();
    expect(JSON.parse(text).format).toBe('lvstudio/9');
    expect(isProjectFileName('Lindenhof.lvstudio')).toBe(true);
    expect(isProjectFileName('Lindenhof.LVPROJEKT')).toBe(true);
    expect(isProjectFileName('Lindenhof.gbn')).toBe(false);
    const old = JSON.stringify({ ...JSON.parse(text), format: 'lvprojekt/4' });
    expect(fileKind(old)).toBe('lvstudio');
    engine().newProject();
    expect(st().loadStack(old, 'Lindenhof.lvprojekt').ok).toBe(false);
    expect(st().message).toContain(OLDER_FORMAT_REFUSAL);
  });

  it('a classic .gbn before gbn/24 does not open: the German sentence says why (decision 0070)', () => {
    const gbn = serializeProject(emptyProject('Altprojekt')).replace('"gbn/24"', '"gbn/22"');
    const r = st().loadStack(gbn, 'Altprojekt.gbn');
    expect(r).toEqual({ ok: false, reason: OLDER_PROJECT_REFUSAL });
  });

  it('opens a classic .gbn as a stack with one Spur', () => {
    const gbn = serializeProject({ ...emptyProject('Altprojekt'), info: { bauherr: 'Muster AG' } });
    const r = st().loadStack(gbn, 'Altprojekt.gbn');
    expect(r.ok).toBe(true);
    expect(st().stack?.tracks.map((s) => s.id)).toEqual(['gewerk/lv-erstellung']);
    expect(engine().project?.info.bauherr).toBe('Muster AG');
  });

  it('a newer file is refused with the German reason', () => {
    const r = st().loadStack('{"format":"lvstudio/10"}');
    expect(r.ok).toBe(false);
    expect(st().message).toContain('neueren LV-Studio-Version');
  });

  it('publishAktuelleSpur publishes once per distinct LV and marks the readers', async () => {
    st().newProject('2d', 'Lindenhof', ['Maler']);
    expect(st().aendere((s, w) => addTrack(s, { phase: 'vergabe', trade: 'maler' }, w))).toBeNull();
    st().openTrack('maler/lv-erstellung');
    expect(await st().publishCurrentTrack('lv', 'LV neu berechnet')).toBe(true);
    expect(await st().publishCurrentTrack('lv', 'LV neu berechnet')).toBe(false);
    const reader = catchUp(st().stack!).map((n) => n.track);
    expect(reader).toEqual(['maler/vergabe']);
    st().nachgezogen('maler/vergabe');
    expect(catchUp(st().stack!).map((n) => n.track)).toEqual([]);
    engine().addManualPosition();
    expect(await st().publishCurrentTrack('lv', 'Position ergänzt')).toBe(true);
  });

  it('verfolgeSchritte reports the open Spur’s Fahrplan from the engine', () => {
    st().newProject('2d', 'Lindenhof', ['Maler']);
    const stop = followSteps();
    engine().addManualPosition();
    const quantities = trackById(st().stack!, 'maler/lv-erstellung').steps;
    expect(quantities.find((s) => s.id === 'mengen')).toMatchObject({
      state: 'erledigt',
      count: '1 Pos.',
    });
    expect(quantities.find((s) => s.id === 'schaetzpreise')).toMatchObject({
      state: 'offen',
      count: '1 ohne Preis',
    });
    // Switching does not write the incoming project's steps onto the Spur just left.
    st().openTrack('grundlagen');
    expect(trackById(st().stack!, 'maler/lv-erstellung').steps).toEqual(quantities);
    stop();
  });

  it('trackLastRun keeps the open Spur’s run in the stack; a switch starts without one', async () => {
    st().newProject('2d', 'Lindenhof', ['Maler']);
    const stop = trackLastRun();
    await engine().generateLv();
    const run = trackById(st().stack!, 'maler/lv-erstellung').lastRun;
    expect(run?.at).toMatch(/^2026-10-21T10:00/);
    const ids = engine().workflow.blocks.map((b) => b.id);
    // the top-level nodes, and the blocks inside each Workflow node as node/block
    expect(Object.keys(run?.nodes ?? {}).filter((k) => !k.includes('/')).sort()).toEqual([...ids].sort());
    expect(Object.keys(run?.fingerprints ?? {}).sort()).toEqual([...ids].sort());
    st().openTrack('grundlagen');
    expect(engine().runReport).toBeNull();
    expect(engine().runFingerprints).toBeNull();
    // The Spur left keeps its run.
    expect(trackById(st().stack!, 'maler/lv-erstellung').lastRun).toEqual(run);
    stop();
  });

  it('a block holding a file does not look changed in the remembered run (files are not compared there)', async () => {
    st().newProject('2d', 'Lindenhof', ['Maler']);
    const stop = trackLastRun();
    const id = engine().workflow.blocks[0]!.id;
    useStore.setState({ blockFiles: { [id]: [{ name: 'raeume.csv', inhalt: 'Raum;Fläche;1.01;12' }] } });
    await engine().generateLv();
    st().zurueckschreiben();
    expect(lastRunStates(trackById(st().stack!, 'maler/lv-erstellung')).get(id)).not.toBe('veraltet');
    stop();
  });

  it('aendere applies a pure function and passes a refusal on', () => {
    st().newProject('2d', 'Lindenhof', ['Maler']);
    expect(
      st().aendere((s, w) =>
        addNote(s, 'maler/lv-erstellung', { text: 'Bauherr fragen', kind: 'frage' }, w),
      ),
    ).toBeNull();
    expect(trackById(st().stack!, 'maler/lv-erstellung').notes).toHaveLength(1);
    expect(
      st().aendere((s, w) =>
        publish(s, { track: 'grundlagen', output: 'raeume', occasion: 'x', at: w.now }),
      ),
    ).toBeNull();
    expect(st().aendere(() => ({ ok: false, reason: 'Nein.' }))).toBe('Nein.');
    expect(st().message).toBe('Nein.');
  });

  it('edits the phases through the package: id back, refusal in meldung, one log line each', () => {
    expect(st().phaseCreate('Planung')).toBeNull();
    expect(st().phaseUmbenennen('bau', 'X')).toBe('Kein Projekt geöffnet.');
    st().newProject('2d', 'Bürohaus Lindenhof', ['Bodenbelag']);
    const n = st().stack?.log.length ?? 0;
    const id = st().phaseCreate('Planung', 'lv-erstellung');
    expect(id).toBe('planung');
    expect(st().stack?.phases.map((p) => p.id)).toEqual(['lv-erstellung', 'planung', 'vergabe', 'bau', 'projekt']);
    expect(st().phaseUmbenennen('planung', 'Vorplanung')).toBeNull();
    expect(st().phaseMove('planung', 'hoch')).toBeNull();
    expect(st().stack?.phases[0]?.name).toBe('Vorplanung');
    expect(st().phaseCreate('vergabe')).toBeNull();
    expect(st().message).toBe('Eine Phase „Vergabe“ gibt es schon.');
    expect(st().phaseRemove('lv-erstellung')).toMatch(/^„Ausschreibung“ enthält \d+ Workflows?: /);
    expect(st().phaseRemove('planung')).toBeNull();
    expect(st().message).toBeNull();
    expect(st().stack?.log.length).toBe(n + 4);
  });

  it('puts a workflow into another phase; that phase then cannot be removed', () => {
    st().newProject('2d', 'Bürohaus Lindenhof', ['Bodenbelag']);
    st().phaseCreate('Kostenschätzung');
    expect(st().workflowPhaseSet('grundlagen', 'gibt-es-nicht')).toBe('Diese Phase ist nicht im Projekt.');
    expect(st().message).toBe('Diese Phase ist nicht im Projekt.');
    // The LV-Erstellung belongs to the Ausschreibung always: refused, said.
    expect(st().workflowPhaseSet('bodenbelag/lv-erstellung', 'kostenschaetzung')).toBe('„Bodenbelag · LV-Erstellung“ ist eine LV-Erstellung und gehört immer zur Phase „Ausschreibung“.');
    expect(st().workflowPhaseSet('grundlagen', 'kostenschaetzung')).toBeNull();
    expect(st().stack?.tracks.find((s) => s.id === 'grundlagen')?.phaseId).toBe('kostenschaetzung');
    expect(st().stack?.log.at(-1)?.what).toBe('Workflow „Grundlagen“ der Phase „Kostenschätzung“ zugeordnet (vorher „projektweit“)');
    expect(st().phaseRemove('kostenschaetzung')).toMatch(/^„Kostenschätzung“ enthält 1 Workflow: /);
    // Locked, it stays where it is until unlocked.
    expect(st().workflowPhaseLockSet('grundlagen', true)).toBeNull();
    expect(st().stack?.tracks.find((s) => s.id === 'grundlagen')?.phaseLocked).toBe(true);
    expect(st().workflowPhaseSet('grundlagen', 'projekt')).toBe('Die Phase von „Grundlagen“ ist gesperrt. Zum Ändern zuerst entsperren.');
    expect(st().workflowPhaseLockSet('bodenbelag/lv-erstellung', false)).toMatch(/gehört immer zur Phase „Ausschreibung“/);
    expect(st().workflowPhaseLockSet('grundlagen', false)).toBeNull();
    expect(st().workflowPhaseSet('grundlagen', 'projekt')).toBeNull();
  });

  it('renames a VE (NF6): one log line, unsaved, the open Workflow’s note follows, saved in the file as it was; a refusal is said', () => {
    expect(st().tradeRename('bodenbelag', 'Böden')).toBe('Kein Projekt geöffnet.');
    st().newProject('2d', 'Bürohaus Lindenhof', ['Bodenbelag', 'Maler']);
    expect(st().activeTrack).toBe('bodenbelag/lv-erstellung');
    expect(engine().trackContext).toMatchObject({ trade: 'Bodenbelag', name: 'Bodenbelag · LV-Erstellung' });
    useStore.setState({ dirty: false, saved: true });
    const n = st().stack?.log.length ?? 0;
    expect(st().tradeRename('bodenbelag', 'Bodenbeläge')).toBeNull();
    expect(st().stack?.trades.find((g) => g.id === 'bodenbelag')?.name).toBe('Bodenbeläge');
    expect(st().stack?.log.length).toBe(n + 1);
    expect(engine().dirty).toBe(true);
    // What exports and file names read of the open Workflow follows at once.
    expect(engine().trackContext).toMatchObject({ track: 'bodenbelag/lv-erstellung', trade: 'Bodenbeläge', name: 'Bodenbeläge · LV-Erstellung' });
    // Another VE's rename leaves the open Workflow's note alone.
    expect(st().tradeRename('maler', 'Malerarbeiten')).toBeNull();
    expect(engine().trackContext?.trade).toBe('Bodenbeläge');
    // Refused: empty, or another VE's name; nothing changes, the reason stands in `message`.
    expect(st().tradeRename('bodenbelag', ' ')).toBe('Eine Vergabeeinheit braucht einen Namen.');
    expect(st().tradeRename('bodenbelag', 'malerarbeiten')).toBe('Die Vergabeeinheit „Malerarbeiten“ gibt es in diesem Projekt schon.');
    expect(st().message).toBe('Die Vergabeeinheit „Malerarbeiten“ gibt es in diesem Projekt schon.');
    expect(st().stack?.trades.map((g) => g.name)).toEqual(['Bodenbeläge', 'Malerarbeiten']);
    // The name was stored already: the file keeps it, the format does not change.
    const text = st().saveStack();
    expect(st().loadStack(text).ok).toBe(true);
    expect(st().stack?.trades.map((g) => [g.id, g.name])).toEqual([
      ['bodenbelag', 'Bodenbeläge'],
      ['maler', 'Malerarbeiten'],
    ]);
  });
});

describe('openTrack with a node path', () => {
  it('opens the LV track at a workflow: activeNode and the Baukasten path follow, another track forgets it', () => {
    st().newProject('2d', 'Neu', ['Bodenbelag']);
    const lv = st().stack?.tracks.find((t) => t.phase === 'lv-erstellung');
    if (!lv) throw new Error('kein LV-Track');
    expect(st().openTrack(lv.id, ['wf-texts'])).toBe(true);
    expect(st().activeNode).toBe('wf-texts');
    expect(engine().kitPath).toEqual(['wf-texts']);
    const other = st().stack?.tracks.find((t) => t.phase === 'vergabe');
    if (other) {
      st().openTrack(other.id);
      expect(st().activeNode).toBeNull();
      st().openTrack(lv.id);
      expect(st().activeNode).toBeNull();
    }
  });

  it('the remembered run keeps the blocks inside each Workflow node as node/block', async () => {
    st().newProject('2d', 'Neu', ['Bodenbelag']);
    const lv = st().activeTrack;
    if (!lv) throw new Error('nichts offen');
    const stop = trackLastRun();
    await engine().generateLv();
    stop();
    const nodes = st().stack?.tracks.find((t) => t.id === lv)?.lastRun?.nodes ?? {};
    expect(Object.keys(nodes)).toContain('wf-planning/liste-raeume');
    expect(nodes['wf-positions']?.state).not.toBe('fehler');
    // KA2.7: Eigene Regeln and Bauteilvorgaben are Eigene Einstellungen, no blocks of a new project.
    expect(Object.keys(nodes).filter((k) => /\/(eigene-regeln|bauteilvorgaben|vorlagenbibliothek)$/.test(k))).toEqual([]);
  });
});

describe('adding a block in a graph of Workflow nodes', () => {
  it('goes into the node the Baukasten stands in, with an id free on every level', () => {
    st().newProject('2d', 'Neu', ['Bodenbelag']);
    const lv = st().activeTrack as string;
    st().openTrack(lv, ['wf-prices']);
    engine().addBlockToWorkflow('lv');
    const ids = allBlocks(engine().workflow).map((f) => f.block.id);
    expect(new Set(ids).size).toBe(ids.length);
    const added = allBlocks(engine().workflow).find((f) => f.block.definition === 'lv' && f.path[0] === 'wf-prices');
    expect(added?.block.id).toBe('lv-2');
    expect(engine().workflow.blocks.some((b) => b.definition === 'lv')).toBe(false);
  });
});

