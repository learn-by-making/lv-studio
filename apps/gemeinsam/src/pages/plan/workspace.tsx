/**
 * The plan's work area, the same in the standalone tool and in LV-Studio: the bar on top, under it the notice of a
 * changed working copy of the pages and the panels „Schwärzen“, „Gleiche finden“ and „Raum per Klick“ (while they are needed), beside the
 * plan the strip of tools, and — where the host gives one — a column at the left (LV-Studio's pages and
 * search). The windows around it (pages, bookmarks, the list, properties, layers, search) are the
 * host's arrangement of the other parts. A shared part: no class, no colour, no word of its own.
 *
 * `keys`: undo and redo of the markings by Ctrl+Z / Ctrl+Y (Ctrl+Shift+Z) while the focus is in the
 * work area — for LV-Studio, whose own undo answers those keys everywhere else (the event is taken
 * before it reaches LV-Studio's listener). The standalone tool listens on the whole window instead.
 */
import { type KeyboardEvent, type ReactNode, useEffect } from 'react';
import { useDesign } from '../../controls/design-core.js';
import { Button, Note } from '../../controls/kit.js';
import { PlanBar, PlanToolStrip } from './bar.js';
import { PlanCanvas } from './canvas.js';
import { PlanPagesNotice } from './pages.js';
import { PlanRedaction } from './redaction.js';
import { PlanRoomSearch } from './room-search.js';
import { type PlanSession, usePlan } from './session.js';
import { PlanSymbolSearch } from './symbol-search.js';

export interface PlanWorkspaceProps {
  session: PlanSession;
  /** The host's things at the start of the bar. */
  barStart?: ReactNode;
  /** The host's things at the end of the bar. */
  barEnd?: ReactNode;
  /** A column at the left of the strip (or nothing). */
  side?: ReactNode;
  /** Ctrl+Z / Ctrl+Y undo and redo the markings while the focus is here. */
  keys?: boolean;
}

/** Open the session's PDF when it is first shown, in the layout's words for a failure. */
export function useOpened(session: PlanSession): void {
  const { texts } = useDesign();
  const t = texts.planviewer;
  useEffect(() => {
    session.words = { error: t.error, timeout: t.timeout };
    session.open();
  }, [session, t]);
}

export function PlanWorkspace({ session, barStart, barEnd, side, keys = false }: PlanWorkspaceProps) {
  const { texts } = useDesign();
  const t = texts.planviewer;
  useOpened(session);
  const error = usePlan(session, (s) => s.error) ?? null;
  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (!keys || e.altKey || !(e.ctrlKey || e.metaKey)) return;
    const tag = (e.target as HTMLElement).tagName?.toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
    const k = e.key.toLowerCase();
    if (k !== 'z' && k !== 'y') return;
    e.preventDefault();
    e.stopPropagation();
    if (k === 'y' || e.shiftKey) session.redo();
    else session.undo();
  };
  if (error) {
    return (
      <section data-plan-workspace={session.name} data-plan-error="" aria-label={`${t.title} ${session.name}`}>
        <Note>{error}</Note>
        <Button onClick={() => session.retry()} data={{ 'data-pdf-retry': '' }}>
          {t.retry}
        </Button>
      </section>
    );
  }
  return (
    <section data-plan-workspace={session.name} aria-label={`${t.title} ${session.name}`} onKeyDown={onKeyDown}>
      <PlanBar session={session} start={barStart} end={barEnd} />
      <PlanPagesNotice session={session} />
      <PlanRedaction session={session} />
      <PlanSymbolSearch session={session} />
      <PlanRoomSearch session={session} />
      <div data-plan-work="">
        {side}
        <PlanToolStrip session={session} />
        <PlanCanvas session={session} />
      </div>
    </section>
  );
}
