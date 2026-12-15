// @vitest-environment jsdom
/**
 * The page of „Bezugspositionen finden“ by the rule (NE11.3) on the demo (fictional): the step „Vorschläge“, the
 * settings and the proposals left with „Übernehmen“, the Befunde right; a click adopts one proposal, said in a
 * word. And the own setting „Wortlaut einer Bezugsposition“ (NE11.4): an editor with the fields as chips.
 */
import 'fake-indexeddb/auto';
import { useStack, useStore } from '@lv-studio/app-state';
import { longTextOf, type Position, textRefKeys } from '@lv-studio/lv-model';
import { connect } from '@lv-studio/workflow';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { DesignFrame } from '../controls/design.js';
import { BARE } from '../controls/test-design.js';
import { resetBlockSteps } from '../dock/block-steps.js';
import { OwnSettings } from '../own-settings/own-settings.js';
import { SharedPage } from '../pages.js';

const s = () => useStore.getState();
const BUCHE = 'Sockelleiste aus Buche massiv, 60 x 16 mm, geschliffen, mit Montagekleber auf die Wand geklebt (fiktiv).';
const EICHE = 'Sockelleiste aus Eiche massiv, 60 x 16 mm, geschliffen, mit Montagekleber auf die Wand geklebt (fiktiv).';
let referring: Position;

beforeAll(async () => {
  useStack.setState({ stack: null, activeTrack: null, activeTrade: null, loaded: null, message: null });
  await s().startDemo();
  await s().generateLv();
  const live = (s().project?.positions ?? []).filter((p) => !p.flags.isRemoved && p.kind === undefined);
  const base = live[0] as Position;
  referring = live.find((p) => p !== base && p.unit === base.unit && p.oz > base.oz) as Position;
  for (const [key, text] of [
    [base.key, BUCHE],
    [referring.key, EICHE],
  ] as const) {
    s().requestUnlock({ positionKey: key, field: 'longText' });
    s().applyManualValue(text, 'fiktiv');
  }
  const lv = s().workflow.blocks.find((b) => b.definition === 'lv')?.id as string;
  const w = s().workflow;
  useStore.setState({
    workflow: connect({ ...w, blocks: [...w.blocks, { id: 'bz', definition: 'bezugspositionen', config: { scope: 'lv' } }] }, lv, 'bz'),
  });
  await s().generateLv();
}, 60_000);

afterEach(() => {
  cleanup();
  resetBlockSteps();
});

describe('the page of „Bezugspositionen finden“', () => {
  it('shows the settings and the proposals left, the Befunde right; „Übernehmen“ adopts one', () => {
    render(
      <DesignFrame value={BARE}>
        <SharedPage id="bezugspositionen" title="" table={{} as never} toLv={() => undefined} block="bz" />
      </DesignFrame>,
    );
    expect([...document.querySelectorAll('[data-block-step]')].map((x) => x.getAttribute('data-block-step'))).toEqual(['Vorschläge']);
    expect(document.querySelector('[data-block-step-half="1"] [data-bezug-settings]')?.getAttribute('data-bezug-settings')).toBe('lv|70|60');
    const item = document.querySelector(`[data-bezug-proposal^="${referring.key}→"]`);
    expect(item?.getAttribute('data-bezug-state')).toBe('offen');
    expect(item?.querySelector('[data-bezug-becomes]')?.textContent).toMatch(/Ausführung wie Pos\. [\d.]+, jedoch Eiche statt Buche\./);
    const out = document.querySelector('[data-block-step-half="2"] [data-block-out-port="findings"]');
    expect(out?.getAttribute('data-block-out-state')).toBe('werte');
    expect(out?.querySelector('[data-block-out-findings]')).toBeTruthy();
    const adopt = item?.querySelector('[data-bezug-adopt]') as HTMLButtonElement;
    act(() => fireEvent.click(adopt));
    expect(textRefKeys(longTextOf(s().project?.positions.find((p) => p.key === referring.key) as Position))).toHaveLength(1);
    const after = document.querySelector(`[data-bezug-proposal^="${referring.key}→"]`);
    expect(after?.getAttribute('data-bezug-state')).toBe('uebernommen');
    expect(after?.querySelector('[data-bezug-state-word]')?.textContent).toBe('übernommen');
    expect(after?.querySelector('[data-bezug-undo]')).toBeTruthy();
  });

  it('the own settings hold the wording with the OZ and the difference as fields', () => {
    render(
      <DesignFrame value={BARE}>
        <OwnSettings />
      </DesignFrame>,
    );
    const editor = document.querySelector('[data-bezug-wording]');
    expect([...(editor?.querySelectorAll('[data-pf-chip="field"]') ?? [])].map((c) => c.getAttribute('data-pf-column'))).toEqual(['oz', 'jedoch']);
    expect(editor?.textContent).toBe('Ausführung wie Pos. OZ der Bezugsposition, jedoch Unterschied.');
    expect(document.querySelector('[data-bezug-wording-example]')?.textContent).toBe(
      'Beispiel: Ausführung wie Pos. 1.01.0010, jedoch Eiche statt Buche.',
    );
    expect(document.querySelector('[data-bezug-wording-save]')).toBeTruthy();
  });
});
