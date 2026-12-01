import { describe, expect, it } from 'vitest';
import { filingForFoundation, correspondenceFolder } from './filing.js';
import {
  allProposals,
  evaluate,
  readIn,
  decide,
  newMailbox,
  MailError,
  readMailbox,
  setMailStatus,
} from './mailbox.js';
import { CONTEXT } from './test-helpers.js';
import type { Mail } from './types.js';
import {
  asAnswerRows,
  asFoundationsChanges,
  asNoteInputs,
  asItemInputs,
} from './adopt.js';

const WHEN = { now: '2026-10-22T09:00:00+02:00', who: 'L. Albers' };
const file = (name: string, text: string) => ({
  name,
  bytes: new Uint8Array(Buffer.from(text.replace(/\n/g, '\r\n'), 'utf8')),
});

const A = file(
  'a.eml',
  'From: Anna Beispiel <a@example.org>\nSubject: AW: Zwischenstand 2\nDate: Tue, 20 Oct 2026 10:00:00 +0200\nMessage-ID: <a1@example.org>\n\n2. Industrieparkett.\n\nWie hoch ist die Brüstung?\n\nDie Akustikdecke wird abgehängt.\n',
);
const WITHOUT_ID = file(
  'b.eml',
  'From: b@example.org\nSubject: ohne ID\nDate: Tue, 20 Oct 2026 11:00:00 +0200\n\nText.\n',
);

describe('Postfach', () => {
  it('keys by Message-ID, else by content; same content without ID is a duplicate', async () => {
    const e = await readIn(
      newMailbox(),
      [
        A,
        WITHOUT_ID,
        { ...WITHOUT_ID, name: 'b-kopie.eml', bytes: new Uint8Array([...WITHOUT_ID.bytes, 13, 10]) },
      ],
      WHEN,
    );
    expect(e.postfach.mails.map((m) => m.schluessel.split(':')[0])).toEqual(['mid', 'inhalt']);
    expect(e.doppelt.map((d) => d.grund)).toEqual(['gleicher Inhalt wie b.eml']);
    expect(e.postfach.log.map((l) => l.was)).toEqual([
      'Postfach gelesen: 2 neu, 1 doppelt übersprungen, 0 nicht lesbar',
    ]);
  });

  it('an unreadable file is reported once and remembered', async () => {
    const broken = { name: 'kaputt.msg', bytes: new Uint8Array([1, 2, 3]) };
    const e = await readIn(newMailbox(), [broken], WHEN);
    expect(e.fehler).toHaveLength(1);
    const second = await readIn(e.postfach, [broken], WHEN);
    expect(second.fehler).toHaveLength(0);
    expect(second.bekannt).toEqual(['kaputt.msg']);
  });

  it('status: neu → ausgewertet; proposals vorgeschlagen → übernommen/verworfen, once, logged', async () => {
    const e = await readIn(newMailbox(), [A], WHEN);
    const mail = e.neu[0] as Mail;
    expect(e.postfach.mails[0]?.status).toBe('neu');
    const r = evaluate(e.postfach, mail, WHEN, CONTEXT);
    expect(r.postfach.mails[0]?.status).toBe('ausgewertet');
    const [answer, question, note] = r.vorschlaege;
    let p = decide(r.postfach, answer?.id ?? '', 'uebernommen', WHEN);
    p = decide(p, question?.id ?? '', 'verworfen', WHEN);
    expect(() => decide(p, answer?.id ?? '', 'verworfen', WHEN)).toThrow(MailError);
    expect(allProposals(p, 'vorgeschlagen').map((v) => v.id)).toEqual([note?.id]);
    expect(p.log.length).toBe(4);
    expect(p.log[2]?.was).toContain('übernommen');
  });

  it('evaluating again keeps decided proposals and does not duplicate them', async () => {
    const e = await readIn(newMailbox(), [A], WHEN);
    const mail = e.neu[0] as Mail;
    const r = evaluate(e.postfach, mail, WHEN, CONTEXT);
    const p = decide(r.postfach, r.vorschlaege[0]?.id ?? '', 'uebernommen', WHEN);
    const again = evaluate(p, mail, WHEN, CONTEXT);
    expect(again.vorschlaege).toHaveLength(3);
    expect(again.vorschlaege[0]?.status).toBe('uebernommen');
    expect(new Set(again.vorschlaege.map((v) => v.id)).size).toBe(3);
  });

  it('an ignored mail is not evaluated', async () => {
    const e = await readIn(newMailbox(), [A], WHEN);
    const p = setMailStatus(e.postfach, e.postfach.mails[0]?.schluessel ?? '', 'ignoriert', WHEN);
    const r = evaluate(p, e.neu[0] as Mail, WHEN, CONTEXT);
    expect(r.vorschlaege).toEqual([]);
    expect(r.bericht[0]?.text).toContain('ignoriert');
  });

  it('round trip through JSON; a foreign format is refused', async () => {
    const e = await readIn(newMailbox(), [A], WHEN);
    const r = readMailbox(JSON.stringify(e.postfach));
    expect(r.ok && r.postfach).toEqual(e.postfach);
    expect(readMailbox('{"format":"x"}').ok).toBe(false);
  });

  it('a mail of the folder that sent a Zwischenstand anchors replies in its thread', async () => {
    const sent = file(
      'z.eml',
      'From: l@example.org\nSubject: Offene Punkte - Zwischenstand 2\nDate: Wed, 14 Oct 2026 16:05:00 +0200\nMessage-ID: <zs-ohne-app@example.org>\n\nListe\n',
    );
    const answer = file(
      'r.eml',
      'From: a@example.org\nSubject: AW: Fragen\nDate: Thu, 15 Oct 2026 10:00:00 +0200\nMessage-ID: <r1@example.org>\nIn-Reply-To: <zs-ohne-app@example.org>\n\n4. Keine Ertuechtigung.\n',
    );
    const e = await readIn(newMailbox(), [sent, answer], WHEN);
    const r = evaluate(e.postfach, e.neu[1] as Mail, WHEN, { ...CONTEXT, versandt: [] });
    expect(
      r.vorschlaege[0]?.art === 'antwort' && [
        r.vorschlaege[0].punktId,
        r.vorschlaege[0].zwischenstand,
      ],
    ).toEqual(['p4', 'z2']);
  });
});

describe('adopted proposals → input of stapel / plaene', () => {
  it('only übernommen ones; an answer with a conflict goes back to the planner', async () => {
    const e = await readIn(newMailbox(), [A], WHEN);
    const context = {
      ...CONTEXT,
      offenePunkte: CONTEXT.offenePunkte.map((p) =>
        p.nr === 2 ? { ...p, answer: 'Parkett Eiche' } : p,
      ),
    };
    let p = evaluate(e.postfach, e.neu[0] as Mail, WHEN, context).postfach;
    const v = allProposals(p);
    expect(asAnswerRows(v).zeilen).toEqual([]);
    for (const x of v) p = decide(p, x.id, 'uebernommen', WHEN);
    const all = allProposals(p);
    const answers = asAnswerRows(all);
    expect(answers.zeilen).toEqual([]);
    expect(answers.zurueck[0]?.grund).toContain('Parkett Eiche');
    expect(asItemInputs(all)).toEqual([
      {
        kind: 'frage',
        topic: 'Wie hoch ist die Brüstung?',
        track: null,
        by: 'Anna Beispiel (E-Mail 20.10.2026)',
        source: expect.stringMatching(/^post:mid:a1@example\.org@\d+$/),
      },
    ]);
    expect(asNoteInputs(all).map((n) => [n.spur, n.eingabe.origin])).toEqual([
      ['trockenbau/mengen', 'planer'],
    ]);
  });

  it('an answer row carries the source; Grundlagen changes keep Ergänzung apart from data', async () => {
    const e = await readIn(newMailbox(), [A], WHEN);
    let p = evaluate(e.postfach, e.neu[0] as Mail, WHEN, CONTEXT).postfach;
    p = decide(p, allProposals(p)[0]?.id ?? '', 'uebernommen', WHEN);
    expect(asAnswerRows(allProposals(p)).zeilen).toEqual([
      {
        row: 1,
        id: 'p2',
        answer: 'Industrieparkett. (aus E-Mail von Anna Beispiel am 20.10.2026)',
      },
    ]);
    expect(asFoundationsChanges(allProposals(p))).toEqual([]);
  });
});

describe('Ablage', () => {
  it('folder name: date as the sender wrote it, sender, subject without AW:, ASCII, one segment ≤ 60', () => {
    const m = {
      betreff: 'AW: Änderung Fußbodenaufbau / Saal 0.02 und Foyer im Erdgeschoss mit Nebenräumen',
      von: { name: 'Jörg Weiß-Übermann', adresse: 'j@example.org' },
      datum: '2026-10-20T23:30:00-05:00',
    } as Mail;
    const folder = correspondenceFolder(m, WHEN.now);
    expect(folder).toMatch(
      /^83_Korrespondenz\/2026-10-20_Joerg_Weiss-Uebe_Aenderung_Fussbodenaufbau_-_Saal$/,
    );
    expect(folder.split('/')[1]?.length).toBeLessThanOrEqual(60);
  });

  it('an adopted plan becomes a Grundlage entry with Fassung and checksum', async () => {
    const e = await filingForFoundation(
      {
        art: 'plan',
        unterart: 'Plaene',
        name: 'Grundriss 2OG',
        plannummer: 'KH-A-202',
        index: 'd',
        quelle: 'aus E-Mail von Pia Hansen am 19.10.2026',
        dateiname: 'x.pdf',
        endung: 'pdf',
      },
      new Uint8Array([1, 2, 3]),
      WHEN.now,
    );
    expect(e).toMatchObject({
      art: 'grundlage',
      unterart: 'Plaene',
      name: 'KH-A-202 Grundriss 2OG',
      fassung: 'Index d',
      endung: 'pdf',
    });
    expect(e.pruefsumme).toBe('039058c6f2c0cb492c533b0a4d14ef77cc0f78abccced5287d84a1a2011cfb81');
  });
});
