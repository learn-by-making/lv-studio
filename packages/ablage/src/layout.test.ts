import { describe, expect, it } from 'vitest';
import {
  type FilingEntry,
  filingPath,
  filingPathWithHints,
  kindForPhase,
  versionPath,
  tradeFolderName,
  correspondenceFolderName,
  FOLDER,
  isTradeKind,
  projectFolderName,
  TRADE_FOLDER,
  TRADE_PHASE_FOLDERS,
} from './layout.js';
import { MAX_RELATIVE_PATH } from './names.js';

const base: FilingEntry = {
  art: 'grundlage',
  unterart: 'Plaene',
  name: 'Grundriss EG',
  endung: 'pdf',
  fassung: 'Index C',
  stand: '2026-10-14',
  eingang: '2026-10-15T09:30:00',
  quelle: 'E-Mail Objektplanung',
};

const withoutVersion = (e: Partial<FilingEntry>): FilingEntry => {
  const { fassung: _f, unterart: _u, ...rest } = base;
  return { ...rest, ...e };
};

describe('Ordnerlayout', () => {
  it('nummeriert die Ordner sortierbar und ohne Sonderzeichen', () => {
    const nameList = Object.values(FOLDER).map((o) => o.ordner);
    expect(nameList).toEqual([...nameList].sort());
    for (const n of nameList) expect(n).toMatch(/^\d{2}_[A-Za-z_-]+$/);
    expect(nameList[0]).toBe('00_Projekt');
    expect(nameList.at(-1)).toBe('90_Sicherungen');
    // Gewerk first: only Projekt and Grundlagen before the Gewerke, 80 to 83 after.
    expect(nameList).toEqual([
      '00_Projekt',
      '01_Grundlagen',
      '80_Termine',
      '81_Offene_Punkte',
      '82_BIM-Pruefung',
      '83_Korrespondenz',
      '90_Sicherungen',
    ]);
  });

  it('hat in jedem Gewerk die vier Phasen in Janas Reihenfolge', () => {
    expect(TRADE_PHASE_FOLDERS.map((p) => p.ordner)).toEqual([
      '1_Ausschreibung',
      '2_Vergabe',
      '3_Nachtraege',
      '4_Abrechnung',
    ]);
    expect(TRADE_PHASE_FOLDERS.map((p) => p.titel)).toEqual([
      'Ausschreibung',
      'Vergabe',
      'Nachträge',
      'Abrechnung',
    ]);
    const phases = TRADE_PHASE_FOLDERS.map((p) => p.ordner as string);
    for (const o of Object.values(TRADE_FOLDER)) {
      expect(phases).toContain(o.ordner.split('/')[0]);
      expect(o.ordner).toMatch(/^[A-Za-z0-9_/-]+$/);
    }
    expect(isTradeKind('lv')).toBe(true);
    expect(isTradeKind('grundlage')).toBe(false);
    expect(isTradeKind('toString')).toBe(false);
  });

  it('legt Grundlagen nach Art mit Stand und Fassung ab', () => {
    expect(filingPath(base)).toBe('01_Grundlagen/Plaene/2026-10-14_Grundriss_EG_Index_C.pdf');
  });

  it('nimmt den Eingang, wenn kein Stand bekannt ist', () => {
    const { stand: _s, ...without } = withoutVersion({ unterart: 'Plaene' });
    expect(filingPath(without)).toBe('01_Grundlagen/Plaene/2026-10-15_Grundriss_EG.pdf');
  });

  it('meldet eine unbekannte Unterart und legt unter Sonstiges ab', () => {
    const r = filingPathWithHints({ ...base, unterart: 'Fotos' });
    expect(r.pfad.startsWith('01_Grundlagen/Sonstiges/')).toBe(true);
    expect(r.hinweise[0]).toContain('Fotos');
  });

  it('legt ein LV nach Los, Gewerk und Fassung ab', () => {
    const path = filingPath(
      withoutVersion({
        art: 'lv',
        gewerk: 'Bodenbeläge',
        losNr: '12',
        name: 'LV Bodenbeläge',
        endung: 'x83',
        fassung: 'Ausschreibung',
        stand: '2026-10-21',
      }),
    );
    expect(path).toBe(
      '12_Bodenbelaege/1_Ausschreibung/LV/2026-10-21_Ausschreibung/LV_Bodenbelaege.x83',
    );
  });

  it('kennzeichnet ein Gewerk ohne Losnummer, statt eine zu erfinden', () => {
    expect(tradeFolderName('Maler')).toBe('Los-offen_Maler');
    expect(tradeFolderName('Maler', '07')).toBe('07_Maler');
  });

  it('trennt beim Lese-LV Ausgang, Eingang und Hinweistabelle', () => {
    const e = withoutVersion({
      art: 'leselv',
      gewerk: 'Trockenbau',
      losNr: '05',
      name: 'Lese-LV Trockenbau',
      fassung: 'Lesung 1',
      stand: '2026-10-20',
    });
    expect(filingPath({ ...e, unterart: 'ausgang' })).toBe(
      '05_Trockenbau/1_Ausschreibung/Lese-LV/2026-10-20_Lesung_1/ausgang/Lese-LV_Trockenbau.pdf',
    );
    expect(filingPath({ ...e, unterart: 'eingang' })).toContain('/eingang/');
    expect(filingPath({ ...e, unterart: 'hinweise', name: 'hinweistabelle', endung: 'csv' })).toBe(
      '05_Trockenbau/1_Ausschreibung/Lese-LV/2026-10-20_Lesung_1/hinweistabelle.csv',
    );
  });

  it('legt Vergabe, Vortexte, Termine und Sicherungen an ihren Ort', () => {
    expect(
      filingPath(
        withoutVersion({
          art: 'vergabe',
          unterart: 'Angebote',
          gewerk: 'Maler',
          losNr: '7',
          name: 'Angebot Muster',
          endung: 'x84',
        }),
      ),
    ).toBe('7_Maler/2_Vergabe/Angebote/2026-10-14_Angebot_Muster.x84');
    expect(filingPath(withoutVersion({ art: 'vortext', name: 'Vorbemerkungen', endung: 'md' }))).toBe(
      'Projektweit/1_Ausschreibung/Vortexte/2026-10-14_Vorbemerkungen.md',
    );
    expect(
      filingPath(withoutVersion({ art: 'termine', name: 'Vergabeterminplan', endung: 'ics' })),
    ).toBe('80_Termine/2026-10-14_Vergabeterminplan.ics');
    expect(
      filingPath({
        ...base,
        art: 'sicherung',
        eingang: new Date(2026, 9, 21, 15, 10).toISOString(),
      }),
    ).toBe('90_Sicherungen/2026-10-21_1510/projekt.lvstudio');
    expect(filingPath({ ...base, art: 'projekt' })).toBe('00_Projekt/projekt.lvstudio');
  });

  it('bleibt unter der Pfadgrenze und sagt, dass gekürzt wurde', () => {
    const r = filingPathWithHints({
      ...base,
      art: 'leselv',
      unterart: 'eingang',
      gewerk: 'Technische Gebäudeausrüstung Heizung Lüftung Sanitär',
      losNr: '2026-LOS-0042',
      name: 'Lese-LV mit Kommentaren der Fachplanung Technische Gebäudeausrüstung',
      fassung: 'Lesung nach Abstimmung mit Bauherrschaft',
    });
    expect(r.pfad.length).toBeLessThanOrEqual(MAX_RELATIVE_PATH);
    expect(r.hinweise.some((h) => h.includes('gekürzt'))).toBe(true);
  });

  it('hängt Fassungsnummern ohne Überschreiben an', () => {
    expect(versionPath('01_Grundlagen/Plaene/a.pdf', 1)).toBe('01_Grundlagen/Plaene/a.pdf');
    expect(versionPath('01_Grundlagen/Plaene/a.pdf', 3)).toBe('01_Grundlagen/Plaene/a_F3.pdf');
  });

  it('ordnet Spuren den Ordnern zu', () => {
    expect(kindForPhase('mengen')).toBe('lv');
    expect(kindForPhase('export')).toBe('lv');
    expect(kindForPhase('texte')).toBe('vortext');
    expect(kindForPhase('offen')).toBe('offene-punkte');
    expect(projectFolderName('Bürohaus Lindenhof')).toBe('Buerohaus_Lindenhof');
  });
});

describe('Gewerk zuerst, vier Phasen', () => {
  const trade = (e: Partial<FilingEntry>): FilingEntry =>
    withoutVersion({ gewerk: 'Bodenbeläge', losNr: '12', ...e });

  it('legt jede Gewerk-Art in ihre Phase', () => {
    const at = (e: Partial<FilingEntry>) => filingPath(trade(e));
    expect(at({ art: 'mengenermittlung', name: 'Bauteilliste', endung: 'xlsx' })).toBe(
      '12_Bodenbelaege/1_Ausschreibung/Mengenermittlung/2026-10-14_Bauteilliste.xlsx',
    );
    expect(at({ art: 'preisermittlung', name: 'Preisspiegel 2025', endung: 'xlsx' })).toBe(
      '12_Bodenbelaege/1_Ausschreibung/Preisermittlung/2026-10-14_Preisspiegel_2025.xlsx',
    );
    expect(at({ art: 'vorlage', unterart: 'Eigene-LV', name: 'Muster', endung: 'x83' })).toBe(
      '12_Bodenbelaege/1_Ausschreibung/Vorlagen/Eigene-LV/2026-10-14_Muster.x83',
    );
    // The older name of the same sub-kind: a new file goes to Eigene-LV, without a hint, never to Fremd-LV.
    const old = filingPathWithHints(trade({ art: 'vorlage', unterart: 'Buero-LV', name: 'Muster', endung: 'x83' }));
    expect(old).toEqual({ pfad: '12_Bodenbelaege/1_Ausschreibung/Vorlagen/Eigene-LV/2026-10-14_Muster.x83', hinweise: [] });
    expect(at({ art: 'vorlage', name: 'Fremd', endung: 'x83' })).toBe(
      '12_Bodenbelaege/1_Ausschreibung/Vorlagen/Fremd-LV/2026-10-14_Fremd.x83',
    );
    expect(at({ art: 'produkt', name: 'Leitfabrikate', endung: 'xlsx' })).toBe(
      '12_Bodenbelaege/1_Ausschreibung/Produkte/2026-10-14_Leitfabrikate.xlsx',
    );
    expect(at({ art: 'vortext', name: 'Vorbemerkungen', endung: 'md' })).toBe(
      '12_Bodenbelaege/1_Ausschreibung/Vortexte/2026-10-14_Vorbemerkungen.md',
    );
    expect(at({ art: 'vergabe', unterart: 'Preisspiegel', name: 'Preisspiegel', endung: 'xlsx' })).toBe(
      '12_Bodenbelaege/2_Vergabe/Preisspiegel/2026-10-14_Preisspiegel.xlsx',
    );
    expect(at({ art: 'vergabe', unterart: 'Auftrag', name: 'Auftrag', endung: 'x86' })).toBe(
      '12_Bodenbelaege/2_Vergabe/Auftrag/2026-10-14_Auftrag.x86',
    );
    expect(at({ art: 'nachtrag', name: 'NA 1 Mehrmengen', endung: 'pdf' })).toBe(
      '12_Bodenbelaege/3_Nachtraege/2026-10-14_NA_1_Mehrmengen.pdf',
    );
    expect(at({ art: 'abrechnung', unterart: 'Aufmass', name: 'Aufmass 1', endung: 'd11' })).toBe(
      '12_Bodenbelaege/4_Abrechnung/Aufmass/2026-10-14_Aufmass_1.d11',
    );
    expect(at({ art: 'abrechnung', unterart: 'Rechnungen', name: 'AR 1', endung: 'pdf' })).toBe(
      '12_Bodenbelaege/4_Abrechnung/Rechnungen/2026-10-14_AR_1.pdf',
    );
  });

  it('rät in der Abrechnung keinen Unterordner und sagt es', () => {
    const r = filingPathWithHints(trade({ art: 'abrechnung', unterart: 'Fotos', name: 'Foto', endung: 'jpg' }));
    expect(r.pfad).toBe('12_Bodenbelaege/4_Abrechnung/2026-10-14_Foto.jpg');
    expect(r.hinweise[0]).toContain('ohne Unterordner');
  });

  it('legt eine Gewerk-Art ohne Gewerk unter Projektweit ab', () => {
    expect(filingPath(withoutVersion({ art: 'nachtrag', name: 'NA', endung: 'pdf' }))).toBe(
      'Projektweit/3_Nachtraege/2026-10-14_NA.pdf',
    );
  });

  it('nimmt einen Namen aus der Namensregel statt Datum_Name_Fassung', () => {
    expect(
      filingPath({ ...base, unterart: 'Raumlisten', dateiname: '2026-10-14_Raumbuch_V3', endung: 'xlsx' }),
    ).toBe('01_Grundlagen/Raumlisten/2026-10-14_Raumbuch_V3.xlsx');
  });

  it('bleibt in jeder Art auch mit langem Gewerk, Fassung und Namen unter der Pfadgrenze', () => {
    const long = {
      gewerk: 'Technische Gebäudeausrüstung Heizung Lüftung Sanitär Elektro',
      losNr: '2026-LOS-0042',
      name: 'Ein sehr langer Dateiname aus der Fachplanung mit Index und Datum und noch mehr',
      fassung: 'Lesung nach Abstimmung mit Bauherrschaft',
      endung: 'xlsx',
    };
    const kinds: Partial<FilingEntry>[] = [
      ...Object.keys(TRADE_FOLDER).map((art) => ({ art: art as FilingEntry['art'] })),
      { art: 'vorlage', unterart: 'Herstellertexte' },
      { art: 'leselv', unterart: 'eingang' },
      { art: 'abrechnung', unterart: 'Rechnungen' },
      { art: 'grundlage', unterart: 'Kostenberechnung' },
    ];
    for (const k of kinds) {
      for (const named of [{}, { dateiname: `2026-10-14_${'x'.repeat(95)}` }]) {
        const r = filingPathWithHints({ ...base, ...long, ...k, ...named });
        expect(r.pfad.length, r.pfad).toBeLessThanOrEqual(MAX_RELATIVE_PATH);
      }
    }
  });
});

describe('Korrespondenz (0040)', () => {
  it('legt eine E-Mail mit Anhängen in einen eigenen Ordner unter 83_Korrespondenz', () => {
    const folder = correspondenceFolderName(
      '2026-10-15',
      'Henrike Sandvoß',
      'Offene Punkte Zwischenstand 2',
    );
    expect(folder).toBe('2026-10-15_Henrike_Sandvoss_Offene_Punkte_Zwischenstand_2');
    expect(folder.length).toBeLessThanOrEqual(60);
    const base = {
      art: 'korrespondenz' as const,
      unterart: folder,
      eingang: '2026-10-15T09:41:07+02:00',
      quelle: 'E-Mail',
    };
    expect(filingPath({ ...base, name: 'Nachricht', endung: 'eml' })).toBe(
      `83_Korrespondenz/${folder}/Nachricht.eml`,
    );
    expect(filingPath({ ...base, name: 'KH-A-202 Index d', endung: 'pdf' })).toBe(
      `83_Korrespondenz/${folder}/KH-A-202_Index_d.pdf`,
    );
    expect(FOLDER.korrespondenz.ordner).toBe('83_Korrespondenz');
  });
});
