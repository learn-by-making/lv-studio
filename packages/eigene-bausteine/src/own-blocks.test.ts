import { describe, expect, it } from 'vitest';
import { isBuilt } from '@lv-studio/workflow';
import { conditionSentence, assess, assessAll } from './condition.js';
import {
  fromExampleTable,
  newBlock,
  checkDefinition,
  removePart,
  addPart,
  movePart,
  test,
  increaseVersion,
  preview,
} from './editor.js';
import {
  BLOCK_FORMAT,
  readBlock,
  writeBlock,
  type OwnBlock,
  compareVersion,
} from './format.js';
import { execute, shortRefs, renderRows } from './interpreter.js';
import {
  updates,
  asBlockDefinition,
  readLibrary,
  writeLibrary,
  readBlockId,
  blockIdOf,
  ownInCatalogue,
  missingInWorkflow,
  missingBlock,
  forWorkflow,
  inLibrary,
  catalogueBlock,
  readProjectCopies,
} from './register.js';
import { fromSourceTable, roomsAsTable, findColumn, numericText } from './table.js';
import { blockFileName, exportBlock, checkImport, NO_CODE } from './sharing.js';

const DOORS = fromSourceTable(
  {
    header: ['Tür-Nr.', 'Typ', 'Material', 'Breite [m]', 'Fabrikat', 'Anzahl [Stk]'],
    rows: [
      ['T1', 'Innentür', 'Holz', '0,885', 'Musterwerk TB 40', '1'],
      ['T2', 'Innentür', 'Holz', '0,885', '', '2'],
      ['T3', 'Innentür', 'Stahl', '1,01', '', ''],
      ['T4', '', 'Holz', '0,76', '', '1'],
      ['T5', 'Fenstertür', 'Holz-Alu', '1,26', '', '1'],
    ],
  },
  'tueren.csv',
);

function block(
  parts: OwnBlock['teile'],
  extra: Partial<OwnBlock> = {},
): OwnBlock {
  return {
    format: BLOCK_FORMAT,
    id: 'test.block',
    name: 'Testblock',
    beschreibung: '',
    autor: 'Test',
    version: '1.0.0',
    eingaenge: ['list'],
    ausgaenge: ['positions'],
    teile: parts,
    ...extra,
  };
}

describe('Tabellen lesen', () => {
  it('Einheit aus der Überschrift, deutsche Zahlen, leer bleibt null', () => {
    const s = findColumn(DOORS.spalten, 'Breite');
    expect(s?.einheit).toBe('m');
    expect(DOORS.zeilen[0]?.[s?.key as string]).toBe(0.885);
    expect(DOORS.zeilen[1]?.fabrikat).toBeNull();
    expect(DOORS.zeilennummern).toEqual([2, 3, 4, 5, 6]);
  });
  it('Räume als Tabelle: leerer Belag ist null, nicht „"', () => {
    const t = roomsAsTable([
      {
        id: '1',
        number: '1.01',
        name: 'Büro',
        storey: 'EG',
        floorArea: 20,
        perimeter: null,
        height: null,
        finishFloor: '',
        finishWall: 'Anstrich',
        finishCeiling: '',
        finishSkirting: '',
        openingsRaw: '',
        openings: [],
        usage: '',
        note: '',
      },
    ]);
    expect(t.zeilen[0]?.belag_boden).toBeNull();
    expect(t.zeilen[0]?.flaeche).toBe(20);
    expect(t.spalten.find((s) => s.key === 'flaeche')?.einheit).toBe('m²');
  });
  it('Zahlen deutsch und deterministisch', () => {
    expect(numericText(1234.5)).toBe('1.234,5');
    expect(numericText(0.885)).toBe('0,885');
  });
});

describe('Bedingungen: drei Urteile', () => {
  const columnsPart = DOORS.spalten;
  it('ein fehlender Wert ist unklar, nicht nein', () => {
    const r = assess(
      { spalte: 'Typ', op: 'gleich', wert: 'Innentür' },
      DOORS.zeilen[3] ?? {},
      columnsPart,
    );
    expect(r).toEqual({ verdict: 'unklar', silent: 'Typ' });
  });
  it('nur gesetzt und fehlt lesen das Fehlen als Antwort', () => {
    expect(assess({ spalte: 'Fabrikat', op: 'fehlt' }, DOORS.zeilen[1] ?? {}, columnsPart).verdict).toBe(
      'ja',
    );
    expect(
      assess({ spalte: 'Fabrikat', op: 'gesetzt' }, DOORS.zeilen[1] ?? {}, columnsPart).verdict,
    ).toBe('nein');
  });
  it('eine unbekannte Spalte ist auch bei „fehlt" unklar', () => {
    expect(assess({ spalte: 'Gibtsnicht', op: 'fehlt' }, {}, columnsPart).verdict).toBe('unklar');
  });
  it('zwischen mit offener Grenze, Text in Zahlspalte ist unklar', () => {
    const z = DOORS.zeilen[0] ?? {};
    expect(assess({ spalte: 'Breite', op: 'zwischen', von: 0.8, bis: null }, z, columnsPart).verdict).toBe(
      'ja',
    );
    expect(assess({ spalte: 'Typ', op: 'zwischen', von: 1, bis: 2 }, z, columnsPart).verdict).toBe(
      'unklar',
    );
  });
  it('und/oder dreiwertig', () => {
    const z = DOORS.zeilen[3] ?? {};
    const b = [
      { spalte: 'Typ', op: 'gleich' as const, wert: 'Innentür' },
      { spalte: 'Material', op: 'gleich' as const, wert: 'Stahl' },
    ];
    expect(assessAll(b, z, columnsPart, 'und').verdict).toBe('nein');
    expect(assessAll(b, z, columnsPart, 'oder').verdict).toBe('unklar');
  });
  it('Satz für Bericht und Notiz', () => {
    expect(conditionSentence({ spalte: 'Material', op: 'enthaelt', wert: 'Holz' })).toBe(
      'Material enthält „Holz“',
    );
  });
});

describe('Format lvstudio-baustein/1', () => {
  const good = block([{ art: 'vorlage', kurztext: '{Typ}', langtext: '' }]);
  it('schreiben und wieder lesen', () => {
    const r = readBlock(writeBlock(good));
    expect(r.ok && r.block).toEqual(good);
  });
  it('neueres Format wird mit deutscher Meldung abgelehnt', () => {
    const r = readBlock(JSON.stringify({ ...good, format: 'lvstudio-baustein/2' }));
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toContain('Bitte LV-Studio aktualisieren');
  });
  it('unbekannte Felder werden abgelehnt, nicht mitgeschleppt', () => {
    const r = readBlock(JSON.stringify({ ...good, skript: 'alert(1)' }));
    expect(!r.ok && r.reasons.join(' ')).toContain('unbekanntes Feld „skript“');
    const t = readBlock(JSON.stringify({ ...good, teile: [{ art: 'javascript', code: 'x' }] }));
    expect(!t.ok && t.reasons.join(' ')).toContain('Bausteinteil „javascript“ unbekannt');
  });
  it('Ausgang lv ist verboten: ein Baustein schreibt nie das LV', () => {
    const r = readBlock(JSON.stringify({ ...good, ausgaenge: ['lv'] }));
    expect(!r.ok && r.reasons.join(' ')).toContain('schreibt nie das LV');
  });
  it('ein Prüfbaustein liefert nur findings', () => {
    const r = readBlock(
      JSON.stringify(
        block(
          [
            {
              art: 'pruefen',
              pruefungen: [
                { name: 'p', wenn: [{ spalte: 'a', op: 'fehlt' }], text: 't', hinweis: 'h' },
              ],
            },
          ],
          { ausgaenge: ['positions', 'findings'] },
        ),
      ),
    );
    expect(!r.ok && r.reasons.join(' ')).toContain('Ein Prüfbaustein ändert nichts');
  });
  it('Id mit Namensraum, Version dreiteilig, leerer Faktor nicht bestätigt', () => {
    const r = readBlock(
      JSON.stringify({
        ...good,
        id: 'ohnepunkt',
        version: '1.0',
        teile: [
          {
            art: 'faktor',
            spalte: 'a',
            ziel: 'b',
            einheit: 'm³',
            faktor: { label: 'Dicke', value: null, unit: 'm', source: 'planer', confirmed: true },
          },
          ...good.teile,
        ],
      }),
    );
    const g = !r.ok ? r.reasons.join(' ') : '';
    expect(g).toContain('Id „ohnepunkt“ ungültig');
    expect(g).toContain('Version „1.0“ ungültig');
    expect(g).toContain('leerer Faktor kann nicht bestätigt sein');
  });
  it('Versionen vergleichen', () => {
    expect(compareVersion('1.10.0', '1.9.3')).toBeGreaterThan(0);
    expect(compareVersion('1.0.0', '1.0.0')).toBe(0);
  });
});

describe('Interpreter', () => {
  it('ohne Zusammenfassen: jede Zeile eine Position; jede Zeile ist verbucht', () => {
    const b = block([
      {
        art: 'vorlage',
        kurztext: 'Tür {Typ}',
        langtext: 'Material: {Material}',
        menge: { art: 'anzahl' },
        kennung: 'Tür-Nr.',
      },
    ]);
    const l = execute(b, [DOORS]);
    expect(l.positions?.proposals).toHaveLength(5);
    expect(l.rowsIn).toBe(5);
    expect(l.rowsOut + l.discarded.length).toBe(5);
    // T4 has no Typ: the short text line is dropped and reported, not „Tür ".
    const t4 = l.positions?.proposals.find((p) => p.key.endsWith('|T4'));
    expect(t4?.shortText).toBe('');
    expect(l.parts[0]?.messages.some((m) => m.text.includes('„Typ“ leer'))).toBe(true);
  });

  it('Filter: unklar wird gezählt und benannt, nicht als nein gelesen', () => {
    const b = block([
      { art: 'filter', bedingungen: [{ spalte: 'Typ', op: 'gleich', wert: 'Innentür' }] },
      { art: 'vorlage', kurztext: '{Typ}', langtext: '', menge: { art: 'anzahl' } },
    ]);
    const l = execute(b, [DOORS]);
    expect(l.positions?.proposals).toHaveLength(3);
    const g = l.discarded.map((v) => `${v.row}: ${v.reason}`);
    expect(g).toContain(
      'tueren.csv, Zeile 5: unklar: „Typ“ ist leer — nicht mitgenommen (nicht „nein“)',
    );
    expect(g.some((x) => x.startsWith('tueren.csv, Zeile 6: Auswahl'))).toBe(true);
    const included = execute(
      block([
        {
          art: 'filter',
          bedingungen: [{ spalte: 'Typ', op: 'gleich', wert: 'Innentür' }],
          unklarMitnehmen: true,
        },
        { art: 'vorlage', kurztext: 'x', langtext: '', menge: { art: 'anzahl' } },
      ]),
      [DOORS],
    );
    expect(included.positions?.proposals).toHaveLength(4);
  });

  it('Regeln: keine trifft zu → gemeldet, nicht erfunden; unklar hält an', () => {
    const b = block([
      {
        art: 'regeln',
        regeln: [
          {
            name: 'Innen',
            wenn: [{ spalte: 'Typ', op: 'gleich', wert: 'Innentür' }],
            dann: { titel: { nummer: '01', name: 'Innentüren' }, kurztext: 'Innentür' },
          },
          {
            name: 'Stahl',
            wenn: [{ spalte: 'Material', op: 'gleich', wert: 'Stahl' }],
            dann: { titel: { nummer: '02', name: 'Stahl' }, kurztext: 'Stahl' },
          },
        ],
      },
      { art: 'vorlage', kurztext: '', langtext: '', menge: { art: 'anzahl' } },
    ]);
    const l = execute(b, [DOORS]);
    const g = Object.fromEntries(l.discarded.map((v) => [v.row, v.reason]));
    expect(g['tueren.csv, Zeile 6']).toBe('keine Regel trifft zu — Zeile gemeldet, nicht erfunden');
    expect(g['tueren.csv, Zeile 5']).toContain('Innen: „Typ“ ist leer — nicht entschieden');
    expect(l.positions?.titles.map((t) => t.key)).toEqual(['01']);
  });

  it('Menge aus Spalte: leere Zeile fehlt und wird benannt, nie als 0', () => {
    const b = block([
      {
        art: 'vorlage',
        kurztext: 'Türen',
        langtext: '',
        menge: { art: 'spalte', spalte: 'Anzahl' },
      },
      { art: 'gruppieren', spalten: ['Material'] },
    ]);
    const l = execute(b, [DOORS]);
    const wood = l.positions?.proposals.find((p) => p.key.endsWith('|holz'));
    expect(wood?.quantity).toBe(4);
    expect(wood?.unit).toBe('Stk');
    expect(l.discarded.find((v) => v.row === 'tueren.csv, Zeile 4')?.reason).toContain(
      'ist leer — Zeile nicht in die Menge, nicht als 0 gezählt',
    );
    expect(wood?.formula).toContain(
      'aus eigenem Baustein Testblock v1.0.0, tueren.csv, Zeile 2, 3, 5',
    );
  });

  it('ohne Mengenangabe: Menge fehlt, kein Platzhalter-Wert', () => {
    const l = execute(block([{ art: 'vorlage', kurztext: 'x', langtext: '' }]), [DOORS]);
    expect(l.positions?.proposals.every((p) => p.mengeFehlt === true && p.quantity === 0)).toBe(
      true,
    );
  });

  it('Zusammenfassen: abweichender Wert steht nicht im Text und wird gemeldet', () => {
    const b = block([
      {
        art: 'vorlage',
        kurztext: 'Tür {Material}',
        langtext: 'Breite: {Breite} m\nTyp: {Typ}',
        menge: { art: 'anzahl' },
      },
      { art: 'gruppieren', spalten: ['Material'] },
    ]);
    const l = execute(b, [DOORS]);
    const wood = l.positions?.proposals.find((p) => p.shortText === 'Tür Holz');
    expect(wood?.longText).toBe('');
    expect(wood?.quantity).toBe(3);
    expect(l.positions?.warnings.some((w) => w.kind === 'eigenerBausteinUneinheitlich')).toBe(
      true,
    );
  });

  it('Gruppieren mit menge anzahl zählt Zeilen', () => {
    const l = execute(
      block([
        { art: 'vorlage', kurztext: '{Material}', langtext: '' },
        { art: 'gruppieren', spalten: ['Material'], menge: 'anzahl' },
      ]),
      [DOORS],
    );
    expect(l.positions?.proposals.map((p) => [p.shortText, p.quantity, p.unit])).toEqual([
      ['Holz', 3, 'Stk'],
      ['Stahl', 1, 'Stk'],
      ['Holz-Alu', 1, 'Stk'],
    ]);
  });

  it('Produktname nur angehakt; Gleichwertigkeitszusatz einmal', () => {
    const v = (naming?: string[]) =>
      execute(
        block([
          {
            art: 'vorlage',
            kurztext: 'Tür',
            langtext: 'Fabrikat: {Fabrikat}',
            menge: { art: 'anzahl' },
            ...(naming ? { produktNennen: naming } : {}),
          },
        ]),
        [DOORS],
        { equivalent: 'oder gleichwertig' },
      );
    const without = v();
    expect(without.positions?.proposals[0]?.longText).toBe('');
    expect(without.positions?.warnings.some((w) => w.kind === 'eigenerBausteinProdukt')).toBe(true);
    const included = v(['Fabrikat']);
    expect(included.positions?.proposals[0]?.longText).toBe(
      'Fabrikat: Musterwerk TB 40 oder gleichwertig',
    );
    expect(
      renderRows(
        '{a} oder gleichwertig',
        () => ({ value: 'X', product: true }),
        'oder gleichwertig',
      ).text,
    ).toBe('X oder gleichwertig');
  });

  it('Faktor: leer heißt keine Menge; unbestätigt wird vermerkt', () => {
    const included = (value: number | null, confirmed = false) =>
      execute(
        block([
          {
            art: 'faktor',
            spalte: 'Breite',
            ziel: 'flaeche',
            einheit: 'm²',
            faktor: { label: 'Höhe', value, unit: 'm', source: 'planer', confirmed },
          },
          {
            art: 'vorlage',
            kurztext: 'x',
            langtext: '',
            menge: { art: 'spalte', spalte: 'flaeche' },
          },
          { art: 'gruppieren', spalten: ['Material'] },
        ]),
        [DOORS],
      );
    const empty = included(null);
    expect(empty.positions?.proposals).toHaveLength(0);
    expect(empty.discarded).toHaveLength(5);
    expect(empty.parts[0]?.messages[0]?.text).toContain('Faktor „Höhe“ ist leer');
    const two = included(2);
    const wood = two.positions?.proposals.find((p) => p.key.endsWith('|holz'));
    expect(wood?.quantity).toBe(5.06);
    expect(wood?.unit).toBe('m²');
    expect(wood?.formula).toContain('vom Planer zu bestätigen');
    expect(included(2, true).positions?.proposals[0]?.formula).not.toContain('zu bestätigen');
  });

  it('Spalten: Synonyme, Pflichtfeld fehlt, andere Einheit wird nicht genommen', () => {
    const t2 = fromSourceTable(
      { header: ['Nummer', 'Breite [mm]'], rows: [['X1', '885']] },
      'mm.csv',
    );
    const b = block([
      {
        art: 'spalten',
        felder: [
          { feld: 'nr', ueberschriften: ['Tür-Nr.', 'Nummer'], pflicht: true },
          { feld: 'breite', ueberschriften: ['Breite'], einheit: 'm' },
          { feld: 'typ', ueberschriften: ['Typ'] },
        ],
      },
      { art: 'vorlage', kurztext: '{nr}', langtext: 'Breite {breite} m', menge: { art: 'anzahl' } },
    ]);
    const l = execute(b, [DOORS, t2]);
    expect(l.positions?.proposals).toHaveLength(6);
    const mm = l.parts[0]?.messages.find((m) => m.text.startsWith('mm.csv: „Breite [mm]“ nicht'));
    expect(mm?.kind).toBe('verworfen');
    const pf = block([
      { art: 'spalten', felder: [{ feld: 'raum', ueberschriften: ['Raum'], pflicht: true }] },
      { art: 'vorlage', kurztext: 'x', langtext: '' },
    ]);
    const lp = execute(pf, [DOORS]);
    expect(lp.discarded).toHaveLength(5);
    expect(lp.discarded[0]?.reason).toBe('Pflichtfeld fehlt in der Tabelle');
  });

  it('doppelte Kennung bekommt einen Zusatz und wird gemeldet', () => {
    const t = fromSourceTable(
      {
        header: ['Nr', 'Typ'],
        rows: [
          ['A', 'x'],
          ['A', 'y'],
        ],
      },
      'd.csv',
    );
    const l = execute(
      block([
        {
          art: 'vorlage',
          kurztext: '{Typ}',
          langtext: '',
          kennung: 'Nr',
          menge: { art: 'anzahl' },
        },
      ]),
      [t],
    );
    const keys = l.positions?.proposals.map((p) => p.key) ?? [];
    expect(new Set(keys).size).toBe(2);
    expect(keys[1]).toMatch(/#2$/);
  });

  it('Prüfen: Befunde mit Belegen, nicht geprüft getrennt, keine Positionen', () => {
    const b = block(
      [
        {
          art: 'pruefen',
          pruefungen: [
            {
              name: 'Ohne Fabrikat',
              wenn: [{ spalte: 'Fabrikat', op: 'fehlt' }],
              text: 'Tür {Tür-Nr.} ohne Fabrikat',
              hinweis: 'h',
            },
            {
              name: 'Schmal',
              wenn: [
                { spalte: 'Typ', op: 'gleich', wert: 'Innentür' },
                { spalte: 'Breite', op: 'zwischen', von: null, bis: 0.8 },
              ],
              text: 'schmal',
              hinweis: 'h',
              schwere: 'hinweis',
            },
          ],
        },
      ],
      { ausgaenge: ['findings'] },
    );
    const l = execute(b, [DOORS]);
    expect(l.positions).toBeNull();
    expect(l.findings?.filter((f) => f.check === 'Ohne Fabrikat').map((f) => f.text)).toEqual([
      'Tür T2 ohne Fabrikat',
      'Tür T3 ohne Fabrikat',
      'Tür T4 ohne Fabrikat',
      'Tür T5 ohne Fabrikat',
    ]);
    expect(l.findings?.every((f) => f.evidence.length >= 2)).toBe(true);
    expect(l.notChecked).toEqual([
      { check: 'Schmal', row: 'tueren.csv, Zeile 5', silent: 'Typ' },
    ]);
  });

  it('Liste als Ausgang: die ausgewählten Zeilen mit Satz', () => {
    const l = execute(
      block(
        [{ art: 'filter', bedingungen: [{ spalte: 'Material', op: 'enthaelt', wert: 'holz' }] }],
        { ausgaenge: ['list'] },
      ),
      [DOORS],
    );
    expect(l.list?.zeilen).toHaveLength(4);
    expect(l.parts[0]?.description).toBe('Behalten, wo Material enthält „holz“');
  });

  it('deterministisch: zweimal derselbe Lauf', () => {
    const b = block([
      { art: 'vorlage', kurztext: '{Material}', langtext: '', menge: { art: 'anzahl' } },
      { art: 'gruppieren', spalten: ['Material'] },
    ]);
    expect(JSON.stringify(execute(b, [DOORS]))).toBe(JSON.stringify(execute(b, [DOORS])));
  });

  it('Herkunft kurz: eine Quelle einmal genannt', () => {
    expect(shortRefs(['a.csv, Zeile 2', 'a.csv, Zeile 3', 'b.csv, Zeile 9'])).toBe(
      'a.csv, Zeile 2, 3; b.csv, Zeile 9',
    );
  });
});

describe('Register und Bibliothek', () => {
  const v1 = block([{ art: 'vorlage', kurztext: 'x', langtext: '' }]);
  const v2 = { ...v1, version: '1.1.0' };
  it('Block-Id mit Version, Katalogeintrag mit den eigenen Ports', () => {
    expect(blockIdOf(v1)).toBe('eigen:test.block@1.0.0');
    expect(readBlockId('eigen:test.block@1.0.0')).toEqual({ id: 'test.block', version: '1.0.0' });
    expect(readBlockId('lv')).toBeNull();
    const d = asBlockDefinition(v1);
    expect([isBuilt(d), d.inputs, d.outputs]).toEqual([true, ['list'], ['positions']]);
    expect(d.contains?.at(-1)).toContain('Enthält keinen Programmcode');
  });
  it('fehlende Definition: „Baustein fehlt", nicht ausführbar, mit Grund', () => {
    const register = { library: [], project: [] };
    const d = catalogueBlock(register, 'eigen:x.y@2.0.0');
    expect(d?.name).toBe('Baustein fehlt: x.y v2.0.0');
    expect(d && isBuilt(d)).toBe(false);
    expect(missingBlock('lv')).toBeUndefined();
  });
  it('Projektkopie vor Bibliothek; Workflow nimmt nur, was er nutzt', () => {
    const wf = {
      id: 'w',
      name: 'w',
      blocks: [
        { id: 'a', definition: blockIdOf(v1), config: {} },
        { id: 'b', definition: 'eigen:weg.da@1.0.0', config: {} },
      ],
      connections: [],
    };
    const register = { library: [v2], project: [v1] };
    expect(forWorkflow(wf, register)).toEqual([v1]);
    expect(missingInWorkflow(wf, register)).toEqual([{ instance: 'b', id: 'weg.da', version: '1.0.0' }]);
    expect(updates(wf, register)).toEqual([
      { instance: 'a', id: 'test.block', name: 'Testblock', from: '1.0.0', to: '1.1.0' },
    ]);
    expect(ownInCatalogue(register).map((e) => e.provenance)).toEqual(['eigene', 'projekt']);
  });
  it('Workflow-Knoten: die Projektkopie nimmt auch die eigenen Bausteine von innen mit', () => {
    const inside = { id: 'i', name: 'i', blocks: [{ id: 'a', definition: blockIdOf(v2), config: {} }], connections: [] };
    const wf = { id: 'w', name: 'w', blocks: [{ id: 'workflow', definition: 'workflow', config: { workflow: inside } }], connections: [] };
    expect(forWorkflow(wf, { library: [v2], project: [] })).toEqual([v2]);
  });
  it('Update wird angeboten, nie still ersetzt; gleiche Version anderer Inhalt abgelehnt', () => {
    expect(inLibrary([v1], v2).status).toBe('konflikt');
    expect(inLibrary([v1], v2, true)).toMatchObject({ status: 'update', library: [v2] });
    expect(inLibrary([v2], v1).status).toBe('aelter');
    expect(inLibrary([v1], { ...v1, name: 'anders' }).text).toContain('Version erhöhen');
    expect(inLibrary([v1], v1).status).toBe('gleich');
  });
  it('Bibliotheksdatei hin und zurück; kaputte Projektkopie gemeldet', () => {
    const r = readLibrary(writeLibrary([v1]));
    expect(r.ok && r.library).toEqual([v1]);
    const p = readProjectCopies([v1, { format: 'lvstudio-baustein/1', id: 'kaputt' }]);
    expect(p.blocks).toEqual([v1]);
    expect(p.problems[0]).toContain('„kaputt“');
  });
});

describe('Editor und Teilen', () => {
  it('aus einer Beispieltabelle: Felder je Überschrift, Kurztext aus der ersten Textspalte', () => {
    const b = fromExampleTable(DOORS, { id: 'buero.tueren', name: 'Türen', autor: 'J' });
    const columnsPart = b.teile[0];
    expect(columnsPart?.art === 'spalten' && columnsPart.felder.map((f) => f.feld)).toEqual([
      'tuer_nr',
      'typ',
      'material',
      'breite',
      'fabrikat',
      'anzahl',
    ]);
    expect(b.teile[1]?.art === 'vorlage' && b.teile[1].kurztext).toBe('{tuer_nr}');
    expect(checkDefinition(b, [DOORS]).filter((m) => m.kind === 'fehler')).toEqual([]);
  });
  it('Teile hinzufügen, verschieben, entfernen; Spalten immer zuerst', () => {
    let b = newBlock({ id: 'a.b', name: 'n', autor: 'a' });
    b = addPart(b, 'vorlage');
    b = addPart(b, 'filter');
    b = addPart(b, 'spalten');
    expect(b.teile.map((t) => t.art)).toEqual(['spalten', 'vorlage', 'filter']);
    b = movePart(b, 2, 1);
    expect(b.teile.map((t) => t.art)).toEqual(['spalten', 'filter', 'vorlage']);
    b = removePart(b, 1);
    expect(b.teile.map((t) => t.art)).toEqual(['spalten', 'vorlage']);
    expect(increaseVersion(b, 'minor').version).toBe('1.1.0');
  });
  it('Prüfung meldet unbekannte Platzhalter und Teilreihenfolge', () => {
    const b = block([
      { art: 'vorlage', kurztext: '{Gibtsnicht}', langtext: '' },
      { art: 'spalten', felder: [{ feld: 'typ', ueberschriften: ['Typ'] }] },
    ]);
    const m = checkDefinition(b, [DOORS]).map((x) => x.text);
    expect(m).toContain('„Spalten zuordnen“ muss das erste Bausteinteil sein.');
    expect(m).toContain('Platzhalter {Gibtsnicht}: keine solche Spalte.');
  });
  it('Vorschau über die ersten Zeilen, Testen über alle', () => {
    const b = block([
      { art: 'vorlage', kurztext: '{Typ}', langtext: '', menge: { art: 'anzahl' } },
    ]);
    const v = preview(b, [DOORS], 2);
    expect([v.preview, v.rowsIn, v.summary.endsWith('(Vorschau).')]).toEqual([
      true,
      2,
      true,
    ]);
    expect(test(b, [DOORS]).run.rowsIn).toBe(5);
  });
  it('Export und Import-Prüfseite: kein Code, Bestätigung reist nicht mit', () => {
    const b = block([
      {
        art: 'faktor',
        spalte: 'Breite',
        ziel: 'f',
        einheit: 'm²',
        faktor: { label: 'Höhe', value: 2, unit: 'm', source: 'planer', confirmed: true },
      },
      { art: 'vorlage', kurztext: 'x', langtext: '{Fabrikat}', produktNennen: ['Fabrikat'] },
    ]);
    const file = exportBlock(b);
    expect(file.name).toBe('test.block-1.0.0.lvbaustein.json');
    expect(blockFileName(b)).toBe(file.name);
    const p = checkImport(file.content, []);
    if (!p.ok) throw new Error(p.error);
    expect(p.keinCode).toBe(NO_CODE);
    expect(p.unbestaetigt).toEqual(['Höhe']);
    const f = p.baustein.teile[0];
    expect(f?.art === 'faktor' && f.faktor).toMatchObject({ confirmed: false, source: 'eigene' });
    expect(p.produktNamen).toEqual(['Fabrikat']);
    expect([p.status, p.uebernehmbar]).toEqual(['neu', true]);
    expect(p.liest).toEqual(['eine Tabelle (Liste)']);
    expect(p.teile.map((t) => t.titel)).toEqual(['Abgeleitete Menge (Faktor)', 'Textvorlage']);
    expect(checkImport('{', []).ok).toBe(false);
  });
});
