// @vitest-environment jsdom
/**
 * The kit writes attributes and the caller's words, nothing else: no class, no inline colour, no
 * word of its own. These checks pin what each part writes and what it hands back.
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Bar, Button, Field, FieldChoice, FieldGroup, Fields, FieldText, Note, SearchField, Segments, Tabs, Tree, TreeRow, TypeRow, WindowHead } from './kit.js';

afterEach(() => cleanup());

const noClassNoStyle = (root: HTMLElement) => {
  expect(root.querySelector('[class]')).toBeNull();
  expect(root.querySelector('[style]')).toBeNull();
};

describe('the kit', () => {
  it('the window head: the name, then what it shows; the middle only the latter', () => {
    const { container } = render(
      <>
        <WindowHead name="Eigenschaften" subject="Position 1.02.0010" />
        <WindowHead subject="LV-Ansicht" />
      </>,
    );
    const [a, b] = [...container.querySelectorAll('[data-window-title]')];
    expect(a?.querySelector('[data-window-name]')?.textContent).toBe('Eigenschaften');
    expect(a?.querySelector('[data-window-subject]')?.textContent).toBe('Position 1.02.0010');
    expect(b?.querySelector('[data-window-name]')).toBeNull();
    expect(b?.textContent).toBe('LV-Ansicht');
    noClassNoStyle(container);
  });

  it('a button says its kind and size, is pressed or not, and acts only when it may', () => {
    let n = 0;
    const { container } = render(
      <>
        <Button kind="primary" onClick={() => (n += 1)}>
          Umwandeln
        </Button>
        <Button small pressed onClick={() => (n += 10)} label="Legende öffnen">
          Legende
        </Button>
        <Button disabled onClick={() => (n += 100)}>
          Senden
        </Button>
      </>,
    );
    fireEvent.click(screen.getByText('Umwandeln'));
    fireEvent.click(screen.getByRole('button', { name: 'Legende öffnen' }));
    fireEvent.click(screen.getByText('Senden'));
    expect(n).toBe(11);
    expect(screen.getByText('Umwandeln').getAttribute('data-kit-button')).toBe('primary');
    expect(screen.getByText('Legende').getAttribute('data-kit-size')).toBe('small');
    expect(screen.getByText('Legende').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText('Senden').getAttribute('data-kit-button')).toBe('secondary');
    noClassNoStyle(container);
  });

  it('a segmented switch presses the value and hands back the choice', () => {
    let chosen = '';
    const { container } = render(
      <Bar>
        <Segments label="Ordnung" value="ava" options={[['ava', 'nach AVA'], ['ve', 'nach VE']]} onChoose={(v) => (chosen = v)} wide each="data-order" />
      </Bar>,
    );
    const group = screen.getByRole('group', { name: 'Ordnung' });
    expect(group.getAttribute('data-kit-segments')).toBe('wide');
    expect(screen.getByText('nach AVA').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText('nach VE').getAttribute('data-order')).toBe('ve');
    fireEvent.click(screen.getByText('nach VE'));
    expect(chosen).toBe('ve');
    noClassNoStyle(container);
  });

  it('tabs: one selected, a click chooses', () => {
    let chosen = '';
    const { container } = render(<Tabs label="Einstellungen" tabs={[['programm', 'Programm'], ['workflow', 'Workflow']]} value="programm" onChoose={(v) => (chosen = v)} each="data-properties-tab" />);
    expect(screen.getByRole('tab', { name: 'Programm' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('tab', { name: 'Workflow' }).getAttribute('data-properties-tab')).toBe('workflow');
    fireEvent.click(screen.getByRole('tab', { name: 'Workflow' }));
    expect(chosen).toBe('workflow');
    noClassNoStyle(container);
  });

  it('fields: the name, then a value to edit or a value that is set', () => {
    let text = '';
    let choice = '';
    const { container } = render(
      <Fields names="wide" label="Darstellung">
        <FieldGroup>Darstellung</FieldGroup>
        <Field name="Skin" set>
          Standard
        </Field>
        <FieldText name="Name" value="" onChange={(v) => (text = v)} />
        <FieldChoice name="Phase" value="a" options={[['a', 'Ausschreibung'], ['b', 'Vergabe']]} onChoose={(v) => (choice = v)} />
      </Fields>,
    );
    expect(container.querySelector('[data-kit-fields]')?.getAttribute('data-kit-fields')).toBe('wide');
    expect(screen.getByRole('heading', { name: 'Darstellung' }).hasAttribute('data-kit-field-group')).toBe(true);
    const set = screen.getByText('Standard');
    expect(set.getAttribute('data-kit-field-value')).toBe('set');
    expect(set.previousElementSibling?.textContent).toBe('Skin');
    fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'IN' } });
    expect(text).toBe('IN');
    fireEvent.change(screen.getByRole('combobox', { name: 'Phase' }), { target: { value: 'b' } });
    expect(choice).toBe('b');
    expect(screen.getByRole('combobox', { name: 'Phase' }).parentElement?.getAttribute('data-kit-field-value')).toBe('edit');
    noClassNoStyle(container);
  });

  it('a tree row: indented by depth, folded by its sign, opened by its name, current with aria-current', () => {
    let toggled = 0;
    let opened = 0;
    const { container } = render(
      <Tree label="Projekt">
        <TreeRow depth={1} open={false} onToggle={() => (toggled += 1)} toggleLabel="Ausschreibung öffnen" head>
          Ausschreibung
        </TreeRow>
        <TreeRow depth={1} marked onOpen={() => {}} labelData={{ 'data-browser-ve': 've-1' }}>
          VE 352
        </TreeRow>
        <TreeRow depth={2} current family="LV" onOpen={() => (opened += 1)} labelData={{ 'data-browser-workflow': 'wf-1' }} meta="offen">
          LV-Erstellung
        </TreeRow>
      </Tree>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Ausschreibung öffnen' }));
    expect(toggled).toBe(1);
    expect(screen.getByRole('button', { name: 'Ausschreibung öffnen' }).getAttribute('aria-expanded')).toBe('false');
    const open = screen.getByText('LV-Erstellung');
    expect(open.getAttribute('data-browser-workflow')).toBe('wf-1');
    expect(open.getAttribute('aria-current')).toBe('true');
    fireEvent.click(open);
    expect(opened).toBe(1);
    const row = open.closest('[data-kit-tree-row]') as HTMLElement;
    expect(row.getAttribute('data-depth')).toBe('2');
    expect(row.hasAttribute('data-kit-current')).toBe(true);
    expect(row.querySelector('[data-kit-tree-mark]')?.getAttribute('data-fam')).toBe('LV');
    expect(row.querySelector('[data-kit-tree-meta]')?.textContent).toBe('offen');
    // A leaf keeps the fold sign's room; the head row is marked as one.
    expect(row.querySelector('[data-kit-tree-space]')).toBeTruthy();
    expect(screen.getByText('Ausschreibung').closest('[data-kit-tree-row]')?.getAttribute('data-kit-tree-row')).toBe('head');
    // What holds the open one is marked: bold and aria-current, without the ground of the current row.
    const ve = screen.getByText('VE 352');
    expect(ve.getAttribute('aria-current')).toBe('true');
    expect(ve.closest('[data-kit-tree-row]')?.hasAttribute('data-kit-marked')).toBe(true);
    expect(ve.closest('[data-kit-tree-row]')?.hasAttribute('data-kit-current')).toBe(false);
    noClassNoStyle(container);
  });

  it('the type line and a note carry only the words they are given', () => {
    const { container } = render(
      <>
        <TypeRow kind="Position" number="1.02.0010" />
        <Note>Nichts ausgewählt.</Note>
      </>,
    );
    expect(container.querySelector('[data-kit-type-number]')?.textContent).toBe('1.02.0010');
    expect(container.textContent).toBe('Position1.02.0010Nichts ausgewählt.');
    noClassNoStyle(container);
  });

  it('the search is one field with the magnifier; it hands back what is typed, Escape and further keys; the hits after it', () => {
    const typed: string[] = [];
    const keys: string[] = [];
    let cleared = 0;
    const { container, rerender } = render(
      <SearchField label="In der Tabelle suchen" value="" onChange={(v) => typed.push(v)} onEscape={() => cleared++} onKeyDown={(e) => keys.push(e.key)} inputData={{ 'data-search': '' }} />,
    );
    const root = container.querySelector('[data-kit-search]') as HTMLElement;
    expect(root.getAttribute('role')).toBe('search');
    expect(root.querySelector('svg[data-kit-search-sign]')).not.toBeNull();
    const input = root.querySelector('input[data-search]') as HTMLInputElement;
    expect(input.getAttribute('aria-label')).toBe('In der Tabelle suchen');
    expect(input.placeholder).toBe('In der Tabelle suchen');
    expect(root.querySelector('[data-kit-search-count]')).toBeNull();
    fireEvent.change(input, { target: { value: 'Sockel' } });
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(typed).toEqual(['Sockel']);
    expect(keys).toEqual(['ArrowDown']);
    expect(cleared).toBe(1);
    rerender(<SearchField label="In der Tabelle suchen" value="Sockel" onChange={() => undefined} count="2 Treffer" />);
    expect(container.querySelector('[data-kit-search-count]')?.textContent).toBe('2 Treffer');
    expect(container.textContent).toBe('2 Treffer');
    noClassNoStyle(container);
  });

  it('a type line has no plaque: the kind in words, the number, the name (a Kürzel only in the Baukasten)', () => {
    const { container } = render(<TypeRow kind="Projekt" name="Musterhaus" />);
    expect(container.querySelector('[data-kit-plaque]')).toBeNull();
    expect(container.querySelector('[data-kit-type-number]')).toBeNull();
    expect(container.textContent).toBe('ProjektMusterhaus');
  });
});
