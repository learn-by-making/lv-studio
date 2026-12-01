import { createHash } from 'node:crypto';
import { readZipStored } from '@lv-studio/datei';
import { describe, expect, it } from 'vitest';
import {
  BLOCK_FORMAT,
  readBlock,
  writeBlock,
  type OwnBlock,
} from './format.js';
import { inLibrary } from './register.js';
import {
  communityId,
  communityBundle,
  readme,
  withTierInLibrary,
  publicBundle,
  personalDataIn,
  tierReport,
  tierCheck,
  TEAM_FOLDER,
  teamFile,
  setSharing,
  publicationCheck,
} from './tiers.js';
import { fromSourceTable } from './table.js';
import { exportBlock, checkImport, PRIVATE_HINT, visibilityOf } from './sharing.js';

/** Invented door list (no person, no place). */
const EXAMPLE = fromSourceTable(
  {
    header: ['Tür-Nr.', 'Typ', 'Material', 'Fabrikat'],
    rows: [
      ['T1', 'Innentür', 'Holz', 'Musterwerk TB 40'],
      ['T2', 'Innentür', 'Holz', ''],
      ['T3', 'Innentür', 'Stahl', ''],
    ],
  },
  'tueren.csv',
);

const DESCRIPTION =
  'Liest eine Türliste (Tür-Nr., Typ, Material) und erzeugt je Typ und Material eine LV-Position mit der Anzahl der Türen als Menge.';

function block(extra: Partial<OwnBlock> = {}): OwnBlock {
  return {
    format: BLOCK_FORMAT,
    id: 'gemeinschaft.tueren-einfach',
    name: 'Türen einfach',
    beschreibung: DESCRIPTION,
    autor: 'Planer-Pseudonym',
    version: '1.0.0',
    eingaenge: ['list'],
    ausgaenge: ['positions'],
    teile: [
      {
        art: 'spalten',
        felder: [
          { feld: 'nr', ueberschriften: ['Tür-Nr.'], pflicht: true },
          { feld: 'typ', ueberschriften: ['Typ'] },
          { feld: 'material', ueberschriften: ['Material'] },
          { feld: 'fabrikat', ueberschriften: ['Fabrikat'] },
        ],
      },
      {
        art: 'vorlage',
        kurztext: '{typ} {material}',
        langtext: 'Tür liefern und einbauen.\nFabrikat: {fabrikat}',
        menge: { art: 'anzahl' },
        einheit: 'Stk',
      },
      { art: 'gruppieren', spalten: ['typ', 'material'], menge: 'anzahl' },
    ],
    ...extra,
  };
}

const ready = (b = block()) =>
  setSharing(b, 'oeffentlich', {
    lizenz: 'CC0-1.0',
    beispiel: { datei: 'beispiel.csv', fiktiv: true },
  });

describe('Format: das optionale Feld „teilen“', () => {
  it('wird gelesen, kanonisch geschrieben und fehlt es, ist der Baustein privat', () => {
    const b = setSharing(block(), 'team', { schlagworte: ['Türen'], lizenz: 'Apache-2.0' });
    const r = readBlock(writeBlock(b));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.block.teilen).toEqual({
      sichtbarkeit: 'team',
      lizenz: 'Apache-2.0',
      schlagworte: ['Türen'],
    });
    expect(visibilityOf(block())).toBe('privat');
    expect(writeBlock(block())).not.toContain('teilen');
  });

  it('streng: unbekanntes Feld, fremde Lizenz, Pfad im Beispielnamen werden abgelehnt', () => {
    const raw = JSON.parse(writeBlock(block()));
    const included = (sharing: unknown) => readBlock(JSON.stringify({ ...raw, teilen: sharing }));
    const a = included({ sichtbarkeit: 'weltweit' });
    const b = included({ sichtbarkeit: 'team', geheim: 1 });
    const c = included({ sichtbarkeit: 'oeffentlich', lizenz: 'MIT' });
    const d = included({ sichtbarkeit: 'oeffentlich', beispiel: { datei: '../x.csv', fiktiv: true } });
    expect(a.ok || b.ok || c.ok || d.ok).toBe(false);
    if (!a.ok) expect(a.reasons.join(' ')).toContain('Sichtbarkeit „weltweit“');
    if (!b.ok) expect(b.reasons.join(' ')).toContain('unbekanntes Feld „geheim“');
    if (!c.ok) expect(c.reasons.join(' ')).toContain('Lizenz „MIT“');
    if (!d.ok) expect(d.reasons.join(' ')).toContain('Pfad');
  });

  it('teilenSetzen: leere Liste entfernt das Feld, undefined behält es', () => {
    const b = setSharing(block(), 'oeffentlich', { schlagworte: ['a'], kontakt: 'x' });
    const c = setSharing(b, 'oeffentlich', { schlagworte: [], kontakt: undefined });
    expect(c.teilen).toEqual({ sichtbarkeit: 'oeffentlich', kontakt: 'x' });
  });
});

describe('Prüfseite zeigt Stufe und Lizenz', () => {
  it('privat: „privat — nicht zum Weitergeben gedacht“', () => {
    const r = checkImport(exportBlock(block()).content, []);
    expect(r.ok && r.sichtbarkeitText).toBe(PRIVATE_HINT);
    expect(r.ok && r.lizenz).toBe(null);
  });
  it('gemeinschaft mit Lizenz', () => {
    const r = checkImport(exportBlock(ready()).content, []);
    expect(r.ok && r.sichtbarkeit).toBe('oeffentlich');
    expect(r.ok && r.lizenz).toContain('CC0-1.0');
  });
});

describe('Personendaten-Muster', () => {
  it.each([
    ['Rückfragen an buero@example.org', 'E-Mail-Adresse'],
    ['Tel. 030 1234 5678', 'Telefonnummer'],
    ['+49 (0)171 2345678', 'Telefonnummer'],
    ['Konto DE89 3704 0044 0532 0130 00', 'IBAN'],
    ['Lieferung Musterstraße 12', 'Straße mit Hausnummer'],
    ['Am Hafen, Kranweg 3a', 'Straße mit Hausnummer'],
    ['Bauherr Meier wünscht Eiche', 'Name einer Person'],
    ['Abstimmung mit Frau Schulze', 'Name einer Person'],
    ['Projekt: Lindenhof', 'Projektname'],
  ])('%s → %s', (text, kind) => {
    expect(personalDataIn(text).join(' ')).toContain(kind);
  });

  it.each([
    'Türelement liefern und einbauen.',
    'Breite 0,885 m, Höhe 2,135 m',
    'T0.54 · 01.10.2026 · Pos. 01.0010',
    'Feuerschutz T30-RS',
    'Bauherrschaft entscheidet über die Oberfläche.',
  ])('kein Treffer: %s', (text) => {
    expect(personalDataIn(text)).toEqual([]);
  });
});

describe('veroeffentlichungsCheck', () => {
  it('ein sauberer Baustein mit Lizenz und fiktivem Beispiel besteht', () => {
    const p = publicationCheck(ready(), EXAMPLE);
    expect(p.blocking).toEqual([]);
    expect(p.notable).toEqual([]);
    expect(p.ok).toBe(true);
    expect(p.hints.some((h) => h.place === 'Beispiel' && h.text.includes('Position'))).toBe(true);
  });

  it('meldet jede blockierende Lücke mit Ort', () => {
    const b = setSharing(
      block({ beschreibung: 'Türen.', autor: ' ', id: 'buero-muster.tueren' }),
      'oeffentlich',
    );
    const p = publicationCheck(b);
    const places = p.blocking.map((f) => f.place);
    expect(p.ok).toBe(false);
    expect(places).toEqual(
      expect.arrayContaining([
        'Teilen › lizenz',
        'Baustein › beschreibung',
        'Baustein › autor',
        'Teilen › beispiel',
      ]),
    );
    // A office namespace is a hint, not a block.
    expect(p.hints.find((h) => h.place === 'Baustein › id')?.text).toContain(
      'gemeinschaft.tueren',
    );
    expect(communityId('buero-muster.tueren')).toBe('gemeinschaft.tueren');
  });

  it('Beschreibung lang genug, sagt aber nicht, was sie erzeugt', () => {
    const b = ready(
      block({
        beschreibung:
          'Liest eine Türliste mit Nummer, Typ und Material aus einem Büro, das viel mit Holz arbeitet und gern Türen plant.',
      }),
    );
    const p = publicationCheck(b, EXAMPLE);
    expect(p.blocking.map((f) => f.text).join(' ')).toContain('nicht, was der Baustein erzeugt');
  });

  it('Personendaten in Definition und Beispiel: Fund mit Ort, blockiert', () => {
    const b = ready();
    const template = b.teile[1];
    if (template?.art !== 'vorlage') throw new Error('Vorlage erwartet');
    const withMail = {
      ...b,
      teile: [
        b.teile[0],
        { ...template, langtext: 'Rückfragen: info@buero-beispiel.example' },
        b.teile[2],
      ],
    } as OwnBlock;
    const tab = fromSourceTable(
      {
        header: ['Tür-Nr.', 'Typ', 'Material', 'Bemerkung'],
        rows: [['T1', 'Innentür', 'Holz', 'Bauherr Meier']],
      },
      'b.csv',
    );
    const p = publicationCheck(withMail, tab);
    expect(p.ok).toBe(false);
    expect(p.blocking).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          place: 'Teil 2 (Textvorlage) › langtext',
          text: expect.stringContaining('E-Mail-Adresse'),
        }),
        expect.objectContaining({
          place: 'Beispiel, Zeile 2, Spalte „Bemerkung“',
          text: expect.stringContaining('Name einer Person'),
        }),
      ]),
    );
  });

  it('Beispiel nicht als fiktiv bestätigt → blockiert', () => {
    const b = setSharing(ready(), 'oeffentlich', {
      beispiel: { datei: 'beispiel.csv', fiktiv: false },
    });
    expect(
      publicationCheck(b, EXAMPLE)
        .blocking.map((f) => f.text)
        .join(' '),
    ).toContain('fiktiv');
  });

  it('angehakte Produktspalte ist „auffällig“ und blockiert, bis der Lizenzgeber bestätigt', () => {
    const b = ready();
    const v = b.teile[1];
    if (v?.art !== 'vorlage') throw new Error('Vorlage erwartet');
    const included = {
      ...b,
      teile: [b.teile[0], { ...v, produktNennen: ['fabrikat'] }, b.teile[2]],
    } as OwnBlock;
    const without = publicationCheck(included, EXAMPLE);
    expect(without.ok).toBe(false);
    expect(without.notable[0]?.text).toContain('Auffällig');
    const confirmed = publicationCheck(included, EXAMPLE, { productNamesConfirmed: true });
    expect(confirmed.ok).toBe(true);
    expect(tierReport(without).some((z) => z.startsWith('AUFFÄLLIG'))).toBe(true);
  });

  it('bestätigter Faktor: Hinweis, und im Paket unbestätigt', async () => {
    const b = ready();
    const included = {
      ...b,
      teile: [
        b.teile[0],
        {
          art: 'faktor',
          spalte: 'nr',
          ziel: 'x',
          einheit: 'Stk',
          faktor: { label: 'Zuschlag', value: 1, unit: '', source: 'planer', confirmed: true },
        },
        ...b.teile.slice(1),
      ],
    } as OwnBlock;
    const p = publicationCheck(included, EXAMPLE);
    expect(p.hints.some((h) => h.text.includes('Bestätigung reist nicht mit'))).toBe(true);
    const bundle = await publicBundle(included, EXAMPLE);
    expect(bundle.ok).toBe(true);
    if (!bundle.ok) return;
    const f = bundle.block.teile.find((t) => t.art === 'faktor');
    expect(f?.art === 'faktor' && f.faktor.confirmed).toBe(false);
  });
});

describe('Format: alte Stufennamen', () => {
  it.each([
    ['buero', 'team'],
    ['intern', 'team'],
    ['gemeinschaft', 'oeffentlich'],
  ])('„%s“ wird als „%s“ gelesen, mit Hinweis', (old, fresh) => {
    const raw = { ...JSON.parse(writeBlock(block())), teilen: { sichtbarkeit: old } };
    const r = readBlock(JSON.stringify(raw));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.block.teilen).toEqual({ sichtbarkeit: fresh });
    expect(r.hints?.join(' ')).toContain(`‚${old}‘ heißt jetzt ‚${fresh}‘`);
    expect(writeBlock(r.block)).toContain(`"sichtbarkeit": "${fresh}"`);
    expect(raw.teilen.sichtbarkeit).toBe(old);
    const without = readBlock(writeBlock(block()));
    expect(without.ok && without.hints).toBeUndefined();
  });
});

describe('Stufen privat und team', () => {
  it('privat: gültige Definition genügt; Ziel ist die eigene Bibliothek', () => {
    const p = tierCheck(block(), 'privat');
    expect(p.ok).toBe(true);
    expect(p.target).toContain('Browser');
  });
  it('team: Datei für 12_Bausteine mit Stufe team', () => {
    const d = teamFile(block());
    expect(d.filePath).toBe(`${TEAM_FOLDER}/gemeinschaft.tueren-einfach-1.0.0.lvbaustein.json`);
    expect(JSON.parse(d.content).teilen).toEqual({ sichtbarkeit: 'team' });
    const p = tierCheck(block(), 'team');
    expect(p.ok).toBe(true);
    expect(p.hints.map((h) => h.text).join(' ')).toContain('<Ablage>/12_Bausteine/');
  });
  it('eine ungültige Definition blockiert jede Stufe', () => {
    const broken = block({ ausgaenge: ['lv' as 'positions'] });
    for (const s of ['privat', 'team', 'oeffentlich'] as const) {
      expect(tierCheck(broken, s, EXAMPLE).ok).toBe(false);
    }
  });
});

describe('oeffentlichesPaket', () => {
  it('der alte Name gemeinschaftsPaket bleibt eine Release lang', () => {
    expect(communityBundle).toBe(publicBundle);
  });

  it('ZIP mit Definition, LIESMICH.md, beispiel.csv und stimmenden Prüfsummen', async () => {
    const r = await publicBundle(ready(), EXAMPLE);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.name).toBe('gemeinschaft.tueren-einfach-1.0.0.lvbaustein.zip');
    const files = readZipStored(r.bytes);
    expect(Object.keys(files).sort()).toEqual(
      [
        'LIESMICH.md',
        'beispiel.csv',
        'gemeinschaft.tueren-einfach-1.0.0.lvbaustein.json',
        'datei-ids.txt',
      ].sort(),
    );
    const text = (n: string) => new TextDecoder().decode(files[n]);
    const def = readBlock(text('gemeinschaft.tueren-einfach-1.0.0.lvbaustein.json'));
    expect(def.ok && def.block.teilen).toEqual({
      sichtbarkeit: 'oeffentlich',
      lizenz: 'CC0-1.0',
      beispiel: { datei: 'beispiel.csv', fiktiv: true },
    });
    const read = text('LIESMICH.md');
    expect(read).toContain('Datei-ID: SHA-256 des Dateiinhalts');
    expect(read).not.toContain('Prüfsumme');
    for (const s of [
      'Enthält keinen Programmcode',
      'CC0-1.0',
      'Planer-Pseudonym',
      'beispiel.csv',
      'Einlesen',
      'Spalten zuordnen',
    ]) {
      expect(read).toContain(s);
    }
    for (const row of text('datei-ids.txt').trim().split('\n')) {
      const [sum, name] = row.split('  ');
      const h = createHash('sha256')
        .update(files[name as string] as Uint8Array)
        .digest('hex');
      expect(h).toBe(sum);
    }
    // Deterministic: same input, same bytes.
    const r2 = await publicBundle(ready(), EXAMPLE);
    expect(r2.ok && Buffer.from(r2.bytes).equals(Buffer.from(r.bytes))).toBe(true);
  });

  it('xlsx-Beispiel wird frisch geschrieben', async () => {
    const r = await publicBundle(ready(), EXAMPLE, { format: 'xlsx' });
    expect(r.ok && Object.keys(readZipStored(r.bytes))).toContain('beispiel.xlsx');
  });

  it('besteht die Prüfung nicht → kein Paket', async () => {
    const r = await publicBundle(block(), EXAMPLE);
    expect(r.ok).toBe(false);
    expect(r.check.blocking.length).toBeGreaterThan(0);
  });

  it('LIESMICH nennt Lesen, Spalten und Erzeugen', () => {
    const l = readme(ready(), 'beispiel.csv', EXAMPLE);
    expect(l).toContain('## Was er liest');
    expect(l).toContain('nr ← Tür-Nr.');
  });
});

describe('mitStufeInBibliothek', () => {
  it('nur die Stufe geändert → gleiche Version wird ersetzt, nicht abgelehnt', () => {
    const lib = inLibrary([], block()).library;
    const a = withTierInLibrary(lib, setSharing(block(), 'team'));
    expect(a.status).toBe('update');
    expect(a.library[0]?.teilen?.sichtbarkeit).toBe('team');
    // Different parts, same version: still a conflict.
    const b = withTierInLibrary(lib, { ...block(), name: 'anders' });
    expect(b.status).toBe('konflikt');
  });
});
