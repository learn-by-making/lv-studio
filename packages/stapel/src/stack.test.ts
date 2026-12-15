import { connectionProblem, executionOrder } from '@lv-studio/workflow';
import { describe, expect, it } from 'vitest';
import { ALL_PHASES, processPhaseOf, PROCESS_PHASE_OF, PHASES, phaseOf, phasesOf } from './phases.js';
import { workflowNodesOf } from './lv-track.js';
import {
  addTrade,
  addTrack,
  connectInflow,
  createStack,
  disconnectInflow,
  removeSpur,
  renameSpur,
  renameTrade,
  StackError,
  setContent,
  setSteps,
  trackById,
  trackTitle,
  tracksFor,
  inflowProblem,
} from './stack.js';
import type { ProjectStack, When } from './types.js';
import { PROJECT_TEMPLATES } from './templates.js';

const T0 = '2026-10-21T08:00:00.000Z';
const W: When = { now: '2026-10-21T09:00:00.000Z', who: 'a. muster' };

function lindenhof(template: ProjectStack['template'] = '2d'): ProjectStack {
  return createStack({
    name: 'Bürohaus Lindenhof',
    template: template,
    trades: ['Bodenbelag', 'Maler'],
    now: T0,
  });
}

function ok(r: { ok: true; stack: ProjectStack } | { ok: false; reason: string }): ProjectStack {
  if (!r.ok) throw new Error(r.reason);
  return r.stack;
}

describe('PHASES', () => {
  it('offers five workflow kinds 01–05 since lvprojekt/4: the LV-Erstellung in place of the seven old LV kinds', () => {
    expect(PHASES.map((p) => p.nr)).toEqual(['01', '02', '03', '04', '05']);
    expect(PHASES.map((p) => p.key)).toEqual(['grundlagen', 'lv-erstellung', 'vergabe', 'bau', 'offen']);
  });

  it('keeps every kind a file may hold readable, in data-flow order (ALL_PHASES)', () => {
    expect(ALL_PHASES.map((p) => p.key)).toEqual([
      'grundlagen',
      'lv-erstellung',
      'produkte',
      'vorlagen',
      'mengen',
      'texte',
      'uebergeordnet',
      'export',
      'leselv',
      'vergabe',
      'bau',
      'offen',
    ]);
  });

  it('groups the kinds into the four phases; a file without one of them gets it at the end (0058)', () => {
    expect(phasesOf({ phases: [] }).map((p) => p.id)).toEqual(['lv-erstellung', 'vergabe', 'bau', 'projekt']);
    const own = { phases: [{ id: 'bau', name: 'Ausführung', order: 1 }] };
    expect(processPhaseOf(own, 'bau').name).toBe('Ausführung');
    expect(phasesOf(own).map((p) => p.id)).toEqual(['bau', 'lv-erstellung', 'vergabe', 'projekt']);
    expect(ALL_PHASES.filter((p) => PROCESS_PHASE_OF[p.key] === 'lv-erstellung').map((p) => p.key)).toEqual([
      'lv-erstellung',
      'produkte',
      'vorlagen',
      'mengen',
      'texte',
      'uebergeordnet',
      'export',
      'leselv',
    ]);
  });

  it('only Grundlagen and Offene Punkte are project-wide; Übergeordnet is per Gewerk', () => {
    expect(PHASES.filter((p) => p.scope === 'projekt').map((p) => p.key)).toEqual([
      'grundlagen',
      'offen',
    ]);
    expect(phaseOf('uebergeordnet').scope).toBe('gewerk');
  });

  it('carries the Reiter steps with German capitalisation', () => {
    expect(phaseOf('mengen').steps.map((s) => s.label)).toEqual([
      'Quellen',
      'Quellwerte',
      'Mengen',
      'Schätzpreise',
      'Abgleich KB',
    ]);
    expect(phaseOf('offen').steps.map((s) => s.label)).toEqual([
      'Sammeln',
      'Zwischenstand',
      'Antworten',
      'Einarbeiten',
    ]);
    expect(phaseOf('grundlagen').steps.map((s) => s.label)).toContain('Kostenberechnung');
  });
});

describe('Projektvorlagen', () => {
  it('every template workflow is acyclic and every wire passes connectionProblem', () => {
    for (const v of PROJECT_TEMPLATES) {
      const s = createStack({ name: 'Test', template: v.key, trades: ['Maler'], now: T0 });
      for (const track of s.tracks) {
        expect(executionOrder(track.workflow)).not.toBeNull();
        // Re-adding an existing wire is refused only as a duplicate, never for type reasons.
        for (const c of track.workflow.connections) {
          expect(connectionProblem(track.workflow, c.from, c.to, c.fromPort)).toBe(
            'Diese Verbindung besteht bereits.',
          );
        }
      }
    }
  });

  it('2D: project-wide Grundlagen and Offene Punkte, one LV-Erstellung per Gewerk with the seven workflows of a new project', () => {
    const s = lindenhof();
    expect(s.tracks.filter((x) => x.trade === null).map((x) => x.id)).toEqual(['grundlagen', 'offen']);
    expect(s.tracks.filter((x) => x.trade === 'bodenbelag').map((x) => x.phase)).toEqual(['lv-erstellung']);
    const lv = trackById(s, 'bodenbelag/lv-erstellung');
    expect(workflowNodesOf(lv).map((n) => n.kind)).toEqual(['planning', 'positions', 'quantities', 'texts', 'lv-assembly', 'prices', 'output']);
    expect(lv.workflow.connections.map((c) => `${c.from}>${c.to}:${c.fromPort}`)).toEqual([
      'wf-planning>wf-quantities:list',
      'wf-positions>wf-lv-assembly:positions',
      'wf-quantities>wf-lv-assembly:positions',
      'wf-texts>wf-lv-assembly:text',
      'wf-lv-assembly>wf-prices:lv',
      'wf-lv-assembly>wf-output:lv',
    ]);
  });

  it('BIM adds the modell Zufluss to the LV-Erstellung', () => {
    const s = lindenhof('bim');
    expect(
      s.inflows.some((z) => z.from.track === 'grundlagen' && z.from.output === 'modell' && z.to.track === 'maler/lv-erstellung'),
    ).toBe(true);
  });

  it('the LV-Erstellung of a new project starts with Quellen „fehlt“: no room list is loaded yet', () => {
    const s = lindenhof();
    expect(trackById(s, 'bodenbelag/lv-erstellung').steps[0]).toMatchObject({ id: 'quellen', state: 'fehlt' });
  });

  it('wires the default Zuflüsse within a Gewerk and from project-wide Spuren', () => {
    let s = lindenhof();
    s = ok(addTrack(s, { phase: 'vergabe', trade: 'bodenbelag' }, W));
    const had = (from: string, a: string, after: string) =>
      s.inflows.some((z) => z.from.track === from && z.from.output === a && z.to.track === after);
    expect(had('grundlagen', 'raeume', 'bodenbelag/lv-erstellung')).toBe(true);
    expect(had('grundlagen', 'kostenrahmen', 'maler/lv-erstellung')).toBe(true);
    expect(had('bodenbelag/lv-erstellung', 'lv', 'bodenbelag/vergabe')).toBe(true);
    expect(had('bodenbelag/lv-erstellung', 'hinweise', 'offen')).toBe(true);
    expect(had('grundlagen', 'hinweise', 'offen')).toBe(true);
    // Never across Gewerke.
    expect(s.inflows.some((z) => z.from.track.startsWith('bodenbelag/') && z.to.track.startsWith('maler/'))).toBe(false);
  });

  it('leer: one empty LV-Erstellung per Gewerk plus Offene Punkte', () => {
    const s = createStack({ name: 'Leer', template: 'leer', trades: ['Maler'], now: T0 });
    expect(s.tracks.map((x) => x.id)).toEqual(['offen', 'maler/lv-erstellung']);
    expect(trackById(s, 'maler/lv-erstellung').workflow.blocks).toEqual([]);
  });

  it('is deterministic: same input, same stack', () => {
    expect(JSON.stringify(lindenhof())).toBe(JSON.stringify(lindenhof()));
  });
});

describe('Gewerke and Spuren', () => {
  it('addGewerk adds the template Spuren and refuses a duplicate name', () => {
    const s = ok(
      addTrade(lindenhof(), { name: 'Trockenbau', lotNr: '03', costGroup: '342' }, W),
    );
    expect(s.trades.at(-1)).toEqual({
      id: 'trockenbau',
      name: 'Trockenbau',
      lot: '03',
      costGroup: '342',
    });
    expect(s.tracks.some((x) => x.id === 'trockenbau/lv-erstellung')).toBe(true);
    const r = addTrade(s, { name: 'trockenbau' }, W);
    expect(r).toEqual({
      ok: false,
      reason: 'Das Gewerk „trockenbau“ gibt es in diesem Projekt schon.',
    });
  });

  it('transliterates umlauts in ids', () => {
    const s = ok(addTrade(lindenhof(), { name: 'Türen' }, W));
    expect(s.trades.at(-1)?.id).toBe('tueren');
  });

  it('addSpur adds a Vergabe and wires it to the LV; an old LV kind and a second LV-Erstellung are refused', () => {
    const s = ok(addTrack(lindenhof(), { phase: 'vergabe', trade: 'bodenbelag', name: 'Vergabe Los 1' }, W));
    const created = trackById(s, 'bodenbelag/vergabe');
    expect(created.name).toBe('Vergabe Los 1');
    expect(s.inflows.some((z) => z.from.track === 'bodenbelag/lv-erstellung' && z.to.track === 'bodenbelag/vergabe')).toBe(true);
    expect(s.log.at(-1)?.what).toBe('Workflow „Bodenbelag · Vergabe Los 1“ angelegt');
    const old = addTrack(s, { phase: 'texte', trade: 'bodenbelag' }, W);
    expect(old.ok).toBe(false);
    if (!old.ok) expect(old.reason).toContain('ist ein Workflow in der LV-Erstellung');
    const second = addTrack(s, { phase: 'lv-erstellung', trade: 'bodenbelag' }, W);
    expect(second.ok).toBe(false);
    if (!second.ok) expect(second.reason).toContain('schon eine LV-Erstellung');
  });

  it('addSpur refuses a Gewerk on a project-wide phase and no Gewerk on a Gewerk phase', () => {
    const s = lindenhof();
    expect(addTrack(s, { phase: 'grundlagen', trade: 'maler' }, W)).toMatchObject({ ok: false });
    const r = addTrack(s, { phase: 'vergabe', trade: null }, W);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toContain('gehört zu einem Gewerk');
  });

  it('renameSpur renames and refuses an empty name', () => {
    const s = ok(renameSpur(lindenhof(), 'bodenbelag/lv-erstellung', 'LV Böden', W));
    expect(trackById(s, 'bodenbelag/lv-erstellung').name).toBe('LV Böden');
    expect(renameSpur(s, 'bodenbelag/lv-erstellung', '  ', W)).toEqual({
      ok: false,
      reason: 'Ein Workflow braucht einen Namen.',
    });
  });

  it('renameTrade renames a VE by its id, everything that names it keeps the id, and refuses an empty or taken name (NF6)', () => {
    const before = lindenhof();
    const s = ok(renameTrade(before, 'bodenbelag', '  Bodenbeläge EG ', W));
    expect(s.trades.find((g) => g.id === 'bodenbelag')?.name).toBe('Bodenbeläge EG');
    // The id stays, so the Workflows of the VE stay its own and their title reads the new name.
    expect(s.tracks.filter((t) => t.trade === 'bodenbelag').map((t) => t.id)).toEqual(before.tracks.filter((t) => t.trade === 'bodenbelag').map((t) => t.id));
    expect(trackTitle(s, trackById(s, 'bodenbelag/lv-erstellung'))).toBe('Bodenbeläge EG · LV-Erstellung');
    expect(s.log.at(-1)?.what).toBe('Vergabeeinheit „Bodenbelag“ umbenannt in „Bodenbeläge EG“');
    // The same name changes nothing and logs nothing.
    expect(renameTrade(s, 'bodenbelag', 'Bodenbeläge EG', W)).toEqual({ ok: true, stack: s });
    expect(renameTrade(s, 'bodenbelag', '   ', W)).toEqual({ ok: false, reason: 'Eine Vergabeeinheit braucht einen Namen.' });
    expect(renameTrade(s, 'bodenbelag', 'maler', W)).toEqual({ ok: false, reason: 'Die Vergabeeinheit „Maler“ gibt es in diesem Projekt schon.' });
    // Only the case of its own name: allowed.
    expect(ok(renameTrade(s, 'bodenbelag', 'BODENBELÄGE EG', W)).trades.find((g) => g.id === 'bodenbelag')?.name).toBe('BODENBELÄGE EG');
    expect(() => renameTrade(s, 'fliesen', 'Fliesen', W)).toThrow(StackError);
  });

  it('removeSpur refuses while another Spur reads from it, with a German reason', () => {
    const s = ok(addTrack(lindenhof(), { phase: 'vergabe', trade: 'bodenbelag' }, W));
    const r = removeSpur(s, 'bodenbelag/lv-erstellung', W);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.reason).toContain('wird noch gelesen von');
      expect(r.reason).toContain('Bodenbelag · Vergabe');
    }
  });

  it('removeSpur removes a Spur only Offene Punkte reads, with its Zuflüsse', () => {
    const s = ok(removeSpur(lindenhof(), 'bodenbelag/lv-erstellung', W));
    expect(s.tracks.some((x) => x.id === 'bodenbelag/lv-erstellung')).toBe(false);
    expect(
      s.inflows.some(
        (z) => z.from.track === 'bodenbelag/lv-erstellung' || z.to.track === 'bodenbelag/lv-erstellung',
      ),
    ).toBe(false);
    expect(s.log.at(-1)?.what).toBe('Workflow „Bodenbelag · LV-Erstellung“ entfernt');
  });

  it('an unknown Spur id is a programming error', () => {
    expect(() => setSteps(lindenhof(), 'gibt-es-nicht', [], W)).toThrow(StackError);
  });

  it('spurenFuer gives one Gewerk plus project-wide Spuren in data-flow order', () => {
    const s = ok(addTrack(lindenhof(), { phase: 'vergabe', trade: 'maler' }, W));
    expect(tracksFor(s, 'maler').map((x) => x.id)).toEqual(['grundlagen', 'maler/lv-erstellung', 'maler/vergabe', 'offen']);
  });
});

describe('Zuflüsse', () => {
  it('refuses a cycle with a German reason', () => {
    const s = ok(addTrack(lindenhof(), { phase: 'vergabe', trade: 'bodenbelag' }, W));
    expect(inflowProblem(s, 'bodenbelag/vergabe', 'auftrag', 'bodenbelag/lv-erstellung')).toBe(
      'Das ergäbe einen Kreis: „Bodenbelag · LV-Erstellung“ speist bereits „Bodenbelag · Vergabe“.',
    );
    expect(connectInflow(s, 'bodenbelag/vergabe', 'auftrag', 'bodenbelag/lv-erstellung', W).ok).toBe(false);
  });

  it('refuses self, duplicates and unknown Spuren', () => {
    const s = lindenhof();
    expect(inflowProblem(s, 'maler/lv-erstellung', 'lv', 'maler/lv-erstellung')).toBe(
      'Ein Workflow kann sich nicht selbst speisen.',
    );
    expect(inflowProblem(s, 'grundlagen', 'raeume', 'maler/lv-erstellung')).toBe(
      'Dieser Zufluss besteht bereits.',
    );
    expect(inflowProblem(s, 'grundlagen', 'raeume', 'nirgends')).toBe('Workflow nicht im Projekt.');
  });

  it('connect and disconnect are logged', () => {
    let s = ok(disconnectInflow(lindenhof(), 'grundlagen', 'raeume', 'bodenbelag/lv-erstellung', W));
    expect(s.log.at(-1)?.what).toBe('Zufluss Räume gelöst: Grundlagen → Bodenbelag · LV-Erstellung');
    s = ok(connectInflow(s, 'grundlagen', 'raeume', 'bodenbelag/lv-erstellung', W));
    expect(s.log.at(-1)?.what).toBe('Zufluss Räume: Grundlagen → Bodenbelag · LV-Erstellung');
    expect(connectInflow(s, 'grundlagen', 'raeume', 'bodenbelag/lv-erstellung', W).ok).toBe(false);
  });
});

describe('immutability and the log', () => {
  it('never changes the input stack', () => {
    const s = lindenhof();
    const previous = JSON.stringify(s);
    setSteps(
      s,
      'maler/lv-erstellung',
      [{ id: 'vorbemerkungen', label: 'Vorbemerkungen', state: 'erledigt' }],
      W,
    );
    setContent(s, 'maler/lv-erstellung', { schemaVersion: 'gbn/6', name: 'x' }, W);
    addTrade(s, { name: 'Fenster' }, W);
    removeSpur(s, 'maler/lv-erstellung', W);
    expect(JSON.stringify(s)).toBe(previous);
  });

  it('every mutation appends exactly one entry, with the injected time and author', () => {
    const s = lindenhof();
    const n = s.log.length;
    const t = setSteps(s, 'maler/lv-erstellung', [{ id: 'a', label: 'A', state: 'offen' }], W);
    expect(t.log.length).toBe(n + 1);
    expect(t.log.slice(0, n)).toEqual(s.log);
    expect(t.log.at(-1)).toMatchObject({ at: W.now, who: 'a. muster', track: 'maler/lv-erstellung' });
    expect(t.changed).toBe(W.now);
  });

  it('an unchanged Fahrplan or Inhalt changes nothing and logs nothing', () => {
    const s = lindenhof();
    const track = trackById(s, 'maler/lv-erstellung');
    expect(setSteps(s, 'maler/lv-erstellung', track.steps, W)).toBe(s);
    const merged = setContent(s, 'maler/lv-erstellung', { a: 1 }, W);
    expect(setContent(merged, 'maler/lv-erstellung', { a: 1 }, W)).toBe(merged);
  });

  it('the package has no function that shortens the log', async () => {
    const api = await import('./index.js');
    let s = lindenhof();
    const lengths: number[] = [s.log.length];
    s = ok(addTrade(s, { name: 'Fenster' }, W));
    lengths.push(s.log.length);
    s = ok(removeSpur(s, 'fenster/lv-erstellung', W));
    lengths.push(s.log.length);
    s = api.publish(s, { track: 'grundlagen', output: 'raeume', occasion: 'Raumliste', at: W.now });
    lengths.push(s.log.length);
    s = api.acknowledge(s, { track: 'maler/lv-erstellung', at: W.now });
    lengths.push(s.log.length);
    for (let i = 1; i < lengths.length; i++)
      expect(lengths[i]).toBeGreaterThan(lengths[i - 1] as number);
    // No exported name suggests a way to remove log entries.
    expect(
      Object.keys(api).filter(
        (k) => /log/i.test(k) && /(delete|remove|clear|loesch|entfern)/i.test(k),
      ),
    ).toEqual([]);
  });
});
