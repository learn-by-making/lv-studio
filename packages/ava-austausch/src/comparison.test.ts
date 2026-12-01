import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sha256Text } from '@lv-studio/archive';
import { type Position, positionKinds, type Title } from '@lv-studio/lv-model';
import { type StoredAssignment, readEditedLv } from '@lv-studio/rueckimport';
import { describe, expect, it } from 'vitest';
import {
  AVA_ASSIGNMENT_SOURCE,
  type AvaComparison,
  type ComparisonBase,
  comparisonBase,
  comparisonPlan,
  noteApplication,
  threeWayComparison,
  type LeadingSystem,
  leadingFor,
  contentFromFile,
  type LvContent,
  lvVersion,
  lvContent,
  readProtocol,
  returnReason,
  syncState,
  textHash,
} from './index.js';
import {
  create,
  NORDTOR,
  newProtocol,
  nordtorAvaEditedXml,
  nordtorLv,
  pos,
  dispatch,
  X83_EDITED,
} from './test-helpers.js';

/* ---------------------------------------------------------------- helpers */

const T: Title[] = [
  { key: '01', name: 'Wände' },
  { key: '02', name: 'Decken' },
];

function lv(): Position[] {
  return [
    pos('1.01.0010', {
      unit: 'm²',
      source: {
        shortText: 'Metallständerwand 100 mm',
        longText: 'Einfach beplankt.',
        quantity: 100,
      },
    }),
    pos('1.01.0020', {
      unit: 'm²',
      source: {
        shortText: 'Metallständerwand 125 mm Schallschutz',
        longText: 'Doppelt.',
        quantity: 50,
      },
    }),
    pos('1.02.0010', {
      unit: 'm²',
      title: '02',
      source: { shortText: 'Unterdecke Fahrzeughalle', longText: 'Zementgebunden.', quantity: 600 },
    }),
    pos('1.02.0020', {
      unit: 'St',
      title: '02',
      source: { shortText: 'Revisionsöffnung', longText: 'In Unterdecke.', quantity: 24 },
    }),
  ];
}

/** What our reader would make of the LV as a file: no keys, no kind, no price (X83). */
function asFile(positions: readonly Position[], titles: readonly Title[] = T): LvContent {
  const i = lvContent(positions, titles);
  return {
    ...i,
    quelle: 'datei',
    positionen: i.positionen.map(({ key: _k, erzeugt: _e, ...p }) => ({
      ...p,
      art: null,
      ep: null,
    })),
  };
}

function setValue(
  positions: readonly Position[],
  oz: string,
  f: (p: Position) => Position,
): Position[] {
  return positions.map((p) => (p.oz === oz ? f(p) : p));
}

function quantityValue(p: Position, q: number): Position {
  return { ...p, source: { ...p.source, quantity: q } };
}

function manualQuantity(p: Position, q: number): Position {
  return {
    ...p,
    overrides: {
      quantity: { value: q, original: p.source.quantity, date: 'x', reason: 'nachgemessen' },
    },
    unlocked: { quantity: true },
  };
}

interface Case {
  basis?: Position[] | null;
  basisTitel?: Title[];
  ava: Position[];
  avaTitel?: Title[];
  mine: Position[];
  mineTitel?: Title[];
  fuehrend?: LeadingSystem;
  versandtVorher?: boolean;
  fingerabdruck?: boolean;
  bestaetigt?: StoredAssignment[];
}

async function caseEntry(f: Case): Promise<AvaComparison> {
  const b = f.basis === undefined ? lv() : f.basis;
  const baseValue: ComparisonBase | null =
    b === null
      ? null
      : f.fingerabdruck
        ? {
            vorgangId: 'ava-1',
            datei: 'LV.X83',
            am: '',
            quelle: 'versand',
            fassung: await lvVersion(b),
          }
        : {
            vorgangId: 'ava-1',
            datei: 'LV.X83',
            am: '',
            quelle: 'versand',
            inhalt: lvContent(b, f.basisTitel ?? T),
          };
  return threeWayComparison({
    datei: { name: 'LV_aus_AVA.X83', phase: 'X83', inhalt: asFile(f.ava, f.avaTitel ?? T) },
    basis: baseValue,
    lv: { positions: f.mine, titles: f.mineTitel ?? T },
    fuehrend: {
      einstellung: f.fuehrend ?? 'nachVersand',
      versandtVorher: f.versandtVorher ?? true,
    },
    ...(f.bestaetigt ? { bestaetigt: f.bestaetigt } : {}),
  });
}

const line = (a: AvaComparison, oz: string) =>
  a.zeilen.find((z) => z.oz.lv === oz || z.oz.ava === oz || z.oz.basis === oz);
const field = (a: AvaComparison, oz: string, f: string) => line(a, oz)?.felder.find((x) => x.feld === f);
const proposal = (a: AvaComparison, oz: string, f?: string) =>
  a.vorschlaege.find(
    (v) => (v.oz === oz || v.ozNeu === oz || v.neu?.oz === oz) && (f === undefined || v.feld === f),
  );

/* -------------------------------------------------------- field outcomes */

describe('Drei-Wege-Abgleich: Felder', () => {
  it('nothing changed anywhere: every row unverändert, no proposal', async () => {
    const a = await caseEntry({ ava: lv(), mine: lv() });
    expect(a.zeilen.every((z) => z.ausgang === 'unveraendert')).toBe(true);
    expect(a.vorschlaege).toHaveLength(0);
    expect(a.basis.art).toBe('voll');
    expect(a.zusammenfassung).toContain('keine Unterschiede');
  });

  it('only the AVA changed a quantity: a pre-selected proposal with the number', async () => {
    const a = await caseEntry({ ava: setValue(lv(), '1.01.0010', (p) => quantityValue(p, 112.5)), mine: lv() });
    expect(field(a, '1.01.0010', 'Menge')).toMatchObject({ ausgang: 'nurAva' });
    const v = proposal(a, '1.01.0010', 'Menge');
    expect(v).toMatchObject({
      art: 'wert',
      wert: 112.5,
      vorauswahl: true,
      lvWert: '100',
      avaWert: '112,5',
    });
  });

  it('only LV-Studio changed it: kept and reported, nothing proposed', async () => {
    const a = await caseEntry({ ava: lv(), mine: setValue(lv(), '1.01.0010', (p) => manualQuantity(p, 90)) });
    expect(field(a, '1.01.0010', 'Menge')?.ausgang).toBe('nurLvStudio');
    expect(a.vorschlaege).toHaveLength(0);
  });

  it('both changed it the same way: nothing to do', async () => {
    const a = await caseEntry({
      ava: setValue(lv(), '1.01.0010', (p) => quantityValue(p, 90)),
      mine: setValue(lv(), '1.01.0010', (p) => manualQuantity(p, 90)),
    });
    expect(field(a, '1.01.0010', 'Menge')?.ausgang).toBe('gleichGeaendert');
    expect(a.vorschlaege).toHaveLength(0);
  });

  it('both changed it differently: Konflikt, pre-selection by the leading system (LV-Studio)', async () => {
    const a = await caseEntry({
      ava: setValue(lv(), '1.01.0010', (p) => quantityValue(p, 120)),
      mine: setValue(lv(), '1.01.0010', (p) => manualQuantity(p, 90)),
      fuehrend: 'lvstudio',
    });
    expect(field(a, '1.01.0010', 'Menge')?.ausgang).toBe('konflikt');
    const v = proposal(a, '1.01.0010', 'Menge');
    expect(v?.vorauswahl).toBe(false);
    expect(v?.vorauswahlGrund).toContain('LV-Studio führt');
    expect(line(a, '1.01.0010')?.ausgang).toBe('konflikt');
  });

  it('the AVA leading pre-selects the AVA value in a conflict — still only a pre-selection', async () => {
    const a = await caseEntry({
      ava: setValue(lv(), '1.01.0010', (p) => quantityValue(p, 120)),
      mine: setValue(lv(), '1.01.0010', (p) => manualQuantity(p, 90)),
      fuehrend: 'ava',
    });
    expect(proposal(a, '1.01.0010', 'Menge')?.vorauswahl).toBe(true);
    expect(a.fuehrend.wirksam).toBe('ava');
  });

  it('„nachVersand“: LV-Studio before the first dispatch, the AVA after it', async () => {
    const f = {
      ava: setValue(lv(), '1.01.0010', (p) => quantityValue(p, 120)),
      mine: setValue(lv(), '1.01.0010', (p) => manualQuantity(p, 90)),
      fuehrend: 'nachVersand' as const,
    };
    const before = await caseEntry({ ...f, versandtVorher: false });
    const after = await caseEntry({ ...f, versandtVorher: true });
    expect(before.fuehrend.wirksam).toBe('lvstudio');
    expect(after.fuehrend.wirksam).toBe('ava');
    expect(before.fuehrend.text).toContain('noch nicht versandt');
  });

  it('an X83 carries no price: silence is not „clear it“, an own EP stays LV-Studio’s', async () => {
    const mine = setValue(lv(), '1.01.0010', (p) => ({ ...p, unitPrice: 42 }));
    const a = await caseEntry({ ava: lv(), mine });
    expect(field(a, '1.01.0010', 'EP')).toMatchObject({ ava: null, ausgang: 'nurLvStudio' });
    expect(proposal(a, '1.01.0010', 'EP')).toBeUndefined();
  });

  it('an empty long text in the file is silence, not a deletion', async () => {
    const ava = setValue(lv(), '1.01.0010', (p) => ({ ...p, source: { ...p.source, longText: '' } }));
    const a = await caseEntry({ ava, mine: lv() });
    expect(field(a, '1.01.0010', 'Langtext')).toMatchObject({ ava: null, ausgang: 'unveraendert' });
  });

  it('a long text changed in the AVA is proposed with its full text', async () => {
    const ava = setValue(lv(), '1.02.0010', (p) => ({
      ...p,
      source: { ...p.source, longText: 'Zementgebunden, feuchtebeständig.' },
    }));
    const a = await caseEntry({ ava, mine: lv() });
    const v = proposal(a, '1.02.0010', 'Langtext');
    expect(v).toMatchObject({
      wert: 'Zementgebunden, feuchtebeständig.',
      lvWert: 'Zementgebunden.',
    });
    expect(field(a, '1.02.0010', 'Langtext')?.basis?.anzeige).toBe('Zementgebunden.');
  });

  it('compares the kind as a plain field — an unknown kind string is handled generically', async () => {
    const baseValue = setValue(lv(), '1.01.0020', (p) => ({
      ...p,
      kind: 'stundenlohn' as Position['kind'],
    }));
    const a = await caseEntry({ basis: baseValue, ava: lv(), mine: lv() });
    // The reader reads no kind: the file says nothing; LV-Studio's value differs from the base.
    expect(field(a, '1.01.0020', 'Positionsart')).toMatchObject({
      ava: null,
      ausgang: 'nurLvStudio',
    });
    expect(field(a, '1.01.0020', 'Positionsart')?.basis?.anzeige).toBe('stundenlohn');
  });

  it('an open source conflict in LV-Studio keeps the AVA value from being pre-selected', async () => {
    const mine = setValue(lv(), '1.01.0010', (p) => ({
      ...p,
      conflicts: { quantity: { source: 101, manual: 100 } },
    }));
    const a = await caseEntry({ ava: setValue(lv(), '1.01.0010', (p) => quantityValue(p, 120)), mine });
    const v = proposal(a, '1.01.0010', 'Menge');
    expect(v?.vorauswahl).toBe(false);
    expect(v?.vorauswahlGrund).toContain('Quellkonflikt');
  });
});

/* ------------------------------------------------------------- structure */

describe('Drei-Wege-Abgleich: Struktur', () => {
  it('a position new in the AVA becomes an insert proposal with the AVA’s OZ, title and a kind', async () => {
    const fresh = pos('1.02.0030', {
      title: '02',
      unit: 'm',
      source: { shortText: 'Deckenschott F30', longText: 'Bis Rohdecke.', quantity: 46.5 },
    });
    const a = await caseEntry({ ava: [...lv(), fresh], mine: lv() });
    const v = proposal(a, '1.02.0030');
    expect(v).toMatchObject({ art: 'einfuegen', vorauswahl: true, ausgang: 'nurAva' });
    expect(v?.neu).toMatchObject({
      oz: '1.02.0030',
      titel: '02',
      menge: 46.5,
      einheit: 'm',
      art: 'normal',
    });
    expect(v?.neu?.artHinweis).toContain('nicht lesbar');
    expect(line(a, '1.02.0030')?.art).toBe('neuInAva');
  });

  it('an item without quantity and unit is proposed as a Hinweistext', async () => {
    const fresh = pos('1.01.0005', {
      unit: '',
      source: { shortText: 'Hinweis zu den Wänden', longText: 'Bitte beachten.', quantity: 0 },
    });
    const a = await caseEntry({ ava: [...lv(), fresh], mine: lv() });
    expect(proposal(a, '1.01.0005')?.neu).toMatchObject({ art: 'text', menge: null, einheit: '' });
  });

  it('an Ausführungsbeschreibung is proposed as such when the kind exists, else as a text with a note', async () => {
    const fresh = pos('1.01.0005', {
      unit: '',
      source: {
        shortText: 'Ausführungsbeschreibung AB 1: Wände',
        longText: 'Gilt für …',
        quantity: 0,
      },
    });
    const a = await caseEntry({ ava: [...lv(), fresh], mine: lv() });
    const n = proposal(a, '1.01.0005')?.neu;
    if ((positionKinds as readonly string[]).includes('ausfuehrungsbeschreibung')) {
      expect(n?.art).toBe('ausfuehrungsbeschreibung');
    } else {
      expect(n?.art).toBe('text');
      expect(n?.artHinweis).toContain('gibt es in diesem Stand nicht');
    }
  });

  it('a position in a new AVA title needs the title proposal; without it the plan refuses it', async () => {
    const fresh = pos('1.03.0010', {
      title: '03',
      source: { shortText: 'Deckensegel', longText: '', quantity: 32 },
    });
    const titleValue = [...T, { key: '03', name: 'Aufenthaltsbereich' }];
    const a = await caseEntry({ ava: [...lv(), fresh], avaTitel: titleValue, mine: lv() });
    const t = a.vorschlaege.find((v) => v.art === 'titelEinfuegen');
    const p = proposal(a, '1.03.0010');
    expect(t?.titel).toEqual({ key: '03', name: 'Aufenthaltsbereich' });
    expect(p?.braucht).toEqual([t?.id]);
    const withoutTitle = comparisonPlan(a, [p?.id as string]);
    expect(withoutTitle.operationen).toHaveLength(0);
    expect(withoutTitle.abgelehnt[0]?.grund).toContain('braucht zuerst');
    const withPart = comparisonPlan(a, [p?.id as string, t?.id as string]);
    expect(withPart.operationen.map((o) => o.art)).toEqual(['titelEinfuegen', 'einfuegen']);
  });

  it('a position deleted in the AVA is reported with „entfernen“ — never pre-selected, never applied by default', async () => {
    const a = await caseEntry({ ava: lv().filter((p) => p.oz !== '1.02.0020'), mine: lv() });
    const v = proposal(a, '1.02.0020');
    expect(v).toMatchObject({
      art: 'entfernen',
      vorauswahl: false,
      bestaetigen: true,
      ausgang: 'nurAva',
    });
    expect(line(a, '1.02.0020')?.art).toBe('entferntInAva');
    expect(comparisonPlan(a).operationen).toHaveLength(0);
    expect(comparisonPlan(a, [v?.id as string]).operationen[0]).toMatchObject({ art: 'entfernen' });
  });

  it('deleted in the AVA but changed in LV-Studio since: Konflikt', async () => {
    const a = await caseEntry({
      ava: lv().filter((p) => p.oz !== '1.02.0020'),
      mine: setValue(lv(), '1.02.0020', (p) => manualQuantity(p, 30)),
    });
    expect(proposal(a, '1.02.0020')?.ausgang).toBe('konflikt');
    expect(proposal(a, '1.02.0020')?.grund).toContain('seither geändert (Menge)');
  });

  it('a renumbered position is found by its text: OZ mapping row with the reason, renumber proposed', async () => {
    const ava = setValue(lv(), '1.01.0020', (p) => ({ ...p, oz: '1.01.0030' }));
    const a = await caseEntry({ ava, mine: lv() });
    expect(a.ozZuordnung).toHaveLength(1);
    expect(a.ozZuordnung[0]).toMatchObject({
      alt: '1.01.0020',
      neu: '1.01.0030',
      lv: '1.01.0020',
      wie: 'text',
    });
    expect(a.ozZuordnung[0]?.grund).toMatch(/Kurztext zu 100 % gleich, Einheit m² gleich/);
    expect(proposal(a, '1.01.0030', 'OZ')).toMatchObject({
      art: 'umnummerieren',
      ozNeu: '1.01.0030',
      vorauswahl: true,
    });
    expect(a.zahlen.neuInAva).toBe(0);
  });

  it('renumbered, and a new item on the freed OZ: the old one follows its text, the new one is new', async () => {
    const ava = [
      ...setValue(lv(), '1.01.0020', (p) => ({ ...p, oz: '1.01.0040' })),
      pos('1.01.0020', {
        source: { shortText: 'Vorsatzschale einseitig', longText: '', quantity: 12 },
      }),
    ];
    const a = await caseEntry({ ava, mine: lv() });
    expect(a.ozZuordnung[0]).toMatchObject({ alt: '1.01.0020', neu: '1.01.0040' });
    expect(a.vorschlaege.find((v) => v.neu?.oz === '1.01.0020')?.art).toBe('einfuegen');
    expect(proposal(a, '1.01.0040', 'OZ')?.art).toBe('umnummerieren');
  });

  it('same OZ, text rewritten: matched by place, flagged as uncertain', async () => {
    const ava = setValue(lv(), '1.02.0020', (p) => ({
      ...p,
      source: {
        ...p.source,
        shortText: 'Wartungsklappe 60 × 60 brandschutzgeprüft',
        longText: 'Mit Prüfzeugnis.',
      },
    }));
    const a = await caseEntry({ ava, mine: lv() });
    expect(line(a, '1.02.0020')?.zuordnung?.wie).toBe('ozSchwach');
    expect(line(a, '1.02.0020')?.hinweise.join(' ')).toContain('Zuordnung unsicher');
    expect(proposal(a, '1.02.0020', 'Kurztext')?.ausgang).toBe('nurAva');

    // Confirmed once (0064 B): the same file position to the same LV position is then certain.
    const key = lv().find((p) => p.oz === '1.02.0020')?.key as string;
    const g: StoredAssignment = { quelle: AVA_ASSIGNMENT_SOURCE, dateiOz: '1.02.0020', dateiKurztext: 'Wartungsklappe 60 × 60 brandschutzgeprüft', positionKey: key, wie: 'ozSchwach', grund: 'gleiche OZ', am: '2026-11-03T10:00:00Z' };
    const b = await caseEntry({ ava, mine: lv(), bestaetigt: [g] });
    expect(line(b, '1.02.0020')?.zuordnung).toMatchObject({ wie: 'oz' });
    expect(line(b, '1.02.0020')?.zuordnung?.grund).toContain('bestätigt am 2026-11-03');
    expect(line(b, '1.02.0020')?.hinweise.join(' ')).not.toContain('Zuordnung unsicher');
    const c = await caseEntry({ ava, mine: lv(), bestaetigt: [{ ...g, abgelehnt: true }] });
    expect(line(c, '1.02.0020')?.zuordnung?.wie).toBe('ozSchwach');
  });

  it('a fixed OZ is not renumbered', async () => {
    const mine = setValue(lv(), '1.01.0020', (p) => ({ ...p, ozFixed: true }));
    const a = await caseEntry({
      ava: setValue(lv(), '1.01.0020', (p) => ({ ...p, oz: '1.01.0030' })),
      mine,
    });
    expect(proposal(a, '1.01.0030', 'OZ')).toMatchObject({
      uebernehmbar: false,
      vorauswahl: false,
    });
  });

  it('renumbered in LV-Studio only: the position is still the same (by key) and keeps its OZ', async () => {
    const mine = setValue(lv(), '1.01.0020', (p) => ({ ...p, oz: '1.01.0015' }));
    const a = await caseEntry({ ava: lv(), mine });
    expect(field(a, '1.01.0015', 'OZ')?.ausgang).toBe('nurLvStudio');
    expect(line(a, '1.01.0015')?.zuordnung?.wie).toBe('oz');
    expect(a.vorschlaege).toHaveLength(0);
  });

  it('a generated position: AVA values become manual values; its unit is not the AVA’s to change', async () => {
    const gen = (ps: Position[]) =>
      setValue(ps, '1.01.0010', (p) => ({
        ...p,
        manual: false,
        module: 'flaechen',
        key: 'flaechen:wand',
      }));
    const ava = setValue(lv(), '1.01.0010', (p) => ({ ...quantityValue(p, 130), unit: 'm' }));
    const a = await caseEntry({ basis: gen(lv()), ava, mine: gen(lv()) });
    expect(line(a, '1.01.0010')?.erzeugt).toBe(true);
    expect(proposal(a, '1.01.0010', 'Menge')?.grund).toContain(
      'manueller Wert, der Rechenweg bleibt',
    );
    expect(proposal(a, '1.01.0010', 'Einheit')).toMatchObject({
      uebernehmbar: false,
      vorauswahl: false,
    });
  });

  it('deleted in LV-Studio, untouched in the AVA: stays deleted, reported', async () => {
    const mine = setValue(lv(), '1.02.0020', (p) => ({
      ...p,
      flags: { isRemoved: true },
      deleted: { at: 'x' },
    }));
    const a = await caseEntry({ ava: lv(), mine });
    expect(line(a, '1.02.0020')).toMatchObject({
      art: 'entferntInLvStudio',
      ausgang: 'nurLvStudio',
    });
    expect(a.vorschlaege).toHaveLength(0);
  });

  it('deleted in LV-Studio, changed in the AVA: Konflikt with „wiederherstellen“', async () => {
    const mine = setValue(lv(), '1.02.0020', (p) => ({
      ...p,
      flags: { isRemoved: true },
      deleted: { at: 'x' },
    }));
    const a = await caseEntry({
      ava: setValue(lv(), '1.02.0020', (p) => quantityValue(p, 30)),
      mine,
      fuehrend: 'lvstudio',
    });
    const v = proposal(a, '1.02.0020');
    expect(v).toMatchObject({ art: 'wiederherstellen', ausgang: 'konflikt', vorauswahl: false });
  });

  it('a position new in LV-Studio is LV-Studio’s and only reported', async () => {
    const extra = pos('1.02.0030', {
      title: '02',
      source: { shortText: 'Deckenschott', longText: '', quantity: 5 },
    });
    const a = await caseEntry({ ava: lv(), mine: [...lv(), extra] });
    expect(line(a, '1.02.0030')).toMatchObject({ art: 'neuInLvStudio', ausgang: 'nurLvStudio' });
    expect(a.vorschlaege).toHaveLength(0);
  });

  it('the same position added on both sides is paired, its differences have no base', async () => {
    const fresh = (q: number) =>
      pos('1.02.0030', {
        title: '02',
        unit: 'm',
        source: { shortText: 'Deckenschott F30', longText: '', quantity: q },
      });
    const a = await caseEntry({
      ava: [...lv(), fresh(46)],
      mine: [...lv(), fresh(40)],
      fuehrend: 'lvstudio',
    });
    expect(line(a, '1.02.0030')?.art).toBe('beideNeu');
    expect(field(a, '1.02.0030', 'Menge')?.ausgang).toBe('ohneBasis');
    expect(proposal(a, '1.02.0030', 'Menge')?.vorauswahl).toBe(false);
  });
});

/* --------------------------------------------------------------- titles */

describe('Drei-Wege-Abgleich: Titel', () => {
  it('a title renamed in the AVA is proposed; one renamed on both sides differently is a Konflikt', async () => {
    const a = await caseEntry({
      ava: lv(),
      avaTitel: [
        { key: '01', name: 'Trennwände' },
        { key: '02', name: 'Unterdecken' },
      ],
      mine: lv(),
      mineTitel: [
        { key: '01', name: 'Wände' },
        { key: '02', name: 'Deckensysteme' },
      ],
      fuehrend: 'lvstudio',
    });
    const t1 = a.titel.find((t) => t.key === '01');
    const t2 = a.titel.find((t) => t.key === '02');
    expect(t1?.name.ausgang).toBe('nurAva');
    expect(a.vorschlaege.find((v) => v.id === t1?.vorschlag)).toMatchObject({
      art: 'titelUmbenennen',
      vorauswahl: true,
    });
    expect(t2?.name.ausgang).toBe('konflikt');
    expect(a.vorschlaege.find((v) => v.id === t2?.vorschlag)?.vorauswahl).toBe(false);
  });

  it('a title gone from the AVA is reported, not removed — no core path, and the reader cannot see empty titles', async () => {
    const a = await caseEntry({
      ava: lv().filter((p) => p.title !== '02'),
      avaTitel: [T[0] as Title],
      mine: lv(),
    });
    const t = a.titel.find((x) => x.key === '02');
    expect(t?.art).toBe('entferntInAva');
    expect(t?.vorschlag).toBeUndefined();
    expect(t?.hinweise.join(' ')).toContain('keinen Weg');
    expect(a.vorschlaege.filter((v) => v.art === 'entfernen')).toHaveLength(2);
  });
});

/* ------------------------------------------------------------- the base */

describe('Drei-Wege-Abgleich: Basis', () => {
  it('without a base: two-way, every difference „Basis unbekannt“, nothing proposed for LV-only rows', async () => {
    const extra = pos('1.02.0030', {
      title: '02',
      source: { shortText: 'Deckenschott', longText: '', quantity: 5 },
    });
    const a = await caseEntry({
      basis: null,
      ava: setValue(lv(), '1.01.0010', (p) => quantityValue(p, 120)),
      mine: [...lv(), extra],
      fuehrend: 'lvstudio',
    });
    expect(a.basis.art).toBe('keine');
    expect(a.basis.text).toContain('Zwei-Wege');
    expect(field(a, '1.01.0010', 'Menge')?.ausgang).toBe('ohneBasis');
    expect(field(a, '1.01.0020', 'Menge')?.ausgang).toBe('unveraendert');
    expect(line(a, '1.02.0030')?.ausgang).toBe('ohneBasis');
    expect(a.vorschlaege.every((v) => v.art !== 'entfernen')).toBe(true);
    expect(proposal(a, '1.01.0010', 'Menge')?.vorauswahl).toBe(false);
  });

  it('an older dispatch (fingerprint only): three-way for quantity and texts, two-way for EP and titles', async () => {
    const ava = setValue(lv(), '1.01.0010', (p) => quantityValue(p, 120));
    const mine = setValue(lv(), '1.01.0020', (p) => manualQuantity(p, 45));
    const a = await caseEntry({ ava, mine, fingerabdruck: true });
    expect(a.basis.art).toBe('fingerabdruck');
    expect(a.basis.text).toContain('EP und Titel nur zwei Wege');
    expect(field(a, '1.01.0010', 'Menge')?.ausgang).toBe('nurAva');
    expect(field(a, '1.01.0020', 'Menge')?.ausgang).toBe('nurLvStudio');
    expect(field(a, '1.01.0010', 'Langtext')?.basis?.anzeige).toBe('(Text nicht gespeichert)');
    expect(a.titel.every((t) => t.name.basis === null)).toBe(true);
  });

  it('abgleichBasis: the dispatch’s content, else its fingerprint; a worked-through return is the newer base', async () => {
    const lvA = lv();
    let p = newProtocol();
    ({ p } = create(p, { ...(await dispatch(lvA)), inhalt: lvContent(lvA, T) }));
    const on = async (name: string, at: string) => ({
      ...(await dispatch(lvA, { datei: name, am: at })),
      richtung: 'ein' as const,
      bearbeitet: true,
      inhalt: asFile(lvA),
      dateiOz: lvA.map((x) => x.oz),
    });
    const r1 = create(p, await on('A.X83', '2026-10-20T09:00:00.000Z'));
    p = r1.p;
    expect(comparisonBase(p, r1.v.id)).toMatchObject({ vorgangId: 'ava-1', quelle: 'versand' });
    expect(comparisonBase(p, r1.v.id)?.inhalt?.positionen[0]?.langtext).toBe('Einfach beplankt.');
    const v = noteApplication(p, {
      importId: r1.v.id,
      am: 'x',
      wer: 'planer',
      optionen: { preise: false, mengen: true, texte: true },
      angewendet: 0,
      konflikte: 0,
      text: '',
      entscheidungen: [],
    });
    if (!v.ok) throw new Error(v.grund);
    const r2 = create(v.wert, await on('B.X83', '2026-10-25T09:00:00.000Z'));
    expect(comparisonBase(r2.p, r2.v.id)).toMatchObject({ vorgangId: r1.v.id, quelle: 'ruecklauf' });
  });

  it('abgleichBasis: an older dispatch without content gives its fingerprint; no Bezug gives none', async () => {
    const lvA = lv();
    let p = newProtocol();
    ({ p } = create(p, await dispatch(lvA)));
    const r = create(p, {
      ...(await dispatch(lvA, { datei: 'A.X83', am: '2026-10-20T09:00:00.000Z' })),
      richtung: 'ein',
      dateiOz: lvA.map((x) => x.oz),
    });
    const b = comparisonBase(r.p, r.v.id);
    expect(b?.inhalt).toBeUndefined();
    expect(b?.fassung?.positionen).toHaveLength(4);
    const foreign = create(r.p, {
      ...(await dispatch(lvA, { datei: 'C.X83', am: '2026-10-21T09:00:00.000Z' })),
      richtung: 'ein',
      dateiOz: ['9.99.9990'],
    });
    expect(comparisonBase(foreign.p, foreign.v.id)).toBeNull();
  });

  it('fuehrendFuer: default „nachVersand“, the setting travels in the log and an invalid one is dropped', async () => {
    const p = newProtocol();
    expect(leadingFor(p, null, 'Trockenbau')).toEqual({
      einstellung: 'nachVersand',
      versandtVorher: false,
    });
    const readResult = readProtocol({
      ...p,
      einstellungen: { prueflisteBlockiert: false, fuehrend: 'ava' },
    });
    expect(readResult.ok && readResult.wert.einstellungen.fuehrend).toBe('ava');
    const wrong = readProtocol({ ...p, einstellungen: { fuehrend: 'excel' } });
    expect(wrong.ok && wrong.wert.einstellungen.fuehrend).toBeUndefined();
  });
});

/* ---------------------------------------------------------------- plan */

describe('Abgleich-Plan', () => {
  it('without a selection takes the pre-selection; unticked proposals are „LV-Studio behalten“', async () => {
    const a = await caseEntry({
      ava: setValue(
        setValue(lv(), '1.01.0010', (p) => quantityValue(p, 120)),
        '1.01.0020',
        (p) => quantityValue(p, 70),
      ),
      mine: setValue(lv(), '1.01.0020', (p) => manualQuantity(p, 45)),
      fuehrend: 'lvstudio',
    });
    const plan = comparisonPlan(a);
    expect(plan.operationen).toHaveLength(1);
    expect(plan.operationen[0]).toMatchObject({ art: 'wert', feld: 'Menge', wert: 120 });
    expect(plan.entscheidungen.map((e) => e.wahl).sort()).toEqual(['ava', 'lvstudio']);
    expect(plan.grund).toBe(returnReason('LV_aus_AVA.X83'));
  });

  it('orders titles before positions and the unit before its price, and says when no EP follows a unit', async () => {
    const ava = setValue(lv(), '1.01.0010', (p) => ({ ...quantityValue(p, 120), unit: 'm' }));
    const a = await caseEntry({ ava, mine: lv() });
    const plan = comparisonPlan(a);
    const unitText = plan.operationen.find((o) => o.art === 'wert' && o.feld === 'Einheit');
    expect(unitText).toMatchObject({ epFolgt: false });
    const byField = plan.operationen.map((o) => (o.art === 'wert' ? o.feld : o.art));
    expect(byField.indexOf('Einheit')).toBeLessThan(byField.indexOf('Menge'));
  });

  it('a proposal that is not applicable is refused with its reason, even when ticked', async () => {
    const mine = setValue(lv(), '1.01.0020', (p) => ({ ...p, ozFixed: true }));
    const a = await caseEntry({
      ava: setValue(lv(), '1.01.0020', (p) => ({ ...p, oz: '1.01.0030' })),
      mine,
    });
    const v = proposal(a, '1.01.0030', 'OZ');
    const plan = comparisonPlan(a, [v?.id as string]);
    expect(plan.operationen).toHaveLength(0);
    expect(plan.abgelehnt[0]?.grund).toContain('feste OZ');
  });
});

/* -------------------------------------------------- content and status */

describe('Inhalt und Synchronstatus', () => {
  it('lvInhalt keeps full texts, keys, the kind as text and whether a position was generated', () => {
    const ps = setValue(lv(), '1.01.0010', (p) => ({ ...p, manual: false, module: 'flaechen' }));
    const i = lvContent(ps, T);
    expect(i.positionen[0]).toMatchObject({
      key: 't:1.01.0010',
      art: 'normal',
      langtext: 'Einfach beplankt.',
      langtextHash: textHash('Einfach beplankt.'),
      erzeugt: true,
    });
    expect(i.titel).toHaveLength(2);
  });

  it('values taken „aus AVA-Rücklauf …“ count as übernommen; „LV-Studio behalten“ is no open deviation', async () => {
    const lvA = lv();
    let p = newProtocol();
    ({ p } = create(p, await dispatch(lvA)));
    const r = create(p, {
      ...(await dispatch(lvA, { datei: 'A.X83', am: '2026-10-20T09:00:00.000Z' })),
      richtung: 'ein',
      bearbeitet: true,
      dateiOz: lvA.map((x) => x.oz),
      rueckmeldung: {
        werte: [
          {
            oz: '1.01.0010',
            positionKey: 't:1.01.0010',
            ep: null,
            menge: 120,
            einheit: 'm²',
            kurztext: null,
            langtext: null,
            bieterkommentar: false,
            felder: ['Menge'],
          },
          {
            oz: '1.01.0020',
            positionKey: 't:1.01.0020',
            ep: null,
            menge: 70,
            einheit: 'm²',
            kurztext: null,
            langtext: null,
            bieterkommentar: false,
            felder: ['Menge'],
          },
        ],
        nurInDatei: [],
        nurImLv: [],
        zahlen: {
          beide: 2,
          nurDatei: 0,
          nurLv: 0,
          epGeaendert: 0,
          mengeGeaendert: 2,
          kurztextGeaendert: 0,
          langtextGeaendert: 0,
          einheitAbweichend: 0,
          bieterkommentare: 0,
        },
        bericht: [],
      },
    });
    const v = noteApplication(r.p, {
      importId: r.v.id,
      am: 'x',
      wer: 'planer',
      optionen: { preise: false, mengen: true, texte: false },
      angewendet: 1,
      konflikte: 0,
      text: '',
      entscheidungen: [
        {
          oz: '1.01.0020',
          positionKey: 't:1.01.0020',
          feld: 'Menge',
          wahl: 'lvstudio',
          avaWert: '70',
        },
      ],
    });
    if (!v.ok) throw new Error(v.grund);
    const after = setValue(lvA, '1.01.0010', (x) => ({
      ...x,
      overrides: {
        quantity: { value: 120, original: 100, date: 'x', reason: 'aus AVA-Rücklauf A.X83' },
      },
      unlocked: { quantity: true },
    }));
    const s = syncState(after, v.wert, 'Trockenbau');
    expect(s.zeilen.find((z) => z.oz === '1.01.0010')?.status).toBe('uebernommen');
    const kept = s.zeilen.find((z) => z.oz === '1.01.0020');
    expect(kept?.felder).toHaveLength(0);
    expect(kept?.hinweise.join(' ')).toContain('LV-Studio behalten (Menge)');
  });
});

/* ------------------------------------------------- the Nordtor fixture 08 */

describe('Feuerwache Nordtor — 08 X83 aus der AVA (fiktiv, unvalidiertes GAEB)', () => {
  const filePath = join(NORDTOR, X83_EDITED);

  it('the stored file is what our exporter makes of the edited X83 (golden)', () => {
    const xml = nordtorAvaEditedXml();
    if (process.env.AVA_FIXTURE_SCHREIBEN === '1' || !existsSync(filePath))
      writeFileSync(filePath, xml, 'utf8');
    expect(readFileSync(filePath, 'utf8')).toBe(xml);
  });

  it('three-way against the dispatched X83: 2 new, 1 renumbered, 1 long text, 1 quantity, 1 deleted, 1 new title', async () => {
    const sent = nordtorLv();
    const readResult = readEditedLv(readFileSync(filePath, 'utf8'), X83_EDITED);
    if (!readResult.ok) throw new Error(readResult.fehler);
    const mine = setValue(sent.positions, '1.01.0040', (p) => manualQuantity(p, 78));
    const a = threeWayComparison({
      datei: {
        name: X83_EDITED,
        phase: 'X83',
        inhalt: contentFromFile(readResult.datei, readResult.titel),
      },
      basis: {
        vorgangId: 'ava-1',
        datei: '01_LV_Trockenbau_Nordtor.X83',
        am: '',
        quelle: 'versand',
        inhalt: lvContent(sent.positions, sent.titles),
      },
      lv: { positions: mine, titles: sent.titles },
      fuehrend: { einstellung: 'nachVersand', versandtVorher: true },
    });
    expect(a.zahlen.neuInAva).toBe(2);
    expect(a.ozZuordnung).toEqual([
      expect.objectContaining({ alt: '1.01.0060', neu: '1.01.0070', wie: 'text' }),
    ]);
    expect(field(a, '1.02.0020', 'Langtext')?.ausgang).toBe('nurAva');
    expect(field(a, '1.01.0040', 'Menge')).toMatchObject({ ausgang: 'konflikt' });
    expect(field(a, '1.01.0040', 'Menge')?.ava?.anzeige).toBe('81,6');
    expect(field(a, '1.01.0040', 'Menge')?.lv?.anzeige).toBe('78');
    expect(proposal(a, '1.02.0030')).toMatchObject({ art: 'entfernen', vorauswahl: false });
    expect(a.titel.find((t) => t.key === '05')).toMatchObject({ art: 'neuInAva' });
    expect(proposal(a, '1.05.0010')?.braucht).toHaveLength(1);
    const from = proposal(a, '1.01.0005')?.neu;
    expect(['ausfuehrungsbeschreibung', 'text']).toContain(from?.art);
    expect(from?.menge).toBeNull();
    // Every other position is unchanged on both sides.
    expect(a.zahlen.unveraendert).toBe(11);
    expect(a.grenzen[0]).toContain('Positionsart');
    expect(await sha256Text(readFileSync(filePath, 'utf8'))).toMatch(/^[0-9a-f]{64}$/);
  });
});
