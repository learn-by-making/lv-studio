// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { useStack, useStore } from '@lv-studio/app-state';
import { exampleStack, serialize } from '@lv-studio/stapel';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DesignFrame } from '../controls/design.js';
import { ExecutionPart, TitleNull } from './track-pages.js';
import { BARE } from '../controls/test-design.js';
import { TEXTS } from '../texts.js';

const t = TEXTS.trackPages;
const renderWith = (kind: React.ReactNode) => render(<DesignFrame value={BARE}>{kind}</DesignFrame>);

beforeEach(async () => {
  useStack.setState({ stack: null, activeTrack: null, activeTrade: null, loaded: null });
  useStore.getState().closeProject();
  useStack.getState().loadStack(serialize(exampleStack(new Date().toISOString())));
  await useStore.getState().startDemo();
});
afterEach(() => cleanup());

describe('Spur pages as shared parts (0055)', () => {
  it('Ausführung: a text per title, and the long texts editable only where the LV is open', () => {
    const lv = useStore.getState().project;
    const changed: string[] = [];
    const { unmount } = renderWith(<ExecutionPart lv={lv} changeLongText={(key, text) => changed.push(`${key}=${text}`)} />);
    const title = lv?.titles[0];
    expect(screen.getAllByText(t.executionEmpty).length).toBe(lv?.titles.length);
    fireEvent.click(screen.getAllByRole('button', { name: t.executionNewFor(title?.name ?? '') })[0] as HTMLElement);
    expect(useStore.getState().notes.some((n) => n.scope === title?.key)).toBe(true);
    const first = lv?.positions.find((p) => !p.flags.isRemoved);
    const field = screen.getByLabelText(t.longTextOf(first?.oz ?? '')) as HTMLTextAreaElement;
    fireEvent.change(field, { target: { value: 'Neuer Langtext' } });
    fireEvent.blur(field);
    expect(changed).toEqual([`${first?.key}=Neuer Langtext`]);
    unmount();
    renderWith(<ExecutionPart lv={lv} />);
    // Read only: no sentence on the surface; where to edit is the long text's tooltip (NF8b).
    expect(screen.queryByText(t.readLongTextsOnly)).toBeNull();
    expect(screen.getAllByTitle(t.readLongTextsOnly).length).toBeGreaterThan(0);
    expect(screen.queryByLabelText(t.longTextOf(first?.oz ?? ''))).toBeNull();
  });

  it('Titel 00: made once, then a position by hand goes into it', () => {
    let toLv = 0;
    renderWith(<TitleNull toLv={() => (toLv += 1)} />);
    fireEvent.click(screen.getByRole('button', { name: t.createOverarching }));
    const p = useStore.getState().project;
    expect(p?.titles[0]?.key).toBe('00');
    expect(p?.positions.filter((x) => x.title === '00')).toHaveLength(1);
    expect(toLv).toBe(1);
    expect(screen.getByText(t.overarchingExisting(1))).toBeTruthy();
  });
});
