/**
 * The Fahrplan of every Spur, from what the engine and the stack know
 * (decision 0025).
 *
 * `faktenAusStore()` counts the Mengen and Texte facts of the open workflow;
 * this file adds the facts of the other seven phases — Unterlagen, outputs,
 * re-imports, comment points, open points — so `stepsFromWorkflow()` can
 * derive every phase instead of leaving it waiting. A fact this code cannot
 * count is not passed, and the step keeps waiting: „erledigt" needs a number.
 */
import type { InputRecord, Project } from '@lv-studio/lv-model';
import {
  type ProjectStack,
  type Step,
  type Track,
  stepsFromWorkflow,
  trackById,
  type WorkflowFacts,
  isLvTrack,
} from '@lv-studio/stapel';
import { type WorkState, type ModuleFacts, moduleFactsFrom } from './work-state.js';
import { type LvDatesInfo, lvDatesFrom, registerFrom } from './m3/index.js';
import { factsFromStore, projectFrom, sourcesLoaded } from './stack-store.js';
import type { useStore } from './store.js';

type EngineState = ReturnType<typeof useStore.getState>;

export { sourcesLoaded };

type DocumentsKind = 'plan' | 'raumliste' | 'kosten' | 'herstellertext' | 'leitfabrikat' | 'gaeb';

/** What kind of Unterlage a recorded input is, by its kind and then by its file name. */
export function documentsKind(input: Pick<InputRecord, 'kind' | 'fileName'>): DocumentsKind | null {
  const k = `${input.kind} ${input.fileName}`.toLowerCase();
  if (/kosten/.test(k)) return 'kosten';
  if (/herstellertext/.test(k)) return 'herstellertext';
  if (/leitfabrikat/.test(k)) return 'leitfabrikat';
  if (/raum|tuer|tür|fenster|liste/.test(k)) return 'raumliste';
  if (/\.x8\d\b|gaeb/.test(k)) return 'gaeb';
  if (/plan|\.pdf\b|\.svg\b|\.dwg\b|\.ifc\b|\bifc\b|\bbim\b|modell/.test(k)) return 'plan';
  return null;
}

function count(inputs: readonly InputRecord[], kind: DocumentsKind): number {
  return inputs.filter((i) => documentsKind(i) === kind).length;
}

function live(project: Project | null) {
  return (project?.positions ?? []).filter((p) => !p.flags.isRemoved);
}

/** The project of a Spur: the engine's when the Spur is open, else its stored content. */
function projectThe(
  s: EngineState,
  track: Track,
  activeTrack: string | null | undefined,
): Project | null {
  if (activeTrack === undefined || activeTrack === track.id) return s.project;
  if (track.content === undefined) return null;
  try {
    return projectFrom(track.content);
  } catch {
    return null;
  }
}

/**
 * The facts of a Spur: the package's `WorkflowFacts` plus what round 3 adds
 * (0040) — the LV deadlines of the Spur's Gewerk from the project Terminplan.
 * A layout shows `lvTermin.text`; without a Terminplan the field is absent.
 */
export type TrackFacts = WorkflowFacts & { lvDate?: LvDatesInfo };

/** The LV deadlines of a Spur's Gewerk (project Terminplan), or null. */
export function lvDateForTrack(stack: ProjectStack, trackId: string): LvDatesInfo | null {
  const track = stack.tracks.find((x) => x.id === trackId);
  if (!track?.trade) return null;
  try {
    return lvDatesFrom(stack, track.trade);
  } catch {
    return null;
  }
}

/**
 * Facts for one Spur. `aktiveSpur` says which Spur the engine state belongs
 * to; omitted, the engine state is taken to be this Spur's.
 */
export function factsForTrack(
  s: EngineState,
  stack: ProjectStack,
  trackId: string,
  activeTrack?: string | null,
): TrackFacts {
  const track = trackById(stack, trackId);
  const lvDate = lvDateForTrack(stack, trackId);
  const withDate = <T extends WorkflowFacts>(f: T): T & TrackFacts =>
    lvDate ? { ...f, lvDate } : f;
  const open = activeTrack === undefined || activeTrack === trackId;
  const base: WorkflowFacts = open
    ? { ...factsFromStore(s), sourcesLoaded: sourcesLoaded(s) }
    : {
        sourcesLoaded: 0,
        presetsOpen: 0,
        positions: 0,
        conflicts: 0,
        findings: 0,
        withoutPrice: 0,
      };
  const project = projectThe(s, track, activeTrack);
  // Module counts: the open engine's last run, else what the Spur kept (0029).
  const saved = (project?.workState as WorkState | undefined)?.moduleFacts ?? {};
  const fromRun = open ? moduleFactsFrom(s.moduleResults) : {};
  const module: ModuleFacts = { ...saved, ...fromRun };
  const hints = open
    ? s.hints
    : ((project?.workState as WorkState | undefined)?.hints ?? []);
  const inputs = project?.inputs ?? [];
  const outputs = project?.outputs ?? [];
  const positions = live(project);

  return withDate(phasesFacts());
  function phasesFacts(): WorkflowFacts {
    switch (track.phase) {
      case 'grundlagen': {
        const register = registerFrom(stack);
        const registerPlans =
          register && register.eintraege.length > 0
            ? register.eintraege.filter((e) => e.status === 'aktuell').length
            : null;
        // A room list loaded into the open engine counts even when no input record names it.
        const roomLists = Math.max(
          count(inputs, 'raumliste'),
          open && s.rooms.length > 0 ? 1 : 0,
        );
        return {
          ...base,
          foundations: {
            // The Grundlagenregister's current entries once there is one (0040), else the inputs.
            plans: registerPlans ?? count(inputs, 'plan'),
            roomLists: roomLists,
            costCalculations: count(inputs, 'kosten'),
          },
        };
      }
      case 'produkte':
        return {
          ...base,
          products: {
            manufacturerTexts: count(inputs, 'herstellertext'),
            // Rows of the list once it was read; until then the files.
            referenceProducts: module.referenceProducts ?? count(inputs, 'leitfabrikat'),
            ...(module.productNamesOpen !== undefined
              ? { productNamesOpen: module.productNamesOpen }
              : {}),
          },
        };
      case 'vorlagen':
        return {
          ...base,
          templates: {
            positions: positions.length,
            title: project?.titles.length ?? 0,
            ...(module.comparisons !== undefined ? { comparisons: module.comparisons } : {}),
          },
        };
      case 'uebergeordnet':
        return {
          ...base,
          overarching: {
            positions: positions.length,
            // Per step once a BE/Gerüst/Stundenlohn block ran (0040); without, the steps stay open.
            ...(module.overarchingPer ? { per: module.overarchingPer } : {}),
          },
        };
      case 'export':
        return {
          ...base,
          export: {
            x83: outputs.filter((o) => o.kind.toLowerCase() === 'x83').length,
            sent: outputs.filter((o) => o.sentAt !== undefined || o.purpose === 'versendet')
              .length,
            // Distinct files: the same offer read by Rückimport and Preisspiegel is one re-import.
            reimports: new Set(
              inputs
                .filter((i) => /x8[246]/i.test(`${i.kind} ${i.fileName}`))
                .map((i) => i.fileName),
            ).size,
          },
        };
      case 'lv-erstellung':
      case 'mengen':
        return module.costCheck ? { ...base, costCheck: module.costCheck } : base;
      case 'leselv': {
        if (hints.length > 0) {
          // The Hinweistabelle of this Spur is the evidence: rows, answered, no longer open.
          return {
            ...base,
            proofLv: {
              comments: hints.length,
              answered: hints.filter((h) => h.antwort.trim() !== '' || h.status !== 'offen')
                .length,
              incorporated: hints.filter((h) => h.status !== 'offen').length,
            },
          };
        }
        const items = stack.openItems.filter(
          (p) =>
            p.kind === 'kommentar' &&
            (p.track === trackId ||
              (p.track !== null &&
                stack.tracks.find((x) => x.id === p.track)?.trade === track.trade &&
                track.trade !== null)),
        );
        return {
          ...base,
          proofLv: {
            comments: items.length,
            answered: items.filter((p) => (p.answer ?? '').trim() !== '').length,
            incorporated: items.filter((p) => p.done).length,
          },
        };
      }
      case 'vergabe': {
        // Offers held by the Preisspiegel blocks; a budget file the planner marked is no offer.
        const files = open ? s.blockFiles : ((project?.workState as WorkState | undefined)?.blockFiles ?? {});
        const bids = (open ? s.workflow : track.workflow).blocks
          .filter((b) => b.definition === 'preisspiegel')
          .reduce((n, b) => n + (files[b.id] ?? []).filter((d) => d.name !== b.config.budget).length, 0);
        const contract = open ? s.contract : ((project?.workState as WorkState | undefined)?.contract ?? null);
        return { ...base, award: { bids: bids, bidders: module.bidComparisonBidders ?? null, contract: contract?.auftragnehmer ?? null } };
      }
      case 'bau': {
        const b = open ? s.construction : (project?.workState as WorkState | undefined)?.billing;
        return {
          ...base,
          construction: {
            contract: b?.vertrag?.auftragnehmer ?? null,
            measurements: b?.aufmasse.length ?? 0,
            changeOrders: b?.nachtraege.length ?? 0,
            changeOrdersOpen: (b?.nachtraege ?? []).filter((n) => n.status === 'angemeldet' || n.status === 'angeboten' || n.status === 'in Prüfung').length,
            invoices: b?.rechnungen.length ?? 0,
            invoicesOpen: (b?.rechnungen ?? []).filter((r) => r.status !== 'geprüft').length,
          },
        };
      }
      case 'offen':
        return {
          ...base,
          open: {
            items: stack.openItems.length,
            snapshots: stack.snapshots.length,
            answered: stack.openItems.filter((p) => (p.answer ?? '').trim() !== '').length,
            done: stack.openItems.filter((p) => p.done).length,
          },
        };
      default:
        return base;
    }
  }
}

/**
 * The Fahrplan of one Spur. Mengen and Texte need the open engine; for a Spur
 * that is not open they keep what was last reported (`spur.schritte`).
 */
export function stepsForTrack(
  s: EngineState,
  stack: ProjectStack,
  trackId: string,
  activeTrack?: string | null,
): Step[] {
  const track = trackById(stack, trackId);
  const open = activeTrack === undefined || activeTrack === trackId;
  if (!open && (isLvTrack(track) || track.phase === 'texte')) return track.steps;
  const workflow = open ? s.workflow : track.workflow;
  // The LV deadline (`faktenFuerSpur(…).lvTermin`, 0040) is a fact beside the
  // steps, not a step: a deadline is not work, and a step would turn a finished
  // Spur into „zu tun“.
  return stepsFromWorkflow(workflow, factsForTrack(s, stack, trackId, activeTrack), track.phase);
}
