// @vitest-environment jsdom
import type { Position } from '@lv-studio/lv-model';
import type { ResultFile } from '@lv-studio/app-state';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DesignFrame } from '../controls/design.js';
import { closeFilePreview, columnLetters, FilePreviewWindows, openFilePreview } from './file-preview.js';
import { BARE } from '../controls/test-design.js';
import { TEXTS } from '../texts.js';

const drawn: number[] = [];
vi.mock('../pdf-display.js', () => ({
  openPdf: async (_bytes: Uint8Array, owner?: Document) => ({ numPages: 2, owner, getPage: async (n: number) => ({ n }) }),
  drawPage: async (page: { n: number }) => {
    drawn.push(page.n);
    return { width: 595, height: 842 };
  },
}));
const handed: string[] = [];
vi.mock('../controls/download.js', () => ({ download: (name: string) => handed.push(name) }));

const t = TEXTS.results;
const enc = new TextEncoder();
const file = (name: string, kind: string, data?: ResultFile['data'], note?: string): ResultFile => ({
  block: 'b',
  port: 'list',
  name,
  kind,
  mime: 'x',
  bytes: kind === 'pdf' ? enc.encode('%PDF-1.4') : enc.encode('x'),
  ...(data ? { data } : {}),
  ...(note ? { note } : {}),
});

const draw = () => render(<DesignFrame value={BARE}><FilePreviewWindows /></DesignFrame>);
const settle = () => act(async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); });

afterEach(() => {
  for (const n of ['r.xlsx', 't.txt', 'lv.x83', 'p.pdf', 'm.dwg']) closeFilePreview(n);
  cleanup();
});

describe('FilePreviewWindows', () => {
  it('a table in its own window, at most 500 rows and the rest named; ⤓ and the note', async () => {
    const rows = Array.from({ length: 503 }, (_, i) => [`R${i + 1}`]);
    draw();
    act(() => openFilePreview(file('r.xlsx', 'xlsx', { kind: 'table', header: ['Raum'], rows }, 'Ein Hinweis')));
    await settle();
    expect(document.querySelector('[data-window="preview:r.xlsx"]')).toBeTruthy();
    expect(screen.getByRole('dialog', { name: t.previewTitle('r.xlsx') })).toBeTruthy();
    expect(screen.getByText('R500')).toBeTruthy();
    expect(screen.queryByText('R501')).toBeNull();
    expect(screen.getByText(t.moreRows(3))).toBeTruthy();
    expect(document.querySelector('[data-preview-note]')?.textContent).toBe('Ein Hinweis');
    fireEvent.click(document.querySelector('[data-preview-download]') as HTMLElement);
    expect(handed).toContain('r.xlsx');
  });

  it('a table and a text have the search: it keeps the rows or lines that hold what is typed and counts them; Escape shows all', async () => {
    draw();
    act(() => openFilePreview(file('r.xlsx', 'xlsx', { kind: 'table', header: ['Raum'], rows: [['Büro 1'], ['Flur'], ['büro 2']] })));
    await settle();
    const field = () => document.querySelector('[data-window="preview:r.xlsx"] [data-preview-search] input') as HTMLInputElement;
    expect(field().getAttribute('aria-label')).toBe(t.search);
    act(() => void fireEvent.change(field(), { target: { value: 'büro' } }));
    expect(screen.queryByText('Flur')).toBeNull();
    expect(screen.getByText('büro 2')).toBeTruthy();
    expect(document.querySelector('[data-preview-search] [data-kit-search-count]')?.textContent).toBe(t.searchHits(2));
    act(() => void fireEvent.keyDown(field(), { key: 'Escape' }));
    expect(screen.getByText('Flur')).toBeTruthy();
    closeFilePreview('r.xlsx');
    act(() => openFilePreview(file('t.txt', 'txt', { kind: 'text', text: 'Vorbemerkung' })));
    await settle();
    expect(document.querySelector('[data-window="preview:t.txt"] [data-preview-search] input')).not.toBeNull();
  });

  it('text and an LV read-only; several windows at once, ✕ closes one', async () => {
    const position = { oz: '01.001', title: '01', unit: 'm²', unitPrice: null, flags: { isRemoved: false }, source: { shortText: 'Linoleum', longText: '', quantity: 12.5 }, overrides: {} } as unknown as Position;
    draw();
    act(() => {
      openFilePreview(file('t.txt', 'txt', { kind: 'text', text: 'Vorbemerkung' }));
      openFilePreview(file('lv.x83', 'x83', { kind: 'lv', name: 'Bodenbelag', titles: [{ key: '01', name: 'Böden' }], positions: [position] }));
    });
    await settle();
    expect(screen.getByText('Vorbemerkung')).toBeTruthy();
    expect(screen.getByText('Böden')).toBeTruthy();
    expect(screen.getByText('Linoleum')).toBeTruthy();
    expect(screen.getByText(t.noPrice)).toBeTruthy();
    expect(document.querySelectorAll('[data-window^="preview:"]')).toHaveLength(2);
    fireEvent.click(document.querySelector('[data-window="preview:t.txt"] [data-window-close]') as HTMLElement);
    expect(document.querySelectorAll('[data-window^="preview:"]')).toHaveLength(1);
    // Read only: no field to edit (an LV has no search yet either).
    expect(document.querySelector('input, textarea, [contenteditable]')).toBeNull();
  });

  it('an LV as the grid writes it: title OZ in full, quantities and prices with two decimals', async () => {
    const at = (oz: string, quantity: number, unitPrice: number) =>
      ({ oz, title: '01', unit: 'm²', unitPrice, flags: { isRemoved: false }, source: { shortText: `Pos ${oz}`, longText: '', quantity }, overrides: {} }) as unknown as Position;
    draw();
    act(() => openFilePreview(file('lv2.x82', 'x82', { kind: 'lv', name: 'Bodenbelag', titles: [{ key: '01', name: 'Vorbereitende Arbeiten' }], positions: [at('1.01.0020', 1125.5, 2.9), at('1.01.0030', 468, 8.4)] })));
    await settle();
    const cells = [...document.querySelectorAll('[data-preview-lv] td')].map((c) => c.textContent);
    expect(cells).toContain('1.01');
    expect(cells).not.toContain('01');
    expect(cells).toContain('1.125,50');
    expect(cells).toContain('468,00');
    expect(cells).toContain('2,90');
    expect(cells).toContain('3.263,95');
  });

  it('a PDF page by page, pdf.js only when shown, drawn in the canvas document', async () => {
    draw();
    act(() => openFilePreview(file('p.pdf', 'pdf')));
    await settle();
    expect(screen.getByText(t.pageOf(1, 2))).toBeTruthy();
    expect(drawn).toContain(1);
    fireEvent.click(document.querySelector('[data-preview-page-next]') as HTMLElement);
    await settle();
    expect(screen.getByText(t.pageOf(2, 2))).toBeTruthy();
    expect(drawn).toContain(2);
  });

  it('each in the look of its program: a sheet with column letters and row numbers that stay under a search, a text with its line numbers, a foot that says how much it holds', async () => {
    expect([0, 1, 25, 26, 27, 701, 702].map(columnLetters)).toEqual(['A', 'B', 'Z', 'AA', 'AB', 'ZZ', 'AAA']);
    draw();
    act(() => openFilePreview(file('r.xlsx', 'xlsx', { kind: 'table', header: ['Raum', 'Fläche'], rows: [['Büro', '12,50'], ['Flur', '8']] })));
    await settle();
    const sheet = document.querySelector('[data-window="preview:r.xlsx"] [data-preview-sheet]') as HTMLElement;
    expect([...sheet.querySelectorAll('thead th[data-preview-column]')].map((c) => c.textContent)).toEqual(['A', 'B']);
    expect([...sheet.querySelectorAll('tbody th[data-preview-row]')].map((c) => c.textContent)).toEqual(['1', '2', '3']);
    expect(sheet.querySelector('[data-preview-sheet-head]')?.textContent).toContain('Raum');
    expect(sheet.querySelector('td[data-preview-number]')?.textContent).toBe('12,50');
    expect(document.querySelector('[data-window="preview:r.xlsx"] [data-preview-foot]')?.textContent).toBe(`${t.rows(3)} · ${t.readOnly}`);
    const field = document.querySelector('[data-window="preview:r.xlsx"] [data-preview-search] input') as HTMLInputElement;
    act(() => void fireEvent.change(field, { target: { value: 'flur' } }));
    expect([...document.querySelectorAll('[data-preview-sheet] tbody th[data-preview-row]')].map((c) => c.textContent)).toEqual(['1', '3']);
    closeFilePreview('r.xlsx');
    act(() => openFilePreview(file('t.txt', 'txt', { kind: 'text', text: 'eins\nzwei\ndrei' })));
    await settle();
    const text = document.querySelector('[data-window="preview:t.txt"]') as HTMLElement;
    expect([...text.querySelectorAll('[data-preview-line-number]')].map((c) => c.textContent)).toEqual(['1', '2', '3']);
    act(() => void fireEvent.change(text.querySelector('[data-preview-search] input') as HTMLInputElement, { target: { value: 'drei' } }));
    expect([...text.querySelectorAll('[data-preview-line-number]')].map((c) => c.textContent)).toEqual(['3']);
  });

  it('a file without a preview says why and shows its facts: name, kind, size', async () => {
    draw();
    act(() => openFilePreview(file('m.dwg', 'dwg')));
    await settle();
    const info = document.querySelector('[data-window="preview:m.dwg"] [data-preview-info]') as HTMLElement;
    expect(info.textContent).toContain('keine Vorschau');
    expect([...info.querySelectorAll('[data-kit-field-value]')].map((c) => c.textContent)).toEqual(['m.dwg', 'DWG', t.size(1)]);
  });
});
