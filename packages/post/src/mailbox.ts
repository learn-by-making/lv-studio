import { sha256, sha256Text } from '@lv-studio/archive';
import { type EvaluationContext, EMPTY_CONTEXT, valuesFrom } from './evaluate.js';
import { isMailFile, readMail } from './mail.js';
import { addressText } from './mime/header.js';
import { type MailRuleSet, DEFAULT_RULES } from './rules.js';
import type {
  Address,
  MailLogEntry,
  Mail,
  MailStatus,
  Meldung,
  MailProposal,
  ProposalStatus,
  MailWhen,
} from './types.js';

/**
 * The Posteingang: what was read from the mail folder, and what became of it.
 *
 * The app polls the folder and hands every file to `einlesen`; only what is
 * new is read. A mail is keyed by its Message-ID, or by a hash of its content
 * when it has none. The same mail saved twice (same Message-ID, or same
 * sender, date, subject and text) is skipped and counted once. The Postfach
 * holds no file bytes — those stay in the folder — so it can live in the
 * project file (`werkzeuge.post`, integration).
 */

export const MAILBOX_FORMAT = 'lvstudio-post/1' as const;

export interface MailboxFile {
  name: string;
  sha256: string;
}

export interface MailboxMail {
  /** `mid:<Message-ID>` or `inhalt:<hash>`. */
  schluessel: string;
  messageId: string | null;
  /** Hash of sender, date, subject and text. */
  inhalt: string;
  /** Every file that held this mail; the first is the one read. */
  dateien: MailboxFile[];
  betreff: string;
  von: Address | null;
  datum: string | null;
  inReplyTo: string | null;
  references: string[];
  anhaenge: { dateiname: string; bytes: number }[];
  status: MailStatus;
  vorschlaege: MailProposal[];
  eingelesen: string;
  bericht: Meldung[];
}

export interface Mailbox {
  format: typeof MAILBOX_FORMAT;
  mails: MailboxMail[];
  /** Files that could not be read, so a poll does not report them again. */
  unlesbar: (MailboxFile & { fehler: string })[];
  /** How many duplicates were skipped since the Postfach was created. */
  doppeltGezaehlt: number;
  /** Append-only. */
  log: MailLogEntry[];
}

export function newMailbox(): Mailbox {
  return { format: MAILBOX_FORMAT, mails: [], unlesbar: [], doppeltGezaehlt: 0, log: [] };
}

export class MailError extends Error {
  override name = 'PostFehler';
}

function withLog(p: Mailbox, when: MailWhen, what: string): Mailbox {
  return { ...p, log: [...p.log, { am: when.now, wer: when.who ?? 'planer', was: what }] };
}

export async function contentHash(mail: Mail): Promise<string> {
  const text = mail.text.replace(/\s+/g, ' ').trim();
  return sha256Text(
    [
      mail.von?.adresse.toLowerCase() ?? '',
      mail.datum ?? mail.datumRoh ?? '',
      mail.betreff,
      text,
    ].join('\n'),
  );
}

export function keyOf(messageId: string | null, content: string): string {
  return messageId ? `mid:${messageId}` : `inhalt:${content.slice(0, 16)}`;
}

export interface Ingestion {
  postfach: Mailbox;
  /** Mails read for the first time, in folder order. */
  neu: Mail[];
  /** Files already known (same name and checksum, or same checksum). */
  bekannt: string[];
  /** Files skipped as a duplicate of a mail already read. */
  doppelt: { datei: string; schluessel: string; grund: string }[];
  /** Files that could not be read, with the reason (only the first time). */
  fehler: { datei: string; fehler: string }[];
  /** Files in the folder that are not mails (.eml/.msg). */
  andere: string[];
}

/**
 * Read the folder. Pure apart from hashing; the app passes every file it sees
 * and gets back what is new. Never throws for a bad file.
 */
export async function readIn(
  mailbox: Mailbox,
  files: readonly { name: string; bytes: Uint8Array }[],
  when: MailWhen,
): Promise<Ingestion> {
  let p = mailbox;
  const isNew: Mail[] = [];
  const known: string[] = [];
  const duplicate: Ingestion['doppelt'] = [];
  const error: Ingestion['fehler'] = [];
  const other: string[] = [];
  for (const d of files) {
    if (!isMailFile(d.name)) {
      other.push(d.name);
      continue;
    }
    const check = await sha256(d.bytes);
    const alreadyThere = p.mails.find((m) => m.dateien.some((f) => f.sha256 === check)) ?? null;
    if (alreadyThere || p.unlesbar.some((u) => u.sha256 === check)) {
      known.push(d.name);
      continue;
    }
    const r = readMail(d.bytes, d.name);
    if (!r.ok) {
      error.push({ datei: d.name, fehler: r.fehler });
      p = { ...p, unlesbar: [...p.unlesbar, { name: d.name, sha256: check, fehler: r.fehler }] };
      continue;
    }
    const mail = r.ergebnis;
    const content = await contentHash(mail);
    const same = p.mails.find(
      (m) => (mail.messageId && m.messageId === mail.messageId) || m.inhalt === content,
    );
    if (same) {
      const reason =
        mail.messageId && same.messageId === mail.messageId
          ? `gleiche Message-ID wie ${same.dateien[0]?.name}`
          : `gleicher Inhalt wie ${same.dateien[0]?.name}`;
      duplicate.push({ datei: d.name, schluessel: same.schluessel, grund: reason });
      p = {
        ...p,
        doppeltGezaehlt: p.doppeltGezaehlt + 1,
        mails: p.mails.map((m) =>
          m === same ? { ...m, dateien: [...m.dateien, { name: d.name, sha256: check }] } : m,
        ),
      };
      continue;
    }
    const entry: MailboxMail = {
      schluessel: keyOf(mail.messageId, content),
      messageId: mail.messageId,
      inhalt: content,
      dateien: [{ name: d.name, sha256: check }],
      betreff: mail.betreff,
      von: mail.von,
      datum: mail.datum,
      inReplyTo: mail.inReplyTo,
      references: mail.references,
      anhaenge: mail.anhaenge.map((a) => ({ dateiname: a.dateiname, bytes: a.bytes.length })),
      status: 'neu',
      vorschlaege: [],
      eingelesen: when.now,
      bericht: mail.bericht,
    };
    p = { ...p, mails: [...p.mails, entry] };
    isNew.push(mail);
  }
  if (isNew.length + duplicate.length + error.length > 0) {
    p = withLog(
      p,
      when,
      `Postfach gelesen: ${isNew.length} neu, ${duplicate.length} doppelt übersprungen, ${error.length} nicht lesbar`,
    );
  }
  return { postfach: p, neu: isNew, bekannt: known, doppelt: duplicate, fehler: error, andere: other };
}

export function mailByKey(p: Mailbox, keyText: string): MailboxMail {
  const m = p.mails.find((x) => x.schluessel === keyText);
  if (!m) throw new MailError(`E-Mail „${keyText}" ist nicht im Postfach.`);
  return m;
}

function sameProposal(a: MailProposal, b: MailProposal): boolean {
  if (a.art !== b.art || a.beleg.teil !== b.beleg.teil || a.beleg.text !== b.beleg.text)
    return false;
  return (
    JSON.stringify({ ...a, id: '', status: '', entschieden: null, regel: null }) ===
    JSON.stringify({ ...b, id: '', status: '', entschieden: null, regel: null })
  );
}

export interface EvaluationResult {
  postfach: Mailbox;
  vorschlaege: MailProposal[];
  bericht: Meldung[];
}

/**
 * Evaluate a mail of the Postfach (the app passes the mail it read again from
 * the folder, or the one `einlesen` returned). A mail marked `ignoriert` is
 * not evaluated. Evaluating again (new rules, new points) keeps every decided
 * proposal; undecided ones are replaced, and a new proposal identical to a
 * decided one is not added twice.
 */
export function evaluate(
  mailbox: Mailbox,
  mail: Mail,
  when: MailWhen,
  context: EvaluationContext = EMPTY_CONTEXT,
  rules: MailRuleSet = DEFAULT_RULES,
): EvaluationResult {
  const entry = mailbox.mails.find(
    (m) =>
      (mail.messageId && m.messageId === mail.messageId) ||
      m.dateien.some((d) => d.name === mail.dateiname),
  );
  if (!entry) throw new MailError(`„${mail.dateiname}" ist nicht im Postfach; zuerst einlesen.`);
  if (entry.status === 'ignoriert') {
    return {
      postfach: mailbox,
      vorschlaege: entry.vorschlaege,
      bericht: [
        { art: 'info', text: 'E-Mail ist als ignoriert markiert und wird nicht ausgewertet.' },
      ],
    };
  }
  // A mail in this folder that sent a Zwischenstand (not itself a reply, its
  // subject names it) anchors the thread like a mail the app recorded as sent.
  const dispatched = [...(context.versandt ?? [])];
  for (const m of mailbox.mails) {
    if (!m.messageId || m.inReplyTo) continue;
    const snap = context.zwischenstaende.filter((z) =>
      m.betreff.toLowerCase().includes(z.name.toLowerCase()),
    );
    if (snap.length === 1 && snap[0])
      dispatched.push({ messageId: m.messageId, zwischenstand: snap[0].id });
  }
  const a = valuesFrom(mail, entry.schluessel, { ...context, versandt: dispatched }, rules);
  const decided = entry.vorschlaege.filter((v) => v.status !== 'vorgeschlagen');
  // New ids continue after the decided ones, so an id never names two proposals.
  let n = decided.reduce((max, v) => Math.max(max, Number(v.id.split('#').pop()) || 0), 0);
  const isNew = a.vorschlaege
    .filter((v) => !decided.some((e) => sameProposal(e, v)))
    .map((v) => (decided.length === 0 ? v : { ...v, id: `${entry.schluessel}#${++n}` }));
  const proposals = [...decided, ...isNew];
  let p: Mailbox = {
    ...mailbox,
    mails: mailbox.mails.map((m) =>
      m === entry ? { ...m, status: 'ausgewertet', vorschlaege: proposals } : m,
    ),
  };
  const countUp = (kindValue: MailProposal['art']) => isNew.filter((v) => v.art === kindValue).length;
  p = withLog(
    p,
    when,
    `E-Mail ausgewertet: „${mail.betreff}" von ${addressText(mail.von)} — ${countUp('antwort')} Antworten, ${countUp('neuer-punkt')} Fragen, ${countUp('notiz')} Hinweise, ${countUp('grundlage-neu') + countUp('grundlage-fassung') + countUp('grundlage-ergaenzung')} Grundlagen, ${countUp('nicht-zugeordnet')} nicht zugeordnet, ${countUp('unsortiert')} unsortiert`,
  );
  return { postfach: p, vorschlaege: proposals, bericht: a.bericht };
}

/** Mark a mail `ignoriert` (or back to `neu`). Its proposals stay as they are. */
export function setMailStatus(
  mailbox: Mailbox,
  keyText: string,
  status: MailStatus,
  when: MailWhen,
): Mailbox {
  const m = mailByKey(mailbox, keyText);
  if (m.status === status) return mailbox;
  return withLog(
    { ...mailbox, mails: mailbox.mails.map((x) => (x === m ? { ...x, status } : x)) },
    when,
    `E-Mail „${m.betreff}": ${m.status} → ${status}`,
  );
}

/**
 * Decide a proposal. Only an open one can be decided: an adopted proposal has
 * been applied by the app, and undoing that is the app's own action in the
 * data it changed, not a status flip here.
 */
export function decide(
  mailbox: Mailbox,
  proposalId: string,
  status: Exclude<ProposalStatus, 'vorgeschlagen'>,
  when: MailWhen,
): Mailbox {
  const mail = mailbox.mails.find((m) => m.vorschlaege.some((v) => v.id === proposalId));
  const v = mail?.vorschlaege.find((x) => x.id === proposalId);
  if (!mail || !v) throw new MailError(`Vorschlag „${proposalId}" ist nicht im Postfach.`);
  if (v.status !== 'vorgeschlagen')
    throw new MailError(`Vorschlag „${proposalId}" ist schon ${v.status}.`);
  const isNew: MailProposal = {
    ...v,
    status,
    entschieden: { am: when.now, wer: when.who ?? 'planer' },
  };
  return withLog(
    {
      ...mailbox,
      mails: mailbox.mails.map((m) =>
        m === mail
          ? { ...m, vorschlaege: m.vorschlaege.map((x) => (x.id === proposalId ? isNew : x)) }
          : m,
      ),
    },
    when,
    `Vorschlag ${proposalId} (${v.art}) ${status === 'uebernommen' ? 'übernommen' : 'verworfen'}`,
  );
}

/** All proposals of the Postfach, optionally only one status. */
export function allProposals(mailbox: Mailbox, status?: ProposalStatus): MailProposal[] {
  return mailbox.mails.flatMap((m) => m.vorschlaege).filter((v) => !status || v.status === status);
}

export type MailboxResult = { ok: true; postfach: Mailbox } | { ok: false; fehler: string };

/** Read a stored Postfach back. Refuses anything that is not `lvstudio-post/1`. */
export function readMailbox(json: string): MailboxResult {
  let d: unknown;
  try {
    d = JSON.parse(json);
  } catch {
    return { ok: false, fehler: 'Postfach ist kein gültiges JSON.' };
  }
  const p = d as Partial<Mailbox> | null;
  if (!p || p.format !== MAILBOX_FORMAT)
    return {
      ok: false,
      fehler: `Unbekanntes Format „${String(p?.format)}", erwartet ${MAILBOX_FORMAT}.`,
    };
  if (!Array.isArray(p.mails) || !Array.isArray(p.log))
    return { ok: false, fehler: 'Postfach unvollständig (mails, log).' };
  for (const [i, m] of p.mails.entries()) {
    if (
      typeof m?.schluessel !== 'string' ||
      !Array.isArray(m.vorschlaege) ||
      !Array.isArray(m.dateien)
    ) {
      return { ok: false, fehler: `E-Mail ${i + 1} ohne Schlüssel, Dateien oder Vorschläge.` };
    }
  }
  return {
    ok: true,
    postfach: {
      format: MAILBOX_FORMAT,
      mails: p.mails,
      unlesbar: Array.isArray(p.unlesbar) ? p.unlesbar : [],
      doppeltGezaehlt: typeof p.doppeltGezaehlt === 'number' ? p.doppeltGezaehlt : 0,
      log: p.log,
    },
  };
}
