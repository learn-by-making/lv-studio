// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readConversionPackage } from '@lv-studio/drehscheibe';
import { App } from './App.js';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker;
  delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker;
});
beforeEach(() => {
  localStorage.clear();
  // a wide screen: the side windows stand beside the middle (below 1100 px they lie over it, one at a time)
  vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(1440);
  // jsdom has no object URLs: a download only needs one to click.
  Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:wandler'), revokeObjectURL: vi.fn() });
});

/** The files the standalone Wandler loads from `gemeinsam`, and what they import. */
// The whole import graph, the frame's included, is walked in apps/frame/src/tool-frame.test.ts.
const TEILE = [
  'pages/converter/index.ts',
  'pages/converter/folder.tsx',
  'pages/converter/overview.tsx',
  'pages/converter/previews.tsx',
  'pages/converter/properties.tsx',
  'pages/converter/recent.tsx',
  'pages/converter/session.ts',
  'pages/converter/workspace.tsx',
  'pages/plan/signs.tsx',
  'dock/sheet-preview.tsx',
  'controls/design-plain.tsx',
  'controls/design-core.tsx',
  'controls/download.ts',
  'controls/about.tsx',
  'controls/error-boundary.tsx',
  'controls/kit.tsx',
  'controls/own-window.ts',
  'dock/dock-frame.tsx',
  'dock/dock.ts',
  'dock/rail.tsx',
  'dock/window-frame.tsx',
];
const quelle = (datei: string) => readFileSync(join(__dirname, '..', '..', 'gemeinsam', 'src', datei), 'utf8');

/** A fictional LV as a CSV table, one quantity missing. */
const LV = 'OZ;Kurztext;Menge;Einheit;EP\n01.0010;Baustelle einrichten;1;psch;500\n01.0020;Mauerwerk Innenwand;;m²;\n02.0010;Bodenbelag Linoleum;286,4;m²;44,5\n';

/** Drop files on the Wandler's middle. */
function drop(...files: File[]) {
  const target = document.querySelector('[data-converter]') as HTMLElement;
  act(() => {
    target.dispatchEvent(Object.assign(new Event('drop', { bubbles: true }), { dataTransfer: { files, types: ['Files'] } }));
  });
}

const csv = (name: string, text = LV) => new File([text], name, { type: 'text/csv' });
const formatButton = (label: string) => document.querySelector(`[data-converter-format="${label}"]`) as HTMLButtonElement;

describe('eigenständiger Wandler', () => {
  it('lädt keinen Motor: keiner seiner gemeinsamen Teile importiert app-state oder die volle Gestaltung', () => {
    for (const datei of TEILE) {
      const s = quelle(datei);
      expect(s, datei).not.toMatch(/from '@lv-studio\/app-state'/);
      // `import type` from design.js is erased; a value import would pull the engine services in.
      expect(s, datei).not.toMatch(/^import \{[^}]*\} from '(?:\.\/|\.\.\/|\.\.\/\.\.\/)(?:controls\/)?design\.js'/m);
    }
  });

  it('steht im Rahmen von LV-Studio: Name in der Kopfleiste, Kopf der Mitte „Wandler“, Ablage und Zuletzt links, Eigenschaften rechts', () => {
    render(<App />);
    expect(document.querySelector('[data-frame-name]')?.textContent).toBe('Wandler');
    expect(document.querySelector('[data-dock-middle-head] [data-window-subject]')?.textContent).toBe('Wandler');
    expect(screen.getByRole('button', { name: 'Ablage' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Zuletzt' })).toBeTruthy();
    expect(document.querySelector('[data-converter-properties]')).toBeTruthy();
    expect(document.querySelector('[data-status-line] [data-status-place="dokument"]')?.textContent).toBe('Keine Datei · keine Quelle gewählt');
    // nothing to undo: no undo or redo in the top bar, only save (the conversion file)
    expect(document.querySelector('[data-frame-action="rueckgaengig"]')).toBeNull();
    expect(document.querySelector('[data-frame-action="wiederholen"]')).toBeNull();
    expect(document.querySelector('[data-frame-action="speichern"]')?.getAttribute('aria-label')).toBe('Speichern');
    // one empty conversion as a tab
    expect([...document.querySelectorAll('[data-tool-tab]')].map((t) => t.textContent)).toEqual(['Neue Umwandlung']);
  });

  it('zeigt unter „Info“ die Info-Ansicht mit Lizenz und dem Hinweis nach § 7 AGPL (0065)', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Info' }));
    const ueber = document.querySelector('[data-ueber]') as HTMLElement;
    expect(within(ueber).getByText('Beruht auf LV-Studio von learnbymaking (learnbymaking.com)')).toBeTruthy();
    expect(within(ueber).getByText(/AGPL-3\.0-or-later/)).toBeTruthy();
    expect(within(ueber).getByText('© 2026 die Mitwirkenden von learnbymaking.com')).toBeTruthy();
  });

  it('liest eine CSV beim Hinzufügen: das LV als Baum, eine fehlende Menge sagt „fehlt“; die Ziele kommen aus CONVERSIONS', async () => {
    render(<App />);
    drop(csv('Fremdes_LV.csv'));
    await waitFor(() => expect(document.querySelector('[data-converter-preview="quelle"]')).not.toBeNull());
    expect(document.querySelector('[data-converter-source] [data-converter-tag]')?.textContent).toBe('CSV');
    const tree = document.querySelector('[data-converter-lv]') as HTMLElement;
    const missing = tree.querySelector('[data-converter-lv-position="01.0020"]') as HTMLElement;
    expect(missing.textContent).toContain('fehlt');
    expect(missing.textContent).not.toMatch(/\b0,00\b/);
    expect(tree.querySelector('[data-converter-lv-position="02.0010"]')?.textContent).toContain('286,40 m²');
    // CSV → CSV is the same format: disabled, its reason only as tooltip, no sentence under the buttons (NF12)
    expect(formatButton('csv').disabled).toBe(true);
    expect(formatButton('csv').getAttribute('aria-label')).toMatch(/Gleiches Format/);
    expect(document.querySelector('[data-converter-why]')?.textContent).not.toMatch(/Gleiches Format/);
    // writing IFC is always in preparation, and the button says that it is only the writing (IFC is read)
    expect(formatButton('ifc').disabled).toBe(true);
    expect(formatButton('ifc').textContent).toBe('IFCschreiben: in Vorbereitung');
    expect(formatButton('ifc').getAttribute('aria-label')).toMatch(/^IFC: Der Wandler schreibt noch kein IFC; lesen kann er IFC\./);
    expect(document.querySelector('[data-converter-report]')?.textContent).toMatch(/✓gelesen3 Positionen und 2 Gliederungspunkte gelesen\./);
  });

  it('schreibt das Ziel beim Wählen: Excel als Blatt mit deutschen Zahlen; Umwandeln gibt die Datei heraus und führt „Zuletzt“', async () => {
    const u = userEvent.setup();
    render(<App />);
    drop(csv('Lindenhof_Boden.csv'));
    await waitFor(() => expect(formatButton('xlsx').disabled).toBe(false));
    await u.click(formatButton('xlsx'));
    await waitFor(() => expect(document.querySelector('[data-converter-preview="ziel"] [data-preview-sheet]')).not.toBeNull());
    const sheet = document.querySelector('[data-converter-preview="ziel"]') as HTMLElement;
    expect(within(sheet).getByText('286,4')).toBeTruthy();
    expect(sheet.textContent).not.toMatch(/286\.4/);
    expect(formatButton('xlsx').getAttribute('aria-pressed')).toBe('true');
    expect([...document.querySelectorAll('[data-tool-tab]')].map((t) => t.textContent)).toEqual(['Lindenhof_Boden.csv → XLSX']);
    expect(document.querySelector('[data-status-line]')?.textContent).toContain('1 Datei · Lindenhof_Boden.csv → Excel');
    expect(document.querySelector('[data-converter-type]')?.textContent).toBe('UmwandlungCSV → XLSX');
    await u.click(screen.getByRole('button', { name: /Lindenhof_Boden\.xlsx schreiben und herunterladen/ }));
    await waitFor(() => expect(URL.createObjectURL).toHaveBeenCalled());
    fireEvent.click(screen.getByRole('button', { name: 'Zuletzt' }));
    await waitFor(() => expect(document.querySelector('[data-converter-recent-item]')?.textContent).toContain('Lindenhof_Boden.xlsx'));
    // that the list lasts for this session is its tip, not a sentence (NF12)
    expect(document.querySelector('[data-converter-recent]')?.textContent).not.toMatch(/nur für diese Sitzung/);
    expect(document.querySelector('[data-converter-recent]')?.getAttribute('title')).toMatch(/nur für diese Sitzung/);
  });

  it('die Statuszeile zählt die Dateien der Liste und nennt die gezeigte Umwandlung; eine Meldung gehört zu ihr und geht mit ihr', async () => {
    const u = userEvent.setup();
    render(<App />);
    const status = () => document.querySelector('[data-status-line]') as HTMLElement;
    // a table that is no LV
    drop(csv('Raumliste.csv', 'Raum;Fläche\nBüro 1.01;24,5\nFlur;12\n'), csv('Fremdes_LV.csv'));
    await waitFor(() => expect(document.querySelectorAll('[data-converter-source][data-converter-state="read"]')).toHaveLength(2));
    await u.click(screen.getByTitle('Raumliste.csv als Quelle nehmen'));
    expect(status().querySelector('[data-status-place="dokument"]')?.textContent).toBe('2 Dateien · Raumliste.csv → Ziel nicht gewählt · ungespeichert');
    await u.click(document.querySelector('[data-converter-view="einzeln"]') as HTMLElement);
    // GAEB is offered for a table; writing it fails, the report says why and the message names the conversion
    await u.click(document.querySelector('[data-converter-run="tabelle-zu-gaeb"]') as HTMLElement);
    await waitFor(() => expect(status().querySelector('[data-status-said]')?.textContent).toBe('Raumliste.csv → GAEB nicht geschrieben: der Grund steht im Bericht.'));
    expect(document.querySelector('[data-converter-view="umwandeln"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(document.querySelector('[data-converter-report] [data-converter-line="fehler"]')).not.toBeNull();
    // another conversion shown: the message goes, the status names the new one
    await u.click(screen.getByTitle('Fremdes_LV.csv als Quelle nehmen'));
    await waitFor(() => expect(status().querySelector('[data-status-said]')?.textContent).toBe(''));
    expect(status().querySelector('[data-status-place="dokument"]')?.textContent).toMatch(/^2 Dateien · Fremdes_LV\.csv → /);
  });

  it('GAEB: die Phase X81 wird gewählt und geschrieben, der Prüfbericht liegt daneben', async () => {
    const u = userEvent.setup();
    render(<App />);
    drop(csv('Fremdes_LV.csv'));
    await waitFor(() => expect(formatButton('gaeb').disabled).toBe(false));
    await u.click(formatButton('gaeb'));
    await u.selectOptions(await screen.findByLabelText('GAEB-Phase'), '81');
    await waitFor(() => expect(document.querySelector('[data-tool-tab]')?.textContent).toBe('Fremdes_LV.csv → X81'));
    expect(document.querySelector('[data-converter-preview="ziel"] [data-preview-lines]')).not.toBeNull();
    expect(screen.getByRole('button', { name: /Je Position nach OZ/ })).toBeTruthy();
    expect(screen.getAllByText(/X81 trägt keine Preise/).length).toBeGreaterThan(0);
    // „Eigenschaften“ → Ziel: the file written and the phase
    fireEvent.click(document.querySelector('[data-converter-properties-tab="ziel"]') as HTMLElement);
    expect(document.querySelector('[data-converter-field="zieldatei"]')?.textContent).toMatch(/\.X81$/);
    fireEvent.click(document.querySelector('[data-converter-properties-tab="kette"]') as HTMLElement);
    expect(document.querySelector('[data-converter-field="schritt-1"]')?.textContent).toBe('CSV → Tabelle');
    expect(document.querySelector('[data-converter-field="schritt-2"]')?.textContent).toBe('LV-Tabelle → GAEB');
  });

  it('„+“ beginnt eine zweite Umwandlung mit eigener Quelle; die Liste der Dateien teilen beide', async () => {
    const u = userEvent.setup();
    render(<App />);
    drop(csv('Erstes_LV.csv'), csv('Zweites_LV.csv'));
    await waitFor(() => expect(document.querySelectorAll('[data-converter-source]')).toHaveLength(2));
    await u.click(screen.getByRole('button', { name: 'Neue Umwandlung' }));
    expect([...document.querySelectorAll('[data-tool-tab]')].map((t) => t.textContent)).toEqual(['Erstes_LV.csv', 'Neue Umwandlung']);
    await u.click(screen.getByTitle('Zweites_LV.csv als Quelle nehmen'));
    expect([...document.querySelectorAll('[data-tool-tab]')].map((t) => t.textContent)).toEqual(['Erstes_LV.csv', 'Zweites_LV.csv']);
  });

  it('die Übersicht zeigt jedes Paar mit Grund; ein Paar zur gewählten Quelle setzt das Ziel', async () => {
    const u = userEvent.setup();
    render(<App />);
    drop(csv('Fremdes_LV.csv'));
    await waitFor(() => expect(formatButton('pdf').disabled).toBe(false));
    await u.click(document.querySelector('[data-converter-view="uebersicht"]') as HTMLElement);
    const grid = screen.getByRole('table', { name: 'Umwandlungen von × nach' });
    expect(within(grid).getByRole('button', { name: /^IFC → GAEB \(X8x\): nicht möglich – Räume und Bauteile sind kein LV/ })).toBeTruthy();
    await u.click(within(grid).getByRole('button', { name: /^CSV → Text: möglich/ }));
    await waitFor(() => expect(formatButton('txt').getAttribute('aria-pressed')).toBe('true'));
  });

  it('„Einzelne Wandler“: jeder angebotene Knopf tut etwas; die leere LV-Vorlage bleibt erreichbar', async () => {
    const u = userEvent.setup();
    render(<App />);
    await u.click(document.querySelector('[data-converter-view="einzeln"]') as HTMLElement);
    await u.click(screen.getByRole('button', { name: /leere LV-Tabelle mit Kennzeile/ }));
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
    await u.click(document.querySelector('[data-converter-view="umwandeln"]') as HTMLElement);
    drop(csv('Fremdes_LV.csv'));
    await waitFor(() => expect(formatButton('pdf').disabled).toBe(false));
    await u.click(document.querySelector('[data-converter-view="einzeln"]') as HTMLElement);
    const ids = [...document.querySelectorAll('[data-converter-run]')].map((b) => b.getAttribute('data-converter-run') as string);
    // a CSV source: its reader, every writer CONVERSIONS lets it go to, the hub and the template
    expect(ids.sort()).toEqual(['csv-zu-tabelle', 'konvertiere', 'lv-vorlage', 'tabelle-zu-gaeb', 'tabelle-zu-pdf', 'tabelle-zu-projekt', 'tabelle-zu-text', 'tabelle-zu-xlsx'].sort());
    for (const id of ids) {
      const before = (URL.createObjectURL as unknown as { mock: { calls: unknown[] } }).mock.calls.length;
      await u.click(document.querySelector(`[data-converter-run="${id}"]`) as HTMLElement);
      if (id === 'csv-zu-tabelle' || id === 'konvertiere') {
        // a reader and the hub show „Quelle → Ziel“
        expect(document.querySelector('[data-converter-view="umwandeln"]')?.getAttribute('aria-pressed')).toBe('true');
        await u.click(document.querySelector('[data-converter-view="einzeln"]') as HTMLElement);
      } else {
        // a writer (and the template) hands out a file
        await waitFor(() => expect((URL.createObjectURL as unknown as { mock: { calls: unknown[] } }).mock.calls.length).toBeGreaterThan(before));
      }
    }
    // a reader of another format says what it needs instead of a button
    expect(document.querySelector('[data-converter-entry="excel-zu-tabelle"] [data-converter-entry-why]')?.textContent).toBe('braucht eine Excel-Datei als Quelle');
  });

  it('auf der Fläche stehen keine langen Sätze: ein Zustand ist ein Wort, die Erklärung ein Tipp (NF12)', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Ablage' }));
    fireEvent.click(screen.getByRole('button', { name: 'Zuletzt' }));
    const notes = [...document.querySelectorAll('[data-kit-note]')];
    expect(notes.length).toBeGreaterThan(3);
    for (const n of notes) expect((n.textContent ?? '').length, n.textContent ?? '').toBeLessThanOrEqual(30);
    expect(document.querySelector('[data-converter-drop]')?.textContent).toBe('Keine Datei');
    expect(document.querySelector('[data-converter-drop]')?.getAttribute('title')).toMatch(/hierher ziehen/);
    expect(document.querySelector('[data-converter-empty="quelle"]')?.textContent).toBe('Keine Quelle');
    // a target that cannot be chosen is grey; no sentence under the buttons says why
    expect(formatButton('xlsx').disabled).toBe(true);
    expect(document.querySelector('[data-converter-why]')?.textContent).toBe('');
  });

  it('das Logo von learnbymaking steht links unten, wie in LV-Studio (NF12)', () => {
    render(<App />);
    expect(document.querySelector('[data-rail="left"] [data-rail-foot] [data-frame-logo]')).not.toBeNull();
  });

  it('☰ und das Fenster „Ablage“ sagen dieselben Wörter; ohne Ordnerdialog kommt der Hinweis erst beim Verknüpfen, als eigene Meldung (NF12)', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Menü' }));
    const items = [...document.querySelectorAll('[data-frame-menu-item]')].map((b) => b.textContent);
    expect(items).toContain('Datei wählen …');
    expect(items).toContain('Ablage verknüpfen …');
    // the column „Quelle“ says the same as ☰
    expect(document.querySelector('[data-converter-choose]')?.textContent).toBe('Datei wählen …');
    fireEvent.click(document.querySelector('[data-frame-menu-item="ablage"]') as HTMLElement);
    return waitFor(() => {
      expect(document.querySelector('[data-frame-messages]')?.textContent).toMatch(/Dieser Browser kann keinen Ordner verknüpfen/);
      // the window looks the same as in a browser that can: the state in a word and the button
      fireEvent.click(screen.getByRole('button', { name: 'Ablage' }));
      expect(document.querySelector('[data-converter-folder-none]')?.textContent).toBe('Kein Ordner verknüpft');
      expect(document.querySelector('[data-converter-folder-link]')?.textContent).toBe('Ablage verknüpfen …');
    });
  });

  it('eine verknüpfte Ablage zeigt ihren Baum, legt „Quelldateien“ und „Umgewandelt“ nur auf Wunsch an, nimmt eine Datei als Quelle und speichert in „Umgewandelt“ (Ordner nachgebildet: der Dialog des Browsers lässt sich nicht fernsteuern)', async () => {
    const u = userEvent.setup();
    const root = fakeDir('Kita Lerchenbühl', { Pläne: { 'Grundriss.dwg': 'x' }, 'Raumliste.csv': LV });
    (window as { showDirectoryPicker?: unknown }).showDirectoryPicker = async () => root;
    render(<App />);
    await u.click(screen.getByRole('button', { name: 'Menü' }));
    await u.click(document.querySelector('[data-frame-menu-item="ablage"]') as HTMLElement);
    // linking shows the window with the tree; nothing is created on disk
    await waitFor(() => expect(document.querySelector('[data-converter-folder-tree]')).not.toBeNull());
    expect(document.querySelector('[data-status-line]')?.textContent).toContain('Ablage „Kita Lerchenbühl“ verknüpft.');
    expect([...root.entries.keys()].sort()).toEqual(['Pläne', 'Raumliste.csv']);
    const missing = () => [...document.querySelectorAll('[data-converter-folder-missing]')].map((r) => r.textContent);
    expect(missing()).toEqual(['Quelldateienfehlt', 'Umgewandeltfehlt']);
    expect(document.querySelector('[data-converter-folder-dir="Pläne"]')).not.toBeNull();
    expect(document.querySelector('[data-converter-folder-file="Raumliste.csv"]')?.textContent).toContain('Raumliste.csv');
    // „Ordner anlegen“, the deliberate action
    await u.click(document.querySelector('[data-converter-folder-create]') as HTMLElement);
    await waitFor(() => expect(missing()).toEqual([]));
    expect([...root.entries.keys()]).toEqual(expect.arrayContaining(['Quelldateien', 'Umgewandelt']));
    expect(document.querySelector('[data-status-line]')?.textContent).toContain('„Quelldateien“ und „Umgewandelt“ angelegt.');
    // a file put into „Quelldateien“ on disk shows after „neu lesen“ and is taken as the source by a click
    (root.entries.get('Quelldateien') as FakeDir).entries.set('Fremdes_LV.csv', new FakeFile('Fremdes_LV.csv', LV));
    await u.click(document.querySelector('[data-converter-folder-refresh]') as HTMLElement);
    const file = await waitFor(() => {
      const b = document.querySelector('[data-converter-folder-file="Quelldateien/Fremdes_LV.csv"] [data-kit-tree-label]') as HTMLElement | null;
      expect(b).not.toBeNull();
      return b as HTMLElement;
    });
    await u.click(file);
    await waitFor(() => expect(document.querySelector('[data-converter-source] [data-converter-name]')?.textContent).toBe('Fremdes_LV.csv'));
    await waitFor(() => expect(formatButton('xlsx').disabled).toBe(false));
    await u.click(formatButton('xlsx'));
    // saved into „Umgewandelt“, twice: the second under the next free name; the download stays „Umwandeln“
    const save = await waitFor(() => {
      const b = document.querySelector('[data-converter-save]') as HTMLButtonElement;
      expect(b.disabled).toBe(false);
      return b;
    });
    await u.click(save);
    await waitFor(() => expect(document.querySelector('[data-status-line]')?.textContent).toContain('Umgewandelt/Fremdes_LV.xlsx gespeichert.'));
    await u.click(save);
    await waitFor(() => expect(document.querySelector('[data-status-line]')?.textContent).toContain('Umgewandelt/Fremdes_LV (2).xlsx gespeichert.'));
    expect([...(root.entries.get('Umgewandelt') as FakeDir).entries.keys()]).toEqual(['Fremdes_LV.xlsx', 'Fremdes_LV (2).xlsx']);
    expect(URL.createObjectURL).not.toHaveBeenCalled();
    expect(document.querySelector('[data-converter-folder-file="Umgewandelt/Fremdes_LV.xlsx"]')).not.toBeNull();
  });

  it('eine Datei der Ablage, die Quelle wird, kommt nach „Quelldateien“; eine Datei von außerhalb wird dorthin kopiert (NF12b)', async () => {
    const u = userEvent.setup();
    const root = fakeDir('Kita Lerchenbühl', { Altbestand: { 'Raumliste.csv': LV }, Quelldateien: { 'Raumliste.csv': 'alt' } });
    (window as { showDirectoryPicker?: unknown }).showDirectoryPicker = async () => root;
    render(<App />);
    await u.click(screen.getByRole('button', { name: 'Menü' }));
    await u.click(document.querySelector('[data-frame-menu-item="ablage"]') as HTMLElement);
    const row = (path: string) => document.querySelector(`[data-converter-folder-file="${path}"]`);
    // „Altbestand“ is closed at first
    const toggle = await waitFor(() => {
      const b = document.querySelector('[data-converter-folder-dir="Altbestand"] [data-kit-tree-toggle]') as HTMLElement | null;
      expect(b).not.toBeNull();
      return b as HTMLElement;
    });
    await u.click(toggle);
    await waitFor(() => expect(row('Altbestand/Raumliste.csv')).not.toBeNull());
    expect(row('Altbestand/Raumliste.csv')?.getAttribute('title')).toMatch(/nach „Quelldateien“ verschieben/);
    // a click: moved, under the next free name, never replacing the file there; the moved one is the marked source
    await u.click(row('Altbestand/Raumliste.csv')?.querySelector('[data-kit-tree-label]') as HTMLElement);
    await waitFor(() => expect(row('Quelldateien/Raumliste (2).csv')).not.toBeNull());
    expect(row('Altbestand/Raumliste.csv')).toBeNull();
    expect(document.querySelector('[data-status-line]')?.textContent).toContain('Raumliste.csv → Quelldateien/Raumliste (2).csv');
    expect(new TextDecoder().decode(((root.entries.get('Quelldateien') as FakeDir).entries.get('Raumliste.csv') as FakeFile).bytes)).toBe('alt');
    await waitFor(() => expect(document.querySelector('[data-converter-source] [data-converter-name]')?.textContent).toBe('Raumliste (2).csv'));
    await waitFor(() => expect(row('Quelldateien/Raumliste (2).csv')?.hasAttribute('data-kit-current')).toBe(true));
    // a file in „Quelldateien“ stays where it is
    await u.click(row('Quelldateien/Raumliste.csv')?.querySelector('[data-kit-tree-label]') as HTMLElement);
    await waitFor(() => expect(document.querySelectorAll('[data-converter-source]')).toHaveLength(2));
    expect([...(root.entries.get('Quelldateien') as FakeDir).entries.keys()].sort()).toEqual(['Raumliste (2).csv', 'Raumliste.csv']);
    // a dropped file is copied into „Quelldateien“ and listed as that copy
    drop(csv('Türliste.csv', 'Nr;Breite\n1;0,885\n'));
    await waitFor(() => expect(row('Quelldateien/Türliste.csv')).not.toBeNull());
    expect(document.querySelector('[data-status-line]')?.textContent).toContain('Türliste.csv → Quelldateien (Kopie)');
    expect(new TextDecoder().decode(((root.entries.get('Quelldateien') as FakeDir).entries.get('Türliste.csv') as FakeFile).bytes)).toBe('Nr;Breite\n1;0,885\n');
  });

  it('ohne verknüpfte Ablage wird eine gezogene Datei nur in die Liste genommen (NF12b)', async () => {
    render(<App />);
    drop(csv('Türliste.csv', 'Nr;Breite\n1;0,885\n'));
    await waitFor(() => expect(document.querySelector('[data-converter-source] [data-converter-name]')?.textContent).toBe('Türliste.csv'));
    expect(document.querySelector('[data-converter-folder-file]')).toBeNull();
  });
});

/* ---------- a folder in memory with the part of the File System Access API the Ablage uses (fictional files) ---------- */

type Tree = { [name: string]: Tree | string };

class FakeFile {
  readonly kind = 'file' as const;
  bytes: Uint8Array;
  constructor(
    readonly name: string,
    text: string,
  ) {
    this.bytes = new TextEncoder().encode(text);
  }
  async getFile() {
    const bytes = this.bytes;
    return { size: bytes.length, lastModified: 0, arrayBuffer: async () => bytes.slice().buffer };
  }
  async createWritable() {
    let next: Uint8Array = new Uint8Array();
    return {
      write: async (data: Uint8Array | string) => {
        next = typeof data === 'string' ? new TextEncoder().encode(data) : data;
      },
      close: async () => {
        this.bytes = next;
      },
    };
  }
}

class FakeDir {
  readonly kind = 'directory' as const;
  readonly entries = new Map<string, FakeDir | FakeFile>();
  constructor(readonly name: string) {}
  async getDirectoryHandle(name: string, o: { create?: boolean } = {}): Promise<FakeDir> {
    const e = this.entries.get(name);
    if (e instanceof FakeDir) return e;
    if (e || !o.create) throw Object.assign(new Error('not found'), { name: 'NotFoundError' });
    const d = new FakeDir(name);
    this.entries.set(name, d);
    return d;
  }
  async getFileHandle(name: string, o: { create?: boolean } = {}): Promise<FakeFile> {
    const e = this.entries.get(name);
    if (e instanceof FakeFile) return e;
    if (e || !o.create) throw Object.assign(new Error('not found'), { name: 'NotFoundError' });
    const f = new FakeFile(name, '');
    this.entries.set(name, f);
    return f;
  }
  async *values(): AsyncIterable<FakeDir | FakeFile> {
    yield* [...this.entries.values()];
  }
  async removeEntry(name: string): Promise<void> {
    if (!this.entries.delete(name)) throw Object.assign(new Error('not found'), { name: 'NotFoundError' });
  }
}

function fakeDir(name: string, tree: Tree): FakeDir {
  const d = new FakeDir(name);
  for (const [k, v] of Object.entries(tree)) d.entries.set(k, typeof v === 'string' ? new FakeFile(k, v) : fakeDir(k, v));
  return d;
}

/* ---------- the conversion file (14 Dec 2026): names, saving, opening, the package, the example ---------- */

/** The names of the files handed out as downloads, in order (the link's click is caught: jsdom cannot follow it). */
function catchDownloads(): string[] {
  const names: string[] = [];
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    names.push(this.download);
  });
  return names;
}

/** The bytes of the last download. */
function lastDownload(): Promise<Uint8Array> {
  const calls = (URL.createObjectURL as unknown as { mock: { calls: [Blob][] } }).mock.calls;
  const blob = calls.at(-1)?.[0] as Blob;
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(new Uint8Array(r.result as ArrayBuffer));
    r.onerror = reject;
    r.readAsArrayBuffer(blob);
  });
}

const lastJson = async () => JSON.parse(new TextDecoder().decode(await lastDownload()));
const tabLabels = () => [...document.querySelectorAll('[data-tool-tab]')].map((t) => t.textContent);
const statusPlace = () => document.querySelector('[data-status-place="dokument"]')?.textContent ?? '';
const said = () => document.querySelector('[data-status-said]')?.textContent ?? '';
const nameField = () => document.querySelector('[data-tool-tab-rename]') as HTMLInputElement | null;
/** Type a name into the tab's field and take it (Enter) or give it up (Escape). */
function nameTab(value: string, key: 'Enter' | 'Escape' = 'Enter') {
  const f = nameField() as HTMLInputElement;
  fireEvent.change(f, { target: { value } });
  fireEvent.keyDown(f, { key });
}
/** The next file dialog „chooses“ these files. */
function pickFiles(...files: File[]) {
  vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function (this: HTMLInputElement) {
    if (this.type !== 'file') return;
    Object.defineProperty(this, 'files', { value: files, configurable: true });
    this.onchange?.(new Event('change'));
  });
}
async function menu(id: string) {
  fireEvent.click(screen.getByRole('button', { name: 'Menü' }));
  fireEvent.click(document.querySelector(`[data-frame-menu-item="${id}"]`) as HTMLElement);
}
const json = (o: unknown, name = 'Umwandlungen.umwandlung.json') => new File([JSON.stringify(o)], name, { type: 'application/json' });

describe('die Umwandlungsdatei des eigenständigen Wandlers', () => {
  it('ein Tab wird benannt: Doppelklick, F2, „Umbenennen“ im Menü des Tabs und ☰ „Tab umbenennen“; Escape gibt auf, leer heißt wieder automatisch', async () => {
    const u = userEvent.setup();
    render(<App />);
    drop(csv('Lindenhof_Boden.csv'));
    await waitFor(() => expect(tabLabels()).toEqual(['Lindenhof_Boden.csv']));
    // a double-click on the name: the field holds it, Enter takes the new one
    fireEvent.doubleClick(document.querySelector('[data-tool-tab] [data-top-tab-label]') as HTMLElement);
    expect(nameField()?.value).toBe('Lindenhof_Boden.csv');
    expect(nameField()?.getAttribute('aria-label')).toBe('Name des Tabs „Lindenhof_Boden.csv“');
    nameTab('Boden EG');
    expect(nameField()).toBeNull();
    expect(tabLabels()).toEqual(['Boden EG']);
    // a name given by hand stays when the target changes
    await waitFor(() => expect(formatButton('xlsx').disabled).toBe(false));
    await u.click(formatButton('xlsx'));
    expect(tabLabels()).toEqual(['Boden EG']);
    // F2 on the tab; Escape gives the change up
    const tab = document.querySelector('[data-tool-tab]') as HTMLElement;
    fireEvent.keyDown(tab, { key: 'F2' });
    nameTab('Etwas anderes', 'Escape');
    expect(tabLabels()).toEqual(['Boden EG']);
    // the tab's menu: „Umbenennen“, and what it saves; an empty name follows the automatic one again
    fireEvent.contextMenu(tab, { clientX: 40, clientY: 30 });
    const tabMenu = document.querySelector('[data-tool-tab-menu]') as HTMLElement;
    expect([...tabMenu.querySelectorAll('[data-menu-item]')].map((b) => b.textContent)).toEqual(['Umbenennen', 'Tab speichern unter …']);
    fireEvent.click(tabMenu.querySelector('[data-menu-item="umbenennen"]') as HTMLElement);
    expect(document.querySelector('[data-tool-tab-menu]')).toBeNull();
    nameTab('   ');
    expect(tabLabels()).toEqual(['Lindenhof_Boden.csv → XLSX']);
    // ☰ offers the same for the open tab (what the right-click offers stands at a visible place too)
    await menu('tab-umbenennen');
    nameTab('Boden OG');
    expect(tabLabels()).toEqual(['Boden OG']);
    // typing the automatic name gives the tab back to it
    fireEvent.keyDown(tab, { key: 'F2' });
    nameTab('Lindenhof_Boden.csv → XLSX');
    await u.click(formatButton('pdf'));
    await waitFor(() => expect(tabLabels()).toEqual(['Lindenhof_Boden.csv → PDF']));
  });

  it('„Speichern“ (Strg+S, das Zeichen, ☰) schreibt alle Tabs: Namen, Quelle, Ziel, Phase — keine Inhalte; ungespeichert sagt die Statuszeile, der Browser fragt nur dann', async () => {
    const u = userEvent.setup();
    const names = catchDownloads();
    render(<App />);
    const unload = () => {
      const e = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(e);
      return e.defaultPrevented;
    };
    expect(unload()).toBe(false);
    drop(csv('Fremdes_LV.csv'));
    await waitFor(() => expect(formatButton('gaeb').disabled).toBe(false));
    await u.click(formatButton('gaeb'));
    await u.selectOptions(await screen.findByLabelText('GAEB-Phase'), '81');
    fireEvent.doubleClick(document.querySelector('[data-tool-tab] [data-top-tab-label]') as HTMLElement);
    nameTab('Angebot Boden');
    await u.click(screen.getByRole('button', { name: 'Neue Umwandlung' }));
    expect(statusPlace()).toMatch(/ · ungespeichert$/);
    expect(unload()).toBe(true);
    fireEvent.keyDown(window, { key: 's', ctrlKey: true });
    await waitFor(() => expect(names).toEqual(['Umwandlungen.umwandlung.json']));
    const saved = await lastJson();
    expect(saved).toEqual({
      format: 'lvstudio-umwandlung',
      version: 1,
      scope: 'alle',
      current: 1,
      conversions: [
        { name: 'Angebot Boden', source: 'Fremdes_LV.csv', target: 'gaeb', phase: '81' },
        { name: null, source: null, target: null, phase: null },
      ],
    });
    await waitFor(() => expect(said()).toBe('Umwandlungen.umwandlung.json heruntergeladen.'));
    expect(statusPlace()).not.toMatch(/ungespeichert/);
    expect(unload()).toBe(false);
    // the sign in the top bar and ☰ save the same way
    await u.click(document.querySelector('[data-frame-action="speichern"]') as HTMLElement);
    await menu('speichern');
    await waitFor(() => expect(names).toHaveLength(3));
    expect(document.querySelector('[data-frame-action="speichern"]')?.getAttribute('title')).toBe('Speichern (Strg+S)');
  });

  it('wo der Browser es erlaubt, fragt das erste Speichern nach dem Ort und schreibt danach dieselbe Datei wieder (Dialog nachgebildet)', async () => {
    const written: string[] = [];
    const asked: unknown[] = [];
    const handle = {
      name: 'Boden.umwandlung.json',
      createWritable: async () => ({
        write: async (d: Uint8Array | string) => {
          written.push(typeof d === 'string' ? d : new TextDecoder().decode(d));
        },
        close: async () => undefined,
      }),
    };
    (window as { showSaveFilePicker?: unknown }).showSaveFilePicker = async (o: unknown) => {
      asked.push(o);
      return handle;
    };
    render(<App />);
    drop(csv('Fremdes_LV.csv'));
    await waitFor(() => expect(tabLabels()).toEqual(['Fremdes_LV.csv']));
    fireEvent.click(document.querySelector('[data-frame-action="speichern"]') as HTMLElement);
    await waitFor(() => expect(written).toHaveLength(1));
    expect(asked).toEqual([expect.objectContaining({ suggestedName: 'Umwandlungen.umwandlung.json' })]);
    await waitFor(() => expect(said()).toBe('Boden.umwandlung.json gespeichert.'));
    fireEvent.keyDown(document.querySelector('[data-tool-tab]') as HTMLElement, { key: 'F2' });
    nameTab('Boden');
    expect(statusPlace()).toMatch(/ungespeichert/);
    fireEvent.keyDown(window, { key: 's', ctrlKey: true });
    await waitFor(() => expect(written).toHaveLength(2));
    expect(asked).toHaveLength(1);
    expect(JSON.parse(written[1] as string).conversions[0].name).toBe('Boden');
    expect(URL.createObjectURL).not.toHaveBeenCalled();
    await waitFor(() => expect(statusPlace()).not.toMatch(/ungespeichert/));
  });

  it('„Öffnen …“ und Ziehen stellen die Tabs her; eine nicht mitgespeicherte Quelle nennt der Tab und wartet, eine andere Datei wird genommen und gesagt', async () => {
    const u = userEvent.setup();
    const file = {
      format: 'lvstudio-umwandlung',
      version: 1,
      scope: 'alle',
      current: 0,
      conversions: [
        { name: 'Boden EG', source: 'LV_Bodenbelag.csv', target: 'xlsx', phase: null },
        { name: null, source: 'Raumliste.csv', target: 'txt', phase: null },
      ],
    };
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
    render(<App />);
    // with unsaved tabs the file asks first; „Abbrechen“ keeps them
    drop(csv('Erstes_LV.csv'));
    await waitFor(() => expect(tabLabels()).toEqual(['Erstes_LV.csv']));
    drop(json(file));
    await waitFor(() => expect(ask).toHaveBeenCalledTimes(1));
    expect(tabLabels()).toEqual(['Erstes_LV.csv']);
    // ☰ „Öffnen …“ of the same file, yes: the tabs are the file's
    ask.mockReturnValue(true);
    pickFiles(json(file));
    await menu('umwandlung-oeffnen');
    await waitFor(() => expect(tabLabels()).toEqual(['Boden EG', 'Raumliste.csv → TXT']));
    expect(said()).toBe('2 Umwandlungen geöffnet; 2 Quelldateien sind nicht geladen und müssen wieder hinzugefügt werden.');
    expect(statusPlace()).toBe('1 Datei · LV_Bodenbelag.csv → Excel');
    // the shown tab says plainly that its source is missing; nothing is converted, the target stays as the setting
    expect(document.querySelector('[data-converter-awaited-state]')?.textContent).toBe('Quelldatei nicht geladen');
    expect(document.querySelector('[data-converter-awaited-name]')?.textContent).toContain('LV_Bodenbelag.csv');
    expect(document.querySelector('[data-converter-preview]')).toBeNull();
    expect(formatButton('xlsx').getAttribute('aria-pressed')).toBe('true');
    expect((document.querySelector('[data-converter-convert]') as HTMLButtonElement).disabled).toBe(true);
    // „Quelldatei wählen …“ takes another file and says so
    pickFiles(csv('LV_Bodenbelag_neu.csv'));
    await u.click(document.querySelector('[data-converter-awaited-choose]') as HTMLElement);
    await waitFor(() => expect(said()).toBe('Statt „LV_Bodenbelag.csv“ ist jetzt „LV_Bodenbelag_neu.csv“ die Quelle.'));
    await waitFor(() => expect(document.querySelector('[data-converter-preview="ziel"] [data-preview-sheet]')).not.toBeNull());
    expect(tabLabels()).toEqual(['Boden EG', 'Raumliste.csv → TXT']);
    // a dropped file of the name the other tab waits for becomes its source
    drop(csv('Raumliste.csv', 'Raum;Fläche\nBüro 1.01;24,5\nFlur;12\n'));
    await u.click(document.querySelectorAll('[data-tool-tab]')[1] as HTMLElement);
    await waitFor(() => expect(document.querySelector('[data-converter-preview="ziel"]')).not.toBeNull());
    expect(document.querySelector('[data-converter-awaited]')).toBeNull();
  });

  it('eine Datei, die der Wandler nicht lesen kann, wird mit einem Satz abgelehnt; die offenen Tabs bleiben', async () => {
    render(<App />);
    drop(json({ format: 'lvstudio-umwandlung', version: 7, scope: 'alle', conversions: [{}] }, 'Alt.umwandlung.json'));
    await waitFor(() =>
      expect(document.querySelector('[data-frame-messages]')?.textContent).toContain('Alt.umwandlung.json nicht geöffnet. Die Umwandlungsdatei hat die Fassung 7; dieses Programm liest die Fassung 1.'),
    );
    expect(tabLabels()).toEqual(['Neue Umwandlung']);
    // an LV-Studio project as JSON stays a source
    drop(new File(['{"format":"lvstudio/8"}'], 'Projekt.json', { type: 'application/json' }));
    await waitFor(() => expect(document.querySelector('[data-converter-source] [data-converter-name]')?.textContent).toBe('Projekt.json'));
  });

  it('„Tab speichern unter …“ (Menü des Tabs und ☰) schreibt einen Tab; geöffnet kommt er zu den offenen Tabs hinzu', async () => {
    const u = userEvent.setup();
    const names = catchDownloads();
    render(<App />);
    drop(csv('Lindenhof_Boden.csv'));
    await waitFor(() => expect(formatButton('xlsx').disabled).toBe(false));
    await u.click(formatButton('xlsx'));
    fireEvent.contextMenu(document.querySelector('[data-tool-tab]') as HTMLElement);
    fireEvent.click(document.querySelector('[data-tool-tab-menu] [data-menu-item="tab-speichern"]') as HTMLElement);
    await waitFor(() => expect(names).toEqual(['Lindenhof_Boden.csv → XLSX.umwandlung.json']));
    const one = await lastJson();
    expect(one).toMatchObject({ scope: 'tab', current: 0, conversions: [{ name: null, source: 'Lindenhof_Boden.csv', target: 'xlsx' }] });
    await menu('tab-speichern');
    await waitFor(() => expect(names).toHaveLength(2));
    // saving one tab is no save of all: still unsaved
    expect(statusPlace()).toMatch(/ungespeichert/);
    // opened while tabs are open: added, never replacing
    await u.click(screen.getByRole('button', { name: 'Neue Umwandlung' }));
    drop(json(one, 'Boden.umwandlung.json'));
    await waitFor(() => expect(tabLabels()).toEqual(['Lindenhof_Boden.csv → XLSX', 'Neue Umwandlung', 'Lindenhof_Boden.csv → XLSX']));
    expect(said()).toBe('1 Tab hinzugefügt; eine Quelldatei ist nicht geladen und muss wieder hinzugefügt werden.');
    expect(document.querySelectorAll('[data-tool-tab]')[2]?.getAttribute('aria-selected')).toBe('true');
    // the file of its name in the list is taken by a click
    await u.click(screen.getByTitle('Lindenhof_Boden.csv als Quelle nehmen'));
    expect(document.querySelector('[data-converter-awaited]')).toBeNull();
  });

  it('„Speichern mit Dateien …“ fragt einmal und schreibt ein ZIP mit „Eingang/“ und „Ausgang/“; geöffnet sind die Quellen wieder da', async () => {
    const u = userEvent.setup();
    const names = catchDownloads();
    render(<App />);
    drop(csv('Lindenhof_Boden.csv'));
    await waitFor(() => expect(formatButton('xlsx').disabled).toBe(false));
    await u.click(formatButton('xlsx'));
    await waitFor(() => expect(document.querySelector('[data-converter-preview="ziel"] [data-preview-sheet]')).not.toBeNull());
    // only the inputs
    await menu('speichern-mit-dateien');
    const ask = document.querySelector('[data-wandler-mit-dateien]') as HTMLElement;
    expect([...ask.querySelectorAll('[data-wandler-mit-dateien-wahl]')].map((b) => b.textContent)).toEqual(['nur Eingangsdateien', 'Eingangs- und Ausgangsdateien', 'Abbrechen']);
    fireEvent.click(ask.querySelector('[data-wandler-mit-dateien-wahl="eingang"]') as HTMLElement);
    await waitFor(() => expect(names).toEqual(['Umwandlungen.umwandlung.zip']));
    expect(document.querySelector('[data-wandler-mit-dateien]')).toBeNull();
    const inputsOnly = await readConversionPackage(await lastDownload());
    if (!inputsOnly.ok) throw new Error(inputsOnly.reason);
    expect(inputsOnly.file.conversions).toEqual([{ name: null, source: 'Lindenhof_Boden.csv', target: 'xlsx', phase: null, input: 'Eingang/Lindenhof_Boden.csv' }]);
    await waitFor(() => expect(said()).toBe('Umwandlungen.umwandlung.zip: 1 Eingangsdatei.'));
    // inputs and outputs
    await menu('speichern-mit-dateien');
    fireEvent.click(document.querySelector('[data-wandler-mit-dateien-wahl="beide"]') as HTMLElement);
    await waitFor(() => expect(names).toHaveLength(2));
    const zip = await lastDownload();
    const both = await readConversionPackage(zip);
    if (!both.ok) throw new Error(both.reason);
    expect(both.file.conversions[0]).toMatchObject({ input: 'Eingang/Lindenhof_Boden.csv', output: 'Ausgang/Lindenhof_Boden.xlsx' });
    expect(new TextDecoder().decode(both.files[0]?.bytes)).toBe(LV);
    await waitFor(() => expect(said()).toBe('Umwandlungen.umwandlung.zip: 1 Eingangsdatei und 1 Ausgangsdatei.'));
    expect(statusPlace()).not.toMatch(/ungespeichert/);
    // a new window: the ZIP dropped brings the tab back with its source loaded and its target written
    cleanup();
    render(<App />);
    drop(new File([zip as BlobPart], 'Umwandlungen.umwandlung.zip', { type: 'application/zip' }));
    await waitFor(() => expect(tabLabels()).toEqual(['Lindenhof_Boden.csv → XLSX']));
    await waitFor(() => expect(document.querySelector('[data-converter-preview="ziel"] [data-preview-sheet]')).not.toBeNull());
    expect(document.querySelector('[data-converter-source] [data-converter-name]')?.textContent).toBe('Lindenhof_Boden.csv');
    expect(said()).toBe('1 Umwandlung geöffnet.');
    expect(statusPlace()).toBe('1 Datei · Lindenhof_Boden.csv → Excel');
  });

  it('„Beispiel öffnen“ (leere Liste und ☰) öffnet drei erfundene Dateien der Beispiele als Tabs mit Zielen', async () => {
    render(<App />);
    const start = document.querySelector('[data-wandler-beispiel]') as HTMLElement;
    expect(start.textContent).toBe('Beispiel öffnen');
    expect(start.getAttribute('title')).toMatch(/erfundene Dateien/);
    fireEvent.click(start);
    await waitFor(() =>
      expect(tabLabels()).toEqual(['Raumliste_Lindenhof.csv → XLSX', 'Tuerliste_Sonnenhof_EG.csv → PDF', '01_LV_Trockenbau_Nordtor.X83 → XLSX']),
    );
    await waitFor(() => expect(document.querySelector('[data-converter-preview="ziel"] [data-preview-sheet]')).not.toBeNull());
    expect(said()).toBe('Beispiel geöffnet: 3 Umwandlungen.');
    expect(statusPlace()).toBe('3 Dateien · Raumliste_Lindenhof.csv → Excel');
    // with files in the list the offer leaves the empty place; ☰ keeps it
    expect(document.querySelector('[data-wandler-beispiel]')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Menü' }));
    expect(document.querySelector('[data-frame-menu-item="beispiel"]')?.textContent).toBe('Beispiel öffnen');
    // the GAEB LV is read as an LV
    fireEvent.click(document.querySelectorAll('[data-tool-tab]')[2] as HTMLElement);
    await waitFor(() => expect(document.querySelector('[data-converter-lv]')).not.toBeNull());
  });
});
