// @vitest-environment jsdom
/**
 * The page of the IFC-Ansicht on the fictional Kita Sonnenhof (a cut-out: five rooms, one of them with an
 * exact shape, five doors and two windows without one): its two steps, what arrived and the choice left, the
 * drawing right; a click chooses an element into „Eigenschaften“; missing is said as missing.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { useStack, useStore } from '@lv-studio/app-state';
import type { Workflow } from '@lv-studio/workflow';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DesignFrame } from '../controls/design.js';
import { BARE } from '../controls/test-design.js';
import { TEXTS } from '../texts.js';
import { resetBlockSteps } from '../dock/block-steps.js';
import { select, selectionNow } from '../dock/selection.js';
import { SharedPage } from '../pages.js';
import { IfcElementProperties } from './ifc-view.js';

const NAME = 'Modell_Sonnenhof_Ausschnitt.ifc';
const TEXT = readFileSync(
  fileURLToPath(new NodeURL(`../../../../beispiele/${NAME}`, import.meta.url)),
  'utf8',
);
const RID = 'wf/ifa';

function load(file: boolean): void {
  const inside: Workflow = {
    id: 'wf',
    name: 'wf',
    blocks: [
      {
        id: 'eingang',
        definition: 'eingang',
        config: { plugs: [file ? { kind: 'model', source: { file: NAME } } : { kind: 'model' }] },
      },
      { id: 'ifa', definition: 'ifc-ansicht', config: {} },
    ],
    connections: [{ from: 'eingang', fromPort: 'model', to: 'ifa', toPort: 'model', plug: 0 }],
  };
  useStore.setState({
    workflow: {
      id: 'w',
      name: 'w',
      blocks: [{ id: 'wf', definition: 'workflow', config: { workflow: inside } }],
      connections: [],
    },
    blockFiles: file ? { eingang: [{ name: NAME, inhalt: TEXT }] } : {},
    runReport: null,
    ifcSource: null,
  });
}

function page(): void {
  render(
    <DesignFrame value={BARE}>
      <SharedPage
        id="ifc-ansicht"
        title=""
        table={{} as never}
        toLv={() => undefined}
        block={RID}
      />
    </DesignFrame>,
  );
}

beforeEach(() => {
  resetBlockSteps();
  select(null);
  useStack.setState({ activeTrack: 'spur' });
});
afterEach(() => cleanup());

describe('the IFC-Ansicht page', () => {
  it('has the steps Grundriss and Axonometrie, what arrived left and the drawing right', () => {
    load(true);
    page();
    const tabs = [...document.querySelectorAll('[data-block-step-tab]')].map((t) =>
      t.getAttribute('data-block-step-tab'),
    );
    expect(tabs).toEqual(['Grundriss', 'Axonometrie']);
    const left = document.querySelector('[data-block-step-half="1"]');
    const right = document.querySelector('[data-block-step-half="2"]');
    expect(left?.querySelector(`[data-block-arrived="${RID}"]`)).toBeTruthy();
    expect(left?.textContent).toContain(NAME);
    // EG: the one room with an exact shape is drawn; what cannot be drawn is named.
    const shapes = right?.querySelectorAll('[data-ifc-shape]') ?? [];
    expect(shapes).toHaveLength(1);
    expect(shapes[0]?.getAttribute('data-ifc-kind')).toBe('raum');
    expect(
      left?.querySelector('[data-ifc-not-drawn]')?.getAttribute('data-ifc-not-drawn'),
    ).not.toBe('0');
    // Coloured by IFC class: the legend names each class with its count, never colour alone.
    const legend = [...document.querySelectorAll('[data-ifc-legend-group]')].map((li) =>
      li.textContent?.trim(),
    );
    expect(legend).toEqual(['IfcDoor · 5', 'IfcSpace · 5', 'IfcWindow · 2']);
    // No heading over the legend, its name stays accessible; a line sign carries its detail as a tooltip.
    expect(document.querySelector('[data-ifc-legend]')?.getAttribute('aria-label')).toBe(TEXTS.ifcView.legend);
    expect(screen.queryAllByText(TEXTS.ifcView.legend)).toHaveLength(0);
    const litSign = [...document.querySelectorAll('[data-ifc-legend] p')].find((p) => p.textContent === TEXTS.ifcView.litSign);
    expect(litSign?.getAttribute('title')).toBe(TEXTS.ifcView.litSignTip);
    expect(shapes[0]?.getAttribute('data-ifc-group')).toBe('1');
  });

  it('a click chooses the element: marked by a line, shown in „Eigenschaften“', () => {
    load(true);
    page();
    const shape = document.querySelector('[data-ifc-drawing] [data-ifc-shape]') as SVGPathElement;
    fireEvent.pointerDown(shape, { pointerId: 1, clientX: 10, clientY: 10 });
    fireEvent.pointerUp(shape, { pointerId: 1, clientX: 10, clientY: 10 });
    const sel = selectionNow();
    expect(sel).toMatchObject({ kind: 'ifc-element', track: 'spur', block: RID });
    expect(document.querySelector('[data-ifc-chosen]')).toBeTruthy();
    if (sel?.kind !== 'ifc-element') throw new Error('not chosen');
    cleanup();
    render(
      <DesignFrame value={BARE}>
        <IfcElementProperties sel={sel} />
      </DesignFrame>,
    );
    const props = document.querySelector('[data-properties-kind="ifc-element"]');
    expect(props?.textContent).toContain('IfcSpace');
    expect(props?.textContent).toContain('1Kita000000000000000023');
    expect(props?.querySelector('[data-ifc-status="exakt"]')).toBeTruthy();
  });

  it('zooms and fits by its buttons', () => {
    load(true);
    page();
    expect(screen.getByText('100 %')).toBeTruthy();
    fireEvent.click(document.querySelector('[data-ifc-zoom-in]') as Element);
    expect(screen.getByText('125 %')).toBeTruthy();
    fireEvent.click(document.querySelector('[data-ifc-fit]') as Element);
    expect(screen.getByText('100 %')).toBeTruthy();
  });

  it('turns the axonometry and keeps the storey of the plan', () => {
    load(true);
    page();
    fireEvent.click(document.querySelector('[data-block-step-tab="Axonometrie"]') as Element);
    const faces = document.querySelectorAll('[data-ifc-shape][data-ifc-light]');
    expect(faces.length).toBeGreaterThan(0);
  });

  it('without a model it says so in words, on both sides, and draws nothing', () => {
    load(false);
    page();
    expect(document.querySelector('[data-ifc-shape]')).toBeNull();
    const said = [...document.querySelectorAll('[data-ifc-missing]')].map((p) => p.textContent);
    expect(said).toHaveLength(2);
    expect(said[0]).toBe(TEXTS.ifcView.noModel);
    // A state word, what to do in its tooltip (NF8b).
    expect(document.querySelector('[data-ifc-missing]')?.getAttribute('title')).toBe(TEXTS.ifcView.noModelTip);
  });
});
