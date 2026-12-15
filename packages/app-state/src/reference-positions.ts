/**
 * Bezugspositionen in the store (NE11.3, NE11.4): what the block „Bezugspositionen finden“ gives out, what its
 * page reads, and the planner's action per proposal.
 *
 * The block proposes and never changes the LV (`findReferences` in `packages/lv-vergleich`). Adopting a
 * proposal is the planner's action (`adoptReference`): it rewrites that position's long text to her wording
 * with the stored link (`{{Pos:<key>}}`, `textRefToken`) as a manual value, with its reason and where it came
 * from, so a new run keeps it (`carryManual()`). It writes into the LV block the proposal came from, asked by
 * report id: the main LV's layer or a Teil-LV's (NE10). `undoReference` takes it back.
 *
 * The wording („Ausführung wie Pos. [OZ], jedoch [Unterschied]“) is an own setting of this browser
 * (`useReferenceWording`, key `lv-studio:bezugswortlaut`), its parts the parts of a Positionsvorlage
 * (`TemplatePart`): text and named fields, never a typed notation. The OZ in it is a field that becomes the
 * link; it is never stored as a number.
 */
import { lvLayerOf } from '@lv-studio/core';
import type { TemplatePart } from '@lv-studio/list-lv';
import { longTextOf, type Position, type Project, textRefKeys, textRefTarget, textRefToken } from '@lv-studio/lv-model';
import type { ReferenceFinding, ReferenceProposal, ReferenceSettings } from '@lv-studio/lv-vergleich';
import { type RunReport, valuesOf, type Workflow } from '@lv-studio/workflow';
import { create } from 'zustand';
import { tagged } from './areas/typen.js';
import { mainLvRid } from './source-loaded.js';
import { useStore } from './store.js';

/** What „Bezugspositionen finden“ gives out on `findings`. */
export interface ReferencePayload {
  kind: 'bezugspositionen';
  proposals: ReferenceProposal[];
  /** Each proposal as a Befund: what the page's right side and the next block read. */
  findings: ReferenceFinding[];
  settings: ReferenceSettings;
}

/** The payload of the block at report id `rid` in the last run, or null when it did not run. */
export function referencePayloadOf(report: RunReport | null, rid: string): ReferencePayload | null {
  return tagged<ReferencePayload>(valuesOf(report?.outputs.get(rid), 'findings'), 'bezugspositionen')[0] ?? null;
}

/* ---------- the wording, an own setting of this browser ---------- */

/** The two fields of the wording, by their stored names. */
export const REFERENCE_FIELDS = { oz: 'oz', difference: 'jedoch' } as const;

export const REFERENCE_WORDING_KEY = 'lv-studio:bezugswortlaut';

/** „Ausführung wie Pos. [OZ], jedoch [Unterschied].“ */
export function defaultReferenceWording(): TemplatePart[] {
  return ['Ausführung wie Pos. ', { field: REFERENCE_FIELDS.oz }, ', jedoch ', { field: REFERENCE_FIELDS.difference }, '.'];
}

/** Why a wording cannot be used, or null: it must hold the OZ field, or the text would not refer. */
export function referenceWordingProblem(parts: readonly TemplatePart[]): string | null {
  return parts.some((p) => typeof p === 'object' && 'field' in p && p.field === REFERENCE_FIELDS.oz)
    ? null
    : 'Der Wortlaut braucht das Feld „OZ der Bezugsposition“, sonst verweist der Text nicht.';
}

function partOf(v: unknown): TemplatePart | null {
  if (typeof v === 'string') return v;
  if (v && typeof v === 'object' && 'field' in v && typeof (v as { field: unknown }).field === 'string') {
    const field = (v as { field: string }).field;
    return field === REFERENCE_FIELDS.oz || field === REFERENCE_FIELDS.difference ? { field } : null;
  }
  return null;
}

function storage(): Storage | null {
  try {
    return (globalThis as { localStorage?: Storage }).localStorage ?? null;
  } catch {
    return null;
  }
}

/** The wording kept in this browser, or the default when none is kept or it cannot be read. */
export function referenceWordingFromStorage(): TemplatePart[] {
  try {
    const text = storage()?.getItem(REFERENCE_WORDING_KEY);
    if (!text) return defaultReferenceWording();
    const parsed = JSON.parse(text) as { parts?: unknown };
    const parts = Array.isArray(parsed.parts) ? parsed.parts.map(partOf).filter((p): p is TemplatePart => p !== null) : [];
    return referenceWordingProblem(parts) === null ? parts : defaultReferenceWording();
  } catch {
    return defaultReferenceWording();
  }
}

export interface ReferenceWordingState {
  wording: TemplatePart[];
  /** Keep a wording in this browser; null when kept, else why not (it stays as it was). */
  setWording: (parts: readonly TemplatePart[]) => string | null;
  /** Back to „Ausführung wie Pos. [OZ], jedoch [Unterschied].“ */
  resetWording: () => void;
}

export const useReferenceWording = create<ReferenceWordingState>((set) => {
  const keep = (parts: TemplatePart[]) => {
    try {
      storage()?.setItem(REFERENCE_WORDING_KEY, JSON.stringify({ format: 'lvstudio-bezugswortlaut/1', parts }));
    } catch {
      // A full browser storage: the wording holds until the window closes.
    }
    set({ wording: parts });
  };
  return {
    wording: referenceWordingFromStorage(),
    setWording: (parts) => {
      const problem = referenceWordingProblem(parts);
      if (problem) return problem;
      keep([...parts]);
      return null;
    },
    resetWording: () => {
      try {
        storage()?.removeItem(REFERENCE_WORDING_KEY);
      } catch {
        // nothing kept
      }
      set({ wording: defaultReferenceWording() });
    },
  };
});

/** The long text a proposal becomes in this wording: the OZ field as the stored link, the difference in words. */
export function referenceTextFor(proposal: Pick<ReferenceProposal, 'targetKey' | 'difference'>, wording: readonly TemplatePart[]): string {
  return wording
    .map((p) =>
      typeof p === 'string'
        ? p
        : 'field' in p && p.field === REFERENCE_FIELDS.oz
          ? textRefToken(proposal.targetKey)
          : 'field' in p && p.field === REFERENCE_FIELDS.difference
            ? proposal.difference
            : '',
    )
    .join('');
}

/** What a proposal's text reads as now, for a preview: the OZ field as the target's OZ of the run. */
export function referencePreviewFor(
  proposal: Pick<ReferenceProposal, 'targetOz' | 'difference'>,
  wording: readonly TemplatePart[],
): string {
  return wording
    .map((p) =>
      typeof p === 'string'
        ? p
        : 'field' in p && p.field === REFERENCE_FIELDS.oz
          ? proposal.targetOz
          : 'field' in p && p.field === REFERENCE_FIELDS.difference
            ? proposal.difference
            : '',
    )
    .join('');
}

/* ---------- a proposal against the LV now ---------- */

/**
 * Where a proposal stands against the LV as the planner has it now: `offen` (as it was proposed),
 * `uebernommen` (its text refers to the target), `geaendert` (the text changed since the run: run again),
 * `fehlt` (one of the two positions is gone), `ohne-lv` (the LV came from a file, not from an LV block).
 */
export type ReferenceState = 'offen' | 'uebernommen' | 'geaendert' | 'fehlt' | 'ohne-lv';

/** The positions of the LV block `block` (a report id) as the planner has them now. */
function positionsOfLv(project: Project, workflow: Workflow, block: string): readonly Position[] | null {
  return lvLayerOf(project, block, mainLvRid(workflow))?.positions ?? null;
}

export function referenceStateOf(project: Project | null, workflow: Workflow, proposal: ReferenceProposal): ReferenceState {
  if (!proposal.lvBlock || !project) return 'ohne-lv';
  const positions = positionsOfLv(project, workflow, proposal.lvBlock);
  if (!positions) return 'fehlt';
  const p = positions.find((x) => x.key === proposal.key && !x.flags.isRemoved);
  if (!p || !textRefTarget(proposal.targetKey, positions)) return 'fehlt';
  const text = longTextOf(p);
  if (textRefKeys(text).includes(proposal.targetKey)) return 'uebernommen';
  return text === proposal.longText ? 'offen' : 'geaendert';
}

export type ReferenceResult = { ok: true; text: string } | { ok: false; grund: string };

const REFUSAL: Record<Exclude<ReferenceState, 'offen' | 'uebernommen'>, string> = {
  geaendert: 'Der Langtext hat sich seit dem Lauf geändert: erst aktualisieren, dann übernehmen.',
  fehlt: 'Eine der beiden Positionen steht nicht mehr im LV: erst aktualisieren.',
  'ohne-lv': 'Dieses LV kommt aus einer Datei, nicht aus einem LV-Baustein des Projekts: übernehmen geht nur dort.',
};

/** Work in the LV of `block` for one edit, then stand where the planner stood before. */
function inLv(block: string, edit: () => void): void {
  const s = useStore.getState();
  const main = mainLvRid(s.workflow);
  const before = s.project?.lvHeld?.block ?? null;
  const want = block === main ? null : block;
  if (before !== want) s.holdLv(want);
  edit();
  if (before !== want) useStore.getState().holdLv(before);
}

function proposalAt(rid: string, id: string): ReferenceProposal | null {
  return referencePayloadOf(useStore.getState().runReport, rid)?.proposals.find((p) => p.id === id) ?? null;
}

/**
 * Adopt one proposal of the block at `rid`: the position's long text becomes the wording with the link to the
 * target, as a manual value with its reason (where it came from) and one undo step, in the LV block the
 * proposal came from. Nothing else changes.
 */
export function adoptReference(rid: string, id: string, wording: readonly TemplatePart[] = useReferenceWording.getState().wording): ReferenceResult {
  const s = useStore.getState();
  const proposal = proposalAt(rid, id);
  if (!proposal) return { ok: false, grund: 'Diesen Vorschlag gibt es nicht mehr: den Baustein neu laufen lassen.' };
  const state = referenceStateOf(s.project, s.workflow, proposal);
  if (state === 'uebernommen') return { ok: false, grund: `${proposal.oz} verweist schon auf ${proposal.targetOz}.` };
  if (state !== 'offen') return { ok: false, grund: REFUSAL[state] };
  const problem = referenceWordingProblem(wording);
  if (problem) return { ok: false, grund: problem };
  const text = referenceTextFor(proposal, wording);
  inLv(proposal.lvBlock as string, () => {
    const st = useStore.getState();
    st.requestUnlock({ positionKey: proposal.key, field: 'longText' });
    st.applyManualValue(text, `Bezugsposition übernommen aus „Bezugspositionen finden“ (${rid}): wie ${proposal.targetOz}`);
  });
  return { ok: true, text: `${proposal.oz} verweist jetzt auf ${proposal.targetOz}.` };
}

/**
 * Take an adopted proposal back: the long text it had when the proposal was made, as the planner's value
 * again (or the source value, when it was that). Only while the text still is the adopted one.
 */
export function undoReference(rid: string, id: string): ReferenceResult {
  const s = useStore.getState();
  const proposal = proposalAt(rid, id);
  if (!proposal) return { ok: false, grund: 'Diesen Vorschlag gibt es nicht mehr: den Baustein neu laufen lassen.' };
  if (referenceStateOf(s.project, s.workflow, proposal) !== 'uebernommen')
    return { ok: false, grund: `${proposal.oz} verweist nicht auf ${proposal.targetOz}: nichts zurückzunehmen.` };
  inLv(proposal.lvBlock as string, () => {
    const st = useStore.getState();
    const p = st.project?.positions.find((x) => x.key === proposal.key);
    if (p && p.source.longText === proposal.longText) {
      st.resetValue(proposal.key, 'longText');
      return;
    }
    st.requestUnlock({ positionKey: proposal.key, field: 'longText' });
    st.applyManualValue(proposal.longText, `Bezugsposition zurückgenommen (${rid})`);
  });
  return { ok: true, text: `${proposal.oz} ist wieder ausgeschrieben.` };
}
