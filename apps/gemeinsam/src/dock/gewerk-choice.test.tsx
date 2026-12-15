// @vitest-environment jsdom
/**
 * NE16.10 (grilling 7 Dec 2026, Q18; found in NE4): „Flächengewerke“ calculates by a Gewerk, a property of the
 * Übersetzer. „Eigenschaften“ offers the delivered Gewerke by name and „alle Gewerke“; the choice goes into the
 * block's config (`gewerk`), the one place its runner reads. A block without Gewerke shows no such field.
 */
import { useStore } from '@lv-studio/app-state';
import { defaultWorkflow } from '@lv-studio/workflow';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { DesignFrame } from '../controls/design.js';
import { BARE } from '../controls/test-design.js';
import { NodeSettings } from './node.js';

beforeEach(() => {
  useStore.getState().newProject();
  useStore.setState({ workflow: { ...defaultWorkflow(), id: 'g-test' }, kitPath: [] });
});
afterEach(() => cleanup());

const config = () =>
  useStore.getState().workflow.blocks.find((b) => b.id === 'flaechengewerke')?.config ?? {};
const draw = (id: string) =>
  render(
    <DesignFrame value={BARE}>
      <NodeSettings id={id} view="normal" />
    </DesignFrame>,
  );

it('offers the delivered Gewerke and „alle Gewerke“, and writes the choice into the block', () => {
  draw('flaechengewerke');
  const field = document.querySelector(
    '[data-kp-gewerk="flaechengewerke"] select',
  ) as HTMLSelectElement;
  expect(field.getAttribute('aria-label')).toBe('Gewerk');
  expect([...field.options].map((o) => o.textContent)).toEqual([
    'alle Gewerke',
    'Putz',
    'Fliesen',
    'Estrich',
    'Maler',
    'Bodenbeläge',
  ]);
  expect(field.value).toBe('');
  act(() => void fireEvent.change(field, { target: { value: 'Bodenbeläge' } }));
  expect(config().gewerk).toBe('Bodenbeläge');
  act(() => void fireEvent.change(field, { target: { value: '' } }));
  expect(config().gewerk).toBeUndefined();
});

it('a Gewerk from a file is shown as it is, matched without regard to case', () => {
  useStore.getState().setBlockConfig('flaechengewerke', { gewerk: 'bodenbeläge' });
  draw('flaechengewerke');
  const field = document.querySelector(
    '[data-kp-gewerk="flaechengewerke"] select',
  ) as HTMLSelectElement;
  expect(field.value).toBe('Bodenbeläge');
});

it('a block that calculates by no Gewerk has no such field', () => {
  draw('lv');
  expect(document.querySelector('[data-kp-gewerk]')).toBeNull();
});
