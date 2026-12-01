import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  filingForMail,
  allProposals,
  evaluate,
  readIn,
  decide,
  type Mail,
  newMailbox,
  type Mailbox,
  mailReport,
  type MailProposal,
} from './index.js';
import { CONTEXT } from './test-helpers.js';

const MAIL_FOLDERS = join(
  import.meta.dirname,
  '..',
  '..',
  '..',
  'beispiele',
  'kulturspeicher-kranhafen',
  'post',
);
const WHEN = { now: '2026-10-22T08:00:00+02:00', who: 'L. Albers' };

function files() {
  return readdirSync(MAIL_FOLDERS)
    .filter((n) => n.endsWith('.eml') || n.endsWith('.md'))
    .sort()
    .map((name) => ({ name, bytes: new Uint8Array(readFileSync(join(MAIL_FOLDERS, name))) }));
}

async function evaluateAll(): Promise<{ postfach: Mailbox; mails: Mail[] }> {
  const e = await readIn(newMailbox(), files(), WHEN);
  let p = e.postfach;
  for (const m of e.neu) p = evaluate(p, m, WHEN, CONTEXT).postfach;
  return { postfach: p, mails: e.neu };
}

const fromMail = (p: Mailbox, file: string): MailProposal[] =>
  p.mails.find((m) => m.dateien[0]?.name === file)?.vorschlaege ?? [];

describe('demo mails Kulturspeicher Kranhafen', () => {
  it('reads 10 files: 9 mails, 1 duplicate, the LIESMICH is no mail', async () => {
    const e = await readIn(newMailbox(), files(), WHEN);
    expect(e.neu).toHaveLength(9);
    expect(e.doppelt).toEqual([
      {
        datei: '08_Duplikat_von_01.eml',
        schluessel: 'mid:a1f3c9e0-5d2b-4b8e-9c11-kranhafen01@kranhafen-stadt.example.org',
        grund: 'gleiche Message-ID wie 01_AW_Zwischenstand-2_Bauherrin.eml',
      },
    ]);
    expect(e.fehler).toEqual([]);
    expect(e.andere).toEqual(['LIESMICH.md']);
    // polling again adds nothing and counts the duplicate no second time
    const second = await readIn(e.postfach, files(), WHEN);
    expect(second.neu).toHaveLength(0);
    expect(second.doppelt).toHaveLength(0);
    expect(second.bekannt).toHaveLength(10);
    expect(second.postfach.doppeltGezaehlt).toBe(1);
  });

  it('01: answers points 2 and 5 of Zwischenstand 2 (thread), one new question, quote not evaluated', async () => {
    const { postfach: mailbox } = await evaluateAll();
    const v = fromMail(mailbox, '01_AW_Zwischenstand-2_Bauherrin.eml');
    const answers = v.filter((x) => x.art === 'antwort');
    expect(
      answers.map((a) => (a.art === 'antwort' ? [a.punktId, a.weg, a.zwischenstand] : null)),
    ).toEqual([
      ['p2', 'liste', 'z2'],
      ['p5', 'liste', 'z2'],
    ]);
    const a2 = answers[0];
    expect(a2?.art === 'antwort' && a2.antwort).toBe(
      'Im Saal 0.02 bitte Industrieparkett Eiche, geölt. Die Nutzung als Veranstaltungssaal ist entschieden.',
    );
    expect(a2?.regel.id).toBe('punkt-liste');
    const questions = v.filter((x) => x.art === 'neuer-punkt');
    expect(questions).toHaveLength(1);
    expect(questions[0]?.art === 'neuer-punkt' && questions[0].punkt.topic).toBe(
      'Wer stimmt die Farbgebung im Foyer mit der Denkmalpflege ab?',
    );
    expect(questions[0]?.art === 'neuer-punkt' && questions[0].punkt.by).toBe(
      'Henrike Sandvoss (E-Mail 15.10.2026)',
    );
    // the quoted point list (1., 3., 4. …) produced nothing
    expect(v.every((x) => !x.beleg.text.includes('Brandschutz'))).toBe(true);
  });

  it('02: „zu Punkt 3 und 4" is reported, not assigned; Punkt 9 is unknown; Outlook quote skipped', async () => {
    const { postfach: mailbox } = await evaluateAll();
    const v = fromMail(mailbox, '02_AW_Zwischenstand-2_Tragwerk_mehrdeutig.eml');
    expect(v.filter((x) => x.art === 'antwort')).toHaveLength(0);
    const nz = v.filter((x) => x.art === 'nicht-zugeordnet');
    expect(nz).toHaveLength(2);
    expect(nz[0]?.art === 'nicht-zugeordnet' && nz[0].kandidaten).toEqual(['p3', 'p4']);
    expect(nz[0]?.art === 'nicht-zugeordnet' && nz[0].grund).toContain('mehrere Punkte (3, 4)');
    expect(nz[1]?.art === 'nicht-zugeordnet' && nz[1].grund).toBe(
      'Kein offener Punkt zu Punkt 9 (nicht in Zwischenstand 2).',
    );
    expect(v).toHaveLength(2);
  });

  it('03: two questions (one tied to Bodenbelag) and a note for Bodenbelag', async () => {
    const { postfach: mailbox } = await evaluateAll();
    const v = fromMail(mailbox, '03_Rueckfrage_Bodenbelag.eml');
    const questions = v.filter((x) => x.art === 'neuer-punkt');
    expect(
      questions.map((f) => (f.art === 'neuer-punkt' ? [f.punkt.track, f.regel.id] : null)),
    ).toEqual([
      ['bodenbelag/mengen', 'frage'],
      [null, 'frage'],
    ]);
    const notes = v.filter((x) => x.art === 'notiz');
    expect(notes).toHaveLength(1);
    expect(notes[0]?.art === 'notiz' && notes[0].notiz.text).toBe(
      'Für den Bodenbelag im Foyer sollte nach unserer Erfahrung mindestens R10 vorgesehen werden. — aus E-Mail von Petersen, Ilse am 16.10.2026',
    );
    expect(notes[0]?.art === 'notiz' && notes[0].notiz.origin).toBe('planer');
    expect(
      v.filter((x) => x.art === 'unsortiert').map((x) => (x.art === 'unsortiert' ? x.text : '')),
    ).toEqual(['Für Lesungen brauchen wir einen ruhigen Belag.']);
  });

  it('04: new index d of KH-A-202 → „alter Stand überholt"; the Brüstung sentence is an Ergänzung', async () => {
    const { postfach: mailbox } = await evaluateAll();
    const v = fromMail(mailbox, '04_Neuer_Index_KH-A-202.eml');
    const f = v.find((x) => x.art === 'grundlage-fassung');
    expect(
      f?.art === 'grundlage-fassung' && [
        f.grundlageId,
        f.vergleich,
        f.grundlage.plannummer,
        f.grundlage.index,
      ],
    ).toEqual(['g-a202', 'neuer-index', 'KH-A-202', 'd']);
    expect(f?.art === 'grundlage-fassung' && f.meldung).toBe(
      'Neuer Index d zu KH-A-202 (Grundriss 2. OG): alter Stand Index c überholt — Workflows, die ihn verwenden, nachziehen.',
    );
    expect(f?.art === 'grundlage-fassung' && f.textBelege?.map((b) => b.text)).toEqual([
      'anbei der Grundriss 2. OG im Index d, er ersetzt Index c.',
    ]);
    const e = v.find((x) => x.art === 'grundlage-ergaenzung');
    expect(e?.art === 'grundlage-ergaenzung' && e.grundlageId).toBe('g-a202');
    expect(e?.art === 'grundlage-ergaenzung' && e.ergaenzung.text).toContain(
      'Brüstungshöhen im 2. OG geändert',
    );
    expect(e?.art === 'grundlage-ergaenzung' && e.ergaenzung.quelle).toContain(
      '„2og" aus „Grundriss 2. OG"',
    );
    expect(v).toHaveLength(2);
  });

  it('05: the room book XLSX (RFC 2231 name) is a newer Stand of the Raumbuch', async () => {
    const { postfach: mailbox, mails } = await evaluateAll();
    const mail = mails.find((m) => m.dateiname.startsWith('05'));
    expect(mail?.anhaenge[0]?.dateiname).toBe('Raumbuch_Kranhafen_Stand-2026-10-14_geprüft.xlsx');
    const v = fromMail(mailbox, '05_Raumbuch_Stand-14-10.eml');
    const f = v.find((x) => x.art === 'grundlage-fassung');
    expect(
      f?.art === 'grundlage-fassung' && [
        f.grundlageId,
        f.vergleich,
        f.grundlage.stand,
        f.grundlage.unterart,
      ],
    ).toEqual(['g-raumbuch', 'neuerer-stand', '2026-10-14', 'Raumlisten']);
    expect(f?.art === 'grundlage-fassung' && f.meldung).toBe(
      'Neuer Stand 14.10.2026 zu Raumbuch Kranhafen: alter Stand 05.10.2026 überholt — Workflows, die ihn verwenden, nachziehen.',
    );
  });

  it('06: HTML-only mail; statements become Ergänzungen of Raumbuch and Kostenberechnung', async () => {
    const { postfach: mailbox, mails } = await evaluateAll();
    expect(mails.find((m) => m.dateiname.startsWith('06'))?.textHerkunft).toBe('text/html');
    const v = fromMail(mailbox, '06_Info_Raumbuch_gilt.eml');
    expect(v.map((x) => (x.art === 'grundlage-ergaenzung' ? x.grundlageId : x.art))).toEqual([
      'g-raumbuch',
      'g-kosten',
    ]);
  });

  it('07: the newsletter stays unsortiert as a whole', async () => {
    const { postfach: mailbox } = await evaluateAll();
    const v = fromMail(mailbox, '07_Newsletter_Baustoffhandel.eml');
    expect(v).toHaveLength(1);
    expect(v[0]?.art === 'unsortiert' && v[0].grund).toBe(
      'Rundschreiben (List-Unsubscribe), nicht ausgewertet.',
    );
  });

  it('09: answer by „Pkt. 7", answer by OZ 03.0010, notes for TGA and Trockenbau, a question; inline logo ignored', async () => {
    const { postfach: mailbox } = await evaluateAll();
    const v = fromMail(mailbox, '09_TGA_Heizung_und_Magazin.eml');
    expect(v.map((x) => x.art)).toEqual(['antwort', 'antwort', 'notiz', 'notiz', 'neuer-punkt']);
    expect(v.slice(0, 2).map((x) => (x.art === 'antwort' ? [x.punktId, x.weg] : null))).toEqual([
      ['p7', 'nr'],
      ['p6', 'oz'],
    ]);
    expect(
      v.filter((x) => x.art === 'notiz').map((x) => (x.art === 'notiz' ? x.gewerk : '')),
    ).toEqual(['Trockenbau', 'TGA']);
  });

  it('10: forward — the forwarded statement is evaluated, the Bauzeitenplan attachment is a newer Stand', async () => {
    const { postfach: mailbox } = await evaluateAll();
    const v = fromMail(mailbox, '10_WG_Bauzeitenplan.eml');
    const f = v.find((x) => x.art === 'grundlage-fassung');
    expect(f?.art === 'grundlage-fassung' && [f.grundlageId, f.vergleich]).toEqual([
      'g-bzp',
      'neuerer-stand',
    ]);
    const e = v.find((x) => x.art === 'grundlage-ergaenzung');
    expect(e?.art === 'grundlage-ergaenzung' && e.grundlageId).toBe('g-bzp');
    expect(e?.quelle).toBe('aus E-Mail von Lena Albers am 21.10.2026, weitergeleiteter Teil');
    expect(
      v.filter((x) => x.art === 'unsortiert').map((x) => (x.art === 'unsortiert' ? x.text : '')),
    ).toEqual(['zur Info, siehe unten.']);
  });

  it('every proposal carries its rule and evidence; all start as vorgeschlagen', async () => {
    const { postfach: mailbox } = await evaluateAll();
    const all = allProposals(mailbox);
    expect(all.length).toBeGreaterThan(20);
    for (const v of all) {
      expect(v.status).toBe('vorgeschlagen');
      expect(v.regel.id).not.toBe('');
      expect(v.beleg.text.trim()).not.toBe('');
    }
    expect(mailbox.mails.every((m) => m.status === 'ausgewertet')).toBe(true);
  });

  it('evidence offsets point into the mail text', async () => {
    const { postfach: mailbox, mails } = await evaluateAll();
    for (const m of mails) {
      const entry = mailbox.mails.find((x) => x.messageId === m.messageId);
      for (const v of entry?.vorschlaege ?? []) {
        if (v.beleg.teil === 'text')
          expect(m.text.slice(v.beleg.von, v.beleg.bis)).toBe(v.beleg.text);
      }
    }
  });

  it('Ablage: each mail as Nachricht.eml plus its attachments under 83_Korrespondenz', async () => {
    const { mails } = await evaluateAll();
    const m04 = mails.find((m) => m.dateiname.startsWith('04')) as Mail;
    const e = await filingForMail(m04, WHEN.now);
    expect(e.map((x) => x.pfad)).toEqual([
      '83_Korrespondenz/2026-10-19_Pia_Hansen_KH-A-202_Grundriss_2._OG_Index_d/Nachricht.eml',
      '83_Korrespondenz/2026-10-19_Pia_Hansen_KH-A-202_Grundriss_2._OG_Index_d/KH-A-202_Grundriss-2OG_Index-d.pdf',
    ]);
    expect(e.every((x) => /^[0-9a-f]{64}$/.test(x.pruefsumme ?? '') && x.pfad.length <= 150)).toBe(
      true,
    );
    const m09 = mails.find((m) => m.dateiname.startsWith('09')) as Mail;
    expect((await filingForMail(m09, WHEN.now)).map((x) => x.pfad.split('/').pop())).toEqual([
      'Nachricht.eml',
    ]);
  });

  it('report, pseudonymised: no sender name or address left', async () => {
    let { postfach: mailbox } = await evaluateAll();
    const first = allProposals(mailbox)[0] as MailProposal;
    mailbox = decide(mailbox, first.id, 'uebernommen', WHEN);
    const clear = mailReport(mailbox);
    expect(clear).toContain('Henrike Sandvoss');
    expect(clear).toContain('[übernommen]');
    const pseudo = mailReport(mailbox, { pseudonym: true });
    for (const name of [
      'Sandvoss',
      'Henrike',
      'Okonkwo',
      'Petersen',
      'Lindqvist',
      'Brenner',
      'Pia Hansen',
      'example.org',
    ]) {
      expect(pseudo).not.toContain(name);
    }
    expect(pseudo).toContain('Absender 1');
  });
});
