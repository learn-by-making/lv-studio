// @vitest-environment jsdom
import { type ListeOnWire, legendsOf, onWire, useStore } from '@lv-studio/app-state';
import { type ColumnChoice, listeFromRows, listeWithLegends } from '@lv-studio/wandler';
import type { RunReport, Workflow } from '@lv-studio/workflow';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DesignFrame } from '../controls/design.js';
import { BARE } from '../controls/test-design.js';
import { TEXTS } from '../texts.js';
import { ListePage } from './liste.js';
import { ListeLegendsOut } from './liste-legend.js';

const t = TEXTS.trackPages.liste;
const before = { workflow: useStore.getState().workflow, runReport: useStore.getState().runReport };
afterEach(() => {
  cleanup();
  useStore.setState(before);
});

/** An invented room list: few floors, many room names, one empty floor cell. */
const ROWS = [
  ['Raum-Nr.', 'Raumname', 'Geschoss', 'Fläche [m²]'],
  ['0.01', 'Foyer', 'EG', '42,5'],
  ['0.02', 'Büro Nord', 'EG', '18'],
  ['0.03', 'Büro Süd', 'EG', '18'],
  ['1.01', 'Besprechung', 'OG', '24'],
  ['1.02', 'Teeküche', 'OG', '9,5'],
  ['1.03', 'Archiv', '', '12'],
];

function workflowWith(config: Record<string, unknown>): Workflow {
  return { id: 'w', name: 'Test', blocks: [{ id: 'lst', definition: 'liste', config }], connections: [] };
}

function runWith(liste: ListeOnWire | null, skipped: RunReport['skipped'] = []): void {
  useStore.setState({
    runReport: {
      ran: liste ? ['lst'] : [],
      skipped,
      outputs: new Map(liste ? [['lst', { list: [liste] }]] : []),
      cyclic: false,
    },
  });
}

/** The Liste as the block reads it, with the planner's choices so far. */
const read = (columns: Record<string, ColumnChoice> = {}) =>
  onWire(listeFromRows(ROWS, { name: 'Raumliste_Kita.xlsx', listType: 'raeume', columns }).liste);

const page = (block?: string) =>
  render(
    <DesignFrame value={BARE}>
      <ListePage {...(block ? { block } : {})} />
    </DesignFrame>,
  );

const row = (key: string) => document.querySelector(`[data-liste-werte="${key}"]`)?.closest('tr') as HTMLElement;

describe('„Liste“ as a shared page (KA2)', () => {
  beforeEach(() => {
    useStore.setState({ workflow: workflowWith({ listType: 'raeume' }) });
  });

  it('shows the Listenart choice, the heading rows and how much was read', () => {
    runWith(read());
    page('lst');
    const kind = screen.getByRole('combobox', { name: t.listType }) as HTMLSelectElement;
    expect(kind.value).toBe('raeume');
    expect([...kind.options].map((o) => o.textContent)).toEqual(['Räume', 'Türen', 'Bauteile', 'Produkte', 'Kosten', 'Termine', 'andere']);
    expect((screen.getByRole('combobox', { name: t.headerRows }) as HTMLSelectElement).value).toBe('1');
    expect(document.querySelector('[data-liste-count]')?.textContent).toBe(t.count(6, 4, 'Raumliste_Kita.xlsx'));
  });

  it('the columns as Spalte, Art, Werte: few values all, many as count and example; the counts in the title', () => {
    runWith(read());
    page('lst');
    const table = document.querySelector('[data-liste-spalten]') as HTMLElement;
    const heads = [...table.querySelectorAll('th')].map((h) => h.textContent);
    expect(heads).toEqual([t.columns.name, t.columns.type, t.columns.values, t.columns.state]);
    // Two floors and one empty cell: every value shown, the counts and the empty cell in the title.
    const floor = document.querySelector('[data-liste-werte="geschoss"]') as HTMLElement;
    expect(floor.textContent?.startsWith('EG, OG')).toBe(true);
    expect(floor.getAttribute('title')).toBe([t.valueCount('EG', 3), t.valueCount('OG', 2), t.emptyCells(1)].join('\n'));
    // Six room names: the count and the first as example.
    const names = document.querySelector('[data-liste-werte="raumname"]') as HTMLElement;
    expect(names.textContent?.startsWith(t.values(6, 'Foyer'))).toBe(true);
    expect(names.getAttribute('title')?.split('\n')).toHaveLength(6);
    // The Art of each column as proposed: the area a number with its unit from the heading.
    const area = row('flaeche');
    expect((area.querySelector(`select[aria-label="${t.columnType('Fläche')}"]`) as HTMLSelectElement).value).toBe('zahl');
    expect((area.querySelector(`input[aria-label="${t.columnUnit('Fläche')}"]`) as HTMLInputElement).value).toBe('m²');
    expect((row('raumname').querySelector(`select[aria-label="${t.columnType('Raumname')}"]`) as HTMLSelectElement).value).toBe('text');
  });

  it('a column the program proposed says „vorgeschlagen“, one the planner set „bestätigt“', () => {
    runWith(read({ geschoss: { type: 'text' } }));
    page('lst');
    const state = (key: string) => row(key).querySelector('[data-liste-stand]') as HTMLElement;
    expect(state('geschoss').getAttribute('data-liste-stand')).toBe('bestaetigt');
    expect(state('geschoss').textContent).toBe(t.confirmed);
    expect(state('raumname').getAttribute('data-liste-stand')).toBe('vorgeschlagen');
    expect(state('raumname').textContent).toBe(t.proposed);
  });

  it('changing a column’s Art writes `columns` into the block config, keeping the other choices', () => {
    useStore.setState({ workflow: workflowWith({ listType: 'raeume', columns: { geschoss: { label: 'Ebene' } } }) });
    runWith(read({ geschoss: { label: 'Ebene' } }));
    page('lst');
    const select = row('raum_nr').querySelector(`select[aria-label="${t.columnType('Raum-Nr.')}"]`) as HTMLSelectElement;
    fireEvent.change(select, { target: { value: 'zahl' } });
    const config = useStore.getState().workflow.blocks.find((b) => b.id === 'lst')?.config;
    expect(config?.columns).toEqual({ geschoss: { label: 'Ebene' }, raum_nr: { type: 'zahl' } });
    expect(config?.listType).toBe('raeume');
    // The Listenart is written the same way.
    fireEvent.change(screen.getByRole('combobox', { name: t.listType }), { target: { value: 'tueren' } });
    expect(useStore.getState().workflow.blocks.find((b) => b.id === 'lst')?.config.listType).toBe('tueren');
  });

  it('says why no Liste was read; before a run it says so; without a block where to open it', () => {
    runWith(null, [{ id: 'lst', label: 'Liste', reason: 'Keine Datei im Baustein geladen (Liste der Art Räume).', upstream: false }]);
    page('lst');
    expect(document.querySelector('[data-liste-refused]')?.textContent).toBe(`${t.refused} Keine Datei im Baustein geladen (Liste der Art Räume).`);
    expect(document.querySelector('[data-liste-spalten]')).toBeNull();
    cleanup();
    runWith(null);
    page('lst');
    // The state in words; what to do is its tooltip (NF8b).
    expect(screen.getByText(t.notRun).getAttribute('title')).toBe(t.notRunTip);
    cleanup();
    page();
    expect(screen.getByText(t.noBlock).getAttribute('title')).toBe(t.noBlockTip);
  });
});

describe('the Legende of a column on the page of „Liste“ (NE13.3)', () => {
  const L = t.legend;
  /** An invented list of stair flights: the covering as abbreviations, one the office has no word for, one empty. */
  const STAIRS = [
    ['Lauf', 'Belag', 'Stufen [St]'],
    ['Lauf 1', 'KAU', '10'],
    ['Lauf 2', 'KAU', '10'],
    ['Lauf 3', 'lin', '12'],
    ['Lauf 4', 'XPS', '8'],
    ['Lauf 5', '', '8'],
  ];
  const legend = [
    { short: 'KAU', word: 'Kautschuk' },
    { short: 'LIN', word: 'Linoleum' },
    { short: 'TEP', word: 'Teppich' },
  ];
  const stairs = (legends: Record<string, typeof legend> = {}) =>
    listeWithLegends(onWire(listeFromRows(STAIRS, { name: 'Treppen.csv', listType: 'andere', headerRow: 0 }).liste), legends);
  const legendRow = (value: string) => document.querySelector(`[data-liste-legende-zeile="${value}"]`)?.closest('tr') as HTMLElement;
  const library = useStore.getState().library;
  afterEach(() => useStore.setState({ library }));

  it('shows each abbreviation as it stands with its count and word, the ones without an entry by a word, the empty cells as missing', () => {
    useStore.setState({ workflow: workflowWith({ listType: 'andere', legenden: { belag: legend } }) });
    runWith(stairs({ belag: legend }));
    page('lst');
    const part = document.querySelector('[data-liste-legende]') as HTMLElement;
    expect(part.getAttribute('data-liste-legende')).toBe('belag');
    // Only text columns can have a legend; the one with a legend is chosen.
    const choice = screen.getByRole('combobox', { name: L.column }) as HTMLSelectElement;
    expect([...choice.options].map((o) => o.textContent)).toEqual(['Lauf', L.columnOption('Belag', 3)]);
    expect(choice.value).toBe('belag');
    expect(legendRow('KAU').textContent).toContain('2');
    expect((legendRow('KAU').querySelector('input') as HTMLInputElement).value).toBe('Kautschuk');
    // „lin“ is „LIN“: case does not count.
    expect((legendRow('lin').querySelector('input') as HTMLInputElement).value).toBe('Linoleum');
    const state = (v: string) => legendRow(v).querySelector('[data-liste-legende-stand]') as HTMLElement;
    expect(state('KAU').getAttribute('data-liste-legende-stand')).toBe('eingetragen');
    expect(state('XPS').getAttribute('data-liste-legende-stand')).toBe('ohne-eintrag');
    expect(state('XPS').textContent).toBe(L.unknown);
    expect(document.querySelector('[data-liste-legende-offen]')?.textContent).toBe(L.unknownLine(L.valueCount('XPS', 1)));
    expect(screen.getByText(L.unused('TEP = Teppich'))).toBeTruthy();
    expect(screen.getByText(L.emptyCells(1))).toBeTruthy();
  });

  it('a word typed for a value goes into the block config by column key; the values of the Liste stay', () => {
    useStore.setState({ workflow: workflowWith({ listType: 'andere', legenden: { belag: legend } }) });
    const read = stairs({ belag: legend });
    runWith(read);
    page('lst');
    const field = screen.getByRole('textbox', { name: L.wordLabel('XPS') });
    fireEvent.change(field, { target: { value: 'Polystyrol' } });
    fireEvent.blur(field);
    const config = useStore.getState().workflow.blocks.find((b) => b.id === 'lst')?.config ?? {};
    expect(legendsOf(config).belag?.at(-1)).toEqual({ short: 'XPS', word: 'Polystyrol' });
    expect(read.zeilen.map((z) => z.belag)).toEqual(['KAU', 'KAU', 'lin', 'XPS', null]);
  });

  it('takes a legend of the library into the column and offers to save one', () => {
    useStore.setState({
      workflow: workflowWith({ listType: 'andere' }),
      // A Legende kept in the library of the own settings, as `saveLegend` writes it.
      library: {
        format: 'lvstudio-bibliothek/3',
        eintraege: [
          {
            id: 'legende:bodenbelaege@1',
            stamm: 'legende:bodenbelaege',
            art: 'legende',
            gewerk: '',
            titel: 'Bodenbeläge',
            tags: [],
            quelle: { datei: 'Legende', datum: '2026-12-10', pruefsumme: '00000000' },
            fassung: 1,
            inhalt: { art: 'legende', listenart: 'andere', spalte: 'Belag', zeilen: [{ kurz: 'KAU', wort: 'Kautschuk' }] },
            produktHinweise: [],
            produktPruefung: 'nurVerdacht',
          },
        ],
      },
    });
    runWith(stairs());
    page('lst');
    // Without a legend the first text column is chosen; every value is without an entry.
    expect((screen.getByRole('combobox', { name: L.column }) as HTMLSelectElement).value).toBe('lauf');
    fireEvent.change(screen.getByRole('combobox', { name: L.column }), { target: { value: 'belag' } });
    expect(document.querySelector('[data-liste-legende-offen]')?.getAttribute('data-liste-legende-offen')).toBe('3');
    const save = document.querySelector('[data-liste-legende-sichern]') as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    const offer = screen.getByRole('combobox', { name: L.libraryLegends }) as HTMLSelectElement;
    expect([...offer.options].map((o) => o.textContent)).toEqual([L.choose, 'Bodenbeläge']);
    fireEvent.change(offer, { target: { value: offer.options[1]?.value } });
    fireEvent.click(document.querySelector('[data-liste-legende-nehmen]') as HTMLElement);
    const config = useStore.getState().workflow.blocks.find((b) => b.id === 'lst')?.config ?? {};
    expect(legendsOf(config)).toEqual({ belag: [{ short: 'KAU', word: 'Kautschuk' }] });
  });

  it('beside what goes out, says the legends of the Liste in words; nothing without one', () => {
    runWith(stairs({ belag: legend }));
    render(
      <DesignFrame value={BARE}>
        <ListeLegendsOut block="lst" />
      </DesignFrame>,
    );
    const out = document.querySelector('[data-liste-legende-aus]') as HTMLElement;
    expect(out.textContent).toContain(L.outLine('Belag', 'KAU = Kautschuk, LIN = Linoleum, TEP = Teppich'));
    // What goes out with them is the tooltip, not a sentence (NF8b).
    expect(out.textContent).not.toContain(L.outNote);
    expect(out.getAttribute('title')).toBe(L.outNote);
    cleanup();
    runWith(stairs());
    render(
      <DesignFrame value={BARE}>
        <ListeLegendsOut block="lst" />
      </DesignFrame>,
    );
    expect(document.querySelector('[data-liste-legende-aus]')).toBeNull();
  });
});
