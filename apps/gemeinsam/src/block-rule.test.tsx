// @vitest-environment jsdom
/**
 * One rule for every block's page (NE7, 09.12.2026), walked over every Baustein one can insert today
 * (in the Beta, offered, not a Strukturbaustein): its page has the block's steps on top
 * (`data-block-surface`, the definition's `steps`; a single step without tabs and head, NF5a), what arrived
 * at each input left (`data-block-arrived`)
 * and what goes out right (`data-block-out`). A new block that breaks the rule fails here, unless it is
 * named below with the reason: the one list of exceptions, the same as in the table of the pages.
 */
import { useStore } from '@lv-studio/app-state';
import { BLOCKS, blockOffered, inBeta, shippedBlock } from '@lv-studio/workflow';
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { DesignFrame } from './controls/design.js';
import { BARE } from './controls/test-design.js';
import { BlockRulePage } from './dock/block-flow.js';
import { resetBlockSteps } from './dock/block-steps.js';
import { stationPage } from './dock/workflow-tabs.js';
import { SharedPage } from './pages.js';

/** The Bausteine whose page keeps its own form, and why. */
const EXCEPTIONS: Readonly<Record<string, string>> = {
  lv: 'Hauptbaustein: seine Seite ist das LV-Raster, in dem der Planer selbst arbeitet.',
  vorbemerkungen:
    'Hauptbaustein (NE12.5): seine Seite ist sein Text im Texteditor, in dem der Planer selbst schreibt; ein Lauf überschreibt ihn nie, die Quelle steht darunter.',
  projektbeschreibung:
    'Hauptbaustein (NE12.5): seine Seite ist sein Text im Texteditor, in dem der Planer selbst schreibt; ein Lauf überschreibt ihn nie, die Projektangaben stehen darunter.',
  'mengen-aus-pdf': 'öffnet das PDF-Werkzeug; dessen Seite wird in diesem Lauf nicht angefasst.',
  'plan-ansicht-pdf': 'öffnet das PDF-Werkzeug; dessen Seite wird in diesem Lauf nicht angefasst.',
  einarbeiten:
    'Seite „Offene Punkte“ des ganzen Projekts, geteilt mit Hinweistabelle, PDF-Kommentare und den Stationen der offenen Punkte.',
  hinweistabelle: 'Seite „Offene Punkte“ des ganzen Projekts (wie Einarbeiten).',
  'pdf-kommentare': 'Seite „Offene Punkte“ des ganzen Projekts (wie Einarbeiten).',
  'ava-rueckimport': 'Seite „AVA-Austausch“ mit sechs Teilen, geteilt mit dem AVA-Datenaustausch.',
  mengenfaecher:
    'drei Fenster nebeneinander (B5.24, 13.12.2026): Eingang (die Tabelle, wie sie ankommt), Filter (die Mengen), Ausgang (die Positionen); ohne Liste sagt der Eingang, was ankommt, der Ausgang, was hinausgeht.',
  'ifc-ansicht':
    'Ansicht: gibt nichts weiter; rechts steht das Modell selbst (Grundriss, Axonometrie), links was ankommt und die Wahl.',
};

/** Every Baustein one can insert today. */
const insertable = BLOCKS.filter((b) => inBeta(b) && blockOffered(b) && b.role !== 'struktur').map(
  (b) => b.id,
);

const RID = 'wf/b';

afterEach(() => cleanup());

function drawPageOf(definition: string): void {
  resetBlockSteps();
  useStore.setState({
    // As in every project: the Baustein inside a Workflow node of the LV-Erstellung.
    workflow: {
      id: 'w',
      name: 'w',
      blocks: [
        {
          id: 'wf',
          definition: 'workflow',
          config: {
            workflow: {
              id: 'wf',
              name: 'wf',
              blocks: [{ id: 'b', definition, config: {} }],
              connections: [],
            },
          },
        },
      ],
      connections: [],
    },
    runReport: null,
  });
  const page = stationPage(definition);
  render(
    <DesignFrame value={BARE}>
      {page ? (
        <SharedPage id={page} title="" table={{} as never} toLv={() => undefined} block={RID} />
      ) : (
        // A block without a page of its own: the general page (StationView) is this, under its head.
        <BlockRulePage block={RID} definition={definition} />
      )}
    </DesignFrame>,
  );
}

describe('every insertable Baustein shows itself by the one rule', () => {
  it('the list of exceptions names only insertable Bausteine', () => {
    expect(insertable.length).toBeGreaterThan(20);
    for (const id of Object.keys(EXCEPTIONS)) expect(insertable, id).toContain(id);
  });

  for (const id of insertable.filter((x) => !(x in EXCEPTIONS))) {
    it(`${id}: steps on top, what arrived left, what goes out right`, () => {
      drawPageOf(id);
      const steps = shippedBlock(id)?.steps;
      expect(steps, `${id} names its steps`).toBeTruthy();
      const surface = document.querySelector(`[data-block-surface="${id}"]`);
      expect(surface, `${id}: BlockSteps`).toBeTruthy();
      const tabs = [...document.querySelectorAll('[data-block-step-tab]')].map((t) =>
        t.getAttribute('data-block-step-tab'),
      );
      if ((steps?.length ?? 0) > 1) expect(tabs).toEqual(steps);
      else {
        // A single step (NF5a): no bar of tabs and no step head, only the step itself.
        expect(tabs, `${id}: no tabs for one step`).toEqual([]);
        expect(document.querySelector('[data-block-step-head]'), `${id}: no step head`).toBeNull();
        expect(
          [...document.querySelectorAll('[data-block-step]')].map((s) => s.getAttribute('data-block-step')),
        ).toEqual(steps);
      }
      const left = document.querySelector('[data-block-step-half="1"]');
      const right = document.querySelector('[data-block-step-half="2"]');
      expect(
        left?.querySelector(`[data-block-arrived="${RID}"]`),
        `${id}: what arrived, left`,
      ).toBeTruthy();
      expect(
        right?.querySelector(`[data-block-out="${RID}"]`),
        `${id}: what goes out, right`,
      ).toBeTruthy();
      // Nothing ran: what goes out is said in words, never an empty result or a zero.
      for (const port of right?.querySelectorAll('[data-block-out-port]') ?? []) {
        expect(port.getAttribute('data-block-out-state')).toBe('kein-lauf');
        expect(port.querySelector('table, ul')).toBeNull();
      }
    });
  }
});
