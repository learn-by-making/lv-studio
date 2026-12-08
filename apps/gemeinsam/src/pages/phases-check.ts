/**
 * Test helper (for the layouts' tests only, never imported by app code): drives „Phasen
 * bearbeiten“ in a rendered layout — anlegen, umbenennen, verschieben, a full
 * phase that cannot be removed and says why, an empty one that can. It finds the controls by
 * their `data-` marks, so the layout's own words and voice do not matter. Returns what failed, in
 * words; empty is good. `checkPhasesAssignment` does the same for putting a workflow into a
 * phase and for the phase names in the layout's own navigation.
 */
import { useStack } from '@lv-studio/app-state';
import { phaseIdOfTrack, phaseLockOf, phasesOf, type Track } from '@lv-studio/stapel';
import { act, fireEvent } from '@testing-library/react';

export interface PhasesCheck {
  /** Open „Phasen bearbeiten“ the way the layout offers it (where it shows the phases). */
  open: () => Promise<void>;
  wait?: () => Promise<void>;
}

const ids = () => {
  const s = useStack.getState().stack;
  return s ? phasesOf(s).map((p) => p.id) : [];
};

function click(el: Element | null): void {
  act(() => void fireEvent.click(el as Element));
}

export async function editCheckPhases({ open, wait }: PhasesCheck): Promise<string[]> {
  const missing: string[] = [];
  const pause = wait ?? (async () => undefined);
  await open();
  await pause();
  const part = document.querySelector('[data-phasen-bearbeiten]');
  if (!part) return ['„Phasen bearbeiten“ ist nicht zu sehen'];
  const before = ids();
  if (before.length === 0) return ['keine Phasen im Projekt'];

  // anlegen
  const field = part.querySelector('[data-phase-neu] input') as HTMLInputElement | null;
  if (!field) return ['kein Feld für den Namen einer neuen Phase'];
  act(() => void fireEvent.change(field, { target: { value: 'Bauüberwachung' } }));
  click(part.querySelector('[data-phase-anlegen]'));
  await pause();
  if (!ids().includes('bauueberwachung')) missing.push('anlegen');

  // umbenennen: the name field of the new phase
  const name = [...document.querySelectorAll('[data-phasen-bearbeiten] input')].find((i) => (i as HTMLInputElement).value === 'Bauüberwachung') as
    | HTMLInputElement
    | undefined;
  if (name) {
    act(() => void fireEvent.change(name, { target: { value: 'Bauleitung' } }));
    act(() => void fireEvent.blur(name));
    await pause();
  }
  const fresh = useStack.getState().stack?.phases.find((p) => p.id === 'bauueberwachung');
  if (fresh?.name !== 'Bauleitung') missing.push('umbenennen');

  // verschieben: one place up
  click(document.querySelector('[data-phase-hoch="bauueberwachung"]'));
  await pause();
  const after = ids();
  if (after.indexOf('bauueberwachung') !== after.length - 2) missing.push('verschieben');

  // a phase with workflows: the button is off and the reason is written beside it
  const full = before.find((id) => document.querySelector(`[data-phase-gesperrt="${id}"]`));
  const button = full ? (document.querySelector(`[data-phase-entfernen="${full}"]`) as HTMLButtonElement | null) : null;
  if (!full || !button?.disabled || !document.querySelector(`[data-phase-gesperrt="${full}"]`)?.textContent?.includes('enthält')) {
    missing.push('volle Phase gesperrt mit Grund');
  }

  // entfernen: the empty new phase
  const remove = document.querySelector('[data-phase-entfernen="bauueberwachung"]') as HTMLButtonElement | null;
  if (remove?.disabled) missing.push('leere Phase entfernbar');
  click(remove);
  await pause();
  if (ids().includes('bauueberwachung')) missing.push('entfernen');

  const log = useStack.getState().stack?.log.map((l) => l.what) ?? [];
  for (const row of ['Phase „Bauüberwachung“ angelegt', 'Phase „Bauüberwachung“ umbenannt in „Bauleitung“', 'Phase „Bauleitung“ entfernt']) {
    if (!log.includes(row)) missing.push(`Protokoll: ${row}`);
  }
  return missing;
}

export interface AssignmentCheck extends PhasesCheck {
  /** The layout shows this name for the phase where it shows the phases (switch, tabs, column heads). */
  showsName: (id: string, name: string) => boolean;
  /** The layout shows the phase, marked as empty. */
  showsEmpty: (id: string) => boolean;
  /** The layout shows the workflow (by its kind) under this phase. */
  showsWorkflowIn: (id: string, track: Track) => boolean;
}

/**
 * Rename the open workflow's phase and see the name in the layout, add a phase and
 * see it „leer“; a locked workflow (the open LV-Erstellung) offers no choice and says „gesperrt“; put
 * the first workflow that can move into the new phase through „Phase: [Auswahl]“ and see it there.
 */
export async function checkPhasesAssignment({ open, wait, showsName, showsEmpty, showsWorkflowIn }: AssignmentCheck): Promise<string[]> {
  const missing: string[] = [];
  const pause = wait ?? (async () => undefined);
  const trackNow = () => {
    const s = useStack.getState();
    return s.stack?.tracks.find((x) => x.id === s.activeTrack);
  };
  await open();
  await pause();
  const track = trackNow();
  if (!track) return ['kein offener Workflow'];
  const phaseId = phaseIdOfTrack(track);
  const old = phasesOf(useStack.getState().stack ?? { phases: [] }).find((p) => p.id === phaseId)?.name ?? '';

  // umbenennen → the name in the layout
  const name = [...document.querySelectorAll('[data-phasen-bearbeiten] input')].find((i) => (i as HTMLInputElement).value === old) as HTMLInputElement | undefined;
  if (!name) return [`kein Namensfeld für „${old}“`];
  act(() => void fireEvent.change(name, { target: { value: 'Ausschreibung' } }));
  act(() => void fireEvent.blur(name));
  await pause();
  if (!showsName(phaseId, 'Ausschreibung')) missing.push('umbenannte Phase im Schalter/Reiter');

  // anlegen → shown „leer“
  const field = document.querySelector('[data-phasen-bearbeiten] [data-phase-neu] input') as HTMLInputElement | null;
  if (!field) return [...missing, 'kein Feld für eine neue Phase'];
  act(() => void fireEvent.change(field, { target: { value: 'Kostenschätzung' } }));
  click(document.querySelector('[data-phasen-bearbeiten] [data-phase-anlegen]'));
  await pause();
  if (!ids().includes('kostenschaetzung')) return [...missing, 'anlegen'];
  if (!showsEmpty('kostenschaetzung')) missing.push('neue Phase „leer“ zu sehen');

  // locked → no choice, the word and the reason
  const listed = () => [...document.querySelectorAll('[data-workflow-phase]')].map((e) => e.getAttribute('data-workflow-phase') as string);
  const tracksNow = () => useStack.getState().stack?.tracks ?? [];
  for (const id of listed()) {
    const t = tracksNow().find((x) => x.id === id);
    const cell = document.querySelector(`[data-workflow-phase="${id}"]`);
    if (!t || phaseLockOf(t) === null) continue;
    if (cell?.querySelector('select') || !cell?.hasAttribute('data-phase-locked') || !cell.getAttribute('title')) missing.push(`gesperrter Workflow „${t.name}“ ohne Auswahl, mit Grund`);
  }

  // zuordnen → the first workflow that can move, in the new phase
  const movable = listed()
    .map((id) => tracksNow().find((x) => x.id === id))
    .find((t): t is Track => !!t && phaseLockOf(t) === null);
  if (!movable) return [...missing, 'kein Workflow, der sich zuordnen lässt'];
  const choice = document.querySelector(`[data-workflow-phase="${movable.id}"] select`) as HTMLSelectElement | null;
  if (!choice) return [...missing, 'keine Auswahl „Phase“ am Workflow'];
  act(() => void fireEvent.change(choice, { target: { value: 'kostenschaetzung' } }));
  await pause();
  const after = tracksNow().find((x) => x.id === movable.id) ?? movable;
  if (phaseIdOfTrack(after) !== 'kostenschaetzung') missing.push('zuordnen');
  else {
    if (!showsWorkflowIn('kostenschaetzung', after)) missing.push('Workflow in der neuen Phase zu sehen');
    if (showsEmpty('kostenschaetzung')) missing.push('Phase mit Workflow nicht mehr „leer“');
  }
  const log = useStack.getState().stack?.log.map((l) => l.what) ?? [];
  if (!log.some((l) => l.includes('der Phase „Kostenschätzung“ zugeordnet'))) missing.push('Protokoll: zugeordnet');
  return missing;
}
