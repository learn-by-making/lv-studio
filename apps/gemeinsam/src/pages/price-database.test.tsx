// @vitest-environment jsdom
import { useStore } from '@lv-studio/app-state';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DesignFrame } from '../controls/design.js';
import { fromBidComparison, bidComparisonPreview } from '@lv-studio/preisdatenbank';
import { readIndexValues, PriceDatabase, PriceDatabaseSearch, EstimatedPricesBase } from './price-database.js';
import { PriceDatabaseAdoption } from './preisuebernahme.js';
import { BARE } from '../controls/test-design.js';
import { TEXTS } from '../texts.js';

const t = TEXTS.priceDatabase;

beforeEach(async () => {
  localStorage.clear();
  await useStore.getState().priceDatabaseExampleShow(false);
  useStore.getState().priceDatabaseClear();
});
afterEach(() => cleanup());

describe('Preisdatenbank as shared parts (0051, 0055)', () => {
  it('an index series: one year per line, comma or point, nothing invented for a bad line', () => {
    expect(readIndexValues('2023=100\n2024 = 104,5\n2025=106.2\nfoo\n2026=0\n20=5')).toEqual({ 2023: 100, 2024: 104.5, 2025: 106.2 });
    expect(readIndexValues('')).toEqual({});
  });

  it('the search for prices is the one search of the kit with the magnifier; Esc clears it', async () => {
    const user = userEvent.setup();
    render(
      <DesignFrame value={BARE}>
        <PriceDatabaseSearch />
      </DesignFrame>,
    );
    const field = document.querySelector('[data-pdb-suche] [data-kit-search]');
    expect(field?.querySelector('[data-kit-search-sign]')).toBeTruthy();
    const input = screen.getByRole('searchbox', { name: t.searchText }) as HTMLInputElement;
    expect(field?.contains(input)).toBe(true);
    await user.type(input, 'Innentür');
    expect(input.value).toBe('Innentür');
    await user.keyboard('{Escape}');
    expect(input.value).toBe('');
  });

  it('an empty database says so, shows no sources, and a series typed by hand becomes the Standard', async () => {
    const user = userEvent.setup();
    render(
      <DesignFrame value={BARE}>
        <PriceDatabase />
      </DesignFrame>,
    );
    expect(screen.getByText(t.empty)).toBeTruthy();
    expect(document.querySelector('[data-pdb-quellen]')).toBeNull();
    // Nothing to clear in an empty database.
    expect(screen.queryByRole('button', { name: t.clear })).toBeNull();
    // Default: no series, prices as offered — said.
    expect(document.querySelector('[data-pdb-index-stand]')?.textContent).toMatch(/Kein Preisindex .* wie angeboten/);
    await user.type(screen.getByRole('textbox', { name: t.indexName }), 'Baupreisindex Test');
    await user.type(screen.getByRole('textbox', { name: t.indexValues }), '2023=100{enter}2024=104,5');
    await user.click(screen.getAllByRole('button', { name: t.save }).at(-1) as HTMLElement);
    const ix = useStore.getState().priceDatabase.indizes;
    expect(ix.reihen[0]).toMatchObject({ name: 'Baupreisindex Test', werte: { 2023: 100, 2024: 104.5 } });
    expect(ix.standard).toBe('hand:Baupreisindex Test');
    expect(ix.gewerke).toEqual({});
    expect(document.querySelector('[data-pdb-reihen]')?.textContent).toContain(t.tag.ownStandard);
    // Without a project the Projekteinstellungen say so instead of offering choices.
    expect(document.querySelector('[data-pdb-index-projekt]')?.textContent).toContain(t.noProject);
  });

  it('a Gewerk gets its own series (eigene Einstellung), the Standard stays the overall index', async () => {
    const user = userEvent.setup();
    const st = useStore.getState;
    st().priceIndexRowsSet([
      { schluessel: 'hand:Gesamt', name: 'Gesamt', quelle: 'Test', werte: { 2023: 100 } },
      { schluessel: 'hand:Maler', name: 'Maler', quelle: 'Test', werte: { 2023: 100 } },
    ]);
    st().priceIndexStandardSet('hand:Gesamt');
    const db = st().priceDatabase;
    useStore.setState({
      priceDatabase: {
        ...db,
        quellen: [{ id: 'q1', art: 'x84', datei: 'a.X84', projekt: 'P', gewerk: 'Malerarbeiten', preisstand: '2023-01-01', aufgenommen: '2026-10-31T00:00:00Z', bieter: ['B'], bericht: [] }],
      },
    });
    render(
      <DesignFrame value={BARE}>
        <PriceDatabase />
      </DesignFrame>,
    );
    await user.selectOptions(screen.getByLabelText(t.tradeRow('Malerarbeiten')), 'hand:Maler');
    expect(st().priceDatabase.indizes.gewerke).toEqual({ Malerarbeiten: 'hand:Maler' });
    expect(st().priceDatabase.indizes.standard).toBe('hand:Gesamt');
    expect(document.querySelector('[data-pdb-reihen]')?.textContent).toContain(`${t.tag.ownTrade} Malerarbeiten`);
  });

  it('Schätzpreise: the database as a price basis, only awarded prices, and the age of a price go into the block config', async () => {
    const user = userEvent.setup();
    const st = useStore.getState;
    if (!st().workflow.blocks.some((b) => b.definition === 'schaetzpreise')) st().addBlockToWorkflow('schaetzpreise');
    const block = () => st().workflow.blocks.find((b) => b.definition === 'schaetzpreise');
    render(
      <DesignFrame value={BARE}>
        <EstimatedPricesBase />
      </DesignFrame>,
    );
    // On by default: the switch says so without a config value.
    expect(screen.getByRole('switch', { name: t.asBase }).getAttribute('aria-checked')).toBe('true');
    await user.click(screen.getByRole('switch', { name: t.onlyCommissionedBase }));
    expect(block()?.config.nurBeauftragt).toBe(true);
    await user.type(screen.getByRole('textbox', { name: TEXTS.bidComparison.sinceYear }), '2020');
    expect(block()?.config.seitJahr).toBe(2020);
    await user.click(screen.getByRole('switch', { name: t.asBase }));
    expect(block()?.config.preisdatenbank).toBe(false);
    // Off: the filters below it are gone, their values stay in the config.
    expect(screen.queryByRole('switch', { name: t.onlyCommissionedBase })).toBeNull();
  });
});

describe('the block „In Preisdatenbank übernehmen“', () => {
  it('shows what would go in and writes only on „Übernehmen“; a second click reports instead of doubling', async () => {
    const user = userEvent.setup();
    const st = useStore.getState;
    st().addBlockToWorkflow('preisdatenbank-uebernehmen');
    const id = st().workflow.blocks.find((b) => b.definition === 'preisdatenbank-uebernehmen')?.id as string;
    const mirror = { bieter: ['Hanseklar'], zeilen: [{ oz: '01.0010', kurztext: 'Ständerwand', einheit: 'm2', menge: 10, eps: [48.5] }] };
    const award = { projekt: 'Feuerwache Nordtor', los: null, gewerk: 'Trockenbau' };
    const ingests = fromBidComparison(mirror, { vergabe: award, angebotsdatum: {}, jetzt: '2026-11-05T10:00:00Z' });
    const { aufnahmen: _a, ...preview } = bidComparisonPreview(st().priceDatabase, ingests);
    useStore.setState({ moduleResults: { ...st().moduleResults, preisuebernahmen: [{ kind: 'preisuebernahme', block: id, vergabe: award, aufnahmen: ingests, vorschau: preview }] } });
    render(
      <DesignFrame value={BARE}>
        <PriceDatabaseAdoption />
      </DesignFrame>,
    );
    const part = document.querySelector(`[data-pdb-uebernahme="${id}"]`) as HTMLElement;
    expect(part.textContent).toContain(t.ready(1));
    expect(part.textContent).toContain(t.withoutDate('Hanseklar'));
    expect(part.textContent).toContain(t.award('Feuerwache Nordtor', null, 'Trockenbau'));
    // Shown, not written.
    expect(st().priceDatabase.eintraege).toHaveLength(0);
    await user.click(screen.getByRole('button', { name: t.adopt }));
    expect(st().priceDatabase.eintraege).toMatchObject([{ bieter: 'Hanseklar', oz: '01.0010', ep: 48.5, einheit: 'm2' }]);
    expect(st().priceDatabase.quellen[0]).toMatchObject({ art: 'preisspiegel', projekt: 'Feuerwache Nordtor', gewerk: 'Trockenbau', los: null, preisstand: null });
    expect(st().pricesInDatabaseAdopt(id).text).toMatch(/schon in der Preisdatenbank \(mit diesem Baustein/);
    expect(st().priceDatabase.eintraege).toHaveLength(1);
    st().removeBlockFromWorkflow(id);
  });
});

describe('the Destatis construction price index from the planner’s own download (0063)', () => {
  // The shape of a GENESIS „Flatfile CSV“ export; the values are invented.
  const HEADER =
    'statistics_code;statistics_label;time_code;time_label;time;1_variable_code;1_variable_label;1_variable_attribute_code;1_variable_attribute_label;2_variable_code;2_variable_label;2_variable_attribute_code;2_variable_attribute_label;value;value_unit';
  const row = (year: string, month: string, trade: string, label: string, value: string) =>
    `61261;Preisindizes für die Bauwirtschaft;JAHR;Jahr;${year};QUARM1;Berichtsmonat im Quartal;${month};Monat;BAUAR4;Bauarbeiten (Hochbau);${trade};${label};${value};2021=100`;
  const FILE = [HEADER, row('2024', 'MONAT05', 'BPNB443', 'Trockenbauarbeiten', '125,0'), row('2024', 'MONAT05', 'BPNB495', 'Maler- und Lackierarbeiten', '120,0'), row('2025', 'MONAT11', 'BPNB495', 'Maler- und Lackierarbeiten', '126,0')].join('\n');

  it('reads every series, finds one by typing, and takes all over — the chosen one as the Standard, with its source', async () => {
    const user = userEvent.setup();
    const WITH_FILE = { ...BARE, services: { ...BARE.services, chooseFile: (_a: string, onFile: (f: File) => void) => onFile(new File([FILE], '61261-0002_flatfile.csv')) } };
    render(
      <DesignFrame value={WITH_FILE}>
        <PriceDatabase />
      </DesignFrame>,
    );
    await user.click(screen.getByRole('button', { name: t.readDestatis }));
    await user.type(await screen.findByLabelText(t.destatisFilter), 'maler');
    const part = document.querySelector('[data-pdb-destatis]')?.textContent ?? '';
    expect(part).toMatch(/2024-Q2: 120.* · 2025-Q4: 126/);
    expect(part).toContain('2021=100');
    await user.click(screen.getByRole('button', { name: t.adoptDestatis }));
    const ix = useStore.getState().priceDatabase.indizes;
    // Every series of the file, not only the one looked at.
    expect(ix.reihen.map((r) => r.name).sort()).toEqual(['Maler- und Lackierarbeiten', 'Trockenbauarbeiten']);
    const index = ix.reihen.find((r) => r.schluessel === ix.standard);
    expect(index?.name).toBe('Maler- und Lackierarbeiten');
    expect(index?.werte).toEqual({ '2024-Q2': 120, '2025-Q4': 126 });
    expect(index?.quelle).toContain('Statistisches Bundesamt (Destatis), Genesis-Online, Tabelle 61261');
    expect(index?.quelle).toContain('Datenlizenz by-2-0');
    expect(ix.gewerke).toEqual({});
  });
});

describe('a source without a price level asks for year and quarter (0063)', () => {
  it('says in red that it is not indexed, and saves year and quarter', async () => {
    const user = userEvent.setup();
    const db = useStore.getState().priceDatabase;
    useStore.setState({
      priceDatabase: {
        ...db,
        quellen: [{ id: 'q1', art: 'preisspiegel-tabelle', datei: 'Preise.csv', projekt: 'P', gewerk: null, preisstand: null, aufgenommen: '2026-10-31T00:00:00Z', bieter: ['Muster'], bericht: [] } as (typeof db.quellen)[number]],
      },
    });
    render(
      <DesignFrame value={BARE}>
        <PriceDatabase />
      </DesignFrame>,
    );
    const missing = document.querySelector('[data-pdb-preisstand-fehlt="Preise.csv"]') as HTMLElement;
    expect(missing.querySelector('.warnung')?.textContent).toBe(t.priceLevelMissing);
    await user.type(screen.getByLabelText(`${t.priceLevelYear} Preise.csv`), '2024');
    await user.selectOptions(screen.getByLabelText(`${t.priceLevelQuarter} Preise.csv`), '3');
    await user.click(screen.getByRole('button', { name: t.setPriceLevel }));
    expect(useStore.getState().priceDatabase.quellen[0]?.preisstand).toBe('2024-Q3');
  });
});
