/**
 * The offer after a reload (NB2): a backup of unsaved work was found in this browser. It names the
 * project, the date and the time of the backup, and offers „Wiederherstellen“ (the whole project,
 * marked unsaved) and „Verwerfen“ (the backup is forgotten). A backup that cannot be read is said in
 * one sentence; then only „Verwerfen“ is offered. Drawn with the layout's `Design`; the layout places it.
 */
import { discardBackup, useRecovery } from '@lv-studio/app-state';
import { useDesign } from './controls/design.js';
import { restoreFromBackup } from './session.js';

/** The day and the time of a backup, as the offer says them (de-DE: „09.12.2026“, „17:45“). */
export function backupWhen(at: string): { day: string; time: string } {
  const d = new Date(at);
  return {
    day: d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' }),
    time: d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }),
  };
}

export function RecoveryOffer() {
  const { ui, texts, services, classes } = useDesign();
  const t = texts.recovery;
  const offer = useRecovery((r) => r.offer);
  const unreadable = useRecovery((r) => r.unreadable);
  if (!offer && !unreadable) return null;
  const when = offer ? backupWhen(offer.at) : null;
  return (
    <div data-recovery={offer ? 'angebot' : 'unlesbar'} role="alertdialog" aria-label={t.title}>
      <ui.Section title={t.title}>
        {offer && when ? <p>{t.offer(offer.name, when.day, when.time)}</p> : <p className={classes.warning}>{t.unreadable}</p>}
        <ui.Row kind="aktionen">
          {offer ? (
            <ui.Button
              kind="haupt"
              data={{ 'data-recovery-restore': '' }}
              onClick={() => void restoreFromBackup().then((ok) => services.reportMessage(ok ? t.restored(offer.name) : t.notRestored))}
            >
              {t.restore}
            </ui.Button>
          ) : null}
          <ui.Button kind="link" data={{ 'data-recovery-discard': '' }} onClick={() => void discardBackup().then(() => services.reportMessage(t.discarded))}>
            {t.discard}
          </ui.Button>
        </ui.Row>
      </ui.Section>
    </div>
  );
}
