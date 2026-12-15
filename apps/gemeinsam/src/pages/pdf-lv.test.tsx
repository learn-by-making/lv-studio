// @vitest-environment jsdom
import { type ReadLv, useStore } from '@lv-studio/app-state';
import type { Position } from '@lv-studio/lv-model';
import type { RunReport } from '@lv-studio/workflow';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { DesignFrame } from '../controls/design.js';
import { BARE } from '../controls/test-design.js';
import { TEXTS } from '../texts.js';
import { PdfLvPage } from './pdf-lv.js';

const t = TEXTS.trackPages.pdfLv;
const before = useStore.getState().runReport;
afterEach(() => {
  cleanup();
  useStore.setState({ runReport: before });
});

/** An invented position as `tableToLv` makes it from a printed LV. */
function position(
  oz: string,
  short: string,
  quantity: number | null,
  unit: string,
  price: number | null,
): Position {
  return {
    key: `wandler:LV:${oz}`,
    oz,
    title: oz.split('.')[1] as string,
    unit,
    source: { shortText: short, longText: '', quantity: quantity ?? 0 },
    ...(quantity === null ? { quantityMissing: true } : {}),
    unitPrice: price,
    contributions: [],
    skipped: [],
    formula: '',
    overrides: {},
    unlocked: {},
    conflicts: {},
    changes: {},
    flags: {},
    manual: true,
  } as Position;
}

const READ: ReadLv = {
  kind: 'gaeb-lv',
  datei: 'LV Estrich.pdf',
  titles: [{ key: '01', name: 'Estricharbeiten' }],
  positions: [
    position('1.01.0010', 'Zementestrich CT-C25-F4', 412.5, 'm²', 24.6),
    position('1.01.0020', 'Ausgleichsspachtel', null, '', null),
  ],
  bericht: [],
  meldungen: [
    {
      art: 'info',
      text: 'Kopf-/Fußzeile auf 2 Seiten entfernt: „Atelier Wendrich Architekten Seite 1 von 2“.',
    },
    {
      art: 'verworfen',
      text: 'Zeile 4 (Seite 1): keine OZ erkannt, vor der ersten Position: „Hinweis: Mengen nach Plan“.',
      zeile: 4,
    },
    {
      art: 'unklar',
      text: 'Zeile 15 (Seite 1): OZ 01.0040: GP 350 weicht von Menge × EP = 343.2 ab; beide Werte wie gedruckt übernommen.',
      zeile: 15,
    },
    {
      art: 'info',
      text: 'Kurztext = fette Zeilen unter der OZ (Schriftschnitt aus der PDF gelesen).',
    },
  ],
};

function runWith(outputs: [string, ReadLv][], skipped: RunReport['skipped'] = []): void {
  useStore.setState({
    runReport: {
      ran: outputs.map(([id]) => id),
      skipped,
      outputs: new Map(outputs.map(([id, lv]) => [id, { lv: [lv] }])),
      cyclic: false,
    },
  });
}

const page = (block?: string) =>
  render(
    <DesignFrame value={BARE}>
      <PdfLvPage {...(block ? { block } : {})} />
    </DesignFrame>,
  );

describe('„LV aus PDF lesen“ as a shared page (KA4)', () => {
  it('shows the LV as read; a position without quantity has an empty cell, never 0', () => {
    runWith([['wf-x/lese', READ]]);
    page('wf-x/lese');
    expect(screen.getByText(t.count(2, 1, 'LV Estrich.pdf'))).toBeTruthy();
    const table = document.querySelector('[data-pdf-lv-table]') as HTMLElement;
    expect(table.textContent).toContain('Estricharbeiten');
    expect(table.textContent).toContain('412,50');
    expect(table.textContent).toContain('10.147,50');
    const missing = table.querySelectorAll('[data-pdf-lv-missing]');
    expect(missing).toHaveLength(1);
    expect(missing[0]?.textContent).toBe('');
    expect(missing[0]?.getAttribute('aria-label')).toBe(t.missingQuantity);
    expect(table.textContent).not.toContain('0,00');
  });

  it('shows the reader’s report as the check view: not taken (with its line), to check, how it was read', () => {
    runWith([['wf-x/lese', READ]]);
    page('wf-x/lese');
    const group = (art: string) =>
      document.querySelector(`[data-pdf-lv-report="${art}"]`) as HTMLElement;
    expect(group('verworfen').textContent).toContain(t.groups.verworfen(1));
    expect(group('verworfen').textContent).toContain('Zeile 4 (Seite 1)');
    expect(group('unklar').textContent).toContain('weicht von Menge × EP');
    expect(group('info').textContent).toContain('Kopf-/Fußzeile auf 2 Seiten entfernt');
    expect(group('info').textContent).toContain('Kurztext = fette Zeilen');
  });

  it('says when the block gave no LV, and why; without a block it says where to open it', () => {
    runWith(
      [],
      [
        {
          id: 'wf-x/lese',
          label: 'LV aus PDF lesen',
          reason: '„Scan.pdf“ enthält keinen lesbaren Text.',
          upstream: false,
        },
      ],
    );
    page('wf-x/lese');
    expect(document.querySelector('[data-pdf-lv-refused]')?.textContent).toBe(
      `${t.noLv} „Scan.pdf“ enthält keinen lesbaren Text.`,
    );
    expect(document.querySelector('[data-pdf-lv-table]')).toBeNull();
    cleanup();
    page();
    // The state in words, where to open it in its tooltip (NF8b).
    expect(screen.getByText(t.noBlock).getAttribute('title')).toBe(t.noBlockTip);
  });
});
