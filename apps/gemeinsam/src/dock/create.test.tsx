// @vitest-environment jsdom
import { useStore } from '@lv-studio/app-state';
import { addBlock, emptyWorkflow } from '@lv-studio/workflow';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type Port, CreateDialog } from './create.js';
import { DesignFrame } from '../controls/design.js';
import { setMotor } from '../motor.js';
import { BARE } from '../controls/test-design.js';
import { TEXTS } from '../texts.js';

const t = TEXTS.create;
let said: string[] = [];

beforeEach(() => {
  said = [];
  setMotor({
    reportMessage: (x) => said.push(x),
    recalculate: async () => undefined,
    projectEnsure: () => undefined,
    openProjectFile: async () => undefined,
    lvChanged: () => undefined,
    fileQuestions: () => undefined,
  });
  const { workflow, instance } = addBlock(emptyWorkflow('Test'), 'liste');
  useStore.setState({ workflow });
  void instance;
});
afterEach(() => {
  cleanup();
});

const room = () => useStore.getState().workflow.blocks[0]?.id as string;
const renderWith = (from?: string, port: Port = from ? { from } : {}) => {
  let to = false;
  render(
    <DesignFrame value={{ ...BARE, services: { ...BARE.services, reportMessage: (x) => said.push(x) } }}>
      <CreateDialog port={port} onClose={() => (to = true)} />
    </DesignFrame>,
  );
  return () => to;
};

describe('the create dialog of the Baukasten (0058)', () => {
  it('„in Vorbereitung“: italic grey and never choosable, one line above, the description in the foot; „passt nicht“ stays apart', async () => {
    renderWith();
    const morph = document.querySelector('[data-kandidat="lv-morph"]') as HTMLElement;
    expect(morph.hasAttribute('data-vorbereitung')).toBe(true);
    expect(morph.getAttribute('data-passt')).toBe('nein');
    expect(morph.getAttribute('aria-label')).toBe(t.inPreparationOf('LV-Morph'));
    expect(document.querySelector('[data-vorbereitung-zeile]')?.textContent).toBe(t.preparingLine);
    fireEvent.mouseOver(morph);
    expect(document.querySelector('[data-create-sentence]')?.textContent).toContain('umbauen');
    await act(async () => {
      fireEvent.click(morph);
    });
    expect(useStore.getState().workflow.blocks.some((x) => x.definition === 'lv-morph')).toBe(false);
    // A block that can be used carries no mark „in Vorbereitung“.
    expect(document.querySelector('[data-kandidat="liste"]')?.hasAttribute('data-vorbereitung')).toBe(false);
  });

  it('from an output: only blocks taking what it gives are choosable; the others say why', () => {
    renderWith(room());
    const areas = document.querySelector('[data-kandidat="flaechengewerke"]') as HTMLElement;
    expect(areas.getAttribute('data-passt')).toBe('ja');
    const preliminaryNotes = document.querySelector('[data-kandidat="vorbemerkungen"]') as HTMLElement;
    expect(preliminaryNotes.getAttribute('data-passt')).toBe('nein');
    expect(preliminaryNotes.getAttribute('aria-disabled')).toBe('true');
    expect(preliminaryNotes.getAttribute('aria-label')).toContain('nimmt nichts entgegen');
    // The reason also stands in the foot once the block is pointed at.
    fireEvent.mouseOver(preliminaryNotes);
    expect(document.querySelector('[data-create-sentence]')?.textContent).toContain('nimmt nichts entgegen');
    expect(document.querySelector('[data-create-filter]')?.textContent).toBe(t.onlyWithInput('Liste'));
  });

  it('a column per family with „KÜRZEL Name"; typing searches name, Kürzel and family', () => {
    renderWith(room());
    const columns = [...document.querySelectorAll('[data-create-column]')].map((x) => x.getAttribute('data-create-column'));
    expect(columns).toContain('TXT');
    expect(columns).toContain('POS');
    const flg = document.querySelector('[data-kandidat="flaechengewerke"]') as HTMLElement;
    expect(flg.closest('[data-create-column]')?.getAttribute('data-create-column')).toBe('POS');
    expect(flg.querySelector('[data-code]')?.textContent).toBe('FLG');
    fireEvent.mouseOver(flg);
    expect(document.querySelector('[data-create-sentence]')?.textContent).toMatch(/^FLG · Flächengewerke – .* · ein: Liste/);
    fireEvent.change(screen.getByLabelText(t.search), { target: { value: 'fläche' } });
    const ids = [...document.querySelectorAll('[data-kandidat]')].map((x) => x.getAttribute('data-kandidat'));
    expect(ids).toContain('flaechengewerke');
    expect(ids).not.toContain('vorbemerkungen');
    fireEvent.change(screen.getByLabelText(t.search), { target: { value: 'mch' } });
    expect([...document.querySelectorAll('[data-kandidat]')].map((x) => x.getAttribute('data-kandidat'))).toEqual(['mengencheck']);
  });

  it('the arrow keys move through the fitting blocks of the columns', () => {
    renderWith();
    const first = document.querySelector('[data-kandidat][data-passt="ja"]') as HTMLElement;
    first.focus();
    fireEvent.keyDown(first, { key: 'ArrowDown' });
    const second = document.activeElement as HTMLElement;
    expect(second.getAttribute('data-kandidat')).not.toBe(first.getAttribute('data-kandidat'));
    expect(second.closest('[data-create-column]')).toBe(first.closest('[data-create-column]'));
    fireEvent.keyDown(second, { key: 'ArrowRight' });
    expect((document.activeElement as HTMLElement).closest('[data-create-column]')).not.toBe(first.closest('[data-create-column]'));
  });

  it('choosing places the block and wires it to the output it was opened from', async () => {
    const to = renderWith(room());
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: t.insertOf('Flächengewerke') }));
    });
    const wf = useStore.getState().workflow;
    const fresh = wf.blocks.find((b) => b.definition === 'flaechengewerke');
    expect(wf.connections).toContainEqual({ from: room(), to: fresh?.id, fromPort: 'list', toPort: 'list' });
    expect(to()).toBe(true);
  });

  it('from an input of one kind: only blocks giving that kind fit, and the new block is wired on it', async () => {
    let wf = addBlock(useStore.getState().workflow, 'flaechengewerke').workflow;
    useStore.setState({ workflow: wf });
    const target = wf.blocks.find((b) => b.definition === 'flaechengewerke')?.id as string;
    const to = renderWith(undefined, { to: target, port: 'list' });
    // Vorbemerkungen give a text, not a list: greyed with the reason.
    expect(document.querySelector('[data-kandidat="vorbemerkungen"]')?.getAttribute('data-passt')).toBe('nein');
    expect(document.querySelector('[data-kandidat="liste"]')?.getAttribute('data-passt')).toBe('ja');
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: t.insertOf('Liste') }));
    });
    wf = useStore.getState().workflow;
    const fresh = wf.blocks.find((b) => b.definition === 'liste' && b.id !== room())?.id;
    expect(fresh).toBeTruthy();
    expect(wf.connections).toContainEqual({ from: fresh, to: target, fromPort: 'list', toPort: 'list' });
    expect(to()).toBe(true);
  });

  it('one build (0065): a former Plus block is offered without a Plus reason', () => {
    renderWith();
    const check = document.querySelector('[data-kandidat="bim-pruefung"]') as HTMLElement;
    expect(check).toBeTruthy();
    expect(check.textContent).not.toContain('LV-Studio Plus');
  });
});
