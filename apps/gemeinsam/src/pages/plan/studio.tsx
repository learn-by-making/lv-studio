/**
 * The PDF tool's parts as LV-Studio's middle arranges them (`AnsichtPDF`): the work area with, in its
 * bar, the open PDF (a choice when there are several), „PDF öffnen …“, the column beside the plan
 * (pages or search, folded in and out), the tool's own undo and redo and the marking file; under it the
 * pane with „Markierungen“, „Kommentare“ or the „Werkzeugkasten“ (a switch in its head; the mode „Kommentieren“
 * turns it to „Kommentare“, „Markieren“ and „Messen“ from there back to „Markierungen“; the Werkzeugkasten stays
 * while a tool chosen in it switches the mode). The switch „Tipps“ stands at the bar's end; the tip box follows the
 * session and the pane's view (`PlanTipBox`). Engine-free like every part here: what is LV-Studio's (the desk,
 * the file dialog) comes in as props from `../plan-page.tsx`.
 */
import { type ReactNode, useEffect, useState } from 'react';
import { useDesign } from '../../controls/design-core.js';
import { Button, Segments, WindowHead } from '../../controls/kit.js';
import { TipsSwitch } from '../../controls/tips.js';
import { PlanComments, PlanCommentsCount } from './comments.js';
import { Explain } from './explain.js';
import { loadMarkings, saveMarkings } from './file.js';
import { PlanMarkings, PlanMarkingsCount, PlanMarkingsFilterButton } from './markings.js';
import { PlanPages, PlanSearch } from './pages.js';
import { PlanTipBox } from './plan-tip-box.js';
import { canRedoNow, canUndoNow, type PlanDesk, type PlanSession, useDesk, usePlan } from './session.js';
import { PagesSign, RedoSign, SaveSign, SearchSign, UndoSign } from './signs.js';
import { PlanToolbox } from './toolbox.js';
import { PlanWorkspace } from './workspace.js';

type Column = 'seiten' | 'suche' | null;

/** The column beside the plan, kept while the page is left and opened again. */
let columnNow: Column = null;

type Lower = 'markierungen' | 'kommentare' | 'werkzeugkasten';
/** What the pane under the plan shows, kept while the page is left and opened again. */
let lowerNow: Lower = 'markierungen';

/** A sign button of the bar: its name as tooltip, pressed while what it opens is open. */
function SignButton({ label, sign, onPress, pressed, disabled, data }: { label: string; sign: ReactNode; onPress: () => void; pressed?: boolean; disabled?: boolean; data: Readonly<Record<`data-${string}`, string>> }) {
  return (
    <button type="button" data-plan-sign-button="" aria-label={label} title={label} aria-pressed={pressed} disabled={disabled} onClick={onPress} {...data}>
      {sign}
    </button>
  );
}

/** Read a file the person chooses as text. */
function chooseText(choose: (accept: string, onFile: (f: File) => void) => void, take: (text: string) => void): void {
  choose('.json,application/json', (f) => void f.text().then(take));
}

export function StudioPlanParts({ session, desk, onOpen }: { session: PlanSession; desk: PlanDesk; onOpen: () => void }) {
  const { texts, services } = useDesign();
  const t = texts.planviewer;
  const [column, setColumnState] = useState<Column>(columnNow);
  const setColumn = (c: Column) => {
    columnNow = c;
    setColumnState(c);
  };
  const [lower, setLowerState] = useState<Lower>(lowerNow);
  const setLower = (l: Lower) => {
    lowerNow = l;
    setLowerState(l);
  };
  const sessions = useDesk(desk, (d) => d.sessions);
  const history = usePlan(session, (s) => s.history);
  const mode = usePlan(session, (s) => s.mode);
  // the mode chooses the pane: „Kommentieren“ the comments, „Markieren“ and „Messen“ the markings
  // biome-ignore lint/correctness/useExhaustiveDependencies: only a change of the mode switches the pane
  useEffect(() => {
    if (mode === 'kommentieren') setLower('kommentare');
    else if ((mode === 'markieren' || mode === 'messen') && lowerNow === 'kommentare') setLower('markierungen');
  }, [mode]);
  const [said, setSaid] = useState<string | null>(null);
  const tell = (s: string | null) => {
    setSaid(s);
    if (s) services.reportMessage(s);
  };
  const ask = (q: string) => (services.confirm ? services.confirm(q) : globalThis.confirm?.(q) === true);
  const start = (
    <>
      {sessions.length > 1 ? (
        <select data-plan-documents="" aria-label={t.documents} value={session.id} onChange={(e) => desk.choose(e.target.value)}>
          {sessions.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      ) : (
        <span data-plan-document="" title={session.name}>
          {session.name}
        </span>
      )}
      <Button small kind="link" onClick={onOpen} data={{ 'data-plan-open': '', 'data-tip-anchor': 'pdf-oeffnen' }}>
        {t.open}
      </Button>
      <SignButton label={t.pagesColumnTip} sign={<PagesSign />} pressed={column === 'seiten'} onPress={() => setColumn(column === 'seiten' ? null : 'seiten')} data={{ 'data-plan-column-switch': 'seiten' }} />
    </>
  );
  const end = (
    <>
      <TipsSwitch words={texts.tips} />
      <span data-plan-actions="" role="group" aria-label={t.markings}>
        <SignButton label={t.search} sign={<SearchSign />} pressed={column === 'suche'} onPress={() => setColumn(column === 'suche' ? null : 'suche')} data={{ 'data-plan-column-switch': 'suche' }} />
        <SignButton label={t.undoTip} sign={<UndoSign />} disabled={!history || !canUndoNow(session)} onPress={() => session.undo()} data={{ 'data-plan-action': 'rueckgaengig' }} />
        <SignButton label={t.redoTip} sign={<RedoSign />} disabled={!history || !canRedoNow(session)} onPress={() => session.redo()} data={{ 'data-plan-action': 'wiederholen' }} />
        <SignButton label={t.save} sign={<SaveSign />} onPress={() => tell(saveMarkings(session, t))} data={{ 'data-plan-action': 'speichern', 'data-tip-anchor': 'markierungen-speichern' }} />
        <Button small kind="link" onClick={() => chooseText(services.chooseFile, (text) => tell(loadMarkings(session, text, t, ask)))} data={{ 'data-plan-action': 'laden' }}>
          {t.load}
        </Button>
      </span>
    </>
  );
  const side =
    column === 'seiten' ? (
      <div data-plan-column="seiten" role="region" aria-label={t.pages}>
        <PlanPages session={session} />
      </div>
    ) : column === 'suche' ? (
      <div data-plan-column="suche" role="region" aria-label={t.search}>
        <PlanSearch session={session} focus />
      </div>
    ) : null;
  return (
    <>
      <PlanWorkspace session={session} barStart={start} barEnd={end} side={side} keys />
      <div data-plan-lower={lower}>
        <div data-plan-lower-head="">
          <WindowHead
            name={lower === 'kommentare' ? t.comments : lower === 'werkzeugkasten' ? t.toolbox : t.markings}
            subject={lower === 'kommentare' ? <PlanCommentsCount session={session} /> : lower === 'werkzeugkasten' ? undefined : <PlanMarkingsCount session={session} />}
          />
          <Segments
            label={t.lowerSwitch}
            value={lower}
            options={[
              ['markierungen', t.markings],
              ['kommentare', t.comments],
              ['werkzeugkasten', t.toolbox],
            ]}
            onChoose={setLower}
            each="data-plan-lower-switch"
          />
          {lower === 'markierungen' ? <PlanMarkingsFilterButton session={session} /> : null}
          {/* that nothing here goes into the project is a tip; what saving or loading said stands here until the next (PF) */}
          <Explain text={t.sessionOnly} />
          <span data-plan-lower-said="" role="status">
            {said}
          </span>
        </div>
        <div data-plan-lower-body="">
          {lower === 'kommentare' ? <PlanComments session={session} /> : lower === 'werkzeugkasten' ? <PlanToolbox session={session} /> : <PlanMarkings session={session} />}
        </div>
      </div>
      <PlanTipBox session={session} markingsShown={lower === 'markierungen'} toolboxShown={lower === 'werkzeugkasten'} />
    </>
  );
}
