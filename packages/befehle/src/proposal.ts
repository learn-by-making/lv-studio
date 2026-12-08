import { isAiPath, AI_PATH_LABEL, type AiProvenance, aiProvenanceText } from '@lv-studio/lv-model';
import type { Invocation, CommandProposal, ProposalDraft, ProposalTargetKind } from './types.js';

/** Stable key: the same command, target and value is the same proposal, whoever sent it twice. */
export function proposalKey(v: Pick<CommandProposal, 'befehl' | 'ziel' | 'wert'>): string {
  const track = v.ziel.spur ? `${v.ziel.spur}/` : '';
  return `${v.befehl}|${v.ziel.art}|${track}${v.ziel.ref}|${stable(v.wert)}`;
}

/** JSON with sorted keys, so `{a,b}` and `{b,a}` are one value. */
export function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (typeof value === 'object' && value !== null) {
    const o = value as Record<string, unknown>;
    return `{${Object.keys(o)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stable(o[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

/** FNV-1a, 32 bit, as 8 hex digits. Enough for an id; not a checksum of anything. */
export function fnv(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

export function newProposal(
  command: string,
  draft: ProposalDraft,
  call: Invocation,
  atTime: string,
  inputs?: Record<string, unknown>,
  projectState?: string,
): CommandProposal {
  const { ziel: target, wert: value } = draft;
  const v: CommandProposal = {
    id: `v-${fnv(proposalKey({ befehl: command, ziel: target, wert: value }))}`,
    befehl: command,
    ziel: target,
    wert: value,
    begruendung: draft.begruendung.trim(),
    quelle: { pfad: call.aufrufer, modell: call.modell },
    am: atTime,
    status: 'offen',
  };
  if (draft.hinweise && draft.hinweise.length > 0) v.hinweise = draft.hinweise;
  if (inputs) v.eingaben = inputs;
  if (draft.bisher !== undefined) v.bisher = draft.bisher;
  if (projectState) v.projektStand = projectState;
  return v;
}

/** „KI lokal (llama3.2)" or „Planer" — who proposed it, for the log and the row. */
export function proposalOf(v: Pick<CommandProposal, 'quelle'>): string {
  const { pfad: path, modell: model } = v.quelle;
  return isAiPath(path) ? aiProvenanceText({ path: path, model: model }) : 'Planer';
}

/** The provenance an accepted value keeps (`ConfirmableValue.ki`), or undefined for a person's proposal. */
export function aiProvenanceOf(v: CommandProposal): AiProvenance | undefined {
  return isAiPath(v.quelle.pfad)
    ? { path: v.quelle.pfad, model: v.quelle.modell, at: v.am }
    : undefined;
}

const TARGET_WORD: Record<ProposalTargetKind, string> = {
  kurztext: 'Kurztext',
  langtext: 'Langtext',
  regelwert: 'Regelwert',
  spaltenzuordnung: 'Spaltenzuordnung',
  punktantwort: 'Antwort zu Punkt',
  klassifikation: 'Einordnung',
  sortierung: 'Zuordnung',
  produktkriterien: 'Produktkriterien',
  vokabel: 'Vokabel',
  filter: 'Filter',
  spalten: 'Spalten',
  befund: 'Befund',
};

function short(value: unknown): string {
  const t = typeof value === 'string' ? value : stable(value);
  return t.length > 60 ? `${t.slice(0, 59)}…` : t;
}

/** „KI lokal (llama3.2) hat vorgeschlagen: Kurztext 01.0010 → „…"" — the log line of a proposal. */
export function proposalProtocol(v: CommandProposal): string {
  return `${proposalOf(v)} hat vorgeschlagen: ${TARGET_WORD[v.ziel.art]} ${v.ziel.ref} → „${short(v.wert)}"`;
}

/** The reason a manual value gets when a proposal is accepted into it. */
export function adoptionReason(v: CommandProposal): string {
  const b = v.begruendung ? `: ${v.begruendung}` : '';
  return isAiPath(v.quelle.pfad)
    ? `KI-Vorschlag von ${proposalOf(v)} übernommen${b}`
    : `Vorschlag übernommen${b}`;
}

export { AI_PATH_LABEL as KI_PFAD_LABEL };
