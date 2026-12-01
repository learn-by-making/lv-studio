import { allBlocks, type BlockInstance, blockById, hasBlock, isSource, type Workflow, workflowAtPath } from '@lv-studio/workflow';
import { phaseOf } from './phases.js';
import { isLvKind } from './lv-track.js';
import type { PhaseKey, Step } from './types.js';

/**
 * The Fahrplan of a Spur, derived from its workflow and a few counted facts.
 *
 * This is the pure core of the process line (decision 0012): a step appears
 * because a block in the chain needs it, and its count is the status. The app
 * counts the facts from its engine state (`faktenAusStore` in app-state); this
 * function only decides what the counts mean, so both apps read the same
 * Fahrplan for the same state.
 */
export interface WorkflowFacts {
  /** Source blocks of the workflow that have data. */
  sourcesLoaded: number;
  /** Rule and check values set but not confirmed („zu bestätigen“). */
  presetsOpen: number;
  /** Live positions (not removed). */
  positions: number;
  conflicts: number;
  /** Findings of the Mengencheck on live positions. */
  findings: number;
  /** Live positions without a unit price — missing, not zero. */
  withoutPrice: number;
  /**
   * The comparison with the Kostenberechnung. No module does it yet, so the
   * app leaves it out and the step waits; it is never reported as done.
   */
  costCheck?: { state: 'erledigt' | 'offen'; count?: string };
  /** Text phase: preliminary-note blocks with content / without. */
  textsFilled?: number;
  textsEmpty?: number;
  /*
   * Facts of the other phases (decision 0025). Each is optional: a phase whose
   * facts the app does not pass keeps its steps waiting — a step is never
   * „erledigt" without a count behind it.
   */
  /** Grundlagen: Unterlagen by kind. */
  foundations?: { plans: number; roomLists: number; costCalculations: number };
  /** Produkte: manufacturer texts read, lead products listed, product names still open (`undefined` = not checked). */
  products?: { manufacturerTexts: number; referenceProducts: number; productNamesOpen?: number };
  /** Vorlagen: positions and titles taken from a template, comparisons made (`undefined` = no comparison module). */
  templates?: { positions: number; title: number; comparisons?: number };
  /**
   * Übergeordnet: hand positions in the Spur's title. `je` per step only when
   * something says which position belongs to which step; without it the steps
   * show the count and stay open, because work exists and nobody has said it is done.
   */
  overarching?: {
    positions: number;
    per?: Partial<Record<'baustelleneinrichtung' | 'geruest' | 'planung', number>>;
  };
  /** Export: X83 files written, files marked sent, re-imports (X82/X84/X86) read. */
  export?: { x83: number; sent: number; reimports: number };
  /** Lese-LV: comment points, answered, ticked as done. */
  proofLv?: { comments: number; answered: number; incorporated: number };
  /** Offene Punkte: points, Zwischenstände, answered, done. */
  open?: { items: number; snapshots: number; answered: number; done: number };
  /**
   * Vergabe (0058): offers held, bidders in the last Preisspiegel (`null` = not run), the
   * contractor of the Auftrags-LV (`null` = none chosen).
   */
  award?: { bids: number; bidders: number | null; contract: string | null };
  /** Abrechnung (0058): contract, Aufmaße, Nachträge and Rechnungen, with what is still open. */
  construction?: { contract: string | null; measurements: number; changeOrders: number; changeOrdersOpen: number; invoices: number; invoicesOpen: number };
}

export const EMPTY_FACTS: WorkflowFacts = {
  sourcesLoaded: 0,
  presetsOpen: 0,
  positions: 0,
  conflicts: 0,
  findings: 0,
  withoutPrice: 0,
};

/** Blocks whose values the „Quellwerte“ step asks to confirm (same list as the Blatt app). */
const PRESET_DEFS = [
  'flaechengewerke',
  'eigene-regeln',
  'bauteilvorgaben',
  'mengenfaecher',
  'leistungsfaecher',
  'mengencheck',
];

/** On every level: the LV track's blocks sit inside its Workflow nodes (`lvprojekt/4`). */
function has(workflow: Workflow, definition: string): boolean {
  return hasBlock(workflow, definition);
}

/** Blocks that read their own file when nothing is wired into them. */
export const SELF_READING_BLOCKS: readonly string[] = ['list2lv', 'mengenfaecher'];

/**
 * The blocks of a workflow, on every level, that bring data in: every block `istQuelle()` names, and a „Listen → LV" or Mengenfächer block with no incoming wire —
 * it reads its own file, so a list Spur has a source even though its chain
 * starts at the generator. app-state counts the same blocks for „geladen".
 */
export function sourceBlocks(workflow: Workflow): BlockInstance[] {
  return allBlocks(workflow)
    .filter(
      ({ path, block: b }) =>
        isSource(blockById(b.definition) ?? { id: b.definition }) ||
        (SELF_READING_BLOCKS.includes(b.definition) &&
          !workflowAtPath(workflow, path).connections.some((c) => c.to === b.id)),
    )
    .map((f) => f.block);
}

function sourcesTotal(workflow: Workflow): number {
  return sourceBlocks(workflow).length;
}

function label(phase: PhaseKey, id: string): string {
  return phaseOf(phase).steps.find((s) => s.id === id)?.label ?? id;
}

function quantitiesSteps(workflow: Workflow, f: WorkflowFacts): Step[] {
  const out: Step[] = [];
  const total = sourcesTotal(workflow);
  const loaded = Math.min(f.sourcesLoaded, total);
  const sourcesPresent = total > 0 && loaded === total;
  // No source block, yet positions: an LV read from a file (an issued X83) or
  // typed by hand. It needs no source; „fehlt" would send the planner looking
  // for one that has no job to do.
  const withoutSourceWithLv = total === 0 && f.positions > 0;
  out.push({
    id: 'quellen',
    label: label('mengen', 'quellen'),
    // No source block at all, or none loaded: the chain has nothing to work on.
    state: withoutSourceWithLv
      ? 'erledigt'
      : total === 0 || loaded === 0
        ? 'fehlt'
        : sourcesPresent
          ? 'erledigt'
          : 'offen',
    count: withoutSourceWithLv
      ? 'keine nötig – LV aus Datei oder von Hand'
      : total === 0
        ? 'keine Quelle im Workflow'
        : `${loaded} von ${total}`,
  });
  if (PRESET_DEFS.some((d) => has(workflow, d))) {
    out.push({
      id: 'quellwerte',
      label: label('mengen', 'quellwerte'),
      state: f.presetsOpen > 0 ? 'offen' : 'erledigt',
      ...(f.presetsOpen > 0 ? { count: `${f.presetsOpen} zu bestätigen` } : {}),
    });
  }
  const lv = has(workflow, 'lv');
  if (lv) {
    const open = [
      f.conflicts > 0 ? `${f.conflicts} ${f.conflicts === 1 ? 'Konflikt' : 'Konflikte'}` : '',
      f.findings > 0 ? `${f.findings} ${f.findings === 1 ? 'Befund' : 'Befunde'}` : '',
    ]
      .filter(Boolean)
      .join(' · ');
    out.push({
      id: 'mengen',
      label: label('mengen', 'mengen'),
      state: f.positions === 0 ? 'wartet' : open ? 'offen' : 'erledigt',
      count: open || `${f.positions} Pos.`,
    });
    out.push({
      id: 'schaetzpreise',
      label: label('mengen', 'schaetzpreise'),
      state: f.positions === 0 ? 'wartet' : f.withoutPrice > 0 ? 'offen' : 'erledigt',
      ...(f.positions > 0 && f.withoutPrice > 0 ? { count: `${f.withoutPrice} ohne Preis` } : {}),
    });
    out.push({
      id: 'abgleich-kb',
      label: label('mengen', 'abgleich-kb'),
      state: f.positions === 0 || !f.costCheck ? 'wartet' : f.costCheck.state,
      ...(f.costCheck?.count ? { count: f.costCheck.count } : {}),
    });
  } else {
    out.push({
      id: 'mengen',
      label: label('mengen', 'mengen'),
      state: 'fehlt',
      count: 'kein LV-Baustein',
    });
  }
  return out;
}

function textsSteps(workflow: Workflow, f: WorkflowFacts): Step[] {
  const filled = f.textsFilled ?? 0;
  const empty = f.textsEmpty ?? 0;
  const preliminaryNotes: Step = has(workflow, 'vorbemerkungen')
    ? {
        id: 'vorbemerkungen',
        label: label('texte', 'vorbemerkungen'),
        state: filled > 0 && empty === 0 ? 'erledigt' : 'offen',
        ...(filled + empty > 0 ? { count: `${filled} von ${filled + empty}` } : {}),
      }
    : { id: 'vorbemerkungen', label: label('texte', 'vorbemerkungen'), state: 'wartet' };
  return [preliminaryNotes, { id: 'ausfuehrung', label: label('texte', 'ausfuehrung'), state: 'offen' }];
}

function step(phase: PhaseKey, id: string, state: Step['state'], count?: string): Step {
  return { id, label: label(phase, id), state: state, ...(count ? { count: count } : {}) };
}

/** A count that is evidence: more than zero is done, zero is open with „keine“. */
function counted(phase: PhaseKey, id: string, n: number, word: string): Step {
  return n > 0
    ? step(phase, id, 'erledigt', `${n} ${word}`)
    : step(phase, id, 'offen', 'keine');
}

/** „x von y“: nothing to do waits, all is done, else open. */
function share(phase: PhaseKey, id: string, part: number, whole: number, word: string): Step {
  if (whole === 0) return step(phase, id, 'wartet');
  return step(phase, id, part >= whole ? 'erledigt' : 'offen', `${part} von ${whole} ${word}`);
}

function foundationsSteps(f: NonNullable<WorkflowFacts['foundations']>): Step[] {
  return [
    counted('grundlagen', 'plaene', f.plans, f.plans === 1 ? 'Plan' : 'Pläne'),
    counted('grundlagen', 'raumliste', f.roomLists, f.roomLists === 1 ? 'Liste' : 'Listen'),
    counted('grundlagen', 'kostenberechnung', f.costCalculations, 'Datei(en)'),
  ];
}

function productsSteps(f: NonNullable<WorkflowFacts['products']>): Step[] {
  const open = f.productNamesOpen;
  return [
    counted('produkte', 'recherche', f.manufacturerTexts, 'Herstellertext(e)'),
    counted('produkte', 'leitfabrikate', f.referenceProducts, 'Leitfabrikat(e)'),
    open === undefined
      ? step('produkte', 'neutralisieren', 'wartet')
      : open > 0
        ? step('produkte', 'neutralisieren', 'offen', `${open} Produktname(n) offen`)
        : step('produkte', 'neutralisieren', 'erledigt', 'keine Produktnamen offen'),
  ];
}

function templatesSteps(f: NonNullable<WorkflowFacts['templates']>): Step[] {
  return [
    counted('vorlagen', 'import', f.positions, 'Pos.'),
    f.comparisons === undefined
      ? step('vorlagen', 'vergleich', 'wartet')
      : counted('vorlagen', 'vergleich', f.comparisons, 'Vergleich(e)'),
    counted('vorlagen', 'gliederung', f.title, 'Titel'),
  ];
}

function overarchingSteps(f: NonNullable<WorkflowFacts['overarching']>): Step[] {
  return (['baustelleneinrichtung', 'geruest', 'planung'] as const).map((id) => {
    const n = f.per?.[id];
    if (n !== undefined) return counted('uebergeordnet', id, n, 'Pos.');
    return step(
      'uebergeordnet',
      id,
      'offen',
      f.positions > 0 ? `${f.positions} Pos. im Titel` : 'keine Position',
    );
  });
}

function exportSteps(f: NonNullable<WorkflowFacts['export']>): Step[] {
  return [
    counted('export', 'x83', f.x83, f.x83 === 1 ? 'Datei' : 'Dateien'),
    f.sent > 0
      ? step('export', 'ava', 'erledigt', `${f.sent} versendet`)
      : step('export', 'ava', f.x83 > 0 ? 'offen' : 'wartet'),
    f.reimports > 0
      ? step('export', 'rueckimport', 'erledigt', `${f.reimports} gelesen`)
      : step('export', 'rueckimport', f.sent > 0 ? 'offen' : 'wartet'),
  ];
}

function proofLvSteps(f: NonNullable<WorkflowFacts['proofLv']>): Step[] {
  return [
    counted('leselv', 'kommentare', f.comments, 'Kommentar(e)'),
    share('leselv', 'tabelle', f.answered, f.comments, 'beantwortet'),
    share('leselv', 'eingearbeitet', f.incorporated, f.comments, 'eingearbeitet'),
  ];
}

function awardSteps(f: NonNullable<WorkflowFacts['award']>): Step[] {
  return [
    counted('vergabe', 'angebote', f.bids, f.bids === 1 ? 'Angebot' : 'Angebote'),
    f.bidders !== null
      ? step('vergabe', 'preisspiegel', 'erledigt', `${f.bidders} Bieter`)
      : step('vergabe', 'preisspiegel', f.bids > 0 ? 'offen' : 'wartet'),
    f.contract !== null
      ? step('vergabe', 'auftrag', 'erledigt', f.contract)
      : step('vergabe', 'auftrag', f.bidders !== null ? 'offen' : 'wartet'),
  ];
}

/** Nachträge and Rechnungen: none is open with „keine“ (nobody said there are none), open ones are counted. */
function constructionSteps(f: NonNullable<WorkflowFacts['construction']>): Step[] {
  const withOpen = (id: string, n: number, open: number, word: string) =>
    n === 0
      ? step('bau', id, f.contract ? 'offen' : 'wartet', 'keine')
      : step('bau', id, open > 0 ? 'offen' : 'erledigt', open > 0 ? `${open} von ${n} offen` : `${n} ${word}`);
  return [
    f.contract !== null ? step('bau', 'auftrag', 'erledigt', f.contract) : step('bau', 'auftrag', 'offen', 'keiner'),
    f.measurements > 0
      ? step('bau', 'aufmass', 'erledigt', `${f.measurements} ${f.measurements === 1 ? 'Aufmaß' : 'Aufmaße'}`)
      : step('bau', 'aufmass', f.contract ? 'offen' : 'wartet', 'keine'),
    withOpen('nachtraege', f.changeOrders, f.changeOrdersOpen, f.changeOrders === 1 ? 'Nachtrag' : 'Nachträge'),
    withOpen('rechnungen', f.invoices, f.invoicesOpen, f.invoices === 1 ? 'Rechnung' : 'Rechnungen'),
  ];
}

function openSteps(f: NonNullable<WorkflowFacts['open']>): Step[] {
  return [
    f.items > 0
      ? step('offen', 'sammeln', 'erledigt', `${f.items} Punkte`)
      : step('offen', 'sammeln', 'offen', 'keine'),
    f.snapshots > 0
      ? step('offen', 'zwischenstand', 'erledigt', `${f.snapshots}`)
      : step('offen', 'zwischenstand', f.items > 0 ? 'offen' : 'wartet'),
    share('offen', 'antworten', f.answered, f.items, 'beantwortet'),
    share('offen', 'einarbeiten', f.done, f.items, 'erledigt'),
  ];
}

/**
 * The phase's default steps, all waiting. Used for phases whose work has no
 * blocks yet: the step is named and visible, and plainly not running.
 */
export function waitingSteps(phase: PhaseKey): Step[] {
  return phaseOf(phase).steps.map((s) => ({ id: s.id, label: s.label, state: 'wartet' }));
}

/**
 * Steps for a Spur of the given phase. The LV-Erstellung (and an old Mengen &
 * Preise workflow that was not merged, P1b) and Texte are derived from the
 * workflow; every other phase from the facts the app passes for it, and waits
 * when it passes none.
 */
export function stepsFromWorkflow(
  workflow: Workflow,
  facts: WorkflowFacts = EMPTY_FACTS,
  phase: PhaseKey = 'lv-erstellung',
): Step[] {
  if (isLvKind(phase) || phase === 'mengen') return quantitiesSteps(workflow, facts);
  if (phase === 'texte') return textsSteps(workflow, facts);
  if (phase === 'grundlagen' && facts.foundations) return foundationsSteps(facts.foundations);
  if (phase === 'produkte' && facts.products) return productsSteps(facts.products);
  if (phase === 'vorlagen' && facts.templates) return templatesSteps(facts.templates);
  if (phase === 'uebergeordnet' && facts.overarching)
    return overarchingSteps(facts.overarching);
  if (phase === 'export' && facts.export) return exportSteps(facts.export);
  if (phase === 'leselv' && facts.proofLv) return proofLvSteps(facts.proofLv);
  if (phase === 'offen' && facts.open) return openSteps(facts.open);
  if (phase === 'vergabe' && facts.award) return awardSteps(facts.award);
  if (phase === 'bau' && facts.construction) return constructionSteps(facts.construction);
  return waitingSteps(phase);
}
