// @vitest-environment jsdom
/**
 * The text editor with fields (NE12.3), fictional values: a stored text drawn as blocks and read back the same;
 * bold, lists, Tab in a list, Enter on an empty list item; a field set over the marked words as a chip that
 * shows the project's value now, a missing one in words and dashed; a reference with its OZ; undo within the
 * text.
 */
import {
  type Position,
  serializeText,
  type TextFields,
  textFieldToken,
  textRefToken,
} from '@lv-studio/lv-model';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { DesignFrame } from './design.js';
import { BARE } from './test-design.js';
import { TextEditor } from './text-editor.js';
import { readBlocks } from './text-editor-dom.js';

afterEach(cleanup);

const choices = [
  { key: 'bauvorhaben', label: 'Bauvorhaben', group: 'Bauvorhaben' },
  { key: 'auftraggeber', label: 'Auftraggeber', group: 'Auftraggeber' },
];
const fields: TextFields = {
  bauvorhaben: { label: 'Bauvorhaben', value: 'Kita Lerchenbühl (fiktiv)' },
  auftraggeber: { label: 'Auftraggeber', value: '' },
};

function pos(key: string, oz: string): Position {
  return {
    key,
    oz,
    title: '1.01',
    unit: 'm²',
    source: { shortText: 'Linoleum (fiktiv)', longText: '', quantity: 10 },
    unitPrice: null,
    contributions: [],
    skipped: [],
    formula: '',
    overrides: {},
    unlocked: {},
    conflicts: {},
    changes: {},
    flags: {},
  };
}

function draw(value: string, more: { positions?: Position[]; fields?: TextFields } = {}) {
  const seen: string[] = [];
  const view = render(
    <DesignFrame value={BARE}>
      <TextEditor
        value={value}
        fields={more.fields ?? fields}
        choices={choices}
        positions={more.positions}
        label="Text"
        onChange={(t) => seen.push(t)}
      />
    </DesignFrame>,
  );
  const page = view.container.querySelector('[data-rt-editor]') as HTMLElement;
  return { view, page, seen, text: () => serializeText(readBlocks(page)) };
}

/** Put the caret into (or mark the whole of) the n-th block. */
function caretIn(page: HTMLElement, n: number, mark = false) {
  const block = page.children[n] as HTMLElement;
  const range = document.createRange();
  range.selectNodeContents(block);
  if (!mark) range.collapse(false);
  const sel = window.getSelection() as Selection;
  sel.removeAllRanges();
  sel.addRange(range);
}

describe('the text editor (NE12.3)', () => {
  it('draws a stored text as blocks and reads it back the same; a plain text stays plain', () => {
    const stored = [
      `Für {{b}}${textFieldToken('bauvorhaben')}{{/b}}:`,
      '{{ul}}Zufahrt',
      '{{ul:2}}nur werktags',
      '{{ol}}eins',
      '{{ol}}zwei',
      '',
      'Ende',
    ].join('\n');
    const { page, text } = draw(stored);
    expect(text()).toBe(stored);
    expect([...page.children].map((b) => b.getAttribute('data-rt-lead'))).toEqual([
      null,
      '•',
      '•',
      '1.',
      '2.',
      null,
      null,
    ]);
    expect(page.querySelector('b [data-pf-chip="field"]')?.textContent).toBe(
      'Kita Lerchenbühl (fiktiv)',
    );
    cleanup();
    expect(draw('Erste Zeile\nZweite Zeile').text()).toBe('Erste Zeile\nZweite Zeile');
  });

  it('a field without value is said missing in words and drawn dashed, never empty; the line under the page names it', () => {
    const { view, page } = draw(`AG: ${textFieldToken('auftraggeber')}`);
    const chip = page.querySelector('[data-pf-chip="field"]') as HTMLElement;
    expect(chip.textContent).toBe('Auftraggeber fehlt');
    expect(chip.hasAttribute('data-pf-missing')).toBe(true);
    expect(view.container.querySelector('[data-rt-missing]')?.textContent).toBe(
      'Ohne Wert im Projekt: Auftraggeber.',
    );
  });

  it('a field stays current: a new value in the project shows in the chip at once', () => {
    const stored = `Ort: ${textFieldToken('auftraggeber')}`;
    const { view, page } = draw(stored);
    view.rerender(
      <DesignFrame value={BARE}>
        <TextEditor
          value={stored}
          fields={{
            ...fields,
            auftraggeber: { label: 'Auftraggeber', value: 'Gemeinde (fiktiv)' },
          }}
          choices={choices}
          label="Text"
          onChange={() => {}}
        />
      </DesignFrame>,
    );
    const chip = page.querySelector('[data-pf-chip="field"]') as HTMLElement;
    expect(chip.textContent).toBe('Gemeinde (fiktiv)');
    expect(chip.hasAttribute('data-pf-missing')).toBe(false);
  });

  it('„Feld einsetzen“: the marked words become the chosen field', () => {
    const { view, page, text, seen } = draw('Bauvorhaben: XY');
    const block = page.children[0] as HTMLElement;
    const node = block.firstChild as Text;
    const range = document.createRange();
    range.setStart(node, 13);
    range.setEnd(node, 15);
    const sel = window.getSelection() as Selection;
    sel.removeAllRanges();
    sel.addRange(range);
    fireEvent.mouseDown(view.getByRole('button', { name: 'Feld einsetzen' }));
    fireEvent.click(view.getByRole('button', { name: 'Feld einsetzen' }));
    fireEvent.click(
      view.container.querySelector(
        '[data-rt-panel="fields"] [data-pf-chip="field"]',
      ) as HTMLElement,
    );
    expect(text()).toBe(`Bauvorhaben: ${textFieldToken('bauvorhaben')}`);
    expect(seen.at(-1)).toBe(text());
    expect(view.container.querySelector('[data-rt-panel]')).toBeNull();
  });

  it('a reference shows the OZ its position has now; „Bezug einsetzen“ offers the positions', () => {
    const stored = `Wie Pos. ${textRefToken('t')}, jedoch Eiche.`;
    const { view, page } = draw(stored, { positions: [pos('t', '1.01.0010')] });
    expect(page.querySelector('[data-pf-chip="ref"]')?.textContent).toBe('Pos. 1.01.0010');
    fireEvent.click(view.getByRole('button', { name: 'Bezug einsetzen' }));
    expect(
      view.container.querySelector('[data-rt-panel="refs"] [data-pf-chip="ref"]')?.textContent,
    ).toContain('1.01.0010');
    cleanup();
    expect(
      draw(stored, { positions: [] }).page.querySelector('[data-pf-chip="ref"]')?.textContent,
    ).toBe('Bezugsposition nicht mehr im LV');
  });

  it('lists by the buttons, Tab moves an item in and out, Enter on an empty item ends the list', () => {
    const { view, page, text } = draw('eins\nzwei');
    caretIn(page, 1);
    fireEvent.click(view.getByRole('button', { name: '1. Liste' }));
    expect(text()).toBe('eins\n{{ol}}zwei');
    fireEvent.keyDown(page, { key: 'Tab' });
    expect(text()).toBe('eins\n{{ol:2}}zwei');
    fireEvent.keyDown(page, { key: 'Tab', shiftKey: true });
    fireEvent.keyDown(page, { key: 'Tab', shiftKey: true });
    expect(text()).toBe('eins\nzwei');
    // Tab outside a list leaves the editor: nothing is held back.
    const tab = fireEvent.keyDown(page, { key: 'Tab' });
    expect(tab).toBe(true);
    caretIn(page, 0);
    fireEvent.click(view.getByRole('button', { name: '• Liste' }));
    expect(text()).toBe('{{ul}}eins\nzwei');
    (page.children[0] as HTMLElement).replaceChildren(document.createElement('br'));
    caretIn(page, 0);
    fireEvent.keyDown(page, { key: 'Enter' });
    expect(text()).toBe('\nzwei');
  });

  it('bold as the browser writes it is read back as bold', () => {
    const { page, text } = draw('fett und normal');
    const block = page.children[0] as HTMLElement;
    const b = document.createElement('strong');
    b.textContent = 'fett';
    block.replaceChildren(b, ' und normal');
    fireEvent.input(page);
    expect(text()).toBe('{{b}}fett{{/b}} und normal');
  });

  it('Strg+Z and Strg+Y undo and redo within the text', () => {
    const { view, page, text, seen } = draw('eins');
    caretIn(page, 0);
    fireEvent.click(view.getByRole('button', { name: '• Liste' }));
    expect(text()).toBe('{{ul}}eins');
    act(() => {
      fireEvent.keyDown(page, { key: 'z', ctrlKey: true });
    });
    expect(text()).toBe('eins');
    expect(seen.at(-1)).toBe('eins');
    fireEvent.keyDown(page, { key: 'y', ctrlKey: true });
    expect(text()).toBe('{{ul}}eins');
  });

  it('one bar: undo and redo are signs with their names, the host’s functions at its end (NF5c)', () => {
    const view = render(
      <DesignFrame value={BARE}>
        <TextEditor
          value="eins"
          fields={fields}
          choices={choices}
          label="Text"
          onChange={() => {}}
          actions={<button type="button">Quelle</button>}
          onExport={() => {}}
          onSaveTemplate={() => {}}
        />
      </DesignFrame>,
    );
    const bar = view.container.querySelector('[data-rt-tools]') as HTMLElement;
    const undo = view.getByRole('button', { name: 'Rückgängig' });
    expect(undo.querySelector('svg[data-rt-sign]')).toBeTruthy();
    expect(undo.textContent).toBe('');
    expect(undo.getAttribute('title')).toContain('Strg+Z');
    expect(view.getByRole('button', { name: 'Wiederholen' }).textContent).toBe('');
    expect(
      [...bar.querySelectorAll(':scope > button')].map((b) => b.getAttribute('data-rt-tool')),
    ).toEqual(['undo', 'redo', 'bold', 'ul', 'ol', 'field', 'file', 'template']);
    expect(bar.lastElementChild?.matches('[data-rt-actions]')).toBe(true);
    // Without a host for them, no depth, no file, no Vorlage.
    cleanup();
    const plain = draw('eins').view.container;
    expect(
      plain.querySelector('[data-rt-depth], [data-rt-tool="file"], [data-rt-tool="template"]'),
    ).toBeNull();
  });

  it('the outline numbers at its depth and renumbers itself when an item is inserted or moved (NF5c)', () => {
    const depths: number[] = [];
    const stored = ['{{ol}}Allgemeines', '{{ol:2}}Baustelle', '{{ol}}Ausführung'].join('\n');
    const shown = (depth: number) => (
      <DesignFrame value={BARE}>
        <TextEditor
          value={stored}
          fields={fields}
          choices={choices}
          label="Text"
          onChange={() => {}}
          outlineDepth={depth}
          onOutlineDepth={(d) => depths.push(d)}
        />
      </DesignFrame>
    );
    const view = render(shown(2));
    const page = view.container.querySelector('[data-rt-editor]') as HTMLElement;
    const leads = () => [...page.children].map((b) => b.getAttribute('data-rt-lead'));
    expect(leads()).toEqual(['1.', '1.1.', '2.']);
    // A new item after „Baustelle“, as the browser writes it after Enter (a copy of the block, its lead too).
    const copy = (page.children[1] as HTMLElement).cloneNode(false) as HTMLElement;
    copy.textContent = 'Zufahrt';
    page.children[1]?.after(copy);
    fireEvent.input(page);
    expect(leads()).toEqual(['1.', '1.1.', '1.2.', '2.']);
    // „Baustelle“ one level out: everything after it counts anew.
    caretIn(page, 1);
    fireEvent.keyDown(page, { key: 'Tab', shiftKey: true });
    expect(leads()).toEqual(['1.', '2.', '2.1.', '3.']);
    // The depth is the host's: chosen in the bar, shown when it comes back.
    fireEvent.click(view.container.querySelector('[data-rt-depth-choice="3"]') as HTMLElement);
    expect(depths).toEqual([3]);
    view.rerender(shown(1));
    expect(leads()).toEqual(['1.', '2.', '1.', '3.']);
  });
});
