// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { App } from './App.js';

afterEach(cleanup);

/** The files the standalone Wandler loads from `gemeinsam`, and what they import. */
const TEILE = ['pages/converter-core.tsx', 'controls/design-plain.tsx', 'controls/design-core.tsx', 'controls/download.ts', 'controls/about.tsx', 'controls/error-boundary.tsx'];
const quelle = (datei: string) => readFileSync(join(__dirname, '..', '..', 'gemeinsam', 'src', datei), 'utf8');

describe('eigenständiger Wandler', () => {
  it('lädt keinen Motor: keiner seiner gemeinsamen Teile importiert app-state oder die volle Gestaltung', () => {
    for (const datei of TEILE) {
      const s = quelle(datei);
      expect(s, datei).not.toMatch(/from '@lv-studio\/app-state'/);
      // `import type` from design.js is erased; a value import would pull the engine services in.
      expect(s, datei).not.toMatch(/^import \{[^}]*\} from '(?:\.\/|\.\.\/controls\/)design\.js'/m);
    }
  });

  it('zeigt die Info-Ansicht mit Lizenz und dem Hinweis nach § 7 AGPL (0065)', () => {
    render(<App />);
    const ueber = document.querySelector('[data-ueber]') as HTMLElement;
    expect(within(ueber).getByText('Beruht auf LV-Studio von learnbymaking (learnbymaking.com)')).toBeTruthy();
    expect(within(ueber).getByText(/AGPL-3\.0-or-later/)).toBeTruthy();
    expect(within(ueber).getByText('© 2026 die Mitwirkenden von learnbymaking.com')).toBeTruthy();
  });

  it('zeigt Drehscheibe und einzelne Wandler', () => {
    render(<App />);
    expect(screen.getByRole('table', { name: 'Wandlungen von × nach' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Einzelne Wandler' })).toBeTruthy();
  });

  it('wandelt eine CSV-LV-Tabelle nach GAEB und bietet den Prüfbericht an', async () => {
    const u = userEvent.setup();
    render(<App />);
    const csv = 'OZ;Kurztext;Menge;Einheit\n01.0010;Baustelle einrichten;1;psch\n01.0020;Mauerwerk Innenwand;;m²\n';
    const ablage = document.querySelector('[data-wandler-ablage]') as HTMLElement;
    const datei = new File([csv], 'Fremdes_LV.csv', { type: 'text/csv' });
    ablage.dispatchEvent(Object.assign(new Event('drop', { bubbles: true }), { dataTransfer: { files: [datei] } }));
    await screen.findByText('Fremdes_LV.csv');
    await u.selectOptions(screen.getByLabelText('nach'), 'gaeb');
    await u.click(screen.getByRole('button', { name: 'wandeln' }));
    const erg = await waitFor(() => document.querySelector('[data-wandlererg]') as HTMLElement);
    expect(within(erg).getByRole('button', { name: /\.X8[23] herunterladen$/ })).toBeTruthy();
    expect(within(erg).getByRole('button', { name: 'Prüfbericht Fremdes_LV_Pruefbericht.csv herunterladen' })).toBeTruthy();
  });

  it('zeigt Zahlen in der Vorschau deutsch: 286,4, nicht 286.4', async () => {
    const u = userEvent.setup();
    render(<App />);
    const csv = 'OZ;Kurztext;Menge;Einheit\n01.0010;Bodenbelag Linoleum;286,4;m²\n01.0020;Sockelleiste;12,5;m\n';
    const ablage = document.querySelector('[data-wandler-ablage]') as HTMLElement;
    const datei = new File([csv], 'Lindenhof_Boden.csv', { type: 'text/csv' });
    ablage.dispatchEvent(Object.assign(new Event('drop', { bubbles: true }), { dataTransfer: { files: [datei] } }));
    await screen.findByText('Lindenhof_Boden.csv');
    await u.selectOptions(screen.getByLabelText('nach'), 'gaeb');
    await u.click(screen.getByRole('button', { name: 'wandeln' }));
    const erg = await waitFor(() => document.querySelector('[data-wandlererg]') as HTMLElement);
    expect(within(erg).getByText('286,4')).toBeTruthy();
    expect(within(erg).getByText('12,5')).toBeTruthy();
    expect(erg.textContent).not.toMatch(/286\.4|12\.5/);
  });

  it('schreibt nach GAEB auf Wunsch eine X81 (Leistungsbeschreibung, ohne Preise)', async () => {
    const u = userEvent.setup();
    render(<App />);
    const csv = 'OZ;Kurztext;Menge;Einheit;EP\n01.0010;Baustelle einrichten;1;psch;500\n';
    const ablage = document.querySelector('[data-wandler-ablage]') as HTMLElement;
    const datei = new File([csv], 'Fremdes_LV.csv', { type: 'text/csv' });
    ablage.dispatchEvent(Object.assign(new Event('drop', { bubbles: true }), { dataTransfer: { files: [datei] } }));
    await screen.findByText('Fremdes_LV.csv');
    expect(screen.queryByLabelText('GAEB-Phase')).toBeNull();
    await u.selectOptions(screen.getByLabelText('nach'), 'gaeb');
    await u.selectOptions(screen.getByLabelText('GAEB-Phase'), '81');
    await u.click(screen.getByRole('button', { name: 'wandeln' }));
    const erg = await waitFor(() => document.querySelector('[data-wandlererg]') as HTMLElement);
    expect(within(erg).getByRole('button', { name: /\.X81 herunterladen$/ })).toBeTruthy();
    expect(screen.getAllByText(/X81 trägt keine Preise/).length).toBeGreaterThan(0);
  });
});
