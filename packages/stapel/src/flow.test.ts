import { describe, expect, it } from 'vitest';
import {
  tasks,
  taskGroups,
  matrix,
  phaseGroups,
  projectNet,
  switches,
  trackState,
  stackFor,
  stateFrom,
} from './views.js';
import { acknowledge, latestVersion, catchUp, publish } from './flow.js';
import { addTrack, createStack, setSteps, trackById } from './stack.js';
import type { ProjectStack, Step, When } from './types.js';

const T0 = '2026-10-21T08:00:00.000Z';
const W: When = { now: '2026-10-21T09:00:00.000Z' };

/** Two Gewerke, each with its LV-Erstellung (lvprojekt/4) and a Vergabe that reads its LV. */
function lindenhof(): ProjectStack {
  let s = createStack({
    name: 'Bürohaus Lindenhof',
    template: '2d',
    trades: ['Bodenbelag', 'Maler'],
    now: T0,
  });
  for (const trade of ['bodenbelag', 'maler']) {
    const r = addTrack(s, { phase: 'vergabe', trade }, { now: T0 });
    if (!r.ok) throw new Error(r.reason);
    s = r.stack;
  }
  return s;
}

const done = (...ids: string[]): Step[] =>
  ids.map((id) => ({ id, label: id, state: 'erledigt' }));

/** Every step of every Spur done — a calm project to disturb in each test. */
function quiet(): ProjectStack {
  let s = lindenhof();
  for (const track of s.tracks) s = setSteps(s, track.id, done('a', 'b'), W);
  return s;
}

function roomList(
  s: ProjectStack,
  occasion = 'Raumliste Stand 14.10.: 2 neu, 5 geändert',
  checksum?: string,
) {
  return publish(s, {
    track: 'grundlagen',
    output: 'raeume',
    occasion: occasion,
    at: '2026-10-21T10:00:00.000Z',
    ...(checksum ? { checksum: checksum } : {}),
  });
}

describe('publish and nachziehen', () => {
  it('numbers revisions per Spur and output', () => {
    let s = roomList(lindenhof());
    s = roomList(s, 'Stand 16.10.');
    s = publish(s, { track: 'grundlagen', output: 'kostenrahmen', occasion: 'KB', at: W.now });
    expect(latestVersion(s, 'grundlagen', 'raeume')?.revision).toBe(2);
    expect(latestVersion(s, 'grundlagen', 'kostenrahmen')?.revision).toBe(1);
  });

  it('nothing published, nothing to nachziehen', () => {
    expect(catchUp(lindenhof())).toEqual([]);
  });

  it('a never-processed input counts once something was published', () => {
    const s = roomList(lindenhof());
    const n = catchUp(s);
    expect(n.map((x) => x.track)).toEqual(['bodenbelag/lv-erstellung', 'maler/lv-erstellung']);
    expect(n[0]).toEqual({
      track: 'bodenbelag/lv-erstellung',
      output: 'raeume',
      from: 'grundlagen',
      has: 0,
      current: 1,
      occasion: 'Raumliste Stand 14.10.: 2 neu, 5 geändert',
    });
  });

  it('is a report: the reading Spur is not changed by a publication', () => {
    const s = lindenhof();
    const previous = trackById(s, 'bodenbelag/lv-erstellung');
    const after = trackById(roomList(s), 'bodenbelag/lv-erstellung');
    expect(after).toEqual(previous);
  });

  it('acknowledge marks processed up to the latest revision and logs it', () => {
    let s = roomList(roomList(lindenhof()), 'Stand 16.10.');
    s = acknowledge(s, { track: 'bodenbelag/lv-erstellung', at: W.now });
    expect(trackById(s, 'bodenbelag/lv-erstellung').processed).toEqual({ 'grundlagen#raeume': 2 });
    expect(catchUp(s).map((x) => x.track)).toEqual(['maler/lv-erstellung']);
    expect(s.log.at(-1)?.what).toBe(
      'Nachgezogen in Bodenbelag · LV-Erstellung: Räume aus Grundlagen, Fassung 0 → 2',
    );
    // A newer revision flags it again.
    s = roomList(s, 'Stand 18.10.');
    expect(catchUp(s, 'bodenbelag/lv-erstellung')).toMatchObject([
      { has: 2, current: 3, occasion: 'Stand 18.10.' },
    ]);
  });

  it('acknowledge can be limited to one output', () => {
    let s = roomList(lindenhof());
    s = publish(s, { track: 'grundlagen', output: 'kostenrahmen', occasion: 'KB 352', at: W.now });
    s = acknowledge(s, { track: 'maler/lv-erstellung', output: 'kostenrahmen', at: W.now });
    expect(catchUp(s, 'maler/lv-erstellung').map((n) => n.output)).toEqual(['raeume']);
  });

  it('acknowledging with nothing to catch up changes nothing', () => {
    const s = lindenhof();
    expect(acknowledge(s, { track: 'maler/lv-erstellung', at: W.now })).toBe(s);
  });

  it('the same checksum again is no new revision', () => {
    const a = roomList(lindenhof(), 'erste', 'abc');
    const b = roomList(a, 'gleich', 'abc');
    expect(b).toBe(a);
    const c = roomList(a, 'anders', 'def');
    expect(latestVersion(c, 'grundlagen', 'raeume')?.revision).toBe(2);
  });

  it('a publication is logged with revision and reason', () => {
    const s = roomList(lindenhof(), 'Raumliste 14.10.');
    expect(s.log.at(-1)).toMatchObject({
      what: 'Räume aus Grundlagen weitergegeben, Fassung 1: Raumliste 14.10.',
      track: 'grundlagen',
    });
  });
});

describe('spurZustand', () => {
  const step = (state: Step['state']): Step => ({ id: state, label: state, state: state });

  it('follows fehlt > nachziehen > zu tun > wartet > fertig', () => {
    expect(stateFrom([step('erledigt'), step('fehlt'), step('offen')], true)).toBe('fehlt');
    expect(stateFrom([step('erledigt'), step('offen')], true)).toBe('nachziehen');
    expect(stateFrom([step('wartet'), step('offen')], false)).toBe('zu tun');
    expect(stateFrom([step('erledigt'), step('wartet')], false)).toBe('wartet');
    expect(stateFrom([step('erledigt')], false)).toBe('fertig');
  });

  it('no steps means waiting, never done', () => {
    expect(stateFrom([], false)).toBe('wartet');
  });

  it('a newer input turns a finished Spur into nachziehen', () => {
    const s = quiet();
    expect(trackState(s, 'bodenbelag/lv-erstellung')).toBe('fertig');
    expect(trackState(roomList(s), 'bodenbelag/lv-erstellung')).toBe('nachziehen');
  });
});

describe('stapelFuer', () => {
  it('has five rows in data-flow order, including the project-wide phases; no old LV kind', () => {
    const rows = stackFor(lindenhof(), 'bodenbelag');
    expect(rows.map((r) => r.nr)).toEqual(['01', '02', '03', '04', '05']);
    expect(rows.map((r) => r.phase)).toEqual(['grundlagen', 'lv-erstellung', 'vergabe', 'bau', 'offen']);
    expect(rows[0]).toMatchObject({ phase: 'grundlagen', projectWide: true, track: 'grundlagen' });
  });

  it('says „noch nicht angelegt“, „geöffnet“ and „2 Workflows“', () => {
    const s = lindenhof();
    const r = stackFor(s, 'bodenbelag', 'bodenbelag/vergabe');
    expect(r.find((x) => x.phase === 'bau')).toMatchObject({
      subline: 'noch nicht angelegt',
      state: 'nicht angelegt',
      track: null,
    });
    expect(r.find((x) => x.phase === 'vergabe')).toMatchObject({
      subline: 'geöffnet',
      opened: true,
    });
    const r2 = addTrack(s, { phase: 'vergabe', trade: 'bodenbelag', name: 'Vergabe Los 2' }, W);
    if (!r2.ok) throw new Error(r2.reason);
    expect(stackFor(r2.stack, 'bodenbelag').find((x) => x.phase === 'vergabe')?.subline).toBe(
      '2 Workflows',
    );
  });

  it('shows incoming outputs as current or with the reason to catch up, and where it flows', () => {
    const s = roomList(lindenhof(), 'Raumliste 14.10. neu');
    const lv = stackFor(s, 'bodenbelag').find((x) => x.phase === 'lv-erstellung');
    expect(lv?.inflows).toEqual(['aus Grundlagen · Raumliste 14.10. neu', 'aus Grundlagen · aktuell']);
    expect(lv?.outflow).toBe('→ Vergabe');
    expect(lv?.state).toBe('fehlt');
  });
});

describe('phases over the workflows (0058)', () => {
  it('the matrix columns run in four phases, project-wide at both ends; the Reiter mark where a phase starts', () => {
    const s = lindenhof();
    expect(phaseGroups(s).map((g) => `${g.name} ${g.columns}`)).toEqual(['projektweit 1', 'Ausschreibung 1', 'Vergabe 1', 'Abrechnung 1', 'projektweit 1']);
    expect(matrix(s).columns.find((c) => c.phase === 'bau')?.processPhase).toBe('Abrechnung');
    const r = switches(s, null, 'maler').tabs;
    expect(r.filter((t) => t.groupStart).map((t) => t.phase)).toEqual(['lv-erstellung', 'vergabe', 'bau', 'offen']);
    expect(r[0]?.processPhase).toBe('projektweit');
  });
});

describe('matrix', () => {
  it('Gewerke × phases, project-wide cells span and start in the first row only', () => {
    const m = matrix(lindenhof());
    expect(m.columns).toHaveLength(5);
    expect(m.rows.map((z) => z.trade.name)).toEqual(['Bodenbelag', 'Maler']);
    const g0 = m.rows[0]?.cells[0];
    const g1 = m.rows[1]?.cells[0];
    expect(g0).toMatchObject({ phase: 'grundlagen', projectWide: true, spanStart: true });
    expect(g1).toMatchObject({ phase: 'grundlagen', projectWide: true, spanStart: false });
    expect(m.rows[0]?.cells.find((c) => c.phase === 'bau')?.word).toBe('–');
  });

  it('counts the Spuren of a Gewerk that need work', () => {
    let s = quiet();
    expect(matrix(s).rows[0]?.open).toBe(0);
    s = setSteps(s, 'bodenbelag/vergabe', [{ id: 'x', label: 'Angebote', state: 'offen' }], W);
    s = roomList(s);
    expect(matrix(s).rows.map((z) => z.open)).toEqual([2, 1]);
  });
});

describe('aufgaben', () => {
  it('sorts by Wirkung: hält auf → nachziehen → offen', () => {
    let s = quiet();
    s = setSteps(s, 'maler/vergabe', [{ id: 'angebote', label: 'Angebote', state: 'offen' }], W);
    s = roomList(s);
    s = setSteps(s, 'bodenbelag/lv-erstellung', [{ id: 'quellen', label: 'Quellen', state: 'fehlt', count: '0 von 2' }], W);
    const a = tasks(s);
    expect(a.map((x) => x.group)).toEqual(['haelt auf', 'nachziehen', 'nachziehen', 'offen']);
    expect(a[0]).toMatchObject({
      text: 'Quellen: 0 von 2 fehlt',
      track: 'bodenbelag/lv-erstellung',
      effect: 'Bodenbelag: Vergabe wartet darauf',
    });
    expect(a[1]).toMatchObject({
      text: 'Räume aus Grundlagen nachziehen',
      effect: 'Raumliste Stand 14.10.: 2 neu, 5 geändert · Fassung 1, verarbeitet noch keine',
    });
    expect(a[3]).toMatchObject({ text: 'Angebote', phase: 'vergabe' });
    expect(taskGroups(s).map((g) => g.label)).toEqual(['hält andere auf', 'nach Aktualisierung prüfen', 'offen']);
  });

  it('a missing step nothing reads from is „offen“, not „hält auf“', () => {
    let s = quiet();
    s = setSteps(s, 'maler/vergabe', [{ id: 'auftrag', label: 'Auftrags-LV', state: 'fehlt' }], W);
    expect(tasks(s)).toMatchObject([{ group: 'offen', effect: '' }]);
  });

  it('a calm project has no tasks', () => {
    expect(tasks(quiet())).toEqual([]);
  });
});

describe('projektnetz', () => {
  it('has a node per Spur and an edge per Zufluss, marking edges to catch up', () => {
    const s = roomList(lindenhof());
    const n = projectNet(s);
    expect(n.nodes).toHaveLength(s.tracks.length);
    expect(n.edges).toHaveLength(s.inflows.length);
    expect(n.nodes.find((k) => k.id === 'grundlagen')).toMatchObject({
      column: 0,
      row: -1,
      label: 'Grundlagen',
    });
    expect(n.nodes.find((k) => k.id === 'maler/vergabe')).toMatchObject({
      column: 9,
      row: 1,
      label: 'Maler · Vergabe',
    });
    const marked = n.edges.filter((k) => k.catchUp);
    expect(marked.map((k) => `${k.from}>${k.to}`)).toEqual([
      'grundlagen>bodenbelag/lv-erstellung',
      'grundlagen>maler/lv-erstellung',
    ]);
  });
});

describe('schalter', () => {
  it('labels „Gewerk · Spur“ and lists the Gewerk’s Spuren with the open one marked', () => {
    const m = switches(lindenhof(), 'maler/lv-erstellung');
    expect(m.label).toBe('Maler · LV-Erstellung');
    expect(m.title).toBe('Stapel · Maler');
    expect(m.tracks.find((z) => z.phase === 'lv-erstellung')?.subline).toBe('geöffnet');
    expect(m.trades.map((g) => [g.name, g.active])).toEqual([
      ['Bodenbelag', false],
      ['Maler', true],
    ]);
  });

  it('the blue dot shows work in another Spur, not in the open one', () => {
    let s = quiet();
    s = setSteps(s, 'maler/lv-erstellung', [{ id: 'q', label: 'Quellen', state: 'offen' }], W);
    expect(switches(s, 'maler/lv-erstellung').othersOpen).toBe(false);
    expect(switches(s, 'maler/vergabe').othersOpen).toBe(true);
    // Other Gewerke do not light it.
    expect(switches(s, 'bodenbelag/vergabe').othersOpen).toBe(false);
    // A project-wide Spur does.
    s = roomList(setSteps(s, 'maler/lv-erstellung', done('q'), W));
    expect(switches(s, 'maler/vergabe').othersOpen).toBe(true);
  });

  it('gives the five Reiter with a dot state; a project-wide Spur keeps the chosen Gewerk', () => {
    const m = switches(lindenhof(), 'grundlagen', 'maler');
    expect(m.tabs).toHaveLength(5);
    expect(m.trade?.name).toBe('Maler');
    expect(m.label).toBe('Maler · Grundlagen');
    expect(m.tabs[0]).toMatchObject({
      nr: '01',
      label: 'Grundlagen',
      active: true,
      track: 'grundlagen',
    });
    expect(m.tabs[3]).toMatchObject({
      nr: '04',
      label: 'Abrechnung',
      track: null,
      item: 'nicht angelegt',
    });
    expect(m.tabs[1]).toMatchObject({ track: 'maler/lv-erstellung', item: 'fehlt' });
  });
});

describe('beispielStapel', () => {
  it('shows the prototype situation: the LV-Erstellung to catch up, tasks to catch up and open ones', async () => {
    const { exampleStack } = await import('./example');
    const s = exampleStack();
    expect(trackState(s, 'grundlagen')).toBe('fertig');
    expect(trackState(s, 'bodenbelag/lv-erstellung')).toBe('nachziehen');
    expect(trackState(s, 'maler/lv-erstellung')).toBe('fehlt');
    // No Vergabe reads the LV yet: a missing source holds nobody up.
    expect(taskGroups(s).map((g) => g.group)).toEqual(['nachziehen', 'offen']);
    // The Gewerk's other workflows are nodes in its LV-Erstellung: no other Spur has open work.
    expect(switches(s, 'bodenbelag/lv-erstellung').othersOpen).toBe(false);
  });
});
