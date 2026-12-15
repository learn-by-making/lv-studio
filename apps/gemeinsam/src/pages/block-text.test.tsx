// @vitest-environment jsdom
/**
 * The page of a Hauptbaustein of texts (NE12.5) on fictional data: the Vorbemerkungen's page is its text in the
 * text editor, from the source until the planner writes; what she writes is kept by report id; a source that
 * moved is said in a word (the sentence in its tooltip) with „Quelle übernehmen“ and „Meinen Text behalten“ in
 * the editor's one bar; „Quelle“ shows the source itself in the place of the text (NF5c). The outline's depth is
 * kept in the block's config and renumbers the text.
 */
import 'fake-indexeddb/auto';
import { useStore } from '@lv-studio/app-state';
import { emptyProject } from '@lv-studio/lv-model';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { DesignFrame } from '../controls/design.js';
import { BARE } from '../controls/test-design.js';
import { SharedPage } from '../pages.js';

afterEach(cleanup);

const note = (text: string) => ({
  id: 'n1',
  topic: '',
  title: 'Baustelle',
  text,
  origin: 'eigene' as const,
  active: true,
  scope: '',
});

function draw() {
  useStore.setState({
    project: { ...emptyProject('Kita (fiktiv)'), info: { bauvorhaben: 'Kita Am Weiher (fiktiv)' } },
    notes: [note('Zufahrt über den Hof (fiktiv).')],
    workflow: {
      id: 'w',
      name: 'w',
      blocks: [
        {
          id: 'wf',
          definition: 'workflow',
          config: {
            workflow: {
              id: 'wf',
              name: 'Texte',
              blocks: [{ id: 'vb', definition: 'vorbemerkungen', config: {} }],
              connections: [],
            },
          },
        },
      ],
      connections: [],
    },
    runReport: null,
  });
  return render(
    <DesignFrame value={BARE}>
      <SharedPage
        id="vorbemerkungen"
        title=""
        table={{} as never}
        toLv={() => undefined}
        block="wf/vb"
      />
    </DesignFrame>,
  );
}

const editor = () => document.querySelector('[data-block-text] [data-rt-editor]') as HTMLElement;
const state = () =>
  document.querySelector('[data-block-text-state]')?.getAttribute('data-block-text-state');

describe('the page of the Vorbemerkungen (NE12.5)', () => {
  it('shows the source in the editor until the planner writes; her text is kept by report id; a moved source is said', () => {
    draw();
    expect(document.querySelector('[data-block-text="vorbemerkungen"]')).toBeTruthy();
    expect(state()).toBe('quelle');
    expect(editor().textContent).toContain('Zufahrt über den Hof (fiktiv).');
    // NF5c: one bar; the state and its choices at its end, no sentence on the page.
    expect(
      document.querySelector('[data-rt-tools] [data-rt-actions] [data-block-text-state]'),
    ).toBeTruthy();
    expect(document.querySelector('[data-block-text-state]')?.getAttribute('title')).toContain(
      'folgt ihr bei jedem Lauf',
    );
    expect(document.querySelector('[data-block-text-source]')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Quelle' }));
    expect(document.querySelector('[data-block-text-source]')).toBeTruthy();
    expect(editor().hidden).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Quelle' }));
    expect(document.querySelector('[data-block-text-source]')).toBeNull();
    expect(editor().hidden).toBe(false);
    // She writes: on leaving the editor it is hers.
    const block = document.createElement('div');
    block.setAttribute('data-rt-block', 'p');
    block.textContent = 'Zufahrt nur werktags (fiktiv).';
    editor().replaceChildren(block);
    fireEvent.input(editor());
    fireEvent.blur(editor());
    expect(useStore.getState().project?.blockTexts).toEqual([
      {
        block: 'wf/vb',
        text: 'Zufahrt nur werktags (fiktiv).',
        source: 'Baustelle\nZufahrt über den Hof (fiktiv).',
      },
    ]);
    expect(state()).toBe('von-hand');
    // The source moves under it: said in a word and a sentence, with the two choices.
    act(() => useStore.setState({ notes: [note('Zufahrt über das Tor (fiktiv).')] }));
    expect(state()).toBe('quelle-geaendert');
    expect(document.querySelector('[data-block-text-state]')?.textContent).toBe('Quelle geändert');
    expect(editor().textContent).toContain('Zufahrt nur werktags (fiktiv).');
    fireEvent.click(screen.getByRole('button', { name: 'Meinen Text behalten' }));
    expect(state()).toBe('von-hand');
    fireEvent.click(screen.getByRole('button', { name: 'Quelle übernehmen' }));
    expect(state()).toBe('quelle');
    expect(useStore.getState().project?.blockTexts).toBeUndefined();
    expect(editor().textContent).toContain('Zufahrt über das Tor (fiktiv).');
  });
});

describe('the outline of the Vorbemerkungen (NF5c)', () => {
  it('„Gliederung“ 1 · 2 · 3 sets the depth in the block’s config; the numbers follow at once', () => {
    draw();
    act(
      () =>
        void useStore
          .getState()
          .blockTextWrite(
            'wf/vb',
            ['{{ol}}Baustelle', '{{ol:2}}Zufahrt (fiktiv)', '{{ol}}Lager'].join('\n'),
          ),
    );
    const leads = () => [...editor().children].map((b) => b.getAttribute('data-rt-lead'));
    expect(leads()).toEqual(['1.', '1.', '2.']);
    fireEvent.click(document.querySelector('[data-rt-depth-choice="2"]') as HTMLElement);
    const inner = useStore.getState().workflow.blocks[0]?.config.workflow as {
      blocks: { config: Record<string, unknown> }[];
    };
    expect(inner.blocks[0]?.config.outlineDepth).toBe(2);
    expect(leads()).toEqual(['1.', '1.1.', '2.']);
    expect(document.querySelector('[data-rt-depth-choice="2"]')?.getAttribute('aria-pressed')).toBe(
      'true',
    );
  });

  it('„als Vorlage sichern“ asks a name and keeps the text in the own library', () => {
    draw();
    useStore.setState({ library: { format: 'lvstudio-bibliothek/1', eintraege: [] } });
    fireEvent.click(screen.getByRole('button', { name: 'als Vorlage sichern' }));
    const name = screen.getByRole('textbox', { name: 'Name der Vorlage' }) as HTMLInputElement;
    expect(name.value).toBe('Vorbemerkungen');
    fireEvent.change(name, { target: { value: 'Vorbemerkungen Kita (fiktiv)' } });
    fireEvent.click(screen.getByRole('button', { name: 'sichern' }));
    expect(useStore.getState().library.eintraege.map((e) => [e.art, e.titel])).toEqual([
      ['textbaustein', 'Vorbemerkungen Kita (fiktiv)'],
    ]);
    expect(document.querySelector('[data-rt-panel]')).toBeNull();
  });

  it('„als Datei ausgeben“ offers Word, Text and Markdown', () => {
    draw();
    fireEvent.click(screen.getByRole('button', { name: 'als Datei ausgeben' }));
    expect(
      [...document.querySelectorAll('[data-rt-panel="file"] [data-rt-file]')].map(
        (b) => b.textContent,
      ),
    ).toEqual(['Word', 'Text', 'Markdown']);
  });
});
