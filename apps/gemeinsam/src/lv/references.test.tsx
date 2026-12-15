// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { referenceLvRead, useStack, useStore } from '@lv-studio/app-state';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { detachAll, pinned } from './pinned.js';
import { type Design, DesignFrame } from '../controls/design.js';
import { lvTable, lvTableView } from './lv-table.js';
import { PositionView, positionView, placePositionView, CHOICE_START } from './position-view.js';
import { references, readReferenceNew } from './references.js';
import { BARE } from '../controls/test-design.js';
import { TEXTS } from '../texts.js';

const t = TEXTS.positionView;
const EXAMPLES = join(__dirname, '..', '..', '..', '..', 'beispiele');
const PAINTER = { name: '02_Eigenes-Standard-LV_Maler.X81', path: 'atelierhaus-glashuette/02_Eigenes-Standard-LV_Maler.X81' };
const BID = { name: '02_Angebot_Hanseklar.X84', path: 'feuerwache-nordtor/02_Angebot_Hanseklar_Trockenbau_Nordtor.X84' };
const file = (d: { name: string; path: string }) => new File([readFileSync(join(EXAMPLES, d.path), 'utf8')], d.name);
const positions = (d: { name: string; path: string }) => {
  const r = referenceLvRead(d.name, readFileSync(join(EXAMPLES, d.path), 'utf8'));
  if (!r.ok) throw new Error(r.grund);
  return r.lvs[0]?.inhalt.positionen ?? [];
};

/** Die nächste Datei, die der Dateidialog „wählt“. */
let next: File | null = null;
const messages: string[] = [];
const WITH_FILE: Design = {
  ...BARE,
  services: {
    ...BARE.services,
    reportMessage: (m) => void messages.push(m),
    chooseFile: (_a, onFile) => {
      if (next) onFile(next);
    },
  },
};

function fresh() {
  const view = lvTableView();
  const tab = lvTable({ view, set: view.set, columns: [{ k: 'oz', w: 90 }], texts: { noCount: '', justificationMissing: '', quantityReason: '', priceReason: '', textReason: '', newTitle: '', copied: () => '' }, hint: () => {} });
  render(
    <DesignFrame value={WITH_FILE}>
      <PositionView table={tab} grid={<div data-eigenes-raster="" />} />
    </DesignFrame>,
  );
  return { tab, ansicht: view };
}

async function load(d: { name: string; path: string }) {
  next = file(d);
  fireEvent.click(screen.getByRole('button', { name: t.referenceFile }));
  await waitFor(() => expect(messages.some((m) => m.includes(d.name.replace(/\.[^.]+$/, '')))).toBe(true));
}

const tab = () => screen.getAllByRole('tab').map((x) => x.textContent?.replace(/^▸ /, ''));
const chosen = () => screen.getAllByRole('tab').find((x) => x.getAttribute('aria-selected') === 'true')?.textContent?.replace(/^▸ /, '');

beforeEach(async () => {
  localStorage.clear();
  readReferenceNew();
  detachAll();
  messages.length = 0;
  placePositionView({ ...CHOICE_START, zweites: true });
  useStack.setState({ stack: null, activeTrack: null });
  useStore.getState().newProject();
  await useStore.getState().startDemo();
});
afterEach(() => {
  cleanup();
  useStack.setState({ stack: null, activeTrack: null });
});

describe('Mehrere Referenz-LVs', () => {
  it('lädt mehrere, schaltet um wie Reiter, benennt um, entfernt — und merkt sie über das Neuladen', async () => {
    fresh();
    expect(tab()).toEqual([t.this]);
    await load(PAINTER);
    await load(BID);
    expect(tab()).toEqual([t.this, '02_Eigenes-Standard-LV_Maler', '02_Angebot_Hanseklar']);
    expect(chosen()).toBe('02_Angebot_Hanseklar');
    const panel = () => screen.getByRole('tabpanel');
    expect(within(panel()).getByText(/X84 Angebot/)).toBeTruthy();
    expect(panel().querySelectorAll('[data-pa-position]').length).toBe(positions(BID).length);
    // umschalten
    fireEvent.click(screen.getByRole('tab', { name: '02_Eigenes-Standard-LV_Maler' }));
    expect(chosen()).toBe('02_Eigenes-Standard-LV_Maler');
    expect(panel().querySelectorAll('[data-pa-position]').length).toBe(positions(PAINTER).length);
    // nur lesen, mit den Abweichungen zum eigenen LV
    expect(panel().querySelectorAll('[data-pa-vergleich]').length).toBeGreaterThan(0);
    // umbenennen
    fireEvent.click(within(panel()).getByRole('button', { name: t.renameReference }));
    const field = screen.getByRole('textbox', { name: t.referenceName });
    fireEvent.change(field, { target: { value: 'Muster Maler' } });
    fireEvent.blur(field);
    expect(tab()).toContain('Muster Maler');
    // entfernen
    fireEvent.click(screen.getByRole('tab', { name: '02_Angebot_Hanseklar' }));
    fireEvent.click(screen.getByRole('button', { name: `02_Angebot_Hanseklar: ${t.removeReference}` }));
    expect(tab()).toEqual([t.this, 'Muster Maler']);
    // neu laden: die Liste aus localStorage, die Positionen aus IndexedDB
    act(() => readReferenceNew());
    fireEvent.click(screen.getByRole('tab', { name: 'Muster Maler' }));
    await waitFor(() => expect(panel().querySelectorAll('[data-pa-position]').length).toBe(positions(PAINTER).length));
    expect(screen.queryByText(`▲ ${t.referenceContentMissing}`)).toBeNull();
  });

  it('eine unlesbare Datei wird mit Grund gemeldet und nicht aufgenommen', async () => {
    fresh();
    next = new File(['{"format":"lvstudio-lv/1"}'], 'export.json');
    fireEvent.click(screen.getByRole('button', { name: t.referenceFile }));
    await waitFor(() => expect(messages.join(' ')).toMatch(/liest es noch nicht/));
    expect(tab()).toEqual([t.this]);
  });

  it('ein Zettel aus einer Referenz trägt ihren Namen und die OZ, ist nur lesbar und geht mit ihr', async () => {
    const { ansicht: view } = fresh();
    await load(PAINTER);
    const id = references().liste.aktiv as string;
    const p = positions(PAINTER)[0];
    if (!p) throw new Error('keine Position');
    fireEvent.click(screen.getByRole('button', { name: t.pinFrom(p.oz, '02_Eigenes-Standard-LV_Maler') }));
    expect(pinned().zettel[0]).toMatchObject({ quelle: `ref:${id}`, key: p.key });
    const slip = document.querySelector(`[data-pa-zettel="ref:${id}|${p.key}"]`) as HTMLElement;
    expect(slip).not.toBeNull();
    expect(slip.textContent).toContain(p.oz);
    expect(slip.querySelector('[data-pa-zettel-herkunft]')?.textContent).toContain(`${t.fromLv('02_Eigenes-Standard-LV_Maler')} · ${t.onlyReadShort}`);
    // nur lesen: ein Doppelklick bearbeitet nichts, kein Sprung ins eigene LV
    fireEvent.doubleClick(slip.querySelector('[data-pa-zettel-text]') as HTMLElement);
    expect(view.getState().editing).toBeNull();
    expect(within(slip).queryByRole('button', { name: t.toPositionOf(p.oz) })).toBeNull();
    // kein Übernehmen-Knopf, solange kein Baustein „Übernehmen“ die Datei hält
    expect(slip.querySelector('[data-pa-zettel-uebernehmen]')).toBeNull();
    // umbenannt: der Zettel sagt den neuen Namen
    fireEvent.click(within(screen.getByRole('tabpanel')).getByRole('button', { name: t.renameReference }));
    const field = screen.getByRole('textbox', { name: t.referenceName });
    fireEvent.change(field, { target: { value: 'Muster' } });
    fireEvent.blur(field);
    expect(document.querySelector('[data-pa-zettel-herkunft]')?.textContent).toContain(t.fromLv('Muster'));
    // entfernt: der Zettel geht mit
    fireEvent.click(screen.getByRole('button', { name: `Muster: ${t.removeReference}` }));
    expect(pinned().zettel).toEqual([]);
  });

  it('übernehmen nur über den vorhandenen Weg: als Vorlage laden, dann am Zettel markieren', async () => {
    fresh();
    await load(PAINTER);
    const p = positions(PAINTER)[0];
    if (!p) throw new Error('keine Position');
    fireEvent.click(screen.getByRole('button', { name: t.pinFrom(p.oz, '02_Eigenes-Standard-LV_Maler') }));
    fireEvent.click(screen.getByRole('button', { name: t.asTemplate }));
    await waitFor(() => expect(document.querySelector(`[data-pa-zettel-uebernehmen="${p.key}"]`)).not.toBeNull());
    expect(screen.queryByRole('button', { name: t.asTemplate })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: t.adoptOf(p.oz) }));
    const block = useStore.getState().workflow.blocks.find((b) => b.definition === 'uebernehmen-bewerten');
    const entries = (block?.config.auswahl as { eintraege: { key: string; entscheidung: string; vorlage: string }[] } | undefined)?.eintraege;
    expect(entries).toContainEqual(expect.objectContaining({ key: p.key, entscheidung: 'uebernehmen', vorlage: PAINTER.name }));
    expect(screen.getByRole('button', { name: t.adoptOf(p.oz) }).getAttribute('aria-pressed')).toBe('true');
  });

  it('ein Browser mit dem alten zweiten LV öffnet mit genau dieser einen Referenz', () => {
    const project = useStore.getState().project;
    useStack.setState({
      stack: { tracks: [{ id: 'spur-vergabe', name: 'Maler · Vergabe', phase: 'vergabe', content: project }], trades: [] } as unknown as NonNullable<ReturnType<typeof useStack.getState>['stack']>,
      activeTrack: null,
    });
    localStorage.clear();
    localStorage.setItem('lvs-positionsansicht', JSON.stringify({ sicht: 'tabelle', zweites: true, zweitesQuelle: 'spur-vergabe' }));
    readReferenceNew();
    expect(references().liste.eintraege).toEqual([{ id: 'r1', art: 'spur', spur: 'spur-vergabe', name: null }]);
    fresh();
    expect(tab()).toEqual(['Maler · Vergabe']);
    expect(screen.getByRole('tabpanel').querySelectorAll('[data-pa-position]').length).toBe(project?.positions.filter((x) => !x.flags.isRemoved).length);
    // ein Zettel daraus bleibt ein Zettel der Spur
    const p = project?.positions[0];
    if (!p) throw new Error('keine Position');
    fireEvent.click(screen.getByRole('button', { name: t.pinFrom(p.oz, 'Maler · Vergabe') }));
    expect(pinned().zettel[0]?.quelle).toBe('spur-vergabe');
  });

  it('gesperrtes Fenster: die Referenzen stehen daneben, mit ihrer Liste', async () => {
    fresh();
    await load(PAINTER);
    const open = window.open;
    window.open = () => null;
    try {
      fireEvent.click(screen.getByRole('button', { name: t.secondInWindow }));
      await waitFor(() => expect(positionView().zweitesImFenster).toBe(false));
      expect(document.querySelector('[data-pa-zweites-ort="daneben"] [data-pa-referenz-liste="oben"]')).not.toBeNull();
      expect(tab()).toEqual([t.this, '02_Eigenes-Standard-LV_Maler']);
    } finally {
      window.open = open;
    }
  });
});
