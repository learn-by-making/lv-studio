// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { useStack, useStore } from '@lv-studio/app-state';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DesignFrame } from '../controls/design.js';
import { PostTool } from './post.js';
import { BARE } from '../controls/test-design.js';
import { TEXTS } from '../texts.js';

const t = TEXTS.post;
const FOLDER = fileURLToPath(new NodeURL('../../../../beispiele/kulturspeicher-kranhafen/post/', import.meta.url));
const MAILS = readdirSync(FOLDER)
  .filter((n) => n.endsWith('.eml'))
  .sort()
  .map((name) => ({ name, inhalt: new Uint8Array(readFileSync(join(FOLDER, name))) }));
const renderWith = () => render(<DesignFrame value={BARE}>{<PostTool />}</DesignFrame>);

beforeEach(() => {
  useStack.setState({ stack: null, activeTrack: null, activeTrade: null, loaded: null });
  useStore.setState({ postFiles: {} });
});
afterEach(() => cleanup());

describe('Post as a shared part (0036, 0040, 0055)', () => {
  it('without a project it says so', () => {
    renderWith();
    expect(screen.getByText(t.withoutProject)).toBeTruthy();
  });

  it('groups the open proposals, lists every mail, and shows a decided one with its date under „alle"', async () => {
    useStack.getState().newProject('bim', 'Kulturspeicher Kranhafen', ['Bodenbelag', 'Maler', 'Trockenbau', 'Türen']);
    renderWith();
    expect(screen.getByText(t.empty)).toBeTruthy();
    // No lead above the page: what „Mails lesen …“ does is its tooltip (NF8b).
    expect(screen.getByRole('button', { name: t.read }).getAttribute('title')).toBe(t.readTip);
    await act(async () => {
      await useStore.getState().postFilesRead(MAILS);
      useStore.getState().postEvaluate();
    });
    const fach = useStore.getState().mailboxNow();
    const rows = document.querySelectorAll('[data-postmail]');
    expect(rows.length).toBe(fach?.mails.length);
    expect(screen.getByText(t.mailbox(fach?.mails.length ?? 0, fach?.doppeltGezaehlt ?? 0))).toBeTruthy();
    expect(document.querySelectorAll('[data-postgruppe]').length).toBeGreaterThan(0);

    // decide the first one: under „nur offene" it leaves, under „alle" it shows its decision
    const first = document.querySelector('[data-postvorschlag]') as HTMLElement;
    const id = first.getAttribute('data-postvorschlag') as string;
    await act(async () => {
      within(first).getByRole('button', { name: t.discard }).click();
    });
    await waitFor(() => expect(document.querySelector(`[data-postvorschlag="${id}"]`)).toBeNull());
    await act(async () => {
      (screen.getByLabelText(t.filter) as HTMLSelectElement).value = 'alle';
      (screen.getByLabelText(t.filter) as HTMLSelectElement).dispatchEvent(new Event('change', { bubbles: true }));
    });
    const decided = document.querySelector(`[data-postvorschlag="${id}"]`) as HTMLElement;
    expect(decided.getAttribute('data-vorschlag')).toBe('verworfen');
    expect(decided.textContent).toMatch(/verworfen am \d\d\.\d\d\.\d{4}/);
    expect(within(decided).queryByRole('button', { name: t.discard })).toBeNull();
  });
});
