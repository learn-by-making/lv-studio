// @vitest-environment jsdom
import type { Position } from '@lv-studio/lv-model';
import type { ResultFile } from '@lv-studio/app-state';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DesignFrame } from './design.js';
import { closeFilePreview, FilePreviewWindows, openFilePreview } from './file-preview.js';
import { BARE } from './test-design.js';
import { TEXTS } from './texts.js';

const drawn: number[] = [];
vi.mock('./pdf-display.js', () => ({
  openPdf: async (_bytes: Uint8Array, owner?: Document) => ({ numPages: 2, owner, getPage: async (n: number) => ({ n }) }),
  drawPage: async (page: { n: number }) => {
    drawn.push(page.n);
    return { width: 595, height: 842 };
  },
}));
const handed: string[] = [];
vi.mock('./download.js', () => ({ download: (name: string) => handed.push(name) }));

const t = TEXTS.results;
const enc = new TextEncoder();
const file = (name: string, kind: string, data?: ResultFile['data'], note?: string): ResultFile => ({
  block: 'b',
  port: 'rooms',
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
  for (const n of ['r.xlsx', 't.txt', 'lv.x83', 'p.pdf']) closeFilePreview(n);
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
});
