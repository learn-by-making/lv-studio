// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { useStore } from '@lv-studio/app-state';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RULE_DEFS } from './ableitung.js';
import { type Design, DesignFrame } from '../controls/design.js';
import { ensureBlock, type MotorServices } from '../motor.js';
import { ExportView, ProjectView, PresetsView, SourcesView } from './project-pages.js';
import { BARE } from '../controls/test-design.js';
import { TEXTS } from '../texts.js';

const t = TEXTS.projectPages;
const motor: MotorServices = {
  reportMessage: () => {},
  recalculate: async () => {},
  projectEnsure: () => {},
  openProjectFile: async () => {},
  lvChanged: () => {},
  fileQuestions: () => {},
};
const G: Design = { ...BARE, motor };
const renderWith = (part: ReactNode) => render(<DesignFrame value={G}>{part}</DesignFrame>);

beforeEach(() => useStore.getState().newProject());
afterEach(() => cleanup());

describe('the project pages as shared parts (0055)', () => {
  it('Projekt lists what is missing for each output, and a typed field goes into the project', () => {
    renderWith(<ProjectView />);
    const missing = document.querySelectorAll('[data-projekt-fehlt]');
    expect(missing.length).toBeGreaterThan(0);
    expect((missing[0] as HTMLElement).textContent).toMatch(/Angaben? fehlt für/);
    fireEvent.change(screen.getByLabelText(t.project.name), { target: { value: 'Bürohaus Lindenhof' } });
    expect(useStore.getState().project?.name).toBe('Bürohaus Lindenhof');
  });

  it('a missing source asks for a file without the word „fehlt“ before it', () => {
    ensureBlock('raumliste');
    renderWith(<SourcesView />);
    const missing = document.querySelector('[data-quelle-fehlt]') as HTMLElement;
    // Missing in a word; that a file can be dropped is the tooltip of „Quelle wählen“ (NF8b).
    expect(missing.textContent?.startsWith(t.sources.missing)).toBe(true);
    expect(missing.textContent).not.toContain(t.sources.dropHere);
    expect(missing.querySelector(`[title="${t.sources.dropHere}"]`)).toBeTruthy();
  });

  it('a rule value is typed the German way, stays unconfirmed, and is confirmed through the part', async () => {
    ensureBlock('flaechengewerke');
    renderWith(<PresetsView />);
    const { key, rule } = RULE_DEFS(useStore.getState().settings.rules)[0] as ReturnType<typeof RULE_DEFS>[number];
    // Two rules may share a wording (wall and ceiling); the row is the rule's own.
    const row = document.querySelector(`[data-regeln] [data-oz="${key}"]`) as HTMLElement;
    const field = within(row).getByLabelText(rule.label) as HTMLInputElement;
    await act(async () => {
      fireEvent.change(field, { target: { value: '0,5' } });
      fireEvent.blur(field);
    });
    expect(useStore.getState().settings.rules[key]).toMatchObject({ value: 0.5, confirmed: false });
    expect(within(row).getByText(t.presets.toConfirm)).toBeTruthy();
    await act(async () => {
      within(row).getByRole('button', { name: `${t.presets.confirm}: ${rule.label}` }).click();
    });
    expect(useStore.getState().settings.rules[key]?.confirmed).toBe(true);
    // Emptied is „not applied", never 0.
    await act(async () => {
      fireEvent.change(field, { target: { value: '' } });
      fireEvent.blur(field);
    });
    expect(useStore.getState().settings.rules[key]?.value).toBeNull();
  });

  it('Export without positions cannot export; `only` limits the formats', () => {
    renderWith(<ExportView only={['pdf', 'pdfp']} />);
    const button = screen.getByRole('button', { name: t.export.button }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(screen.getByText(/^0 Positionen · Summe netto/)).toBeTruthy();
    // `only` limits the formats, and the first one offered is the one chosen.
    const choice = screen.getByLabelText(t.export.format) as HTMLSelectElement;
    expect([...choice.options].map((o) => o.value)).toEqual(['pdf', 'pdfp']);
    expect(choice.value).toBe('pdf');
    expect(screen.getByText(t.export.noOutputs)).toBeTruthy();
  });

  it('offers GAEB X81 (Leistungsbeschreibung, ohne Preise) and writes it as .x81 without prices', async () => {
    await useStore.getState().startDemo();
    const created: Blob[] = [];
    Object.assign(URL, {
      createObjectURL: vi.fn((blob: Blob) => {
        created.push(blob);
        return 'blob:test';
      }),
      revokeObjectURL: vi.fn(),
    });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    renderWith(<ExportView />);
    const choice = screen.getByLabelText(t.export.format) as HTMLSelectElement;
    const x81 = [...choice.options].find((o) => o.value === 'x81');
    expect(x81?.textContent).toBe('GAEB DA XML X81 · Leistungsbeschreibung, ohne Preise');
    fireEvent.change(choice, { target: { value: 'x81' } });
    // What was checked of GAEB is the tooltip of „Exportieren“, no sentence on the surface (NF8b).
    expect(screen.queryByText(t.export.unvalidated)).toBeNull();
    expect(screen.getByTitle(t.export.unvalidated)).toBeTruthy();
    await act(async () => {
      screen.getByRole('button', { name: t.export.button }).click();
    });
    await waitFor(() => expect(useStore.getState().project?.outputs.length).toBe(1));
    const out = useStore.getState().project?.outputs[0];
    expect(out?.kind).toBe('x81');
    expect(out?.fileName).toMatch(/\.x81$/);
    const xml = (await created[created.length - 1]?.text()) ?? '';
    expect(xml).toContain('<DP>81</DP>');
    expect(xml).not.toContain('<UP>');
    click.mockRestore();
  });

  it('lists X84 and X86 as planned with their reason, not choosable, only where GAEB is offered', () => {
    renderWith(<ExportView />);
    const choice = screen.getByLabelText(t.export.format) as HTMLSelectElement;
    const planned = [...choice.options].filter((o) => o.value === 'x84' || o.value === 'x86');
    expect(planned.map((o) => o.textContent)).toEqual([
      t.export.formatPlanned('GAEB DA XML X84', t.export.plannedReason.x84 ?? ''),
      t.export.formatPlanned('GAEB DA XML X86', t.export.plannedReason.x86 ?? ''),
    ]);
    expect(planned.every((o) => o.disabled)).toBe(true);
    fireEvent.change(choice, { target: { value: 'x84' } });
    expect(choice.value).toBe('x83');
    cleanup();
    renderWith(<ExportView only={['pdf', 'pdfp']} />);
    const pdf = screen.getByLabelText(t.export.format) as HTMLSelectElement;
    expect([...pdf.options].map((o) => o.value)).toEqual(['pdf', 'pdfp']);
  });

  it('„Trotzdem exportieren“ holds for one export only: after it the tick is off again', async () => {
    await useStore.getState().startDemo();
    const project = useStore.getState().project;
    if (!project) throw new Error('kein Projekt');
    const first = project.positions[0];
    if (!first) throw new Error('keine Position');
    useStore.setState({ project: { ...project, positions: [{ ...first, quantityMissing: true }, ...project.positions.slice(1)] } });
    Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:test'), revokeObjectURL: vi.fn() });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    renderWith(<ExportView />);
    const button = screen.getByRole('button', { name: t.export.button }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    const tick = screen.getByLabelText(t.export.allowMissingQuantity) as HTMLInputElement;
    fireEvent.click(tick);
    expect(tick.checked).toBe(true);
    expect(button.disabled).toBe(false);
    await act(async () => {
      button.click();
    });
    await waitFor(() => expect(useStore.getState().project?.outputs.length).toBe(1));
    await waitFor(() => expect((screen.getByLabelText(t.export.allowMissingQuantity) as HTMLInputElement).checked).toBe(false));
    expect((screen.getByRole('button', { name: t.export.button }) as HTMLButtonElement).disabled).toBe(true);
    click.mockRestore();
  });

  it('positions on different levels: ▲ and the sentence above the export, and the GAEB file is still written (NE1b.3)', async () => {
    await useStore.getState().startDemo();
    const st = useStore.getState;
    const project = st().project;
    const holding = project?.titles.filter((x) => project.positions.some((p) => p.title === x.key && !p.flags.isRemoved)) ?? [];
    expect(holding.length).toBeGreaterThan(1);
    Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:test'), revokeObjectURL: vi.fn() });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    renderWith(<ExportView />);
    expect(document.querySelector('[data-uneven-outline]')).toBeNull();
    act(() => {
      expect(st().insertTitle(0, 'EG', (holding[0] as { key: string }).key).ok).toBe(true);
    });
    expect(document.querySelector('[data-uneven-outline]')?.textContent).toMatch(/^▲ Die Gliederung ist nicht überall gleich tief: /);
    const button = screen.getByRole('button', { name: t.export.button }) as HTMLButtonElement;
    expect(button.disabled).toBe(false);
    await act(async () => {
      button.click();
    });
    await waitFor(() => expect(st().project?.outputs.length).toBe(1));
    click.mockRestore();
  });
});
