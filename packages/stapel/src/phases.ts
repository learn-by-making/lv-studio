import type { WorkflowKind } from '@lv-studio/workflow';
import type { ProcessPhase, OutputName, PhaseDefinition, PhaseKey, ProjectStack, Track } from './types.js';

/** The old LV kinds and the workflow kind each one becomes inside the LV track (`lvprojekt/4`). */
export const OLD_LV_KINDS: Readonly<Partial<Record<PhaseKey, WorkflowKind>>> = {
  produkte: 'products',
  vorlagen: 'templates',
  mengen: 'quantities',
  texte: 'texts',
  uebergeordnet: 'overarching',
  export: 'output',
  leselv: 'proof-lv',
};

/** Is this one of the old LV kinds that `lvprojekt/4` merges into the LV track? */
export function isOldLvKind(phase: PhaseKey): boolean {
  return OLD_LV_KINDS[phase] !== undefined;
}

/**
 * The phase of the one LV track per Gewerk: since `lvprojekt/4` it takes the place
 * of the seven old LV kinds in `PHASES`; their workflows are Workflow nodes in its graph.
 */
export const LV_CREATION_PHASE: PhaseDefinition = {
  key: 'lv-erstellung',
  nr: '02',
  label: 'LV-Erstellung',
  langLabel: 'LV-Erstellung',
  scope: 'gewerk',
  steps: [],
};

/**
 * Every workflow kind a file may hold, in the order the Spuren feed each other (data-flow order):
 * the offered ones (`PHASES`) and the seven old LV kinds, which stay readable (a workflow of the
 * old kind that was put into another phase is not merged) but are not offered.
 *
 * Steps and their order are taken from the Reiter prototype (PHASES array of
 * „lv-studio Reiter.dc.html“). Labels carry proper German
 * capitalisation; an app that shows them in lower case does so itself.
 */
export const ALL_PHASES: readonly PhaseDefinition[] = [
  {
    key: 'grundlagen',
    nr: '01',
    label: 'Grundlagen',
    langLabel: 'Grundlagen sichten',
    scope: 'projekt',
    steps: [
      { id: 'plaene', label: 'Pläne' },
      { id: 'raumliste', label: 'Raumliste' },
      { id: 'kostenberechnung', label: 'Kostenberechnung' },
    ],
  },
  LV_CREATION_PHASE,
  {
    key: 'produkte',
    nr: '02',
    label: 'Bauteilvorgaben',
    langLabel: 'Produkte & Neutralisierung',
    scope: 'gewerk',
    steps: [
      { id: 'recherche', label: 'Recherche' },
      { id: 'leitfabrikate', label: 'Leitfabrikate' },
      { id: 'neutralisieren', label: 'Neutralisieren' },
    ],
  },
  {
    key: 'vorlagen',
    nr: '03',
    label: 'Vorlagen',
    langLabel: 'Vorlagen & Gliederung',
    scope: 'gewerk',
    steps: [
      { id: 'import', label: 'Import' },
      { id: 'vergleich', label: 'Vergleich' },
      { id: 'gliederung', label: 'Gliederung' },
    ],
  },
  {
    key: 'mengen',
    nr: '04',
    label: 'Mengen & Preise',
    langLabel: 'Mengen & Preise',
    scope: 'gewerk',
    steps: [
      { id: 'quellen', label: 'Quellen' },
      { id: 'quellwerte', label: 'Quellwerte' },
      { id: 'mengen', label: 'Mengen' },
      { id: 'schaetzpreise', label: 'Schätzpreise' },
      { id: 'abgleich-kb', label: 'Abgleich KB' },
    ],
  },
  {
    key: 'texte',
    nr: '05',
    label: 'Texte',
    langLabel: 'Texte',
    scope: 'gewerk',
    steps: [
      { id: 'vorbemerkungen', label: 'Vorbemerkungen' },
      { id: 'ausfuehrung', label: 'Ausführung' },
    ],
  },
  {
    key: 'uebergeordnet',
    nr: '06',
    label: 'Übergeordnet',
    langLabel: 'Übergeordnete Positionen',
    // A title inside each Gewerk's LV, not an LV of its own.
    scope: 'gewerk',
    steps: [
      { id: 'baustelleneinrichtung', label: 'Baustelleneinrichtung' },
      { id: 'geruest', label: 'Gerüst' },
      { id: 'planung', label: 'Planung' },
    ],
  },
  {
    key: 'export',
    nr: '07',
    label: 'Export',
    langLabel: 'Export & AVA',
    scope: 'gewerk',
    steps: [
      { id: 'x83', label: 'X83' },
      { id: 'ava', label: 'AVA' },
      { id: 'rueckimport', label: 'Rückimport' },
    ],
  },
  {
    key: 'leselv',
    nr: '08',
    label: 'Lese-LV',
    langLabel: 'Lese-LV Hinweise',
    scope: 'gewerk',
    steps: [
      { id: 'kommentare', label: 'Kommentare' },
      { id: 'tabelle', label: 'Tabelle' },
      { id: 'eingearbeitet', label: 'Eingearbeitet' },
    ],
  },
  {
    // The Vergabe of a Gewerk: offers, Preisspiegel, Auftrags-LV.
    key: 'vergabe',
    nr: '03',
    label: 'Vergabe',
    langLabel: 'Vergabe: Angebote, Preisspiegel, Auftrag',
    scope: 'gewerk',
    steps: [
      { id: 'angebote', label: 'Angebote' },
      { id: 'preisspiegel', label: 'Preisspiegel' },
      { id: 'auftrag', label: 'Auftrags-LV' },
    ],
  },
  {
    // The Abrechnung of a Gewerk in phase Bau.
    key: 'bau',
    nr: '04',
    label: 'Abrechnung',
    langLabel: 'Abrechnung: Aufmaß, Nachträge, Rechnungen',
    scope: 'gewerk',
    steps: [
      { id: 'auftrag', label: 'Auftrag' },
      { id: 'aufmass', label: 'Aufmaß' },
      { id: 'nachtraege', label: 'Nachträge' },
      { id: 'rechnungen', label: 'Rechnungen' },
    ],
  },
  {
    key: 'offen',
    nr: '05',
    label: 'Offene Punkte',
    langLabel: 'Offene Punkte',
    scope: 'projekt',
    steps: [
      { id: 'sammeln', label: 'Sammeln' },
      { id: 'zwischenstand', label: 'Zwischenstand' },
      { id: 'antworten', label: 'Antworten' },
      { id: 'einarbeiten', label: 'Einarbeiten' },
    ],
  },
];

/**
 * The phases a project offers: Grundlagen, LV-Erstellung, Vergabe, Bau (Abrechnung), Offene Punkte
 * (`lvprojekt/4`). Views show a row, a column or a tab for each, „noch nicht angelegt“ when a Gewerk
 * has none; an old LV kind appears only where a file still has a workflow of it.
 */
export const PHASES: readonly PhaseDefinition[] = ALL_PHASES.filter((p) => !isOldLvKind(p.key));

/** The old LV kinds' definitions, for a workflow of one that was not merged. */
export const OLD_LV_PHASES: readonly PhaseDefinition[] = ALL_PHASES.filter((p) => isOldLvKind(p.key));

/** Every kind a file may hold (`ALL_PHASES`), in data-flow order. */
export const PHASE_KEYS: readonly PhaseKey[] = ALL_PHASES.map((p) => p.key);

export function phaseOf(key: PhaseKey): PhaseDefinition {
  const found = ALL_PHASES.find((p) => p.key === key);
  if (!found) throw new Error(`Unbekannte Phase „${key}“.`);
  return found;
}

/** Position in the data-flow order of every kind (`ALL_PHASES`), 0 … 11. */
export function phaseIndex(key: PhaseKey): number {
  return PHASE_KEYS.indexOf(key);
}

export function isPhaseKey(value: unknown): value is PhaseKey {
  return typeof value === 'string' && (PHASE_KEYS as readonly string[]).includes(value);
}

/** The phases a new project starts with . */
export const DEFAULT_PROCESS_PHASES: readonly ProcessPhase[] = [
  { id: 'lv-erstellung', name: 'Ausschreibung', order: 1 },
  { id: 'vergabe', name: 'Vergabe', order: 2 },
  { id: 'bau', name: 'Abrechnung', order: 3 },
  { id: 'projekt', name: 'projektweit', order: 4 },
];

/**
 * The default names before 6 Dec 2026, by phase id: a phase that still carries one of them unchanged
 * gets today's default name on opening (`renameOldDefaultPhases`). The ids stay.
 */
export const OLD_DEFAULT_PHASE_NAMES: Readonly<Record<string, string>> = {
  'lv-erstellung': 'LV-Erstellung',
  bau: 'Bau',
};

/**
 * The phases with an untouched old default name renamed to today's default (LV-Erstellung →
 * Ausschreibung, Bau → Abrechnung). A name the planner changed, any other phase and the ids stay as
 * they are. The same stack comes back when nothing is renamed.
 */
export function renameOldDefaultPhases<S extends Pick<ProjectStack, 'phases'>>(stack: S): S {
  const phases = stack.phases;
  if (!phases?.some((p) => OLD_DEFAULT_PHASE_NAMES[p.id] === p.name)) return stack;
  return {
    ...stack,
    phases: phases.map((p) => {
      if (OLD_DEFAULT_PHASE_NAMES[p.id] !== p.name) return p;
      const now = DEFAULT_PROCESS_PHASES.find((d) => d.id === p.id);
      return now ? { ...p, name: now.name } : p;
    }),
  };
}

/**
 * Which phase a workflow kind belongs to. The nine kinds of the LV work are LV-Erstellung, Export
 * and Lese-LV included; Grundlagen and Offene Punkte are project-wide.
 */
export const PROCESS_PHASE_OF: Readonly<Record<PhaseKey, string>> = {
  'lv-erstellung': 'lv-erstellung',
  grundlagen: 'projekt',
  produkte: 'lv-erstellung',
  vorlagen: 'lv-erstellung',
  mengen: 'lv-erstellung',
  texte: 'lv-erstellung',
  uebergeordnet: 'lv-erstellung',
  export: 'lv-erstellung',
  leselv: 'lv-erstellung',
  vergabe: 'vergabe',
  bau: 'bau',
  offen: 'projekt',
};

/**
 * Whether a workflow kind's phase is fixed by the kind: the LV-Erstellung and every old LV kind that
 * is part of it (`isOldLvKind`: Lese-LV, Texte, Mengen …, a workflow of its own from an older file)
 * always belong to the Ausschreibung (`lv-erstellung`); they can be neither moved nor unlocked.
 */
export function phaseFixedByKind(phase: PhaseKey): boolean {
  return phase === 'lv-erstellung' || isOldLvKind(phase);
}

/**
 * The phase a workflow (Spur) belongs to: the one it was put into (`phaseId`),
 * else the phase of its kind (`PROCESS_PHASE_OF`), as before. An LV-Erstellung or a workflow of an
 * old LV kind is always in its kind's phase (`phaseFixedByKind`): a `phaseId` stored on it (a file
 * from before `lvstudio/6`) is ignored.
 */
export function phaseIdOfTrack(track: Pick<Track, 'phase' | 'phaseId'>): string {
  if (phaseFixedByKind(track.phase)) return PROCESS_PHASE_OF[track.phase];
  return track.phaseId ?? PROCESS_PHASE_OF[track.phase];
}

/**
 * Why a workflow's phase is locked: `kind` (the LV-Erstellung and the old LV kinds, always,
 * `phaseFixedByKind`), `set`
 * (the planner locked it, `Track.phaseLocked`), or `null` (it can be moved).
 */
export type PhaseLock = 'kind' | 'set' | null;

/** The lock of a workflow's phase: the one answer to „may its phase change?“. */
export function phaseLockOf(track: Pick<Track, 'phase' | 'phaseLocked'>): PhaseLock {
  if (phaseFixedByKind(track.phase)) return 'kind';
  return track.phaseLocked === true ? 'set' : null;
}

type WithPhases = Pick<ProjectStack, 'phases'> & { tracks?: readonly Pick<Track, 'phase' | 'phaseId'>[] };

/**
 * The phases of a project in their order. A default phase the project file does not list (a file
 * from elsewhere, an older file) is added at the end under its default name, so no workflow is
 * left without a place. When the workflows are known (`spuren` given), it is added only if one of
 * them belongs to it: a phase the planner removed while it was empty stays removed.
 */
export function phasesOf(stack: WithPhases): ProcessPhase[] {
  const ownOnes = [...(stack.phases ?? [])];
  const needed = stack.tracks ? new Set(stack.tracks.map(phaseIdOfTrack)) : null;
  for (const v of DEFAULT_PROCESS_PHASES) {
    if (needed && !needed.has(v.id)) continue;
    if (!ownOnes.some((p) => p.id === v.id)) ownOnes.push({ ...v, order: Math.max(0, ...ownOnes.map((p) => p.order)) + 1 });
  }
  return ownOnes.sort((a, b) => a.order - b.order);
}

/**
 * The phase a workflow kind belongs to, with the project's name for it. A default phase the
 * planner removed (it was empty) answers with its default name, so a column still has a heading.
 */
export function processPhaseOf(stack: WithPhases, key: PhaseKey): ProcessPhase {
  return processPhaseById(stack, PROCESS_PHASE_OF[key]);
}

/** The phase of one workflow (its own, else its kind's), with the project's name for it. */
export function processPhaseOfTrack(stack: WithPhases, track: Pick<Track, 'phase' | 'phaseId'>): ProcessPhase {
  return processPhaseById(stack, phaseIdOfTrack(track));
}

/** A phase by id with the project's name; a default phase the project lacks by its default name. */
export function processPhaseById(stack: WithPhases, id: string): ProcessPhase {
  return (phasesOf(stack).find((p) => p.id === id) ?? DEFAULT_PROCESS_PHASES.find((p) => p.id === id) ?? { id, name: id, order: 0 }) as ProcessPhase;
}

/** How a named output reads in a sentence. Unknown (own) names are shown as they are. */
export const OUTPUT_LABEL: Readonly<Record<string, string>> = {
  grundlagen: 'Grundlagen',
  raeume: 'Räume',
  modell: 'Modell',
  kostenrahmen: 'Kostenrahmen',
  leitfabrikate: 'Leitfabrikate',
  gliederung: 'Gliederung',
  mengen: 'Mengen',
  lv: 'LV',
  texte: 'Texte',
  export: 'Export',
  hinweise: 'Hinweise',
  auftrag: 'Auftrag',
};

export function outputLabel(name: OutputName): string {
  return OUTPUT_LABEL[name] ?? name;
}
