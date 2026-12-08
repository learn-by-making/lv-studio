import { describe, expect, it } from 'vitest';
import { parse, serialize } from './file.js';
import { processPhaseOfTrack, processPhaseOf, phaseFixedByKind, phaseIdOfTrack, phaseLockOf, phasesOf, renameOldDefaultPhases } from './phases.js';
import {
  createPhase,
  removePhase,
  removePhaseProblem,
  renamePhase,
  movePhase,
  phaseLockReason,
  phaseNameProblem,
  setWorkflowPhase,
  setWorkflowPhaseLock,
  workflowsOfPhase,
} from './phases-edit.js';
import { matrix, phaseGroups, switches, stackFor } from './views.js';
import { addTrack, createStack, StackError } from './stack.js';
import type { Result, ProjectStack, When } from './types.js';

const T0 = '2026-11-05T08:00:00.000Z';
const W: When = { now: '2026-11-05T09:00:00.000Z', who: 'a. muster' };

function lindenhof(): ProjectStack {
  return createStack({ name: 'Bürohaus Lindenhof', template: '2d', trades: ['Bodenbelag', 'Maler'], now: T0 });
}

function ok(r: Result): ProjectStack {
  if (!r.ok) throw new Error(r.reason);
  return r.stack;
}

const nameList = (s: ProjectStack) => phasesOf(s).map((p) => p.name);

describe('Phasen bearbeiten', () => {
  it('a new project has the four default phases; LV-Erstellung and projektweit hold workflows, Vergabe and Bau are empty', () => {
    const s = lindenhof();
    expect(nameList(s)).toEqual(['Ausschreibung', 'Vergabe', 'Abrechnung', 'projektweit']);
    expect(workflowsOfPhase(s, 'lv-erstellung').length).toBeGreaterThan(0);
    expect(workflowsOfPhase(s, 'vergabe')).toEqual([]);
  });

  it('anlegen: returns the new id, at the end or after a given phase, numbered 1 … n, logged', () => {
    const s = lindenhof();
    const r = createPhase(s, { name: '  Bauüberwachung ' }, W);
    if (!r.ok) throw new Error(r.reason);
    expect(r.id).toBe('bauueberwachung');
    expect(nameList(r.stack)).toEqual(['Ausschreibung', 'Vergabe', 'Abrechnung', 'projektweit', 'Bauüberwachung']);
    expect(r.stack.phases.map((p) => p.order)).toEqual([1, 2, 3, 4, 5]);
    expect(r.stack.log.at(-1)).toEqual({ at: W.now, who: 'a. muster', what: 'Phase „Bauüberwachung“ angelegt' });
    expect(r.stack.changed).toBe(W.now);
    // the input is not changed
    expect(s.phases).toHaveLength(4);

    const r2 = createPhase(r.stack, { name: 'Kostenschätzung', after: 'lv-erstellung' }, W);
    if (!r2.ok) throw new Error(r2.reason);
    expect(nameList(r2.stack).slice(0, 2)).toEqual(['Ausschreibung', 'Kostenschätzung']);
  });

  it('anlegen: a wished id is taken when free (the Palette), otherwise one is derived', () => {
    const r = createPhase(lindenhof(), { name: 'Planung', id: 'aus-palette' }, W);
    expect(r.ok && r.id).toBe('aus-palette');
    const r2 = createPhase(lindenhof(), { name: 'Noch eine', id: 'vergabe' }, W);
    expect(r2.ok && r2.id).toBe('noch-eine');
  });

  it('anlegen: a name must not be empty and must be unique (ignoring case and spaces)', () => {
    const s = lindenhof();
    expect(createPhase(s, { name: '   ' }, W)).toEqual({ ok: false, reason: 'Eine Phase braucht einen Namen.' });
    expect(createPhase(s, { name: ' vergabe' }, W)).toEqual({ ok: false, reason: 'Eine Phase „Vergabe“ gibt es schon.' });
    expect(phaseNameProblem(s, 'Ausführung')).toBeNull();
    expect(() => createPhase(s, { name: 'X', after: 'gibt-es-nicht' }, W)).toThrow(StackError);
  });

  it('umbenennen: logged; the same name changes nothing; a taken or empty name is refused', () => {
    const s = lindenhof();
    const created = ok(renamePhase(s, 'bau', 'Ausführung', W));
    expect(nameList(created)).toEqual(['Ausschreibung', 'Vergabe', 'Ausführung', 'projektweit']);
    expect(created.log.at(-1)?.what).toBe('Phase „Abrechnung“ umbenannt in „Ausführung“');
    // a workflow kind keeps its phase, under the new name
    expect(processPhaseOf(created, 'bau').name).toBe('Ausführung');
    expect(renamePhase(s, 'bau', 'Abrechnung', W)).toEqual({ ok: true, stack: s });
    // its own name in another case is allowed
    expect(ok(renamePhase(s, 'bau', 'BAU', W)).phases.find((p) => p.id === 'bau')?.name).toBe('BAU');
    expect(renamePhase(s, 'bau', 'vergabe', W)).toEqual({ ok: false, reason: 'Eine Phase „Vergabe“ gibt es schon.' });
    expect(renamePhase(s, 'bau', '', W)).toEqual({ ok: false, reason: 'Eine Phase braucht einen Namen.' });
    expect(() => renamePhase(s, 'nix', 'A', W)).toThrow(StackError);
  });

  it('verschieben: one place up or down, logged with the new place; refused at the ends', () => {
    const s = lindenhof();
    const up = ok(movePhase(s, 'bau', 'hoch', W));
    expect(nameList(up)).toEqual(['Ausschreibung', 'Abrechnung', 'Vergabe', 'projektweit']);
    expect(up.phases.map((p) => p.order)).toEqual([1, 2, 3, 4]);
    expect(up.log.at(-1)?.what).toBe('Phase „Abrechnung“ nach oben verschoben (Stelle 2 von 4)');
    expect(nameList(ok(movePhase(s, 'lv-erstellung', 'runter', W)))).toEqual(['Vergabe', 'Ausschreibung', 'Abrechnung', 'projektweit']);
    expect(movePhase(s, 'lv-erstellung', 'hoch', W)).toEqual({ ok: false, reason: '„Ausschreibung“ steht schon an erster Stelle.' });
    expect(movePhase(s, 'projekt', 'runter', W)).toEqual({ ok: false, reason: '„projektweit“ steht schon an letzter Stelle.' });
  });

  it('entfernen: only an empty phase; a full one is refused with its workflows named', () => {
    const s = lindenhof();
    const reason = removePhaseProblem(s, 'projekt');
    expect(reason).toBe('„projektweit“ enthält 2 Workflows: Grundlagen, Offene Punkte. Nur eine leere Phase lässt sich entfernen; die Workflows vorher einer anderen Phase zuordnen.');
    expect(removePhase(s, 'projekt', W)).toEqual({ ok: false, reason: reason });
    const withAward = ok(addTrack(s, { phase: 'vergabe', trade: s.trades[0]?.id ?? null }, W));
    expect(removePhaseProblem(withAward, 'vergabe')).toBe('„Vergabe“ enthält 1 Workflow: Bodenbelag · Vergabe. Nur eine leere Phase lässt sich entfernen; die Workflows vorher einer anderen Phase zuordnen.');

    expect(removePhaseProblem(s, 'bau')).toBeNull();
    const without = ok(removePhase(s, 'bau', W));
    expect(nameList(without)).toEqual(['Ausschreibung', 'Vergabe', 'projektweit']);
    expect(without.phases.map((p) => p.order)).toEqual([1, 2, 3]);
    expect(without.log.at(-1)?.what).toBe('Phase „Abrechnung“ entfernt');
    expect(removePhaseProblem(s, 'nix')).toBe('Phase nicht im Projekt.');
    expect(() => removePhase(s, 'nix', W)).toThrow(StackError);
  });

  it('a removed default phase stays removed through save and open, and comes back when a workflow needs it', () => {
    const without = ok(removePhase(lindenhof(), 'bau', W));
    const again = parse(serialize(without));
    expect(nameList(again)).toEqual(['Ausschreibung', 'Vergabe', 'projektweit']);
    // a column of that kind still has a heading (the default name)
    expect(processPhaseOf(again, 'bau').name).toBe('Abrechnung');
    // a Bau workflow is never left without its phase
    const withConstruction = ok(addTrack(again, { phase: 'bau', trade: again.trades[0]?.id ?? null }, W));
    expect(nameList(withConstruction)).toEqual(['Ausschreibung', 'Vergabe', 'projektweit', 'Abrechnung']);
  });

  it('the last phase stays', () => {
    let s: ProjectStack = { ...lindenhof(), tracks: [] };
    for (const id of ['lv-erstellung', 'vergabe', 'bau']) s = ok(removePhase(s, id, W));
    expect(removePhase(s, 'projekt', W)).toEqual({ ok: false, reason: '„projektweit“ ist die einzige Phase; ein Projekt braucht mindestens eine.' });
  });

  it('the log is append-only: every change adds one line, none goes away', () => {
    const s = lindenhof();
    const n = s.log.length;
    let t = ok(createPhase(s, { name: 'Planung' }, W));
    t = ok(renamePhase(t, 'planung', 'Planung 2', W));
    t = ok(movePhase(t, 'planung', 'hoch', W));
    t = ok(removePhase(t, 'planung', W));
    expect(t.log.slice(0, n)).toEqual(s.log);
    expect(t.log.length).toBe(n + 4);
  });
});

describe('Workflows einer Phase zuordnen', () => {
  /** Lindenhof with a phase „Kostenschätzung“ and a Vergabe workflow for Maler (`maler/vergabe`), which can move. */
  const withNew = () => ok(addTrack(ok(createPhase(lindenhof(), { name: 'Kostenschätzung', after: 'lv-erstellung' }, W)), { phase: 'vergabe', trade: 'maler' }, W));

  it('puts a workflow into another phase, logs it, and only writes down what differs from its kind', () => {
    const s = withNew();
    const t = ok(setWorkflowPhase(s, 'maler/vergabe', 'kostenschaetzung', W));
    const track = t.tracks.find((x) => x.id === 'maler/vergabe');
    expect(track?.phaseId).toBe('kostenschaetzung');
    expect(processPhaseOfTrack(t, track ?? { phase: 'vergabe' }).name).toBe('Kostenschätzung');
    expect(workflowsOfPhase(t, 'kostenschaetzung').map((x) => x.id)).toEqual(['maler/vergabe']);
    expect(t.log.at(-1)).toMatchObject({ what: 'Workflow „Maler · Vergabe“ der Phase „Kostenschätzung“ zugeordnet (vorher „Vergabe“)', track: 'maler/vergabe' });
    // back to its kind's phase: the field goes away, the file reads as before
    const backwards = ok(setWorkflowPhase(t, 'maler/vergabe', 'vergabe', W));
    expect(backwards.tracks.find((x) => x.id === 'maler/vergabe')).not.toHaveProperty('phaseId');
    expect(backwards.log.length).toBe(t.log.length + 1);
    // the same phase again: nothing changes, nothing is logged
    expect(setWorkflowPhase(backwards, 'maler/vergabe', 'vergabe', W)).toEqual({ ok: true, stack: backwards });
  });

  it('refuses a phase the project does not have, and throws for an unknown Spur', () => {
    expect(setWorkflowPhase(withNew(), 'maler/vergabe', 'gibt-es-nicht', W)).toEqual({ ok: false, reason: 'Diese Phase ist nicht im Projekt.' });
    expect(() => setWorkflowPhase(lindenhof(), 'nein', 'vergabe', W)).toThrow(StackError);
  });

  it('a phase holding a workflow put into it cannot be removed; it names the workflow', () => {
    const t = ok(setWorkflowPhase(withNew(), 'maler/vergabe', 'kostenschaetzung', W));
    expect(removePhaseProblem(t, 'kostenschaetzung')).toMatch(/^„Kostenschätzung“ enthält 1 Workflow: Maler · Vergabe\. /);
    expect(removePhase(t, 'kostenschaetzung', W).ok).toBe(false);
  });

  it('survives save and open; a phaseId naming no phase is refused when reading', () => {
    const t = ok(setWorkflowPhase(withNew(), 'maler/vergabe', 'kostenschaetzung', W));
    const again = parse(serialize(t));
    expect(phaseIdOfTrack(again.tracks.find((x) => x.id === 'maler/vergabe') ?? { phase: 'vergabe' })).toBe('kostenschaetzung');
    const broken = JSON.parse(serialize(t));
    broken.tracks[0].phaseId = 'nirgends';
    expect(() => parse(JSON.stringify(broken))).toThrow(/tracks\.0\.phaseId/);
  });

  it('moving a workflow out of a default phase it alone needed does not keep that phase', () => {
    const withoutConstruction = ok(removePhase(lindenhof(), 'bau', W));
    const withConstruction = ok(addTrack(withoutConstruction, { phase: 'bau', trade: 'maler' }, W));
    expect(nameList(withConstruction)).toContain('Abrechnung');
    const id = withConstruction.tracks.find((x) => x.phase === 'bau')?.id ?? '';
    const t = ok(setWorkflowPhase(withConstruction, id, 'vergabe', W));
    expect(nameList(t)).not.toContain('Abrechnung');
    expect(nameList(parse(serialize(t)))).not.toContain('Abrechnung');
  });
});

describe('the lock of a workflow’s phase', () => {
  const withNew = () => ok(addTrack(ok(createPhase(lindenhof(), { name: 'Kostenschätzung', after: 'lv-erstellung' }, W)), { phase: 'vergabe', trade: 'maler' }, W));

  it('the LV-Erstellung belongs to the Ausschreibung always: locked by its kind, it cannot be moved or unlocked', () => {
    const s = withNew();
    const lv = s.tracks.find((x) => x.id === 'maler/lv-erstellung');
    expect(lv && phaseLockOf(lv)).toBe('kind');
    // by kind, not by flag: a stored `phaseLocked: false` changes nothing
    expect(phaseLockOf({ phase: 'lv-erstellung', phaseLocked: false })).toBe('kind');
    const reason = '„Maler · LV-Erstellung“ ist eine LV-Erstellung und gehört immer zur Phase „Ausschreibung“.';
    expect(phaseLockReason(s, 'maler/lv-erstellung')).toBe(reason);
    expect(setWorkflowPhase(s, 'maler/lv-erstellung', 'kostenschaetzung', W)).toEqual({ ok: false, reason });
    expect(setWorkflowPhase(s, 'maler/lv-erstellung', 'vergabe', W)).toEqual({ ok: false, reason });
    // its own phase is no change, so no refusal
    expect(setWorkflowPhase(s, 'maler/lv-erstellung', 'lv-erstellung', W)).toEqual({ ok: true, stack: s });
    // locking it changes nothing, unlocking it is refused
    expect(setWorkflowPhaseLock(s, 'maler/lv-erstellung', true, W)).toEqual({ ok: true, stack: s });
    expect(setWorkflowPhaseLock(s, 'maler/lv-erstellung', false, W)).toEqual({ ok: false, reason });
    // the reason names the phase as the project names it
    const renamed = ok(renamePhase(s, 'lv-erstellung', 'Ausschreibung und Vergabe', W));
    expect(phaseLockReason(renamed, 'maler/lv-erstellung')).toMatch(/gehört immer zur Phase „Ausschreibung und Vergabe“\.$/);
  });

  it('a stored phaseId on an LV-Erstellung is ignored: it stands in the Ausschreibung', () => {
    expect(phaseIdOfTrack({ phase: 'lv-erstellung', phaseId: 'vergabe' })).toBe('lv-erstellung');
    const s = withNew();
    const moved = { ...s, tracks: s.tracks.map((x) => (x.id === 'maler/lv-erstellung' ? { ...x, phaseId: 'vergabe' } : x)) };
    expect(workflowsOfPhase(moved, 'vergabe').map((x) => x.id)).toEqual(['maler/vergabe']);
    expect(workflowsOfPhase(moved, 'lv-erstellung').map((x) => x.id)).toContain('maler/lv-erstellung');
  });

  it('a workflow of an old LV kind (Lese-LV, Texte …) belongs to the Ausschreibung always, like the LV-Erstellung', () => {
    const s = withNew();
    // A Lese-LV of its own, as an older file kept it beside the LV track, put into the Vergabe.
    const lv = s.tracks.find((x) => x.id === 'maler/lv-erstellung');
    if (!lv) throw new Error('no LV track');
    const own = { ...lv, id: 'maler/leselv', phase: 'leselv' as const, name: 'Lese-LV', phaseId: 'vergabe', phaseLocked: false };
    const withOwn: ProjectStack = { ...s, tracks: [...s.tracks, own] };
    for (const kind of ['produkte', 'vorlagen', 'mengen', 'texte', 'uebergeordnet', 'export', 'leselv'] as const) {
      expect(phaseFixedByKind(kind)).toBe(true);
      expect(phaseLockOf({ phase: kind })).toBe('kind');
      expect(phaseIdOfTrack({ phase: kind, phaseId: 'vergabe' })).toBe('lv-erstellung');
    }
    expect(['grundlagen', 'vergabe', 'bau', 'offen'].map((k) => phaseFixedByKind(k as 'grundlagen'))).toEqual([false, false, false, false]);
    expect(workflowsOfPhase(withOwn, 'vergabe').map((x) => x.id)).toEqual(['maler/vergabe']);
    expect(workflowsOfPhase(withOwn, 'lv-erstellung').map((x) => x.id)).toContain('maler/leselv');
    const reason = '„Maler · Lese-LV“ ist ein Workflow der LV-Erstellung und gehört immer zur Phase „Ausschreibung“.';
    expect(phaseLockReason(withOwn, 'maler/leselv')).toBe(reason);
    expect(setWorkflowPhase(withOwn, 'maler/leselv', 'vergabe', W)).toEqual({ ok: false, reason });
    expect(setWorkflowPhase(withOwn, 'maler/leselv', 'lv-erstellung', W)).toEqual({ ok: true, stack: withOwn });
    expect(setWorkflowPhaseLock(withOwn, 'maler/leselv', false, W)).toEqual({ ok: false, reason });
    expect(setWorkflowPhaseLock(withOwn, 'maler/leselv', true, W)).toEqual({ ok: true, stack: withOwn });
  });

  it('any other workflow: not locked by default; locked, it refuses to move with a German reason; unlocked, it moves again', () => {
    const s = withNew();
    const vergabeOf = (st: ProjectStack) => st.tracks.find((x) => x.id === 'maler/vergabe');
    expect(phaseLockOf(vergabeOf(s) ?? { phase: 'vergabe' })).toBeNull();
    expect(phaseLockReason(s, 'maler/vergabe')).toBeNull();
    const locked = ok(setWorkflowPhaseLock(s, 'maler/vergabe', true, W));
    expect(vergabeOf(locked)?.phaseLocked).toBe(true);
    expect(phaseLockOf(vergabeOf(locked) ?? { phase: 'vergabe' })).toBe('set');
    expect(locked.log.at(-1)).toMatchObject({ what: 'Phase von Workflow „Maler · Vergabe“ gesperrt („Vergabe“)', track: 'maler/vergabe' });
    const reason = 'Die Phase von „Maler · Vergabe“ ist gesperrt. Zum Ändern zuerst entsperren.';
    expect(setWorkflowPhase(locked, 'maler/vergabe', 'kostenschaetzung', W)).toEqual({ ok: false, reason });
    // the same state again: nothing changes, nothing is logged
    expect(setWorkflowPhaseLock(locked, 'maler/vergabe', true, W)).toEqual({ ok: true, stack: locked });
    // unlocked: the flag goes away, the move goes through
    const open = ok(setWorkflowPhaseLock(locked, 'maler/vergabe', false, W));
    expect(vergabeOf(open)).not.toHaveProperty('phaseLocked');
    expect(open.log.at(-1)?.what).toBe('Phase von Workflow „Maler · Vergabe“ entsperrt („Vergabe“)');
    expect(processPhaseOfTrack(ok(setWorkflowPhase(open, 'maler/vergabe', 'kostenschaetzung', W)), { phase: 'vergabe', phaseId: 'kostenschaetzung' }).name).toBe('Kostenschätzung');
    expect(() => setWorkflowPhaseLock(s, 'nein', true, W)).toThrow(StackError);
  });

  it('a locked phase survives save and open; a lock that is no yes or no is refused when reading', () => {
    const locked = ok(setWorkflowPhaseLock(ok(setWorkflowPhase(withNew(), 'maler/vergabe', 'kostenschaetzung', W)), 'maler/vergabe', true, W));
    const again = parse(serialize(locked));
    expect(again.tracks.find((x) => x.id === 'maler/vergabe')).toMatchObject({ phaseId: 'kostenschaetzung', phaseLocked: true });
    expect(setWorkflowPhase(again, 'maler/vergabe', 'vergabe', W).ok).toBe(false);
    const broken = JSON.parse(serialize(locked));
    broken.tracks[0].phaseLocked = 'ja';
    expect(() => parse(JSON.stringify(broken))).toThrow(/tracks\.0\.phaseLocked/);
  });
});

describe('Reihenfolge und Namen der Phasen in den Ansichten', () => {
  it('a new phase shows as one column „leer“ and in the Reiter model as an empty phase', () => {
    const s = ok(createPhase(lindenhof(), { name: 'Kostenschätzung', after: 'lv-erstellung' }, W));
    const m = matrix(s);
    expect(m.columns.find((c) => c.processPhaseId === 'kostenschaetzung')).toMatchObject({ empty: true, phase: null, label: 'leer', processPhase: 'Kostenschätzung' });
    expect(m.rows[0]?.cells.find((c) => c.empty)).toMatchObject({ word: 'leer', spanStart: true });
    expect(phaseGroups(s).map((g) => `${g.name} ${g.columns}${g.empty ? ' leer' : ''}`)).toEqual([
      'projektweit 1',
      'Ausschreibung 1',
      'Kostenschätzung 1 leer',
      'Vergabe 1',
      'Abrechnung 1',
      'projektweit 1',
    ]);
    expect(switches(s, 'maler/lv-erstellung').emptyPhases.map((p) => p.name)).toEqual(['Kostenschätzung']);
  });

  it('the order of the phases orders the columns, the stack and the Reiter; Grundlagen and Offene Punkte frame them', () => {
    const s = ok(movePhase(lindenhof(), 'bau', 'hoch', W));
    expect(phaseGroups(s).map((g) => g.name)).toEqual(['projektweit', 'Ausschreibung', 'Abrechnung', 'Vergabe', 'projektweit']);
    expect(stackFor(s, 'maler').map((z) => z.phase).slice(-3)).toEqual(['bau', 'vergabe', 'offen']);
    expect(switches(s, 'maler/lv-erstellung').tabs.filter((r) => r.groupStart).map((r) => r.phase)).toEqual(['lv-erstellung', 'bau', 'vergabe', 'offen']);
  });

  it('a workflow put into a new phase moves its column and its tab there; the others keep theirs', () => {
    // Both Gewerke with a Vergabe workflow; Maler's is put into the new phase (the LV-Erstellung cannot move).
    let s = ok(createPhase(lindenhof(), { name: 'Kostenschätzung' }, W));
    s = ok(addTrack(s, { phase: 'vergabe', trade: 'bodenbelag' }, W));
    s = ok(addTrack(s, { phase: 'vergabe', trade: 'maler' }, W));
    s = ok(setWorkflowPhase(s, 'maler/vergabe', 'kostenschaetzung', W));
    const m = matrix(s);
    // Bodenbelag still has its Vergabe in the phase Vergabe, Maler's is in Kostenschätzung
    expect(m.columns.filter((c) => c.phase === 'vergabe').map((c) => c.processPhase)).toEqual(['Vergabe', 'Kostenschätzung']);
    const painter = m.rows.find((z) => z.trade.id === 'maler');
    expect(painter?.cells.find((c) => c.key === 'kostenschaetzung:vergabe')?.tracks.map((x) => x.id)).toEqual(['maler/vergabe']);
    expect(painter?.cells.find((c) => c.key === 'vergabe:vergabe')?.tracks).toEqual([]);
    const r = switches(s, 'maler/vergabe').tabs;
    expect(r.find((t) => t.phase === 'vergabe')).toMatchObject({ processPhase: 'Kostenschätzung', active: true, track: 'maler/vergabe' });
    expect(r.filter((t) => t.phase === 'vergabe')).toHaveLength(1);
    // the new phase stands after the project-wide one, Offene Punkte still closes
    expect(r.map((t) => t.phase).slice(-2)).toEqual(['vergabe', 'offen']);
    // Maler's only workflow of the phase Vergabe moved out: that phase is empty for Maler now.
    expect(switches(s, 'maler/vergabe').emptyPhases.map((p) => p.id)).toEqual(['vergabe']);
    // renaming shows everywhere
    const u = ok(renamePhase(s, 'kostenschaetzung', 'Kostenberechnung', W));
    expect(switches(u, 'maler/vergabe').tabs.find((t) => t.phase === 'vergabe')?.processPhase).toBe('Kostenberechnung');
    expect(phaseGroups(u).map((g) => g.name)).toContain('Kostenberechnung');
  });
});

describe('the old default names on opening (06.12.2026: Phase, not LP)', () => {
  it('an untouched LV-Erstellung and Bau become Ausschreibung and Abrechnung; a renamed phase and the ids stay', () => {
    const old = { phases: [
      { id: 'lv-erstellung', name: 'LV-Erstellung', order: 1 },
      { id: 'vergabe', name: 'Vergabe', order: 2 },
      { id: 'bau', name: 'Bauüberwachung', order: 3 },
      { id: 'projekt', name: 'projektweit', order: 4 },
    ] };
    expect(renameOldDefaultPhases(old).phases).toEqual([
      { id: 'lv-erstellung', name: 'Ausschreibung', order: 1 },
      { id: 'vergabe', name: 'Vergabe', order: 2 },
      { id: 'bau', name: 'Bauüberwachung', order: 3 },
      { id: 'projekt', name: 'projektweit', order: 4 },
    ]);
    const plain = { phases: [{ id: 'bau', name: 'Bau', order: 1 }] };
    expect(renameOldDefaultPhases(plain).phases).toEqual([{ id: 'bau', name: 'Abrechnung', order: 1 }]);
    const fresh = { phases: [{ id: 'lv-erstellung', name: 'Ausschreibung', order: 1 }] };
    expect(renameOldDefaultPhases(fresh)).toBe(fresh);
  });

  it('a project file with the old names opens with the new ones', () => {
    const s = lindenhof();
    const text = serialize({ ...s, phases: (s.phases ?? []).map((p) => (p.id === 'lv-erstellung' ? { ...p, name: 'LV-Erstellung' } : p.id === 'bau' ? { ...p, name: 'Bau' } : p)) });
    expect(nameList(parse(text))).toEqual(['Ausschreibung', 'Vergabe', 'Abrechnung', 'projektweit']);
  });
});
