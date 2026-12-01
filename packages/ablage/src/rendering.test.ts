import { readZipStored } from '@lv-studio/datei';
import { describe, expect, it } from 'vitest';
import {
  csvCell,
  foundationsRegisterCsv,
  indexHtml,
  readmeText,
  protocolRows,
} from './rendering.js';
import { FOLDER } from './layout.js';
import { planFiling } from './plan.js';
import { filingAsZip } from './zip.js';

async function example() {
  return planFiling(
    null,
    [
      {
        art: 'grundlage',
        unterart: 'Raumlisten',
        name: 'Raumbuch <Entwurf> & Co',
        endung: 'xlsx',
        fassung: 'Index B',
        stand: '2026-10-14',
        eingang: '2026-10-15T09:30:00',
        quelle: 'E-Mail; Objektplanung',
        text: 'Raum;Fläche',
        verwendetVon: [{ spur: 'mengen-boden', lvFassung: 'Ausschreibung' }],
      },
      {
        art: 'lv',
        gewerk: 'Bodenbeläge',
        losNr: '12',
        name: 'LV Bodenbeläge',
        endung: 'x83',
        fassung: 'Ausschreibung',
        stand: '2026-10-21',
        eingang: '2026-10-21T09:00:00',
        quelle: 'erzeugt',
        text: '<GAEB/>',
      },
    ],
    {
      projekt: 'Bürohaus Lindenhof',
      jetzt: '2026-10-21T10:00:00',
      protokoll: [{ at: '2026-10-21T08:00:00', who: 'Planung', what: 'Projekt angelegt' }],
    },
  );
}

describe('lesbare Dateien', () => {
  it('LIESMICH erklärt jeden Ordner', () => {
    const text = readmeText('Bürohaus Lindenhof', '2026-10-21');
    for (const o of Object.values(FOLDER)) expect(text).toContain(o.ordner);
    expect(text).toContain('certutil -hashfile');
    expect(text).toContain('\r\n');
    // „Datei-ID“, once said what it is; the word „Prüfsumme“ no more.
    expect(text).toContain('Datei-ID: SHA-256 des Dateiinhalts');
    expect(text).not.toMatch(/Prüfsumme|PRÜFSUMME/);
  });

  it('das Grundlagenregister nennt Stand, Eingang, Prüfsumme und Verwendung', async () => {
    const p = await example();
    const csv = foundationsRegisterCsv(p.manifest);
    const lines = csv.replace(/^﻿/, '').trim().split('\r\n');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain('Datei_ID_SHA256');
    expect(lines[1]).toContain('2026-10-14');
    expect(lines[1]).toContain('"E-Mail; Objektplanung"');
    expect(lines[1]).toContain('mengen-boden (Ausschreibung)');
    expect(lines[1]).toContain(p.manifest.dateien[0]!.sha256);
  });

  it('CSV-Zellen entschärfen Formeln', () => {
    expect(csvCell('=SUMME(A1)')).toBe("'=SUMME(A1)");
    expect(csvCell('-12,5')).toBe('-12,5');
    expect(csvCell(null)).toBe('');
  });

  it('das Protokoll ist eine JSON-Zeile je Eintrag', () => {
    const log = [
      { at: 'a', who: 'b', what: 'c' },
      { at: 'd', who: 'e', what: 'f', track: 's' },
    ];
    const lines = protocolRows(log, 1).trim().split('\n');
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0]!)).toEqual({ am: 'd', wer: 'e', was: 'f', spur: 's' });
  });

  it('index.html listet jede Datei, ohne Skript und ohne externe Adresse', async () => {
    const p = await example();
    const page = indexHtml(p.manifest);
    expect(page).not.toMatch(/https?:/i);
    expect(page).not.toMatch(/<script/i);
    expect(page).toContain('<th>Datei-ID (SHA-256 des Dateiinhalts)</th>');
    expect(page).not.toContain('Prüfsumme');
    expect(page).not.toMatch(/\/\/[a-z]/i);
    expect(page).toContain('Raumbuch &lt;Entwurf&gt; &amp; Co');
    expect(page).toContain('Index B');
    expect(page).toContain(p.manifest.dateien[1]!.sha256);
    expect(page).toContain(
      'href="../12_Bodenbelaege/1_Ausschreibung/LV/2026-10-21_Ausschreibung/LV_Bodenbelaege.x83"',
    );
  });
});

const readZip = (zip: Uint8Array) => new Map(Object.entries(readZipStored(zip)));

describe('ablageAlsZip', () => {
  it('packt den Plan unter dem Projektordner', async () => {
    const p = await example();
    const zip = filingAsZip(p);
    expect(zip.dateiname).toBe('Buerohaus_Lindenhof_Ablage_2026-10-21.zip');
    const content = readZip(zip.daten);
    expect([...content.keys()]).toContain('Buerohaus_Lindenhof/00_Projekt/manifest.json');
    expect([...content.keys()]).toContain('Buerohaus_Lindenhof/00_Projekt/LIESMICH.txt');
    expect([...content.keys()]).toContain(
      'Buerohaus_Lindenhof/12_Bodenbelaege/1_Ausschreibung/LV/2026-10-21_Ausschreibung/LV_Bodenbelaege.x83',
    );
    const lv = content.get(
      'Buerohaus_Lindenhof/12_Bodenbelaege/1_Ausschreibung/LV/2026-10-21_Ausschreibung/LV_Bodenbelaege.x83',
    );
    expect(lv).toBeDefined();
    if (lv) expect(new TextDecoder().decode(lv)).toBe('<GAEB/>');
  });

  it('legt angehängte Protokollzeilen getrennt und benannt ab', async () => {
    const firstOnly = await example();
    const secondValue = await planFiling(firstOnly.manifest, [], {
      projekt: 'Bürohaus Lindenhof',
      jetzt: '2026-10-22T10:00:00',
      protokoll: [
        { at: '2026-10-21T08:00:00', who: 'Planung', what: 'Projekt angelegt' },
        { at: '2026-10-22T08:00:00', who: 'Planung', what: 'Lese-LV verschickt' },
      ],
    });
    const zip = filingAsZip(secondValue);
    const nameList = [...readZip(zip.daten).keys()];
    expect(nameList).toContain('Buerohaus_Lindenhof/00_Projekt/protokoll_ab_Zeile_2.jsonl');
    expect(nameList).not.toContain('Buerohaus_Lindenhof/00_Projekt/protokoll.jsonl');
    expect(zip.hinweise[0]).toContain('anhängen');
  });
});
