import { emptyProject } from '@lv-studio/lv-model';
import { defaultWorkflow, emptyWorkflow } from '@lv-studio/workflow';
import { describe, expect, it } from 'vitest';
import {
  fileKind,
  MIGRATIONS,
  migrate,
  parse,
  StackFormatError,
  serialize,
  wrapGbn,
} from './file.js';
import { publish } from './flow.js';
import {
  addHint,
  addNote,
  addItem,
  answerItem,
  importAnswers,
  answerRows,
  hintsFor,
  collectItems,
  toggleItem,
  createSnapshot,
} from './items.js';
import { EMPTY_FACTS, stepsFromWorkflow } from './steps.js';
import { addTrack, createStack, trackById } from './stack.js';
import type { ProjectStack, When } from './types.js';

const T0 = '2026-10-21T08:00:00.000Z';
const W: When = { now: '2026-10-22T09:30:00.000Z', who: 'm. weber' };

/** One Gewerk with its LV-Erstellung (lvprojekt/4) and a Vergabe. */
function lindenhof(): ProjectStack {
  const s = createStack({
    name: 'Bürohaus Lindenhof',
    template: '2d',
    trades: ['Bodenbelag'],
    now: T0,
  });
  const r = addTrack(s, { phase: 'vergabe', trade: 'bodenbelag' }, { now: T0 });
  if (!r.ok) throw new Error(r.reason);
  return r.stack;
}

function withNotes(): ProjectStack {
  let s = lindenhof();
  s = addNote(
    s,
    'bodenbelag/lv-erstellung',
    {
      text: 'Raum 2.06 Werkstatt: Kautschuk oder Industrieboden? Bauherr fragen.',
      kind: 'frage',
      oz: '1.01.0020',
    },
    W,
  );
  s = addNote(
    s,
    'bodenbelag/vergabe',
    { text: 'Farbbemusterung Linoleum vor oder nach der Vergabe?', kind: 'frage' },
    W,
  );
  s = addNote(
    s,
    'bodenbelag/lv-erstellung',
    { text: 'Flächen 0.01 und 0.02 aus Raumliste 14.10.', oz: '1.01.0040' },
    W,
  );
  return s;
}

const CONFLICTS = [
  {
    kind: 'konflikt' as const,
    topic: 'Langtext manuell geändert, die Quelle liefert einen neuen Text.',
    track: 'bodenbelag/lv-erstellung',
    oz: '1.01.0030',
    source: 'konflikt:1.01.0030:longText',
  },
  {
    kind: 'hinweis' as const,
    topic: 'Summe liegt 6 % über der Kostenberechnung KG 352.',
    track: 'bodenbelag/lv-erstellung',
  },
];

describe('Notizen and Spur-Hinweise', () => {
  it('a note belongs to its Spur and is logged', () => {
    const s = withNotes();
    expect(trackById(s, 'bodenbelag/lv-erstellung').notes.map((n) => [n.id, n.kind, n.oz])).toEqual([
      ['n1', 'frage', '1.01.0020'],
      ['n2', 'notiz', '1.01.0040'],
    ]);
    expect(s.log.at(-1)?.what).toBe('Notiz: Flächen 0.01 und 0.02 aus Raumliste 14.10.');
  });

  it('hints apply to „diese Spur“, to a phase, or to „alle Spuren“', () => {
    let s = lindenhof();
    s = addHint(
      s,
      { text: 'Positionen mit Einbauort führen.', scope: 'alle', provenance: 'modul' },
      W,
    );
    s = addHint(
      s,
      {
        text: 'Sockel nur bei Belagwechsel getrennt.',
        scope: { track: 'bodenbelag/lv-erstellung' },
        provenance: 'eigene',
      },
      W,
    );
    s = addHint(
      s,
      {
        text: 'Auf die ATV verweisen, Normtext nicht abschreiben.',
        scope: { phase: 'vergabe' },
        provenance: 'eigene',
      },
      W,
    );
    expect(hintsFor(s, 'bodenbelag/lv-erstellung').map((h) => h.scopeText)).toEqual([
      'alle Workflows',
      'dieser Workflow',
    ]);
    expect(hintsFor(s, 'bodenbelag/vergabe').map((h) => h.scopeText)).toEqual([
      'alle Workflows',
      'Vergabe',
    ]);
  });
});

describe('Offene Punkte', () => {
  it('sammelPunkte collects the notes of every Spur plus the app’s conflicts and hints', () => {
    const { stack, created: neu } = collectItems(withNotes(), CONFLICTS, W);
    expect(neu).toBe(5);
    expect(stack.openItems.map((p) => [p.nr, p.kind, p.track])).toEqual([
      [1, 'frage', 'bodenbelag/lv-erstellung'],
      [2, 'notiz', 'bodenbelag/lv-erstellung'],
      [3, 'frage', 'bodenbelag/vergabe'],
      [4, 'konflikt', 'bodenbelag/lv-erstellung'],
      [5, 'hinweis', 'bodenbelag/lv-erstellung'],
    ]);
    expect(stack.log.at(-1)?.what).toBe('Offene Punkte gesammelt: 5 Punkte, 5 neu');
  });

  it('collecting again keeps numbers, answers and ticks and adds only new points', () => {
    let { stack: s } = collectItems(withNotes(), CONFLICTS, W);
    s = answerItem(s, 'p1', 'Kautschuk, laut Bauherr 20.10.', W);
    s = toggleItem(s, 'p1', W);
    s = addNote(s, 'bodenbelag/vergabe', { text: 'X83 an AVA prüfen lassen.' }, W);
    const r = collectItems(s, CONFLICTS, W);
    expect(r.created).toBe(1);
    expect(r.stack.openItems[0]).toMatchObject({
      nr: 1,
      answer: 'Kautschuk, laut Bauherr 20.10.',
      done: true,
    });
    expect(r.stack.openItems.at(-1)).toMatchObject({ nr: 6, track: 'bodenbelag/vergabe' });
  });

  it('addPunkt, answerPunkt and togglePunkt log each change', () => {
    let s = addItem(
      lindenhof(),
      { kind: 'frage', topic: 'Wird das Fassadengerüst vom Rohbau gestellt?', track: null },
      W,
    );
    s = answerItem(s, 'p1', 'Ja.', W);
    s = toggleItem(s, 'p1', W);
    s = toggleItem(s, 'p1', W);
    expect(s.log.slice(-4).map((l) => l.what)).toEqual([
      'Punkt 1: Wird das Fassadengerüst vom Rohbau gestellt?',
      'Antwort zu Punkt 1: Ja.',
      'Punkt 1 erledigt',
      'Punkt 1 wieder offen',
    ]);
  });

  it('a Zwischenstand is frozen: later answers do not reach it', () => {
    const { stack: s1 } = collectItems(withNotes(), [], W);
    const { stack: s2, snapshot: zwischenstand } = createSnapshot(s1, W);
    expect(zwischenstand.name).toBe('Zwischenstand 22.10.2026');
    expect(Object.isFrozen(zwischenstand.items[0])).toBe(true);
    const s3 = answerItem(toggleItem(s2, 'p1', W), 'p1', 'geklärt', W);
    expect(s3.snapshots[0]?.items[0]).toMatchObject({ done: false });
    expect(s3.snapshots[0]?.items[0]?.answer).toBeUndefined();
    expect(
      s3.log.some((l) => l.what === 'Zwischenstand 22.10.2026 erstellt: 3 Punkte, 3 offen'),
    ).toBe(true);
  });

  it('answers come back from a table by Nr, else by OZ; unmatched and ambiguous rows are reported', () => {
    let { stack: s } = collectItems(withNotes(), CONFLICTS, W);
    s = addItem(s, { kind: 'frage', topic: 'Zweite Frage zur gleichen OZ', oz: '1.01.0030' }, W);
    const rowList = answerRows(
      ['Nr.', 'OZ', 'Punkt / Frage', 'Antwort', 'Erledigt'],
      [
        ['1', '', 'Kautschuk?', 'Kautschuk', 'x'],
        ['', '1.01.0040', '', 'Raumliste gilt', ''],
        ['', '1.01.0030', '', 'Text der Quelle übernehmen', 'ja'],
        ['42', '', '', 'gibt es nicht', ''],
        ['', '', 'nur Text', '', ''],
      ],
    );
    expect(rowList[0]).toEqual({ row: 1, nr: 1, answer: 'Kautschuk', done: true });
    const r = importAnswers(s, rowList, W);
    expect(r.adopted).toBe(2);
    expect(r.withoutHit).toEqual([
      { row: 3, reason: 'OZ 1.01.0030 gehört zu 2 Punkten. Bitte die Nr. angeben.' },
      { row: 4, reason: 'Kein offener Punkt zu Nr. 42.' },
    ]);
    expect(r.stack.openItems.find((p) => p.nr === 1)).toMatchObject({
      answer: 'Kautschuk',
      done: true,
    });
    expect(r.stack.openItems.find((p) => p.oz === '1.01.0040')).toMatchObject({
      answer: 'Raumliste gilt',
      done: false,
    });
    expect(r.stack.log.at(-1)?.what).toBe('Antworten eingelesen: 2 übernommen, 2 ohne Treffer');
  });
});

describe('schritteAusWorkflow', () => {
  it('derives the Mengen & Preise Fahrplan from the chain and the counts', () => {
    const wf = defaultWorkflow();
    expect(stepsFromWorkflow(wf, EMPTY_FACTS).map((s) => [s.id, s.state])).toEqual([
      ['quellen', 'fehlt'],
      ['quellwerte', 'erledigt'],
      ['mengen', 'wartet'],
      ['schaetzpreise', 'wartet'],
      ['abgleich-kb', 'wartet'],
    ]);
    const s = stepsFromWorkflow(wf, {
      sourcesLoaded: 1,
      presetsOpen: 3,
      positions: 12,
      conflicts: 1,
      findings: 2,
      withoutPrice: 4,
    });
    expect(s).toEqual([
      { id: 'quellen', label: 'Quellen', state: 'erledigt', count: '1 von 1' },
      { id: 'quellwerte', label: 'Quellwerte', state: 'offen', count: '3 zu bestätigen' },
      { id: 'mengen', label: 'Mengen', state: 'offen', count: '1 Konflikt · 2 Befunde' },
      { id: 'schaetzpreise', label: 'Schätzpreise', state: 'offen', count: '4 ohne Preis' },
      { id: 'abgleich-kb', label: 'Abgleich KB', state: 'wartet' },
    ]);
  });

  it('the Kostenabgleich is never reported done without a module saying so', () => {
    const f = { ...EMPTY_FACTS, sourcesLoaded: 1, positions: 3 };
    expect(stepsFromWorkflow(defaultWorkflow(), f).at(-1)?.state).toBe('wartet');
    expect(
      stepsFromWorkflow(defaultWorkflow(), {
        ...f,
        costCheck: { state: 'offen', count: '+6 %' },
      }).at(-1),
    ).toMatchObject({ state: 'offen', count: '+6 %' });
  });

  it('an empty chain says what is missing instead of pretending', () => {
    expect(stepsFromWorkflow(emptyWorkflow('x'))).toEqual([
      { id: 'quellen', label: 'Quellen', state: 'fehlt', count: 'keine Quelle im Workflow' },
      { id: 'mengen', label: 'Mengen', state: 'fehlt', count: 'kein LV-Baustein' },
    ]);
  });

  it('an LV read from a file needs no source block (Nordtor: issued X83)', () => {
    const f = { ...EMPTY_FACTS, positions: 15, withoutPrice: 15 };
    const lvAlone = stepsFromWorkflow({ ...emptyWorkflow('x'), blocks: defaultWorkflow().blocks.filter((b) => b.definition === 'lv'), connections: [] }, f);
    expect(lvAlone[0]).toEqual({
      id: 'quellen',
      label: 'Quellen',
      state: 'erledigt',
      count: 'keine nötig – LV aus Datei oder von Hand',
    });
  });

  it('phases without blocks wait', () => {
    expect(
      stepsFromWorkflow(emptyWorkflow('x'), EMPTY_FACTS, 'export').map((s) => s.state),
    ).toEqual(['wartet', 'wartet', 'wartet']);
  });
});

describe('the .lvprojekt file', () => {
  function full(): ProjectStack {
    let s = withNotes();
    s = publish(s, {
      track: 'grundlagen',
      output: 'raeume',
      occasion: 'Raumliste 14.10.',
      checksum: 'ab12',
      at: W.now,
    });
    s = collectItems(s, CONFLICTS, W).stack;
    s = createSnapshot(s, W).stack;
    return addHint(s, { text: 'Hinweis', scope: 'alle' }, W);
  }

  it('round-trips through serialize and parse', () => {
    const s = full();
    const text = serialize(s);
    expect(JSON.parse(text).format).toBe('lvstudio/5');
    expect(parse(text)).toEqual(JSON.parse(text));
    expect(serialize(parse(text))).toBe(text);
  });

  it('refuses a newer format with a clear German message', () => {
    const text = serialize({ ...lindenhof(), format: 'lvstudio/6' as 'lvstudio/5' });
    expect(() => parse(text)).toThrow(StackFormatError);
    expect(() => parse(text)).toThrow(/neueren LV-Studio-Version gespeichert.*bis lvstudio\/5/);
  });

  it('reads an lvprojekt/1 file: it gets the four phases, its workflows keep kind and id (0058)', () => {
    const raw = JSON.parse(serialize(lindenhof()));
    raw.format = 'lvprojekt/1';
    delete raw.phases;
    const s = parse(JSON.stringify(raw));
    expect(s.format).toBe('lvstudio/5');
    expect(s.phases.map((p) => p.name)).toEqual(['LV-Erstellung', 'Vergabe', 'Bau', 'projektweit']);
    expect(s.tracks.map((x) => x.id)).toEqual(raw.tracks.map((x: { id: string }) => x.id));
    const broken = JSON.parse(serialize(lindenhof()));
    broken.phases = [{ id: 'a', name: 'A', order: 1 }, { id: 'a', name: 'B', order: 2 }];
    expect(() => parse(JSON.stringify(broken))).toThrow(/doppelte Phasen-Id/);
  });

  it('names the place of a broken field, and rejects non-JSON', () => {
    const raw = JSON.parse(serialize(lindenhof()));
    raw.tracks[1].steps[0].state = 'halb';
    expect(() => parse(JSON.stringify(raw))).toThrow(
      'Projektdatei ungültig bei „tracks.1.steps.0.state“',
    );
    raw.tracks[1].steps[0].state = 'offen';
    raw.inflows[0].to.track = 'weg';
    expect(() => parse(JSON.stringify(raw))).toThrow('„inflows.0“: Workflow fehlt');
    expect(() => parse('{kein json')).toThrow('Die Datei ist kein gültiges JSON.');
    expect(() => parse('{"name":"x"}')).toThrow('Die Datei hat keine Formatangabe (format).');
  });

  it('accepts a file without the optional hints list', () => {
    const raw = JSON.parse(serialize(lindenhof()));
    delete raw.hints;
    expect(parse(JSON.stringify(raw)).hints).toEqual([]);
  });

  it('migrate has a version table and leaves the current format alone', () => {
    expect(MIGRATIONS.map((m) => `${m.from} → ${m.to}`)).toEqual(['lvprojekt/1 → lvprojekt/2', 'lvprojekt/2 → lvprojekt/3', 'lvprojekt/3 → lvprojekt/4', 'lvprojekt/4 → lvstudio/5']);
    const raw = JSON.parse(serialize(lindenhof()));
    expect(migrate(raw)).toBe(raw);
    expect(() => migrate({ ...raw, format: 'gaeb/3' })).toThrow(
      'Das Format „gaeb/3“ ist keine LV-Studio-Projektdatei.',
    );
  });

  it('a classic .gbn project opens as a stack with one Gewerk and its LV-Erstellung, the chain in a Mengen node', () => {
    const gbn = { ...emptyProject('Bürohaus Lindenhof'), sourceFile: 'Raumliste_Lindenhof.csv' };
    const text = JSON.stringify(gbn);
    expect(fileKind(text)).toBe('gbn');
    expect(() => parse(text)).toThrow(/einzelnes Projekt \(\.gbn\)/);
    const s = wrapGbn(JSON.parse(text), {
      now: W.now,
      trade: 'Bodenbelag',
      filename: 'Lindenhof.gbn',
    });
    expect(s.name).toBe('Bürohaus Lindenhof');
    expect(s.trades).toEqual([{ id: 'bodenbelag', name: 'Bodenbelag' }]);
    expect(s.tracks).toHaveLength(1);
    expect(s.format).toBe('lvstudio/5');
    expect(s.tracks[0]).toMatchObject({ id: 'bodenbelag/lv-erstellung', phase: 'lv-erstellung', content: gbn });
    expect(s.tracks[0]?.workflow.blocks.map((b) => [b.id, b.config.kind])).toEqual([['wf-quantities', 'quantities']]);
    const inside = s.tracks[0]?.workflow.blocks[0]?.config.workflow as { blocks: { definition: string }[] };
    expect(inside.blocks.map((b) => b.definition)).toEqual(['raumliste', 'flaechengewerke', 'lv']);
    expect(s.log[0]?.what).toMatch(
      /^Einzelprojekt „Lindenhof\.gbn“ \(gbn\/\d+\) als Projekt mit einem Workflow geöffnet$/,
    );
    // and it saves as a normal stack
    expect(parse(serialize(s)).tracks[0]?.content).toEqual(gbn);
    expect(fileKind(serialize(s))).toBe('lvstudio');
  });

  it('wrapGbn refuses something that is not a project', () => {
    expect(() => wrapGbn({ name: 'x' }, { now: W.now })).toThrow(
      'Das ist kein LV-Studio-Projekt (.gbn)',
    );
    expect(fileKind('hallo')).toBe('unbekannt');
  });
});
