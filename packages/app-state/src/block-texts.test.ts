// NE12.5: the Vorbemerkungen as a Hauptbaustein in the store, on the demo (fictional): what the planner wrote
// survives a second run; a source that moved under it is said, she keeps hers or takes the source; fields in
// the text go out with the project's value now.
import 'fake-indexeddb/auto';
import type { Project } from '@lv-studio/lv-model';
import { workflowAtPath } from '@lv-studio/workflow';
import { beforeEach, describe, expect, it } from 'vitest';
import { blockTextNow, blockTextsMoved } from './block-texts.js';
import { textFileOut } from './text-file-out.js';
import { nodeState } from './node-state.js';
import { runMarksNow } from './refresh.js';
import { useStack } from './stack-store.js';
import { useStore } from './store.js';

const s = () => useStore.getState();
const note = (id: string, title: string, text: string) => ({ id, topic: '', title, text, origin: 'eigene' as const, active: true, scope: '' });

/** What the block handed on in the last run. */
function sent(block: string): unknown[] {
  const rid = blockTextNow(s(), block)?.rid as string;
  return (s().runReport?.outputs.get(rid)?.text ?? []) as unknown[];
}

beforeEach(async () => {
  useStack.setState({ stack: null, activeTrack: null, activeTrade: null, loaded: null, message: null });
  await s().startDemo();
  const w = s().workflow;
  useStore.setState({
    workflow: { ...w, blocks: [...w.blocks, { id: 'vb', definition: 'vorbemerkungen', config: {} }, { id: 'pb', definition: 'projektbeschreibung', config: {} }] },
    notes: [note('n1', 'Baustelle', 'Zufahrt über den Hof (fiktiv).')],
  });
  await s().generateLv();
}, 60_000);

describe('Vorbemerkungen and Projektbeschreibung are Hauptbausteine (NE12.5)', () => {
  it('until the planner writes, the text is the source and follows it', async () => {
    expect(blockTextNow(s(), 'vb')?.state.kind).toBe('quelle');
    expect(sent('vb')).toEqual(['Baustelle\nZufahrt über den Hof (fiktiv).']);
    useStore.setState({ notes: [note('n1', 'Baustelle', 'Zufahrt über das Tor (fiktiv).')] });
    await s().generateLv();
    expect(sent('vb')).toEqual(['Baustelle\nZufahrt über das Tor (fiktiv).']);
  });

  it('a second run keeps what she wrote, with the fields’ values now; a moved source is said and she chooses', async () => {
    const r = s().blockTextWrite('vb', '{{b}}Baustelle{{/b}}\n{{ul}}Zufahrt nur werktags für {{Feld:projektname}} (fiktiv).');
    expect(r.ok).toBe(true);
    expect((s().project as Project).blockTexts?.[0]?.block).toBe(blockTextNow(s(), 'vb')?.rid);
    await s().generateLv();
    const name = (s().project as Project).info.bauvorhaben || (s().project as Project).name;
    expect(sent('vb')).toEqual([`Baustelle\n• Zufahrt nur werktags für ${name} (fiktiv).`]);
    expect(blockTextNow(s(), 'vb')?.state.kind).toBe('von-hand');
    // The source moves: her text stays, the move is said.
    useStore.setState({ notes: [note('n1', 'Baustelle', 'Zufahrt über das Tor (fiktiv).')] });
    await s().generateLv();
    expect(sent('vb')[0]).toContain('Zufahrt nur werktags');
    expect(blockTextNow(s(), 'vb')?.state.kind).toBe('quelle-geaendert');
    expect(s().blockTextKeep('vb').ok).toBe(true);
    expect(blockTextNow(s(), 'vb')?.state.kind).toBe('von-hand');
    expect(s().blockTextTakeSource('vb').ok).toBe(true);
    await s().generateLv();
    expect(sent('vb')).toEqual(['Baustelle\nZufahrt über das Tor (fiktiv).']);
    // The Projektbeschreibung keeps its own text, by its own report id.
    expect(blockTextNow(s(), 'pb')?.state.kind).toBe('quelle');
  });

  it('a source moved under her text: the node says „!“ with its kind until she chooses (NE16.6)', async () => {
    const state = (id: string) =>
      nodeState({ workflow: workflowAtPath(s().workflow, []), report: s().runReport, path: [], marks: runMarksNow() }, id);
    expect(state('vb').stage).toBe('gut');
    expect(s().blockTextWrite('vb', 'Baustelle: Zufahrt nur werktags (fiktiv).').ok).toBe(true);
    await s().generateLv();
    expect(state('vb').stage).toBe('gut');
    expect(blockTextsMoved(s()).size).toBe(0);
    // The source moves under her text: a run keeps her text, and the node says so.
    useStore.setState({ notes: [note('n1', 'Baustelle', 'Zufahrt über das Tor (fiktiv).')] });
    expect(blockTextsMoved(s()).has(blockTextNow(s(), 'vb')?.rid as string)).toBe(true);
    await s().generateLv();
    const moved = state('vb');
    expect(moved.stage).toBe('warnung');
    expect(moved.warnings.map((w) => w.kind)).toContain('quelleGeaendert');
    // The other block, with nothing by hand, stays as it was.
    expect(state('pb').warnings.map((w) => w.kind)).not.toContain('quelleGeaendert');
    // She keeps her text: the move is seen, the node is fertig again.
    expect(s().blockTextKeep('vb').ok).toBe(true);
    expect(state('vb').stage).toBe('gut');
  });
});

describe('the outline of a block’s text, the text as a file and as a Vorlage (NF5c)', () => {
  const outline = ['Baustelle', '{{ol}}Zufahrt', '{{ol:2}}nur werktags (fiktiv)', '{{ol}}Lager'].join('\n');

  it('the depth is kept in the block’s config and goes into what a run hands on; a block without it reads depth 1', async () => {
    expect(s().blockTextWrite('vb', outline).ok).toBe(true);
    expect(blockTextNow(s(), 'vb')?.outlineDepth).toBe(1);
    await s().generateLv();
    expect(sent('vb')).toEqual(['Baustelle\n1. Zufahrt\n  1. nur werktags (fiktiv)\n2. Lager']);
    const r = s().blockTextDepth('vb', 2);
    expect(r).toEqual({ ok: true, text: 'Vorbemerkungen: Gliederung mit 2 Ebenen je Nummer.' });
    expect(s().workflow.blocks.find((b) => b.id === 'vb')?.config.outlineDepth).toBe(2);
    expect(blockTextNow(s(), 'vb')?.outlineDepth).toBe(2);
    // The text itself is not changed: only its numbers.
    expect(blockTextNow(s(), 'vb')?.state.text).toBe(outline);
    await s().generateLv();
    expect(sent('vb')).toEqual(['Baustelle\n1. Zufahrt\n  1.1. nur werktags (fiktiv)\n2. Lager']);
    expect(s().blockTextDepth('vb', 2).ok).toBe(false);
    expect(s().blockTextDepth('vb', 4)).toEqual({ ok: false, reason: 'Die Gliederung hat eine bis drei Ebenen.' });
    expect(s().blockTextDepth('nicht-da', 2).ok).toBe(false);
    // An older block whose config has nonsense reads the default.
    useStore.setState({ workflow: { ...s().workflow, blocks: s().workflow.blocks.map((b) => (b.id === 'vb' ? { ...b, config: { outlineDepth: 'drei' } } : b)) } });
    expect(blockTextNow(s(), 'vb')?.outlineDepth).toBe(1);
  });

  it('„als Datei ausgeben“: into the Ablage with a folder, else a download, named by the pattern; empty is refused', async () => {
    const downloaded: string[] = [];
    const noFolder = { intoFolder: async () => null, download: (name: string) => void downloaded.push(name) };
    const r = await textFileOut({ text: outline, name: 'Vorbemerkungen', format: 'md', outlineDepth: 2 }, noFolder);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.fileName).toMatch(/Vorbemerkungen.*Text\.md$/);
    expect(downloaded).toEqual([r.fileName]);
    expect(r.text).toBe(`Vorbemerkungen als Datei ausgegeben: ${r.fileName}`);
    const placed = await textFileOut({ text: outline, name: 'Vorbemerkungen', format: 'docx' }, { intoFolder: async () => ({ path: 'Maler/1_Ausschreibung/LV/x.docx' }), download: () => undefined });
    expect(placed.ok && placed.text).toBe('Vorbemerkungen als Datei in der Ablage: Maler/1_Ausschreibung/LV/x.docx');
    expect((await textFileOut({ text: ' ', name: 'Vorbemerkungen', format: 'txt' }, noFolder)).ok).toBe(false);
  });

  it('„als Vorlage sichern“: the text as a Textbaustein of the own library, fields kept', () => {
    useStore.setState({ library: { format: 'lvstudio-bibliothek/1', eintraege: [] } });
    const text = `${outline}\nfür {{Feld:projektname}}`;
    const r = s().textTemplateSave(text, 'Vorbemerkungen Maler (fiktiv)');
    expect(r.ok && r.text).toBe('Vorlage „Vorbemerkungen Maler (fiktiv)“ in der Bibliothek');
    expect(s().library.eintraege.map((e) => [e.art, e.titel, e.inhalt.art === 'textbaustein' ? e.inhalt.text : ''])).toEqual([['textbaustein', 'Vorbemerkungen Maler (fiktiv)', text]]);
    expect(s().textTemplateSave(text, ' ').ok).toBe(false);
  });
});
