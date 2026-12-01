import { describe, expect, it } from 'vitest';
import { valuesFrom } from './evaluate.js';
import { kindFromPlanKind, detectKind, readFileName, compareIndex } from './foundations.js';
import { MAIL_RULE_SET_FORMAT, readRuleSet, DEFAULT_RULES } from './rules.js';
import { CONTEXT, ITEMS, ZS2 } from './test-helpers.js';
import { sentences } from './text.js';
import type { Mail, MailProposal } from './types.js';
import { splitQuote } from './quote.js';

function mail(text: string, extra: Partial<Mail> = {}): Mail {
  return {
    format: 'eml',
    dateiname: 't.eml',
    messageId: 'm1@example.org',
    inReplyTo: null,
    references: [],
    betreff: 'Test',
    von: { name: 'Anna Beispiel', adresse: 'a.beispiel@example.org' },
    an: [],
    cc: [],
    datum: '2026-10-20T10:00:00+02:00',
    datumRoh: null,
    text,
    textHerkunft: 'text/plain',
    anhaenge: [],
    rundschreiben: null,
    roh: new Uint8Array(),
    bericht: [],
    ...extra,
  };
}

const kinds = (v: MailProposal[]) => v.map((x) => x.art);
const pdf = (fileName: string) => ({
  dateiname: fileName,
  mime: 'application/pdf',
  bytes: new Uint8Array([1]),
  inline: false,
});

describe('quote separation', () => {
  it('„Am … schrieb …:" over two lines cuts the quote; „> " lines inline are quotes; the closing formula starts the signature', () => {
    const t = splitQuote(
      'Ja, so machen wir es.\n> alte Frage\nAntwort darunter.\n\nViele Grüße\nAnna\n\nAm 14.10.2026 um 16:05 schrieb Lena Albers\n<l.albers@example.org>:\n> alles alt',
    );
    expect(t.abschnitte.map((a) => a.art)).toEqual(['neu', 'zitat', 'neu', 'signatur', 'zitat']);
    expect(t.neu).toBe('Ja, so machen wir es.\n\nAntwort darunter.');
    expect(t.trenner).toContain('schrieb');
  });

  it('Outlook „Von: … Gesendet: …" and „-----Ursprüngliche Nachricht-----" cut', () => {
    expect(
      splitQuote('Neu.\n\nVon: X <x@example.org>\nGesendet: Montag\nBetreff: alt\n\nalt').neu,
    ).toBe('Neu.');
    expect(splitQuote('Neu.\n-----Ursprüngliche Nachricht-----\nalt').neu).toBe('Neu.');
    expect(splitQuote('Neu.\n-----Original Message-----\nalt').zitat).toBe(
      '-----Original Message-----\nalt',
    );
  });

  it('a forward keeps the forwarded text as „weitergeleitet", without its separator or signature', () => {
    const t = splitQuote(
      'zur Info\n\n---------- Weitergeleitete Nachricht ----------\nVon: X\n\nDer Plan gilt.\n\nBeste Grüße\nX',
    );
    expect(t.abschnitte.map((a) => a.art)).toEqual(['neu', 'zitat', 'weitergeleitet', 'signatur']);
    // a „WG:" subject makes an Outlook block a forward too
    expect(
      splitQuote('siehe unten\nVon: X\nGesendet: heute\n\nInhalt', {
        weiterleitung: true,
      }).abschnitte.map((a) => a.art),
    ).toEqual(['neu', 'zitat', 'weitergeleitet']);
  });

  it('sentences: ordinals, dates and abbreviations do not split', () => {
    expect(
      sentences(
        'Im 2. OG gilt ab 14.10. der neue Stand, z. B. Raum 2.05. Danach kommt Satz zwei? Ja!',
      ).map((s) => s.text),
    ).toEqual([
      'Im 2. OG gilt ab 14.10. der neue Stand, z. B. Raum 2.05.',
      'Danach kommt Satz zwei?',
      'Ja!',
    ]);
  });
});

describe('Offene Punkte', () => {
  it('„Pkt. 3:" without a Zwischenstand matches the current point Nr', () => {
    const v = valuesFrom(mail('Pkt. 3: Lager, 7,5 kN/m².'), 'k', CONTEXT).vorschlaege;
    expect(v[0]?.art === 'antwort' && [v[0].punktId, v[0].weg, v[0].antwort]).toEqual([
      'p3',
      'nr',
      'Lager, 7,5 kN/m².',
    ]);
  });

  it('a numbered list without any Zwischenstand is plain text; with „Offene Punkte" in the subject it is reported', () => {
    expect(
      kinds(valuesFrom(mail('2. Industrieparkett bitte vorsehen.'), 'k', CONTEXT).vorschlaege),
    ).toEqual(['unsortiert']);
    const v = valuesFrom(
      mail('2. Industrieparkett bitte vorsehen.', { betreff: 'AW: Offene Punkte' }),
      'k',
      CONTEXT,
    ).vorschlaege;
    expect(v[0]?.art === 'nicht-zugeordnet' && v[0].bezug).toBe('zwischenstand');
  });

  it('the Zwischenstand is found by subject; „2. OG" at a line start is not item 2', () => {
    const v = valuesFrom(
      mail('2. OG bleibt wie geplant.\n\n4. Keine Ertüchtigung nötig.', {
        betreff: 'AW: Zwischenstand 2',
      }),
      'k',
      CONTEXT,
    );
    expect(v.zwischenstand).toEqual({ id: 'z2', name: 'Zwischenstand 2', weg: 'betreff' });
    expect(
      v.vorschlaege
        .filter((x) => x.art === 'antwort')
        .map((x) => (x.art === 'antwort' ? x.punktId : '')),
    ).toEqual(['p4']);
  });

  it('two Zwischenstände named in the subject: none chosen, reported', () => {
    const v = valuesFrom(
      mail('1. ja', { betreff: 'Zwischenstand 1 und Zwischenstand 2' }),
      'k',
      CONTEXT,
    );
    expect(v.zwischenstand).toBeNull();
    expect(v.bericht[0]?.text).toContain('mehrere Zwischenstände');
  });

  it('an inline answer under a quoted item belongs to that item', () => {
    const text = '> 5. Café 0.03: eigene Zugangskontrolle?\nNein, es schließt mit dem Haus.';
    const v = valuesFrom(
      mail(text, { inReplyTo: 'zs2-20261014.4711@muster-architekten.example.org' }),
      'k',
      CONTEXT,
    ).vorschlaege;
    expect(v[0]?.art === 'antwort' && [v[0].punktId, v[0].weg]).toEqual(['p5', 'inline']);
  });

  it('an OZ two points carry is reported, not assigned', () => {
    const context = {
      ...CONTEXT,
      offenePunkte: [...ITEMS, { ...ITEMS[5], id: 'p8', nr: 8 } as (typeof ITEMS)[number]],
    };
    const v = valuesFrom(mail('03.0010: 3,40 m.'), 'k', context).vorschlaege;
    expect(v[0]?.art === 'nicht-zugeordnet' && [v[0].grund, v[0].kandidaten]).toEqual([
      'OZ 03.0010 gehört zu 2 Punkten — nicht zugeordnet.',
      ['p6', 'p8'],
    ]);
  });

  it('an answer differing from an existing one carries a conflict', () => {
    const context = {
      ...CONTEXT,
      offenePunkte: ITEMS.map((p) =>
        p.nr === 5 ? { ...p, answer: 'Zugang über Haupteingang' } : p,
      ),
    };
    const v = valuesFrom(mail('Punkt 5: eigene Zugangskontrolle.'), 'k', context).vorschlaege;
    expect(v[0]?.art === 'antwort' && v[0].konflikt).toContain('bereits eine andere Antwort');
  });

  it('a point that left the list since the Zwischenstand is reported', () => {
    const context = { ...CONTEXT, offenePunkte: ITEMS.filter((p) => p.nr !== 4) };
    const v = valuesFrom(
      mail('4. erledigt', { betreff: 'AW: Zwischenstand 2' }),
      'k',
      context,
    ).vorschlaege;
    expect(v[0]?.art === 'nicht-zugeordnet' && v[0].grund).toBe(
      'Punkt 4 aus Zwischenstand 2 ist nicht mehr in der Liste der offenen Punkte.',
    );
  });

  it('questions: „?", „bitte klären", „offen:"; sender and date in „von"', () => {
    const v = valuesFrom(
      mail(
        'Wie hoch ist die Brüstung? Offen: Farbe der Türen. Bitte klären, wer die Schließanlage plant.',
      ),
      'k',
      CONTEXT,
    ).vorschlaege;
    expect(kinds(v)).toEqual(['neuer-punkt', 'neuer-punkt', 'neuer-punkt']);
    expect(v[0]?.art === 'neuer-punkt' && v[0].punkt.by).toBe('Anna Beispiel (E-Mail 20.10.2026)');
  });
});

describe('Hinweise and Grundlagen', () => {
  it('a statement with a Gewerk keyword becomes a note with source; own keywords are configurable', () => {
    const v = valuesFrom(mail('Die Akustikdecke im Saal wird abgehängt.'), 'k', CONTEXT).vorschlaege;
    expect(v[0]?.art === 'notiz' && [v[0].gewerk, v[0].spur]).toEqual([
      'Trockenbau',
      'trockenbau/mengen',
    ]);
    const rules = { ...DEFAULT_RULES, gewerkStichworte: { Trockenbau: [] } };
    expect(
      kinds(
        valuesFrom(mail('Die Akustikdecke im Saal wird abgehängt.'), 'k', CONTEXT, rules)
          .vorschlaege,
      ),
    ).toEqual(['unsortiert']);
  });

  it('a statement that fits two Grundlagen equally is reported with both', () => {
    const v = valuesFrom(mail('Achtung: der Grundriss ist geändert.'), 'k', CONTEXT).vorschlaege;
    expect(v[0]?.art === 'nicht-zugeordnet' && [v[0].bezug, v[0].kandidaten]).toEqual([
      'grundlage',
      ['g-a201', 'g-a202'],
    ]);
  });

  it('a plan number in the text decides', () => {
    const v = valuesFrom(mail('KH-A-201 gilt nur noch bis Index c.'), 'k', CONTEXT).vorschlaege;
    expect(v[0]?.art === 'grundlage-ergaenzung' && v[0].grundlageId).toBe('g-a201');
  });

  it('plan file names: patterns, ordering of indices, a PDF without plan number or word is no Grundlage', () => {
    expect(readFileName('KH-A-202_Grundriss-2OG_Index-d.pdf', DEFAULT_RULES)).toEqual({
      plannummer: 'KH-A-202',
      index: 'd',
      name: 'Grundriss 2OG',
      muster: 1,
    });
    expect(readFileName('KH-A-203_c.pdf', DEFAULT_RULES)).toMatchObject({
      plannummer: 'KH-A-203',
      index: 'c',
    });
    expect(compareIndex('d', 'c')).toBe('neuer-index');
    expect(compareIndex('aa', 'z')).toBe('neuer-index');
    expect(compareIndex('2', '10')).toBe('aelterer-index');
    expect(compareIndex('c1', 'c')).toBe('unbekannt');
    expect(detectKind('Protokoll_JF_12.pdf', DEFAULT_RULES)).toBeNull();
    expect(detectKind('Modell.ifc', DEFAULT_RULES)?.art).toBe('modell');
    expect(detectKind('LV_Trockenbau.X83', DEFAULT_RULES)?.art).toBe('gaeb');
  });

  it('attachments: a new plan number is a new Grundlage, an older index is reported, an unknown file stays unsortiert', () => {
    const v = valuesFrom(
      mail('', {
        anhaenge: [
          pdf('KH-A-301_Schnitt-AA_Index-a.pdf'),
          pdf('KH-A-201_Grundriss-1OG_Index-b.pdf'),
          pdf('Foto.pdf'),
        ],
      }),
      'k',
      CONTEXT,
    ).vorschlaege;
    expect(kinds(v)).toEqual(['grundlage-neu', 'grundlage-fassung', 'unsortiert']);
    expect(v[0]?.art === 'grundlage-neu' && v[0].grundlage).toMatchObject({
      art: 'plan',
      unterart: 'Plaene',
      plannummer: 'KH-A-301',
      index: 'a',
    });
    expect(v[1]?.art === 'grundlage-fassung' && v[1].vergleich).toBe('aelterer-index');
  });

  it('a newsletter is not evaluated; switching the rule off evaluates it', () => {
    const m = mail('Neue Trockenbau-Profile?', { rundschreiben: 'List-Unsubscribe' });
    expect(kinds(valuesFrom(m, 'k', CONTEXT).vorschlaege)).toEqual(['unsortiert']);
    expect(
      kinds(valuesFrom(m, 'k', CONTEXT, { ...DEFAULT_RULES, aus: ['rundschreiben'] }).vorschlaege),
    ).toEqual(['neuer-punkt']);
  });

  it('the same mail gives the same proposals (deterministic)', () => {
    const m = mail(
      'Pkt. 3: Lager.\n\nWie hoch ist die Brüstung?\n\nDie Akustikdecke wird abgehängt.',
    );
    expect(valuesFrom(m, 'k', CONTEXT)).toEqual(valuesFrom(m, 'k', CONTEXT));
  });
});

describe('rule set file', () => {
  it('reads an own rule set; missing lists keep the placeholder and say so', () => {
    const r = readRuleSet(
      JSON.stringify({
        format: MAIL_RULE_SET_FORMAT,
        aus: ['frage'],
        gewerkStichworte: { Maler: ['lasur'] },
      }),
    );
    expect(r.ok && [r.regeln.quelle, r.regeln.aus, r.regeln.gewerkStichworte.Maler]).toEqual([
      'eigene',
      ['frage'],
      ['lasur'],
    ]);
    expect(r.ok && r.hinweise).toContain('planMuster fehlt, Vorbelegung verwendet.');
  });

  it('refuses a wrong format, a bad regex and a pattern without plannummer', () => {
    expect(readRuleSet('{}').ok).toBe(false);
    expect(
      readRuleSet(JSON.stringify({ format: MAIL_RULE_SET_FORMAT, planMuster: ['(['] })),
    ).toEqual({ ok: false, fehler: 'planMuster 1 ist kein gültiger regulärer Ausdruck.' });
    expect(
      readRuleSet(JSON.stringify({ format: MAIL_RULE_SET_FORMAT, planMuster: ['^(?<nr>\\d+)$'] })),
    ).toEqual({ ok: false, fehler: 'planMuster 1 hat keine Gruppe „plannummer".' });
  });

  it('the shipped rule set is a placeholder', () => {
    expect(DEFAULT_RULES.quelle).toBe('vorbelegt');
    expect(ZS2.items).toHaveLength(7);
  });
});

describe('integration with packages/plaene', () => {
  it('maps a Planart onto the kinds this package compares', () => {
    expect(
      ['Grundriss', 'Detail', 'Raumbuch', 'Modell', 'Sonstiges', null].map(kindFromPlanKind),
    ).toEqual(['plan', 'plan', 'raumliste', 'modell', 'sonstiges', 'sonstiges']);
  });
});
