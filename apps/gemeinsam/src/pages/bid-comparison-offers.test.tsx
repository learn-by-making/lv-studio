// @vitest-environment jsdom
/**
 * NE14.3: the Preisspiegel's page by the rule — left the offers it compared, each with the file its prices
 * came from and the bidder's name the planner may give; the name is kept by file in the block.
 */
import { useStore } from '@lv-studio/app-state';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { DesignFrame } from '../controls/design.js';
import { BARE } from '../controls/test-design.js';
import { TEXTS } from '../texts.js';
import { BidComparisonOffers } from './bid-comparison.js';

const t = TEXTS.bidComparison;
const RID = 'wf/preisspiegel';

afterEach(() => cleanup());

function setUp(withRun: boolean) {
  useStore.getState().newProject();
  useStore.setState({
    workflow: {
      id: 'w',
      name: 'w',
      blocks: [{ id: 'wf', definition: 'workflow', config: { workflow: { id: 'wf', name: 'Angebote vergleichen', blocks: [{ id: 'preisspiegel', definition: 'preisspiegel', config: {} }], connections: [] } } }],
      connections: [],
    },
    runReport: withRun
      ? {
          ran: [RID],
          skipped: [],
          cyclic: false,
          outputs: new Map([[RID, { prices: [{ kind: 'preisspiegel', spiegel: { bieter: ['Bodenbau Nord (fiktiv)', 'Estrich West (fiktiv)'], dateien: ['13_Angebot_Nord.X84', '15_Angebot_West.X84'], zeilen: [] } }] }]]),
        }
      : null,
  });
  render(
    <DesignFrame value={BARE}>
      <BidComparisonOffers block={RID} />
    </DesignFrame>,
  );
}

describe('the offers of the Preisspiegel', () => {
  it('before a run: says in words where the offers come from', () => {
    setUp(false);
    // The state in a word; where the offers come from is its tooltip (NF8).
    const none = document.querySelector('[data-ps-offers] p') as HTMLElement;
    expect(none.textContent).toBe(t.offersNone);
    expect(none.title).toBe(t.offersNoneTip);
  });

  it('after a run: each offer with its file and its bidder; a name typed is kept by file', () => {
    setUp(true);
    expect([...document.querySelectorAll('[data-ps-offer]')].map((x) => x.getAttribute('data-ps-offer'))).toEqual(['13_Angebot_Nord.X84', '15_Angebot_West.X84']);
    const field = document.querySelector('[aria-label="15_Angebot_West.X84"]') as HTMLInputElement;
    expect(field.value).toBe('Estrich West (fiktiv)');
    act(() => void fireEvent.change(field, { target: { value: 'Bieter West' } }));
    act(() => void fireEvent.blur(field));
    const block = (useStore.getState().workflow.blocks[0]?.config.workflow as { blocks: { config: Record<string, unknown> }[] } | undefined)?.blocks[0];
    expect(block?.config.bieter).toEqual({ '15_Angebot_West.X84': 'Bieter West' });
  });
});
