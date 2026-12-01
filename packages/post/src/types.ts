import type { Message } from '@lv-studio/wandler';

export type { Message as Meldung };

/**
 * E-mails from a folder (decision 0036).
 *
 * This package reads .eml and .msg files, keeps a mailbox of what it read, and
 * sorts what a mail says into **proposals**: answers to open points, new
 * questions, notes for a Gewerk, new Grundlagen or new Fassungen of known
 * ones, additions to known Grundlagen. Nothing here changes the project. The
 * planner confirms a proposal; the app then applies it through the functions
 * that own the data (`@lv-studio/stapel`, `@lv-studio/plaene`, `@lv-studio/ablage`).
 */

/* ------------------------------------------------------------------ *
 * Structural copies (no dependency on stapel / ablage / plaene)
 * ------------------------------------------------------------------ */

/** Structural copy of `OpenItem` in `packages/stapel/src/types.ts`. */
export interface MailOpenItem {
  id: string;
  kind: 'frage' | 'notiz' | 'konflikt' | 'hinweis' | 'kommentar';
  topic: string;
  track: string | null;
  oz?: string;
  by: string;
  at: string;
  answer?: string;
  done: boolean;
  nr?: number;
  source?: string;
}

/** Structural copy of `Snapshot` in `packages/stapel/src/types.ts`. */
export interface MailSnapshot {
  id: string;
  name: string;
  at: string;
  items: readonly MailOpenItem[];
}

/** Structural copy of `NoteInput` in `packages/stapel/src/items.ts`. */
export interface MailNoteInput {
  text: string;
  kind?: 'notiz' | 'frage';
  oz?: string;
  by?: string;
  origin?: 'eigene' | 'modul' | 'planer';
}

/** Structural copy of `ItemInput` in `packages/stapel/src/items.ts`. */
export interface MailItemInput {
  kind: 'frage' | 'notiz' | 'konflikt' | 'hinweis' | 'kommentar';
  topic: string;
  track?: string | null;
  oz?: string;
  by?: string;
  source?: string;
}

/** Structural copy of `AnswerRow` in `packages/stapel/src/items.ts`. */
export interface MailAnswerRow {
  row: number;
  id?: string;
  nr?: number;
  oz?: string;
  answer?: string;
  done?: boolean;
}

/**
 * An entry of the Grundlagenregister as this package needs to see it. The
 * register itself lives in `packages/plaene` (built in parallel); the app
 * maps its entries onto this shape. `art` is a free string so that the
 * register's own kinds pass through; the kinds this package proposes are
 * `GrundlagenArt`.
 */
export interface FoundationStock {
  id: string;
  art: string;
  name: string;
  plannummer?: string;
  index?: string;
  /** ISO date of the content. */
  stand?: string;
  quelle: string;
}

export type FoundationsKind =
  | 'plan'
  | 'modell'
  | 'raumliste'
  | 'kostenberechnung'
  | 'bauzeitenplan'
  | 'gaeb'
  | 'sonstiges';

/* ------------------------------------------------------------------ *
 * A read mail
 * ------------------------------------------------------------------ */

export interface Address {
  name: string | null;
  adresse: string;
}

export interface Attachment {
  dateiname: string;
  /** MIME type in lower case, `application/octet-stream` when unknown. */
  mime: string;
  bytes: Uint8Array;
  /** Part of the body (an embedded logo), not attached by the sender. */
  inline: boolean;
  contentId?: string;
}

export type TextProvenance = 'text/plain' | 'text/html' | 'rtf' | 'keiner';

export interface Mail {
  format: 'eml' | 'msg';
  dateiname: string;
  /** Message-ID without angle brackets; `null` when the mail has none. */
  messageId: string | null;
  inReplyTo: string | null;
  references: string[];
  betreff: string;
  von: Address | null;
  an: Address[];
  cc: Address[];
  /** ISO 8601 with the sender's offset („2026-10-14T10:12:00+02:00"), `null` when unreadable. */
  datum: string | null;
  /** The date header as written, kept when it could not be read. */
  datumRoh: string | null;
  /** The whole body as text, line ends `\n`. */
  text: string;
  textHerkunft: TextProvenance;
  anhaenge: Attachment[];
  /** List-Unsubscribe, List-Id or Precedence: bulk/list — a newsletter. */
  rundschreiben: string | null;
  /** The file as read, for the Ablage. */
  roh: Uint8Array;
  bericht: Message[];
}

export type MailReadResult<T> =
  | { ok: true; ergebnis: T; bericht: Message[] }
  | { ok: false; fehler: string; bericht: Message[] };

/* ------------------------------------------------------------------ *
 * Proposals
 * ------------------------------------------------------------------ */

export type MailStatus = 'neu' | 'ausgewertet' | 'ignoriert';
export type ProposalStatus = 'vorgeschlagen' | 'uebernommen' | 'verworfen';

/** The text a proposal was read from. Offsets are into `Mail.text` (or the subject / file name). */
export interface MailEvidence {
  teil: 'text' | 'betreff' | 'anhang';
  von: number;
  bis: number;
  text: string;
  /** For `teil: 'anhang'`: the file name. */
  anhang?: string;
}

/** The rule that fired. `id` is the key in the rule set, `text` says it in German. */
export interface RuleHit {
  id: string;
  text: string;
}

export interface FoundationProposal {
  art: FoundationsKind;
  /** Sub-folder of `01_Grundlagen` (`GRUNDLAGEN_ARTEN` in packages/ablage). */
  unterart: string;
  name: string;
  plannummer?: string;
  index?: string;
  stand?: string;
  quelle: string;
  dateiname: string;
  endung: string;
}

export type VersionComparison =
  | 'neuer-index'
  | 'gleicher-index'
  | 'aelterer-index'
  | 'neuerer-stand'
  | 'gleicher-stand'
  | 'aelterer-stand'
  | 'unbekannt';

interface ProposalBase {
  /** `<mail key>#<n>`, stable for the same mail and rule set. */
  id: string;
  /** `PostfachMail.schluessel`. */
  mail: string;
  status: ProposalStatus;
  regel: RuleHit;
  beleg: MailEvidence;
  /** Sender as „Name <adresse>". */
  absender: string;
  /** Date of the mail, ISO, `null` when unreadable. */
  am: string | null;
  /** „aus E-Mail von Name am 14.10.2026". */
  quelle: string;
  /** Set when decided; never removed. */
  entschieden?: { am: string; wer: string };
}

export type MailProposal = ProposalBase &
  (
    | {
        art: 'antwort';
        punktId: string;
        punktNr?: number;
        antwort: string;
        /** How the point was found. */
        weg: 'nr' | 'liste' | 'oz' | 'inline';
        zwischenstand?: string;
        /** The point already has a different answer: reported, not applied by `alsAntwortZeilen`. */
        konflikt?: string;
      }
    | { art: 'neuer-punkt'; punkt: MailItemInput & { kind: 'frage'; by: string; source: string } }
    | {
        art: 'notiz';
        gewerk: string;
        /** Target Spur from the context; `null` = the planner chooses. */
        spur: string | null;
        notiz: MailNoteInput & { text: string; by: string };
      }
    | { art: 'grundlage-neu'; grundlage: FoundationProposal }
    | {
        art: 'grundlage-fassung';
        grundlageId: string;
        grundlage: FoundationProposal;
        vergleich: VersionComparison;
        /** „neuer Index d, alter Stand c überholt" — the app turns it into nachziehen. */
        meldung: string;
        /** Sentences of the mail that say the same (e.g. „Index d ersetzt c"). */
        textBelege?: MailEvidence[];
      }
    | {
        art: 'grundlage-ergaenzung';
        grundlageId: string;
        /** Added to the entry, never written over its data. */
        ergaenzung: { text: string; quelle: string; am: string | null };
      }
    | {
        art: 'nicht-zugeordnet';
        bezug: 'punkt' | 'grundlage' | 'zwischenstand';
        grund: string;
        /** Ids of the points or Grundlagen it could belong to. */
        kandidaten: string[];
        text: string;
      }
    | { art: 'unsortiert'; text: string; grund: string }
  );

export type ProposalKind = MailProposal['art'];

/** When something happened and who did it; nothing in this package reads a clock. */
export interface MailWhen {
  now: string;
  who?: string;
}

export interface MailLogEntry {
  am: string;
  wer: string;
  was: string;
}
