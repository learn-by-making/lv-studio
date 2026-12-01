import {
  type InputRecord,
  type OutputOrigin,
  type OutputPurpose,
  type OutputRecord,
  type Position,
  type PositionFingerprint,
  type Project,
  quantityOf,
  round2,
  shortTextOf,
} from '@lv-studio/lv-model';
import { byteLengthOf, sha256, sha256Text } from './checksum.js';

/**
 * The provenance record: which file came from which project state.
 *
 * It lives in the project, so it travels with it and works without a folder.
 * The folder gets a written projection of it (`herkunft.json`) so a human —
 * or another tool — can read it without this app.
 */

export const LINEAGE_VERSION = 'gbn-herkunft/1' as const;

/** Enough of the LV to answer "what changed since", and no more. */
export function fingerprint(positions: readonly Position[]): PositionFingerprint[] {
  return positions
    .filter((position) => !position.flags.isRemoved)
    .map((position) => ({
      oz: position.oz,
      quantity: round2(quantityOf(position)),
      unit: position.unit,
      shortText: shortTextOf(position),
    }));
}

export function originOf(project: Project, unconfirmedRules: number): OutputOrigin {
  return {
    sourceFile: project.sourceFile ?? '',
    sourceRevision: project.sourceRevision,
    unconfirmedRules,
    manualValues: project.positions.reduce((n, p) => n + Object.keys(p.overrides).length, 0),
    openConflicts: project.positions.reduce((n, p) => n + Object.keys(p.conflicts).length, 0),
    positions: fingerprint(project.positions),
  };
}

export interface RecordOutputArgs {
  id: string;
  fileName: string;
  kind: string;
  purpose: OutputPurpose;
  /** What was written, as text. Mutually exclusive with `bytes`. */
  content?: string;
  /** What was written, as bytes — for a PDF and anything else not text. */
  bytes?: Uint8Array;
  createdAt: string;
  /**
   * The folder inside the project folder the file really landed in (`<Gewerk>/1_Ausschreibung/LV/…`),
   * or null when it went to downloads.
   */
  folder: string | null;
  recipient?: string;
  tool?: string;
}

/** Build the record for a file that was just written. */
export async function recordOutput(
  project: Project,
  unconfirmedRules: number,
  args: RecordOutputArgs,
): Promise<OutputRecord> {
  return {
    id: args.id,
    fileName: args.fileName,
    folder: args.folder,
    purpose: args.purpose,
    kind: args.kind,
    createdAt: args.createdAt,
    ...(args.recipient ? { recipient: args.recipient } : {}),
    ...(args.tool ? { tool: args.tool } : {}),
    // Over what was really written: hashing an empty string for a PDF would
    // make every PDF look like the same file.
    checksum: args.bytes ? await sha256(args.bytes) : await sha256Text(args.content ?? ''),
    byteLength: args.bytes ? args.bytes.byteLength : byteLengthOf(args.content ?? ''),
    origin: originOf(project, unconfirmedRules),
    ...(args.purpose === 'versendet' ? { sentAt: args.createdAt } : {}),
  };
}

/**
 * Mark an existing record as sent.
 *
 * Deliberately a separate step: at export time the planner often does not yet
 * know whether the file will go out. Marking afterwards matches what actually
 * happens, and it is the moment the file stops being disposable. The file stays
 * where it lies: „versendet“ is a fact in the record, not a place.
 */
export function markSent(record: OutputRecord, recipient: string, at: string): OutputRecord {
  return {
    ...record,
    purpose: 'versendet',
    recipient,
    sentAt: at,
  };
}

export function recordInput(args: {
  id: string;
  fileName: string;
  kind: string;
  importedAt: string;
  checksum: string;
  byteLength: number;
  answerTo?: string;
}): InputRecord {
  return {
    id: args.id,
    fileName: args.fileName,
    kind: args.kind,
    importedAt: args.importedAt,
    checksum: args.checksum,
    byteLength: args.byteLength,
    ...(args.answerTo ? { answerTo: args.answerTo } : {}),
  };
}

/** Has this exact file been taken in before? Answers the duplicate question. */
export function findByChecksum(
  inputs: readonly InputRecord[],
  checksum: string,
): InputRecord | undefined {
  return inputs.find((input) => input.checksum === checksum);
}

/** Records that must not be deleted, newest first. */
export function retained(outputs: readonly OutputRecord[]): OutputRecord[] {
  return outputs
    .filter((output) => output.purpose !== 'arbeitsstand')
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function sentRecords(outputs: readonly OutputRecord[]): OutputRecord[] {
  return retained(outputs).filter((output) => output.purpose === 'versendet');
}

/**
 * Is there already a file of this kind from exactly this project state?
 *
 * This is the answer to "things get generated twice because nobody finds the
 * first one". Same kind, same fingerprint — then it is the same file.
 */
export function existingFor(
  outputs: readonly OutputRecord[],
  kind: string,
  origin: OutputOrigin,
): OutputRecord | undefined {
  const key = JSON.stringify(origin.positions);
  return outputs.find(
    (output) => output.kind === kind && JSON.stringify(output.origin.positions) === key,
  );
}

/** The written projection for the folder. */
export interface LineageFile {
  schemaVersion: typeof LINEAGE_VERSION;
  project: string;
  writtenAt: string;
  inputs: InputRecord[];
  outputs: OutputRecord[];
}

export function lineageOf(project: Project, writtenAt: string): LineageFile {
  return {
    schemaVersion: LINEAGE_VERSION,
    project: project.name,
    writtenAt,
    inputs: project.inputs,
    outputs: project.outputs,
  };
}

export function serializeLineage(file: LineageFile): string {
  return `${JSON.stringify(file, null, 2)}\n`;
}
