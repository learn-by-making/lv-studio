/**
 * The visible undo history as a shared part: the steps
 * of the LV's undo stack (`Project.verlauf`), newest first, each with its
 * time and what it did („Löschen 1.02.0010"). A click goes back — or forward
 * again — up to that step, through the store's `undoLv`/`redoLv`, one step at
 * a time, so every step writes its own log line as with Strg+Z. The log is the
 * record; this list is only the way back.
 */
import { useStore } from '@lv-studio/app-state';
import { HISTORY_LIMIT } from '@lv-studio/core';
import { useDesign } from '../controls/design.js';

function time(at: string): string {
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return at;
  const today = new Date().toDateString() === d.toDateString();
  const time = d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  return today ? time : `${d.toLocaleDateString('de-DE')} ${time}`;
}

export function UndoHistory() {
  const history = useStore((s) => s.project?.history);
  const { ui, texts, services, classes } = useDesign();
  const t = texts.history;
  if (!history) return null;

  /** n steps back or forward; stops at the first refusal and says how far it got. */
  const go = (direction: 'zurueck' | 'vor', n: number) => {
    const st = useStore.getState();
    let done = 0;
    for (let i = 0; i < n; i++) {
      const r = direction === 'zurueck' ? st.undoLv() : st.redoLv();
      if (!r.ok) {
        services.reportMessage(r.grund);
        break;
      }
      done++;
    }
    if (done > 0) services.reportMessage(direction === 'zurueck' ? t.backReported(done) : t.beforeReported(done));
  };

  // One timeline, newest on top: the undone steps (their newest first, the next Strg+Y last),
  // then the steps that can be taken back (the next Strg+Z first).
  const back = [...history.undo].reverse();
  const before = history.redo;
  const columns = [
    { key: 'zeit', label: t.columns.time },
    { key: 'schritt', label: t.columns.step },
    { key: 'aktion', label: t.columns.action },
  ] as const;

  return (
    <ui.Section title={t.title} lead={t.lead(HISTORY_LIMIT)} data={{ 'data-verlauf': '' }}>
      {back.length === 0 && before.length === 0 ? <p className={classes.quiet}>{t.empty}</p> : null}
      {before.length > 0 ? (
        <>
          <ui.Subheading>{t.repeatable(before.length)}</ui.Subheading>
          <ui.Table
            data={{ 'data-verlauf-vor': '' }}
            columns={columns}
            rows={before.map((s, i) => ({
              key: `vor-${i}`,
              cells: {
                zeit: <span className={classes.quiet}>{time(s.at)}</span>,
                schritt: <span className={classes.before}>{s.label}</span>,
                aktion: (
                  <ui.Button label={`${t.untilHereBefore}: ${s.label}`} onClick={() => go('vor', before.length - i)}>
                    {t.untilHereBefore}
                  </ui.Button>
                ),
              },
            }))}
          />
        </>
      ) : null}
      {back.length > 0 ? (
        <>
          <ui.Subheading>{t.undoable(back.length)}</ui.Subheading>
          <ui.Table
            data={{ 'data-verlauf-zurueck': '' }}
            columns={columns}
            rows={back.map((s, i) => ({
              key: `zurueck-${i}`,
              cells: {
                zeit: <span className={classes.quiet}>{time(s.at)}</span>,
                schritt: s.label,
                aktion: (
                  <ui.Button label={`${t.untilHereBack}: ${s.label}`} onClick={() => go('zurueck', i + 1)}>
                    {t.untilHereBack}
                  </ui.Button>
                ),
              },
            }))}
          />
        </>
      ) : null}
      <p className={`${classes.quiet} ${classes.small}`}>{t.hint}</p>
    </ui.Section>
  );
}
