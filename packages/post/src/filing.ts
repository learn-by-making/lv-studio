import {
  type FilingEntry,
  filingPath,
  correspondenceFolderName,
  FOLDER,
  pathPart,
} from '@lv-studio/ablage';
import { sha256 } from '@lv-studio/archive';
import { germanDate, extensionOfName, stemOfName } from './text.js';
import type { FoundationProposal, Mail } from './types.js';

/**
 * Mails and attachments as entries for the office-server Ablage (0016).
 *
 * Since decision 0040 `packages/ablage` has the Ablageart `korrespondenz`
 * (`83_Korrespondenz`) and is the one place that builds the path: this file
 * only says which mail folder (`unterart`) and file name an entry gets. A
 * Grundlage attachment, once its proposal is adopted, is filed a second time
 * under 01_Grundlagen through the ordinary Ablage path — 0016 §4: the same
 * content in a different place is two records.
 */

export type { FilingEntry as Ablageeintrag };
export { pathPart as pfadteil };

export const CORRESPONDENCE_FOLDER = FOLDER.korrespondenz.ordner;

export interface CorrespondenceEntry extends FilingEntry {
  art: 'korrespondenz';
  /** The mail's own folder under 83_Korrespondenz. */
  unterart: string;
  /** Relative to the project folder, forward slashes — computed by `ablagePfad`. */
  pfad: string;
}

/** The day as the sender wrote it (the offset of the Date header, not the reader's time zone). */
function day(iso: string | null): string | null {
  const m = iso ? /^(\d{4}-\d{2}-\d{2})/.exec(iso) : null;
  return m?.[1] ?? null;
}

/** Subject without „AW:", „WG:", „Re:" prefixes. */
export function subjectWithoutPrefix(subject: string): string {
  return subject
    .replace(/^\s*((aw|wg|re|fw|fwd|antw|weitergeleitet)\s*(\[\d+\])?\s*:\s*)+/i, '')
    .trim();
}

/** `83_Korrespondenz/2026-10-15_Henrike-Sandvoss_Offene-Punkte` */
export function correspondenceFolder(mail: Mail, input: string): string {
  return `${CORRESPONDENCE_FOLDER}/${mailFolder(mail, input)}`;
}

/** The mail's folder segment (no `83_Korrespondenz/` in front). */
function mailFolder(mail: Mail, input: string): string {
  const date = day(mail.datum) ?? day(input) ?? 'ohne-Datum';
  return correspondenceFolderName(
    date,
    mail.von?.name ?? mail.von?.adresse.split('@')[0] ?? 'unbekannt',
    subjectWithoutPrefix(mail.betreff),
  );
}

/**
 * The mail itself (as it came: .eml or .msg — a .msg is not converted, a
 * conversion would be a different document) and every attachment that is
 * not an embedded image, each with its SHA-256.
 */
export async function filingForMail(mail: Mail, input: string): Promise<CorrespondenceEntry[]> {
  const folder = mailFolder(mail, input);
  const source = `E-Mail von ${mail.von?.name ?? mail.von?.adresse ?? 'unbekannt'}${germanDate(mail.datum) ? ` am ${germanDate(mail.datum)}` : ''}`;
  const state = day(mail.datum) ?? undefined;
  const base = {
    art: 'korrespondenz' as const,
    unterart: folder,
    eingang: mail.datum ?? input,
    quelle: source,
    ...(state ? { stand: state } : {}),
  };
  const withPart = (e: Omit<CorrespondenceEntry, 'pfad'>, file: string): CorrespondenceEntry => ({
    ...e,
    pfad: filingPath({ ...e, name: file }),
  });
  const out: CorrespondenceEntry[] = [
    withPart(
      {
        ...base,
        name: subjectWithoutPrefix(mail.betreff) || 'E-Mail',
        endung: mail.format,
        pruefsumme: await sha256(mail.roh),
        bytes: mail.roh,
      },
      'Nachricht',
    ),
  ];
  const assigned = new Set([`nachricht.${mail.format}`]);
  for (const a of mail.anhaenge) {
    if (a.inline) continue;
    const extension = extensionOfName(a.dateiname) || 'dat';
    const stemName = pathPart(stemOfName(a.dateiname), 60 - extension.length - 4);
    let file = `${stemName}.${extension}`;
    for (let n = 2; assigned.has(file.toLowerCase()); n++) file = `${stemName}_${n}.${extension}`;
    assigned.add(file.toLowerCase());
    out.push(
      withPart(
        {
          ...base,
          name: stemOfName(a.dateiname),
          endung: extension,
          pruefsumme: await sha256(a.bytes),
          bytes: a.bytes,
        },
        file.slice(0, -(extension.length + 1)),
      ),
    );
  }
  return out;
}

/** An adopted Grundlage attachment as an ordinary Ablage entry (01_Grundlagen/<Unterart>/). */
export async function filingForFoundation(
  g: FoundationProposal,
  bytes: Uint8Array,
  input: string,
): Promise<FilingEntry> {
  const e: FilingEntry = {
    art: 'grundlage',
    unterart: g.unterart,
    name: g.plannummer ? `${g.plannummer} ${g.name}` : g.name,
    endung: g.endung,
    eingang: input,
    quelle: g.quelle,
    pruefsumme: await sha256(bytes),
    bytes,
  };
  if (g.index) e.fassung = `Index ${g.index}`;
  if (g.stand) e.stand = g.stand;
  return e;
}
