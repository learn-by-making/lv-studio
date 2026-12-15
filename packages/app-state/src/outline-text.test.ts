// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import {
  DEFAULT_OZ_MASK,
  emptyProject,
  longTextOf,
  type Position,
  type Project,
  shortTextOf,
} from '@lv-studio/lv-model';
import { beforeEach, describe, expect, it } from 'vitest';
import { lvAtInput, lvOutputs } from './output.js';
import { useStack } from './stack-store.js';
import { stationsFile, useStore } from './store.js';

const s = () => useStore.getState();
const project = () => s().project as Project;

beforeEach(() => {
  useStack.setState({
    stack: null,
    activeTrack: null,
    loaded: null,
    message: null,
    ifcPerTrack: {},
  });
  s().newProject();
  s().setLvOptions({ mask: DEFAULT_OZ_MASK, autoNumber: false });
});

function pos(key: string, oz: string, extra: Partial<Position> = {}): Position {
  return {
    key,
    oz,
    title: oz.split('.').slice(0, -1).join('.'),
    unit: 'm²',
    source: { shortText: `Text ${key}`, longText: '', quantity: 10 },
    unitPrice: 5,
    contributions: [],
    skipped: [],
    formula: '',
    overrides: {},
    unlocked: {},
    conflicts: {},
    changes: {},
    flags: {},
    manual: true,
    ...extra,
  };
}

/** A fictional LV: 1 › 1.01 (a, h, b), 2 › 2.01 (e); h is a Hinweistext. */
function load(): void {
  useStore.setState({
    project: {
      ...emptyProject('Texte'),
      titles: [
        { key: '1', name: 'Haus A' },
        { key: '1.01', name: 'Boden' },
        { key: '2', name: 'Haus B' },
        { key: '2.01', name: 'Boden' },
      ],
      positions: [
        pos('a', '1.01.0010'),
        pos('h', '1.01.0015', {
          kind: 'text',
          unit: '',
          unitPrice: null,
          source: { shortText: 'Hinweis', longText: 'Langer Hinweis', quantity: 0 },
        }),
        pos('b', '1.01.0020'),
        pos('e', '2.01.0010'),
      ],
    },
  });
}

const lastLog = () => project().log[0]?.text ?? '';

describe('texts beside Gliederungspunkte in the store (GL.5)', () => {
  it('insert, edit and delete: each one log line and one undo step', () => {
    load();
    const steps = project().history.undo.length;
    const r = s().insertOutlineText({ kind: 'start' }, 'Vorbemerkung');
    expect(r).toMatchObject({ ok: true, keys: ['t1'] });
    expect(project().outlineTexts).toEqual([{ id: 't1', slot: 0, text: 'Vorbemerkung' }]);
    expect(lastLog()).toBe('Text eingefügt am Anfang des LV: „Vorbemerkung“');
    expect(project().history.undo.length).toBe(steps + 1);

    expect(s().editOutlineText('t1', 'Vorbemerkung\n\nzweiter Absatz').ok).toBe(true);
    expect(project().outlineTexts?.[0]?.text).toBe('Vorbemerkung\n\nzweiter Absatz');
    expect(s().insertOutlineText({ kind: 'before', title: '2' }, 'Zwischen').ok).toBe(true);
    expect(s().deleteOutlineText('t2').ok).toBe(true);
    expect(project().outlineTexts?.map((t) => t.id)).toEqual(['t1']);
    expect(project().history.undo.length).toBe(steps + 4);

    s().undoLv();
    expect(project().outlineTexts?.map((t) => t.id)).toEqual(['t1', 't2']);
    s().undoLv();
    s().undoLv();
    expect(project().outlineTexts?.[0]?.text).toBe('Vorbemerkung');
    s().undoLv();
    expect(project().outlineTexts).toBeUndefined();
    s().redoLv();
    expect(project().outlineTexts).toEqual([{ id: 't1', slot: 0, text: 'Vorbemerkung' }]);
  });

  it('refuses a text where positions stand, with the reason, and writes nothing', () => {
    load();
    const before = project();
    const r = s().insertOutlineText({ kind: 'into', title: '1.01' }, 'x');
    expect(r.ok).toBe(false);
    expect(project()).toBe(before);
  });

  it('moves a text by drag and by keys as one undo step; among positions it becomes a Hinweistext and back', () => {
    load();
    s().insertOutlineText({ kind: 'start' }, 'Vorbemerkung');
    const plan = s().planOutlineMove({ kind: 'text', id: 't1' }, { kind: 'before', title: '2' });
    expect(plan.ok).toBe(true);
    expect(project().outlineTexts?.[0]?.slot).toBe(0);
    const moved = s().moveInOutline({ kind: 'text', id: 't1' }, { kind: 'before', title: '2' });
    expect(moved).toMatchObject({ ok: true, keys: ['t1'] });
    expect(project().outlineTexts?.[0]?.slot).toBe(1);
    expect(lastLog()).toBe('Text „Vorbemerkung“ verschoben, jetzt vor Gliederungspunkt 2 Haus B');

    const among = s().moveInOutline({ kind: 'text', id: 't1' }, { kind: 'after', position: 'a' });
    if (!among.ok) throw new Error(among.grund);
    const fresh = project().positions.find((p) => p.key === among.keys[0]) as Position;
    expect(fresh.kind).toBe('text');
    expect(shortTextOf(fresh)).toBe('Vorbemerkung');
    expect(project().outlineTexts).toBeUndefined();
    s().undoLv();
    expect(project().outlineTexts?.map((t) => t.id)).toEqual(['t1']);
    expect(project().positions.some((p) => p.key === among.keys[0])).toBe(false);

    // A Hinweistext dragged beside Gliederungspunkte becomes a text there.
    const out = s().moveInOutline(
      { kind: 'positionen', keys: ['h'] },
      { kind: 'after', text: 't1' },
    );
    expect(out.ok).toBe(true);
    expect(project().positions.some((p) => p.key === 'h')).toBe(false);
    expect(project().outlineTexts?.map((t) => t.text)).toEqual([
      'Vorbemerkung',
      'Hinweis\nLanger Hinweis',
    ]);
    s().undoLv();
    expect(project().positions.some((p) => p.key === 'h')).toBe(true);
  });

  it('the text of a Hinweistext is written on its page as one undo step with the manual history', () => {
    load();
    const steps = project().history.undo.length;
    const r = s().setPositionText('h', 'Neuer Hinweis\nmit Langtext');
    expect(r.ok).toBe(true);
    const h = project().positions.find((p) => p.key === 'h') as Position;
    expect(shortTextOf(h)).toBe('Neuer Hinweis');
    expect(longTextOf(h)).toBe('mit Langtext');
    expect(project().history.undo.length).toBe(steps + 1);
    expect(project().manualHistory.map((c) => c.field)).toEqual(['longText', 'shortText']);
    s().undoLv();
    expect(shortTextOf(project().positions.find((p) => p.key === 'h') as Position)).toBe('Hinweis');
  });
});

describe('LV ausgeben with texts beside Gliederungspunkte (GL.5, GL.6)', () => {
  it('the PDF and the GAEB file carry them; no sentence about texts left out remains', () => {
    load();
    s().insertOutlineText({ kind: 'start' }, 'Vorbemerkung zum LV');
    s().insertOutlineText({ kind: 'before', title: '2' }, 'Hinweis zu Haus B');
    const lv = {
      titles: project().titles,
      positions: project().positions,
      outlineTexts: project().outlineTexts ?? [],
    };
    const common = {
      version: '3.3' as const,
      sourceRefs: false,
      pdfPrices: false,
      pdfVat: 19,
      stamp: new Date('2026-12-09T10:00:00Z'),
      summenRegel: { bedarfMitGp: false, zulage: true },
    };
    const pdf = stationsFile(lv, project(), { ...common, format: 'pdf' });
    if ('blocked' in pdf) throw new Error('blocked');
    expect(new TextDecoder('latin1').decode(pdf.content as Uint8Array)).toContain(
      '(Vorbemerkung zum LV)',
    );
    const x83 = stationsFile(lv, project(), { ...common, format: 'x83' });
    if ('blocked' in x83) throw new Error('blocked');
    // GL.6: each text a `Remark`, the first at the start of the LV, the second before Gliederungspunkt 2;
    // the third is the LV's Hinweistext among its positions.
    const xml = x83.content as string;
    expect(xml.match(/<Remark ID=/g)).toHaveLength(3);
    expect(xml.indexOf('Vorbemerkung zum LV')).toBeLessThan(xml.indexOf('<BoQCtgy RNoPart="1"'));
    expect(xml.indexOf('Hinweis zu Haus B')).toBeLessThan(xml.indexOf('<BoQCtgy RNoPart="2"'));
    expect(xml.indexOf('Hinweis zu Haus B')).toBeGreaterThan(xml.indexOf('<BoQCtgy RNoPart="1"'));
    expect(x83.note).not.toContain('Texte neben Gliederungspunkten');
    expect(x83.withoutKind).toBe('');
    const without = stationsFile({ titles: lv.titles, positions: lv.positions }, project(), {
      ...common,
      format: 'x83',
    });
    if ('blocked' in without) throw new Error('blocked');
    expect(without.content).not.toContain('Vorbemerkung zum LV');

    const prepared = lvOutputs(
      { id: 'aus', config: { formats: ['x83', 'bieter'] } },
      lvAtInput({}, { name: 'LV', ...lv }),
    );
    expect(prepared.find((p) => p.format === 'x83')?.report.join(' ')).not.toContain('GAEB-Datei');
  });
});
