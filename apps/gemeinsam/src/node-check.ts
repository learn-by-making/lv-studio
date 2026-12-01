/**
 * Test helper (for the layouts' tests only, never imported by app code): drives the node in a
 * rendered Baukasten graph — a node whose input is not wired shows ⊗ with its reason in words,
 * the ⊗ opens the parameter window on „i", Escape closes it, a click on a node opens it on
 * „Einstellungen" with its file button, „?" shows what the block does, and a block that waits on
 * one before it shows ! . Finds everything by `data-` marks, so the layout's words do not matter.
 * Returns what failed, in words; empty is good.
 */
import { useStore } from '@lv-studio/app-state';
import { addBlock, blockById, workflowAtPath, changeWorkflowAtPath } from '@lv-studio/workflow';
import { act, fireEvent } from '@testing-library/react';

export interface NodeCheck {
  /** Show the graph the way the layout offers it. */
  open: () => Promise<void>;
  wait?: () => Promise<void>;
}

const node = (id: string) => document.querySelector(`[data-node="${id}"]`) as HTMLElement | null;

/** A click on a node the way a graph takes it: press and let go without moving. */
export function clickNode(id: string): void {
  const el = node(id);
  if (!el) return;
  act(() => {
    fireEvent.pointerDown(el, { clientX: 5, clientY: 5, button: 0 });
    window.dispatchEvent(new MouseEvent('pointerup', { clientX: 5, clientY: 5 }));
  });
}

export async function checkNode({ open, wait }: NodeCheck): Promise<string[]> {
  const missing: string[] = [];
  const pause = wait ?? (async () => undefined);
  await open();
  await pause();
  if (!document.querySelector('[data-node]')) return ['kein Graph mit Knoten zu sehen'];

  // A check with nothing wired into it: ⊗, red border, the reason in words.
  let fresh = '';
  act(() => {
    const s = useStore.getState();
    const wf = changeWorkflowAtPath(s.workflow, s.kitPath, (w) => {
      const r = addBlock(w, 'mengencheck');
      fresh = r.instance.id;
      return r.workflow;
    });
    useStore.setState({ workflow: wf });
  });
  await pause();
  const n = node(fresh);
  if (!n) return ['der neue Knoten erscheint nicht im Graph'];
  if (n.getAttribute('data-zustand') !== 'fehler') missing.push(`Knoten ohne Eingang: data-zustand „${n.getAttribute('data-zustand')}“ statt „fehler“`);
  const x = n.querySelector('[data-knoten-zeichen="fehler"]') as HTMLElement | null;
  if (!x) return [...missing, 'kein ⊗ am Knoten ohne Eingang'];
  if (x.textContent !== '⊗') missing.push(`das Zeichen ist „${x.textContent}“ statt ⊗`);
  if (!/fehlt/i.test(x.getAttribute('aria-label') ?? '') || !/eingang/i.test(x.getAttribute('aria-label') ?? '')) {
    missing.push(`⊗ sagt in Worten nicht, was fehlt: „${x.getAttribute('aria-label')}“`);
  }

  // ⊗ opens the window on „i", with the reason.
  act(() => void fireEvent.click(x));
  await pause();
  const panel = document.querySelector(`[data-knoten-parameter="${fresh}"]`) as HTMLElement | null;
  if (!panel) return [...missing, 'Klick aufs ⊗ öffnet kein Parameterfenster'];
  if (!panel.querySelector('[data-kp-inhalt="info"] [data-kp-fehler]')) missing.push('das Fenster zeigt nach dem ⊗ nicht „i“ mit dem Fehler');
  else if (!/nicht verbunden/i.test(panel.querySelector('[data-kp-fehler]')?.textContent ?? '')) missing.push('der Fehlertext nennt den fehlenden Eingang nicht');

  // Escape closes it.
  act(() => void fireEvent.keyDown(panel, { key: 'Escape' }));
  await pause();
  if (document.querySelector('[data-knoten-parameter]')) missing.push('Escape schließt das Parameterfenster nicht');

  // Wired (output of the LV, then the check's input): the ⊗ goes.
  const lvId = workflowAtPath(useStore.getState().workflow, useStore.getState().kitPath).blocks.find((b) => b.definition === 'lv')?.id;
  const from = lvId ? document.querySelector(`[data-port-out="${lvId}"][data-kind="lv"]`) : null;
  const on = document.querySelector(`[data-port-in="${fresh}"][data-kind="lv"]`);
  if (!from || !on) missing.push('kein LV-Ausgang oder kein LV-Eingang am Prüfknoten');
  else {
    act(() => void fireEvent.click(from));
    act(() => void fireEvent.click(on));
    for (let i = 0; i < 20 && node(fresh)?.getAttribute('data-zustand') === 'fehler'; i++) await pause();
    if (node(fresh)?.querySelector('[data-knoten-zeichen="fehler"]')) missing.push('nach dem Verbinden steht das ⊗ noch');
  }

  // A click on the room list opens it on „Einstellungen", with the file button.
  const level = () => workflowAtPath(useStore.getState().workflow, useStore.getState().kitPath);
  const room = level().blocks.find((b) => b.definition === 'raumliste')?.id;
  if (!room) return [...missing, 'keine Raumliste im Workflow'];
  clickNode(room);
  await pause();
  const f2 = document.querySelector(`[data-knoten-parameter="${room}"]`) as HTMLElement | null;
  if (!f2) return [...missing, 'Klick auf einen Knoten öffnet keine Parameter'];
  if (!f2.querySelector('[data-kp-inhalt="einstellungen"]')) missing.push('die Parameter öffnen nicht auf „Einstellungen“');
  if (!f2.querySelector('[data-kp-datei-laden="raumliste"]')) missing.push('kein „Datei laden“ bei der Raumliste');
  if (!f2.querySelector('[data-kp-kopf]')?.textContent?.includes(blockById('raumliste')?.name ?? '?')) missing.push('der Kopf nennt den Baustein nicht');

  // „?" shows what the block does.
  act(() => void fireEvent.click(f2.querySelector('[data-kp-kopfknopf="hilfe"]') as HTMLElement));
  await pause();
  const description = blockById('raumliste')?.description ?? '';
  if (!document.querySelector('[data-kp-hilfe-text]')?.textContent?.includes(description.slice(0, 30))) missing.push('„?“ zeigt die Beschreibung des Bausteins nicht');

  // „Allgemein": name and remove.
  act(() => void fireEvent.click(document.querySelector('[data-kp-tab="allgemein"]') as HTMLElement));
  await pause();
  if (!document.querySelector('[data-kp-entfernen]')) missing.push('„Allgemein“ zeigt kein „aus dem Workflow nehmen“');

  // A block that waits on one before it: ◌ and its words (formerly !).
  const lv = level().blocks.find((b) => b.definition === 'lv')?.id;
  if (lv) {
    act(() => {
      const r = useStore.getState().runReport ?? { ran: [], skipped: [], outputs: new Map(), cyclic: false };
      const path = useStore.getState().kitPath;
      const rid = [...path, lv].join('/');
      useStore.setState({
        runReport: { ...r, ran: r.ran.filter((x) => x !== rid), skipped: [...r.skipped, { id: rid, label: 'LV', reason: 'Davor lief etwas nicht.', upstream: true }] },
      });
    });
    await pause();
    const w = node(lv)?.querySelector('[data-knoten-zeichen="wartet"]');
    if (!w) missing.push('kein ◌ am Knoten, der auf einen davor wartet');
    else if (w.textContent !== '◌' || !/wartet/i.test(w.getAttribute('aria-label') ?? '')) missing.push(`◌ sagt in Worten nicht, worauf er wartet: „${w.getAttribute('aria-label')}“`);
    if (node(lv)?.getAttribute('data-zustand') !== 'wartet') missing.push('der wartende Knoten hat nicht data-zustand „wartet“');
  } else missing.push('kein LV-Baustein im Workflow');
  return missing;
}
