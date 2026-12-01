import { describe, expect, it } from 'vitest';
import { parse, serialize } from './file.js';
import { processPhaseOfTrack, processPhaseOf, phaseIdOfTrack, phasesOf } from './phases.js';
import {
  createPhase,
  removePhase,
  removePhaseProblem,
  renamePhase,
  movePhase,
  phaseNameProblem,
  setWorkflowPhase,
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
    expect(nameList(s)).toEqual(['LV-Erstellung', 'Vergabe', 'Bau', 'projektweit']);
    expect(workflowsOfPhase(s, 'lv-erstellung').length).toBeGreaterThan(0);
    expect(workflowsOfPhase(s, 'vergabe')).toEqual([]);
  });

  it('anlegen: returns the new id, at the end or after a given phase, numbered 1 … n, logged', () => {
    const s = lindenhof();
    const r = createPhase(s, { name: '  Bauüberwachung ' }, W);
    if (!r.ok) throw new Error(r.reason);
    expect(r.id).toBe('bauueberwachung');
    expect(nameList(r.stack)).toEqual(['LV-Erstellung', 'Vergabe', 'Bau', 'projektweit', 'Bauüberwachung']);
    expect(r.stack.phases.map((p) => p.order)).toEqual([1, 2, 3, 4, 5]);
    expect(r.stack.log.at(-1)).toEqual({ at: W.now, who: 'a. muster', what: 'Phase „Bauüberwachung“ angelegt' });
    expect(r.stack.changed).toBe(W.now);
    // the input is not changed
    expect(s.phases).toHaveLength(4);

    const r2 = createPhase(r.stack, { name: 'Kostenschätzung', after: 'lv-erstellung' }, W);
    if (!r2.ok) throw new Error(r2.reason);
    expect(nameList(r2.stack).slice(0, 2)).toEqual(['LV-Erstellung', 'Kostenschätzung']);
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
    expect(nameList(created)).toEqual(['LV-Erstellung', 'Vergabe', 'Ausführung', 'projektweit']);
    expect(created.log.at(-1)?.what).toBe('Phase „Bau“ umbenannt in „Ausführung“');
    // a workflow kind keeps its phase, under the new name
    expect(processPhaseOf(created, 'bau').name).toBe('Ausführung');
    expect(renamePhase(s, 'bau', 'Bau', W)).toEqual({ ok: true, stack: s });
    // its own name in another case is allowed
    expect(ok(renamePhase(s, 'bau', 'BAU', W)).phases.find((p) => p.id === 'bau')?.name).toBe('BAU');
    expect(renamePhase(s, 'bau', 'vergabe', W)).toEqual({ ok: false, reason: 'Eine Phase „Vergabe“ gibt es schon.' });
    expect(renamePhase(s, 'bau', '', W)).toEqual({ ok: false, reason: 'Eine Phase braucht einen Namen.' });
    expect(() => renamePhase(s, 'nix', 'A', W)).toThrow(StackError);
  });

  it('verschieben: one place up or down, logged with the new place; refused at the ends', () => {
    const s = lindenhof();
    const up = ok(movePhase(s, 'bau', 'hoch', W));
    expect(nameList(up)).toEqual(['LV-Erstellung', 'Bau', 'Vergabe', 'projektweit']);
    expect(up.phases.map((p) => p.order)).toEqual([1, 2, 3, 4]);
    expect(up.log.at(-1)?.what).toBe('Phase „Bau“ nach oben verschoben (Stelle 2 von 4)');
    expect(nameList(ok(movePhase(s, 'lv-erstellung', 'runter', W)))).toEqual(['Vergabe', 'LV-Erstellung', 'Bau', 'projektweit']);
    expect(movePhase(s, 'lv-erstellung', 'hoch', W)).toEqual({ ok: false, reason: '„LV-Erstellung“ steht schon an erster Stelle.' });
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
    expect(nameList(without)).toEqual(['LV-Erstellung', 'Vergabe', 'projektweit']);
    expect(without.phases.map((p) => p.order)).toEqual([1, 2, 3]);
    expect(without.log.at(-1)?.what).toBe('Phase „Bau“ entfernt');
    expect(removePhaseProblem(s, 'nix')).toBe('Phase nicht im Projekt.');
    expect(() => removePhase(s, 'nix', W)).toThrow(StackError);
  });

  it('a removed default phase stays removed through save and open, and comes back when a workflow needs it', () => {
    const without = ok(removePhase(lindenhof(), 'bau', W));
    const again = parse(serialize(without));
    expect(nameList(again)).toEqual(['LV-Erstellung', 'Vergabe', 'projektweit']);
    // a column of that kind still has a heading (the default name)
    expect(processPhaseOf(again, 'bau').name).toBe('Bau');
    // a Bau workflow is never left without its phase
    const withConstruction = ok(addTrack(again, { phase: 'bau', trade: again.trades[0]?.id ?? null }, W));
    expect(nameList(withConstruction)).toEqual(['LV-Erstellung', 'Vergabe', 'projektweit', 'Bau']);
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
  const withNew = () => ok(createPhase(lindenhof(), { name: 'Kostenschätzung', after: 'lv-erstellung' }, W));

  it('puts a workflow into another phase, logs it, and only writes down what differs from its kind', () => {
    const s = withNew();
    const t = ok(setWorkflowPhase(s, 'maler/lv-erstellung', 'kostenschaetzung', W));
    const track = t.tracks.find((x) => x.id === 'maler/lv-erstellung');
    expect(track?.phaseId).toBe('kostenschaetzung');
    expect(processPhaseOfTrack(t, track ?? { phase: 'lv-erstellung' }).name).toBe('Kostenschätzung');
    expect(workflowsOfPhase(t, 'kostenschaetzung').map((x) => x.id)).toEqual(['maler/lv-erstellung']);
    expect(t.log.at(-1)).toMatchObject({ what: 'Workflow „Maler · LV-Erstellung“ der Phase „Kostenschätzung“ zugeordnet (vorher „LV-Erstellung“)', track: 'maler/lv-erstellung' });
    // back to its kind's phase: the field goes away, the file reads as before
    const backwards = ok(setWorkflowPhase(t, 'maler/lv-erstellung', 'lv-erstellung', W));
    expect(backwards.tracks.find((x) => x.id === 'maler/lv-erstellung')).not.toHaveProperty('phaseId');
    expect(backwards.log.length).toBe(t.log.length + 1);
    // the same phase again: nothing changes, nothing is logged
    expect(setWorkflowPhase(backwards, 'maler/lv-erstellung', 'lv-erstellung', W)).toEqual({ ok: true, stack: backwards });
  });

  it('refuses a phase the project does not have, and throws for an unknown Spur', () => {
    expect(setWorkflowPhase(lindenhof(), 'maler/lv-erstellung', 'gibt-es-nicht', W)).toEqual({ ok: false, reason: 'Diese Phase ist nicht im Projekt.' });
    expect(() => setWorkflowPhase(lindenhof(), 'nein', 'vergabe', W)).toThrow(StackError);
  });

  it('a phase holding a workflow put into it cannot be removed; it names the workflow', () => {
    const t = ok(setWorkflowPhase(withNew(), 'maler/lv-erstellung', 'kostenschaetzung', W));
    expect(removePhaseProblem(t, 'kostenschaetzung')).toMatch(/^„Kostenschätzung“ enthält 1 Workflow: Maler · LV-Erstellung\. /);
    expect(removePhase(t, 'kostenschaetzung', W).ok).toBe(false);
  });

  it('survives save and open; a phaseId naming no phase is refused when reading', () => {
    const t = ok(setWorkflowPhase(withNew(), 'maler/lv-erstellung', 'kostenschaetzung', W));
    const again = parse(serialize(t));
    expect(phaseIdOfTrack(again.tracks.find((x) => x.id === 'maler/lv-erstellung') ?? { phase: 'lv-erstellung' })).toBe('kostenschaetzung');
    const broken = JSON.parse(serialize(t));
    broken.tracks[0].phaseId = 'nirgends';
    expect(() => parse(JSON.stringify(broken))).toThrow(/tracks\.0\.phaseId/);
  });

  it('moving a workflow out of a default phase it alone needed does not keep that phase', () => {
    const withoutConstruction = ok(removePhase(lindenhof(), 'bau', W));
    const withConstruction = ok(addTrack(withoutConstruction, { phase: 'bau', trade: 'maler' }, W));
    expect(nameList(withConstruction)).toContain('Bau');
    const id = withConstruction.tracks.find((x) => x.phase === 'bau')?.id ?? '';
    const t = ok(setWorkflowPhase(withConstruction, id, 'vergabe', W));
    expect(nameList(t)).not.toContain('Bau');
    expect(nameList(parse(serialize(t)))).not.toContain('Bau');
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
      'LV-Erstellung 1',
      'Kostenschätzung 1 leer',
      'Vergabe 1',
      'Bau 1',
      'projektweit 1',
    ]);
    expect(switches(s, 'maler/lv-erstellung').emptyPhases.map((p) => p.name)).toEqual(['Kostenschätzung']);
  });

  it('the order of the phases orders the columns, the stack and the Reiter; Grundlagen and Offene Punkte frame them', () => {
    const s = ok(movePhase(lindenhof(), 'bau', 'hoch', W));
    expect(phaseGroups(s).map((g) => g.name)).toEqual(['projektweit', 'LV-Erstellung', 'Bau', 'Vergabe', 'projektweit']);
    expect(stackFor(s, 'maler').map((z) => z.phase).slice(-3)).toEqual(['bau', 'vergabe', 'offen']);
    expect(switches(s, 'maler/lv-erstellung').tabs.filter((r) => r.groupStart).map((r) => r.phase)).toEqual(['lv-erstellung', 'bau', 'vergabe', 'offen']);
  });

  it('a workflow put into a new phase moves its column and its tab there; the others keep theirs', () => {
    let s = ok(createPhase(lindenhof(), { name: 'Kostenschätzung' }, W));
    s = ok(setWorkflowPhase(s, 'maler/lv-erstellung', 'kostenschaetzung', W));
    const m = matrix(s);
    // Bodenbelag still has its LV-Erstellung in the phase LV-Erstellung, Maler's is in Kostenschätzung
    expect(m.columns.filter((c) => c.phase === 'lv-erstellung').map((c) => c.processPhase)).toEqual(['LV-Erstellung', 'Kostenschätzung']);
    const painter = m.rows.find((z) => z.trade.id === 'maler');
    expect(painter?.cells.find((c) => c.key === 'kostenschaetzung:lv-erstellung')?.tracks.map((x) => x.id)).toEqual(['maler/lv-erstellung']);
    expect(painter?.cells.find((c) => c.key === 'lv-erstellung:lv-erstellung')?.tracks).toEqual([]);
    const r = switches(s, 'maler/lv-erstellung').tabs;
    expect(r.find((t) => t.phase === 'lv-erstellung')).toMatchObject({ processPhase: 'Kostenschätzung', active: true, track: 'maler/lv-erstellung' });
    expect(r.filter((t) => t.phase === 'lv-erstellung')).toHaveLength(1);
    // the new phase stands after the project-wide one, Offene Punkte still closes
    expect(r.map((t) => t.phase).slice(-2)).toEqual(['lv-erstellung', 'offen']);
    // Maler's only workflow of the phase LV-Erstellung moved out: that phase is empty for Maler now.
    expect(switches(s, 'maler/lv-erstellung').emptyPhases.map((p) => p.id)).toEqual(['lv-erstellung']);
    // renaming shows everywhere
    const u = ok(renamePhase(s, 'kostenschaetzung', 'Kostenberechnung', W));
    expect(switches(u, 'maler/lv-erstellung').tabs.find((t) => t.phase === 'lv-erstellung')?.processPhase).toBe('Kostenberechnung');
    expect(phaseGroups(u).map((g) => g.name)).toContain('Kostenberechnung');
  });
});
