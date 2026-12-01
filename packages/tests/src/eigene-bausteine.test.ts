import { readdirSync, readFileSync } from 'node:fs';
import { generateInto } from '@lv-studio/core';
import {
  fromSourceTable,
  BLOCK_SCHEMA,
  readBlock,
  writeBlock,
  type OwnBlock,
  execute,
  roomsAsTable,
} from '@lv-studio/eigene-bausteine';
import {
  measurementTables,
  nameSymbol,
  readLabels,
  planView,
  roomsFromLabels,
  symbolGroups,
  symbolCandidates,
  countPerRoom,
  rowsFromCount,
} from '@lv-studio/plaene';
import { describe, expect, it } from 'vitest';
import { BEISPIELE, bytesOf, importRooms, tableOf } from './demo-helpers.js';

/**
 * The three example own blocks in `beispiele/eigene-bausteine/` against the
 * demo files (decision 0043). They run through the interpreter the runner
 * uses; their proposals become an LV only through core's `generateInto`.
 */

const ORDNER = `${BEISPIELE}eigene-bausteine/`;
const lies = (name: string): OwnBlock => {
  const r = readBlock(readFileSync(ORDNER + name, 'utf-8'));
  if (!r.ok) throw new Error(`${r.error} ${r.reasons.join(' | ')}`);
  return r.block;
};
const TUEREN = 'buero-muster.tueren-zu-lv-1.0.0.lvbaustein.json';
const ABLAEUFE = 'buero-muster.bodenablaeufe-aus-planzaehlung-1.0.0.lvbaustein.json';
const BELAG = 'buero-muster.raeume-ohne-belag-1.0.0.lvbaustein.json';

describe('Beispiel-Bausteine (Dateien)', () => {
  it('alle drei lesen sich, heißen nach Id und Version und sind kanonisch geschrieben', () => {
    const dateien = readdirSync(ORDNER).filter((n) => n.endsWith('.lvbaustein.json'));
    expect(dateien.sort()).toEqual([ABLAEUFE, BELAG, TUEREN].sort());
    for (const n of dateien) {
      const b = lies(n);
      expect(n).toBe(`${b.id}-${b.version}.lvbaustein.json`);
      expect(JSON.parse(writeBlock(b))).toEqual(
        JSON.parse(readFileSync(ORDNER + n, 'utf-8')),
      );
    }
  });

  it('das Schema-Dokument entspricht dem exportierten Schema', () => {
    const pfad = new URL(
      '../../eigene-bausteine/schema/lvstudio-baustein-1.schema.json',
      import.meta.url,
    );
    expect(JSON.parse(readFileSync(pfad, 'utf-8'))).toEqual(
      JSON.parse(JSON.stringify(BLOCK_SCHEMA)),
    );
  });
});

describe('Türliste → LV (Büro-Variante) gegen Tuerliste_Sonnenhof_EG.csv', () => {
  const lauf = execute(lies(TUEREN), [
    fromSourceTable(tableOf('Tuerliste_Sonnenhof_EG.csv'), 'Tuerliste_Sonnenhof_EG.csv'),
  ]);
  const p = lauf.positions?.proposals ?? [];

  it('52 Zeilen: 46 in 9 Positionen, 6 Fenstertüren ohne Regel gemeldet', () => {
    expect(lauf.rowsIn).toBe(52);
    expect(p).toHaveLength(9);
    expect(p.reduce((n, x) => n + x.quantity, 0)).toBe(46);
    expect(lauf.discarded).toHaveLength(6);
    expect(new Set(lauf.discarded.map((v) => v.reason))).toEqual(
      new Set(['keine Regel trifft zu — Zeile gemeldet, nicht erfunden']),
    );
    expect(lauf.positions?.titles).toEqual([
      { key: '02', name: 'Außentüren' },
      { key: '01', name: 'Innentüren' },
      { key: '03', name: 'Feuer- und Rauchschutztüren' },
    ]);
  });

  it('kein Fabrikat im Text (nicht angehakt), und das wird gemeldet', () => {
    expect(p.some((x) => x.longText.includes('Musterwerk'))).toBe(false);
    expect(
      lauf.positions?.warnings.find((w) => w.kind === 'eigenerBausteinProdukt')?.text,
    ).toContain('nicht ausgeschrieben');
  });

  it('T0.54 ohne Breite: eigene Position, Maßzeile weggelassen und gemeldet', () => {
    const ohne = p.find((x) => x.contributions.some((c) => c.roomId === 'T0.54'));
    expect(ohne?.quantity).toBe(1);
    expect(ohne?.longText).toBe('Türelement liefern und einbauen.\nMaterial: Holz');
    const vorlage = lauf.parts.find((t) => t.kind === 'vorlage');
    expect(
      vorlage?.messages.some(
        (m) => m.text.includes('Lichtes Durchgangsmaß') && m.text.includes('„breite“ leer'),
      ),
    ).toBe(true);
  });

  it('Brandschutztüren: die doppelte T0.18 zählt mit, Aufschlüsselung je Tür', () => {
    const bs = p.find((x) => x.shortText === 'Brandschutztür T30-RS, Stahl');
    expect(bs?.quantity).toBe(2);
    expect(bs?.contributions.map((c) => [c.subjectKind, c.roomId])).toEqual([
      ['tuer', 'T0.08'],
      ['tuer', 'T0.18'],
    ]);
    expect(bs?.formula).toBe(
      'aus eigenem Baustein Türliste → LV (Büro-Variante) v1.0.0, Feuer- und Rauchschutz, Tuerliste_Sonnenhof_EG.csv, Zeile 9, 20: Anzahl Zeilen = 2',
    );
  });

  it('erst core macht daraus ein LV; kein Preis wird erfunden', () => {
    const lv = generateInto(lauf.positions as NonNullable<typeof lauf.positions>, {
      moduleKey: 'eigen',
    });
    expect(lv.positions).toHaveLength(9);
    expect(lv.positions.every((x) => x.unitPrice === null)).toBe(true);
  });
});

describe('Bodenabläufe aus Planzählung gegen 07_Grundriss_EG_Vektor.pdf (Kranhafen)', () => {
  it('3 Abläufe in 2 Räumen → 1 Position; die Raumzeile fällt weg, weil zwei Räume', async () => {
    const m = await planView(bytesOf('kulturspeicher-kranhafen/07_Grundriss_EG_Vektor.pdf'));
    if (!m.ok) throw new Error(m.fehler);
    const l = readLabels(m.ergebnis);
    const raeume = roomsFromLabels(l.beschriftungen, l.flaechen).raeume;
    const k = symbolCandidates(m.ergebnis);
    const gruppe = nameSymbol(symbolGroups(k), 'B3', 'Bodenablauf').gruppe;
    if (!gruppe) throw new Error('Symbol B3 nicht gefunden');
    const zeilen = rowsFromCount(countPerRoom(gruppe, k, raeume).zeilen, 'Plan', 1);
    const stk = measurementTables(zeilen, '07_Grundriss_EG_Vektor.pdf').find(
      (t) => t.einheit === 'Stk',
    );
    if (!stk) throw new Error('keine Stückliste');
    const lauf = execute(lies(ABLAEUFE), [
      fromSourceTable(stk.table, '07_Grundriss_EG_Vektor.pdf'),
    ]);
    const [pos] = lauf.positions?.proposals ?? [];
    expect([pos?.quantity, pos?.unit, pos?.shortText]).toEqual([
      3,
      'Stk',
      'Bodenablauf liefern und einbauen',
    ]);
    expect(pos?.contributions.map((c) => [c.roomId, c.quantity])).toEqual([
      ['0.10', 2],
      ['0.11', 1],
    ]);
    expect(pos?.longText).not.toContain('Einbauort');
    const vorlage = lauf.parts.find((t) => t.kind === 'vorlage');
    expect(vorlage?.messages[0]?.text).toContain(
      '„raumnummer“ ist in dieser Position nicht einheitlich',
    );
    expect(pos?.formula).toBe(
      'aus eigenem Baustein Bodenabläufe aus Planzählung v1.0.0, 07_Grundriss_EG_Vektor.pdf, Zeile 2, 3: Σ anzahl = 3 Stk',
    );
  });
});

describe('Prüfung: Räume ohne Belag gegen die Lindenhof-Raumliste', () => {
  it('meldet 2.09 ohne Wandbelag, mit Belegen; erzeugt nichts', () => {
    const { rooms } = importRooms('lindenhof/01_Raumliste_Lindenhof_Stand-2026-10-01.xlsx');
    const lauf = execute(lies(BELAG), [roomsAsTable(rooms)]);
    expect(lauf.positions).toBeNull();
    expect(lauf.list).toBeNull();
    expect(lauf.findings?.map((b) => b.text)).toEqual([
      'Raum 2.09 Teeküche: kein Wandbelag angegeben',
    ]);
    expect(lauf.findings?.[0]?.evidence).toEqual([
      { label: 'Zeile', value: 'Raumliste, Zeile 34' },
      { label: 'Belag Wand (Belag Wand fehlt)', value: '(leer)' },
    ]);
    expect(lauf.rowsIn).toBe(rooms.length);
  });
});
