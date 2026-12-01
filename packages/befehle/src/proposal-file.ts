import { isAiPath, aiPaths } from '@lv-studio/lv-model';
import { guardrail } from './guardrails.js';
import { commandById } from './register.js';
import { checkSchema } from './schema.js';
import { type ReadContext, type CommandProposal, proposalTargetKinds } from './types.js';
import { newProposal, stable, proposalKey } from './proposal.js';

/**
 * The proposal file `lvstudio-vorschlaege/1` (decisions 0013, 0038, 0039).
 *
 * What the MCP helper — or any outside process — writes **next to** the
 * project (`<projekt>.lvstudio.vorschlaege.json`), never into it: an outside
 * process can then never damage the project file. Each entry is a `Vorschlag`
 * as this package makes it, including `eingaben` — the command's inputs, the
 * same thing Claude sent as the MCP tool call.
 *
 * Reading treats it as untrusted input: every entry goes through the guard
 * rails and the command's own checks again, exactly as a live call would, and
 * what it claims (target, value) must be what its inputs produce. Anything an
 * AI may not do is refused and reported, never applied. What passes comes
 * back as open proposals for the review list; the app applies one only after
 * the planner accepts it. Decisions are recorded in the project and its log,
 * never written back into this file (0039 §7).
 */
export const PROPOSAL_FILE_FORMAT = 'lvstudio-vorschlaege/1' as const;
export const PROPOSAL_FILE_EXTENSION = '.vorschlaege.json';

export interface ProposalFile {
  format: typeof PROPOSAL_FILE_FORMAT;
  /** The project the proposals were made against. */
  projekt: { id: string; name: string; datei: string };
  vorschlaege: CommandProposal[];
}

const STRING_TYPE = { type: 'string' } as const;

/** JSON Schema (2020-12) of the file, for the helper process and for anybody writing one. */
export const PROPOSAL_FILE_SCHEMA = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  $id: 'lvstudio-vorschlaege/1',
  title: 'LV-Studio Vorschlagsdatei',
  type: 'object',
  required: ['format', 'projekt', 'vorschlaege'],
  properties: {
    format: { type: 'string', const: PROPOSAL_FILE_FORMAT },
    projekt: {
      type: 'object',
      required: ['id', 'name', 'datei'],
      properties: { id: STRING_TYPE, name: STRING_TYPE, datei: STRING_TYPE },
    },
    vorschlaege: {
      type: 'array',
      items: {
        type: 'object',
        required: [
          'id',
          'befehl',
          'ziel',
          'wert',
          'begruendung',
          'quelle',
          'am',
          'status',
          'eingaben',
        ],
        properties: {
          id: { type: 'string', pattern: '^v-[0-9a-f]{8}$' },
          befehl: {
            type: 'string',
            description: 'Id eines Vorschlagsbefehls, z. B. vorschlag_kurztext',
          },
          ziel: {
            type: 'object',
            required: ['art', 'ref'],
            properties: {
              art: { type: 'string', enum: [...proposalTargetKinds] },
              ref: STRING_TYPE,
              spur: { type: ['string', 'null'] },
            },
          },
          wert: {},
          begruendung: STRING_TYPE,
          quelle: {
            type: 'object',
            required: ['pfad', 'modell'],
            properties: { pfad: { type: 'string', enum: [...aiPaths] }, modell: STRING_TYPE },
          },
          am: { type: 'string', description: 'ISO-Zeitpunkt' },
          status: { type: 'string', const: 'offen' },
          eingaben: {
            type: 'object',
            description: 'Die Eingaben des Befehls, wie beim MCP-Aufruf',
          },
          bisher: STRING_TYPE,
          projektStand: STRING_TYPE,
          hinweise: { type: 'array', items: STRING_TYPE },
        },
      },
    },
  },
} as const;

export interface Dismissed {
  /** 1-based position in the file. */
  nr: number;
  befehl: string;
  grund: string;
}

export interface ReadReport {
  ok: boolean;
  /** When the file as a whole is unreadable. */
  grund?: string;
  projekt: string;
  vorschlaege: CommandProposal[];
  abgewiesen: Dismissed[];
  /** Entries already in the file earlier or already in the review list. */
  doppelt: number;
  /** One German line for the toast. */
  text: string;
}

export interface ReadEnvironment {
  /** The same read context the commands use (adapter or MCP helper). */
  lesen: ReadContext;
  /** What is already in the review list, for dedupe. */
  vorhandene?: readonly CommandProposal[];
}

function empty(reason: string): ReadReport {
  return {
    ok: false,
    grund: reason,
    projekt: '',
    vorschlaege: [],
    abgewiesen: [],
    doppelt: 0,
    text: reason,
  };
}

function isObject(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null && !Array.isArray(x);
}

function projectName(p: unknown): string {
  if (typeof p === 'string') return p;
  if (isObject(p) && typeof p.name === 'string') return p.name;
  return '';
}

/** Check one entry. Returns the proposal as this app rebuilds it, or why not. */
function checkEntry(
  raw: unknown,
  read: ReadContext,
): CommandProposal | { befehl: string; grund: string } {
  if (!isObject(raw)) return { befehl: '', grund: 'Kein Objekt.' };
  const commandId = typeof raw.befehl === 'string' ? raw.befehl : '';
  const no = (reason: string) => ({ befehl: commandId, grund: reason });
  const source = raw.quelle;
  if (!isObject(source) || !isAiPath(source.pfad) || typeof source.modell !== 'string') {
    return no(
      'Ohne gültige Quelle (KI-Pfad und Modell): von wem der Vorschlag kommt, muss feststehen.',
    );
  }
  if (typeof raw.am !== 'string' || raw.am === '') return no('Ohne Zeitpunkt.');
  if (raw.status !== undefined && raw.status !== 'offen') {
    return no(
      `Status „${String(raw.status)}" aus einer Datei: annehmen und ablehnen kann nur der Planer, hier in LV-Studio.`,
    );
  }
  const command = commandById(commandId);
  if (!command) return no(`Unbekannter Befehl „${commandId}".`);
  // The guard rail, again: a file is not a person.
  const limit = guardrail(command, source.pfad);
  if (limit) return no(limit);
  if (command.klasse !== 'vorschlagen' || !command.entwurf) {
    return no(
      `„${command.titel}" erzeugt keinen Vorschlag; eine Vorschlagsdatei enthält nur Vorschläge.`,
    );
  }
  if (!isObject(raw.eingaben)) return no('Ohne Eingaben lässt sich der Vorschlag nicht prüfen.');
  let inputs: Record<string, unknown> = raw.eingaben;
  const targetRaw = isObject(raw.ziel) ? raw.ziel : null;
  const hasTrack = 'properties' in command.eingaben && command.eingaben.properties.spur !== undefined;
  if (hasTrack && inputs.spur === undefined && typeof targetRaw?.spur === 'string' && targetRaw.spur) {
    inputs = { ...inputs, spur: targetRaw.spur };
  }
  const problems = checkSchema(command.eingaben, inputs);
  if (problems.length > 0) return no(problems.join(' '));
  const draft = command.entwurf(read, inputs);
  if ('grund' in draft) return no(draft.grund);
  // What the entry claims must be what its inputs produce.
  if (targetRaw && (targetRaw.art !== draft.ziel.art || String(targetRaw.ref) !== draft.ziel.ref)) {
    return no('Das Ziel passt nicht zu den Eingaben.');
  }
  if ('wert' in raw && stable(raw.wert) !== stable(draft.wert)) {
    return no('Der Wert passt nicht zu den Eingaben.');
  }
  const state = typeof raw.projektStand === 'string' ? raw.projektStand : undefined;
  // The row moved on since the proposal was made: keep what it was proposed against, and say so.
  if (
    typeof raw.bisher === 'string' &&
    draft.bisher !== undefined &&
    raw.bisher !== draft.bisher
  ) {
    draft.hinweise = [
      ...(draft.hinweise ?? []),
      'veraltet: der Wert hat sich seit dem Vorschlag geändert',
    ];
    draft.bisher = raw.bisher;
  }
  // Status always starts `offen`; the id is recomputed from the content.
  return newProposal(
    command.id,
    draft,
    { aufrufer: source.pfad, modell: source.modell },
    raw.am,
    inputs,
    state,
  );
}

/**
 * Read a proposal file. Refuses the file when its marker is wrong (no
 * guessing, like every other file this app reads); refuses single entries
 * that fail the guard rails or the command's checks, and says why.
 */
export function readProposals(
  file: string | unknown,
  environment: ReadEnvironment,
): ReadReport {
  let data: unknown = file;
  if (typeof file === 'string') {
    try {
      data = JSON.parse(file);
    } catch {
      return empty('Die Vorschlagsdatei ist kein lesbares JSON.');
    }
  }
  if (!isObject(data) || data.format !== PROPOSAL_FILE_FORMAT) {
    return empty(`Das ist keine Vorschlagsdatei (${PROPOSAL_FILE_FORMAT}).`);
  }
  if (!Array.isArray(data.vorschlaege)) {
    return empty('Die Vorschlagsdatei hat keine Liste „vorschlaege".');
  }

  const seen = new Set((environment.vorhandene ?? []).map(proposalKey));
  const proposals: CommandProposal[] = [];
  const dismissed: Dismissed[] = [];
  let duplicate = 0;

  data.vorschlaege.forEach((raw: unknown, i: number) => {
    const r = checkEntry(raw, environment.lesen);
    if (!('status' in r)) {
      dismissed.push({ nr: i + 1, befehl: r.befehl, grund: r.grund });
      return;
    }
    const key = proposalKey(r);
    if (seen.has(key)) {
      duplicate++;
      return;
    }
    seen.add(key);
    proposals.push(r);
  });

  const pieces = [`${proposals.length} Vorschläge zur Prüfung`];
  if (dismissed.length > 0) pieces.push(`${dismissed.length} abgewiesen`);
  if (duplicate > 0) pieces.push(`${duplicate} schon bekannt`);
  return {
    ok: true,
    projekt: projectName(data.projekt),
    vorschlaege: proposals,
    abgewiesen: dismissed,
    doppelt: duplicate,
    text: pieces.join(' · '),
  };
}

/**
 * Write a proposal file: the open proposals that came from an AI path and
 * carry their inputs (the rest could not be checked on the way back in).
 */
export function writeProposalFile(
  projectData: ProposalFile['projekt'],
  proposals: readonly CommandProposal[],
): string {
  const file: ProposalFile = {
    format: PROPOSAL_FILE_FORMAT,
    projekt: projectData,
    vorschlaege: proposals.filter(
      (v) => v.status === 'offen' && v.eingaben && isAiPath(v.quelle.pfad),
    ),
  };
  return `${JSON.stringify(file, null, 2)}\n`;
}
