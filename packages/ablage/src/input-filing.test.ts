import { describe, expect, it } from 'vitest';
import {
  INPUT_FALLBACK,
  INPUT_FOLDERS,
  type InputOrigin,
  inputFilingEntry,
  inputFolderRow,
  type LoadedInput,
} from './input-filing.js';
import { filingPath } from './layout.js';
import { planFiling } from './plan.js';

const bytes = new TextEncoder().encode('Inhalt');

const load = (origin: InputOrigin, fileName: string, extra: Partial<LoadedInput> = {}): LoadedInput => ({
  origin,
  fileName,
  loadedAt: '2026-11-19T09:30:00',
  trade: 'Bodenbeläge',
  lotNo: '12',
  bytes,
  ...extra,
});

const pathOf = (input: LoadedInput) => filingPath(inputFilingEntry(input).entry);
const block = (definition: string): InputOrigin => ({ kind: 'bausteindatei', definition });

/** Every row of INPUT_FOLDERS, by the facts that lead there, with the path a load gets. */
const ROWS: [string, InputOrigin, string, string][] = [
  ['Raumliste', { kind: 'raumliste' }, 'Raumbuch.xlsx', '01_Grundlagen/Raumlisten/2026-11-19_Raumbuch.xlsx'],
  ['Türliste', { kind: 'tuerliste' }, 'Tueren.csv', '01_Grundlagen/Raumlisten/2026-11-19_Tueren.csv'],
  ['Einbauliste', { kind: 'einbauten' }, 'Einbauten.csv', '01_Grundlagen/Raumlisten/2026-11-19_Einbauten.csv'],
  ['Liste', { kind: 'liste' }, 'Fenster.xlsx', '01_Grundlagen/Raumlisten/2026-11-19_Fenster.xlsx'],
  ['Modell', { kind: 'ifc' }, 'Modell.ifc', '01_Grundlagen/Modelle/2026-11-19_Modell.ifc'],
  ['Modell', block('ifc-ansicht'), 'Modell.IFC', '01_Grundlagen/Modelle/2026-11-19_Modell.ifc'],
  ['Plan', block('plan-ansicht-pdf'), 'Grundriss EG.pdf', '01_Grundlagen/Plaene/2026-11-19_Grundriss_EG.pdf'],
  ['Plan', block('mengen-aus-pdf'), 'Schnitt.pdf', '01_Grundlagen/Plaene/2026-11-19_Schnitt.pdf'],
  // KA2: a Kostenberechnung and a list of Leitfabrikate are each a „Liste“, filed with the lists.
  ['Liste', block('liste'), 'KB.xlsx', '01_Grundlagen/Raumlisten/2026-11-19_KB.xlsx'],
  ['Bauzeitenplan', block('vergabeterminplan'), 'BZP.xlsx', '01_Grundlagen/Bauzeitenplan/2026-11-19_BZP.xlsx'],
  ['Mengenliste', { kind: 'mengenfaecher' }, 'Waende.xlsx', '12_Bodenbelaege/1_Ausschreibung/Mengenermittlung/2026-11-19_Waende.xlsx'],
  ['Regelsatz', { kind: 'regelsatz' }, 'Regeln.json', '12_Bodenbelaege/1_Ausschreibung/Mengenermittlung/2026-11-19_Regeln.json'],
  ['Preisgrundlage', block('schaetzpreise'), 'Preise 2025.xlsx', '12_Bodenbelaege/1_Ausschreibung/Preisermittlung/2026-11-19_Preise_2025.xlsx'],
  ['Fremd-LV', block('uebernehmen-bewerten'), 'Fremd.x83', '12_Bodenbelaege/1_Ausschreibung/Vorlagen/Fremd-LV/2026-11-19_Fremd.x83'],
  ['Fremd-LV', block('lv-vergleich'), 'Vergleich.x83', '12_Bodenbelaege/1_Ausschreibung/Vorlagen/Fremd-LV/2026-11-19_Vergleich.x83'],
  ['Fremd-LV', block('lv-aus-pdf'), 'LV Estrich.pdf', '12_Bodenbelaege/1_Ausschreibung/Vorlagen/Fremd-LV/2026-11-19_LV_Estrich.pdf'],
  ['Herstellertext', block('herstellertexte-neutralisieren'), 'Text.md', '12_Bodenbelaege/1_Ausschreibung/Vorlagen/Herstellertexte/2026-11-19_Text.md'],
  ['Kommentare', block('pdf-kommentare'), 'Lese-LV.pdf', '12_Bodenbelaege/1_Ausschreibung/Lese-LV/2026-11-19_ohne-Fassung/eingang/2026-11-19_Lese-LV.pdf'],
  ['Angebot', block('preisspiegel'), 'Bieter A.x84', '12_Bodenbelaege/2_Vergabe/Angebote/2026-11-19_Bieter_A.x84'],
  ['Angebot', block('ava-rueckimport'), 'Angebot.X84', '12_Bodenbelaege/2_Vergabe/Angebote/2026-11-19_Angebot.x84'],
  ['Auftrag', block('ava-rueckimport'), 'Auftrag.x86', '12_Bodenbelaege/2_Vergabe/Auftrag/2026-11-19_Auftrag.x86'],
  ['Rücklauf', block('ava-rueckimport'), 'Preise.x82', '12_Bodenbelaege/2_Vergabe/Ruecklaeufe/2026-11-19_Preise.x82'],
  ['Aufmaß', { kind: 'aufmass' }, 'Aufmass 1.d11', '12_Bodenbelaege/4_Abrechnung/Aufmass/2026-11-19_Aufmass_1.d11'],
];

describe('source → folder, the one table', () => {
  it.each(ROWS)('%s: %j %s', (word, origin, fileName, path) => {
    expect(inputFolderRow(origin, fileName).word).toBe(word);
    expect(pathOf(load(origin, fileName))).toBe(path);
  });

  it('every row of the table is reached by a test', () => {
    const reached = new Set(ROWS.map(([, origin, fileName]) => inputFolderRow(origin, fileName)));
    for (const row of INPUT_FOLDERS) expect(reached.has(row), row.word).toBe(true);
  });

  it('what cannot be told from facts lies in 01_Grundlagen/Sonstiges', () => {
    const cases: [InputOrigin, string][] = [
      [block('grundlagenregister'), 'Plan.pdf'], // Pläne and Dokumente: which, nobody said
      [block('ava-rueckimport'), 'Liste.xlsx'], // not a GAEB phase the block takes
      [block('plan-ansicht-pdf'), 'Plan.dwg'], // a plan block, but not a PDF
      [block('wandler'), 'Raumbuch.xlsx'], // the name says „Raumbuch“; the name is not read for meaning
      [{ kind: 'bausteindatei' }, 'Angebot.x84'], // no block type known
      [{ kind: 'bausteindatei', definition: null }, 'Modell.ifc'],
    ];
    for (const [origin, fileName] of cases) {
      expect(inputFolderRow(origin, fileName)).toBe(INPUT_FALLBACK);
      expect(pathOf(load(origin, fileName))).toMatch(/^01_Grundlagen\/Sonstiges\/2026-11-19_/);
    }
    expect(INPUT_FALLBACK.word).toBe('Datei');
  });
});

describe('a load as a FilingEntry', () => {
  it('carries the facts of the load and the bytes as loaded', () => {
    const { entry, hints } = inputFilingEntry(
      load({ kind: 'raumliste' }, 'Raumbuch EG.xlsx', { contentDate: '2026-10-14', track: 'boden', standNumber: 3, source: 'E-Mail Objektplanung' }),
    );
    expect(entry).toEqual({
      art: 'grundlage',
      unterart: 'Raumlisten',
      spur: 'boden',
      verwendetVon: [{ spur: 'boden' }],
      name: 'Raumbuch EG',
      dateiname: '2026-10-14_Raumbuch_EG',
      endung: 'xlsx',
      stand: '2026-10-14',
      eingang: '2026-11-19T09:30:00',
      quelle: 'E-Mail Objektplanung',
      bytes,
    });
    // 01_Grundlagen serves every Gewerk: the entry names none.
    expect(entry).not.toHaveProperty('gewerk');
    expect(hints).toEqual([]);
  });

  it('follows the office’s naming rule, {art} in words', () => {
    const r = inputFilingEntry(load(block('ava-rueckimport'), 'A.x84', { pattern: '{gewerk}_{art}_{version}_{name}', standNumber: 2 }));
    expect(filingPath(r.entry)).toBe('12_Bodenbelaege/2_Vergabe/Angebote/Bodenbelaege_Angebot_2_A.x84');
  });

  it('a naming rule that cannot be used gives way to the default, and says so', () => {
    const r = inputFilingEntry(load({ kind: 'ifc' }, 'Modell.ifc', { pattern: '{spur}_{name}' }));
    expect(r.entry.dateiname).toBe('2026-11-19_Modell');
    expect(r.hints[0]).toContain('{spur}');
  });

  it('a per-Gewerk file without a Gewerk lies under Projektweit, and says so', () => {
    const r = inputFilingEntry(load({ kind: 'aufmass' }, 'A.d11', { trade: ' ' }));
    expect(filingPath(r.entry)).toBe('Projektweit/4_Abrechnung/Aufmass/2026-11-19_A.d11');
    expect(r.hints[0]).toContain('Projektweit');
  });

  it('the same content for two Gewerke in 01_Grundlagen: one write, one skip, both uses noted', async () => {
    const a = inputFilingEntry(load({ kind: 'raumliste' }, 'Raumbuch.xlsx', { trade: 'Bodenbeläge', track: 'boden' })).entry;
    const b = inputFilingEntry(load({ kind: 'raumliste' }, 'Raumbuch.xlsx', { trade: 'Maler', track: 'maler' })).entry;
    const p = await planFiling(null, [a, b], { projekt: 'Bürohaus Lindenhof', jetzt: '2026-11-19T10:00:00' });
    const onFile = p.vorgaenge.filter((v) => 'pfad' in v && v.pfad === '01_Grundlagen/Raumlisten/2026-11-19_Raumbuch.xlsx');
    expect(onFile.map((v) => v.art)).toEqual(['anlegen', 'ueberspringen']);
    expect(p.manifest.dateien).toHaveLength(1);
    expect(p.manifest.dateien[0]?.verwendetVon).toEqual([{ spur: 'boden' }, { spur: 'maler' }]);
    expect(p.manifest.dateien[0]?.gewerk).toBeNull();
  });
});
