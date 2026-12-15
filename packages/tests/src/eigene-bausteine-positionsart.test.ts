import { carryManual, generateInto, setPositionKind } from '@lv-studio/core';
import {
  fromSourceTable,
  BLOCK_FORMAT,
  readBlock,
  writeBlock,
  type OwnBlock,
  execute,
} from '@lv-studio/eigene-bausteine';
import type { PositionKind } from '@lv-studio/lv-model';
import { kindOf, kindSetByPlanner, countConflicts, hasAnyOpenConflict } from '@lv-studio/lv-model';
import { describe, expect, it } from 'vitest';

/**
 * Positionsart from an own block reaches the LV (gbn/10): the rule's
 * word travels on the proposal, core's merge puts it on the position, and a
 * Positionsart the planner set wins and survives every regeneration. A
 * changed generator word under the planner's choice is a visible conflict.
 */

const TABELLE = fromSourceTable(
  {
    header: ['Nr.', 'Typ'],
    rows: [
      ['A1', 'Ablauf'],
      ['A2', 'Ablauf'],
      ['R1', 'Rinne'],
    ],
  },
  'liste.csv',
);

function block(artAblauf: PositionKind, wahlGruppe?: string): OwnBlock {
  return {
    format: BLOCK_FORMAT,
    id: 'test.arten',
    name: 'Arten',
    beschreibung: '',
    autor: 'Test',
    version: '1.0.0',
    eingaenge: ['list'],
    ausgaenge: ['positions'],
    teile: [
      {
        art: 'spalten',
        felder: [
          { feld: 'nr', ueberschriften: ['Nr.'] },
          { feld: 'typ', ueberschriften: ['Typ'] },
        ],
      },
      {
        art: 'regeln',
        regeln: [
          {
            name: 'Abläufe',
            wenn: [{ spalte: 'typ', op: 'gleich', wert: 'Ablauf' }],
            dann: {
              titel: { nummer: '01', name: 'Entwässerung' },
              kurztext: 'Bodenablauf',
              positionsart: artAblauf,
              ...(wahlGruppe ? { wahlGruppe } : {}),
            },
          },
          {
            name: 'Rinnen',
            wenn: [{ spalte: 'typ', op: 'gleich', wert: 'Rinne' }],
            dann: { titel: { nummer: '01', name: 'Entwässerung' }, kurztext: 'Rinne' },
          },
        ],
      },
      { art: 'vorlage', kurztext: '{typ}', langtext: '', einheit: 'Stk', menge: { art: 'anzahl' } },
      { art: 'gruppieren', spalten: ['typ'], menge: 'anzahl' },
    ],
  };
}

function lv(b: OwnBlock) {
  const lauf = execute(b, [TABELLE]);
  if (!lauf.positions) throw new Error('keine Positionen');
  return { lauf, gen: generateInto(lauf.positions, { moduleKey: 'eigen' }) };
}

const ablauf = <P extends { source: { shortText: string } }>(positions: readonly P[]) =>
  positions.find((p) => p.source.shortText === 'Bodenablauf');

describe('Positionsart aus einem eigenen Baustein', () => {
  it('Regel „Bedarf“ → die LV-Zeile ist eine Bedarfsposition; keine Warnung mehr', () => {
    const { lauf, gen } = lv(block('bedarf'));
    const p = gen.positions.find((x) => x.source.shortText === 'Bodenablauf');
    expect(p?.kind).toBe('bedarf');
    expect(p?.kindSource).toEqual({ kind: 'bedarf', withTotal: true });
    expect(p && kindSetByPlanner(p)).toBe(false);
    const rinne = gen.positions.find((x) => x.source.shortText === 'Rinne');
    expect(rinne && kindOf(rinne)).toBe('normal');
    expect(lauf.positions?.warnings.some((w) => w.kind === 'eigenerBausteinPositionsart')).toBe(
      false,
    );
    expect(lauf.messages.some((m) => m.text.includes('Positionsart'))).toBe(false);
  });

  it('Wahlposition mit Gruppe', () => {
    const p = ablauf(lv(block('wahl', 'A')).gen.positions);
    expect(p).toMatchObject({
      kind: 'wahl',
      alternativeGroup: 'A',
      kindSource: { kind: 'wahl', alternativeGroup: 'A' },
    });
  });

  it('die Art des Planers überlebt die Regeneration', () => {
    const erst = lv(block('bedarf')).gen;
    const key = ablauf(erst.positions)?.key as string;
    const r = setPositionKind(erst, [key], 'zulage');
    if (!r.ok) throw new Error(r.grund);
    const neu = carryManual(lv(block('bedarf')).gen, r.lv.positions, r.lv.titles);
    const p = neu.positions.find((x) => x.key === key);
    expect(p?.kind).toBe('zulage');
    expect(p?.kindConflict).toBeUndefined();
    expect(p && kindSetByPlanner(p)).toBe(true);
  });

  it('ändert der Baustein seine Art unter der des Planers: Konflikt, sichtbar, nichts überschrieben', () => {
    const erst = lv(block('bedarf')).gen;
    const key = ablauf(erst.positions)?.key as string;
    const r = setPositionKind(erst, [key], 'normal');
    if (!r.ok) throw new Error(r.grund);
    const neu = carryManual(lv(block('wahl', 'B')).gen, r.lv.positions, r.lv.titles);
    const p = neu.positions.find((x) => x.key === key);
    if (!p) throw new Error('Position fehlt');
    expect(kindOf(p)).toBe('normal');
    expect(p.kindConflict).toEqual({ source: 'wahl', manual: 'normal' });
    expect(hasAnyOpenConflict(p)).toBe(true);
    expect(countConflicts(neu.positions)).toBe(1);
    // Regenerating again keeps the conflict open until the planner decides …
    const nochmal = carryManual(lv(block('wahl', 'B')).gen, neu.positions, neu.titles);
    expect(nochmal.positions.find((x) => x.key === key)?.kindConflict).toBeDefined();
    // … and setting the Positionsart is that decision.
    const entschieden = setPositionKind(nochmal, [key], 'wahl', 'B');
    if (!entschieden.ok) throw new Error(entschieden.grund);
    const q = entschieden.lv.positions.find((x) => x.key === key);
    expect(q?.kindConflict).toBeUndefined();
    expect(q && kindSetByPlanner(q)).toBe(false);
  });

  it('ohne Wahl des Planers folgt die Position dem Baustein', () => {
    const erst = lv(block('bedarf')).gen;
    const neu = carryManual(lv(block('zulage')).gen, erst.positions, erst.titles);
    const p = ablauf(neu.positions);
    expect(p?.kind).toBe('zulage');
    expect(p?.kindConflict).toBeUndefined();
  });
});

/** The kinds an AVA knows (gbn/11) through a rule. */
function mitDann(dann: Record<string, unknown>): OwnBlock {
  const b = block('bedarf');
  const regeln = b.teile[1] as unknown as { art: 'regeln'; regeln: { dann: Record<string, unknown> }[] };
  const erste = regeln.regeln[0] as { dann: Record<string, unknown> };
  erste.dann = { titel: { nummer: '01', name: 'Entwässerung' }, kurztext: 'Bodenablauf', ...dann };
  return b;
}

describe('Positionsarten wie in der AVA aus einer Regel (0047)', () => {
  it('lehnt „stundenlohn“ mit Grund ab — Stundenlohn ist Normal- oder Bedarfsposition (gbn/12)', () => {
    const r = readBlock(JSON.stringify(block('stundenlohn' as PositionKind)));
    expect(r.ok).toBe(false);
    expect(!r.ok && r.reasons.join(' ')).toMatch(/keine eigene Positionsart mehr/);
  });

  it('lehnt „dokument“ mit Grund ab — es gibt nur eine Art von Text (NE1b.1)', () => {
    const r = readBlock(JSON.stringify(block('dokument' as PositionKind)));
    expect(r.ok).toBe(false);
    expect(!r.ok && r.reasons.join(' ')).toMatch(/„dokument“ ist keine eigene Positionsart mehr — „text“ angeben/);
  });

  it('trägt „ohne GP“ und die Wahlrolle bis in die Position', () => {
    const b = ablauf(lv(mitDann({ positionsart: 'bedarf', mitGp: false })).gen.positions);
    expect(b).toMatchObject({
      kind: 'bedarf',
      withTotal: false,
      kindSource: { kind: 'bedarf', withTotal: false },
    });
    const w = ablauf(
      lv(mitDann({ positionsart: 'wahl', wahlGruppe: 'A', wahlRolle: 'alternativ' })).gen.positions,
    );
    expect(w).toMatchObject({ kind: 'wahl', alternativeGroup: 'A', alternativeRole: 'alternativ' });
  });

  it('liest die neuen Arten aus der Datei und weist Rolle oder GP bei der falschen Art ab', () => {
    const gut = readBlock(
      writeBlock(mitDann({ positionsart: 'ausfuehrungsbeschreibung' })),
    );
    expect(gut.ok).toBe(true);
    const falsch = readBlock(
      writeBlock(mitDann({ positionsart: 'bedarf', wahlRolle: 'grund', mitGp: 'ja' })),
    );
    expect(falsch.ok).toBe(false);
    const gruende = falsch.ok ? [] : falsch.reasons.join(' ');
    expect(gruende).toMatch(/Wahlrolle gibt es nur/);
    expect(gruende).toMatch(/„mitGp“ ist ja oder nein/);
  });
});
